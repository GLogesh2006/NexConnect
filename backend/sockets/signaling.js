const { authenticateSocket } = require('../middleware/auth');
const DeviceModel = require('../models/deviceModel');
const SessionModel = require('../models/sessionModel');
const CallModel = require('../models/callModel');

// In-memory presence & active room registry
const userSockets = new Map();     // userId -> Set<socketId>
const socketDevices = new Map();   // socketId -> { deviceId, remoteId }
const sessionRooms = new Map();    // sessionCode -> { hostSocketId, guestSocketId, agentSocketId, controlGranted, hostUserId, guestUserId }

function addUserSocket(userId, socketId) {
  if (!userSockets.has(userId)) userSockets.set(userId, new Set());
  userSockets.get(userId).add(socketId);
}

function removeUserSocket(userId, socketId) {
  const set = userSockets.get(userId);
  if (!set) return;
  set.delete(socketId);
  if (set.size === 0) userSockets.delete(userId);
}

function emitToUser(io, userId, event, payload) {
  const set = userSockets.get(Number(userId));
  if (!set) return false;
  for (const sid of set) {
    io.to(sid).emit(event, payload);
  }
  return set.size > 0;
}

function getRoom(sessionCode) {
  const key = String(sessionCode || '').trim().toUpperCase();
  if (!sessionRooms.has(key)) {
    sessionRooms.set(key, {
      hostSocketId: null,
      guestSocketId: null,
      agentSocketId: null,
      hostUserId: null,
      guestUserId: null,
      controlGranted: false
    });
  }
  return { key, room: sessionRooms.get(key) };
}

function registerSignaling(io) {
  io.use(authenticateSocket);

  io.on('connection', (socket) => {
    const user = socket.user;
    addUserSocket(user.id, socket.id);

    socket.emit('connected', {
      userId: user.id,
      fullName: user.full_name,
      onlineUserIds: Array.from(userSockets.keys())
    });

    io.emit('presence:update', {
      onlineUserIds: Array.from(userSockets.keys())
    });

    // Register a browser or desktop device as online
    socket.on('device:register', async ({ deviceId, remoteId } = {}) => {
      try {
        if (deviceId) {
          const device = await DeviceModel.findById(Number(deviceId));
          if (device && device.user_id === user.id) {
            await DeviceModel.updateStatus(device.id, 'online');
            socketDevices.set(socket.id, { deviceId: device.id, remoteId: device.remote_id });
            io.emit('devices:changed', { remoteId: device.remote_id, status: 'online' });
          }
        } else if (remoteId) {
          const device = await DeviceModel.findByRemoteId(remoteId);
          if (device && device.user_id === user.id) {
            await DeviceModel.updateStatus(device.id, 'online');
            socketDevices.set(socket.id, { deviceId: device.id, remoteId: device.remote_id });
            io.emit('devices:changed', { remoteId: device.remote_id, status: 'online' });
          }
        }
      } catch (err) {
        console.error('device:register error:', err.message);
      }
    });

    // Join a remote desktop session room
    socket.on('session:join-room', async ({ sessionCode, role = 'peer' } = {}, callback) => {
      try {
        const session = await SessionModel.findByCode(sessionCode);
        if (!session) {
          if (callback) callback({ ok: false, message: 'Session not found.' });
          return;
        }

        const isHost = session.host_user_id === user.id;
        const isGuest = session.guest_user_id === user.id;

        if (!isHost && !isGuest) {
          if (callback) callback({ ok: false, message: 'Not authorized for this session.' });
          return;
        }

        const { key, room } = getRoom(session.session_code);
        socket.join(key);
        socket.sessionCode = key;
        socket.sessionRole = role === 'agent' ? 'agent' : (isHost ? 'host' : 'guest');

        if (role === 'agent' && isHost) {
          room.agentSocketId = socket.id;
          room.hostUserId = session.host_user_id;
          io.to(key).emit('agent:status', { connected: true, sessionCode: key });
        } else if (isHost) {
          room.hostSocketId = socket.id;
          room.hostUserId = session.host_user_id;
        } else {
          room.guestSocketId = socket.id;
          room.guestUserId = session.guest_user_id;
        }

        room.controlGranted = Boolean(session.control_granted);

        socket.to(key).emit('session:peer-joined', {
          sessionCode: key,
          userId: user.id,
          fullName: user.full_name,
          role: socket.sessionRole
        });

        // If guest just joined a pending session, notify host
        if (!isHost && session.status === 'pending_permission') {
          emitToUser(io, session.host_user_id, 'session:permission-request', {
            sessionCode: key,
            sessionId: session.id,
            guestId: user.id,
            guestName: user.full_name,
            guestEmail: user.email
          });
        }

        // If host just opened remote.html while a guest request is already waiting, re-emit modal prompt
        if (isHost && role !== 'agent' && session.status === 'pending_permission' && session.guest_user_id) {
          socket.emit('session:permission-request', {
            sessionCode: key,
            sessionId: session.id,
            guestId: session.guest_user_id,
            guestName: session.guest_name,
            guestEmail: session.guest_email
          });
        }

        if (callback) {
          callback({
            ok: true,
            sessionCode: key,
            role: socket.sessionRole,
            controlGranted: room.controlGranted,
            agentConnected: Boolean(room.agentSocketId),
            peerPresent: Boolean(isHost ? room.guestSocketId : room.hostSocketId),
            peerUserId: isHost ? session.guest_user_id : session.host_user_id,
            peerName: isHost ? session.guest_name : session.host_name
          });
        }
      } catch (err) {
        console.error('session:join-room error:', err.message);
        if (callback) callback({ ok: false, message: 'Failed to join session room.' });
      }
    });

    // Host sends permission decision (allow viewing / allow remote control / reject)
    socket.on('session:permission-response', async ({ sessionCode, approved, grantControl = false } = {}) => {
      try {
        const session = await SessionModel.findByCode(sessionCode);
        if (!session || session.host_user_id !== user.id) return;

        const { key, room } = getRoom(session.session_code);
        const updated = await SessionModel.updateStatus(
          session.id,
          approved ? 'active' : 'rejected',
          approved ? Boolean(grantControl) : false
        );

        room.controlGranted = Boolean(updated.control_granted);

        io.to(key).emit('session:permission-updated', {
          sessionCode: key,
          approved: Boolean(approved),
          controlGranted: room.controlGranted,
          status: updated.status
        });

        // Inform desktop agent explicitly about permission change
        if (room.agentSocketId) {
          io.to(room.agentSocketId).emit('agent:control-permission', {
            sessionCode: key,
            controlGranted: room.controlGranted
          });
        }

        if (!approved && session.guest_user_id) {
          emitToUser(io, session.guest_user_id, 'session:permission-updated', {
            sessionCode: key,
            approved: false,
            controlGranted: false,
            status: 'rejected'
          });
        }
      } catch (err) {
        console.error('session:permission-response error:', err.message);
      }
    });

    // Host toggles remote control permission live during an active session
    socket.on('session:toggle-control', async ({ sessionCode, grantControl } = {}) => {
      try {
        const session = await SessionModel.findByCode(sessionCode);
        if (!session || session.host_user_id !== user.id) return;

        const { key, room } = getRoom(session.session_code);
        await SessionModel.updateStatus(session.id, 'active', Boolean(grantControl));
        room.controlGranted = Boolean(grantControl);

        io.to(key).emit('session:control-changed', {
          sessionCode: key,
          controlGranted: room.controlGranted
        });

        if (room.agentSocketId) {
          io.to(room.agentSocketId).emit('agent:control-permission', {
            sessionCode: key,
            controlGranted: room.controlGranted
          });
        }
      } catch (err) {
        console.error('session:toggle-control error:', err.message);
      }
    });

    // Guest requests remote control during an active view-only session
    socket.on('session:request-control', async ({ sessionCode } = {}) => {
      try {
        const session = await SessionModel.findByCode(sessionCode);
        if (!session || session.guest_user_id !== user.id) return;
        const key = session.session_code.toUpperCase();
        emitToUser(io, session.host_user_id, 'session:control-request', {
          sessionCode: key,
          guestId: user.id,
          guestName: user.full_name
        });
      } catch (err) {
        console.error('session:request-control error:', err.message);
      }
    });

    // Notify room when host stops screen sharing so viewer doesn't freeze on last frame
    socket.on('screen:stopped', ({ sessionCode } = {}) => {
      if (!sessionCode) return;
      socket.to(String(sessionCode).toUpperCase()).emit('screen:stopped', {
        sessionCode: String(sessionCode).toUpperCase(),
        byName: user.full_name
      });
    });

    // WebRTC signaling (supports separate 'screen' and 'voice' channels)
    socket.on('webrtc:offer', ({ sessionCode, targetUserId, sdp, purpose = 'screen' } = {}) => {
      const payload = {
        sessionCode: sessionCode ? String(sessionCode).toUpperCase() : null,
        fromUserId: user.id,
        fromName: user.full_name,
        sdp,
        purpose
      };
      if (targetUserId) {
        emitToUser(io, targetUserId, 'webrtc:offer', payload);
      } else if (sessionCode) {
        socket.to(String(sessionCode).toUpperCase()).emit('webrtc:offer', payload);
      }
    });

    socket.on('webrtc:answer', ({ sessionCode, targetUserId, sdp, purpose = 'screen' } = {}) => {
      const payload = {
        sessionCode: sessionCode ? String(sessionCode).toUpperCase() : null,
        fromUserId: user.id,
        fromName: user.full_name,
        sdp,
        purpose
      };
      if (targetUserId) {
        emitToUser(io, targetUserId, 'webrtc:answer', payload);
      } else if (sessionCode) {
        socket.to(String(sessionCode).toUpperCase()).emit('webrtc:answer', payload);
      }
    });

    socket.on('webrtc:ice-candidate', ({ sessionCode, targetUserId, candidate, purpose = 'screen' } = {}) => {
      const payload = {
        sessionCode: sessionCode ? String(sessionCode).toUpperCase() : null,
        fromUserId: user.id,
        candidate,
        purpose
      };
      if (targetUserId) {
        emitToUser(io, targetUserId, 'webrtc:ice-candidate', payload);
      } else if (sessionCode) {
        socket.to(String(sessionCode).toUpperCase()).emit('webrtc:ice-candidate', payload);
      }
    });

    // Permission-controlled Remote Input Relay (Host's Desktop Agent executes real OS events)
    socket.on('remote:input', ({ sessionCode, event } = {}) => {
      if (!sessionCode || !event) return;
      const key = String(sessionCode).toUpperCase();
      const room = sessionRooms.get(key);
      if (!room) return;

      // Only the authorized guest can send remote control events, and only when granted
      if (!room.controlGranted || room.guestUserId !== user.id) {
        return;
      }

      if (room.agentSocketId) {
        io.to(room.agentSocketId).emit('agent:input', {
          sessionCode: key,
          fromUserId: user.id,
          event
        });
      } else if (room.hostSocketId) {
        // Forward to host browser so it can show visual cursor/indicator even before native agent attaches
        io.to(room.hostSocketId).emit('remote:input-preview', { event });
      }
    });

    // Host browser forwards validated RTCDataChannel input to its attached Desktop Agent
    socket.on('remote:host-forward-input', ({ sessionCode, event } = {}) => {
      if (!sessionCode || !event) return;
      const key = String(sessionCode).toUpperCase();
      const room = sessionRooms.get(key);
      if (!room || !room.controlGranted || room.hostUserId !== user.id) return;
      if (room.agentSocketId) {
        io.to(room.agentSocketId).emit('agent:input', {
          sessionCode: key,
          fromUserId: room.guestUserId,
          event
        });
      }
    });

    // Real-time session text chat
    socket.on('chat:message', ({ sessionCode, text } = {}) => {
      if (!sessionCode || typeof text !== 'string') return;
      const clean = text.trim().slice(0, 1000);
      if (!clean) return;
      const key = String(sessionCode).toUpperCase();
      io.to(key).emit('chat:message', {
        sessionCode: key,
        senderId: user.id,
        senderName: user.full_name,
        text: clean,
        timestamp: new Date().toISOString()
      });
    });

    // Built-in Voice Call Signaling
    socket.on('voice:call-request', async ({ sessionCode, targetUserId, callId } = {}) => {
      if (!targetUserId) return;
      const delivered = emitToUser(io, targetUserId, 'voice:incoming-call', {
        callId,
        sessionCode: sessionCode ? String(sessionCode).toUpperCase() : null,
        callerId: user.id,
        callerName: user.full_name,
        callerEmail: user.email
      });

      if (!delivered) {
        socket.emit('voice:call-unavailable', {
          callId,
          message: 'Recipient is currently offline.'
        });
        if (callId) {
          await CallModel.updateStatus(Number(callId), 'missed').catch(() => {});
        }
      }
    });

    socket.on('voice:call-accept', async ({ callId, callerId, sessionCode } = {}) => {
      if (callId) {
        await CallModel.updateStatus(Number(callId), 'active').catch(() => {});
      }
      if (callerId) {
        emitToUser(io, callerId, 'voice:call-accepted', {
          callId,
          sessionCode: sessionCode ? String(sessionCode).toUpperCase() : null,
          receiverId: user.id,
          receiverName: user.full_name
        });
      }
    });

    socket.on('voice:call-reject', async ({ callId, callerId } = {}) => {
      if (callId) {
        await CallModel.updateStatus(Number(callId), 'rejected').catch(() => {});
      }
      if (callerId) {
        emitToUser(io, callerId, 'voice:call-rejected', {
          callId,
          receiverId: user.id,
          receiverName: user.full_name
        });
      }
    });

    socket.on('voice:call-end', async ({ callId, targetUserId, sessionCode } = {}) => {
      if (callId) {
        await CallModel.updateStatus(Number(callId), 'ended').catch(() => {});
      }
      if (targetUserId) {
        emitToUser(io, targetUserId, 'voice:call-ended', {
          callId,
          sessionCode: sessionCode ? String(sessionCode).toUpperCase() : null,
          endedBy: user.id
        });
      } else if (sessionCode) {
        socket.to(String(sessionCode).toUpperCase()).emit('voice:call-ended', {
          callId,
          endedBy: user.id
        });
      }
    });

    socket.on('voice:mute-status', ({ targetUserId, sessionCode, muted } = {}) => {
      const payload = { userId: user.id, muted: Boolean(muted) };
      if (targetUserId) emitToUser(io, targetUserId, 'voice:peer-mute', payload);
      if (sessionCode) socket.to(String(sessionCode).toUpperCase()).emit('voice:peer-mute', payload);
    });

    // File Transfer Notification
    socket.on('file:notify', ({ sessionCode, targetUserId, file } = {}) => {
      const payload = { fromUserId: user.id, fromName: user.full_name, file };
      if (targetUserId) emitToUser(io, targetUserId, 'file:received', payload);
      if (sessionCode) socket.to(String(sessionCode).toUpperCase()).emit('file:received', payload);
    });

    // Session End / Secure Disconnect
    socket.on('session:end', async ({ sessionCode } = {}) => {
      if (!sessionCode) return;
      const key = String(sessionCode).toUpperCase();
      try {
        const session = await SessionModel.findByCode(key);
        if (session && (session.host_user_id === user.id || session.guest_user_id === user.id)) {
          await SessionModel.updateStatus(session.id, 'ended', false);
          if (session.host_device_id) {
            await DeviceModel.updateStatus(session.host_device_id, 'online');
          }
        }
      } catch (err) {
        console.error('session:end error:', err.message);
      }
      io.to(key).emit('session:ended', { sessionCode: key, endedBy: user.full_name });
      sessionRooms.delete(key);
    });

    socket.on('disconnect', async () => {
      removeUserSocket(user.id, socket.id);

      const devInfo = socketDevices.get(socket.id);
      if (devInfo) {
        socketDevices.delete(socket.id);
        await DeviceModel.updateStatus(devInfo.deviceId, 'offline').catch(() => {});
        io.emit('devices:changed', { remoteId: devInfo.remoteId, status: 'offline' });
      }

      if (socket.sessionCode) {
        const room = sessionRooms.get(socket.sessionCode);
        if (room) {
          if (room.agentSocketId === socket.id) {
            room.agentSocketId = null;
            io.to(socket.sessionCode).emit('agent:status', { connected: false });
          }
          if (room.hostSocketId === socket.id) room.hostSocketId = null;
          if (room.guestSocketId === socket.id) room.guestSocketId = null;
          socket.to(socket.sessionCode).emit('session:peer-left', {
            userId: user.id,
            fullName: user.full_name,
            role: socket.sessionRole
          });
          if (!room.hostSocketId && !room.guestSocketId && !room.agentSocketId) {
            sessionRooms.delete(socket.sessionCode);
          }
        }
      }

      io.emit('presence:update', {
        onlineUserIds: Array.from(userSockets.keys())
      });
    });
  });
}

module.exports = { registerSignaling };

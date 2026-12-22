/* ============================================================================
   RemoteConnect Pro — Remote Desktop + Integrated Voice Workspace
   ============================================================================ */

document.addEventListener('DOMContentLoaded', async () => {
  if (!window.UI.requireAuth()) return;
  window.UI.renderSidebar();

  const socket = await window.RCSocket.ensureAndConnect();
  const currentUser = window.API.getUser();
  window.UI.updateSidebarUser(currentUser);

  let currentSession = null;
  let role = null; // 'host' | 'guest'
  let peerUserId = null;
  let peerName = null;
  let controlGranted = false;
  let activeCallId = null;
  let micMuted = false;

  // UI elements
  const videoEl = document.getElementById('remote-video');
  const viewportEl = document.getElementById('remote-viewport');
  const placeholderEl = document.getElementById('viewport-placeholder');
  const broadcastingPanel = document.getElementById('broadcasting-panel');
  const toggleSelfPreviewBtn = document.getElementById('toggle-self-preview-btn');
  const stopShareInlineBtn = document.getElementById('stop-share-inline-btn');
  const overlayEl = document.getElementById('stream-overlay');
  const overlayText = document.getElementById('stream-overlay-text');
  const cursorIndicator = document.getElementById('cursor-indicator');

  const sessionCodeBadge = document.getElementById('session-code-badge');
  const copySessionBtn = document.getElementById('copy-session-btn');
  const connStateBadge = document.getElementById('conn-state-badge');
  const disconnectBtn = document.getElementById('disconnect-btn');

  const shareBtn = document.getElementById('share-screen-btn');
  const quickShareBtn = document.getElementById('quick-share-btn');
  const stopShareBtn = document.getElementById('stop-share-btn');
  const toggleControlBtn = document.getElementById('toggle-control-btn');
  const stopControlBtn = document.getElementById('stop-control-btn');
  const requestControlBtn = document.getElementById('request-control-btn');
  const controlBtnLabel = document.getElementById('control-btn-label');
  const placeholderTitle = document.getElementById('placeholder-title');
  const placeholderDesc = document.getElementById('placeholder-desc');
  const startVoiceBtn = document.getElementById('start-voice-btn');
  const muteInlineBtn = document.getElementById('mute-inline-btn');
  const enableAudioBtn = document.getElementById('enable-audio-btn');
  const endVoiceInlineBtn = document.getElementById('end-voice-inline-btn');
  const remoteAudioEl = document.getElementById('inline-remote-audio');

  const infoRole = document.getElementById('info-role');
  const infoPeer = document.getElementById('info-peer');
  const infoAgent = document.getElementById('info-agent');
  const infoVoice = document.getElementById('info-voice');
  const agentCmdBox = document.getElementById('agent-cmd-box');

  const rtc = new window.RCWebRTC(socket, {
    onLocalStream(stream) {
      videoEl.srcObject = stream;
      videoEl.muted = true;
      videoEl.classList.add('hidden');
      placeholderEl.classList.add('hidden');
      broadcastingPanel.classList.remove('hidden');
      overlayEl.classList.remove('hidden');
      overlayText.textContent = 'Sharing Your Screen';
      stopShareBtn.disabled = false;
      shareBtn.disabled = true;
      quickShareBtn.disabled = true;
      setConnBadge('online', 'Sharing Screen');
    },
    onLocalShareEnded() {
      resetVideoView();
      window.UI.toast('Screen sharing stopped.', 'info');
    },
    onRemoteScreenStream(stream) {
      videoEl.srcObject = stream;
      videoEl.muted = false;
      videoEl.classList.remove('hidden');
      broadcastingPanel.classList.add('hidden');
      placeholderEl.classList.add('hidden');
      overlayEl.classList.remove('hidden');
      overlayText.textContent = `Viewing ${peerName || 'Remote Screen'}`;
      videoEl.play().catch(() => {});
      setConnBadge('online', 'Connected');
    },
    onScreenState(state) {
      if (state === 'connected') setConnBadge('online', 'Connected');
      else if (state === 'connecting' || state === 'new') setConnBadge('busy', 'Connecting...');
      else if (state === 'disconnected') setConnBadge('busy', 'Reconnecting...');
      else if (state === 'failed') setConnBadge('offline', 'Disconnected');
    },
    onRemoteAudioStream(stream) {
      remoteAudioEl.srcObject = stream;
      remoteAudioEl.muted = false;
      remoteAudioEl.volume = 1;
      remoteAudioEl.play().then(() => {
        if (enableAudioBtn) enableAudioBtn.classList.add('hidden');
      }).catch(() => {
        if (enableAudioBtn) enableAudioBtn.classList.remove('hidden');
        window.UI.toast('Click "Enable Audio" to hear your peer.', 'warning');
      });
    },
    onVoiceState(state) {
      if (state === 'connected') {
        setVoiceActiveUI(true);
        setConnBadge('online', 'Connected');
      } else if (state === 'connecting' || state === 'new') {
        infoVoice.innerHTML = '<span class="badge badge-ringing">Connecting Audio...</span>';
      } else if (state === 'disconnected') {
        infoVoice.innerHTML = '<span class="badge badge-pending">Reconnecting Audio...</span>';
      } else if (state === 'closed' || state === 'failed') {
        setVoiceActiveUI(false);
        if (state === 'failed') {
          window.UI.toast('Voice connection failed. Check network/TURN settings.', 'error');
        }
      }
    },
    onDataMessage(msg) {
      if (!msg || typeof msg !== 'object') return;
      if (msg.channel === 'input' && role === 'host' && controlGranted && currentSession) {
        if (window.nexDesktop?.isElectron) {
          window.nexDesktop.sendInput(msg.event);
        } else {
          socket.emit('remote:host-forward-input', {
            sessionCode: currentSession.session_code,
            event: msg.event
          });
        }
      }
    }
  });

  function setConnBadge(kind, label) {
    const cls = kind === 'online' ? 'badge-online' : (kind === 'busy' ? 'badge-pending' : 'badge-offline');
    connStateBadge.className = `badge ${cls}`;
    connStateBadge.innerHTML = `<span class="status-dot ${kind}"></span>${window.UI.escapeHtml(label)}`;
  }

  function resetVideoView() {
    videoEl.srcObject = null;
    videoEl.classList.remove('hidden');
    broadcastingPanel.classList.add('hidden');
    placeholderEl.classList.remove('hidden');
    overlayEl.classList.add('hidden');
    stopShareBtn.disabled = true;
    shareBtn.disabled = !currentSession;
    quickShareBtn.disabled = !currentSession;
  }

  function updateControlUI() {
    controlBtnLabel.textContent = controlGranted ? 'Control: Enabled' : 'Control: Locked';
    toggleControlBtn.className = controlGranted ? 'btn btn-success btn-sm' : 'btn btn-glass btn-sm';
    if (window.nexDesktop?.isElectron) {
      window.nexDesktop.setControlEnabled(role === 'host' && controlGranted);
    }
    if (role === 'host' && currentSession) {
      toggleControlBtn.disabled = false;
      if (stopControlBtn) stopControlBtn.classList.toggle('hidden', !controlGranted);
      requestControlBtn.classList.add('hidden');
    } else if (role === 'guest' && currentSession) {
      toggleControlBtn.disabled = true;
      if (stopControlBtn) stopControlBtn.classList.add('hidden');
      requestControlBtn.classList.toggle('hidden', controlGranted);
    } else {
      toggleControlBtn.disabled = true;
      if (stopControlBtn) stopControlBtn.classList.add('hidden');
      requestControlBtn.classList.add('hidden');
    }
  }

  function setVoiceActiveUI(active) {
    if (active) {
      infoVoice.innerHTML = micMuted
        ? '<span class="badge badge-pending">Voice Connected (Muted)</span>'
        : '<span class="badge badge-active">Voice Connected</span>';
      startVoiceBtn.classList.add('hidden');
      muteInlineBtn.classList.remove('hidden');
      endVoiceInlineBtn.classList.remove('hidden');
    } else {
      infoVoice.innerHTML = '<span class="badge badge-offline">Idle</span>';
      startVoiceBtn.classList.remove('hidden');
      muteInlineBtn.classList.add('hidden');
      if (enableAudioBtn) enableAudioBtn.classList.add('hidden');
      endVoiceInlineBtn.classList.add('hidden');
      micMuted = false;
      muteInlineBtn.textContent = 'Mute Mic';
    }
  }

  async function loadAndAttachSession(sessionCode) {
    try {
      const res = await window.API.get(`/api/sessions/${encodeURIComponent(sessionCode)}`);
      currentSession = res.session;
      role = currentSession.host_user_id === currentUser.id ? 'host' : 'guest';
      peerUserId = role === 'host' ? currentSession.guest_user_id : currentSession.host_user_id;
      peerName = role === 'host' ? (currentSession.guest_name || null) : currentSession.host_name;
      controlGranted = Boolean(currentSession.control_granted);

      sessionCodeBadge.className = 'badge badge-info mono';
      sessionCodeBadge.textContent = currentSession.session_code;
      if (copySessionBtn) copySessionBtn.classList.remove('hidden');
      infoRole.textContent = role === 'host' ? 'Host (Your Computer)' : 'Guest (Remote Viewer)';
      infoPeer.textContent = peerName || 'Waiting for peer to join...';
      agentCmdBox.textContent = `npm run agent -- --session ${currentSession.session_code}`;

      if (role === 'host') {
        try {
          const ag = await window.API.post(`/api/sessions/${encodeURIComponent(currentSession.session_code)}/agent-token`, {});
          const serverOrigin = window.API.getBaseUrl() || window.location.origin;
          agentCmdBox.textContent = `npm run agent -- --server ${serverOrigin} --session ${currentSession.session_code} --token ${ag.agentToken}`;
        } catch {
          // keep fallback command
        }
      }

      disconnectBtn.classList.remove('hidden');
      shareBtn.disabled = false;
      quickShareBtn.disabled = false;
      startVoiceBtn.disabled = !peerUserId;
      updateControlUI();

      // Update URL cleanly without reloading
      const url = new URL(window.location.href);
      url.searchParams.set('session', currentSession.session_code);
      window.history.replaceState({}, '', url.toString());

      rtc.setContext({ sessionCode: currentSession.session_code, targetUserId: peerUserId });

      socket.emit('session:join-room', { sessionCode: currentSession.session_code, role }, (ack) => {
        if (!ack?.ok) {
          window.UI.toast(ack?.message || 'Unable to join session room.', 'error');
          return;
        }
        controlGranted = Boolean(ack.controlGranted);
        peerUserId = ack.peerUserId || peerUserId;
        peerName = ack.peerName || peerName;
        infoPeer.textContent = peerName || 'Waiting for peer...';
        startVoiceBtn.disabled = !peerUserId;
        rtc.setContext({ targetUserId: peerUserId });
        updateControlUI();

        if (ack.agentConnected) {
          infoAgent.innerHTML = '<span class="badge badge-online">Attached</span>';
        }
        if (ack.peerPresent) {
          setConnBadge('busy', 'Peer Joined — Ready');
          if (role === 'host' && placeholderTitle) {
            placeholderTitle.textContent = 'Peer Joined';
            placeholderDesc.innerHTML = 'Your peer is in the session. Click <strong>Start Sharing</strong> below to share your desktop screen.';
          } else if (role === 'guest' && placeholderTitle) {
            placeholderTitle.textContent = 'Joined Session';
            placeholderDesc.innerHTML = 'Waiting for the host to click <strong>Start Sharing</strong> their screen...';
          }
        } else {
          setConnBadge('busy', role === 'host' ? 'Waiting for peer' : 'Connecting to Host...');
        }
      });

      // Handle pending accepted call from global modal redirect
      const pendingCallRaw = sessionStorage.getItem('rc_accept_call');
      if (pendingCallRaw) {
        sessionStorage.removeItem('rc_accept_call');
        const callData = JSON.parse(pendingCallRaw);
        activeCallId = callData.callId;
        peerUserId = callData.callerId;
        rtc.setContext({ targetUserId: peerUserId, sessionCode: currentSession.session_code });
        await rtc.acquireMic();
        socket.emit('voice:call-accept', {
          callId: activeCallId,
          callerId: callData.callerId,
          sessionCode: currentSession.session_code
        });
        setVoiceActiveUI(true);
      }
    } catch (err) {
      window.UI.toast(err.message || 'Could not load session.', 'error');
    }
  }

  /* -------- Remote Mouse & Keyboard Input Capture (Guest -> Host Agent) -------- */
  function getNormalizedCoords(e) {
    const rect = videoEl.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const x = (e.clientX - rect.left) / rect.width;
    const y = (e.clientY - rect.top) / rect.height;
    if (x < 0 || x > 1 || y < 0 || y > 1) return null;
    return { x, y };
  }

  function emitRemoteInput(event) {
    if (!currentSession || role !== 'guest' || !controlGranted) return;
    // Prefer low-latency RTCDataChannel; fall back to Socket.IO relay if DataChannel isn't open yet
    const sentOverDC = rtc.sendDataMessage({ channel: 'input', event });
    if (!sentOverDC) {
      socket.emit('remote:input', { sessionCode: currentSession.session_code, event });
    }
  }

  videoEl.addEventListener('mousemove', (e) => {
    const coords = getNormalizedCoords(e);
    if (!coords) return;
    emitRemoteInput({ type: 'mousemove', x: coords.x, y: coords.y });
  });
  videoEl.addEventListener('mousedown', (e) => {
    const coords = getNormalizedCoords(e);
    if (!coords) return;
    viewportEl.focus();
    emitRemoteInput({ type: 'mousedown', x: coords.x, y: coords.y, button: e.button });
  });
  videoEl.addEventListener('mouseup', (e) => {
    const coords = getNormalizedCoords(e);
    if (!coords) return;
    emitRemoteInput({ type: 'mouseup', x: coords.x, y: coords.y, button: e.button });
  });
  videoEl.addEventListener('dblclick', (e) => {
    const coords = getNormalizedCoords(e);
    if (!coords) return;
    emitRemoteInput({ type: 'dblclick', x: coords.x, y: coords.y });
  });
  videoEl.addEventListener('wheel', (e) => {
    if (!currentSession || role !== 'guest' || !controlGranted) return;
    e.preventDefault();
    emitRemoteInput({ type: 'wheel', deltaY: e.deltaY });
  }, { passive: false });
  videoEl.addEventListener('contextmenu', (e) => {
    if (role === 'guest' && controlGranted) e.preventDefault();
  });

  viewportEl.addEventListener('keydown', (e) => {
    if (!currentSession || role !== 'guest' || !controlGranted) return;
    e.preventDefault();
    emitRemoteInput({
      type: 'keydown',
      key: e.key,
      ctrlKey: e.ctrlKey,
      altKey: e.altKey,
      shiftKey: e.shiftKey,
      metaKey: e.metaKey
    });
  });
  viewportEl.addEventListener('keyup', (e) => {
    if (!currentSession || role !== 'guest' || !controlGranted) return;
    e.preventDefault();
    emitRemoteInput({ type: 'keyup', key: e.key });
  });

  /* -------- Socket Signaling Events -------- */
  socket.on('connect', () => {
    if (currentSession && role) {
      socket.emit('session:join-room', { sessionCode: currentSession.session_code, role });
    }
  });

  socket.on('screen:stopped', ({ byName }) => {
    if (role === 'guest') {
      resetVideoView();
      if (placeholderTitle) placeholderTitle.textContent = 'Screen Sharing Stopped';
      if (placeholderDesc) placeholderDesc.textContent = `${byName || 'The host'} stopped sharing their screen.`;
      window.UI.toast('Host stopped screen sharing.', 'info');
    }
  });

  socket.on('session:control-request', (req) => {
    if (role !== 'host') return;
    const modal = document.getElementById('control-request-modal');
    document.getElementById('ctrl-guest-name').textContent = req.guestName || 'Your peer';
    document.getElementById('ctrl-session-code').textContent = req.sessionCode;
    modal.classList.remove('hidden');

    document.getElementById('ctrl-approve-btn').onclick = () => {
      modal.classList.add('hidden');
      socket.emit('session:toggle-control', { sessionCode: req.sessionCode, grantControl: true });
    };
    document.getElementById('ctrl-decline-btn').onclick = () => {
      modal.classList.add('hidden');
      socket.emit('session:toggle-control', { sessionCode: req.sessionCode, grantControl: false });
    };
  });

  socket.on('session:peer-joined', (data) => {
    if (data.role !== 'agent') {
      peerUserId = data.userId;
      peerName = data.fullName;
      infoPeer.textContent = peerName;
      startVoiceBtn.disabled = false;
      rtc.setContext({ targetUserId: peerUserId });
      setConnBadge('online', 'Peer Connected');
      window.UI.toast(`${peerName} joined the session.`, 'success');
    }
  });

  socket.on('session:peer-left', (data) => {
    if (data.role !== 'agent') {
      window.UI.toast(`${data.fullName} disconnected from the session.`, 'warning');
      setConnBadge('offline', 'Peer Left');
    }
  });

  socket.on('agent:status', ({ connected }) => {
    infoAgent.innerHTML = connected
      ? '<span class="badge badge-online">Attached</span>'
      : '<span class="badge badge-offline">Not Attached</span>';
    window.UI.toast(connected ? 'Desktop Control Agent attached! Native control ready.' : 'Desktop Control Agent disconnected.', connected ? 'success' : 'warning');
  });

  socket.on('remote:input-preview', ({ event }) => {
    if (role !== 'host' || !event || event.x === undefined) return;
    cursorIndicator.classList.remove('hidden');
    cursorIndicator.style.left = `${event.x * 100}%`;
    cursorIndicator.style.top = `${event.y * 100}%`;
  });

  socket.on('session:permission-request', (req) => {
    if (role !== 'host') return;
    const modal = document.getElementById('permission-modal');
    document.getElementById('perm-guest-name').textContent = req.guestName;
    document.getElementById('perm-session-code').textContent = req.sessionCode;
    modal.classList.remove('hidden');

    peerUserId = req.guestId;
    peerName = req.guestName;
    rtc.setContext({ targetUserId: peerUserId });

    document.getElementById('perm-accept-btn').onclick = () => {
      const grantControl = document.getElementById('perm-grant-control').checked;
      modal.classList.add('hidden');
      controlGranted = grantControl;
      updateControlUI();
      socket.emit('session:permission-response', {
        sessionCode: req.sessionCode,
        approved: true,
        grantControl
      });
      infoPeer.textContent = req.guestName;
      startVoiceBtn.disabled = false;
      window.UI.toast(`Approved ${req.guestName}. Click "Share Screen" to start streaming.`, 'success');
    };

    document.getElementById('perm-reject-btn').onclick = () => {
      modal.classList.add('hidden');
      socket.emit('session:permission-response', {
        sessionCode: req.sessionCode,
        approved: false,
        grantControl: false
      });
    };
  });

  socket.on('session:permission-updated', (data) => {
    controlGranted = Boolean(data.controlGranted);
    updateControlUI();
    if (data.approved) {
      setConnBadge('online', 'Approved');
      window.UI.toast(
        controlGranted ? 'Host approved connection with remote control!' : 'Host approved view-only access.',
        'success'
      );
    } else {
      setConnBadge('offline', 'Rejected');
      window.UI.toast('Host rejected the connection request.', 'error');
    }
  });

  socket.on('session:control-changed', (data) => {
    controlGranted = Boolean(data.controlGranted);
    updateControlUI();
    window.UI.toast(
      controlGranted ? 'Remote control has been GRANTED.' : 'Remote control has been LOCKED.',
      controlGranted ? 'success' : 'warning'
    );
  });

  socket.on('session:ended', ({ endedBy }) => {
    rtc.destroy();
    resetVideoView();
    setVoiceActiveUI(false);
    setConnBadge('offline', 'Session Ended');
    window.UI.toast(`Session ended by ${endedBy || 'peer'}.`, 'info');
    currentSession = null;
    disconnectBtn.classList.add('hidden');
  });

  // Inline voice call signaling handler
  window.onPageIncomingCall = (payload) => {
    window.UI.showIncomingCallModal({
      callerName: payload.callerName,
      sessionCode: payload.sessionCode,
      onAccept: async () => {
        try {
          activeCallId = payload.callId;
          peerUserId = payload.callerId;
          rtc.setContext({ targetUserId: peerUserId, sessionCode: currentSession?.session_code || null });
          await rtc.acquireMic();
          socket.emit('voice:call-accept', {
            callId: activeCallId,
            callerId: payload.callerId,
            sessionCode: currentSession?.session_code || null
          });
          setVoiceActiveUI(true);
        } catch (err) {
          window.UI.toast(`Microphone error: ${err.message}`, 'error');
        }
      },
      onReject: () => {
        socket.emit('voice:call-reject', { callId: payload.callId, callerId: payload.callerId });
      }
    });
  };

  socket.on('voice:call-accepted', async ({ callId, receiverId }) => {
    activeCallId = callId;
    try {
      await rtc.startVoiceOffer(receiverId, currentSession?.session_code || null);
      setVoiceActiveUI(true);
      window.UI.toast('Voice call connected!', 'success');
    } catch (err) {
      window.UI.toast(`Could not start audio: ${err.message}`, 'error');
    }
  });

  socket.on('voice:call-rejected', () => {
    window.UI.toast('Voice call was declined.', 'warning');
    setVoiceActiveUI(false);
  });

  socket.on('voice:call-ended', () => {
    rtc.endVoice();
    setVoiceActiveUI(false);
    activeCallId = null;
    window.UI.toast('Voice call ended.', 'info');
  });

  /* -------- Button Event Bindings -------- */
  document.getElementById('host-create-btn').addEventListener('click', async () => {
    try {
      const res = await window.API.post('/api/sessions/create', {});
      await loadAndAttachSession(res.session.session_code);
      window.UI.toast(`Hosting session ${res.session.session_code}. Share this code with your peer!`, 'success', 5000);
    } catch (err) {
      window.UI.toast(err.message, 'error');
    }
  });

  document.getElementById('join-session-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const code = document.getElementById('remote-code-input').value.trim();
    if (!code) return;
    try {
      const res = await window.API.post('/api/sessions/join', { sessionCode: code });
      await loadAndAttachSession(res.session.session_code);
    } catch (err) {
      window.UI.toast(err.message, 'error');
    }
  });

  async function doShare() {
    try {
      await rtc.startScreenShare();
      window.UI.toast('Screen sharing started.', 'success');
    } catch (err) {
      window.UI.toast(err.message || 'Screen share cancelled or blocked.', 'warning');
    }
  }
  shareBtn.addEventListener('click', doShare);
  quickShareBtn.addEventListener('click', doShare);

  stopShareBtn.addEventListener('click', () => {
    rtc.stopScreenShare();
    resetVideoView();
  });

  if (stopShareInlineBtn) {
    stopShareInlineBtn.addEventListener('click', () => {
      rtc.stopScreenShare();
      resetVideoView();
    });
  }

  if (toggleSelfPreviewBtn) {
    toggleSelfPreviewBtn.addEventListener('click', () => {
      const hidden = videoEl.classList.toggle('hidden');
      broadcastingPanel.classList.toggle('hidden', !hidden);
    });
  }

  toggleControlBtn.addEventListener('click', () => {
    if (!currentSession || role !== 'host') return;
    const next = !controlGranted;
    socket.emit('session:toggle-control', {
      sessionCode: currentSession.session_code,
      grantControl: next
    });
  });

  if (stopControlBtn) {
    stopControlBtn.addEventListener('click', () => {
      if (!currentSession || role !== 'host') return;
      socket.emit('session:toggle-control', {
        sessionCode: currentSession.session_code,
        grantControl: false
      });
    });
  }

  // Real-Time Session Chat
  const chatMessages = document.getElementById('chat-messages');
  const chatForm = document.getElementById('chat-form');
  const chatInput = document.getElementById('chat-input');

  function appendChatMessage({ senderId, senderName, text, timestamp }) {
    const empty = document.getElementById('chat-empty');
    if (empty) empty.remove();
    const isMe = senderId === currentUser?.id;
    const time = timestamp ? new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
    const item = document.createElement('div');
    item.style.cssText = `padding:7px 10px;border-radius:8px;background:${isMe ? 'rgba(255,46,147,0.18)' : 'rgba(255,255,255,0.06)'};border:1px solid ${isMe ? 'rgba(255,46,147,0.4)' : 'rgba(255,255,255,0.1)'};`;
    item.innerHTML = `<div class="xs" style="color:#CBD5E1;display:flex;justify-content:space-between;gap:8px;"><strong>${window.UI.escapeHtml(isMe ? 'You' : (senderName || 'Peer'))}</strong><span>${window.UI.escapeHtml(time)}</span></div><div class="small" style="color:#FFFFFF;margin-top:2px;word-break:break-word;">${window.UI.escapeHtml(text)}</div>`;
    chatMessages.appendChild(item);
    chatMessages.scrollTop = chatMessages.scrollHeight;
  }

  socket.on('chat:message', appendChatMessage);

  if (chatForm) {
    chatForm.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!currentSession) return window.UI.toast('Join or start a session first to chat.', 'warning');
      const text = chatInput.value.trim();
      if (!text) return;
      socket.emit('chat:message', { sessionCode: currentSession.session_code, text });
      chatInput.value = '';
    });
  }

  if (requestControlBtn) {
    requestControlBtn.addEventListener('click', () => {
      if (!currentSession || role !== 'guest') return;
      socket.emit('session:request-control', { sessionCode: currentSession.session_code });
      window.UI.toast('Control request sent to host. Waiting for approval...', 'info');
    });
  }

  document.getElementById('fullscreen-btn').addEventListener('click', () => {
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else {
      viewportEl.requestFullscreen().catch(() => window.UI.toast('Fullscreen not supported.', 'warning'));
    }
  });

  startVoiceBtn.addEventListener('click', async () => {
    if (!peerUserId) return window.UI.toast('Wait for a peer to join before starting a call.', 'warning');
    try {
      const res = await window.API.post('/api/calls/start', {
        sessionCode: currentSession?.session_code,
        receiverId: peerUserId
      });
      activeCallId = res.call.id;
      socket.emit('voice:call-request', {
        sessionCode: currentSession?.session_code,
        targetUserId: peerUserId,
        callId: activeCallId
      });
      infoVoice.innerHTML = '<span class="badge badge-ringing">Calling...</span>';
      window.UI.toast('Ringing peer...', 'info');
    } catch (err) {
      window.UI.toast(err.message, 'error');
    }
  });

  muteInlineBtn.addEventListener('click', () => {
    micMuted = !micMuted;
    rtc.setMicMuted(micMuted);
    muteInlineBtn.textContent = micMuted ? 'Unmute Mic' : 'Mute Mic';
    setVoiceActiveUI(true);
  });

  if (enableAudioBtn) {
    enableAudioBtn.addEventListener('click', () => {
      remoteAudioEl.muted = false;
      remoteAudioEl.play().then(() => {
        enableAudioBtn.classList.add('hidden');
        window.UI.toast('Audio playback enabled.', 'success');
      }).catch((err) => {
        window.UI.toast(`Could not play audio: ${err.message}`, 'error');
      });
    });
  }

  endVoiceInlineBtn.addEventListener('click', () => {
    socket.emit('voice:call-end', {
      callId: activeCallId,
      targetUserId: peerUserId,
      sessionCode: currentSession?.session_code
    });
    rtc.endVoice();
    setVoiceActiveUI(false);
    activeCallId = null;
  });

  disconnectBtn.addEventListener('click', async () => {
    if (!currentSession) return;
    if (!window.confirm(`Disconnect from session ${currentSession.session_code}?`)) return;
    const code = currentSession.session_code;
    socket.emit('session:end', { sessionCode: code });
    await window.API.post(`/api/sessions/${encodeURIComponent(code)}/end`).catch(() => {});
    rtc.destroy();
    resetVideoView();
    setVoiceActiveUI(false);
    currentSession = null;
    sessionCodeBadge.textContent = 'No Active Session';
    sessionCodeBadge.className = 'badge badge-offline mono';
    if (copySessionBtn) copySessionBtn.classList.add('hidden');
    disconnectBtn.classList.add('hidden');
    setConnBadge('offline', 'Disconnected');
  });

  if (copySessionBtn) {
    copySessionBtn.addEventListener('click', () => {
      if (currentSession) window.UI.copyText(currentSession.session_code, `Copied Code ID: ${currentSession.session_code}`);
    });
  }

  document.getElementById('copy-agent-cmd').addEventListener('click', () => {
    window.UI.copyText(agentCmdBox.textContent.trim(), 'Copied Desktop Agent command.');
  });

  const quickSendFileBtn = document.getElementById('quick-send-file-btn');
  if (quickSendFileBtn) quickSendFileBtn.addEventListener('click', async () => {
    const fileInput = document.getElementById('quick-file-input');
    const file = fileInput.files?.[0];
    if (!file) return window.UI.toast('Select a file first.', 'warning');

    const wrap = document.getElementById('quick-file-progress-wrap');
    const bar = document.getElementById('quick-file-progress');
    wrap.classList.remove('hidden');
    bar.style.width = '0%';

    const fd = new FormData();
    fd.append('file', file);
    if (currentSession) fd.append('sessionCode', currentSession.session_code);
    if (peerUserId) fd.append('receiverId', String(peerUserId));

    try {
      const res = await window.API.uploadWithProgress('/api/files/upload', fd, (pct) => {
        bar.style.width = `${pct}%`;
      });
      socket.emit('file:notify', {
        sessionCode: currentSession?.session_code,
        targetUserId: peerUserId,
        file: res.file
      });
      window.UI.toast(`Sent "${file.name}" successfully.`, 'success');
      fileInput.value = '';
    } catch (err) {
      window.UI.toast(err.message, 'error');
    } finally {
      setTimeout(() => wrap.classList.add('hidden'), 1200);
    }
  });

  // Auto-load session from query string
  const params = new URLSearchParams(window.location.search);
  const initialSession = params.get('session');
  if (initialSession) {
    await loadAndAttachSession(initialSession);
  }
});

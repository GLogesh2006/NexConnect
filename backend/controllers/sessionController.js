const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const SessionModel = require('../models/sessionModel');
const DeviceModel = require('../models/deviceModel');
const ActivityModel = require('../models/activityModel');
const UserModel = require('../models/userModel');

const JWT_SECRET = process.env.JWT_SECRET || 'dev_insecure_change_me_in_env';

const SessionController = {
  async createSession(req, res, next) {
    try {
      const { deviceId } = req.body;
      let hostDevice = null;

      if (deviceId) {
        hostDevice = await DeviceModel.findById(Number(deviceId));
        if (!hostDevice || hostDevice.user_id !== req.user.id) {
          return res.status(404).json({
            success: false,
            message: 'Selected device not found.'
          });
        }
      } else {
        const myDevices = await DeviceModel.listByUser(req.user.id);
        hostDevice = myDevices[0] || null;
      }

      const session = await SessionModel.create({
        hostUserId: req.user.id,
        hostDeviceId: hostDevice ? hostDevice.id : null,
        status: 'waiting'
      });

      if (hostDevice) {
        await DeviceModel.updateStatus(hostDevice.id, 'online');
      }

      await ActivityModel.log({
        userId: req.user.id,
        activityType: 'SESSION_CREATED',
        description: `Created remote session ${session.session_code}`,
        ipAddress: req.ip
      });

      return res.status(201).json({
        success: true,
        message: 'Remote session created.',
        session
      });
    } catch (err) {
      return next(err);
    }
  },

  async joinSession(req, res, next) {
    try {
      const rawCode = String(req.body.sessionCode || req.body.remoteId || '').trim();
      if (!rawCode) {
        return res.status(400).json({
          success: false,
          message: 'Please enter a valid Session Code or Remote ID.'
        });
      }

      // First try exact session_code match
      let session = await SessionModel.findByCode(rawCode);

      // If not found, allow connecting directly via a device's Remote ID
      if (!session) {
        const targetDevice = await DeviceModel.findByRemoteId(rawCode);
        if (!targetDevice) {
          return res.status(404).json({
            success: false,
            message: 'No active session or registered device found for that ID.'
          });
        }

        if (targetDevice.user_id === req.user.id) {
          return res.status(400).json({
            success: false,
            message: 'Cannot start a remote connection to your own device from the same account.'
          });
        }

        session = await SessionModel.create({
          hostUserId: targetDevice.user_id,
          hostDeviceId: targetDevice.id,
          status: 'pending_permission'
        });
        session = await SessionModel.setGuestAndStatus(session.id, req.user.id, 'pending_permission');
      } else {
        if (session.status === 'ended' || session.status === 'rejected') {
          return res.status(400).json({
            success: false,
            message: 'This session has already ended. Please request a new Session ID.'
          });
        }

        if (session.host_user_id !== req.user.id) {
          session = await SessionModel.setGuestAndStatus(
            session.id,
            req.user.id,
            session.require_control_permission ? 'pending_permission' : 'active'
          );
        }
      }

      if (session.host_device_id) {
        await DeviceModel.updateStatus(session.host_device_id, 'in_session');
      }

      await ActivityModel.log({
        userId: req.user.id,
        activityType: 'SESSION_JOINED',
        description: `Requested connection to session ${session.session_code}`,
        ipAddress: req.ip
      });

      return res.json({
        success: true,
        message: 'Connection request created. Waiting for host permission.',
        session
      });
    } catch (err) {
      return next(err);
    }
  },

  async getSessionByCode(req, res, next) {
    try {
      const session = await SessionModel.findByCode(req.params.sessionCode);
      if (!session) {
        return res.status(404).json({
          success: false,
          message: 'Session not found.'
        });
      }

      const isParticipant =
        session.host_user_id === req.user.id ||
        session.guest_user_id === req.user.id;

      if (!isParticipant) {
        return res.status(403).json({
          success: false,
          message: 'You are not authorized to view this session.'
        });
      }

      return res.json({
        success: true,
        session
      });
    } catch (err) {
      return next(err);
    }
  },

  async respondPermission(req, res, next) {
    try {
      const { approved, grantControl = false } = req.body;
      const session = await SessionModel.findByCode(req.params.sessionCode);
      if (!session) {
        return res.status(404).json({
          success: false,
          message: 'Session not found.'
        });
      }

      if (session.host_user_id !== req.user.id) {
        return res.status(403).json({
          success: false,
          message: 'Only the host can approve or reject remote access.'
        });
      }

      const updated = await SessionModel.updateStatus(
        session.id,
        approved ? 'active' : 'rejected',
        approved ? Boolean(grantControl) : false
      );

      if (!approved && session.host_device_id) {
        await DeviceModel.updateStatus(session.host_device_id, 'online');
      }

      await ActivityModel.log({
        userId: req.user.id,
        activityType: approved ? 'SESSION_APPROVED' : 'SESSION_REJECTED',
        description: `${approved ? 'Approved' : 'Rejected'} remote session ${session.session_code}${approved && grantControl ? ' with control' : ''}`,
        ipAddress: req.ip
      });

      return res.json({
        success: true,
        session: updated
      });
    } catch (err) {
      return next(err);
    }
  },

  async endSession(req, res, next) {
    try {
      const session = await SessionModel.findByCode(req.params.sessionCode);
      if (!session) {
        return res.status(404).json({
          success: false,
          message: 'Session not found.'
        });
      }

      if (session.host_user_id !== req.user.id && session.guest_user_id !== req.user.id) {
        return res.status(403).json({
          success: false,
          message: 'Not authorized to end this session.'
        });
      }

      const updated = await SessionModel.updateStatus(session.id, 'ended', false);
      if (session.host_device_id) {
        await DeviceModel.updateStatus(session.host_device_id, 'online');
      }

      await ActivityModel.log({
        userId: req.user.id,
        activityType: 'SESSION_ENDED',
        description: `Ended remote session ${session.session_code}`,
        ipAddress: req.ip
      });

      return res.json({
        success: true,
        message: 'Session ended.',
        session: updated
      });
    } catch (err) {
      return next(err);
    }
  },

  async getHistory(req, res, next) {
    try {
      const sessions = await SessionModel.historyByUser(req.user.id, req.query.limit);
      return res.json({
        success: true,
        sessions
      });
    } catch (err) {
      return next(err);
    }
  },

  async createAgentToken(req, res, next) {
    try {
      const session = await SessionModel.findByCode(req.params.sessionCode);
      if (!session) {
        return res.status(404).json({ success: false, message: 'Session not found.' });
      }
      if (session.host_user_id !== req.user.id) {
        return res.status(403).json({
          success: false,
          message: 'Only the host can generate a Desktop Agent pairing token.'
        });
      }

      const jti = crypto.randomUUID();
      const agentToken = jwt.sign(
        { sub: req.user.id, email: req.user.email, jti, scope: 'agent', sessionCode: session.session_code },
        JWT_SECRET,
        { expiresIn: '2h' }
      );
      const decoded = jwt.decode(agentToken);
      await UserModel.storeTokenSession({
        userId: req.user.id,
        jti,
        expiresAt: new Date(decoded.exp * 1000)
      });

      return res.json({
        success: true,
        agentToken,
        sessionCode: session.session_code
      });
    } catch (err) {
      return next(err);
    }
  }
};

module.exports = SessionController;

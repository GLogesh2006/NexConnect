const CallModel = require('../models/callModel');
const SessionModel = require('../models/sessionModel');
const DeviceModel = require('../models/deviceModel');
const ActivityModel = require('../models/activityModel');

const CallController = {
  async startCall(req, res, next) {
    try {
      let { sessionId, sessionCode, receiverId, remoteId } = req.body;
      let resolvedSession = null;

      if (sessionCode) {
        resolvedSession = await SessionModel.findByCode(sessionCode);
        if (resolvedSession) {
          sessionId = resolvedSession.id;
          if (!receiverId) {
            receiverId =
              resolvedSession.host_user_id === req.user.id
                ? resolvedSession.guest_user_id
                : resolvedSession.host_user_id;
          }
        }
      }

      if (!receiverId && remoteId) {
        const device = await DeviceModel.findByRemoteId(remoteId);
        if (device) receiverId = device.user_id;
      }

      if (!receiverId) {
        return res.status(400).json({
          success: false,
          message: 'A receiver or active remote session with a connected peer is required.'
        });
      }

      if (Number(receiverId) === req.user.id) {
        return res.status(400).json({
          success: false,
          message: 'Cannot place a voice call to yourself.'
        });
      }

      const call = await CallModel.create({
        sessionId: sessionId ? Number(sessionId) : null,
        callerId: req.user.id,
        receiverId: Number(receiverId),
        callStatus: 'ringing'
      });

      await ActivityModel.log({
        userId: req.user.id,
        activityType: 'VOICE_CALL_STARTED',
        description: `Initiated voice call #${call.id}`,
        ipAddress: req.ip
      });

      return res.status(201).json({
        success: true,
        call
      });
    } catch (err) {
      return next(err);
    }
  },

  async respondCall(req, res, next) {
    try {
      const id = Number(req.params.id);
      const { action } = req.body; // 'accept' | 'reject'
      const call = await CallModel.findById(id);

      if (!call) {
        return res.status(404).json({
          success: false,
          message: 'Call record not found.'
        });
      }

      if (call.receiver_id !== req.user.id && call.caller_id !== req.user.id) {
        return res.status(403).json({
          success: false,
          message: 'Unauthorized call action.'
        });
      }

      const newStatus = action === 'accept' ? 'active' : 'rejected';
      const updated = await CallModel.updateStatus(id, newStatus);
      return res.json({
        success: true,
        call: updated
      });
    } catch (err) {
      return next(err);
    }
  },

  async endCall(req, res, next) {
    try {
      const { callId, status = 'ended' } = req.body;
      const call = await CallModel.findById(Number(callId));

      if (!call) {
        return res.status(404).json({
          success: false,
          message: 'Call record not found.'
        });
      }

      if (call.caller_id !== req.user.id && call.receiver_id !== req.user.id) {
        return res.status(403).json({
          success: false,
          message: 'Not authorized to end this call.'
        });
      }

      const safeStatus = ['ended', 'rejected', 'missed'].includes(status) ? status : 'ended';
      const updated = await CallModel.updateStatus(call.id, safeStatus);

      await ActivityModel.log({
        userId: req.user.id,
        activityType: 'VOICE_CALL_ENDED',
        description: `Ended voice call #${call.id} (${safeStatus})`,
        ipAddress: req.ip
      });

      return res.json({
        success: true,
        call: updated
      });
    } catch (err) {
      return next(err);
    }
  },

  async getHistory(req, res, next) {
    try {
      const calls = await CallModel.historyByUser(req.user.id, req.query.limit);
      return res.json({
        success: true,
        calls
      });
    } catch (err) {
      return next(err);
    }
  }
};

module.exports = CallController;

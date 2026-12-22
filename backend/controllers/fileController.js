const path = require('path');
const fs = require('fs');
const FileModel = require('../models/fileModel');
const SessionModel = require('../models/sessionModel');
const ActivityModel = require('../models/activityModel');
const { UPLOAD_DIR } = require('../middleware/upload');

const FileController = {
  async uploadFile(req, res, next) {
    try {
      if (!req.file) {
        return res.status(400).json({
          success: false,
          message: 'Please attach a file to upload.'
        });
      }

      let sessionId = req.body.sessionId ? Number(req.body.sessionId) : null;
      let receiverId = req.body.receiverId ? Number(req.body.receiverId) : null;

      if (req.body.sessionCode) {
        const session = await SessionModel.findByCode(req.body.sessionCode);
        if (session) {
          sessionId = session.id;
          if (!receiverId) {
            receiverId =
              session.host_user_id === req.user.id
                ? session.guest_user_id
                : session.host_user_id;
          }
        }
      }

      const originalName = path.basename(req.file.originalname || 'file').slice(0, 255);

      const record = await FileModel.create({
        sessionId,
        senderId: req.user.id,
        receiverId,
        fileName: originalName,
        storedName: req.file.filename,
        mimeType: req.file.mimetype || 'application/octet-stream',
        fileSize: req.file.size,
        transferStatus: 'completed'
      });

      await ActivityModel.log({
        userId: req.user.id,
        activityType: 'FILE_UPLOADED',
        description: `Uploaded "${originalName}" (${req.file.size} bytes)`,
        ipAddress: req.ip
      });

      return res.status(201).json({
        success: true,
        message: 'File uploaded and recorded successfully.',
        file: {
          id: record.id,
          session_id: record.session_id,
          session_code: record.session_code,
          sender_id: record.sender_id,
          sender_name: record.sender_name,
          receiver_id: record.receiver_id,
          receiver_name: record.receiver_name,
          file_name: record.file_name,
          mime_type: record.mime_type,
          file_size: record.file_size,
          transfer_status: record.transfer_status,
          created_at: record.created_at
        }
      });
    } catch (err) {
      return next(err);
    }
  },

  async getHistory(req, res, next) {
    try {
      const files = await FileModel.historyByUser(req.user.id, req.query.limit);
      return res.json({
        success: true,
        files
      });
    } catch (err) {
      return next(err);
    }
  },

  async downloadFile(req, res, next) {
    try {
      const id = Number(req.params.id);
      const record = await FileModel.findById(id);

      if (!record || record.transfer_status === 'deleted') {
        return res.status(404).json({
          success: false,
          message: 'File not found.'
        });
      }

      if (record.sender_id !== req.user.id && record.receiver_id !== req.user.id) {
        return res.status(403).json({
          success: false,
          message: 'You do not have permission to download this file.'
        });
      }

      const resolvedPath = path.resolve(UPLOAD_DIR, path.basename(record.stored_name));
      if (!resolvedPath.startsWith(UPLOAD_DIR) || !fs.existsSync(resolvedPath)) {
        return res.status(404).json({
          success: false,
          message: 'Stored file is no longer available on disk.'
        });
      }

      res.setHeader('Content-Type', record.mime_type || 'application/octet-stream');
      return res.download(resolvedPath, record.file_name);
    } catch (err) {
      return next(err);
    }
  },

  async deleteFile(req, res, next) {
    try {
      const id = Number(req.params.id);
      const record = await FileModel.findById(id);

      if (!record || record.transfer_status === 'deleted') {
        return res.status(404).json({
          success: false,
          message: 'File not found.'
        });
      }

      if (record.sender_id !== req.user.id) {
        return res.status(403).json({
          success: false,
          message: 'Only the sender can delete this uploaded file.'
        });
      }

      const resolvedPath = path.resolve(UPLOAD_DIR, path.basename(record.stored_name));
      if (resolvedPath.startsWith(UPLOAD_DIR) && fs.existsSync(resolvedPath)) {
        fs.unlinkSync(resolvedPath);
      }

      await FileModel.markDeleted(id);
      return res.json({
        success: true,
        message: 'File deleted successfully.'
      });
    } catch (err) {
      return next(err);
    }
  }
};

module.exports = FileController;

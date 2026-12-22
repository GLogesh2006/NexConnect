const express = require('express');
const { body, param } = require('express-validator');
const CallController = require('../controllers/callController');
const { authenticate } = require('../middleware/auth');
const { handleValidation } = require('../middleware/validate');

const router = express.Router();

router.use(authenticate);

router.post(
  '/start',
  [
    body('sessionId').optional({ nullable: true }).isInt({ min: 1 }),
    body('receiverId').optional({ nullable: true }).isInt({ min: 1 }),
    body('sessionCode').optional().trim(),
    body('remoteId').optional().trim()
  ],
  handleValidation,
  CallController.startCall
);

router.post(
  '/:id/respond',
  [
    param('id').isInt({ min: 1 }),
    body('action').isIn(['accept', 'reject']).withMessage('Action must be accept or reject.')
  ],
  handleValidation,
  CallController.respondCall
);

router.post(
  '/end',
  [
    body('callId').isInt({ min: 1 }).withMessage('Valid callId is required.'),
    body('status').optional().isIn(['ended', 'rejected', 'missed'])
  ],
  handleValidation,
  CallController.endCall
);

router.get('/history', CallController.getHistory);

module.exports = router;

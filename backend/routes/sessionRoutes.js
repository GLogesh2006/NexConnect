const express = require('express');
const { body } = require('express-validator');
const SessionController = require('../controllers/sessionController');
const { authenticate } = require('../middleware/auth');
const { handleValidation } = require('../middleware/validate');

const router = express.Router();

router.use(authenticate);

router.post(
  '/create',
  [body('deviceId').optional({ nullable: true }).isInt({ min: 1 })],
  handleValidation,
  SessionController.createSession
);

router.post(
  '/join',
  [
    body('sessionCode').optional().trim().isLength({ min: 3, max: 40 }),
    body('remoteId').optional().trim().isLength({ min: 3, max: 40 })
  ],
  handleValidation,
  SessionController.joinSession
);

router.get('/history', SessionController.getHistory);
router.get('/:sessionCode', SessionController.getSessionByCode);

router.post(
  '/:sessionCode/respond',
  [
    body('approved').isBoolean().withMessage('Approved flag must be boolean.'),
    body('grantControl').optional().isBoolean()
  ],
  handleValidation,
  SessionController.respondPermission
);

router.post('/:sessionCode/end', SessionController.endSession);
router.post('/:sessionCode/agent-token', SessionController.createAgentToken);

module.exports = router;

const express = require('express');
const { body, param } = require('express-validator');
const DeviceController = require('../controllers/deviceController');
const { authenticate } = require('../middleware/auth');
const { handleValidation } = require('../middleware/validate');

const router = express.Router();

router.use(authenticate);

router.get('/', DeviceController.listDevices);

router.post(
  '/',
  [
    body('deviceName').trim().isLength({ min: 2, max: 120 }).withMessage('Device name must be 2–120 characters.'),
    body('platform').optional().trim().isLength({ max: 60 })
  ],
  handleValidation,
  DeviceController.createDevice
);

router.put(
  '/:id',
  [
    param('id').isInt({ min: 1 }),
    body('status').isIn(['online', 'offline', 'in_session']).withMessage('Invalid device status.')
  ],
  handleValidation,
  DeviceController.updateDeviceStatus
);

router.delete(
  '/:id',
  [param('id').isInt({ min: 1 })],
  handleValidation,
  DeviceController.deleteDevice
);

module.exports = router;

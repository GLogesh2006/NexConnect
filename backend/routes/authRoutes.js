const express = require('express');
const { body } = require('express-validator');
const AuthController = require('../controllers/authController');
const { authenticate } = require('../middleware/auth');
const { handleValidation } = require('../middleware/validate');

const router = express.Router();

router.post(
  '/register',
  [
    body('fullName').trim().isLength({ min: 2, max: 120 }).withMessage('Full name must be 2–120 characters.'),
    body('email').isEmail().normalizeEmail().withMessage('Please provide a valid email address.'),
    body('password')
      .isLength({ min: 8 })
      .withMessage('Password must be at least 8 characters long.')
  ],
  handleValidation,
  AuthController.register
);

router.post(
  '/login',
  [
    body('email').isEmail().normalizeEmail().withMessage('Please provide a valid email address.'),
    body('password').notEmpty().withMessage('Password is required.')
  ],
  handleValidation,
  AuthController.login
);

router.post('/guest', AuthController.guest);
router.post('/logout', authenticate, AuthController.logout);
router.get('/profile', authenticate, AuthController.getProfile);
router.put(
  '/profile',
  authenticate,
  [
    body('fullName').optional().trim().isLength({ min: 2, max: 120 }).withMessage('Full name must be 2–120 characters.'),
    body('requireControlPermission').optional().isBoolean(),
    body('allowVoiceCalls').optional().isBoolean(),
    body('autoDisconnectMinutes').optional().isInt({ min: 5, max: 480 })
  ],
  handleValidation,
  AuthController.updateProfile
);

router.put(
  '/password',
  authenticate,
  [
    body('currentPassword').notEmpty().withMessage('Current password is required.'),
    body('newPassword').isLength({ min: 8 }).withMessage('New password must be at least 8 characters long.')
  ],
  handleValidation,
  AuthController.changePassword
);

router.get('/stats', authenticate, AuthController.getStats);

module.exports = router;

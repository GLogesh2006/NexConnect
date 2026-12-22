const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const UserModel = require('../models/userModel');
const DeviceModel = require('../models/deviceModel');
const SessionModel = require('../models/sessionModel');
const CallModel = require('../models/callModel');
const FileModel = require('../models/fileModel');
const ActivityModel = require('../models/activityModel');

const JWT_SECRET = process.env.JWT_SECRET || 'dev_insecure_change_me_in_env';
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '24h';
const BCRYPT_ROUNDS = Math.min(Math.max(Number(process.env.BCRYPT_ROUNDS || 12), 10), 14);

function buildCookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production' && Boolean(process.env.SSL_CERT_PATH),
    maxAge: 24 * 60 * 60 * 1000
  };
}

async function issueAuthToken(user) {
  const jti = crypto.randomUUID();
  const token = jwt.sign(
    { sub: user.id, email: user.email, jti },
    JWT_SECRET,
    { expiresIn: JWT_EXPIRES_IN }
  );
  const decoded = jwt.decode(token);
  const expiresAt = new Date(decoded.exp * 1000);
  await UserModel.storeTokenSession({ userId: user.id, jti, expiresAt });
  return token;
}

const AuthController = {
  async register(req, res, next) {
    try {
      const { fullName, email, password } = req.body;
      const existing = await UserModel.findByEmail(email);
      if (existing) {
        return res.status(409).json({
          success: false,
          message: 'An account with this email already exists.'
        });
      }

      const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
      const user = await UserModel.create({ fullName, email, passwordHash });

      // Automatically register an initial device for the user so they have a Remote ID right away
      const defaultDevice = await DeviceModel.create({
        userId: user.id,
        deviceName: `${fullName.split(' ')[0]}'s Primary Workstation`,
        platform: 'Web Browser',
        status: 'online'
      });

      const token = await issueAuthToken(user);
      res.cookie('rc_token', token, buildCookieOptions());

      await ActivityModel.log({
        userId: user.id,
        activityType: 'ACCOUNT_CREATED',
        description: `Registered account and provisioned Remote ID ${defaultDevice.remote_id}`,
        ipAddress: req.ip
      });

      return res.status(201).json({
        success: true,
        message: 'Account created successfully.',
        token,
        user,
        device: defaultDevice
      });
    } catch (err) {
      return next(err);
    }
  },

  async guest(req, res, next) {
    try {
      const tag = crypto.randomInt(1000, 9999);
      const uniqueSuffix = crypto.randomBytes(4).toString('hex');
      const fullName =
        typeof req.body?.fullName === 'string' && req.body.fullName.trim().length >= 2
          ? req.body.fullName.trim().slice(0, 120)
          : `User ${tag}`;
      const email = `workspace-${uniqueSuffix}@nexconnect.local`;
      const passwordHash = await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 10);

      const user = await UserModel.create({ fullName, email, passwordHash });
      const defaultDevice = await DeviceModel.create({
        userId: user.id,
        deviceName: `${fullName}'s Computer`,
        platform: String(req.body?.platform || 'Web Browser').slice(0, 60),
        status: 'online'
      });

      const token = await issueAuthToken(user);
      res.cookie('rc_token', token, buildCookieOptions());

      await ActivityModel.log({
        userId: user.id,
        activityType: 'WORKSPACE_SESSION',
        description: `Started workspace session with Remote ID ${defaultDevice.remote_id}`,
        ipAddress: req.ip
      });

      return res.status(201).json({
        success: true,
        token,
        user,
        device: defaultDevice
      });
    } catch (err) {
      return next(err);
    }
  },

  async login(req, res, next) {
    try {
      const { email, password } = req.body;
      const userWithPass = await UserModel.findByEmail(email);
      if (!userWithPass) {
        return res.status(401).json({
          success: false,
          message: 'Invalid email or password.'
        });
      }

      const match = await bcrypt.compare(password, userWithPass.password_hash);
      if (!match) {
        return res.status(401).json({
          success: false,
          message: 'Invalid email or password.'
        });
      }

      const user = await UserModel.findById(userWithPass.id);
      const token = await issueAuthToken(user);
      res.cookie('rc_token', token, buildCookieOptions());

      await ActivityModel.log({
        userId: user.id,
        activityType: 'LOGIN',
        description: 'Signed in to RemoteConnect Pro',
        ipAddress: req.ip
      });

      return res.json({
        success: true,
        message: 'Logged in successfully.',
        token,
        user
      });
    } catch (err) {
      return next(err);
    }
  },

  async logout(req, res, next) {
    try {
      await UserModel.revokeToken(req.tokenJti);
      await DeviceModel.setUserDevicesOffline(req.user.id);
      res.clearCookie('rc_token', { httpOnly: true, sameSite: 'lax' });

      await ActivityModel.log({
        userId: req.user.id,
        activityType: 'LOGOUT',
        description: 'Signed out and revoked active token',
        ipAddress: req.ip
      });

      return res.json({
        success: true,
        message: 'Logged out successfully.'
      });
    } catch (err) {
      return next(err);
    }
  },

  async getProfile(req, res, next) {
    try {
      const user = await UserModel.findById(req.user.id);
      const activities = await ActivityModel.listByUser(req.user.id, 15);
      return res.json({
        success: true,
        user,
        activities
      });
    } catch (err) {
      return next(err);
    }
  },

  async updateProfile(req, res, next) {
    try {
      const {
        fullName,
        requireControlPermission,
        allowVoiceCalls,
        autoDisconnectMinutes
      } = req.body;

      const updated = await UserModel.updateProfile(req.user.id, {
        fullName,
        requireControlPermission,
        allowVoiceCalls,
        autoDisconnectMinutes
      });

      await ActivityModel.log({
        userId: req.user.id,
        activityType: 'PROFILE_UPDATED',
        description: 'Updated profile and security preferences',
        ipAddress: req.ip
      });

      return res.json({
        success: true,
        message: 'Profile updated successfully.',
        user: updated
      });
    } catch (err) {
      return next(err);
    }
  },

  async changePassword(req, res, next) {
    try {
      const { currentPassword, newPassword } = req.body;
      const user = await UserModel.findByIdWithPassword(req.user.id);
      const valid = await bcrypt.compare(currentPassword, user.password_hash);
      if (!valid) {
        return res.status(400).json({
          success: false,
          message: 'Current password is incorrect.'
        });
      }

      const newHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
      await UserModel.updatePassword(req.user.id, newHash);

      await ActivityModel.log({
        userId: req.user.id,
        activityType: 'PASSWORD_CHANGED',
        description: 'Account password updated securely',
        ipAddress: req.ip
      });

      return res.json({
        success: true,
        message: 'Password updated successfully.'
      });
    } catch (err) {
      return next(err);
    }
  },

  async getStats(req, res, next) {
    try {
      const [sessionStats, fileStats, totalCalls, onlineDevices, recentActivity] =
        await Promise.all([
          SessionModel.statsByUser(req.user.id),
          FileModel.statsByUser(req.user.id),
          CallModel.countByUser(req.user.id),
          DeviceModel.countOnlineByUser(req.user.id),
          ActivityModel.listByUser(req.user.id, 10)
        ]);

      return res.json({
        success: true,
        stats: {
          totalSessions: sessionStats.totalSessions,
          activeSessions: sessionStats.activeSessions,
          totalDurationSeconds: sessionStats.totalDurationSeconds,
          totalFiles: fileStats.totalFiles,
          totalFileBytes: fileStats.totalBytes,
          totalCalls,
          onlineDevices
        },
        recentActivity
      });
    } catch (err) {
      return next(err);
    }
  }
};

module.exports = AuthController;

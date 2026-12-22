const jwt = require('jsonwebtoken');
const UserModel = require('../models/userModel');

const JWT_SECRET = process.env.JWT_SECRET || 'dev_insecure_change_me_in_env';

function extractToken(req) {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  if (req.cookies && req.cookies.rc_token) {
    return req.cookies.rc_token;
  }
  return null;
}

async function authenticate(req, res, next) {
  try {
    const token = extractToken(req);
    if (!token) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required. Please log in.'
      });
    }

    let decoded;
    try {
      decoded = jwt.verify(token, JWT_SECRET);
    } catch {
      return res.status(401).json({
        success: false,
        message: 'Invalid or expired authentication token.'
      });
    }

    const revoked = await UserModel.isTokenRevoked(decoded.jti);
    if (revoked) {
      return res.status(401).json({
        success: false,
        message: 'Session has been logged out. Please log in again.'
      });
    }

    const user = await UserModel.findById(decoded.sub);
    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'Account not found.'
      });
    }

    req.user = user;
    req.tokenJti = decoded.jti;
    return next();
  } catch (err) {
    return next(err);
  }
}

async function authenticateSocket(socket, next) {
  try {
    const token =
      socket.handshake.auth?.token ||
      (socket.handshake.headers?.authorization?.startsWith('Bearer ')
        ? socket.handshake.headers.authorization.slice(7).trim()
        : null);

    if (!token) {
      return next(new Error('AUTH_REQUIRED'));
    }

    const decoded = jwt.verify(token, JWT_SECRET);
    const revoked = await UserModel.isTokenRevoked(decoded.jti);
    if (revoked) {
      return next(new Error('TOKEN_REVOKED'));
    }

    const user = await UserModel.findById(decoded.sub);
    if (!user) {
      return next(new Error('USER_NOT_FOUND'));
    }

    socket.user = user;
    socket.tokenJti = decoded.jti;
    return next();
  } catch {
    return next(new Error('INVALID_TOKEN'));
  }
}

module.exports = {
  authenticate,
  authenticateSocket,
  extractToken
};

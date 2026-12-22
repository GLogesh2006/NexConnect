require('dotenv').config();

const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const cookieParser = require('cookie-parser');
const rateLimit = require('express-rate-limit');
const { Server } = require('socket.io');

const { testConnection, pool } = require('./config/database');
const authRoutes = require('./routes/authRoutes');
const deviceRoutes = require('./routes/deviceRoutes');
const sessionRoutes = require('./routes/sessionRoutes');
const callRoutes = require('./routes/callRoutes');
const fileRoutes = require('./routes/fileRoutes');
const { registerSignaling } = require('./sockets/signaling');
const { notFoundHandler, errorHandler } = require('./middleware/errorHandler');

const app = express();
app.set('trust proxy', 1);

const PORT = Number(process.env.PORT || 5000);
const HOST = process.env.HOST || '0.0.0.0';
const FRONTEND_DIR = path.resolve(__dirname, '..', 'frontend');

const allowedOrigins = (process.env.CORS_ORIGIN || `http://localhost:${PORT},https://logu02.vercel.app`)
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

// Security headers (relaxed CSP only for Google Fonts and inline WebRTC/media blobs)
app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false
  })
);

function isOriginAllowed(origin) {
  if (!origin) return true;
  if (allowedOrigins.includes(origin)) return true;
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) return true;
  if (process.env.NODE_ENV !== 'production') return true;
  return false;
}

app.use(
  cors({
    origin: (origin, callback) => {
      if (isOriginAllowed(origin)) return callback(null, true);
      return callback(new Error('Not allowed by CORS policy'));
    },
    credentials: true
  })
);

app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));
app.use(cookieParser());

// Rate limit auth endpoints against brute-force attacks
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many authentication requests. Please try again later.' }
});

app.use('/api/auth/login', authLimiter);
app.use('/api/auth/register', authLimiter);

// Health Check Endpoint (/api/health and /health alias)
async function healthHandler(_req, res) {
  try {
    const dbStatus = await testConnection();
    res.json({
      success: true,
      service: 'NexConnect API',
      status: 'healthy',
      database: dbStatus,
      timestamp: new Date().toISOString()
    });
  } catch (err) {
    res.status(503).json({
      success: false,
      service: 'NexConnect API',
      status: 'degraded',
      database: { connected: false, error: err.message },
      timestamp: new Date().toISOString()
    });
  }
}
app.get('/api/health', healthHandler);
app.get('/health', healthHandler);

// Public WebRTC STUN/TURN configuration (never exposes DB or JWT secrets)
app.get('/api/config/ice', (req, res) => {
  const defaultStuns =
    'stun:stun.l.google.com:19302,stun:stun1.l.google.com:19302,stun:stun2.l.google.com:19302,stun:stun.cloudflare.com:3478';
  const stunUrls = (process.env.STUN_URLS || defaultStuns)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const iceServers = stunUrls.map((url) => ({ urls: url }));

  if (process.env.TURN_URL) {
    iceServers.push({
      urls: process.env.TURN_URL,
      username: process.env.TURN_USERNAME || '',
      credential: process.env.TURN_CREDENTIAL || ''
    });
  }

  res.json({ success: true, iceServers });
});

// REST API Routes
app.use('/api/auth', authRoutes);
app.use('/api/devices', deviceRoutes);
app.use('/api/sessions', sessionRoutes);
app.use('/api/calls', callRoutes);
app.use('/api/files', fileRoutes);

// Serve Frontend Static Files (disable aggressive browser caching so updates show immediately)
app.use(
  express.static(FRONTEND_DIR, {
    etag: true,
    setHeaders: (res) => {
      res.setHeader('Cache-Control', 'no-cache, must-revalidate');
    }
  })
);

// Handle unknown API routes as JSON 404
app.use('/api', notFoundHandler);

// Fallback to landing page for unmatched GET page routes
app.get('*', (req, res, next) => {
  if (req.path.includes('.')) return next();
  return res.sendFile(path.join(FRONTEND_DIR, 'index.html'));
});

app.use(errorHandler);

// Create HTTPS server if SSL cert & key are configured, otherwise HTTP
let server;
const sslKeyPath = process.env.SSL_KEY_PATH;
const sslCertPath = process.env.SSL_CERT_PATH;

if (sslKeyPath && sslCertPath && fs.existsSync(sslKeyPath) && fs.existsSync(sslCertPath)) {
  server = https.createServer(
    {
      key: fs.readFileSync(sslKeyPath),
      cert: fs.readFileSync(sslCertPath)
    },
    app
  );
  console.log('HTTPS mode enabled using provided SSL certificates.');
} else {
  server = http.createServer(app);
}

const io = new Server(server, {
  cors: {
    origin: (origin, callback) => {
      if (isOriginAllowed(origin)) return callback(null, true);
      return callback(new Error('Not allowed by CORS policy'));
    },
    credentials: true
  },
  pingTimeout: 30000,
  pingInterval: 15000
});

registerSignaling(io);

async function start() {
  try {
    const db = await testConnection();
    console.log(`Connected to MySQL database "${db.database}" (${db.tableCount} tables found).`);
  } catch (err) {
    console.error('WARNING: Could not connect to MySQL on startup:', err.message);
    console.error('Please verify MySQL 8.0 is running, remoteconnect_db is imported, and backend/.env is configured.');
  }

  server.listen(PORT, HOST, () => {
    const proto = sslKeyPath && sslCertPath ? 'https' : 'http';
    console.log(`RemoteConnect Pro server running at ${proto}://localhost:${PORT}`);
    console.log(`Health endpoint: ${proto}://localhost:${PORT}/api/health`);
  });
}

function shutdown(signal) {
  console.log(`\nReceived ${signal}. Shutting down gracefully...`);
  server.close(async () => {
    try {
      await pool.end();
    } catch {
      // ignore close errors
    }
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

start();

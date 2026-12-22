const mysql = require('mysql2/promise');

const pool = mysql.createPool({
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'remoteconnect_db',
  waitForConnections: true,
  connectionLimit: Number(process.env.DB_CONNECTION_LIMIT || 15),
  queueLimit: 0,
  timezone: 'Z',
  namedPlaceholders: false,
  enableKeepAlive: true,
  keepAliveInitialDelay: 10000,
  // Required by mysql2 when connecting to local MySQL 8.0 caching_sha2_password without TLS
  allowPublicKeyRetrieval:
    process.env.DB_ALLOW_PUBLIC_KEY_RETRIEVAL !== 'false' &&
    ['127.0.0.1', 'localhost'].includes(process.env.DB_HOST || '127.0.0.1'),
  // Enable TLS for cloud MySQL providers (Aiven, TiDB, Railway, etc.) when DB_SSL=true
  ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : undefined
});

async function testConnection() {
  const connection = await pool.getConnection();
  try {
    await connection.ping();
    const [tables] = await connection.query('SHOW TABLES');
    return {
      connected: true,
      database: process.env.DB_NAME || 'remoteconnect_db',
      tableCount: tables.length
    };
  } finally {
    connection.release();
  }
}

async function query(sql, params = []) {
  const [rows] = await pool.execute(sql, params);
  return rows;
}

module.exports = { pool, query, testConnection };

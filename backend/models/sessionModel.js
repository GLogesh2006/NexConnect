const crypto = require('crypto');
const { query } = require('../config/database');

function generateSessionCode() {
  const p1 = crypto.randomInt(100, 999);
  const p2 = crypto.randomInt(100, 999);
  const p3 = crypto.randomInt(100, 999);
  return `${p1}-${p2}-${p3}`;
}

const SessionModel = {
  async generateUniqueSessionCode() {
    for (let attempt = 0; attempt < 10; attempt++) {
      const code = generateSessionCode();
      const rows = await query(`SELECT id FROM sessions WHERE session_code = ? LIMIT 1`, [code]);
      if (rows.length === 0) return code;
    }
    return `SES-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  },

  async create({ hostUserId, hostDeviceId = null, sessionCode = null, status = 'waiting' }) {
    const code = sessionCode || (await this.generateUniqueSessionCode());
    const result = await query(
      `INSERT INTO sessions (session_code, host_user_id, host_device_id, status, started_at)
       VALUES (?, ?, ?, ?, NOW())`,
      [code, hostUserId, hostDeviceId, status]
    );
    return this.findById(result.insertId);
  },

  async findById(id) {
    const rows = await query(
      `SELECT s.*,
              hu.full_name AS host_name, hu.email AS host_email,
              gu.full_name AS guest_name, gu.email AS guest_email,
              d.device_name AS host_device_name, d.remote_id AS host_remote_id, d.platform AS host_platform
       FROM sessions s
       JOIN users hu ON hu.id = s.host_user_id
       LEFT JOIN users gu ON gu.id = s.guest_user_id
       LEFT JOIN devices d ON d.id = s.host_device_id
       WHERE s.id = ? LIMIT 1`,
      [id]
    );
    return rows[0] || null;
  },

  async findByCode(sessionCode) {
    let normalized = String(sessionCode || '').trim().toUpperCase().replace(/\s+/g, '-');
    if (/^\d{9}$/.test(normalized)) {
      normalized = `${normalized.slice(0, 3)}-${normalized.slice(3, 6)}-${normalized.slice(6, 9)}`;
    }
    const rows = await query(
      `SELECT s.*,
              hu.full_name AS host_name, hu.email AS host_email,
              hu.require_control_permission, hu.allow_voice_calls,
              gu.full_name AS guest_name, gu.email AS guest_email,
              d.device_name AS host_device_name, d.remote_id AS host_remote_id, d.platform AS host_platform
       FROM sessions s
       JOIN users hu ON hu.id = s.host_user_id
       LEFT JOIN users gu ON gu.id = s.guest_user_id
       LEFT JOIN devices d ON d.id = s.host_device_id
       WHERE UPPER(s.session_code) = ? LIMIT 1`,
      [normalized]
    );
    return rows[0] || null;
  },

  async setGuestAndStatus(id, guestUserId, status = 'pending_permission') {
    await query(
      `UPDATE sessions SET guest_user_id = ?, status = ? WHERE id = ?`,
      [guestUserId, status, id]
    );
    return this.findById(id);
  },

  async updateStatus(id, status, controlGranted = null) {
    if (status === 'ended' || status === 'rejected') {
      await query(
        `UPDATE sessions
         SET status = ?, control_granted = COALESCE(?, control_granted), ended_at = NOW()
         WHERE id = ?`,
        [status, controlGranted === null ? null : (controlGranted ? 1 : 0), id]
      );
    } else {
      await query(
        `UPDATE sessions
         SET status = ?, control_granted = COALESCE(?, control_granted)
         WHERE id = ?`,
        [status, controlGranted === null ? null : (controlGranted ? 1 : 0), id]
      );
    }
    return this.findById(id);
  },

  async historyByUser(userId, limit = 50) {
    const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 200);
    return query(
      `SELECT s.id, s.session_code, s.host_user_id, s.guest_user_id, s.host_device_id,
              s.status, s.control_granted, s.started_at, s.ended_at,
              TIMESTAMPDIFF(SECOND, s.started_at, COALESCE(s.ended_at, NOW())) AS duration_seconds,
              hu.full_name AS host_name, hu.email AS host_email,
              gu.full_name AS guest_name, gu.email AS guest_email,
              d.device_name AS host_device_name, d.remote_id AS host_remote_id
       FROM sessions s
       JOIN users hu ON hu.id = s.host_user_id
       LEFT JOIN users gu ON gu.id = s.guest_user_id
       LEFT JOIN devices d ON d.id = s.host_device_id
       WHERE s.host_user_id = ? OR s.guest_user_id = ?
       ORDER BY s.started_at DESC
       LIMIT ${safeLimit}`,
      [userId, userId]
    );
  },

  async statsByUser(userId) {
    const rows = await query(
      `SELECT
         COUNT(*) AS total_sessions,
         SUM(CASE WHEN status IN ('active', 'waiting', 'pending_permission') THEN 1 ELSE 0 END) AS active_sessions,
         COALESCE(SUM(CASE WHEN ended_at IS NOT NULL THEN TIMESTAMPDIFF(SECOND, started_at, ended_at) ELSE 0 END), 0) AS total_duration_seconds
       FROM sessions
       WHERE host_user_id = ? OR guest_user_id = ?`,
      [userId, userId]
    );
    return {
      totalSessions: Number(rows[0]?.total_sessions || 0),
      activeSessions: Number(rows[0]?.active_sessions || 0),
      totalDurationSeconds: Number(rows[0]?.total_duration_seconds || 0)
    };
  }
};

module.exports = SessionModel;

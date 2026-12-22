const { query } = require('../config/database');

const CallModel = {
  async create({ sessionId = null, callerId, receiverId, callStatus = 'ringing' }) {
    const result = await query(
      `INSERT INTO call_logs (session_id, caller_id, receiver_id, call_status, started_at)
       VALUES (?, ?, ?, ?, NOW())`,
      [sessionId, callerId, receiverId, callStatus]
    );
    return this.findById(result.insertId);
  },

  async findById(id) {
    const rows = await query(
      `SELECT c.*,
              TIMESTAMPDIFF(SECOND, c.started_at, COALESCE(c.ended_at, NOW())) AS duration_seconds,
              caller.full_name AS caller_name, caller.email AS caller_email,
              receiver.full_name AS receiver_name, receiver.email AS receiver_email,
              s.session_code
       FROM call_logs c
       JOIN users caller ON caller.id = c.caller_id
       JOIN users receiver ON receiver.id = c.receiver_id
       LEFT JOIN sessions s ON s.id = c.session_id
       WHERE c.id = ? LIMIT 1`,
      [id]
    );
    return rows[0] || null;
  },

  async updateStatus(id, callStatus) {
    if (['ended', 'rejected', 'missed'].includes(callStatus)) {
      await query(
        `UPDATE call_logs SET call_status = ?, ended_at = COALESCE(ended_at, NOW()) WHERE id = ?`,
        [callStatus, id]
      );
    } else {
      await query(
        `UPDATE call_logs SET call_status = ? WHERE id = ?`,
        [callStatus, id]
      );
    }
    return this.findById(id);
  },

  async historyByUser(userId, limit = 50) {
    const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 200);
    return query(
      `SELECT c.id, c.session_id, c.caller_id, c.receiver_id, c.call_status,
              c.started_at, c.ended_at,
              TIMESTAMPDIFF(SECOND, c.started_at, COALESCE(c.ended_at, NOW())) AS duration_seconds,
              caller.full_name AS caller_name, caller.email AS caller_email,
              receiver.full_name AS receiver_name, receiver.email AS receiver_email,
              s.session_code
       FROM call_logs c
       JOIN users caller ON caller.id = c.caller_id
       JOIN users receiver ON receiver.id = c.receiver_id
       LEFT JOIN sessions s ON s.id = c.session_id
       WHERE c.caller_id = ? OR c.receiver_id = ?
       ORDER BY c.started_at DESC
       LIMIT ${safeLimit}`,
      [userId, userId]
    );
  },

  async countByUser(userId) {
    const rows = await query(
      `SELECT COUNT(*) AS total FROM call_logs WHERE caller_id = ? OR receiver_id = ?`,
      [userId, userId]
    );
    return Number(rows[0]?.total || 0);
  }
};

module.exports = CallModel;

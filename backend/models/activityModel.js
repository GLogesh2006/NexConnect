const { query } = require('../config/database');

const ActivityModel = {
  async log({ userId, activityType, description, ipAddress = null }) {
    try {
      await query(
        `INSERT INTO activity_logs (user_id, activity_type, description, ip_address)
         VALUES (?, ?, ?, ?)`,
        [userId, activityType.slice(0, 64), description.slice(0, 500), ipAddress]
      );
    } catch (err) {
      console.error('Activity log failed:', err.message);
    }
  },

  async listByUser(userId, limit = 25) {
    const safeLimit = Math.min(Math.max(Number(limit) || 25, 1), 100);
    return query(
      `SELECT id, activity_type, description, ip_address, created_at
       FROM activity_logs
       WHERE user_id = ?
       ORDER BY created_at DESC
       LIMIT ${safeLimit}`,
      [userId]
    );
  }
};

module.exports = ActivityModel;

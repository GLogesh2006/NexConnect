const crypto = require('crypto');
const { query } = require('../config/database');

function formatRemoteId() {
  const part1 = crypto.randomInt(100, 999);
  const part2 = crypto.randomInt(100, 999);
  const part3 = crypto.randomInt(100, 999);
  return `${part1}-${part2}-${part3}`;
}

const DeviceModel = {
  async generateUniqueRemoteId() {
    for (let attempt = 0; attempt < 10; attempt++) {
      const candidate = formatRemoteId();
      const existing = await query(`SELECT id FROM devices WHERE remote_id = ? LIMIT 1`, [candidate]);
      if (existing.length === 0) return candidate;
    }
    return `RC-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  },

  async listByUser(userId) {
    return query(
      `SELECT id, user_id, device_name, remote_id, platform, status, last_seen_at, created_at
       FROM devices
       WHERE user_id = ?
       ORDER BY (status = 'online') DESC, (status = 'in_session') DESC, created_at DESC`,
      [userId]
    );
  },

  async listOnlineDevices(excludeUserId = null) {
    if (excludeUserId) {
      return query(
        `SELECT d.id, d.user_id, d.device_name, d.remote_id, d.platform, d.status,
                d.last_seen_at, u.full_name AS owner_name, u.email AS owner_email
         FROM devices d
         JOIN users u ON u.id = d.user_id
         WHERE d.status IN ('online', 'in_session') AND d.user_id <> ?
         ORDER BY d.last_seen_at DESC`,
        [excludeUserId]
      );
    }
    return query(
      `SELECT d.id, d.user_id, d.device_name, d.remote_id, d.platform, d.status,
              d.last_seen_at, u.full_name AS owner_name
       FROM devices d
       JOIN users u ON u.id = d.user_id
       WHERE d.status IN ('online', 'in_session')
       ORDER BY d.last_seen_at DESC`
    );
  },

  async findById(id) {
    const rows = await query(
      `SELECT id, user_id, device_name, remote_id, platform, status, last_seen_at, created_at
       FROM devices WHERE id = ? LIMIT 1`,
      [id]
    );
    return rows[0] || null;
  },

  async findByRemoteId(remoteId) {
    let normalized = String(remoteId || '').trim().toUpperCase().replace(/\s+/g, '-');
    if (/^\d{9}$/.test(normalized)) {
      normalized = `${normalized.slice(0, 3)}-${normalized.slice(3, 6)}-${normalized.slice(6, 9)}`;
    }
    const rows = await query(
      `SELECT d.id, d.user_id, d.device_name, d.remote_id, d.platform, d.status,
              d.last_seen_at, d.created_at, u.full_name AS owner_name, u.email AS owner_email,
              u.require_control_permission, u.allow_voice_calls
       FROM devices d
       JOIN users u ON u.id = d.user_id
       WHERE UPPER(d.remote_id) = ? LIMIT 1`,
      [normalized]
    );
    return rows[0] || null;
  },

  async create({ userId, deviceName, platform = 'Web Browser', status = 'online' }) {
    const remoteId = await this.generateUniqueRemoteId();
    const result = await query(
      `INSERT INTO devices (user_id, device_name, remote_id, platform, status, last_seen_at)
       VALUES (?, ?, ?, ?, ?, NOW())`,
      [userId, deviceName.trim(), remoteId, platform.trim(), status]
    );
    return this.findById(result.insertId);
  },

  async updateStatus(id, status) {
    await query(
      `UPDATE devices SET status = ?, last_seen_at = NOW() WHERE id = ?`,
      [status, id]
    );
    return this.findById(id);
  },

  async updateStatusByRemoteId(remoteId, status) {
    await query(
      `UPDATE devices SET status = ?, last_seen_at = NOW() WHERE remote_id = ?`,
      [status, remoteId]
    );
  },

  async setUserDevicesOffline(userId) {
    await query(
      `UPDATE devices SET status = 'offline', last_seen_at = NOW() WHERE user_id = ?`,
      [userId]
    );
  },

  async deleteByIdAndUser(id, userId) {
    const result = await query(
      `DELETE FROM devices WHERE id = ? AND user_id = ?`,
      [id, userId]
    );
    return result.affectedRows > 0;
  },

  async countOnlineByUser(userId) {
    const rows = await query(
      `SELECT COUNT(*) AS total FROM devices WHERE user_id = ? AND status IN ('online', 'in_session')`,
      [userId]
    );
    return Number(rows[0]?.total || 0);
  }
};

module.exports = DeviceModel;

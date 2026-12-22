const { query } = require('../config/database');

const PUBLIC_USER_COLS = `
  id, full_name, email, require_control_permission,
  allow_voice_calls, auto_disconnect_minutes, created_at, updated_at
`;

const UserModel = {
  async findByEmail(email) {
    const rows = await query(
      `SELECT id, full_name, email, password_hash, require_control_permission,
              allow_voice_calls, auto_disconnect_minutes, created_at, updated_at
       FROM users WHERE email = ? LIMIT 1`,
      [email.toLowerCase().trim()]
    );
    return rows[0] || null;
  },

  async findById(id) {
    const rows = await query(
      `SELECT ${PUBLIC_USER_COLS} FROM users WHERE id = ? LIMIT 1`,
      [id]
    );
    return rows[0] || null;
  },

  async findByIdWithPassword(id) {
    const rows = await query(
      `SELECT id, full_name, email, password_hash FROM users WHERE id = ? LIMIT 1`,
      [id]
    );
    return rows[0] || null;
  },

  async create({ fullName, email, passwordHash }) {
    const result = await query(
      `INSERT INTO users (full_name, email, password_hash) VALUES (?, ?, ?)`,
      [fullName.trim(), email.toLowerCase().trim(), passwordHash]
    );
    return this.findById(result.insertId);
  },

  async updateProfile(id, fields) {
    const updates = [];
    const params = [];

    if (fields.fullName !== undefined) {
      updates.push('full_name = ?');
      params.push(fields.fullName.trim());
    }
    if (fields.requireControlPermission !== undefined) {
      updates.push('require_control_permission = ?');
      params.push(fields.requireControlPermission ? 1 : 0);
    }
    if (fields.allowVoiceCalls !== undefined) {
      updates.push('allow_voice_calls = ?');
      params.push(fields.allowVoiceCalls ? 1 : 0);
    }
    if (fields.autoDisconnectMinutes !== undefined) {
      updates.push('auto_disconnect_minutes = ?');
      params.push(Number(fields.autoDisconnectMinutes));
    }

    if (updates.length === 0) {
      return this.findById(id);
    }

    params.push(id);
    await query(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`, params);
    return this.findById(id);
  },

  async updatePassword(id, passwordHash) {
    await query(`UPDATE users SET password_hash = ? WHERE id = ?`, [passwordHash, id]);
  },

  async storeTokenSession({ userId, jti, expiresAt }) {
    await query(
      `INSERT INTO user_sessions (user_id, token_jti, expires_at) VALUES (?, ?, ?)`,
      [userId, jti, expiresAt]
    );
  },

  async isTokenRevoked(jti) {
    if (!jti) return true;
    const rows = await query(
      `SELECT id, revoked_at, expires_at FROM user_sessions WHERE token_jti = ? LIMIT 1`,
      [jti]
    );
    if (!rows[0]) return false;
    return rows[0].revoked_at !== null;
  },

  async revokeToken(jti) {
    if (!jti) return;
    await query(
      `UPDATE user_sessions SET revoked_at = NOW() WHERE token_jti = ? AND revoked_at IS NULL`,
      [jti]
    );
  },

  async revokeAllUserTokens(userId) {
    await query(
      `UPDATE user_sessions SET revoked_at = NOW() WHERE user_id = ? AND revoked_at IS NULL`,
      [userId]
    );
  }
};

module.exports = UserModel;

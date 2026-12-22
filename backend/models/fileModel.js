const { query } = require('../config/database');

const FileModel = {
  async create({
    sessionId = null,
    senderId,
    receiverId = null,
    fileName,
    storedName,
    mimeType,
    fileSize,
    transferStatus = 'completed'
  }) {
    const result = await query(
      `INSERT INTO file_transfers
       (session_id, sender_id, receiver_id, file_name, stored_name, mime_type, file_size, transfer_status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [sessionId, senderId, receiverId, fileName, storedName, mimeType, fileSize, transferStatus]
    );
    return this.findById(result.insertId);
  },

  async findById(id) {
    const rows = await query(
      `SELECT f.*,
              sender.full_name AS sender_name, sender.email AS sender_email,
              receiver.full_name AS receiver_name, receiver.email AS receiver_email,
              s.session_code
       FROM file_transfers f
       JOIN users sender ON sender.id = f.sender_id
       LEFT JOIN users receiver ON receiver.id = f.receiver_id
       LEFT JOIN sessions s ON s.id = f.session_id
       WHERE f.id = ? LIMIT 1`,
      [id]
    );
    return rows[0] || null;
  },

  async historyByUser(userId, limit = 100) {
    const safeLimit = Math.min(Math.max(Number(limit) || 100, 1), 200);
    return query(
      `SELECT f.id, f.session_id, f.sender_id, f.receiver_id, f.file_name,
              f.mime_type, f.file_size, f.transfer_status, f.created_at,
              sender.full_name AS sender_name, sender.email AS sender_email,
              receiver.full_name AS receiver_name, receiver.email AS receiver_email,
              s.session_code
       FROM file_transfers f
       JOIN users sender ON sender.id = f.sender_id
       LEFT JOIN users receiver ON receiver.id = f.receiver_id
       LEFT JOIN sessions s ON s.id = f.session_id
       WHERE (f.sender_id = ? OR f.receiver_id = ?) AND f.transfer_status <> 'deleted'
       ORDER BY f.created_at DESC
       LIMIT ${safeLimit}`,
      [userId, userId]
    );
  },

  async markDeleted(id) {
    await query(`UPDATE file_transfers SET transfer_status = 'deleted' WHERE id = ?`, [id]);
  },

  async statsByUser(userId) {
    const rows = await query(
      `SELECT COUNT(*) AS total_files, COALESCE(SUM(file_size), 0) AS total_bytes
       FROM file_transfers
       WHERE (sender_id = ? OR receiver_id = ?) AND transfer_status <> 'deleted'`,
      [userId, userId]
    );
    return {
      totalFiles: Number(rows[0]?.total_files || 0),
      totalBytes: Number(rows[0]?.total_bytes || 0)
    };
  }
};

module.exports = FileModel;

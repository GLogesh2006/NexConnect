-- ============================================================================
-- RemoteConnect Pro - MySQL 8.0 Database Schema
-- Database: remoteconnect_db
-- ============================================================================

CREATE DATABASE IF NOT EXISTS remoteconnect_db
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE remoteconnect_db;

-- 1. Users Table
CREATE TABLE IF NOT EXISTS users (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  full_name VARCHAR(120) NOT NULL,
  email VARCHAR(191) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  require_control_permission TINYINT(1) NOT NULL DEFAULT 1,
  allow_voice_calls TINYINT(1) NOT NULL DEFAULT 1,
  auto_disconnect_minutes INT UNSIGNED NOT NULL DEFAULT 60,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_users_email (email),
  INDEX idx_users_created_at (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Optional: Server-side token/session revocation for secure logout
CREATE TABLE IF NOT EXISTS user_sessions (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id INT UNSIGNED NOT NULL,
  token_jti VARCHAR(64) NOT NULL,
  expires_at DATETIME NOT NULL,
  revoked_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_user_sessions_jti (token_jti),
  INDEX idx_user_sessions_user (user_id),
  INDEX idx_user_sessions_expires (expires_at),
  CONSTRAINT fk_user_sessions_user
    FOREIGN KEY (user_id) REFERENCES users(id)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. Devices Table
CREATE TABLE IF NOT EXISTS devices (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id INT UNSIGNED NOT NULL,
  device_name VARCHAR(120) NOT NULL,
  remote_id VARCHAR(20) NOT NULL,
  platform VARCHAR(60) NOT NULL DEFAULT 'Web Browser',
  status ENUM('online', 'offline', 'in_session') NOT NULL DEFAULT 'offline',
  last_seen_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_devices_remote_id (remote_id),
  INDEX idx_devices_user_id (user_id),
  INDEX idx_devices_status (status),
  CONSTRAINT fk_devices_user
    FOREIGN KEY (user_id) REFERENCES users(id)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. Sessions Table
CREATE TABLE IF NOT EXISTS sessions (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  session_code VARCHAR(32) NOT NULL,
  host_user_id INT UNSIGNED NOT NULL,
  guest_user_id INT UNSIGNED NULL,
  host_device_id INT UNSIGNED NULL,
  status ENUM('waiting', 'pending_permission', 'active', 'rejected', 'ended') NOT NULL DEFAULT 'waiting',
  control_granted TINYINT(1) NOT NULL DEFAULT 0,
  started_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ended_at DATETIME NULL,
  UNIQUE KEY uq_sessions_code (session_code),
  INDEX idx_sessions_host (host_user_id),
  INDEX idx_sessions_guest (guest_user_id),
  INDEX idx_sessions_device (host_device_id),
  INDEX idx_sessions_status (status),
  INDEX idx_sessions_started_at (started_at),
  CONSTRAINT fk_sessions_host_user
    FOREIGN KEY (host_user_id) REFERENCES users(id)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_sessions_guest_user
    FOREIGN KEY (guest_user_id) REFERENCES users(id)
    ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT fk_sessions_host_device
    FOREIGN KEY (host_device_id) REFERENCES devices(id)
    ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. Call Logs Table
CREATE TABLE IF NOT EXISTS call_logs (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  session_id INT UNSIGNED NULL,
  caller_id INT UNSIGNED NOT NULL,
  receiver_id INT UNSIGNED NOT NULL,
  call_status ENUM('ringing', 'active', 'rejected', 'missed', 'ended') NOT NULL DEFAULT 'ringing',
  started_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ended_at DATETIME NULL,
  INDEX idx_call_logs_session (session_id),
  INDEX idx_call_logs_caller (caller_id),
  INDEX idx_call_logs_receiver (receiver_id),
  INDEX idx_call_logs_status (call_status),
  CONSTRAINT fk_call_logs_session
    FOREIGN KEY (session_id) REFERENCES sessions(id)
    ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT fk_call_logs_caller
    FOREIGN KEY (caller_id) REFERENCES users(id)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_call_logs_receiver
    FOREIGN KEY (receiver_id) REFERENCES users(id)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5. File Transfers Table
CREATE TABLE IF NOT EXISTS file_transfers (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  session_id INT UNSIGNED NULL,
  sender_id INT UNSIGNED NOT NULL,
  receiver_id INT UNSIGNED NULL,
  file_name VARCHAR(255) NOT NULL,
  stored_name VARCHAR(255) NOT NULL,
  mime_type VARCHAR(120) NOT NULL DEFAULT 'application/octet-stream',
  file_size BIGINT UNSIGNED NOT NULL DEFAULT 0,
  transfer_status ENUM('pending', 'completed', 'failed', 'deleted') NOT NULL DEFAULT 'completed',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_file_transfers_session (session_id),
  INDEX idx_file_transfers_sender (sender_id),
  INDEX idx_file_transfers_receiver (receiver_id),
  INDEX idx_file_transfers_created_at (created_at),
  CONSTRAINT fk_file_transfers_session
    FOREIGN KEY (session_id) REFERENCES sessions(id)
    ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT fk_file_transfers_sender
    FOREIGN KEY (sender_id) REFERENCES users(id)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_file_transfers_receiver
    FOREIGN KEY (receiver_id) REFERENCES users(id)
    ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 6. Activity Logs Table
CREATE TABLE IF NOT EXISTS activity_logs (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id INT UNSIGNED NOT NULL,
  activity_type VARCHAR(64) NOT NULL,
  description VARCHAR(500) NOT NULL,
  ip_address VARCHAR(64) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_activity_logs_user (user_id),
  INDEX idx_activity_logs_type (activity_type),
  INDEX idx_activity_logs_created_at (created_at),
  CONSTRAINT fk_activity_logs_user
    FOREIGN KEY (user_id) REFERENCES users(id)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

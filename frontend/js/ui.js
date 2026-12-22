/* ============================================================================
   RemoteConnect Pro — Shared UI, Navigation, Formatters & Auth Guard
   ============================================================================ */

(function () {
  const NAV_ITEMS = [
    { id: 'dashboard', label: 'Dashboard', href: '/dashboard.html', icon: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/>' },
    { id: 'remote', label: 'Remote Desktop', href: '/remote.html', icon: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/>' },
    { id: 'voice', label: 'Voice Call', href: '/voice-call.html', icon: '<path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="22"/>' },
    { id: 'files', label: 'File Transfer', href: '/files.html', icon: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>' },
    { id: 'history', label: 'Session History', href: '/history.html', icon: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>' },
    { id: 'settings', label: 'Profile & Settings', href: '/settings.html', icon: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.604.852.997 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/>' }
  ];

  const UI = {
    escapeHtml(str) {
      return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    },

    initials(name) {
      if (!name) return 'RC';
      const parts = name.trim().split(/\s+/);
      return ((parts[0]?.[0] || '') + (parts[1]?.[0] || parts[0]?.[1] || '')).toUpperCase();
    },

    formatDuration(seconds) {
      const s = Math.max(0, Math.floor(Number(seconds) || 0));
      const h = Math.floor(s / 3600);
      const m = Math.floor((s % 3600) / 60);
      const sec = s % 60;
      const pad = (n) => String(n).padStart(2, '0');
      return h > 0 ? `${pad(h)}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
    },

    formatBytes(bytes) {
      const n = Number(bytes) || 0;
      if (n === 0) return '0 B';
      const units = ['B', 'KB', 'MB', 'GB'];
      const i = Math.min(Math.floor(Math.log(n) / Math.log(1024)), units.length - 1);
      return `${(n / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
    },

    formatDate(dateStr) {
      if (!dateStr) return '—';
      const d = new Date(dateStr);
      if (Number.isNaN(d.getTime())) return '—';
      return d.toLocaleString([], {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      });
    },

    toast(message, type = 'info', duration = 3800) {
      let container = document.getElementById('toast-container');
      if (!container) {
        container = document.createElement('div');
        container.id = 'toast-container';
        document.body.appendChild(container);
      }
      // Deduplicate identical active toasts so they never stack repeatedly
      const existing = Array.from(container.children).find((c) => c.dataset.msg === message);
      if (existing) return;

      const el = document.createElement('div');
      el.className = `toast ${type}`;
      el.dataset.msg = message;
      el.innerHTML = `<div style="flex:1;">${this.escapeHtml(message)}</div>`;
      container.appendChild(el);
      setTimeout(() => {
        el.style.opacity = '0';
        el.style.transform = 'translateY(8px)';
        el.style.transition = 'all 0.2s ease';
        setTimeout(() => el.remove(), 220);
      }, duration);
    },

    badgeClass(status) {
      const map = {
        online: 'badge-online',
        active: 'badge-active',
        completed: 'badge-completed',
        in_session: 'badge-in_session',
        pending_permission: 'badge-pending',
        waiting: 'badge-waiting',
        ringing: 'badge-ringing',
        offline: 'badge-offline',
        ended: 'badge-ended',
        rejected: 'badge-rejected',
        missed: 'badge-missed',
        failed: 'badge-failed'
      };
      return map[String(status || '').toLowerCase()] || 'badge-offline';
    },

    statusLabel(status) {
      return String(status || 'unknown').replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
    },

    requireAuth() {
      return true;
    },

    renderSidebar() {
      const sidebar = document.getElementById('sidebar');
      if (!sidebar) return;
      const activePage = document.body.dataset.page || '';
      const user = window.API.getUser() || { full_name: 'Workspace User', email: 'RemoteConnect Pro' };

      sidebar.innerHTML = `
        <a href="/dashboard.html" class="brand">
          <img src="/assets/logo.svg" alt="RemoteConnect Pro" />
          <span class="brand-text">
            <span class="brand-name">RemoteConnect</span>
            <span class="brand-tag">Pro Suite</span>
          </span>
        </a>
        <div class="nav-section-label">Workspace</div>
        <nav class="sidebar-nav">
          ${NAV_ITEMS.map((item) => `
            <a href="${item.href}" class="nav-link ${item.id === activePage ? 'active' : ''}">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${item.icon}</svg>
              <span>${item.label}</span>
            </a>
          `).join('')}
        </nav>
        <div class="sidebar-footer">
          <div class="user-chip">
            <div class="avatar" id="sidebar-avatar">${this.escapeHtml(this.initials(user.full_name))}</div>
            <div class="user-chip-info">
              <div class="user-chip-name" id="sidebar-name">${this.escapeHtml(user.full_name)}</div>
              <div class="user-chip-email" id="sidebar-email">${this.escapeHtml(user.email)}</div>
            </div>
          </div>
          <button class="btn btn-glass btn-sm" id="sidebar-logout-btn" style="width:100%;">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>
            Back to Home
          </button>
        </div>
      `;

      const logoutBtn = document.getElementById('sidebar-logout-btn');
      if (logoutBtn) logoutBtn.addEventListener('click', () => this.logout());

      // Mobile drawer handling
      const menuBtn = document.getElementById('mobile-menu-btn');
      const overlay = document.getElementById('sidebar-overlay');
      if (menuBtn && overlay) {
        menuBtn.addEventListener('click', () => {
          sidebar.classList.toggle('open');
          overlay.classList.toggle('open');
        });
        overlay.addEventListener('click', () => {
          sidebar.classList.remove('open');
          overlay.classList.remove('open');
        });
      }
    },

    updateSidebarUser(user) {
      if (!user) return;
      const nameEl = document.getElementById('sidebar-name');
      const emailEl = document.getElementById('sidebar-email');
      const avatarEl = document.getElementById('sidebar-avatar');
      if (nameEl) nameEl.textContent = user.full_name;
      if (emailEl) emailEl.textContent = user.email;
      if (avatarEl) avatarEl.textContent = this.initials(user.full_name);
    },

    async logout() {
      try {
        if (window.API.getToken()) {
          await window.API.post('/api/auth/logout');
        }
      } catch {
        // Proceed even if backend is not attached
      }
      if (window.RCSocket) window.RCSocket.disconnect();
      window.API.clearSession();
      window.location.href = '/index.html';
    },

    showIncomingCallModal({ callerName, sessionCode, onAccept, onReject }) {
      this.removeIncomingCallModal();
      const backdrop = document.createElement('div');
      backdrop.className = 'modal-backdrop';
      backdrop.id = 'global-incoming-call-modal';
      backdrop.innerHTML = `
        <div class="modal-card" style="text-align:center;">
          <div class="voice-orb-wrap active" style="margin-bottom:14px;">
            <div class="voice-pulse"></div>
            <div class="voice-pulse"></div>
            <div class="voice-avatar">${this.escapeHtml(this.initials(callerName))}</div>
          </div>
          <h3 class="modal-title">Incoming Voice Call</h3>
          <p class="muted small">${this.escapeHtml(callerName || 'Remote Peer')} is calling you${sessionCode ? ` in session <span class="mono" style="color:#c2410c;font-weight:700;">${this.escapeHtml(sessionCode)}</span>` : ''}.</p>
          <div class="call-controls" style="margin-top:22px;">
            <button class="call-btn end" id="g-reject-call" title="Reject Call">
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
            </button>
            <button class="call-btn accept" id="g-accept-call" title="Accept Call">
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.12.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.58 2.81.7A2 2 0 0 1 22 16.92z"/></svg>
            </button>
          </div>
        </div>
      `;
      document.body.appendChild(backdrop);

      document.getElementById('g-accept-call').addEventListener('click', () => {
        this.removeIncomingCallModal();
        if (onAccept) onAccept();
      });
      document.getElementById('g-reject-call').addEventListener('click', () => {
        this.removeIncomingCallModal();
        if (onReject) onReject();
      });
    },

    removeIncomingCallModal() {
      const el = document.getElementById('global-incoming-call-modal');
      if (el) el.remove();
    },

    copyText(text, msg = 'Copied to clipboard.') {
      if (navigator.clipboard && window.isSecureContext) {
        navigator.clipboard.writeText(text).then(() => this.toast(msg, 'success'));
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
        this.toast(msg, 'success');
      }
    }
  };

  window.UI = UI;
})();

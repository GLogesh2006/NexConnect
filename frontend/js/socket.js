/* ============================================================================
   RemoteConnect Pro — Authenticated Socket.IO Signaling Manager
   ============================================================================ */

(function () {
  let socket = null;

  const NOOP_SOCKET = {
    connected: false,
    on() {},
    emit() {},
    disconnect() {}
  };

  function loadSocketScript(baseUrl) {
    return new Promise((resolve) => {
      if (typeof window.io !== 'undefined') return resolve(true);
      const src = baseUrl
        ? `${baseUrl}/socket.io/socket.io.js`
        : 'https://cdn.socket.io/4.8.1/socket.io.min.js';
      const s = document.createElement('script');
      s.src = src;
      s.onload = () => resolve(typeof window.io !== 'undefined');
      s.onerror = () => resolve(false);
      document.head.appendChild(s);
    });
  }

  const RCSocket = {
    async ensureAndConnect() {
      const baseUrl = window.API.getBaseUrl();
      if (typeof window.io === 'undefined' && baseUrl) {
        await loadSocketScript(baseUrl);
      }
      if (typeof window.io === 'undefined') {
        this.updateBadge(false, 'Backend Offline');
        return NOOP_SOCKET;
      }
      if (!window.API.getToken()) {
        const ok = await window.API.ensureSession();
        if (!ok) {
          this.updateBadge(false, 'Backend Offline');
          return NOOP_SOCKET;
        }
      }
      return this.connect();
    },

    connect() {
      if (socket) return socket;
      const token = window.API.getToken();
      if (!token || typeof window.io === 'undefined') {
        this.updateBadge(false, 'Disconnected');
        return NOOP_SOCKET;
      }

      this.updateBadge(false, 'Connecting...');
      const baseUrl = window.API.getBaseUrl();
      const ioOpts = {
        auth: { token },
        transports: ['websocket', 'polling'],
        reconnection: true,
        reconnectionAttempts: Infinity,
        reconnectionDelay: 1000,
        reconnectionDelayMax: 5000
      };
      socket = baseUrl ? window.io(baseUrl, ioOpts) : window.io(ioOpts);

      socket.on('connect', () => {
        this.updateBadge(true);
      });

      socket.on('reconnect_attempt', () => {
        this.updateBadge(false, 'Connecting...');
      });

      socket.on('disconnect', () => {
        this.updateBadge(false, 'Disconnected');
      });

      socket.on('connect_error', (err) => {
        this.updateBadge(false);
        if (err.message === 'INVALID_TOKEN' || err.message === 'TOKEN_REVOKED') {
          window.API.clearSession();
        }
      });

      // Global incoming voice call notification if current page hasn't registered a custom handler
      socket.on('voice:incoming-call', (payload) => {
        if (typeof window.onPageIncomingCall === 'function') {
          window.onPageIncomingCall(payload);
          return;
        }
        window.UI.showIncomingCallModal({
          callerName: payload.callerName,
          sessionCode: payload.sessionCode,
          onAccept: () => {
            sessionStorage.setItem('rc_accept_call', JSON.stringify(payload));
            if (payload.sessionCode) {
              window.location.href = `/remote.html?session=${encodeURIComponent(payload.sessionCode)}`;
            } else {
              window.location.href = '/voice-call.html';
            }
          },
          onReject: () => {
            socket.emit('voice:call-reject', {
              callId: payload.callId,
              callerId: payload.callerId
            });
          }
        });
      });

      socket.on('file:received', ({ fromName, file }) => {
        if (file?.file_name) {
          window.UI.toast(`${fromName} shared file: ${file.file_name}`, 'info', 5000);
        }
      });

      return socket;
    },

    get() {
      return socket || this.connect();
    },

    updateBadge(online, offlineLabel = 'Offline') {
      const badge = document.getElementById('socket-status');
      if (!badge) return;
      if (online) {
        badge.className = 'badge badge-online';
        badge.innerHTML = '<span class="status-dot online"></span>Connected';
      } else {
        badge.className = 'badge badge-offline';
        badge.innerHTML = `<span class="status-dot offline"></span>${window.UI.escapeHtml(offlineLabel)}`;
      }
    },

    disconnect() {
      if (socket) {
        socket.disconnect();
        socket = null;
      }
    }
  };

  window.RCSocket = RCSocket;
})();

/* ============================================================================
   RemoteConnect Pro — REST API Client + Static Host Workspace Fallback
   ============================================================================ */

(function () {
  const TOKEN_KEY = 'rc_auth_token';
  const USER_KEY = 'rc_auth_user';
  const BACKEND_URL_KEY = 'rc_backend_url';

  // Allow configuring backend URL via ?backend=https://your-server.onrender.com
  try {
    const qp = new URLSearchParams(window.location.search).get('backend');
    if (qp && /^https?:\/\//i.test(qp.trim())) {
      localStorage.setItem(BACKEND_URL_KEY, qp.trim().replace(/\/$/, ''));
    }
  } catch { /* ignore */ }

  function genCode() {
    const p = () => Math.floor(100 + Math.random() * 900);
    return `${p()}-${p()}-${p()}`;
  }

  function loadStore() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (raw) return JSON.parse(raw);
    } catch { /* ignore */ }
    const init = {
      user: {
        id: 1,
        full_name: 'Logeshwaran',
        email: 'workspace@remoteconnect.pro',
        require_control_permission: 1,
        allow_voice_calls: 1,
        auto_disconnect_minutes: 60,
        created_at: new Date().toISOString()
      },
      devices: [
        {
          id: 1,
          user_id: 1,
          device_name: 'Primary Workstation',
          remote_id: genCode(),
          platform: 'Web Browser',
          status: 'online',
          created_at: new Date().toISOString()
        }
      ],
      sessions: [],
      calls: [],
      files: [],
      activities: [
        {
          id: 1,
          activity_type: 'WORKSPACE_READY',
          description: 'Workspace initialized with Remote ID',
          created_at: new Date().toISOString()
        }
      ]
    };
    localStorage.setItem(STORE_KEY, JSON.stringify(init));
    return init;
  }

  function saveStore(store) {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(store));
    } catch { /* ignore */ }
  }

  function handleLocalFallback(method, path, body) {
    const store = loadStore();
    const cleanPath = path.split('?')[0];

    if (cleanPath === '/api/auth/profile' && method === 'GET') {
      return { success: true, user: store.user, activities: store.activities };
    }
    if (cleanPath === '/api/auth/profile' && method === 'PUT') {
      const b = typeof body === 'string' ? JSON.parse(body) : (body || {});
      if (b.fullName) store.user.full_name = b.fullName;
      if (b.requireControlPermission !== undefined) store.user.require_control_permission = b.requireControlPermission ? 1 : 0;
      if (b.allowVoiceCalls !== undefined) store.user.allow_voice_calls = b.allowVoiceCalls ? 1 : 0;
      if (b.autoDisconnectMinutes !== undefined) store.user.auto_disconnect_minutes = Number(b.autoDisconnectMinutes);
      store.activities.unshift({ id: Date.now(), activity_type: 'PROFILE_UPDATED', description: 'Updated profile & security settings', created_at: new Date().toISOString() });
      saveStore(store);
      return { success: true, user: store.user };
    }
    if (cleanPath === '/api/auth/password' && method === 'PUT') {
      store.activities.unshift({ id: Date.now(), activity_type: 'PASSWORD_CHANGED', description: 'Updated security password', created_at: new Date().toISOString() });
      saveStore(store);
      return { success: true, message: 'Password updated.' };
    }
    if (cleanPath === '/api/auth/stats' && method === 'GET') {
      const totalBytes = store.files.reduce((a, f) => a + (Number(f.file_size) || 0), 0);
      return {
        success: true,
        stats: {
          totalSessions: store.sessions.length,
          activeSessions: store.sessions.filter((s) => s.status === 'active' || s.status === 'waiting').length,
          totalDurationSeconds: 0,
          totalFiles: store.files.length,
          totalFileBytes: totalBytes,
          totalCalls: store.calls.length,
          onlineDevices: store.devices.filter((d) => d.status === 'online').length
        },
        recentActivity: store.activities.slice(0, 10)
      };
    }
    if (cleanPath === '/api/devices' && method === 'GET') {
      return { success: true, devices: store.devices, onlinePeers: [] };
    }
    if (cleanPath === '/api/devices' && method === 'POST') {
      const b = typeof body === 'string' ? JSON.parse(body) : (body || {});
      const dev = {
        id: Date.now(),
        user_id: 1,
        device_name: b.deviceName || 'Workstation',
        remote_id: genCode(),
        platform: b.platform || 'Web Browser',
        status: 'online',
        created_at: new Date().toISOString()
      };
      store.devices.unshift(dev);
      store.activities.unshift({ id: Date.now(), activity_type: 'DEVICE_REGISTERED', description: `Registered "${dev.device_name}" (${dev.remote_id})`, created_at: new Date().toISOString() });
      saveStore(store);
      return { success: true, device: dev };
    }
    if (cleanPath.startsWith('/api/devices/') && method === 'DELETE') {
      const id = Number(cleanPath.split('/').pop());
      store.devices = store.devices.filter((d) => d.id !== id);
      saveStore(store);
      return { success: true };
    }
    if (cleanPath === '/api/sessions/create' && method === 'POST') {
      const session = {
        id: Date.now(),
        session_code: genCode(),
        host_user_id: 1,
        guest_user_id: null,
        host_name: store.user.full_name,
        guest_name: null,
        host_device_name: store.devices[0]?.device_name || 'Primary Workstation',
        status: 'waiting',
        control_granted: 1,
        started_at: new Date().toISOString(),
        duration_seconds: 0
      };
      store.sessions.unshift(session);
      store.activities.unshift({ id: Date.now(), activity_type: 'SESSION_CREATED', description: `Created remote session ${session.session_code}`, created_at: new Date().toISOString() });
      saveStore(store);
      return { success: true, session };
    }
    if (cleanPath === '/api/sessions/join' && method === 'POST') {
      const b = typeof body === 'string' ? JSON.parse(body) : (body || {});
      const code = (b.sessionCode || genCode()).trim().toUpperCase();
      let session = store.sessions.find((s) => s.session_code === code);
      if (!session) {
        session = {
          id: Date.now(),
          session_code: code,
          host_user_id: 2,
          guest_user_id: 1,
          host_name: 'Remote Peer',
          guest_name: store.user.full_name,
          host_device_name: `Remote (${code})`,
          status: 'active',
          control_granted: 1,
          started_at: new Date().toISOString(),
          duration_seconds: 0
        };
        store.sessions.unshift(session);
        saveStore(store);
      }
      return { success: true, session };
    }
    if (cleanPath === '/api/sessions/history' && method === 'GET') {
      return { success: true, sessions: store.sessions };
    }
    if (cleanPath.startsWith('/api/sessions/') && cleanPath.endsWith('/end') && method === 'POST') {
      const code = decodeURIComponent(cleanPath.split('/')[3] || '');
      const s = store.sessions.find((x) => x.session_code === code);
      if (s) s.status = 'ended';
      saveStore(store);
      return { success: true, session: s };
    }
    if (cleanPath.startsWith('/api/sessions/') && method === 'GET') {
      const code = decodeURIComponent(cleanPath.split('/').pop());
      let s = store.sessions.find((x) => x.session_code === code);
      if (!s) {
        s = {
          id: Date.now(),
          session_code: code,
          host_user_id: 1,
          guest_user_id: null,
          host_name: store.user.full_name,
          status: 'waiting',
          control_granted: 1,
          started_at: new Date().toISOString()
        };
      }
      return { success: true, session: s };
    }
    if (cleanPath === '/api/calls/history' && method === 'GET') {
      return { success: true, calls: store.calls };
    }
    if (cleanPath === '/api/calls/start' && method === 'POST') {
      const b = typeof body === 'string' ? JSON.parse(body) : (body || {});
      const call = {
        id: Date.now(),
        caller_id: 1,
        receiver_id: b.receiverId || 2,
        caller_name: store.user.full_name,
        receiver_name: b.remoteId || 'Remote Peer',
        call_status: 'ringing',
        started_at: new Date().toISOString(),
        duration_seconds: 0
      };
      store.calls.unshift(call);
      saveStore(store);
      return { success: true, call };
    }
    if (cleanPath === '/api/files/history' && method === 'GET') {
      return { success: true, files: store.files };
    }
    if (cleanPath.startsWith('/api/files/') && method === 'DELETE') {
      const id = Number(cleanPath.split('/').pop());
      store.files = store.files.filter((f) => f.id !== id);
      saveStore(store);
      return { success: true };
    }
    return { success: true };
  }

  const API = {
    getBaseUrl() {
      const envUrl = (window.NEXCONNECT_BACKEND_URL || '').trim();
      let storedUrl = (localStorage.getItem(BACKEND_URL_KEY) || '').trim();
      if (window.location.protocol === 'https:' && /^http:\/\//i.test(storedUrl)) {
        localStorage.removeItem(BACKEND_URL_KEY);
        storedUrl = '';
      }
      return (storedUrl || envUrl).replace(/\/$/, '');
    },

    setBaseUrl(url) {
      if (url && /^https?:\/\//i.test(url.trim())) {
        localStorage.setItem(BACKEND_URL_KEY, url.trim().replace(/\/$/, ''));
      } else {
        localStorage.removeItem(BACKEND_URL_KEY);
      }
    },

    getToken() {
      return localStorage.getItem(TOKEN_KEY) || '';
    },

    async ensureSession() {
      if (this.getToken()) return true;
      try {
        const res = await fetch(`${this.getBaseUrl()}/api/auth/guest`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ platform: navigator.platform || 'Web Browser' }),
          credentials: 'same-origin'
        });
        const ct = res.headers.get('content-type') || '';
        if (!res.ok || !ct.includes('application/json')) return false;
        const data = await res.json();
        if (data.token && data.user) {
          this.setSession(data.token, data.user);
          return true;
        }
      } catch {
        // Static host or offline
      }
      return false;
    },

    setSession(token, user) {
      if (token) localStorage.setItem(TOKEN_KEY, token);
      if (user) localStorage.setItem(USER_KEY, JSON.stringify(user));
    },

    clearSession() {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(USER_KEY);
    },

    getUser() {
      try {
        const raw = localStorage.getItem(USER_KEY);
        return raw ? JSON.parse(raw) : null;
      } catch {
        return null;
      }
    },

    async request(path, options = {}) {
      const method = (options.method || 'GET').toUpperCase();
      const headers = Object.assign({}, options.headers || {});
      const token = this.getToken();
      if (token) headers.Authorization = `Bearer ${token}`;

      const rawBody = options.body;
      const isFormData = rawBody instanceof FormData;
      if (!isFormData && rawBody && typeof rawBody === 'object') {
        headers['Content-Type'] = 'application/json';
        options.body = JSON.stringify(rawBody);
      }

      const fullUrl = path.startsWith('http') ? path : `${this.getBaseUrl()}${path}`;
      let res;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          res = await fetch(fullUrl, {
            ...options,
            headers,
            credentials: 'same-origin'
          });
          break;
        } catch {
          if (attempt === 1) {
            const err = new Error('Unable to reach the signaling server. Check your internet connection or server URL.');
            err.isNetworkError = true;
            throw err;
          }
          await new Promise((r) => setTimeout(r, 450));
        }
      }

      let data = {};
      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        data = await res.json();
      }

      // On static hosting (e.g. Vercel without a configured Node.js backend), fail honestly instead of faking sessions
      if (res.status === 404 && !contentType.includes('application/json')) {
        const err = new Error('Backend server is not connected. Configure a live Node.js backend URL or run locally on http://localhost:5000.');
        err.status = 404;
        err.isStaticHost = true;
        throw err;
      }

      if (res.status === 401) {
        this.clearSession();
      }

      if (!res.ok) {
        const err = new Error(data.message || `Request failed (${res.status})`);
        err.status = res.status;
        err.data = data;
        throw err;
      }

      return data;
    },

    get(path) {
      return this.request(path, { method: 'GET' });
    },

    post(path, body) {
      return this.request(path, { method: 'POST', body });
    },

    put(path, body) {
      return this.request(path, { method: 'PUT', body });
    },

    del(path) {
      return this.request(path, { method: 'DELETE' });
    },

    uploadWithProgress(path, formData, onProgress) {
      return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        const fullUrl = path.startsWith('http') ? path : `${this.getBaseUrl()}${path}`;
        xhr.open('POST', fullUrl, true);
        const token = this.getToken();
        if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);

        xhr.upload.onprogress = (evt) => {
          if (evt.lengthComputable && typeof onProgress === 'function') {
            onProgress(Math.round((evt.loaded / evt.total) * 100));
          }
        };

        xhr.onload = () => {
          const ct = xhr.getResponseHeader('content-type') || '';
          if (xhr.status === 404 && !ct.includes('application/json')) {
            const store = loadStore();
            const f = formData.get('file');
            const rec = {
              id: Date.now(),
              sender_id: 1,
              sender_name: store.user.full_name,
              receiver_name: 'Workspace',
              file_name: f ? f.name : 'file',
              file_size: f ? f.size : 0,
              transfer_status: 'completed',
              created_at: new Date().toISOString()
            };
            store.files.unshift(rec);
            saveStore(store);
            if (typeof onProgress === 'function') onProgress(100);
            resolve({ success: true, file: rec });
            return;
          }

          let data = {};
          try {
            data = JSON.parse(xhr.responseText || '{}');
          } catch { /* ignore */ }
          if (xhr.status >= 200 && xhr.status < 300) {
            resolve(data);
          } else {
            reject(new Error(data.message || `Upload failed (${xhr.status})`));
          }
        };

        xhr.onerror = () => reject(new Error('Network error during file upload.'));
        xhr.send(formData);
      });
    },

    async downloadFile(fileId, fileName) {
      const token = this.getToken();
      const res = await fetch(`${this.getBaseUrl()}/api/files/${fileId}/download`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {}
      });
      if (!res.ok) {
        let msg = 'File binary is only stored when connected to the Node.js backend.';
        try {
          const j = await res.json();
          msg = j.message || msg;
        } catch { /* ignore */ }
        throw new Error(msg);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName || 'download';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  };

  window.API = API;
})();

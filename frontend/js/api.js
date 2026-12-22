/* ============================================================================
   RemoteConnect Pro — REST API Client
   ============================================================================ */

(function () {
  const TOKEN_KEY = 'rc_auth_token';
  const USER_KEY = 'rc_auth_user';

  const API = {
    getToken() {
      return localStorage.getItem(TOKEN_KEY) || '';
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
      const headers = Object.assign({}, options.headers || {});
      const token = this.getToken();
      if (token) headers.Authorization = `Bearer ${token}`;

      const isFormData = options.body instanceof FormData;
      if (!isFormData && options.body && typeof options.body === 'object') {
        headers['Content-Type'] = 'application/json';
        options.body = JSON.stringify(options.body);
      }

      const res = await fetch(path, {
        ...options,
        headers,
        credentials: 'same-origin'
      });

      let data = {};
      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        data = await res.json();
      }

      // Detect static hosting (e.g. Vercel) where /api/* is not served by Node.js
      if (res.status === 404 && !contentType.includes('application/json')) {
        const err = new Error('Backend API is not connected on this static host.');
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
        xhr.open('POST', path, true);
        const token = this.getToken();
        if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);

        xhr.upload.onprogress = (evt) => {
          if (evt.lengthComputable && typeof onProgress === 'function') {
            onProgress(Math.round((evt.loaded / evt.total) * 100));
          }
        };

        xhr.onload = () => {
          let data = {};
          try {
            data = JSON.parse(xhr.responseText || '{}');
          } catch {
            // ignore
          }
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
      const res = await fetch(`/api/files/${fileId}/download`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {}
      });
      if (!res.ok) {
        let msg = 'Failed to download file.';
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

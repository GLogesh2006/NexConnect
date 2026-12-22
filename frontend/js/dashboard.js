/* ============================================================================
   RemoteConnect Pro — Dashboard Controller
   ============================================================================ */

document.addEventListener('DOMContentLoaded', async () => {
  if (!window.UI.requireAuth()) return;
  window.UI.renderSidebar();

  const socket = await window.RCSocket.ensureAndConnect();
  let primaryDevice = null;
  let currentUser = window.API.getUser();

  async function loadDashboard() {
    try {
      const [profileRes, statsRes, devicesRes, sessionsRes] = await Promise.all([
        window.API.get('/api/auth/profile'),
        window.API.get('/api/auth/stats'),
        window.API.get('/api/devices'),
        window.API.get('/api/sessions/history?limit=6')
      ]);

      currentUser = profileRes.user;
      window.API.setSession(null, currentUser);
      window.UI.updateSidebarUser(currentUser);
      document.getElementById('welcome-name').textContent = currentUser.full_name;

      // Stats
      const s = statsRes.stats;
      document.getElementById('stat-sessions').textContent = s.totalSessions;
      document.getElementById('stat-active').textContent = s.activeSessions;
      document.getElementById('stat-devices').textContent = s.onlineDevices;
      document.getElementById('stat-calls').textContent = s.totalCalls;
      document.getElementById('stat-files').textContent = s.totalFiles;
      document.getElementById('stat-file-size').textContent = `${window.UI.formatBytes(s.totalFileBytes)} total`;

      // My devices
      const myDevices = devicesRes.devices || [];
      primaryDevice = myDevices[0] || null;
      document.getElementById('primary-remote-id').textContent = primaryDevice
        ? primaryDevice.remote_id
        : 'NO DEVICE';

      if (primaryDevice && socket) {
        socket.emit('device:register', { deviceId: primaryDevice.id });
      }

      renderMyDevices(myDevices);
      renderOnlinePeers(devicesRes.onlinePeers || []);
      renderRecentSessions(sessionsRes.sessions || []);
      renderActivity(statsRes.recentActivity || []);
    } catch (err) {
      if (err.isStaticHost || err.status === 401) {
        renderMyDevices([]);
        renderOnlinePeers([]);
        renderRecentSessions([]);
        renderActivity([]);
        return;
      }
      window.UI.toast(err.message || 'Failed to load dashboard data.', 'error');
    }
  }

  function renderMyDevices(devices) {
    const el = document.getElementById('my-devices-list');
    if (devices.length === 0) {
      el.innerHTML = `<div class="empty-state"><h4>No Devices Registered</h4><p>Click "Register Device" to generate a Remote ID.</p></div>`;
      return;
    }

    el.innerHTML = devices.map((d) => `
      <div class="device-item">
        <div style="min-width:0;">
          <div style="font-weight:700;font-size:0.9rem;display:flex;align-items:center;gap:8px;">
            <span class="status-dot ${d.status === 'online' ? 'online' : (d.status === 'in_session' ? 'busy' : 'offline')}"></span>
            <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${window.UI.escapeHtml(d.device_name)}</span>
          </div>
          <div class="xs mono muted" style="margin-top:3px;">${window.UI.escapeHtml(d.remote_id)} • ${window.UI.escapeHtml(d.platform)}</div>
        </div>
        <div style="display:flex;gap:6px;align-items:center;">
          <button class="btn btn-glass btn-sm copy-dev-btn" data-id="${window.UI.escapeHtml(d.remote_id)}">Copy</button>
          <button class="btn btn-ghost btn-sm del-dev-btn" data-id="${d.id}" title="Remove device">&times;</button>
        </div>
      </div>
    `).join('');

    el.querySelectorAll('.copy-dev-btn').forEach((btn) => {
      btn.addEventListener('click', () => window.UI.copyText(btn.dataset.id, `Copied Remote ID ${btn.dataset.id}`));
    });
    el.querySelectorAll('.del-dev-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await window.API.del(`/api/devices/${btn.dataset.id}`);
          window.UI.toast('Device removed.', 'info');
          loadDashboard();
        } catch (err) {
          window.UI.toast(err.message, 'error');
        }
      });
    });
  }

  function renderOnlinePeers(peers) {
    const el = document.getElementById('online-peers-list');
    if (peers.length === 0) {
      el.innerHTML = `<div class="empty-state" style="padding:20px;"><p>No other peer devices are online right now. Ask a teammate to sign in or enter a Remote ID above.</p></div>`;
      return;
    }

    el.innerHTML = peers.map((p) => `
      <div class="device-item">
        <div>
          <div style="font-weight:700;font-size:0.9rem;display:flex;align-items:center;gap:8px;">
            <span class="status-dot ${p.status === 'online' ? 'online' : 'busy'}"></span>
            ${window.UI.escapeHtml(p.device_name)}
          </div>
          <div class="xs muted" style="margin-top:2px;">
            ${window.UI.escapeHtml(p.owner_name)} • <span class="mono">${window.UI.escapeHtml(p.remote_id)}</span>
          </div>
        </div>
        <div style="display:flex;gap:6px;">
          <button class="btn btn-primary btn-sm peer-connect-btn" data-code="${window.UI.escapeHtml(p.remote_id)}">Connect</button>
          <a href="/voice-call.html?peer=${encodeURIComponent(p.remote_id)}" class="btn btn-glass btn-sm">Call</a>
        </div>
      </div>
    `).join('');

    el.querySelectorAll('.peer-connect-btn').forEach((btn) => {
      btn.addEventListener('click', () => connectByCode(btn.dataset.code));
    });
  }

  function renderRecentSessions(sessions) {
    const tbody = document.getElementById('recent-sessions-body');
    if (sessions.length === 0) {
      tbody.innerHTML = `<tr><td colspan="5" style="text-align:center;padding:24px;" class="muted small">No sessions recorded yet.</td></tr>`;
      return;
    }

    tbody.innerHTML = sessions.map((s) => {
      const isHost = s.host_user_id === currentUser.id;
      const peerName = isHost ? (s.guest_name || 'Awaiting peer') : s.host_name;
      return `
        <tr>
          <td class="mono" style="font-weight:600;">${window.UI.escapeHtml(s.session_code)}</td>
          <td>${window.UI.escapeHtml(peerName)}</td>
          <td><span class="badge badge-info">${isHost ? 'Host' : 'Guest'}</span></td>
          <td><span class="badge ${window.UI.badgeClass(s.status)}">${window.UI.escapeHtml(window.UI.statusLabel(s.status))}</span></td>
          <td class="mono xs muted">${window.UI.formatDuration(s.duration_seconds)}</td>
        </tr>
      `;
    }).join('');
  }

  function renderActivity(activities) {
    const el = document.getElementById('recent-activity-list');
    if (activities.length === 0) {
      el.innerHTML = `<div class="empty-state" style="padding:20px;"><p>No recent activity.</p></div>`;
      return;
    }

    el.innerHTML = activities.slice(0, 7).map((a) => `
      <div class="activity-item">
        <span class="status-dot online" style="margin-top:6px;"></span>
        <div style="min-width:0;flex:1;">
          <div class="small" style="color:#e2e8f0;">${window.UI.escapeHtml(a.description)}</div>
          <div class="xs muted">${window.UI.formatDate(a.created_at)}</div>
        </div>
      </div>
    `).join('');
  }

  async function connectByCode(code) {
    try {
      const res = await window.API.post('/api/sessions/join', { sessionCode: code });
      window.location.href = `/remote.html?session=${encodeURIComponent(res.session.session_code)}`;
    } catch (err) {
      window.UI.toast(err.message, 'error');
    }
  }

  // Copy primary Remote ID
  document.getElementById('copy-id-btn').addEventListener('click', () => {
    if (!primaryDevice) return window.UI.toast('No device registered yet.', 'warning');
    window.UI.copyText(primaryDevice.remote_id, `Copied Remote ID: ${primaryDevice.remote_id}`);
  });

  // Generate fresh Session ID & open Remote Desktop workspace
  document.getElementById('generate-session-btn').addEventListener('click', async () => {
    try {
      const res = await window.API.post('/api/sessions/create', {
        deviceId: primaryDevice ? primaryDevice.id : null
      });
      window.UI.toast(`Session ${res.session.session_code} created!`, 'success');
      setTimeout(() => {
        window.location.href = `/remote.html?session=${encodeURIComponent(res.session.session_code)}`;
      }, 350);
    } catch (err) {
      window.UI.toast(err.message, 'error');
    }
  });

  // Connect form
  document.getElementById('connect-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const code = document.getElementById('connect-code').value.trim();
    if (!code) return;
    connectByCode(code);
  });

  // Quick Voice Call form
  const quickVoiceForm = document.getElementById('quick-voice-form');
  if (quickVoiceForm) {
    quickVoiceForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const peer = document.getElementById('quick-voice-id').value.trim();
      window.location.href = peer
        ? `/voice-call.html?peer=${encodeURIComponent(peer)}`
        : '/voice-call.html';
    });
  }

  // Register device modal
  const modal = document.getElementById('device-modal');
  document.getElementById('add-device-btn').addEventListener('click', () => modal.classList.remove('hidden'));
  document.getElementById('close-device-modal').addEventListener('click', () => modal.classList.add('hidden'));
  document.getElementById('device-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const deviceName = document.getElementById('device-name-input').value.trim();
    const platform = document.getElementById('device-platform-input').value;
    try {
      const res = await window.API.post('/api/devices', { deviceName, platform });
      modal.classList.add('hidden');
      document.getElementById('device-form').reset();
      window.UI.toast(`Device registered! Remote ID: ${res.device.remote_id}`, 'success');
      loadDashboard();
    } catch (err) {
      window.UI.toast(err.message, 'error');
    }
  });

  document.getElementById('refresh-devices-btn').addEventListener('click', loadDashboard);

  if (socket) {
    socket.on('devices:changed', () => loadDashboard());
    socket.on('session:permission-request', (req) => {
      window.UI.toast(`${req.guestName} is requesting access to session ${req.sessionCode}. Opening Remote Console...`, 'warning', 5000);
      setTimeout(() => {
        window.location.href = `/remote.html?session=${encodeURIComponent(req.sessionCode)}`;
      }, 900);
    });
  }

  await loadDashboard();
});

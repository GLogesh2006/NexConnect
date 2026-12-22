/* ============================================================================
   RemoteConnect Pro — Session & Voice Call History Controller
   ============================================================================ */

document.addEventListener('DOMContentLoaded', async () => {
  if (!window.UI.requireAuth()) return;
  window.UI.renderSidebar();
  await window.RCSocket.ensureAndConnect();
  const currentUser = window.API.getUser();
  window.UI.updateSidebarUser(currentUser);

  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      const tab = btn.dataset.tab;
      document.getElementById('tab-sessions').classList.toggle('hidden', tab !== 'sessions');
      document.getElementById('tab-calls').classList.toggle('hidden', tab !== 'calls');
    });
  });

  async function loadAll() {
    try {
      const [sessRes, callRes] = await Promise.all([
        window.API.get('/api/sessions/history?limit=100'),
        window.API.get('/api/calls/history?limit=100')
      ]);

      const sessions = sessRes.sessions || [];
      const calls = callRes.calls || [];

      document.getElementById('sessions-count').textContent = `${sessions.length} records`;
      document.getElementById('calls-count').textContent = `${calls.length} records`;

      const sBody = document.getElementById('sessions-history-body');
      if (sessions.length === 0) {
        sBody.innerHTML = `<tr><td colspan="8" style="text-align:center;padding:28px;" class="muted small">No remote desktop sessions recorded yet.</td></tr>`;
      } else {
        sBody.innerHTML = sessions.map((s) => {
          const isHost = s.host_user_id === currentUser.id;
          return `
            <tr>
              <td class="mono" style="font-weight:700;">${window.UI.escapeHtml(s.session_code)}</td>
              <td>${window.UI.escapeHtml(s.host_device_name || s.host_remote_id || 'Web Device')}</td>
              <td>${window.UI.escapeHtml(s.host_name)} &rarr; ${window.UI.escapeHtml(s.guest_name || 'Pending')}</td>
              <td><span class="badge badge-info">${isHost ? 'Host' : 'Guest'}</span></td>
              <td><span class="badge ${s.control_granted ? 'badge-online' : 'badge-offline'}">${s.control_granted ? 'Granted' : 'View Only'}</span></td>
              <td><span class="badge ${window.UI.badgeClass(s.status)}">${window.UI.escapeHtml(window.UI.statusLabel(s.status))}</span></td>
              <td class="xs muted">${window.UI.formatDate(s.started_at)}</td>
              <td class="mono xs muted">${window.UI.formatDuration(s.duration_seconds)}</td>
            </tr>
          `;
        }).join('');
      }

      const cBody = document.getElementById('calls-history-body');
      if (calls.length === 0) {
        cBody.innerHTML = `<tr><td colspan="6" style="text-align:center;padding:28px;" class="muted small">No voice calls recorded yet.</td></tr>`;
      } else {
        cBody.innerHTML = calls.map((c) => `
          <tr>
            <td class="mono xs muted">${window.UI.escapeHtml(c.session_code || 'Direct Call')}</td>
            <td>${window.UI.escapeHtml(c.caller_name)}</td>
            <td>${window.UI.escapeHtml(c.receiver_name)}</td>
            <td><span class="badge ${window.UI.badgeClass(c.call_status)}">${window.UI.escapeHtml(window.UI.statusLabel(c.call_status))}</span></td>
            <td class="xs muted">${window.UI.formatDate(c.started_at)}</td>
            <td class="mono xs muted">${window.UI.formatDuration(c.duration_seconds)}</td>
          </tr>
        `).join('');
      }
    } catch (err) {
      if (err.isStaticHost || err.status === 401) {
        document.getElementById('sessions-history-body').innerHTML = `<tr><td colspan="8" style="text-align:center;padding:28px;" class="muted small">No remote desktop sessions recorded yet.</td></tr>`;
        document.getElementById('calls-history-body').innerHTML = `<tr><td colspan="6" style="text-align:center;padding:28px;" class="muted small">No voice calls recorded yet.</td></tr>`;
        return;
      }
      window.UI.toast(err.message, 'error');
    }
  }

  document.getElementById('refresh-history-btn').addEventListener('click', loadAll);
  await loadAll();
});

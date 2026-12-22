/* ============================================================================
   RemoteConnect Pro — Profile & Security Settings Controller
   ============================================================================ */

document.addEventListener('DOMContentLoaded', async () => {
  if (!window.UI.requireAuth()) return;
  window.UI.renderSidebar();
  await window.RCSocket.ensureAndConnect();
  window.UI.updateSidebarUser(window.API.getUser());

  async function loadProfile() {
    try {
      const res = await window.API.get('/api/auth/profile');
      const u = res.user;
      window.API.setSession(null, u);
      window.UI.updateSidebarUser(u);

      document.getElementById('profile-avatar').textContent = window.UI.initials(u.full_name);
      document.getElementById('profile-display-name').textContent = u.full_name;
      document.getElementById('profile-display-email').textContent = u.email;
      document.getElementById('profile-joined').textContent = `Member since ${window.UI.formatDate(u.created_at)}`;

      document.getElementById('full-name-input').value = u.full_name;
      document.getElementById('email-readonly').value = u.email;
      document.getElementById('auto-disconnect-input').value = u.auto_disconnect_minutes || 60;
      document.getElementById('toggle-permission').checked = Boolean(u.require_control_permission);
      document.getElementById('toggle-voice').checked = Boolean(u.allow_voice_calls);

      const actList = document.getElementById('settings-activity-list');
      const acts = res.activities || [];
      if (acts.length === 0) {
        actList.innerHTML = `<p class="small muted">No security events logged yet.</p>`;
      } else {
        actList.innerHTML = acts.slice(0, 8).map((a) => `
          <div class="activity-item">
            <span class="status-dot online" style="margin-top:6px;"></span>
            <div>
              <div class="small">${window.UI.escapeHtml(a.description)}</div>
              <div class="xs muted">${window.UI.escapeHtml(a.activity_type)} • ${window.UI.formatDate(a.created_at)}</div>
            </div>
          </div>
        `).join('');
      }
    } catch (err) {
      if (err.isStaticHost || err.status === 401) {
        document.getElementById('profile-display-name').textContent = 'Workspace User';
        document.getElementById('profile-display-email').textContent = 'Static Preview Mode (connect Node.js + MySQL backend for persistence)';
        document.getElementById('settings-activity-list').innerHTML = `<p class="small muted">Connect backend server to view security logs.</p>`;
        return;
      }
      window.UI.toast(err.message, 'error');
    }
  }

  document.getElementById('profile-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const payload = {
        fullName: document.getElementById('full-name-input').value.trim(),
        autoDisconnectMinutes: Number(document.getElementById('auto-disconnect-input').value),
        requireControlPermission: document.getElementById('toggle-permission').checked,
        allowVoiceCalls: document.getElementById('toggle-voice').checked
      };
      const res = await window.API.put('/api/auth/profile', payload);
      window.API.setSession(null, res.user);
      window.UI.updateSidebarUser(res.user);
      document.getElementById('profile-display-name').textContent = res.user.full_name;
      document.getElementById('profile-avatar').textContent = window.UI.initials(res.user.full_name);
      window.UI.toast('Profile and security settings saved.', 'success');
      loadProfile();
    } catch (err) {
      window.UI.toast(err.isStaticHost ? 'Connect Node.js + MySQL backend to save profile changes.' : err.message, err.isStaticHost ? 'warning' : 'error');
    }
  });

  document.getElementById('password-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const currentPassword = document.getElementById('current-password').value;
    const newPassword = document.getElementById('new-password').value;
    const confirmPassword = document.getElementById('confirm-new-password').value;

    if (newPassword !== confirmPassword) {
      window.UI.toast('New passwords do not match.', 'error');
      return;
    }

    try {
      await window.API.put('/api/auth/password', { currentPassword, newPassword });
      document.getElementById('password-form').reset();
      window.UI.toast('Password updated securely with bcrypt.', 'success');
      loadProfile();
    } catch (err) {
      window.UI.toast(err.isStaticHost ? 'Connect Node.js + MySQL backend to update password.' : err.message, err.isStaticHost ? 'warning' : 'error');
    }
  });

  document.getElementById('logout-btn').addEventListener('click', () => window.UI.logout());

  await loadProfile();
});

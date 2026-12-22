/* ============================================================================
   RemoteConnect Pro — File Transfer Controller
   ============================================================================ */

document.addEventListener('DOMContentLoaded', async () => {
  if (!window.UI.requireAuth()) return;
  window.UI.renderSidebar();

  const socket = await window.RCSocket.ensureAndConnect();
  const currentUser = window.API.getUser();
  window.UI.updateSidebarUser(currentUser);

  const dropzone = document.getElementById('file-dropzone');
  const fileInput = document.getElementById('file-input');
  const fileLabel = document.getElementById('selected-file-label');
  const uploadBtn = document.getElementById('upload-file-btn');
  const progressSection = document.getElementById('upload-progress-section');
  const progressName = document.getElementById('upload-progress-name');
  const progressPct = document.getElementById('upload-progress-pct');
  const progressBar = document.getElementById('upload-progress-bar');

  let selectedFile = null;

  function setSelectedFile(file) {
    selectedFile = file || null;
    if (selectedFile) {
      fileLabel.textContent = `${selectedFile.name} (${window.UI.formatBytes(selectedFile.size)})`;
      uploadBtn.disabled = false;
    } else {
      fileLabel.textContent = 'No file selected';
      uploadBtn.disabled = true;
    }
  }

  dropzone.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', () => setSelectedFile(fileInput.files?.[0]));

  dropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropzone.classList.add('dragover');
  });
  dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
  dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.classList.remove('dragover');
    const file = e.dataTransfer.files?.[0];
    if (file) setSelectedFile(file);
  });

  uploadBtn.addEventListener('click', async () => {
    if (!selectedFile) return;
    const sessionCode = document.getElementById('file-session-code').value.trim();
    const fd = new FormData();
    fd.append('file', selectedFile);
    if (sessionCode) fd.append('sessionCode', sessionCode);

    uploadBtn.disabled = true;
    progressSection.classList.remove('hidden');
    progressName.textContent = `Uploading ${selectedFile.name}...`;
    progressPct.textContent = '0%';
    progressBar.style.width = '0%';

    try {
      const res = await window.API.uploadWithProgress('/api/files/upload', fd, (pct) => {
        progressPct.textContent = `${pct}%`;
        progressBar.style.width = `${pct}%`;
      });

      if (sessionCode && socket) {
        socket.emit('file:notify', { sessionCode, file: res.file });
      }

      window.UI.toast('File uploaded and saved to transfer history.', 'success');
      setSelectedFile(null);
      fileInput.value = '';
      loadHistory();
    } catch (err) {
      window.UI.toast(err.message, 'error');
      uploadBtn.disabled = false;
    } finally {
      setTimeout(() => progressSection.classList.add('hidden'), 1400);
    }
  });

  async function loadHistory() {
    try {
      const res = await window.API.get('/api/files/history?limit=100');
      const files = res.files || [];
      const tbody = document.getElementById('files-table-body');

      if (files.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;padding:28px;" class="muted small">No files transferred yet.</td></tr>`;
        return;
      }

      tbody.innerHTML = files.map((f) => `
        <tr>
          <td style="font-weight:600;max-width:240px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${window.UI.escapeHtml(f.file_name)}</td>
          <td class="mono xs muted">${window.UI.formatBytes(f.file_size)}</td>
          <td>${window.UI.escapeHtml(f.sender_name || '—')}</td>
          <td>${window.UI.escapeHtml(f.receiver_name || (f.session_code ? `Session ${f.session_code}` : 'Self / Vault'))}</td>
          <td><span class="badge ${window.UI.badgeClass(f.transfer_status)}">${window.UI.escapeHtml(window.UI.statusLabel(f.transfer_status))}</span></td>
          <td class="xs muted">${window.UI.formatDate(f.created_at)}</td>
          <td>
            <div style="display:flex;gap:6px;">
              <button class="btn btn-glass btn-sm dl-btn" data-id="${f.id}" data-name="${window.UI.escapeHtml(f.file_name)}">Download</button>
              ${f.sender_id === currentUser.id ? `<button class="btn btn-danger btn-sm del-btn" data-id="${f.id}">Delete</button>` : ''}
            </div>
          </td>
        </tr>
      `).join('');

      tbody.querySelectorAll('.dl-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          try {
            await window.API.downloadFile(btn.dataset.id, btn.dataset.name);
          } catch (err) {
            window.UI.toast(err.message, 'error');
          }
        });
      });

      tbody.querySelectorAll('.del-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          try {
            await window.API.del(`/api/files/${btn.dataset.id}`);
            window.UI.toast('File deleted.', 'info');
            loadHistory();
          } catch (err) {
            window.UI.toast(err.message, 'error');
          }
        });
      });
    } catch (err) {
      if (err.isStaticHost || err.status === 401) {
        document.getElementById('files-table-body').innerHTML = `<tr><td colspan="7" style="text-align:center;padding:28px;" class="muted small">No files transferred yet.</td></tr>`;
        return;
      }
      window.UI.toast(err.message, 'error');
    }
  }

  document.getElementById('refresh-files-btn').addEventListener('click', loadHistory);
  if (socket) socket.on('file:received', () => loadHistory());

  await loadHistory();
});

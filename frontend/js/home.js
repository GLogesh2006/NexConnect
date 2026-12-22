/* ============================================================================
   NexConnect — Two-Option Home Page Controller
   1. Generate Code ID   2. Write Code ID
   ============================================================================ */

document.addEventListener('DOMContentLoaded', async () => {
  const socket = await window.RCSocket.ensureAndConnect();
  const backendAlert = document.getElementById('backend-alert');
  const backendForm = document.getElementById('backend-url-form');
  const backendInput = document.getElementById('backend-url-input');

  if (backendInput && window.API.getBaseUrl()) {
    backendInput.value = window.API.getBaseUrl();
  }
  if (backendForm) {
    backendForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const val = backendInput.value.trim();
      if (window.location.protocol === 'https:' && /^http:\/\//i.test(val)) {
        window.UI.toast(
          'Browser blocks http:// inside an https:// site. Open http://localhost:5000 directly in your address bar, or enter an https:// backend URL (e.g. Render).',
          'error',
          6000
        );
        return;
      }
      window.API.setBaseUrl(val);
      window.API.clearSession();
      window.location.reload();
    });
  }

  // Show honest warning if no real Socket.IO backend is reachable
  if (!window.API.getToken() && backendAlert) {
    backendAlert.classList.remove('hidden');
  }

  const generatedCodeEl = document.getElementById('generated-code');
  const hostWaitDot = document.getElementById('host-wait-dot');
  const hostWaitText = document.getElementById('host-wait-text');
  const generateBtn = document.getElementById('generate-code-btn');
  const copyBtn = document.getElementById('copy-code-btn');
  const startSessionBtn = document.getElementById('start-session-btn');

  const connectForm = document.getElementById('connect-code-form');
  const peerCodeInput = document.getElementById('peer-code-input');
  const peerCodeError = document.getElementById('peer-code-error');
  const guestStatusDot = document.getElementById('guest-status-dot');
  const guestStatusText = document.getElementById('guest-status-text');
  const connectBtn = document.getElementById('connect-code-btn');

  let activeHostedCode = null;

  function setHostWaiting(state, text) {
    hostWaitDot.className = `status-dot ${state}`;
    hostWaitText.textContent = text;
  }

  function setGuestStatus(state, text) {
    guestStatusDot.className = `status-dot ${state}`;
    guestStatusText.textContent = text;
  }

  // Option 1: Generate Code ID
  generateBtn.addEventListener('click', async () => {
    generateBtn.disabled = true;
    generateBtn.textContent = 'Generating...';
    try {
      const res = await window.API.post('/api/sessions/create', {});
      activeHostedCode = res.session.session_code;
      generatedCodeEl.textContent = activeHostedCode;
      copyBtn.disabled = false;
      startSessionBtn.disabled = false;
      setHostWaiting('busy', 'Waiting for another connection...');

      // Join the session room right away so incoming requests arrive immediately
      socket.emit('session:join-room', { sessionCode: activeHostedCode, role: 'host' });
      window.UI.toast(`Code ID ${activeHostedCode} generated. Share it with your peer.`, 'success');
    } catch (err) {
      window.UI.toast(err.message || 'Could not generate Code ID.', 'error');
    } finally {
      generateBtn.disabled = false;
      generateBtn.textContent = 'Generate Code ID';
    }
  });

  copyBtn.addEventListener('click', () => {
    if (!activeHostedCode) return;
    window.UI.copyText(activeHostedCode, `Copied Code ID: ${activeHostedCode}`);
  });

  startSessionBtn.addEventListener('click', () => {
    if (!activeHostedCode) return;
    window.location.href = `/remote.html?session=${encodeURIComponent(activeHostedCode)}`;
  });

  // Handle incoming connection request while host is on Home page
  socket.on('session:permission-request', (req) => {
    const modal = document.getElementById('home-perm-modal');
    document.getElementById('home-perm-guest').textContent = req.guestName || 'A user';
    document.getElementById('home-perm-code').textContent = req.sessionCode;
    modal.classList.remove('hidden');

    setHostWaiting('online', `${req.guestName || 'Peer'} is requesting to connect`);

    document.getElementById('home-perm-accept').onclick = () => {
      const grantControl = document.getElementById('home-perm-control').checked;
      modal.classList.add('hidden');
      socket.emit('session:permission-response', {
        sessionCode: req.sessionCode,
        approved: true,
        grantControl
      });
      window.location.href = `/remote.html?session=${encodeURIComponent(req.sessionCode)}`;
    };

    document.getElementById('home-perm-reject').onclick = () => {
      modal.classList.add('hidden');
      socket.emit('session:permission-response', {
        sessionCode: req.sessionCode,
        approved: false,
        grantControl: false
      });
      setHostWaiting('busy', 'Waiting for another connection...');
      window.UI.toast('Connection request rejected.', 'info');
    };
  });

  // Option 2: Write Code ID & Connect
  connectForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    peerCodeError.textContent = '';

    const raw = peerCodeInput.value.trim().toUpperCase();
    if (!/^[A-Z0-9-]{5,24}$/.test(raw)) {
      peerCodeError.textContent = 'Please enter a valid Code ID (e.g. 482-910-374).';
      return;
    }

    connectBtn.disabled = true;
    connectBtn.textContent = 'Connecting...';
    setGuestStatus('busy', 'Connecting — sending request to host...');

    try {
      const res = await window.API.post('/api/sessions/join', { sessionCode: raw });
      const code = res.session.session_code;
      setGuestStatus('online', 'Connected! Opening session...');
      window.location.href = `/remote.html?session=${encodeURIComponent(code)}`;
    } catch (err) {
      setGuestStatus('offline', 'Disconnected — check the Code ID and try again');
      peerCodeError.textContent = err.message || 'Could not find an active session for that Code ID.';
      connectBtn.disabled = false;
      connectBtn.textContent = 'Connect';
    }
  });
});

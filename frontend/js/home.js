/* ============================================================================
   NexConnect — Zero-Backend PeerJS Home Page Controller
   1. Generate Code ID   2. Write Code ID
   ============================================================================ */

document.addEventListener('DOMContentLoaded', () => {
  const statusBadge = document.getElementById('socket-status');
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

  let activePeer = null;
  let activeHostedCode = null;
  let pendingGuestConn = null;

  function setOnlineBadge(online, text) {
    if (!statusBadge) return;
    statusBadge.className = online ? 'badge badge-online' : 'badge badge-offline';
    statusBadge.innerHTML = `<span class="status-dot ${online ? 'online' : 'offline'}"></span>${window.UI.escapeHtml(text)}`;
  }

  function setHostWaiting(state, text) {
    hostWaitDot.className = `status-dot ${state}`;
    hostWaitText.textContent = text;
  }

  function setGuestStatus(state, text) {
    guestStatusDot.className = `status-dot ${state}`;
    guestStatusText.textContent = text;
  }

  function initStandbyPeer() {
    if (activePeer && !activePeer.destroyed) return;
    setOnlineBadge(false, 'Connecting...');
    try {
      activePeer = window.NXPeer.createPeer(undefined, {
        onOpen() {
          setOnlineBadge(true, 'Online');
        },
        onDisconnected() {
          setOnlineBadge(false, 'Reconnecting...');
        },
        onError(err) {
          if (err?.type === 'network' || err?.type === 'server-error') {
            setOnlineBadge(false, 'Reconnecting...');
            setTimeout(() => initStandbyPeer(), 2500);
          }
        }
      });
    } catch (err) {
      setOnlineBadge(false, 'Offline');
      window.UI.toast(err.message, 'error');
    }
  }

  initStandbyPeer();

  // Option 1: Generate Code ID (registers nexconnect-<9digits> with PeerJS)
  generateBtn.addEventListener('click', () => {
    generateBtn.disabled = true;
    generateBtn.textContent = 'Generating...';
    setHostWaiting('busy', 'Registering Code ID...');

    if (activePeer && !activePeer.destroyed) {
      activePeer.destroy();
    }

    const code = window.NXPeer.generateCode();
    const hostId = window.NXPeer.hostPeerId(code);

    try {
      activePeer = window.NXPeer.createPeer(hostId, {
        onOpen(id) {
          console.log('Host registered as:', id);
          activeHostedCode = code;
          generatedCodeEl.textContent = code;
          copyBtn.disabled = false;
          startSessionBtn.disabled = false;
          generateBtn.disabled = false;
          generateBtn.textContent = 'Generate Code ID';
          setOnlineBadge(true, 'Online');
          setHostWaiting('busy', 'Waiting for another connection...');
          window.UI.toast(`Code ID ${code} ready! Share it with your peer.`, 'success');
        },
        onDisconnected() {
          setOnlineBadge(false, 'Reconnecting...');
        },
        onConnection(conn) {
          conn.on('data', (msg) => {
            if (!msg || typeof msg !== 'object') return;
            if (msg.type === 'connect-request') {
              pendingGuestConn = conn;
              showHostPermissionModal(code, msg.guestLabel || 'Remote Peer', conn);
            }
          });
        },
        onError(err) {
          generateBtn.disabled = false;
          generateBtn.textContent = 'Generate Code ID';
          if (err?.type === 'unavailable-id') {
            // Retry with a new random code automatically
            setTimeout(() => generateBtn.click(), 200);
            return;
          }
          setHostWaiting('offline', 'Connection error — please try again');
          window.UI.toast(err?.message || 'Could not register Code ID.', 'error');
        }
      });
    } catch (err) {
      generateBtn.disabled = false;
      generateBtn.textContent = 'Generate Code ID';
      window.UI.toast(err.message, 'error');
    }
  });

  function showHostPermissionModal(code, guestLabel, conn) {
    const modal = document.getElementById('home-perm-modal');
    document.getElementById('home-perm-guest').textContent = guestLabel;
    document.getElementById('home-perm-code').textContent = code;
    modal.classList.remove('hidden');
    setHostWaiting('online', `${guestLabel} wants to connect`);

    document.getElementById('home-perm-accept').onclick = () => {
      const unlockControl = document.getElementById('home-perm-control').checked;
      modal.classList.add('hidden');
      try {
        conn.send({
          type: 'connect-accepted',
          sessionCode: code,
          controlUnlocked: unlockControl
        });
      } catch { /* ignore */ }
      setTimeout(() => {
        if (activePeer && !activePeer.destroyed) activePeer.destroy();
        window.location.href = `/remote.html?session=${encodeURIComponent(code)}&role=host&approved=1&ctrl=${unlockControl ? '1' : '0'}`;
      }, 250);
    };

    document.getElementById('home-perm-reject').onclick = () => {
      modal.classList.add('hidden');
      try {
        conn.send({ type: 'connect-rejected' });
        setTimeout(() => conn.close(), 150);
      } catch { /* ignore */ }
      pendingGuestConn = null;
      setHostWaiting('busy', 'Waiting for another connection...');
      window.UI.toast('Connection request rejected.', 'info');
    };
  }

  copyBtn.addEventListener('click', () => {
    if (!activeHostedCode) return;
    window.UI.copyText(activeHostedCode, `Copied Code ID: ${activeHostedCode}`);
  });

  startSessionBtn.addEventListener('click', () => {
    if (!activeHostedCode) return;
    if (activePeer && !activePeer.destroyed) activePeer.destroy();
    window.location.href = `/remote.html?session=${encodeURIComponent(activeHostedCode)}&role=host`;
  });

  // Option 2: Write Code ID & Connect (accepts with or without hyphens)
  connectForm.addEventListener('submit', (e) => {
    e.preventDefault();
    peerCodeError.textContent = '';

    const digits = window.NXPeer.normalizeId(peerCodeInput.value);
    if (digits.length !== 9) {
      peerCodeError.textContent = 'Please enter a valid 9-digit Code ID (e.g. 839-568-224 or 839568224).';
      return;
    }

    const formatted = window.NXPeer.formatCode(digits);
    const targetHostId = window.NXPeer.hostPeerId(digits);

    connectBtn.disabled = true;
    connectBtn.textContent = 'Connecting...';
    setGuestStatus('busy', 'Connecting to host...');

    const startConnect = () => {
      if (!activePeer || !activePeer.open) return;
      console.log('Guest connecting to:', targetHostId);
      let settled = false;
      let retryTimer = null;

      const failTimer = setTimeout(() => {
        if (settled) return;
        settled = true;
        if (retryTimer) clearTimeout(retryTimer);
        console.error('PeerJS connection timeout. Target ID:', targetHostId);
        connectBtn.disabled = false;
        connectBtn.textContent = 'Connect';
        setGuestStatus('offline', 'Host did not respond — check the Code ID and ensure Host is online');
        peerCodeError.textContent = 'Could not reach that Code ID. Ask the Host to keep their page open.';
      }, 10000);

      const attemptConnect = () => {
        if (settled || !activePeer || activePeer.destroyed || !activePeer.open) return;
        const conn = activePeer.connect(targetHostId, { reliable: true });

        conn.on('open', () => {
          conn.send({
            type: 'connect-request',
            guestLabel: 'Remote Peer',
            sessionCode: formatted
          });
          setGuestStatus('busy', 'Request sent — waiting for Host to accept...');
        });

        conn.on('data', (msg) => {
          if (!msg || typeof msg !== 'object') return;
          if (msg.type === 'connect-accepted') {
            settled = true;
            clearTimeout(failTimer);
            setGuestStatus('online', 'Accepted! Opening session...');
            setTimeout(() => {
              if (activePeer && !activePeer.destroyed) activePeer.destroy();
              window.location.href = `/remote.html?session=${encodeURIComponent(formatted)}&role=guest&approved=1&ctrl=${msg.controlUnlocked ? '1' : '0'}`;
            }, 200);
          } else if (msg.type === 'connect-rejected') {
            settled = true;
            clearTimeout(failTimer);
            connectBtn.disabled = false;
            connectBtn.textContent = 'Connect';
            setGuestStatus('offline', 'Connection rejected by Host');
            peerCodeError.textContent = 'The Host declined your connection request.';
          }
        });

        conn.on('error', (err) => {
          console.error('PeerJS DataChannel error. Target:', targetHostId, 'Type:', err?.type, err);
          if (!settled) {
            retryTimer = setTimeout(attemptConnect, 1200);
          }
        });
      };

      attemptConnect();
    };

    if (!activePeer || activePeer.destroyed || !activePeer.open) {
      if (activePeer && !activePeer.destroyed) activePeer.destroy();
      activePeer = window.NXPeer.createPeer(window.NXPeer.guestPeerId(digits), {
        onOpen(id) {
          console.log('Guest registered as:', id);
          setOnlineBadge(true, 'Online');
          startConnect();
        },
        onError(err) {
          console.error('PeerJS Guest error. Target:', targetHostId, 'Type:', err?.type, err);
          if (err?.type === 'peer-unavailable') {
            // Let the 10s retry timer handle transient Host transition
            return;
          }
          connectBtn.disabled = false;
          connectBtn.textContent = 'Connect';
          setGuestStatus('offline', 'Disconnected — could not reach PeerJS signaling');
          peerCodeError.textContent = err?.message || 'Signaling connection error.';
        }
      });
    } else {
      startConnect();
    }
  });
});

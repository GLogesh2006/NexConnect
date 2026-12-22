/* ============================================================================
   RemoteConnect Pro — Dedicated Integrated Voice Call Controller
   ============================================================================ */

document.addEventListener('DOMContentLoaded', async () => {
  if (!window.UI.requireAuth()) return;
  window.UI.renderSidebar();

  const socket = await window.RCSocket.ensureAndConnect();
  const currentUser = window.API.getUser();
  window.UI.updateSidebarUser(currentUser);

  let activeCallId = null;
  let peerUserId = null;
  let peerName = null;
  let micMuted = false;
  let speakerMuted = false;
  let durationTimer = null;
  let callSeconds = 0;

  const orbWrap = document.getElementById('voice-orb-wrap');
  const peerAvatar = document.getElementById('call-peer-avatar');
  const peerNameEl = document.getElementById('call-peer-name');
  const statusText = document.getElementById('call-status-text');
  const statusBadge = document.getElementById('voice-status-badge');
  const durationEl = document.getElementById('call-duration');
  const bars = Array.from(document.querySelectorAll('#audio-bars span'));
  const micBtn = document.getElementById('mic-toggle-btn');
  const speakerBtn = document.getElementById('speaker-toggle-btn');
  const endCallBtn = document.getElementById('end-call-btn');
  const remoteAudio = document.getElementById('remote-audio');
  const volumeSlider = document.getElementById('volume-slider');
  const volumeLabel = document.getElementById('volume-label');

  const rtc = new window.RCWebRTC(socket, {
    onRemoteAudioStream(stream) {
      remoteAudio.srcObject = stream;
      remoteAudio.play().catch(() => {});
      setCallActiveUI(peerName || 'Connected Peer');
    },
    onAudioLevel(freqData) {
      bars.forEach((bar, i) => {
        const val = freqData[i % freqData.length] || 0;
        const h = Math.max(6, Math.round((val / 255) * 36));
        bar.style.height = `${h}px`;
      });
    },
    onVoiceState(state) {
      if (state === 'failed' || state === 'closed') {
        resetCallUI();
      }
    }
  });

  function startTimer() {
    stopTimer();
    callSeconds = 0;
    durationEl.textContent = '00:00';
    durationTimer = setInterval(() => {
      callSeconds++;
      durationEl.textContent = window.UI.formatDuration(callSeconds);
    }, 1000);
  }

  function stopTimer() {
    if (durationTimer) {
      clearInterval(durationTimer);
      durationTimer = null;
    }
  }

  function setCallActiveUI(name) {
    orbWrap.classList.add('active');
    peerAvatar.textContent = window.UI.initials(name);
    peerNameEl.textContent = name;
    statusText.textContent = 'Connected via encrypted WebRTC audio';
    statusBadge.className = 'badge badge-active';
    statusBadge.innerHTML = '<span class="status-dot online"></span>In Call';
    micBtn.disabled = false;
    endCallBtn.classList.remove('hidden');
    if (!durationTimer) startTimer();
  }

  function resetCallUI() {
    stopTimer();
    rtc.endVoice();
    orbWrap.classList.remove('active');
    peerAvatar.textContent = 'RC';
    peerNameEl.textContent = 'No Active Call';
    statusText.textContent = 'Select an online peer device or enter a Remote ID to start a direct WebRTC voice call.';
    statusBadge.className = 'badge badge-offline';
    statusBadge.innerHTML = '<span class="status-dot offline"></span>Ready';
    durationEl.textContent = '00:00';
    micBtn.disabled = true;
    micBtn.classList.remove('muted');
    endCallBtn.classList.add('hidden');
    bars.forEach((b) => (b.style.height = '8px'));
    micMuted = false;
    activeCallId = null;
    peerUserId = null;
    peerName = null;
    loadCallHistory();
  }

  async function placeCall({ receiverId, remoteId, displayName }) {
    try {
      const res = await window.API.post('/api/calls/start', {
        receiverId: receiverId || null,
        remoteId: remoteId || null
      });
      activeCallId = res.call.id;
      peerUserId = res.call.receiver_id;
      peerName = displayName || res.call.receiver_name || 'Remote Peer';

      peerAvatar.textContent = window.UI.initials(peerName);
      peerNameEl.textContent = peerName;
      statusText.textContent = 'Calling... waiting for answer';
      statusBadge.className = 'badge badge-ringing';
      statusBadge.innerHTML = '<span class="status-dot busy"></span>Ringing';
      endCallBtn.classList.remove('hidden');
      orbWrap.classList.add('active');

      socket.emit('voice:call-request', {
        targetUserId: peerUserId,
        callId: activeCallId
      });
    } catch (err) {
      window.UI.toast(err.message, 'error');
    }
  }

  window.onPageIncomingCall = (payload) => {
    window.UI.showIncomingCallModal({
      callerName: payload.callerName,
      sessionCode: payload.sessionCode,
      onAccept: async () => {
        try {
          activeCallId = payload.callId;
          peerUserId = payload.callerId;
          peerName = payload.callerName;
          await rtc.acquireMic();
          socket.emit('voice:call-accept', {
            callId: activeCallId,
            callerId: payload.callerId,
            sessionCode: payload.sessionCode || null
          });
          setCallActiveUI(peerName);
        } catch (err) {
          window.UI.toast(`Microphone error: ${err.message}`, 'error');
          resetCallUI();
        }
      },
      onReject: () => {
        socket.emit('voice:call-reject', { callId: payload.callId, callerId: payload.callerId });
        loadCallHistory();
      }
    });
  };

  socket.on('voice:call-accepted', async ({ callId, receiverId, receiverName }) => {
    activeCallId = callId;
    peerUserId = receiverId;
    peerName = receiverName || peerName;
    try {
      await rtc.startVoiceOffer(receiverId);
      setCallActiveUI(peerName);
      window.UI.toast(`Voice call connected with ${peerName}.`, 'success');
    } catch (err) {
      window.UI.toast(`Microphone permission denied: ${err.message}`, 'error');
      resetCallUI();
    }
  });

  socket.on('voice:call-rejected', () => {
    window.UI.toast('Call was declined.', 'warning');
    resetCallUI();
  });

  socket.on('voice:call-unavailable', ({ message }) => {
    window.UI.toast(message || 'Recipient is offline.', 'warning');
    resetCallUI();
  });

  socket.on('voice:call-ended', () => {
    window.UI.toast('Call ended.', 'info');
    resetCallUI();
  });

  socket.on('voice:peer-mute', ({ muted }) => {
    statusText.textContent = muted ? `${peerName || 'Peer'} muted their microphone` : 'Connected via encrypted WebRTC audio';
  });

  micBtn.addEventListener('click', () => {
    micMuted = !micMuted;
    rtc.setMicMuted(micMuted);
    micBtn.classList.toggle('muted', micMuted);
    window.UI.toast(micMuted ? 'Microphone muted.' : 'Microphone unmuted.', 'info');
  });

  speakerBtn.addEventListener('click', () => {
    speakerMuted = !speakerMuted;
    remoteAudio.muted = speakerMuted;
    speakerBtn.classList.toggle('muted', speakerMuted);
  });

  volumeSlider.addEventListener('input', () => {
    const val = Number(volumeSlider.value);
    remoteAudio.volume = val / 100;
    volumeLabel.textContent = `${val}%`;
  });

  endCallBtn.addEventListener('click', () => {
    if (activeCallId) {
      socket.emit('voice:call-end', { callId: activeCallId, targetUserId: peerUserId });
    }
    resetCallUI();
  });

  document.getElementById('dial-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const remoteId = document.getElementById('dial-remote-id').value.trim();
    if (!remoteId) return;
    placeCall({ remoteId });
  });

  async function loadPeers() {
    try {
      const res = await window.API.get('/api/devices');
      const peers = res.onlinePeers || [];
      const el = document.getElementById('voice-peers-list');
      if (peers.length === 0) {
        el.innerHTML = `<div class="empty-state" style="padding:18px;"><p>No other users online right now.</p></div>`;
        return;
      }
      el.innerHTML = peers.map((p) => `
        <div class="device-item">
          <div>
            <div class="small" style="font-weight:700;display:flex;align-items:center;gap:7px;">
              <span class="status-dot online"></span>${window.UI.escapeHtml(p.owner_name)}
            </div>
            <div class="xs mono muted">${window.UI.escapeHtml(p.remote_id)}</div>
          </div>
          <button class="btn btn-success btn-sm call-peer-btn" data-uid="${p.user_id}" data-name="${window.UI.escapeHtml(p.owner_name)}">Call</button>
        </div>
      `).join('');

      el.querySelectorAll('.call-peer-btn').forEach((btn) => {
        btn.addEventListener('click', () => placeCall({
          receiverId: Number(btn.dataset.uid),
          displayName: btn.dataset.name
        }));
      });
    } catch (err) {
      if (err.isStaticHost || err.status === 401) {
        document.getElementById('voice-peers-list').innerHTML = `<div class="empty-state" style="padding:18px;"><p>Connect backend server for live peers.</p></div>`;
        return;
      }
      window.UI.toast(err.message, 'error');
    }
    try {
      const res = await window.API.get('/api/calls/history?limit=30');
      const calls = res.calls || [];
      const tbody = document.getElementById('call-history-body');
      if (calls.length === 0) {
        tbody.innerHTML = `<tr><td colspan="5" style="text-align:center;padding:22px;" class="muted small">No voice calls logged yet.</td></tr>`;
        return;
      }
      tbody.innerHTML = calls.map((c) => {
        const isOutgoing = c.caller_id === currentUser.id;
        return `
          <tr>
            <td style="font-weight:600;">${window.UI.escapeHtml(isOutgoing ? c.receiver_name : c.caller_name)}</td>
            <td><span class="badge badge-info">${isOutgoing ? 'Outgoing' : 'Incoming'}</span></td>
            <td><span class="badge ${window.UI.badgeClass(c.call_status)}">${window.UI.escapeHtml(window.UI.statusLabel(c.call_status))}</span></td>
            <td class="mono xs muted">${window.UI.formatDuration(c.duration_seconds)}</td>
            <td class="xs muted">${window.UI.formatDate(c.started_at)}</td>
          </tr>
        `;
      }).join('');
    } catch (err) {
      if (err.isStaticHost || err.status === 401) {
        document.getElementById('call-history-body').innerHTML = `<tr><td colspan="5" style="text-align:center;padding:22px;" class="muted small">No voice calls logged yet.</td></tr>`;
        return;
      }
      window.UI.toast(err.message, 'error');
    }

  await Promise.all([loadPeers(), loadCallHistory()]);

  // Auto-accept call redirected from global modal
  const pendingRaw = sessionStorage.getItem('rc_accept_call');
  if (pendingRaw) {
    sessionStorage.removeItem('rc_accept_call');
    const p = JSON.parse(pendingRaw);
    try {
      activeCallId = p.callId;
      peerUserId = p.callerId;
      peerName = p.callerName;
      await rtc.acquireMic();
      socket.emit('voice:call-accept', { callId: p.callId, callerId: p.callerId });
      setCallActiveUI(peerName);
    } catch (err) {
      window.UI.toast(`Microphone error: ${err.message}`, 'error');
    }
  }

  const prePeer = new URLSearchParams(window.location.search).get('peer');
  if (prePeer) {
    document.getElementById('dial-remote-id').value = prePeer;
  }
});

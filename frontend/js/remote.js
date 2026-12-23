/* ============================================================================
   NexConnect — PeerJS Remote Desktop, Two-Way Voice, Chat & Control Workspace
   Zero-Backend Required (Works Directly on Vercel + Public Internet)
   ============================================================================ */

document.addEventListener('DOMContentLoaded', () => {
  const params = new URLSearchParams(window.location.search);
  let sessionCode = params.get('session') ? window.NXPeer.formatCode(params.get('session')) : '';
  let role = params.get('role') || (sessionCode ? 'host' : '');
  let preApproved = params.get('approved') === '1';
  let controlUnlocked = params.get('ctrl') === '1';

  let peer = null;
  let dataConn = null;
  let remotePeerId = null;
  let screenCall = null;
  let localScreenStream = null;
  let voiceCall = null;
  let localAudioStream = null;
  let micMuted = false;
  let localAgentWs = null;
  let localAgentAttached = false;
  let sessionAccepted = preApproved;

  // UI Elements
  const videoEl = document.getElementById('remote-video');
  const viewportEl = document.getElementById('remote-viewport');
  const placeholderEl = document.getElementById('viewport-placeholder');
  const broadcastingPanel = document.getElementById('broadcasting-panel');
  const stopShareInlineBtn = document.getElementById('stop-share-inline-btn');
  const connectAgentBtn = document.getElementById('connect-agent-btn');
  const overlayEl = document.getElementById('stream-overlay');
  const overlayText = document.getElementById('stream-overlay-text');
  const placeholderTitle = document.getElementById('placeholder-title');
  const placeholderDesc = document.getElementById('placeholder-desc');

  const sessionCodeBadge = document.getElementById('session-code-badge');
  const copySessionBtn = document.getElementById('copy-session-btn');
  const connStateBadge = document.getElementById('conn-state-badge');
  const disconnectBtn = document.getElementById('disconnect-btn');

  const hostCreateBtn = document.getElementById('host-create-btn');
  const shareBtn = document.getElementById('share-screen-btn');
  const quickShareBtn = document.getElementById('quick-share-btn');
  const stopShareBtn = document.getElementById('stop-share-btn');
  const toggleControlBtn = document.getElementById('toggle-control-btn');
  const stopControlBtn = document.getElementById('stop-control-btn');
  const requestControlBtn = document.getElementById('request-control-btn');
  const controlBtnLabel = document.getElementById('control-btn-label');

  const startVoiceBtn = document.getElementById('start-voice-btn');
  const muteInlineBtn = document.getElementById('mute-inline-btn');
  const enableAudioBtn = document.getElementById('enable-audio-btn');
  const endVoiceInlineBtn = document.getElementById('end-voice-inline-btn');
  const remoteAudioEl = document.getElementById('inline-remote-audio');

  const infoRole = document.getElementById('info-role');
  const infoPeer = document.getElementById('info-peer');
  const infoVoice = document.getElementById('info-voice');
  const infoAgent = document.getElementById('info-agent');
  const agentCmdBox = document.getElementById('agent-cmd-box');
  const guestControlBanner = document.getElementById('guest-control-banner');
  const agentMissingBanner = document.getElementById('agent-missing-banner');
  const guestControlAction = document.getElementById('guest-control-action');
  const bannerStopControlBtn = document.getElementById('banner-stop-control-btn');
  const controlActivityLog = document.getElementById('control-activity-log');
  let controlBannerTimer = null;

  const chatMessages = document.getElementById('chat-messages');
  const chatForm = document.getElementById('chat-form');
  const chatInput = document.getElementById('chat-input');

  function setConnBadge(kind, label) {
    const cls = kind === 'online' ? 'badge-online' : (kind === 'busy' ? 'badge-pending' : 'badge-offline');
    connStateBadge.className = `badge ${cls}`;
    connStateBadge.innerHTML = `<span class="status-dot ${kind}"></span>${window.UI.escapeHtml(label)}`;
  }

  function setVoiceStatus(state, label) {
    if (state === 'connected') {
      infoVoice.innerHTML = `<span class="badge badge-active">${window.UI.escapeHtml(label)}</span>`;
    } else if (state === 'connecting' || state === 'muted') {
      infoVoice.innerHTML = `<span class="badge badge-pending">${window.UI.escapeHtml(label)}</span>`;
    } else {
      infoVoice.innerHTML = `<span class="badge badge-offline">${window.UI.escapeHtml(label || 'Idle')}</span>`;
    }
  }

  function updateControlUI() {
    controlBtnLabel.textContent = controlUnlocked ? 'Control: Unlocked' : 'Control: Locked';
    toggleControlBtn.className = controlUnlocked ? 'btn btn-success btn-sm' : 'btn btn-glass btn-sm';

    const connected = Boolean(dataConn && dataConn.open && sessionAccepted);
    if (role === 'host' && connected) {
      toggleControlBtn.disabled = false;
      stopControlBtn.classList.toggle('hidden', !controlUnlocked);
      requestControlBtn.classList.add('hidden');
      if (agentMissingBanner) {
        agentMissingBanner.classList.toggle('hidden', !(controlUnlocked && !localAgentAttached && !window.nexDesktop?.isElectron));
      }
    } else if (role === 'guest' && connected) {
      toggleControlBtn.disabled = true;
      stopControlBtn.classList.add('hidden');
      requestControlBtn.classList.toggle('hidden', controlUnlocked);
      if (agentMissingBanner) agentMissingBanner.classList.add('hidden');
    } else {
      toggleControlBtn.disabled = true;
      stopControlBtn.classList.add('hidden');
      requestControlBtn.classList.add('hidden');
      if (agentMissingBanner) agentMissingBanner.classList.add('hidden');
    }
  }

  function sendData(payload) {
    if (dataConn && dataConn.open) {
      dataConn.send(payload);
      return true;
    }
    return false;
  }

  function appendChatMessage({ senderName, text, timestamp, isMe }) {
    const empty = document.getElementById('chat-empty');
    if (empty) empty.remove();
    const time = timestamp ? new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
    const item = document.createElement('div');
    item.style.cssText = `padding:7px 10px;border-radius:8px;background:${isMe ? 'rgba(255,46,147,0.18)' : 'rgba(255,255,255,0.06)'};border:1px solid ${isMe ? 'rgba(255,46,147,0.4)' : 'rgba(255,255,255,0.1)'};`;
    item.innerHTML = `<div class="xs" style="color:#CBD5E1;display:flex;justify-content:space-between;gap:8px;"><strong>${window.UI.escapeHtml(isMe ? 'You' : (senderName || 'Peer'))}</strong><span>${window.UI.escapeHtml(time)}</span></div><div class="small" style="color:#FFFFFF;margin-top:2px;word-break:break-word;">${window.UI.escapeHtml(text)}</div>`;
    chatMessages.appendChild(item);
    chatMessages.scrollTop = chatMessages.scrollHeight;
  }

  /* -------- Local Windows Desktop Control Agent (ws://localhost:9001) -------- */
  let agentRetryTimer = null;
  function connectLocalAgent(manual = false) {
    if (role !== 'host' || !sessionCode) return;
    if (window.nexDesktop?.isElectron) {
      localAgentAttached = true;
      infoAgent.innerHTML = '<span class="badge badge-online">Attached</span>';
      if (agentMissingBanner) agentMissingBanner.classList.add('hidden');
      if (connectAgentBtn) connectAgentBtn.classList.add('hidden');
      return;
    }
    if (localAgentWs && (localAgentWs.readyState === WebSocket.OPEN || localAgentWs.readyState === WebSocket.CONNECTING)) {
      return;
    }
    try {
      const ws = new WebSocket('ws://127.0.0.1:9001');
      ws.onopen = () => {
        localAgentWs = ws;
        localAgentAttached = true;
        infoAgent.innerHTML = '<span class="badge badge-online">Attached</span>';
        if (agentMissingBanner) agentMissingBanner.classList.add('hidden');
        ws.send(JSON.stringify({ type: 'hello', sessionCode }));
        window.UI.toast('Desktop Control Agent attached!', 'success');
      };
      ws.onclose = () => {
        localAgentWs = null;
        if (localAgentAttached) {
          localAgentAttached = false;
          infoAgent.innerHTML = '<span class="badge badge-offline">Not Attached</span>';
          updateControlUI();
        }
        if (!agentRetryTimer && role === 'host') {
          agentRetryTimer = setTimeout(() => {
            agentRetryTimer = null;
            connectLocalAgent(false);
          }, 3500);
        }
      };
      ws.onerror = () => {
        if (manual) {
          window.UI.toast('Agent not running yet. Double-click agent\\start_agent.bat on System A first.', 'warning', 4500);
        }
      };
    } catch {
      // ignore
    }
  }

  function describeInputEvent(ev) {
    if (!ev) return 'Input';
    const act = ev.action || ev.type;
    const pctX = ev.x !== undefined ? `${Math.round(ev.x * 100)}%` : '';
    const pctY = ev.y !== undefined ? `${Math.round(ev.y * 100)}%` : '';
    const coords = pctX && pctY ? ` (${pctX}, ${pctY})` : '';
    if (act === 'move' || act === 'mousemove') return `Mouse Move${coords}`;
    if (act === 'click') return `Left Click${coords}`;
    if (act === 'rightclick') return `Right Click${coords}`;
    if (act === 'mousedown') return `${ev.button === 2 ? 'Right Click' : (ev.button === 1 ? 'Middle Click' : 'Left Click')}${coords}`;
    if (act === 'mouseup') return `Mouse Release${coords}`;
    if (act === 'dblclick') return `Double Click${coords}`;
    if (act === 'scroll' || act === 'wheel') return (Number(ev.deltaY) || 0) >= 0 ? 'Scroll Down' : 'Scroll Up';
    if (act === 'keydown') return ev.key && ev.key.length === 1 && !ev.ctrlKey && !ev.altKey ? 'Typing...' : `Key Press: ${ev.key || ''}`;
    if (act === 'keyup') return `Key Release: ${ev.key || ''}`;
    return act;
  }

  function showHostControlActivity(ev) {
    if (role !== 'host' || !controlUnlocked || !ev) return;
    const act = ev.action || ev.type;
    const label = describeInputEvent(ev);
    const nowTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

    if (guestControlBanner && guestControlAction) {
      guestControlBanner.classList.remove('hidden');
      guestControlAction.textContent = `Last action: ${label} • ${nowTime}`;
      if (controlBannerTimer) clearTimeout(controlBannerTimer);
      controlBannerTimer = setTimeout(() => {
        if (guestControlBanner) guestControlBanner.classList.add('hidden');
      }, 3000);
    }

    // Log meaningful actions (clicks, double clicks, scroll, key presses) in the panel
    if (controlActivityLog && act !== 'move' && act !== 'mousemove' && act !== 'mouseup' && act !== 'keyup') {
      if (controlActivityLog.textContent.includes('No remote input yet.')) {
        controlActivityLog.innerHTML = '';
      }
      const line = document.createElement('div');
      line.textContent = `${nowTime} — ${label}`;
      controlActivityLog.prepend(line);
      while (controlActivityLog.children.length > 8) {
        controlActivityLog.lastElementChild.remove();
      }
    }
  }

  function forwardInputToLocalAgent(payload) {
    if (!controlUnlocked || role !== 'host') return;
    showHostControlActivity(payload);
    if (window.nexDesktop?.isElectron) {
      window.nexDesktop.sendInput(payload);
      return;
    }
    if (localAgentWs && localAgentWs.readyState === WebSocket.OPEN) {
      localAgentWs.send(JSON.stringify(payload));
    } else if (agentMissingBanner) {
      agentMissingBanner.classList.remove('hidden');
    }
  }

  /* -------- DataChannel Setup -------- */
  function attachDataChannel(conn) {
    dataConn = conn;
    remotePeerId = conn.peer;

    conn.on('open', () => {
      if (role === 'guest') {
        conn.send({
          type: sessionAccepted ? 'session-ready' : 'connect-request',
          guestLabel: 'Remote Peer',
          sessionCode
        });
      }

      if (sessionAccepted) {
        onSessionEstablished();
      }
    });

    conn.on('data', (msg) => {
      if (!msg || typeof msg !== 'object') return;

      if (msg.type === 'connect-request' && role === 'host') {
        if (sessionAccepted) {
          conn.send({ type: 'connect-accepted', sessionCode, controlUnlocked });
          onSessionEstablished();
        } else {
          showPermissionModal(msg.guestLabel || 'Remote Peer', conn);
        }
        return;
      }

      if (msg.type === 'session-ready' && role === 'host') {
        sessionAccepted = true;
        onSessionEstablished();
        conn.send({ type: 'control-state', unlocked: controlUnlocked });
        return;
      }

      if (msg.type === 'connect-accepted' && role === 'guest') {
        sessionAccepted = true;
        controlUnlocked = Boolean(msg.controlUnlocked);
        onSessionEstablished();
        return;
      }

      if (msg.type === 'connect-rejected' && role === 'guest') {
        setConnBadge('offline', 'Rejected');
        window.UI.toast('Host rejected your connection request.', 'error');
        return;
      }

      if (msg.type === 'control-state') {
        controlUnlocked = Boolean(msg.unlocked);
        updateControlUI();
        window.UI.toast(
          controlUnlocked ? 'Remote control is now UNLOCKED.' : 'Remote control is LOCKED.',
          controlUnlocked ? 'success' : 'warning'
        );
        return;
      }

      if (msg.type === 'control-request' && role === 'host') {
        showControlRequestModal();
        return;
      }

      if (msg.type === 'control' && role === 'host') {
        forwardInputToLocalAgent(msg);
        return;
      }

      if (msg.type === 'remote-input' && role === 'host') {
        forwardInputToLocalAgent({ type: 'control', ...(msg.event || {}), action: msg.event?.type });
        return;
      }

      if (msg.type === 'screen-stopped') {
        resetVideoView();
        placeholderTitle.textContent = 'Screen Sharing Stopped';
        placeholderDesc.textContent = 'The host stopped sharing their screen.';
        window.UI.toast('Screen sharing stopped.', 'info');
        return;
      }

      if (msg.type === 'voice-call-request') {
        window.UI.showIncomingCallModal({
          callerName: role === 'host' ? 'Guest' : 'Host',
          sessionCode,
          onAccept: async () => {
            try {
              await acceptIncomingVoice();
            } catch (err) {
              window.UI.toast(window.NXPeer.friendlyMediaError(err, 'microphone'), 'error');
            }
          },
          onReject: () => {
            sendData({ type: 'voice-rejected' });
          }
        });
        return;
      }

      if (msg.type === 'voice-accepted') {
        startVoiceMediaCall();
        return;
      }

      if (msg.type === 'voice-rejected') {
        setVoiceStatus('idle', 'Idle');
        window.UI.toast('Voice call was declined.', 'warning');
        return;
      }

      if (msg.type === 'voice-mute-status') {
        setVoiceStatus(msg.muted ? 'muted' : 'connected', msg.muted ? 'Peer Muted' : 'Connected');
        return;
      }

      if (msg.type === 'voice-ended') {
        stopVoiceLocalOnly();
        window.UI.toast('Voice call ended.', 'info');
        return;
      }

      if (msg.type === 'chat') {
        appendChatMessage({
          senderName: msg.senderName || 'Peer',
          text: msg.text,
          timestamp: msg.timestamp,
          isMe: false
        });
        return;
      }

      if (msg.type === 'session-ended') {
        cleanupAllMedia();
        setConnBadge('offline', 'Disconnected');
        window.UI.toast('Peer ended the session.', 'info');
      }
    });

    conn.on('close', () => {
      setConnBadge('offline', 'Disconnected');
      shareBtn.disabled = true;
      quickShareBtn.disabled = true;
      startVoiceBtn.disabled = true;
      updateControlUI();
    });
  }

  function onSessionEstablished() {
    setConnBadge('online', 'Connected');
    infoPeer.textContent = role === 'host' ? 'Connected Guest' : 'Connected Host';
    shareBtn.disabled = false;
    quickShareBtn.disabled = false;
    startVoiceBtn.disabled = false;
    disconnectBtn.classList.remove('hidden');
    updateControlUI();

    if (role === 'host') {
      placeholderTitle.textContent = 'Connected';
      placeholderDesc.innerHTML = 'Your peer is connected. Click <strong>Start Sharing</strong> below to share your desktop screen.';
    } else {
      placeholderTitle.textContent = 'Connected to Host';
      placeholderDesc.innerHTML = 'Waiting for the host to click <strong>Start Sharing</strong>...';
    }
  }

  /* -------- Modals -------- */
  function showPermissionModal(guestLabel, conn) {
    const modal = document.getElementById('permission-modal');
    document.getElementById('perm-guest-name').textContent = guestLabel;
    document.getElementById('perm-session-code').textContent = sessionCode;
    modal.classList.remove('hidden');

    document.getElementById('perm-accept-btn').onclick = () => {
      controlUnlocked = document.getElementById('perm-grant-control').checked;
      sessionAccepted = true;
      modal.classList.add('hidden');
      conn.send({ type: 'connect-accepted', sessionCode, controlUnlocked });
      onSessionEstablished();
    };

    document.getElementById('perm-reject-btn').onclick = () => {
      modal.classList.add('hidden');
      conn.send({ type: 'connect-rejected' });
      setTimeout(() => conn.close(), 150);
    };
  }

  function showControlRequestModal() {
    const modal = document.getElementById('control-request-modal');
    document.getElementById('ctrl-guest-name').textContent = 'Your peer';
    document.getElementById('ctrl-session-code').textContent = sessionCode;
    modal.classList.remove('hidden');

    document.getElementById('ctrl-approve-btn').onclick = () => {
      modal.classList.add('hidden');
      controlUnlocked = true;
      updateControlUI();
      sendData({ type: 'control-state', unlocked: true });
    };

    document.getElementById('ctrl-decline-btn').onclick = () => {
      modal.classList.add('hidden');
      controlUnlocked = false;
      updateControlUI();
      sendData({ type: 'control-state', unlocked: false });
    };
  }

  /* -------- PeerJS Initialization (Host or Guest) -------- */
  function initSessionPeer(attempt = 0) {
    if (!sessionCode) return;

    sessionCodeBadge.className = 'badge badge-info mono';
    sessionCodeBadge.textContent = sessionCode;
    copySessionBtn.classList.remove('hidden');
    disconnectBtn.classList.remove('hidden');
    infoRole.textContent = role === 'host' ? 'Host (Your Computer)' : 'Guest (Remote Viewer)';
    agentCmdBox.textContent = 'python agent/agent.py';

    const url = new URL(window.location.href);
    url.searchParams.set('session', sessionCode);
    url.searchParams.set('role', role);
    window.history.replaceState({}, '', url.toString());

    const myId = role === 'host'
      ? window.NXPeer.hostPeerId(sessionCode)
      : window.NXPeer.guestPeerId(sessionCode);

    setConnBadge('busy', role === 'host' ? 'Waiting for peer...' : 'Connecting...');

    if (peer && !peer.destroyed) peer.destroy();

    peer = window.NXPeer.createPeer(myId, {
      onOpen(id) {
        if (role === 'host') {
          console.log('Host registered as:', id);
          setConnBadge('busy', 'Waiting for peer...');
          connectLocalAgent();
        } else {
          console.log('Guest registered as:', id);
          connectToHostWithRetry();
        }
      },
      onConnection(conn) {
        attachDataChannel(conn);
      },
      onCall(incomingCall) {
        handleIncomingMediaCall(incomingCall);
      },
      onDisconnected() {
        setConnBadge('busy', 'Reconnecting...');
        if (peer && !peer.destroyed) {
          try { peer.reconnect(); } catch { /* ignore */ }
        }
      },
      onError(err) {
        console.error('PeerJS error on remote.html:', err?.type, err);
        if (err?.type === 'unavailable-id' && role === 'host' && attempt < 12) {
          // Wait for previous index.html peer socket to close on PeerJS cloud
          setTimeout(() => initSessionPeer(attempt + 1), 750);
          return;
        }
        if (err?.type === 'peer-unavailable' && role === 'guest') {
          return;
        }
        window.UI.toast(err?.message || 'PeerJS connection error.', 'error');
      }
    });
  }

  function connectToHostWithRetry(attempt = 0) {
    if (!peer || peer.destroyed) return;
    const hostId = window.NXPeer.hostPeerId(sessionCode);
    const conn = peer.connect(hostId, { reliable: true });
    let opened = false;

    conn.on('open', () => {
      opened = true;
    });

    attachDataChannel(conn);

    setTimeout(() => {
      if (!opened && attempt < 8 && peer && !peer.destroyed) {
        try { conn.close(); } catch { /* ignore */ }
        connectToHostWithRetry(attempt + 1);
      } else if (!opened && attempt >= 8) {
        setConnBadge('offline', 'Host Offline');
        window.UI.toast('Could not reach Host. Ask Host to keep the session open.', 'error');
      }
    }, 1300);
  }

  /* -------- Incoming WebRTC Media Calls (Screen & Voice) -------- */
  function handleIncomingMediaCall(call) {
    const kind = call.metadata?.kind || 'screen';

    if (kind === 'voice') {
      const answerWithMic = async () => {
        if (!localAudioStream) {
          localAudioStream = await navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
            video: false
          });
        }
        voiceCall = call;
        call.answer(localAudioStream);
        wireVoiceCallEvents(call);
      };

      if (localAudioStream) {
        answerWithMic().catch((err) => window.UI.toast(window.NXPeer.friendlyMediaError(err, 'microphone'), 'error'));
      } else {
        window.UI.showIncomingCallModal({
          callerName: role === 'host' ? 'Guest' : 'Host',
          sessionCode,
          onAccept: () => {
            answerWithMic().catch((err) => window.UI.toast(window.NXPeer.friendlyMediaError(err, 'microphone'), 'error'));
          },
          onReject: () => {
            call.close();
            sendData({ type: 'voice-rejected' });
          }
        });
      }
      return;
    }

    // Screen sharing call
    screenCall = call;
    call.answer();
    call.on('stream', (remoteStream) => {
      videoEl.srcObject = remoteStream;
      videoEl.muted = false;
      videoEl.classList.remove('hidden');
      broadcastingPanel.classList.add('hidden');
      placeholderEl.classList.add('hidden');
      overlayEl.classList.remove('hidden');
      overlayText.textContent = 'Viewing Remote Desktop';
      videoEl.play().catch(() => {});
      setConnBadge('online', 'Connected');
    });
    call.on('close', () => {
      resetVideoView();
    });
  }

  /* -------- Screen Sharing Controls -------- */
  async function startScreenShare() {
    if (!remotePeerId || !peer) {
      window.UI.toast('Wait until your peer is connected first.', 'warning');
      return;
    }
    if (!navigator.mediaDevices?.getDisplayMedia) {
      window.UI.toast('Screen sharing requires HTTPS or localhost.', 'error');
      return;
    }

    try {
      localScreenStream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 30, max: 60 }, cursor: 'always' },
        audio: true
      });
    } catch (err) {
      window.UI.toast(window.NXPeer.friendlyMediaError(err, 'screen'), 'warning');
      return;
    }

    const track = localScreenStream.getVideoTracks()[0];
    if (track && 'contentHint' in track) track.contentHint = 'detail';
    track.addEventListener('ended', () => stopScreenShare());

    if (screenCall) {
      try { screenCall.close(); } catch { /* ignore */ }
    }
    screenCall = peer.call(remotePeerId, localScreenStream, {
      metadata: { kind: 'screen' }
    });

    // Do NOT render local preview inside Host tab to prevent screen-inside-screen mirror loop
    videoEl.srcObject = null;
    videoEl.classList.add('hidden');
    placeholderEl.classList.add('hidden');
    broadcastingPanel.classList.remove('hidden');
    overlayEl.classList.remove('hidden');
    overlayText.textContent = 'Sharing Screen with Guest';
    shareBtn.disabled = true;
    quickShareBtn.disabled = true;
    stopShareBtn.disabled = false;
    window.UI.toast('Screen sharing started! Minimize this tab or switch apps.', 'success');
  }

  function stopScreenShare() {
    if (localScreenStream) {
      localScreenStream.getTracks().forEach((t) => t.stop());
      localScreenStream = null;
    }
    if (screenCall) {
      try { screenCall.close(); } catch { /* ignore */ }
      screenCall = null;
    }
    sendData({ type: 'screen-stopped' });
    resetVideoView();
  }

  function resetVideoView() {
    videoEl.srcObject = null;
    videoEl.classList.remove('hidden');
    broadcastingPanel.classList.add('hidden');
    placeholderEl.classList.remove('hidden');
    overlayEl.classList.add('hidden');
    stopShareBtn.disabled = true;
    const connected = Boolean(dataConn && dataConn.open && sessionAccepted);
    shareBtn.disabled = !connected;
    quickShareBtn.disabled = !connected;
  }

  /* -------- Two-Way Voice Call Controls -------- */
  function wireVoiceCallEvents(call) {
    setVoiceStatus('connecting', 'Connecting...');
    call.on('stream', (remoteStream) => {
      remoteAudioEl.srcObject = remoteStream;
      remoteAudioEl.muted = false;
      remoteAudioEl.volume = 1;
      remoteAudioEl.play().then(() => {
        enableAudioBtn.classList.add('hidden');
      }).catch(() => {
        enableAudioBtn.classList.remove('hidden');
        window.UI.toast('Click "Enable Audio" to hear your peer.', 'warning');
      });
      setVoiceActiveUI(true);
    });
    call.on('close', () => {
      stopVoiceLocalOnly();
    });
  }

  async function acceptIncomingVoice() {
    localAudioStream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      video: false
    });
    setVoiceStatus('connecting', 'Connecting...');
    sendData({ type: 'voice-accepted' });
  }

  async function startVoiceMediaCall() {
    if (!remotePeerId || !peer) return;
    if (!localAudioStream) {
      localAudioStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: false
      });
    }
    if (voiceCall) {
      try { voiceCall.close(); } catch { /* ignore */ }
    }
    voiceCall = peer.call(remotePeerId, localAudioStream, {
      metadata: { kind: 'voice' }
    });
    wireVoiceCallEvents(voiceCall);
  }

  function setVoiceActiveUI(active) {
    if (active) {
      setVoiceStatus(micMuted ? 'muted' : 'connected', micMuted ? 'Muted' : 'Connected');
      startVoiceBtn.classList.add('hidden');
      muteInlineBtn.classList.remove('hidden');
      endVoiceInlineBtn.classList.remove('hidden');
    } else {
      setVoiceStatus('idle', 'Idle');
      startVoiceBtn.classList.remove('hidden');
      muteInlineBtn.classList.add('hidden');
      enableAudioBtn.classList.add('hidden');
      endVoiceInlineBtn.classList.add('hidden');
      micMuted = false;
      muteInlineBtn.textContent = 'Mute Mic';
    }
  }

  function stopVoiceLocalOnly() {
    if (localAudioStream) {
      localAudioStream.getTracks().forEach((t) => t.stop());
      localAudioStream = null;
    }
    if (voiceCall) {
      try { voiceCall.close(); } catch { /* ignore */ }
      voiceCall = null;
    }
    remoteAudioEl.srcObject = null;
    setVoiceActiveUI(false);
  }

  function cleanupAllMedia() {
    stopScreenShare();
    stopVoiceLocalOnly();
    if (dataConn) {
      try { dataConn.close(); } catch { /* ignore */ }
      dataConn = null;
    }
  }

  /* -------- Remote Mouse & Keyboard Capture (Guest -> Host over DataChannel) -------- */
  function getNormalizedCoords(e) {
    const rect = videoEl.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    // Account for object-fit: contain letterboxing/pillarboxing so clicks land on the exact pixel
    const vw = videoEl.videoWidth || rect.width;
    const vh = videoEl.videoHeight || rect.height;
    const elemRatio = rect.width / rect.height;
    const videoRatio = vw / vh;
    let renderW = rect.width;
    let renderH = rect.height;
    let offsetX = 0;
    let offsetY = 0;
    if (elemRatio > videoRatio) {
      renderH = rect.height;
      renderW = renderH * videoRatio;
      offsetX = (rect.width - renderW) / 2;
    } else {
      renderW = rect.width;
      renderH = renderW / videoRatio;
      offsetY = (rect.height - renderH) / 2;
    }
    const x = (e.clientX - rect.left - offsetX) / renderW;
    const y = (e.clientY - rect.top - offsetY) / renderH;
    if (x < 0 || x > 1 || y < 0 || y > 1) return null;
    return { x, y };
  }

  let lastGuestMoveAt = 0;
  function emitRemoteInput(payload) {
    if (role !== 'guest' || !controlUnlocked) return;
    const msg = { type: 'control', ...payload };
    if (msg.action === 'move') {
      const now = Date.now();
      if (now - lastGuestMoveAt < 18) return;
      lastGuestMoveAt = now;
    } else {
      console.log('[Guest Control]', msg.action, msg);
    }
    sendData(msg);
  }

  videoEl.addEventListener('mousemove', (e) => {
    const coords = getNormalizedCoords(e);
    if (coords) emitRemoteInput({ action: 'move', x: coords.x, y: coords.y });
  });
  videoEl.addEventListener('mousedown', (e) => {
    const coords = getNormalizedCoords(e);
    if (!coords) return;
    videoEl.focus();
    emitRemoteInput({ action: 'mousedown', x: coords.x, y: coords.y, button: e.button });
  });
  videoEl.addEventListener('mouseup', (e) => {
    const coords = getNormalizedCoords(e);
    if (coords) emitRemoteInput({ action: 'mouseup', x: coords.x, y: coords.y, button: e.button });
  });
  videoEl.addEventListener('click', (e) => {
    const coords = getNormalizedCoords(e);
    if (!coords) return;
    videoEl.focus();
    emitRemoteInput({ action: 'click', x: coords.x, y: coords.y, button: e.button });
  });
  videoEl.addEventListener('dblclick', (e) => {
    const coords = getNormalizedCoords(e);
    if (coords) emitRemoteInput({ action: 'dblclick', x: coords.x, y: coords.y });
  });
  videoEl.addEventListener('contextmenu', (e) => {
    if (role !== 'guest' || !controlUnlocked) return;
    e.preventDefault();
    const coords = getNormalizedCoords(e);
    if (coords) emitRemoteInput({ action: 'rightclick', x: coords.x, y: coords.y, button: 2 });
  });
  videoEl.addEventListener('wheel', (e) => {
    if (role !== 'guest' || !controlUnlocked) return;
    e.preventDefault();
    emitRemoteInput({ action: 'scroll', deltaX: e.deltaX, deltaY: e.deltaY });
  }, { passive: false });

  function handleGuestKeyDown(e) {
    if (role !== 'guest' || !controlUnlocked) return;
    if (document.activeElement === chatInput || document.activeElement?.id === 'remote-code-input') return;
    e.preventDefault();
    emitRemoteInput({
      action: 'keydown',
      key: e.key,
      ctrlKey: e.ctrlKey,
      altKey: e.altKey,
      shiftKey: e.shiftKey,
      metaKey: e.metaKey
    });
  }
  function handleGuestKeyUp(e) {
    if (role !== 'guest' || !controlUnlocked) return;
    if (document.activeElement === chatInput || document.activeElement?.id === 'remote-code-input') return;
    e.preventDefault();
    emitRemoteInput({ action: 'keyup', key: e.key });
  }
  videoEl.addEventListener('keydown', handleGuestKeyDown);
  videoEl.addEventListener('keyup', handleGuestKeyUp);
  viewportEl.addEventListener('keydown', handleGuestKeyDown);
  viewportEl.addEventListener('keyup', handleGuestKeyUp);

  /* -------- Button Listeners -------- */
  hostCreateBtn.addEventListener('click', () => {
    sessionCode = window.NXPeer.generateCode();
    role = 'host';
    sessionAccepted = false;
    initSessionPeer();
    window.UI.toast(`Code ID ${sessionCode} generated!`, 'success');
  });

  document.getElementById('join-session-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const digits = window.NXPeer.normalizeDigits(document.getElementById('remote-code-input').value);
    if (digits.length !== 9) {
      window.UI.toast('Enter a valid 9-digit Code ID.', 'warning');
      return;
    }
    sessionCode = window.NXPeer.formatCode(digits);
    role = 'guest';
    sessionAccepted = false;
    initSessionPeer();
  });

  shareBtn.addEventListener('click', startScreenShare);
  quickShareBtn.addEventListener('click', startScreenShare);
  stopShareBtn.addEventListener('click', stopScreenShare);
  stopShareInlineBtn.addEventListener('click', stopScreenShare);

  if (connectAgentBtn) {
    connectAgentBtn.addEventListener('click', () => {
      if (role !== 'host') {
        window.UI.toast('Desktop Control Agent only runs on the Host (System A).', 'info');
        return;
      }
      connectLocalAgent(true);
    });
  }

  document.getElementById('fullscreen-btn').addEventListener('click', () => {
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else {
      viewportEl.requestFullscreen().catch(() => window.UI.toast('Fullscreen not supported.', 'warning'));
    }
  });

  toggleControlBtn.addEventListener('click', () => {
    if (role !== 'host') return;
    controlUnlocked = !controlUnlocked;
    updateControlUI();
    sendData({ type: 'control-state', unlocked: controlUnlocked });
  });

  stopControlBtn.addEventListener('click', () => {
    if (role !== 'host') return;
    controlUnlocked = false;
    if (guestControlBanner) guestControlBanner.classList.add('hidden');
    if (window.nexDesktop?.isElectron) {
      window.nexDesktop.setControlEnabled(false);
      window.nexDesktop.releaseAll();
    }
    updateControlUI();
    sendData({ type: 'control-state', unlocked: false });
  });

  if (bannerStopControlBtn) {
    bannerStopControlBtn.addEventListener('click', () => {
      if (role !== 'host') return;
      controlUnlocked = false;
      if (guestControlBanner) guestControlBanner.classList.add('hidden');
      if (window.nexDesktop?.isElectron) {
        window.nexDesktop.setControlEnabled(false);
        window.nexDesktop.releaseAll();
      }
      updateControlUI();
      sendData({ type: 'control-state', unlocked: false });
      window.UI.toast('Remote control stopped immediately.', 'info');
    });
  }

  requestControlBtn.addEventListener('click', () => {
    if (role !== 'guest') return;
    sendData({ type: 'control-request' });
    window.UI.toast('Control request sent to Host.', 'info');
  });

  startVoiceBtn.addEventListener('click', async () => {
    try {
      localAudioStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: false
      });
      setVoiceStatus('connecting', 'Calling...');
      sendData({ type: 'voice-call-request' });
      window.UI.toast('Calling peer...', 'info');
    } catch (err) {
      window.UI.toast(window.NXPeer.friendlyMediaError(err, 'microphone'), 'error');
    }
  });

  muteInlineBtn.addEventListener('click', () => {
    micMuted = !micMuted;
    if (localAudioStream) {
      localAudioStream.getAudioTracks().forEach((t) => (t.enabled = !micMuted));
    }
    muteInlineBtn.textContent = micMuted ? 'Unmute Mic' : 'Mute Mic';
    sendData({ type: 'voice-mute-status', muted: micMuted });
    setVoiceActiveUI(true);
  });

  enableAudioBtn.addEventListener('click', () => {
    remoteAudioEl.muted = false;
    remoteAudioEl.play().then(() => {
      enableAudioBtn.classList.add('hidden');
      window.UI.toast('Audio playback enabled.', 'success');
    }).catch((err) => window.UI.toast(err.message, 'error'));
  });

  endVoiceInlineBtn.addEventListener('click', () => {
    sendData({ type: 'voice-ended' });
    stopVoiceLocalOnly();
  });

  disconnectBtn.addEventListener('click', () => {
    if (!sessionCode) return;
    if (!window.confirm(`Disconnect from session ${sessionCode}?`)) return;
    sendData({ type: 'session-ended' });
    cleanupAllMedia();
    if (peer && !peer.destroyed) peer.destroy();
    window.location.href = '/index.html';
  });

  copySessionBtn.addEventListener('click', () => {
    if (sessionCode) window.UI.copyText(sessionCode, `Copied Code ID: ${sessionCode}`);
  });

  document.getElementById('copy-agent-cmd').addEventListener('click', () => {
    window.UI.copyText(agentCmdBox.textContent.trim(), 'Copied agent command.');
  });

  const setupHelpBtn = document.getElementById('setup-agent-help-btn');
  if (setupHelpBtn) {
    setupHelpBtn.addEventListener('click', () => {
      window.UI.toast('On Host laptop: double-click agent\\start_agent.bat (in the project folder). Status will flip to Attached automatically.', 'info', 6000);
    });
  }

  chatForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = chatInput.value.trim();
    if (!text) return;
    if (!dataConn || !dataConn.open) {
      window.UI.toast('Connect with a peer first to chat.', 'warning');
      return;
    }
    const payload = {
      type: 'chat',
      senderName: role === 'host' ? 'Host' : 'Guest',
      text,
      timestamp: new Date().toISOString()
    };
    sendData(payload);
    appendChatMessage({ ...payload, isMe: true });
    chatInput.value = '';
  });

  if (sessionCode) {
    initSessionPeer();
  }
});

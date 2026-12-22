/* ============================================================================
   NexConnect — PeerJS Cloud Signaling & WebRTC Helper (Zero-Backend Ready)
   Uses PeerJS public cloud signaling + Google STUN servers.
   ============================================================================ */

(function () {
  const ICE_SERVERS = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' }
  ];

  function normalizeId(id) {
    return String(id || '').replace(/\D/g, '').slice(0, 9);
  }

  function normalizeDigits(code) {
    return normalizeId(code);
  }

  function formatCode(digits) {
    const d = normalizeDigits(digits);
    if (d.length !== 9) return String(codeOrDigits(digits));
    return `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6, 9)}`;
  }

  function codeOrDigits(v) {
    return String(v || '').trim();
  }

  function generateCode() {
    const part = () => String(Math.floor(100 + Math.random() * 900));
    return `${part()}-${part()}-${part()}`;
  }

  function hostPeerId(code) {
    const d = normalizeId(code);
    return d ? `nexconnect-${d}` : '';
  }

  function guestPeerId(code) {
    const d = normalizeDigits(code);
    const rnd = Math.random().toString(36).slice(2, 7);
    return `nexconnect-guest-${d || 'peer'}-${rnd}`;
  }

  function createPeer(customId = undefined, handlers = {}) {
    if (typeof window.Peer === 'undefined') {
      throw new Error('PeerJS library failed to load. Please refresh the page.');
    }

    const opts = {
      debug: 1,
      config: {
        iceServers: [
          { urls: 'stun:stun.l.google.com:19302' },
          { urls: 'stun:stun1.l.google.com:19302' }
        ],
        iceCandidatePoolSize: 4
      }
    };

    const peer = customId ? new window.Peer(customId, opts) : new window.Peer(opts);

    peer.on('open', (id) => {
      if (handlers.onOpen) handlers.onOpen(id);
    });

    peer.on('disconnected', () => {
      if (handlers.onDisconnected) handlers.onDisconnected();
      // Auto-retry signaling connection if dropped temporarily
      setTimeout(() => {
        if (!peer.destroyed && peer.disconnected) {
          try {
            peer.reconnect();
          } catch {
            // ignore
          }
        }
      }, 1500);
    });

    peer.on('connection', (conn) => {
      if (handlers.onConnection) handlers.onConnection(conn);
    });

    peer.on('call', (call) => {
      if (handlers.onCall) handlers.onCall(call);
    });

    peer.on('error', (err) => {
      if (handlers.onError) handlers.onError(err);
    });

    return peer;
  }

  function friendlyMediaError(err, kind) {
    const name = err?.name || '';
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      return kind === 'screen'
        ? 'Screen sharing permission was cancelled or denied.'
        : 'Microphone permission was denied. Please allow mic access in your browser.';
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      return kind === 'screen'
        ? 'No display screen found to share.'
        : 'No microphone was found on this device.';
    }
    if (name === 'NotReadableError' || name === 'TrackStartError') {
      return kind === 'screen'
        ? 'Screen capture is blocked by another application.'
        : 'Microphone is busy in another app.';
    }
    return err?.message || `Could not access ${kind}.`;
  }

  window.NXPeer = {
    ICE_SERVERS,
    normalizeId,
    normalizeDigits,
    formatCode,
    generateCode,
    hostPeerId,
    guestPeerId,
    createPeer,
    friendlyMediaError
  };
})();

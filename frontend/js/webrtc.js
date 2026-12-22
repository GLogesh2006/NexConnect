/* ============================================================================
   RemoteConnect Pro — WebRTC Screen, DataChannel & Integrated Voice Manager
   ============================================================================ */

(function () {
  let cachedIceServers = null;

  async function getIceServers() {
    if (cachedIceServers) return cachedIceServers;
    try {
      const res = await window.API.get('/api/config/ice');
      cachedIceServers = res.iceServers || [{ urls: 'stun:stun.l.google.com:19302' }];
    } catch {
      cachedIceServers = [{ urls: 'stun:stun.l.google.com:19302' }];
    }
    return cachedIceServers;
  }

  class RCWebRTC {
    constructor(socket, callbacks = {}) {
      this.socket = socket;
      this.callbacks = callbacks;
      this.screenPC = null;
      this.voicePC = null;
      this.controlDC = null;
      this.screenStream = null;
      this.localAudioStream = null;
      this.screenIceQueue = [];
      this.voiceIceQueue = [];
      this.sessionCode = null;
      this.targetUserId = null;
      this.audioContext = null;
      this.analyserTimer = null;

      this.bindSignaling();
    }

    setContext({ sessionCode = null, targetUserId = null } = {}) {
      if (sessionCode !== undefined) this.sessionCode = sessionCode;
      if (targetUserId !== undefined) this.targetUserId = targetUserId;
    }

    bindSignaling() {
      this.socket.on('webrtc:offer', async (data) => {
        try {
          if (data.purpose === 'voice') {
            await this.handleVoiceOffer(data);
          } else {
            await this.handleScreenOffer(data);
          }
        } catch (err) {
          console.error('Error handling WebRTC offer:', err);
          window.UI.toast(`WebRTC offer error: ${err.message}`, 'error');
        }
      });

      this.socket.on('webrtc:answer', async (data) => {
        try {
          const pc = data.purpose === 'voice' ? this.voicePC : this.screenPC;
          if (!pc) return;
          await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
          await this.flushIceQueue(data.purpose);
        } catch (err) {
          console.error('Error handling WebRTC answer:', err);
        }
      });

      this.socket.on('webrtc:ice-candidate', async (data) => {
        if (!data.candidate) return;
        const pc = data.purpose === 'voice' ? this.voicePC : this.screenPC;
        const queue = data.purpose === 'voice' ? this.voiceIceQueue : this.screenIceQueue;
        if (pc && pc.remoteDescription) {
          try {
            await pc.addIceCandidate(new RTCIceCandidate(data.candidate));
          } catch (err) {
            console.warn('ICE candidate add error:', err.message);
          }
        } else {
          queue.push(data.candidate);
        }
      });
    }

    async flushIceQueue(purpose) {
      const pc = purpose === 'voice' ? this.voicePC : this.screenPC;
      const queue = purpose === 'voice' ? this.voiceIceQueue : this.screenIceQueue;
      if (!pc) return;
      while (queue.length > 0) {
        const cand = queue.shift();
        try {
          await pc.addIceCandidate(new RTCIceCandidate(cand));
        } catch {
          // ignore stale candidate
        }
      }
    }

    async createPeerConnection(purpose) {
      const iceServers = await getIceServers();
      const pc = new RTCPeerConnection({ iceServers });

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          this.socket.emit('webrtc:ice-candidate', {
            sessionCode: this.sessionCode,
            targetUserId: this.targetUserId,
            candidate: event.candidate,
            purpose
          });
        }
      };

      pc.onconnectionstatechange = () => {
        if (purpose === 'screen' && this.callbacks.onScreenState) {
          this.callbacks.onScreenState(pc.connectionState);
        }
        if (purpose === 'voice' && this.callbacks.onVoiceState) {
          this.callbacks.onVoiceState(pc.connectionState);
        }
      };

      return pc;
    }

    /* -------- SCREEN SHARING + DATACHANNEL -------- */
    async startScreenShare() {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
        throw new Error('Screen sharing requires HTTPS or localhost in a modern browser.');
      }

      this.screenStream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 30, max: 60 }, cursor: 'always' },
        audio: false
      });

      const videoTrack = this.screenStream.getVideoTracks()[0];
      videoTrack.addEventListener('ended', () => {
        this.stopScreenShare();
        if (this.callbacks.onLocalShareEnded) this.callbacks.onLocalShareEnded();
      });

      if (this.screenPC) this.screenPC.close();
      this.screenPC = await this.createPeerConnection('screen');

      this.controlDC = this.screenPC.createDataChannel('remote-control', { ordered: true });
      this.setupDataChannel(this.controlDC);

      this.screenStream.getTracks().forEach((track) => {
        this.screenPC.addTrack(track, this.screenStream);
      });

      const offer = await this.screenPC.createOffer();
      await this.screenPC.setLocalDescription(offer);

      this.socket.emit('webrtc:offer', {
        sessionCode: this.sessionCode,
        targetUserId: this.targetUserId,
        sdp: offer,
        purpose: 'screen'
      });

      if (this.callbacks.onLocalStream) {
        this.callbacks.onLocalStream(this.screenStream);
      }

      return this.screenStream;
    }

    async handleScreenOffer(data) {
      if (data.sessionCode) this.sessionCode = data.sessionCode;
      if (data.fromUserId) this.targetUserId = data.fromUserId;

      if (this.screenPC) this.screenPC.close();
      this.screenPC = await this.createPeerConnection('screen');

      this.screenPC.ontrack = (event) => {
        if (this.callbacks.onRemoteScreenStream) {
          this.callbacks.onRemoteScreenStream(event.streams[0]);
        }
      };

      this.screenPC.ondatachannel = (event) => {
        this.controlDC = event.channel;
        this.setupDataChannel(this.controlDC);
      };

      await this.screenPC.setRemoteDescription(new RTCSessionDescription(data.sdp));
      await this.flushIceQueue('screen');

      const answer = await this.screenPC.createAnswer();
      await this.screenPC.setLocalDescription(answer);

      this.socket.emit('webrtc:answer', {
        sessionCode: this.sessionCode,
        targetUserId: data.fromUserId,
        sdp: answer,
        purpose: 'screen'
      });
    }

    setupDataChannel(dc) {
      dc.onopen = () => {
        if (this.callbacks.onDataChannelState) this.callbacks.onDataChannelState('open');
      };
      dc.onclose = () => {
        if (this.callbacks.onDataChannelState) this.callbacks.onDataChannelState('closed');
      };
      dc.onmessage = (evt) => {
        try {
          const msg = JSON.parse(evt.data);
          if (this.callbacks.onDataMessage) this.callbacks.onDataMessage(msg);
        } catch {
          // ignore malformed payload
        }
      };
    }

    sendDataMessage(payload) {
      if (this.controlDC && this.controlDC.readyState === 'open') {
        this.controlDC.send(JSON.stringify(payload));
        return true;
      }
      return false;
    }

    stopScreenShare() {
      if (this.screenStream) {
        this.screenStream.getTracks().forEach((t) => t.stop());
        this.screenStream = null;
      }
      if (this.controlDC) {
        this.controlDC.close();
        this.controlDC = null;
      }
      if (this.screenPC) {
        this.screenPC.close();
        this.screenPC = null;
      }
      this.screenIceQueue = [];
    }

    /* -------- INTEGRATED TWO-WAY VOICE CALLING -------- */
    async acquireMic() {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error('Microphone access requires HTTPS or localhost.');
      }
      if (this.localAudioStream) return this.localAudioStream;
      this.localAudioStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true
        },
        video: false
      });
      this.startAudioMeter(this.localAudioStream);
      return this.localAudioStream;
    }

    async startVoiceOffer(targetUserId, sessionCode = null) {
      if (targetUserId) this.targetUserId = targetUserId;
      if (sessionCode) this.sessionCode = sessionCode;

      const stream = await this.acquireMic();
      if (this.voicePC) this.voicePC.close();
      this.voicePC = await this.createPeerConnection('voice');

      this.voicePC.ontrack = (event) => {
        if (this.callbacks.onRemoteAudioStream) {
          this.callbacks.onRemoteAudioStream(event.streams[0]);
        }
      };

      stream.getAudioTracks().forEach((track) => {
        this.voicePC.addTrack(track, stream);
      });

      const offer = await this.voicePC.createOffer();
      await this.voicePC.setLocalDescription(offer);

      this.socket.emit('webrtc:offer', {
        sessionCode: this.sessionCode,
        targetUserId: this.targetUserId,
        sdp: offer,
        purpose: 'voice'
      });
    }

    async handleVoiceOffer(data) {
      if (data.fromUserId) this.targetUserId = data.fromUserId;
      if (data.sessionCode) this.sessionCode = data.sessionCode;

      const stream = await this.acquireMic();
      if (this.voicePC) this.voicePC.close();
      this.voicePC = await this.createPeerConnection('voice');

      this.voicePC.ontrack = (event) => {
        if (this.callbacks.onRemoteAudioStream) {
          this.callbacks.onRemoteAudioStream(event.streams[0]);
        }
      };

      stream.getAudioTracks().forEach((track) => {
        this.voicePC.addTrack(track, stream);
      });

      await this.voicePC.setRemoteDescription(new RTCSessionDescription(data.sdp));
      await this.flushIceQueue('voice');

      const answer = await this.voicePC.createAnswer();
      await this.voicePC.setLocalDescription(answer);

      this.socket.emit('webrtc:answer', {
        sessionCode: this.sessionCode,
        targetUserId: data.fromUserId,
        sdp: answer,
        purpose: 'voice'
      });
    }

    setMicMuted(muted) {
      if (!this.localAudioStream) return false;
      this.localAudioStream.getAudioTracks().forEach((t) => {
        t.enabled = !muted;
      });
      this.socket.emit('voice:mute-status', {
        targetUserId: this.targetUserId,
        sessionCode: this.sessionCode,
        muted
      });
      return muted;
    }

    startAudioMeter(stream) {
      if (!this.callbacks.onAudioLevel) return;
      try {
        this.stopAudioMeter();
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        this.audioContext = new AudioCtx();
        const src = this.audioContext.createMediaStreamSource(stream);
        const analyser = this.audioContext.createAnalyser();
        analyser.fftSize = 64;
        src.connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);
        this.analyserTimer = setInterval(() => {
          analyser.getByteFrequencyData(data);
          this.callbacks.onAudioLevel(data);
        }, 90);
      } catch {
        // Ignore meter errors in restricted environments
      }
    }

    stopAudioMeter() {
      if (this.analyserTimer) {
        clearInterval(this.analyserTimer);
        this.analyserTimer = null;
      }
      if (this.audioContext) {
        this.audioContext.close().catch(() => {});
        this.audioContext = null;
      }
    }

    endVoice() {
      this.stopAudioMeter();
      if (this.localAudioStream) {
        this.localAudioStream.getTracks().forEach((t) => t.stop());
        this.localAudioStream = null;
      }
      if (this.voicePC) {
        this.voicePC.close();
        this.voicePC = null;
      }
      this.voiceIceQueue = [];
    }

    destroy() {
      this.stopScreenShare();
      this.endVoice();
    }
  }

  window.RCWebRTC = RCWebRTC;
})();

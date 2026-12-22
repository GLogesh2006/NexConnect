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
      cachedIceServers = [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' },
        { urls: 'stun:stun.cloudflare.com:3478' }
      ];
    }
    return cachedIceServers;
  }

  function friendlyMediaError(err, kind) {
    const name = err?.name || '';
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      return kind === 'screen'
        ? 'Screen sharing permission was cancelled or blocked by your browser.'
        : 'Microphone permission was denied. Please allow mic access in your browser address bar.';
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      return kind === 'screen'
        ? 'No display screen was available to share.'
        : 'No microphone was found on this computer.';
    }
    if (name === 'NotReadableError' || name === 'TrackStartError') {
      return kind === 'screen'
        ? 'Could not capture your screen because another app is blocking it.'
        : 'Your microphone is currently being used by another application.';
    }
    return err?.message || `Could not access ${kind}.`;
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
      this.isScreenOfferer = false;
      this.isVoiceOfferer = false;
      this.screenRecoveryTimer = null;
      this.voiceRecoveryTimer = null;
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
          window.UI.toast(`Connection issue: ${err.message}`, 'error');
        }
      });

      this.socket.on('webrtc:answer', async (data) => {
        try {
          const pc = data.purpose === 'voice' ? this.voicePC : this.screenPC;
          if (!pc) return;
          if (pc.signalingState !== 'have-local-offer') return;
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
          } catch {
            // ignore stale candidate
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
      const pc = new RTCPeerConnection({
        iceServers,
        iceCandidatePoolSize: 4
      });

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
        const state = pc.connectionState;
        if (purpose === 'screen' && this.callbacks.onScreenState) {
          this.callbacks.onScreenState(state);
        }
        if (purpose === 'voice' && this.callbacks.onVoiceState) {
          this.callbacks.onVoiceState(state);
        }

        // Automatic ICE restart recovery on temporary network interruptions
        const isOfferer = purpose === 'screen' ? this.isScreenOfferer : this.isVoiceOfferer;
        const timerKey = purpose === 'screen' ? 'screenRecoveryTimer' : 'voiceRecoveryTimer';

        if (state === 'connected') {
          if (this[timerKey]) {
            clearTimeout(this[timerKey]);
            this[timerKey] = null;
          }
          return;
        }

        if (!isOfferer) return;

        if (state === 'disconnected') {
          if (this[timerKey]) clearTimeout(this[timerKey]);
          this[timerKey] = setTimeout(() => {
            this.attemptIceRestart(purpose);
          }, 2200);
        } else if (state === 'failed') {
          if (this[timerKey]) clearTimeout(this[timerKey]);
          this.attemptIceRestart(purpose);
        }
      };

      return pc;
    }

    async attemptIceRestart(purpose) {
      const pc = purpose === 'screen' ? this.screenPC : this.voicePC;
      if (!pc || pc.connectionState === 'closed' || pc.connectionState === 'connected') return;
      try {
        const offer = await pc.createOffer({ iceRestart: true });
        await pc.setLocalDescription(offer);
        this.socket.emit('webrtc:offer', {
          sessionCode: this.sessionCode,
          targetUserId: this.targetUserId,
          sdp: offer,
          purpose
        });
      } catch (err) {
        console.warn(`ICE restart failed for ${purpose}:`, err.message);
      }
    }

    /* -------- SCREEN SHARING + DATACHANNEL -------- */
    async startScreenShare() {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
        throw new Error('Screen sharing requires HTTPS or localhost in a modern browser.');
      }

      try {
        this.screenStream = await navigator.mediaDevices.getDisplayMedia({
          video: {
            frameRate: { ideal: 30, max: 60 },
            width: { ideal: 1920, max: 2560 },
            height: { ideal: 1080, max: 1440 },
            cursor: 'always'
          },
          audio: false
        });
      } catch (err) {
        throw new Error(friendlyMediaError(err, 'screen'));
      }

      const videoTrack = this.screenStream.getVideoTracks()[0];
      if (videoTrack && 'contentHint' in videoTrack) {
        videoTrack.contentHint = 'detail';
      }
      videoTrack.addEventListener('ended', () => {
        this.stopScreenShare(true);
        if (this.callbacks.onLocalShareEnded) this.callbacks.onLocalShareEnded();
      });

      if (this.screenPC) this.screenPC.close();
      this.isScreenOfferer = true;
      this.screenPC = await this.createPeerConnection('screen');

      this.controlDC = this.screenPC.createDataChannel('remote-control', { ordered: true });
      this.setupDataChannel(this.controlDC);

      for (const track of this.screenStream.getTracks()) {
        const sender = this.screenPC.addTrack(track, this.screenStream);
        // Tune bitrate and maintain smooth framerate for desktop text clarity
        if (track.kind === 'video' && sender.getParameters && sender.setParameters) {
          try {
            const params = sender.getParameters();
            if (!params.encodings || params.encodings.length === 0) params.encodings = [{}];
            params.encodings[0].maxBitrate = 2500000;
            params.degradationPreference = 'maintain-framerate';
            await sender.setParameters(params);
          } catch {
            // Browser may not support all sender parameters
          }
        }
      }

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

      const isIceRestart =
        this.screenPC &&
        this.screenPC.connectionState !== 'closed' &&
        !this.isScreenOfferer;

      if (!isIceRestart) {
        if (this.screenPC) this.screenPC.close();
        this.isScreenOfferer = false;
        this.screenPC = await this.createPeerConnection('screen');

        this.screenPC.ontrack = (event) => {
          const stream =
            (event.streams && event.streams[0]) ||
            new MediaStream([event.track]);
          if (this.callbacks.onRemoteScreenStream) {
            this.callbacks.onRemoteScreenStream(stream);
          }
        };

        this.screenPC.ondatachannel = (event) => {
          this.controlDC = event.channel;
          this.setupDataChannel(this.controlDC);
        };
      }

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

    stopScreenShare(notifyPeer = true) {
      if (this.screenRecoveryTimer) {
        clearTimeout(this.screenRecoveryTimer);
        this.screenRecoveryTimer = null;
      }
      if (notifyPeer && this.sessionCode && this.isScreenOfferer) {
        this.socket.emit('screen:stopped', { sessionCode: this.sessionCode });
      }
      this.isScreenOfferer = false;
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
      try {
        this.localAudioStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true
          },
          video: false
        });
      } catch (err) {
        throw new Error(friendlyMediaError(err, 'microphone'));
      }
      this.startAudioMeter(this.localAudioStream);
      return this.localAudioStream;
    }

    async startVoiceOffer(targetUserId, sessionCode = null) {
      if (targetUserId) this.targetUserId = targetUserId;
      if (sessionCode) this.sessionCode = sessionCode;

      const stream = await this.acquireMic();
      if (this.voicePC) this.voicePC.close();
      this.isVoiceOfferer = true;
      this.voicePC = await this.createPeerConnection('voice');

      this.voicePC.ontrack = (event) => {
        const remoteStream =
          (event.streams && event.streams[0]) ||
          new MediaStream([event.track]);
        if (this.callbacks.onRemoteAudioStream) {
          this.callbacks.onRemoteAudioStream(remoteStream);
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
      const isIceRestart =
        this.voicePC &&
        this.voicePC.connectionState !== 'closed' &&
        !this.isVoiceOfferer;

      if (!isIceRestart) {
        if (this.voicePC) this.voicePC.close();
        this.isVoiceOfferer = false;
        this.voicePC = await this.createPeerConnection('voice');

        this.voicePC.ontrack = (event) => {
          const remoteStream =
            (event.streams && event.streams[0]) ||
            new MediaStream([event.track]);
          if (this.callbacks.onRemoteAudioStream) {
            this.callbacks.onRemoteAudioStream(remoteStream);
          }
        };

        stream.getAudioTracks().forEach((track) => {
          this.voicePC.addTrack(track, stream);
        });
      }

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
      if (this.voiceRecoveryTimer) {
        clearTimeout(this.voiceRecoveryTimer);
        this.voiceRecoveryTimer = null;
      }
      this.isVoiceOfferer = false;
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
      this.stopScreenShare(true);
      this.endVoice();
    }
  }

  window.RCWebRTC = RCWebRTC;
})();

(function () {
  'use strict';

  // 1-sample silent WAV data URI used to switch iOS Safari / iOS Chrome into Media Playback audio session
  // (allows audio to play out loud on iPhone even when the hardware Silent / Action Button switch is ON)
  const SILENT_WAV_DATA_URI =
    'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

  /**
   * BeatLine Party Web Audio + HTML5 Media Engine
   * - Unlocks cleanly on first user tap for iOS Safari, iOS Chrome (WKWebView), and Android Chrome
   * - Bypasses iOS Silent Mode switch via navigator.audioSession + unlocked HTML5 <audio> playback session
   * - Plays MP3/OGG tracks via reusable unlocked <audio> element for instant, low-RAM mobile playback
   * - Built-in polyphonic Web Audio synth fallback for songs & low-latency SFX
   */
  class AudioEngine {
    constructor() {
      this.ctx = null;
      this.masterGain = null;
      this.musicGain = null;
      this.sfxGain = null;
      this.noiseBuffer = null;
      this.muted = false;
      this.vfxVolume = 0.78;
      this.tileSfxVolume = 1.0;
      this.userVfxScale = 1.0;
      this.preparedTrackSrc = '';
      this.manifest = { audio: {}, gifs: {} };
      this.buffers = new Map();
      this.songRawBuffers = new Map(); // compressed ArrayBuffers (~0.5-1.5MB each)
      this.activeDecodedSongKey = null;
      this.activeDecodedSongBuf = null;
      this.loadingBuffers = new Map();
      this.activeTrackSource = null;
      this.activeTrackKey = null;
      this.trackStartCtxTime = null;
      this.trackStartOffset = 0;
      this.trackPlaybackRate = 1.0;

      // Reusable HTML5 <audio> element for MP3/OGG tracks (unlocked once on first tap for iOS Chrome!)
      this.trackEl = null;
      this.trackElActive = false;
      this.iosUnlocked = false;
      this._initMediaElements();
      this._bindGlobalUnlock();
    }

    _initMediaElements() {
      if (typeof document === 'undefined') return;
      const el = document.createElement('audio');
      el.setAttribute('playsinline', '');
      el.playsInline = true;
      el.preload = 'auto';
      el.crossOrigin = 'anonymous';
      this.trackEl = el;
    }

    _bindGlobalUnlock() {
      if (typeof window === 'undefined') return;
      const onGesture = () => {
        this.unlock();
      };
      window.addEventListener('touchstart', onGesture, { passive: true });
      window.addEventListener('pointerdown', onGesture, { passive: true });
      window.addEventListener('click', onGesture, { passive: true });
    }

    _enableIosPlaybackSession() {
      // iOS 17+ / iPhone 16 native WebKit AudioSession API
      if (typeof navigator !== 'undefined' && navigator.audioSession) {
        try {
          navigator.audioSession.type = 'playback';
        } catch (_) {}
      }
    }

    initContext() {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx({ latencyHint: 'interactive' });

        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this.muted ? 0 : 0.85;
        this.masterGain.connect(this.ctx.destination);

        this.musicGain = this.ctx.createGain();
        this.musicGain.gain.value = 0.68;
        this.musicGain.connect(this.masterGain);

        this.sfxGain = this.ctx.createGain();
        this.sfxGain.gain.value = 0.85;
        this.sfxGain.connect(this.masterGain);

        this._buildNoiseBuffer();
      }
      return this.ctx;
    }

    unlock() {
      this._enableIosPlaybackSession();

      // 1. Synchronously unlock HTML5 <audio> element inside user gesture (critical for iOS Chrome WKWebView!)
      if (this.trackEl && !this.iosUnlocked && !this.trackElActive) {
        try {
          this.trackEl.src = SILENT_WAV_DATA_URI;
          this.trackEl.volume = 0.01;
          const p = this.trackEl.play();
          if (p && typeof p.then === 'function') {
            p.then(() => {
              this.iosUnlocked = true;
              if (!this.trackElActive) {
                this.trackEl.pause();
                this.trackEl.volume = this.muted ? 0 : 0.9;
              }
            }).catch(() => {});
          } else {
            this.iosUnlocked = true;
          }
        } catch (_) {}
      }

      // 2. Synchronously resume Web AudioContext (handles both 'suspended' and iOS 'interrupted')
      const ctx = this.initContext();
      if (!ctx) return Promise.resolve();

      let resumePromise = Promise.resolve();
      if (ctx.state === 'suspended' || ctx.state === 'interrupted') {
        try {
          resumePromise = ctx.resume().catch(() => {});
        } catch (_) {}
      }

      try {
        const silent = ctx.createBuffer(1, 1, ctx.sampleRate);
        const src = ctx.createBufferSource();
        src.buffer = silent;
        src.connect(this.masterGain);
        src.start(0);
      } catch (_) {}

      return resumePromise;
    }

    setMuted(muted) {
      this.muted = Boolean(muted);
      if (this.trackEl) {
        this.trackEl.muted = this.muted;
        this.trackEl.volume = this.muted ? 0 : 0.9;
      }
      if (this.masterGain && this.ctx) {
        this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.85, this.ctx.currentTime, 0.015);
      }
    }

    isMuted() {
      return this.muted;
    }

    setVfxVolume(vol) {
      const n = Number(vol);
      this.vfxVolume = Number.isFinite(n) ? Math.max(0, Math.min(1.5, n)) : 0.78;
    }

    setTileSfxVolume(vol) {
      const n = Number(vol);
      this.tileSfxVolume = Number.isFinite(n) ? Math.max(0, Math.min(1.5, n)) : 1.0;
    }

    setUserVfxVolume(scale) {
      const n = Number(scale);
      this.userVfxScale = Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 1.0;
    }

    async prepareTrack(audioKey) {
      const rawUrl = this.manifest.audio && this.manifest.audio[audioKey];
      if (!rawUrl) return;

      // Decode ONLY the active song into a Web Audio AudioBuffer (keeps phone RAM low & gives 0ms sample-accurate start!)
      const ctx = this.initContext();
      if (ctx) {
        if (this.activeDecodedSongKey === audioKey && this.activeDecodedSongBuf) {
          return;
        }
        try {
          let rawArr = this.songRawBuffers.get(audioKey);
          if (!rawArr) {
            const res = await fetch(rawUrl);
            if (res.ok) {
              rawArr = await res.arrayBuffer();
              this.songRawBuffers.set(audioKey, rawArr);
            }
          }
          if (rawArr) {
            // slice(0) because decodeAudioData detaches the passed ArrayBuffer
            const decoded = await ctx.decodeAudioData(rawArr.slice(0));
            if (decoded) {
              this.activeDecodedSongKey = audioKey;
              this.activeDecodedSongBuf = decoded;
              return;
            }
          }
        } catch (_) {
          // Fall through to HTML5 <audio> fallback below
        }
      }

      if (!this.trackEl) return;
      const cached = this.buffers.get(audioKey);
      const srcUrl = typeof cached === 'string' ? cached : rawUrl;
      try {
        if (this.preparedTrackSrc !== srcUrl || this.trackEl.readyState < 2) {
          this.trackEl.pause();
          this.trackEl.src = srcUrl;
          this.preparedTrackSrc = srcUrl;
          this.trackEl.load();
        } else {
          this.trackEl.pause();
          this.trackEl.currentTime = 0;
        }
      } catch (_) {}
    }

    async loadManifest() {
      try {
        const res = await fetch('/api/assets', { cache: 'no-store' });
        if (res.ok) {
          this.manifest = await res.json();
        }
      } catch (_) {
        this.manifest = { audio: {}, gifs: {} };
      }
      return this.manifest;
    }

    getGraphicUrl(key) {
      return (this.manifest.gifs && this.manifest.gifs[key]) || `/assets/gifs/${key}.svg`;
    }

    hasCustomTrack(audioKey) {
      return Boolean(this.manifest.audio && this.manifest.audio[audioKey]);
    }

    async preloadAudioKey(audioKey) {
      const url = this.manifest.audio && this.manifest.audio[audioKey];
      if (!url) return null;

      // Cache compressed MP3 ArrayBuffer (~0.5-1.5MB) so prepareTrack() decodes instantly with zero network wait
      if (audioKey.startsWith('song')) {
        if (this.songRawBuffers.has(audioKey)) return this.songRawBuffers.get(audioKey);
        if (this.loadingBuffers.has(audioKey)) return this.loadingBuffers.get(audioKey);
        const p = fetch(url)
          .then((r) => (r.ok ? r.arrayBuffer() : null))
          .then((arr) => {
            if (arr) {
              this.songRawBuffers.set(audioKey, arr);
              try {
                this.buffers.set(audioKey, URL.createObjectURL(new Blob([arr], { type: 'audio/mpeg' })));
              } catch (_) {}
            }
            this.loadingBuffers.delete(audioKey);
            return arr || url;
          })
          .catch(() => {
            this.loadingBuffers.delete(audioKey);
            return url;
          });
        this.loadingBuffers.set(audioKey, p);
        return p;
      }

      if (this.buffers.has(audioKey)) return this.buffers.get(audioKey);
      if (this.loadingBuffers.has(audioKey)) return this.loadingBuffers.get(audioKey);

      const ctx = this.initContext();
      if (!ctx) return null;

      const promise = fetch(url)
        .then((r) => (r.ok ? r.arrayBuffer() : null))
        .then((arr) => (arr ? ctx.decodeAudioData(arr) : null))
        .then((decoded) => {
          if (decoded) this.buffers.set(audioKey, decoded);
          this.loadingBuffers.delete(audioKey);
          return decoded;
        })
        .catch(() => {
          this.loadingBuffers.delete(audioKey);
          return null;
        });

      this.loadingBuffers.set(audioKey, promise);
      return promise;
    }

    async preloadKnownAssets() {
      if (!this.manifest.audio) return;
      const priority = [
        'combo_mj',
        'combo_sunshine',
        'combo_fashion',
        'song0_tutorial',
        'song1_children',
        'song2_billie_jean',
        'song3_avy_2009',
        'song4_megalovania'
      ];
      const allKeys = Object.keys(this.manifest.audio);
      const ordered = [
        ...priority.filter((k) => this.manifest.audio[k]),
        ...allKeys.filter((k) => !priority.includes(k))
      ];
      for (const k of ordered) {
        await this.preloadAudioKey(k);
      }
    }

    startTrack(audioKey, offsetSec = 0, playbackRate = 1.0) {
      this.stopTrack();
      this._enableIosPlaybackSession();

      // 1. Prefer sample-accurate Web Audio AudioBufferSourceNode (0ms startup jitter, supports negative lead-in!)
      const decodedSong = (this.activeDecodedSongKey === audioKey && this.activeDecodedSongBuf)
        ? this.activeDecodedSongBuf
        : (this.buffers.get(audioKey) && typeof this.buffers.get(audioKey) !== 'string' ? this.buffers.get(audioKey) : null);

      if (decodedSong && this.ctx) {
        try {
          if (this.ctx.state === 'suspended' || this.ctx.state === 'interrupted') {
            this.ctx.resume().catch(() => {});
          }
          const src = this.ctx.createBufferSource();
          src.buffer = decodedSong;
          src.playbackRate.value = playbackRate;
          src.connect(this.musicGain);

          const leadInSec = offsetSec < 0 ? (-offsetSec) / Math.max(0.5, playbackRate) : 0;
          const startOffset = offsetSec > 0 ? Math.min(offsetSec, Math.max(0, decodedSong.duration - 0.05)) : 0;
          const startAt = this.ctx.currentTime + leadInSec;
          src.start(startAt, startOffset);

          this.activeTrackSource = src;
          this.activeTrackKey = audioKey;
          this.trackStartCtxTime = startAt;
          this.trackStartOffset = startOffset;
          this.trackPlaybackRate = playbackRate;

          src.onended = () => {
            if (this.activeTrackSource === src) {
              this.activeTrackSource = null;
              this.activeTrackKey = null;
              this.trackStartCtxTime = null;
            }
          };
          return true;
        } catch (_) {
          // Fall through to HTML5 <audio> fallback
        }
      }

      // 2. HTML5 <audio> fallback (only if Web Audio buffer wasn't decoded)
      const rawUrl = this.manifest.audio && this.manifest.audio[audioKey];
      const cached = this.buffers.get(audioKey);
      if (this.trackEl && (typeof cached === 'string' || rawUrl)) {
        try {
          const srcUrl = typeof cached === 'string' ? cached : rawUrl;
          const alreadyReady = this.preparedTrackSrc === srcUrl && this.trackEl.readyState >= 2;
          this.trackEl.pause();
          if (!alreadyReady) {
            this.trackEl.src = srcUrl;
            this.preparedTrackSrc = srcUrl;
          }
          if (this.trackEl.readyState >= 1) {
            this.trackEl.currentTime = Math.max(0, offsetSec);
          }
          this.trackEl.playbackRate = playbackRate;
          this.trackEl.muted = this.muted;
          this.trackEl.volume = this.muted ? 0 : 0.9;
          this.trackElActive = true;
          this.activeTrackKey = audioKey;
          this.trackPlaybackRate = playbackRate;

          this.trackEl.onended = () => {
            if (this.activeTrackKey === audioKey) {
              this.trackElActive = false;
              this.activeTrackKey = null;
            }
          };

          const playPromise = this.trackEl.play();
          if (playPromise && typeof playPromise.catch === 'function') {
            playPromise.catch(() => {});
          }
          return true;
        } catch (_) {
          this.trackElActive = false;
        }
      }

      return false;
    }

    hasActiveTrack() {
      return Boolean(
        (this.trackElActive && this.trackEl && !this.trackEl.ended) ||
        (this.activeTrackSource && this.ctx && this.trackStartCtxTime !== null)
      );
    }

    hasSampleAccurateTrack(audioKey) {
      return Boolean(
        this.ctx && (
          (this.activeDecodedSongKey === audioKey && this.activeDecodedSongBuf) ||
          (this.buffers.get(audioKey) && typeof this.buffers.get(audioKey) !== 'string')
        )
      );
    }

    getTrackTime() {
      if (this.activeTrackSource && this.ctx && this.trackStartCtxTime !== null) {
        // Supports negative lead-in seamlessly before startAt, then 0ms-drift sample-accurate time!
        return this.trackStartOffset + (this.ctx.currentTime - this.trackStartCtxTime) * this.trackPlaybackRate;
      }
      if (this.trackElActive && this.trackEl) {
        if (!this.trackEl.paused && !this.trackEl.ended && this.trackEl.readyState >= 2) {
          return this.trackEl.currentTime;
        }
        return null;
      }
      return null;
    }

    stopTrack() {
      if (this.trackEl && this.trackElActive) {
        this.trackElActive = false;
        this.activeTrackKey = null;
        try {
          this.trackEl.onended = null;
          this.trackEl.pause();
          this.trackEl.currentTime = 0;
        } catch (_) {}
      }
      if (this.activeTrackSource) {
        const src = this.activeTrackSource;
        this.activeTrackSource = null;
        this.activeTrackKey = null;
        this.trackStartCtxTime = null;
        try {
          src.onended = null;
          src.stop();
        } catch (_) {
          // Already stopped
        }
        try {
          src.disconnect();
        } catch (_) {
          // Ignore
        }
      }
    }

    _buildNoiseBuffer() {
      if (!this.ctx) return;
      const length = Math.floor(this.ctx.sampleRate * 0.25);
      const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i += 1) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = buffer;
    }

    midiToFreq(midi) {
      return 440 * Math.pow(2, (midi - 69) / 12);
    }

    // Play a melodic note when a player hits a tile (skipped if custom MP3 track is playing)
    playNote(midi, dur = 0.28, voice = 'piano_trance', accuracy = 'perfect') {
      if (this.muted || !this.ctx) return;
      if (this.trackElActive || this.activeTrackSource) return;

      const now = this.ctx.currentTime;
      const freq = this.midiToFreq(midi || 60);
      const vel = accuracy === 'perfect' ? 1.0 : accuracy === 'aproape' ? 0.85 : 0.6;

      if (voice === 'piano_trance') {
        // Dreamy Robert Miles style piano + shimmer harmonic
        const osc1 = this.ctx.createOscillator();
        const osc2 = this.ctx.createOscillator();
        const filter = this.ctx.createBiquadFilter();
        const gain = this.ctx.createGain();

        osc1.type = 'triangle';
        osc2.type = 'sine';
        osc1.frequency.setValueAtTime(freq, now);
        osc2.frequency.setValueAtTime(freq * 2, now);

        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(3400, now);
        filter.frequency.exponentialRampToValueAtTime(900, now + dur + 0.15);

        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(0.28 * vel, now + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.001, now + dur + 0.22);

        osc1.connect(filter);
        osc2.connect(filter);
        filter.connect(gain);
        gain.connect(this.musicGain);

        osc1.start(now);
        osc2.start(now);
        osc1.stop(now + dur + 0.25);
        osc2.stop(now + dur + 0.25);
      } else if (voice === 'funk_synth') {
        // Tight Billie Jean synth stab / pluck
        const osc1 = this.ctx.createOscillator();
        const osc2 = this.ctx.createOscillator();
        const filter = this.ctx.createBiquadFilter();
        const gain = this.ctx.createGain();

        osc1.type = 'sawtooth';
        osc2.type = 'square';
        osc1.frequency.setValueAtTime(freq, now);
        osc2.frequency.setValueAtTime(freq * 1.004, now);

        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(2800, now);
        filter.frequency.exponentialRampToValueAtTime(550, now + dur);

        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(0.20 * vel, now + 0.008);
        gain.gain.exponentialRampToValueAtTime(0.001, now + dur + 0.08);

        osc1.connect(filter);
        osc2.connect(filter);
        filter.connect(gain);
        gain.connect(this.musicGain);

        osc1.start(now);
        osc2.start(now);
        osc1.stop(now + dur + 0.1);
        osc2.stop(now + dur + 0.1);
      } else if (voice === 'balkan_lead') {
        // Bright 2009 club supersaw/brass lead
        const osc1 = this.ctx.createOscillator();
        const osc2 = this.ctx.createOscillator();
        const filter = this.ctx.createBiquadFilter();
        const gain = this.ctx.createGain();

        osc1.type = 'sawtooth';
        osc2.type = 'sawtooth';
        osc1.frequency.setValueAtTime(freq * 0.996, now);
        osc2.frequency.setValueAtTime(freq * 1.005, now);

        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(freq * 2.2, now);
        filter.Q.value = 1.2;

        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(0.24 * vel, now + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.001, now + dur + 0.09);

        osc1.connect(filter);
        osc2.connect(filter);
        filter.connect(gain);
        gain.connect(this.musicGain);

        osc1.start(now);
        osc2.start(now);
        osc1.stop(now + dur + 0.11);
        osc2.stop(now + dur + 0.11);
      } else {
        // Chiptune square lead (Megalovania)
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();

        osc.type = 'square';
        osc.frequency.setValueAtTime(freq, now);

        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(0.18 * vel, now + 0.005);
        gain.gain.exponentialRampToValueAtTime(0.001, now + Math.max(0.11, dur));

        osc.connect(gain);
        gain.connect(this.musicGain);

        osc.start(now);
        osc.stop(now + Math.max(0.13, dur + 0.02));
      }
    }

    // Schedule backing drums/bass when using the built-in synth engine
    playBackingEvent(ev) {
      if (this.muted || !this.ctx || this.trackElActive || this.activeTrackSource) return;
      const now = this.ctx.currentTime;

      if (ev.type === 'kick') {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(135, now);
        osc.frequency.exponentialRampToValueAtTime(42, now + 0.12);
        gain.gain.setValueAtTime(0.32, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
        osc.connect(gain);
        gain.connect(this.musicGain);
        osc.start(now);
        osc.stop(now + 0.16);
      } else if (ev.type === 'snare') {
        if (this.noiseBuffer) {
          const src = this.ctx.createBufferSource();
          src.buffer = this.noiseBuffer;
          const filter = this.ctx.createBiquadFilter();
          filter.type = 'highpass';
          filter.frequency.value = 1100;
          const gain = this.ctx.createGain();
          gain.gain.setValueAtTime(0.16, now);
          gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
          src.connect(filter);
          filter.connect(gain);
          gain.connect(this.musicGain);
          src.start(now);
          src.stop(now + 0.12);
        }
      } else if (ev.type === 'hat') {
        if (this.noiseBuffer) {
          const src = this.ctx.createBufferSource();
          src.buffer = this.noiseBuffer;
          const filter = this.ctx.createBiquadFilter();
          filter.type = 'highpass';
          filter.frequency.value = 5500;
          const gain = this.ctx.createGain();
          gain.gain.setValueAtTime(0.07, now);
          gain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
          src.connect(filter);
          filter.connect(gain);
          gain.connect(this.musicGain);
          src.start(now);
          src.stop(now + 0.05);
        }
      } else if (ev.type === 'bass') {
        const freq = this.midiToFreq(ev.midi || 41);
        const dur = ev.dur || 0.25;
        const osc = this.ctx.createOscillator();
        const filter = this.ctx.createBiquadFilter();
        const gain = this.ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(freq, now);
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(380, now);
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(0.16, now + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
        osc.connect(filter);
        filter.connect(gain);
        gain.connect(this.musicGain);
        osc.start(now);
        osc.stop(now + dur + 0.02);
      }
    }

    playSfx(name) {
      if (this.muted || !this.ctx) return;

      // Custom audio drop-in override if present & decoded
      const buf = this.buffers.get(name);
      if (buf && typeof buf !== 'string') {
        try {
          const src = this.ctx.createBufferSource();
          src.buffer = buf;
          if (name === 'combo_mj' || name === 'combo_sunshine' || name === 'combo_fashion') {
            const effectiveVol = this.vfxVolume * this.userVfxScale;
            if (effectiveVol <= 0.001) return;
            const g = this.ctx.createGain();
            g.gain.value = effectiveVol;
            src.connect(g);
            g.connect(this.sfxGain);
          } else {
            src.connect(this.sfxGain);
          }
          src.start(0);
          return;
        } catch (_) {
          // Fall back to synth
        }
      }

      const now = this.ctx.currentTime;
      const tv = this.tileSfxVolume;
      if (name === 'perfect') {
        if (tv <= 0.001) return;
        // Crisp Piano Tiles style percussive key click + bright harmonic chime
        this._tone(1318.51, 'sine', 0.055, 0.12 * tv, now);
        this._tone(1975.53, 'triangle', 0.09, 0.09 * tv, now + 0.012);
      } else if (name === 'aproape') {
        if (tv <= 0.001) return;
        this._tone(880, 'sine', 0.065, 0.10 * tv, now);
      } else if (name === 'meh') {
        if (tv <= 0.001) return;
        this._tone(220, 'triangle', 0.05, 0.08 * tv, now);
      } else if (name === 'hold_tick') {
        if (tv <= 0.001) return;
        this._tone(1174.66, 'sine', 0.032, 0.045 * tv, now);
      } else if (name === 'hold_complete') {
        if (tv <= 0.001) return;
        this._tone(880, 'sine', 0.08, 0.12 * tv, now);
        this._tone(1318.51, 'triangle', 0.13, 0.13 * tv, now + 0.025);
      } else if (name === 'combo15') {
        [523.25, 659.25, 783.99].forEach((f, i) => this._tone(f, 'triangle', 0.14, 0.14, now + i * 0.055));
      } else if (name === 'combo30') {
        [587.33, 739.99, 880, 1174.66].forEach((f, i) => this._tone(f, 'triangle', 0.15, 0.14, now + i * 0.05));
      } else if (name === 'combo50') {
        [659.25, 830.61, 987.77, 1318.51, 1567.98].forEach((f, i) => this._tone(f, 'sawtooth', 0.18, 0.11, now + i * 0.045));
      } else if (name === 'song_clear') {
        [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => this._tone(f, 'triangle', 0.28, 0.18, now + i * 0.08));
      } else if (name === 'life_lost') {
        // Punchy thump + crisp glass-crack drop
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(240, now);
        osc.frequency.exponentialRampToValueAtTime(72, now + 0.19);
        gain.gain.setValueAtTime(0.24, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.21);
        osc.connect(gain);
        gain.connect(this.sfxGain);
        osc.start(now);
        osc.stop(now + 0.22);
        this._tone(587.33, 'triangle', 0.07, 0.11, now);
        this._tone(415.3, 'triangle', 0.11, 0.10, now + 0.04);
      } else if (name === 'life_heal') {
        this._tone(659.25, 'sine', 0.09, 0.11, now);
        this._tone(987.77, 'triangle', 0.14, 0.12, now + 0.045);
      } else if (name === 'countdown_tick') {
        this._tone(660, 'sine', 0.075, 0.12, now);
      } else if (name === 'countdown_go') {
        this._tone(987.77, 'sine', 0.09, 0.14, now);
        this._tone(1318.51, 'triangle', 0.16, 0.15, now + 0.03);
      } else if (name === 'fail') {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(320, now);
        osc.frequency.exponentialRampToValueAtTime(68, now + 0.48);
        gain.gain.setValueAtTime(0.26, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
        osc.connect(gain);
        gain.connect(this.sfxGain);
        osc.start(now);
        osc.stop(now + 0.52);
      }
    }

    _tone(freq, type, dur, vol, startTime) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, startTime);
      gain.gain.setValueAtTime(0.001, startTime);
      gain.gain.linearRampToValueAtTime(vol, startTime + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.001, startTime + dur);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(startTime);
      osc.stop(startTime + dur + 0.02);
    }
  }

  window.AudioEngine = AudioEngine;
})();

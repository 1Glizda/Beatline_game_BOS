(function () {
  'use strict';

  // ==========================================================================
  // Constants & Beatmap Files
  // ==========================================================================
  const SONG_FILES = {
    1: '/beatmaps/song1_children.json',
    2: '/beatmaps/song2_billie_jean.json',
    3: '/beatmaps/song3_avy_2009.json',
    4: '/beatmaps/song4_megalovania.json'
  };
  const MEGALOVANIA_MP3_URL = '/assets/audio/song4_megalovania.mp3';
  const LANE_COLORS = ['#00f5d4', '#38b6ff', '#ff2e93', '#ffd166'];
  const MAX_VISIBLE_BOARDS = 12;

  // DOM Elements
  const arenaStage = document.getElementById('arena-stage');
  const canvas = document.getElementById('arena-canvas');
  const ctx = canvas.getContext('2d', { alpha: false });
  const confettiCanvas = document.getElementById('confetti-canvas');
  const emptyArena = document.getElementById('empty-arena');
  const qrCanvas = document.getElementById('qr-canvas');
  const joinUrlText = document.getElementById('join-url-text');

  const koStrip = document.getElementById('ko-strip');
  const koStripList = document.getElementById('ko-strip-list');

  const aliveCounter = document.getElementById('alive-counter');
  const overflowPill = document.getElementById('overflow-pill');
  const leaderSpotlight = document.getElementById('leader-spotlight');
  const leaderName = document.getElementById('leader-name');
  const leaderTeam = document.getElementById('leader-team');
  const leaderScore = document.getElementById('leader-score');
  const leaderCombo = document.getElementById('leader-combo');

  const koBanner = document.getElementById('ko-banner');
  const koKicker = document.getElementById('ko-kicker');
  const koMain = document.getElementById('ko-main');
  const koSub = document.getElementById('ko-sub');

  const syncCountdown = document.getElementById('sync-countdown');
  const syncCountdownNum = document.getElementById('sync-countdown-num');

  const championOverlay = document.getElementById('champion-overlay');
  const champName = document.getElementById('champ-name');
  const champMeta = document.getElementById('champ-meta');
  const champPodium = document.getElementById('champ-podium');
  const btnChampDismiss = document.getElementById('btn-champ-dismiss');

  const btnMusicToggle = document.getElementById('btn-music-toggle');
  const btnSfxToggle = document.getElementById('btn-sfx-toggle');
  const btnFullscreen = document.getElementById('btn-fullscreen');

  const hostToggleBtn = document.getElementById('host-toggle-btn');
  const hostPanel = document.getElementById('host-panel');
  const hostAuthForm = document.getElementById('host-auth-form');
  const hostPinInput = document.getElementById('host-pin-input');
  const hostAuthError = document.getElementById('host-auth-error');
  const hostControlsRow = document.getElementById('host-controls-row');
  const btnSyncStart = document.getElementById('btn-sync-start');
  const btnToggleBaraj = document.getElementById('btn-toggle-baraj');
  const btnResetArena = document.getElementById('btn-reset-arena');

  // ==========================================================================
  // Seeded PRNG (Exact parity with phone stripe offsets!)
  // ==========================================================================
  function makeSeededRng(seed) {
    let a = (seed >>> 0) || 1;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function buildSeededOffsetsForMap(map, seed, approachTime) {
    if (!map || !Array.isArray(map.notes) || map.notes.length === 0) return null;
    const rng = makeSeededRng(seed || 1);
    const refBeatLine = 640; // nominal phone beatLineY for identical slack ratio
    const refTileH = Math.round(800 * 0.148 * Math.max(0.6, Math.min(1.5, Number((liveConfig.rules && liveConfig.rules.tileHeightScale) || 1.0))));
    const pxPerSec = refBeatLine / Math.max(0.45, approachTime);
    const out = new Float32Array(map.notes.length);
    out[0] = 0.2 + rng() * 0.6;
    for (let i = 1; i < map.notes.length; i += 1) {
      const prev = map.notes[i - 1];
      const cur = map.notes[i];
      const prevEnd = prev.time + (prev.hold || 0);
      const deltaPx = (cur.time - prevEnd) * pxPerSec;
      const slack = (deltaPx - 8) / refTileH - 1;
      const lo = Math.max(0.2, out[i - 1] - slack);
      const safeLo = Math.min(0.8, lo);
      out[i] = safeLo + rng() * (0.8 - safeLo);
    }
    return out;
  }

  // ==========================================================================
  // Offline Broadcast Audio (Synthesized SFX + Beat-Locked Megalovania Track)
  // ==========================================================================
  let sfxEnabled = true;
  let musicEnabled = true;
  let audioCtx = null;
  let musicEl = null;
  let musicArmedForRound = false;
  let musicPlayingRound = false;

  function initMusicEl() {
    if (musicEl) return musicEl;
    musicEl = document.createElement('audio');
    musicEl.src = MEGALOVANIA_MP3_URL;
    musicEl.preload = 'auto';
    musicEl.loop = false;
    musicEl.volume = 0.65;
    return musicEl;
  }

  function startProjectorMusicAt(offsetSec = 0) {
    const el = initMusicEl();
    if (!musicEnabled) return;
    musicArmedForRound = false;
    musicPlayingRound = true;
    try {
      el.currentTime = Math.max(0, offsetSec);
      el.volume = 0.65;
      el.play().catch(() => {});
    } catch (_) {}
  }

  function stopProjectorMusic() {
    musicArmedForRound = false;
    musicPlayingRound = false;
    if (musicEl) {
      try {
        musicEl.pause();
        musicEl.currentTime = 0;
      } catch (_) {}
    }
  }

  function ensureAudioCtx() {
    if (!sfxEnabled) return null;
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) audioCtx = new AC();
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function playTone(freq, dur, type = 'triangle', gainVal = 0.18, slideTo = null) {
    const ac = ensureAudioCtx();
    if (!ac) return;
    const now = ac.currentTime;
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, now + dur);
    gain.gain.setValueAtTime(gainVal, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  function playArenaSfx(kind) {
    if (!sfxEnabled) return;
    if (kind === 'tick') {
      playTone(620, 0.11, 'sine', 0.16);
    } else if (kind === 'go') {
      playTone(980, 0.24, 'triangle', 0.22);
    } else if (kind === 'ko') {
      playTone(170, 0.34, 'sawtooth', 0.2, 46);
    } else if (kind === 'showdown') {
      playTone(440, 0.18, 'triangle', 0.18);
      setTimeout(() => playTone(660, 0.26, 'triangle', 0.2), 110);
    } else if (kind === 'champion') {
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((f, idx) => {
        setTimeout(() => playTone(f, 0.32, 'triangle', 0.2), idx * 105);
      });
    }
  }

  // ==========================================================================
  // State, Beatmap Cache & Zero-GC Arcade Juice Pools
  // ==========================================================================
  const beatmaps = new Map();
  const boards = new Map(); // playerId -> live mirrored board object
  let liveConfig = {
    scoring: { perfectTolerancePx: 22, aproapeTolerancePx: 55 },
    rules: { globalSpeedScale: 1.0, tileHeightScale: 1.0 },
    songs: {
      1: { title: 'Children', approachTime: 1.15 },
      2: { title: 'Billie Jean', approachTime: 0.84 },
      3: { title: 'Avy 2009', approachTime: 0.86 },
      4: { title: 'Megalovania', approachTime: 0.72 }
    }
  };
  let localGameState = { timerStatus: 'idle', tieBreakerMode: false };
  let ws = null;
  let reconnectTimer = null;
  let unlockedPin = '';
  let lastRenderedQrUrl = '';
  let koTimer = null;
  let showdownAnnounced = false;
  let championAnnounced = false;
  let currentBarajLeaderId = null;
  let roundStartedAtPerf = performance.now();

  let cssW = window.innerWidth;
  let cssH = window.innerHeight - 56;
  let adaptiveLowDpr = false;
  let slowFrameStreak = 0;
  let dpr = Math.min(window.devicePixelRatio || 1, 2);
  let lastPerf = performance.now();

  // Zero-GC Pools (All O(1) swap-remove, zero allocations inside rAF!)
  const MAX_SPARKS = 96;
  const sparkPool = Array.from({ length: MAX_SPARKS }, () => ({
    x: 0, y: 0, vx: 0, vy: 0, size: 3, color: '#ffd166', life: 0, maxLife: 1
  }));
  let sparkCount = 0;

  const MAX_RIPPLES = 48;
  const ripplePool = Array.from({ length: MAX_RIPPLES }, () => ({
    x: 0, y: 0, color: '#ffd166', life: 0, maxLife: 1, maxRadius: 28
  }));
  let rippleCount = 0;

  const MAX_HIT_ANIMS = 48;
  const hitAnimPool = Array.from({ length: MAX_HIT_ANIMS }, () => ({
    x: 0, y: 0, w: 30, h: 40, color: '#ffd166', elapsed: 0, duration: 0.16
  }));
  let hitAnimCount = 0;

  const MAX_FLOAT_TEXTS = 48;
  const floatTextPool = Array.from({ length: MAX_FLOAT_TEXTS }, () => ({
    x: 0, y: 0, text: '', color: '#ffd166', size: 12, life: 0, maxLife: 1
  }));
  let floatTextCount = 0;

  const MAX_MISS_RINGS = 24;
  const missRingPool = Array.from({ length: MAX_MISS_RINGS }, () => ({
    x: 0, y: 0, life: 0, maxLife: 1, maxRadius: 24
  }));
  let missRingCount = 0;

  function resetPools() {
    sparkCount = 0;
    rippleCount = 0;
    hitAnimCount = 0;
    floatTextCount = 0;
    missRingCount = 0;
  }

  function spawnBoardSparks(cx, cy, color, count = 5) {
    for (let i = 0; i < count; i += 1) {
      const s = sparkCount < MAX_SPARKS ? sparkPool[sparkCount++] : sparkPool[0];
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.45;
      const speed = 55 + Math.random() * 125;
      s.x = cx;
      s.y = cy;
      s.vx = Math.cos(angle) * speed;
      s.vy = Math.sin(angle) * speed - 35;
      s.size = 3.2;
      s.color = color;
      s.life = 0.32;
      s.maxLife = 0.32;
    }
  }

  function addRipple(x, y, color, maxRadius) {
    const r = rippleCount < MAX_RIPPLES ? ripplePool[rippleCount++] : ripplePool[0];
    r.x = x; r.y = y; r.color = color; r.life = 0.21; r.maxLife = 0.21; r.maxRadius = maxRadius;
  }

  function addHitAnim(x, y, w, h, color) {
    const a = hitAnimCount < MAX_HIT_ANIMS ? hitAnimPool[hitAnimCount++] : hitAnimPool[0];
    a.x = x; a.y = y; a.w = w; a.h = h; a.color = color; a.elapsed = 0; a.duration = 0.155;
  }

  function addFloatText(x, y, text, color, size, life = 0.44) {
    const f = floatTextPool[floatTextCount < MAX_FLOAT_TEXTS ? floatTextCount++ : 0];
    f.x = x; f.y = y; f.text = text; f.color = color; f.size = size; f.life = life; f.maxLife = life;
  }

  function addMissRing(x, y, maxRadius) {
    const r = missRingCount < MAX_MISS_RINGS ? missRingPool[missRingCount++] : missRingPool[0];
    r.x = x; r.y = y; r.life = 0.36; r.maxLife = 0.36; r.maxRadius = maxRadius;
  }

  // Confetti Pool
  const confettiPieces = [];
  let confettiRaf = 0;

  function resizeConfetti() {
    if (!confettiCanvas) return;
    const cdpr = Math.min(window.devicePixelRatio || 1, 1.5);
    confettiCanvas.width = Math.floor(window.innerWidth * cdpr);
    confettiCanvas.height = Math.floor(window.innerHeight * cdpr);
  }

  function spawnConfettiBurst(count = 150) {
    if (!confettiCanvas) return;
    const w = confettiCanvas.width;
    const h = confettiCanvas.height;
    const cdpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const palette = ['#ffd166', '#ff2e93', '#00f5d4', '#38ef7d', '#38b6ff', '#ffffff'];
    for (let i = 0; i < count; i += 1) {
      const fromLeft = i % 2 === 0;
      const angle = (fromLeft ? -0.35 : -Math.PI + 0.35) + (Math.random() - 0.5) * 1.4;
      const speed = (7 + Math.random() * 12) * cdpr;
      confettiPieces.push({
        x: fromLeft ? w * (0.15 + Math.random() * 0.25) : w * (0.6 + Math.random() * 0.25),
        y: h * (0.15 + Math.random() * 0.15),
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 5 * cdpr,
        size: (7 + Math.random() * 7) * cdpr,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 0.28,
        color: palette[i % palette.length],
        life: 1.0,
        decay: 0.006 + Math.random() * 0.006
      });
    }
    if (!confettiRaf) confettiRaf = requestAnimationFrame(stepConfetti);
  }

  function stepConfetti() {
    const cctx = confettiCanvas.getContext('2d');
    const w = confettiCanvas.width;
    const h = confettiCanvas.height;
    const cdpr = Math.min(window.devicePixelRatio || 1, 1.5);
    cctx.clearRect(0, 0, w, h);
    for (let i = confettiPieces.length - 1; i >= 0; i -= 1) {
      const p = confettiPieces[i];
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.26 * cdpr;
      p.vx *= 0.985;
      p.rot += p.vrot;
      p.life -= p.decay;
      if (p.life <= 0 || p.y > h + 40) {
        confettiPieces.splice(i, 1);
        continue;
      }
      cctx.save();
      cctx.globalAlpha = Math.max(0, Math.min(1, p.life * 1.4));
      cctx.translate(p.x, p.y);
      cctx.rotate(p.rot);
      cctx.fillStyle = p.color;
      cctx.fillRect(-p.size * 0.5, -p.size * 0.3, p.size, p.size * 0.6);
      cctx.restore();
    }
    if (confettiPieces.length > 0) {
      confettiRaf = requestAnimationFrame(stepConfetti);
    } else {
      cctx.clearRect(0, 0, w, h);
      confettiRaf = 0;
    }
  }

  function loadAllBeatmaps() {
    for (const stg of [1, 2, 3, 4]) {
      fetch(SONG_FILES[stg], { cache: 'no-cache' })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data && Array.isArray(data.notes)) {
            beatmaps.set(stg, data);
            // Populate seeded stripe offsets for any already-joined boards on this stage
            for (const b of boards.values()) {
              if (b.stage === stg && !b.stripeOffsets) {
                b.stripeOffsets = buildSeededOffsetsForMap(data, b.seed, getApproachTime(stg));
              }
            }
          }
        })
        .catch(() => {});
    }
  }

  function getApproachTime(stage) {
    const map = beatmaps.get(stage);
    const songCfg = liveConfig.songs && liveConfig.songs[String(stage)];
    const base = (songCfg && songCfg.approachTime) || (map && map.approachTime) || 0.8;
    const scale = (liveConfig.rules && liveConfig.rules.globalSpeedScale) || 1.0;
    return Math.max(0.45, Math.min(2.2, base / scale));
  }

  function getComboMult(combo) {
    if (combo >= 40) return 3;
    if (combo >= 20) return 2;
    return 1;
  }

  // ==========================================================================
  // Offscreen Phone-Parity Sprite Caches (Hearts, Playfield, Gradients, Tiles, Zones)
  // ==========================================================================
  function drawRoundedRectPath(tctx, x, y, w, h, r) {
    const rad = Math.min(r, w * 0.5, h * 0.5);
    tctx.beginPath();
    if (typeof tctx.roundRect === 'function') {
      tctx.roundRect(x, y, w, h, rad);
      return;
    }
    tctx.moveTo(x + rad, y);
    tctx.lineTo(x + w - rad, y);
    tctx.quadraticCurveTo(x + w, y, x + w, y + rad);
    tctx.lineTo(x + w, y + h - rad);
    tctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
    tctx.lineTo(x + rad, y + h);
    tctx.quadraticCurveTo(x, y + h, x, y + h - rad);
    tctx.lineTo(x, y + rad);
    tctx.quadraticCurveTo(x, y, x + rad, y);
    tctx.closePath();
  }

  const heartFilledSprite = document.createElement('canvas');
  const heartEmptySprite = document.createElement('canvas');

  function buildHeartSprites() {
    const sz = 20;
    const build = (c, filled) => {
      c.width = Math.ceil(sz * dpr);
      c.height = Math.ceil(sz * dpr);
      const hctx = c.getContext('2d');
      hctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      hctx.translate(sz * 0.5, sz * 0.5);
      const s = 6.2;
      hctx.beginPath();
      hctx.moveTo(0, s * 0.72);
      hctx.bezierCurveTo(-s * 1.15, s * 0.1, -s * 1.15, -s * 0.85, 0, -s * 0.25);
      hctx.bezierCurveTo(s * 1.15, -s * 0.85, s * 1.15, s * 0.1, 0, s * 0.72);
      hctx.closePath();
      if (filled) {
        hctx.fillStyle = '#ff3b5c';
        hctx.fill();
      } else {
        hctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
        hctx.lineWidth = 1.4;
        hctx.stroke();
      }
    };
    build(heartFilledSprite, true);
    build(heartEmptySprite, false);
  }

  let spriteCacheW = 0;
  let spriteCacheH = 0;
  const playfieldSprite = document.createElement('canvas');
  const laneFlashSprites = [
    document.createElement('canvas'),
    document.createElement('canvas'),
    document.createElement('canvas'),
    document.createElement('canvas')
  ];
  const tileSprites = [
    document.createElement('canvas'),
    document.createElement('canvas'),
    document.createElement('canvas'),
    document.createElement('canvas')
  ];
  const clapTileSprite = document.createElement('canvas');
  const holdHeadSprites = [
    document.createElement('canvas'),
    document.createElement('canvas'),
    document.createElement('canvas'),
    document.createElement('canvas')
  ];
  const stripeZoneSprite = document.createElement('canvas');

  const TILE_SPRITE_PAD = 2;
  const STRIPE_PAD_X = 3;
  let cachedStripeHalfH = 22;
  let cachedTileW = 24;
  let cachedTileH = 36;
  let cachedPadX = 4;
  let cachedHeaderH = 38;
  let cachedFooterH = 36;
  let cachedPlayH = 200;
  let cachedBeatLineRelY = 160;
  let cachedFlashH = 120;

  function ensureCellSprites(w, h) {
    if (w === spriteCacheW && h === spriteCacheH) return;
    spriteCacheW = w;
    spriteCacheH = h;

    cachedHeaderH = Math.max(36, Math.min(44, Math.round(h * 0.11)));
    cachedFooterH = Math.max(34, Math.min(42, Math.round(h * 0.10)));
    cachedPlayH = Math.max(40, h - cachedHeaderH - cachedFooterH);
    cachedBeatLineRelY = Math.round(cachedPlayH * 0.80);
    const laneW = w / 4;
    cachedPadX = Math.max(3, Math.round(laneW * 0.085));
    cachedTileW = Math.max(8, laneW - cachedPadX * 2);
    const sizeScale = Math.max(0.6, Math.min(1.5, Number((liveConfig.rules && liveConfig.rules.tileHeightScale) || 1.0)));
    cachedTileH = Math.max(24, Math.round(cachedPlayH * 0.148 * sizeScale));
    cachedFlashH = Math.max(60, Math.round(cachedPlayH * 0.56));

    // 1. Pre-render static 4-lane obsidian playfield + Beat Line
    playfieldSprite.width = Math.max(1, Math.ceil(w * dpr));
    playfieldSprite.height = Math.max(1, Math.ceil(cachedPlayH * dpr));
    const pctx = playfieldSprite.getContext('2d', { alpha: false });
    pctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    for (let l = 0; l < 4; l += 1) {
      const lx = l * laneW;
      pctx.fillStyle = l % 2 === 0 ? '#080c16' : '#0b101d';
      pctx.fillRect(lx, 0, laneW + 0.6, cachedPlayH);
      if (l > 0) {
        pctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
        pctx.fillRect(Math.round(lx), 0, 1, cachedPlayH);
      }
    }
    pctx.fillStyle = 'rgba(0, 245, 212, 0.16)';
    pctx.fillRect(0, cachedBeatLineRelY - 4, w, 8);
    pctx.fillStyle = '#00f5d4';
    pctx.fillRect(0, cachedBeatLineRelY - 1.5, w, 3);
    pctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
    pctx.fillRect(0, cachedBeatLineRelY - 0.5, w, 1);

    // 2. Pre-render silky vertical neon lane-flash gradient sprites (zero per-frame gradients!)
    for (let l = 0; l < 4; l += 1) {
      const fc = laneFlashSprites[l];
      fc.width = Math.max(1, Math.ceil(laneW * dpr));
      fc.height = Math.max(1, Math.ceil(cachedFlashH * dpr));
      const fctx = fc.getContext('2d');
      fctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const grad = fctx.createLinearGradient(0, 0, 0, cachedFlashH);
      grad.addColorStop(0, 'rgba(255,255,255,0)');
      grad.addColorStop(0.72, `${LANE_COLORS[l]}48`);
      grad.addColorStop(1, `${LANE_COLORS[l]}18`);
      fctx.fillStyle = grad;
      fctx.fillRect(0, 0, laneW, cachedFlashH);
    }

    // 3. Pre-render phone-parity rounded tile bodies with inner top highlight sheen
    const tileRadius = Math.max(4, Math.min(9, Math.round(cachedTileW * 0.16)));
    const paintTile = (c, bg, sheen, stroke, lineW) => {
      const tw = cachedTileW;
      const th = cachedTileH;
      const pad = TILE_SPRITE_PAD;
      c.width = Math.max(1, Math.ceil((tw + pad * 2) * dpr));
      c.height = Math.max(1, Math.ceil((th + pad * 2) * dpr));
      const tctx = c.getContext('2d');
      tctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      tctx.fillStyle = bg;
      drawRoundedRectPath(tctx, pad, pad, tw, th, tileRadius);
      tctx.fill();

      tctx.fillStyle = sheen;
      tctx.fillRect(pad + 2, pad + 2, tw - 4, Math.max(4, Math.round(th * 0.14)));

      tctx.strokeStyle = stroke;
      tctx.lineWidth = lineW;
      drawRoundedRectPath(tctx, pad, pad, tw, th, tileRadius);
      tctx.stroke();
    };
    const HOLD_BG_TINTS = ['#0b2426', '#0d1f33', '#291026', '#251c0d'];
    for (let l = 0; l < 4; l += 1) {
      const col = LANE_COLORS[l];
      paintTile(tileSprites[l], '#151d36', `${col}28`, col, 1.6);
      paintTile(holdHeadSprites[l], HOLD_BG_TINTS[l], `${col}44`, col, 2.2);

      // Bake crisp lane-colored ▲ HOLD pill onto each hold head sprite (1-to-1 with phone!)
      if (cachedTileW >= 26) {
        const hctx = holdHeadSprites[l].getContext('2d');
        const pillW = Math.min(cachedTileW - 6, 42);
        const pillH = Math.max(9, Math.min(13, Math.round(cachedTileH * 0.24)));
        const px = TILE_SPRITE_PAD + (cachedTileW - pillW) * 0.5;
        const py = TILE_SPRITE_PAD + 3;
        hctx.fillStyle = col;
        drawRoundedRectPath(hctx, px, py, pillW, pillH, 4);
        hctx.fill();
        hctx.fillStyle = l === 2 ? '#ffffff' : '#070a12';
        hctx.font = `900 ${Math.max(7, pillH - 4)}px -apple-system, BlinkMacSystemFont, sans-serif`;
        hctx.textAlign = 'center';
        hctx.textBaseline = 'middle';
        hctx.fillText('▲ HOLD', TILE_SPRITE_PAD + cachedTileW * 0.5, py + pillH * 0.5 + 0.5);
      }
    }
    paintTile(clapTileSprite, '#24183d', '#ff2e9338', '#ff2e93', 2.0);

    // 4. Pre-render scaled phone-parity APROAPE + PERFECT accuracy zones + sweet-spot stripe + side notches
    const scaleToMini = cachedPlayH / 760;
    const perfTol = Math.max(3, Math.round(Number((liveConfig.scoring && liveConfig.scoring.perfectTolerancePx) || 22) * scaleToMini));
    const aproapeTol = Math.max(perfTol + 3, Math.round(Number((liveConfig.scoring && liveConfig.scoring.aproapeTolerancePx) || 55) * scaleToMini));
    cachedStripeHalfH = Math.ceil(aproapeTol + 3);

    const sw = cachedTileW + STRIPE_PAD_X * 2;
    const sh = cachedStripeHalfH * 2;
    stripeZoneSprite.width = Math.max(1, Math.ceil(sw * dpr));
    stripeZoneSprite.height = Math.max(1, Math.ceil(sh * dpr));
    const sctx = stripeZoneSprite.getContext('2d');
    sctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const cy = cachedStripeHalfH;
    const ox = STRIPE_PAD_X;
    const tw = cachedTileW;

    // APROAPE zone (cyan-blue)
    sctx.fillStyle = 'rgba(56, 182, 255, 0.16)';
    drawRoundedRectPath(sctx, ox + 1, cy - aproapeTol, tw - 2, aproapeTol * 2, 4);
    sctx.fill();
    sctx.strokeStyle = 'rgba(56, 182, 255, 0.45)';
    sctx.lineWidth = 0.9;
    sctx.stroke();

    // PERFECT zone (gold)
    sctx.fillStyle = 'rgba(255, 209, 102, 0.24)';
    drawRoundedRectPath(sctx, ox + 1, cy - perfTol, tw - 2, perfTol * 2, 3);
    sctx.fill();
    sctx.strokeStyle = 'rgba(255, 209, 102, 0.72)';
    sctx.lineWidth = 0.9;
    sctx.stroke();

    // Suggestive Target Line: warm glow halo + gold-white bar framed by inward-pointing arrows (▸ ━━━ ◂)
    sctx.fillStyle = 'rgba(255, 209, 102, 0.30)';
    sctx.fillRect(ox + 1, cy - 4.2, tw - 2, 8.4);
    sctx.fillStyle = '#ffd166';
    sctx.fillRect(ox + 4, cy - 2.2, tw - 8, 4.4);
    sctx.fillStyle = '#ffffff';
    sctx.fillRect(ox + 5, cy - 0.75, tw - 10, 1.5);
    sctx.beginPath();
    sctx.moveTo(ox + 0.5, cy - 4.2);
    sctx.lineTo(ox + 6.5, cy);
    sctx.lineTo(ox + 0.5, cy + 4.2);
    sctx.closePath();
    sctx.fill();
    sctx.beginPath();
    sctx.moveTo(ox + tw - 0.5, cy - 4.2);
    sctx.lineTo(ox + tw - 6.5, cy);
    sctx.lineTo(ox + tw - 0.5, cy + 4.2);
    sctx.closePath();
    sctx.fill();

    // Invalidate cached truncated names when cell width changes
    for (const b of boards.values()) {
      b.cachedNameW = 0;
    }
  }

  // ==========================================================================
  // Offline QR Rendering
  // ==========================================================================
  function renderOfflineQr(url) {
    if (!url || url === lastRenderedQrUrl) return;
    lastRenderedQrUrl = url;
    joinUrlText.textContent = url;
    if (typeof window.qrcode !== 'function') return;
    try {
      const qr = window.qrcode(0, 'M');
      qr.addData(url);
      qr.make();
      const count = qr.getModuleCount();
      const size = qrCanvas.width;
      const qctx = qrCanvas.getContext('2d');
      qctx.fillStyle = '#ffffff';
      qctx.fillRect(0, 0, size, size);
      const quiet = 2;
      const cell = size / (count + quiet * 2);
      qctx.fillStyle = '#05070e';
      for (let r = 0; r < count; r += 1) {
        for (let c = 0; c < count; c += 1) {
          if (qr.isDark(r, c)) {
            const x = Math.floor((c + quiet) * cell);
            const y = Math.floor((r + quiet) * cell);
            qctx.fillRect(x, y, Math.ceil((c + quiet + 1) * cell) - x, Math.ceil((r + quiet + 1) * cell) - y);
          }
        }
      }
    } catch (_) {}
  }

  // ==========================================================================
  // Board Model & Wall-Clock-Anchored Telemetry Ingestion
  // ==========================================================================
  function getOrCreateBoard(data) {
    const nowPerf = performance.now();
    let b = boards.get(data.playerId);
    if (!b) {
      const stg = data.stage || 4;
      const seed = data.seed || 1;
      const initTime = typeof data.songTime === 'number' ? data.songTime : 0;
      const map = beatmaps.get(stg);
      b = {
        playerId: data.playerId,
        nickname: data.nickname || 'Player',
        team: data.team || '',
        cachedName: '',
        cachedNameW: 0,
        stage: stg,
        seed,
        stripeOffsets: map ? buildSeededOffsetsForMap(map, seed, getApproachTime(stg)) : null,
        anchorSongTime: initTime,
        anchorPerf: nowPerf,
        renderTime: initTime,
        speed: data.speed || 1.0,
        lanes: data.lanes || 0,
        laneFlash: [0, 0, 0, 0],
        beatPulse: 0,
        leadPulse: 0,
        score: data.score || 0,
        displayScore: data.score || 0,
        combo: data.combo || 0,
        maxCombo: data.maxCombo || data.combo || 0,
        lives: typeof data.lives === 'number' ? data.lives : 3,
        progress: data.progress || 0,
        status: data.status || 'playing',
        hitSet: new Set(Array.isArray(data.hitNotes) ? data.hitNotes : []),
        activeHolds: new Map(),
        firstNoteIdx: 0,
        eliminationSeq: data.eliminationSeq || 0,
        eliminatedAt: data.eliminatedAt || null,
        damageFlash: 0,
        shakeTimer: 0,
        missBlink: null, // { lane, life, maxLife }
        // Smooth layout lerp box
        curX: null, curY: null, curW: null, curH: null,
        lastBox: null,
        lastUpdateAt: nowPerf
      };
      boards.set(data.playerId, b);
    } else {
      if (data.nickname && data.nickname !== b.nickname) {
        b.nickname = data.nickname;
        b.cachedNameW = 0;
      }
      if (typeof data.team === 'string' && data.team !== b.team) {
        b.team = data.team;
        b.cachedNameW = 0;
      }
      b.lastUpdateAt = nowPerf;
    }
    return b;
  }

  function showKoBanner(kind, kicker, main, sub, durationMs = 3400) {
    koBanner.classList.remove('hidden', 'kind-ko', 'kind-showdown', 'kind-fire');
    void koBanner.offsetWidth;
    koBanner.classList.add(kind);
    koKicker.textContent = kicker;
    koMain.textContent = main;
    koSub.textContent = sub;
    if (koTimer) clearTimeout(koTimer);
    koTimer = setTimeout(() => {
      koBanner.classList.add('hidden');
    }, durationMs);
  }

  function runSyncedCountdownVisual() {
    const steps = [
      { txt: '3', go: false, ms: 460 },
      { txt: '2', go: false, ms: 460 },
      { txt: '1', go: false, ms: 460 },
      { txt: 'GO!', go: true, ms: 340 }
    ];
    syncCountdown.classList.remove('hidden');
    musicArmedForRound = true;
    musicPlayingRound = false;
    let delay = 0;
    steps.forEach((step) => {
      setTimeout(() => {
        syncCountdownNum.textContent = step.txt;
        syncCountdownNum.classList.toggle('go', step.go);
        syncCountdownNum.style.animation = 'none';
        void syncCountdownNum.offsetWidth;
        syncCountdownNum.style.animation = '';
        playArenaSfx(step.go ? 'go' : 'tick');
      }, delay);
      delay += step.ms;
    });
    setTimeout(() => {
      syncCountdown.classList.add('hidden');
    }, delay);
  }

  function isBoardAlive(b) {
    return b.status === 'playing' || b.status === 'paused' || b.status === 'cleared';
  }

  function getSortedBoards() {
    const arr = Array.from(boards.values());
    arr.sort((a, b) => {
      const aAlive = isBoardAlive(a) ? 1 : 0;
      const bAlive = isBoardAlive(b) ? 1 : 0;
      if (aAlive !== bAlive) return bAlive - aAlive;
      if (b.score !== a.score) return b.score - a.score;
      if (b.combo !== a.combo) return b.combo - a.combo;
      return a.nickname.localeCompare(b.nickname);
    });
    return arr;
  }

  function checkShowdownAndChampion() {
    const list = getSortedBoards();
    const total = list.length;
    if (total === 0) return;
    const aliveList = list.filter(isBoardAlive);
    const alive = aliveList.length;

    if (total >= 3 && alive === 2 && !showdownAnnounced) {
      showdownAnnounced = true;
      playArenaSfx('showdown');
      showKoBanner(
        'kind-showdown',
        '⚔️ FINAL 2 SHOWDOWN!',
        `${aliveList[0].nickname}  vs  ${aliveList[1].nickname}`,
        'LAST ONE STANDING WINS!',
        4200
      );
    }

    if (total >= 2 && alive === 1 && !championAnnounced) {
      championAnnounced = true;
      const winner = aliveList[0];
      stopProjectorMusic();
      playArenaSfx('champion');
      spawnConfettiBurst(170);

      champName.textContent = winner.team ? `${winner.nickname} [${winner.team}]` : winner.nickname;
      champMeta.textContent = `${winner.score.toLocaleString()} pts · ${winner.maxCombo}x max combo`;

      const eliminatedDesc = list
        .filter((b) => b.playerId !== winner.playerId)
        .sort((a, b) => (b.eliminationSeq - a.eliminationSeq) || (b.score - a.score));
      const podium = [winner, ...eliminatedDesc].slice(0, 3);
      champPodium.textContent = '';
      podium.forEach((p, idx) => {
        const row = document.createElement('div');
        row.className = `podium-row${idx === 0 ? ' r1' : ''}`;
        const left = document.createElement('span');
        left.textContent = `#${idx + 1}  ${p.nickname}${p.team ? ` [${p.team}]` : ''}`;
        const right = document.createElement('span');
        right.className = 'tabular';
        right.textContent = `${p.score.toLocaleString()} pts`;
        row.appendChild(left);
        row.appendChild(right);
        champPodium.appendChild(row);
      });

      championOverlay.classList.remove('hidden');
    }
  }

  let lastHeaderSig = '';
  let lastKoSig = '';
  let koStripVisible = false;

  function renderKoStrip(eliminatedList, totalCount) {
    const show = eliminatedList.length > 0 && eliminatedList.length < totalCount;
    if (show !== koStripVisible) {
      koStripVisible = show;
      koStrip.classList.toggle('hidden', !show);
      resizeArenaCanvas();
    }
    if (!show) {
      lastKoSig = '';
      return;
    }

    const sortedKo = [...eliminatedList].sort((a, b) => (b.eliminationSeq - a.eliminationSeq) || (b.score - a.score));
    const sig = sortedKo.map((p) => `${p.playerId}:${p.score}:${p.eliminationSeq}`).join('|');
    if (sig === lastKoSig) return;
    lastKoSig = sig;

    koStripList.textContent = '';
    const frag = document.createDocumentFragment();
    for (const p of sortedKo) {
      const chip = document.createElement('div');
      chip.className = 'ko-chip';
      const rankOut = totalCount - Math.max(0, (p.eliminationSeq || 1) - 1);
      const rSpan = document.createElement('span');
      rSpan.className = 'ko-rank';
      rSpan.textContent = `#${Math.max(2, rankOut)}`;
      const nSpan = document.createElement('span');
      nSpan.textContent = p.team ? `${p.nickname} [${p.team}]` : p.nickname;
      const sSpan = document.createElement('span');
      sSpan.className = 'ko-score';
      sSpan.textContent = p.score.toLocaleString();
      chip.appendChild(rSpan);
      chip.appendChild(nSpan);
      chip.appendChild(sSpan);
      frag.appendChild(chip);
    }
    koStripList.appendChild(frag);
  }

  function updateHeaderAndLeadTelemetry(sorted) {
    const total = sorted.length;
    const aliveList = sorted.filter(isBoardAlive);
    const alive = aliveList.length;
    const top = aliveList[0] || sorted[0] || null;

    if (top && top.score > 0 && top.playerId !== currentBarajLeaderId) {
      const hadLeader = currentBarajLeaderId !== null && (performance.now() - roundStartedAtPerf > 1500);
      currentBarajLeaderId = top.playerId;
      top.leadPulse = 1.0;
      if (hadLeader && alive >= 2) {
        showKoBanner('kind-showdown', '👑 NEW #1!', `${top.nickname}${top.team ? ` [${top.team}]` : ''}`, `${top.score.toLocaleString()} pts`, 2200);
      }
    }

    const sig = top ? `${alive}|${total}|${top.playerId}|${top.score}|${top.combo}|${top.team}` : '0|0';
    if (sig !== lastHeaderSig) {
      lastHeaderSig = sig;
      emptyArena.classList.toggle('hidden', total > 0);

      aliveCounter.textContent = `${alive} / ${total} ALIVE`;
      aliveCounter.classList.remove('final-few', 'showdown');
      if (total >= 3 && alive === 2) {
        aliveCounter.classList.add('showdown');
      } else if (total >= 2 && alive <= 3 && alive > 0) {
        aliveCounter.classList.add('final-few');
      }

      if (alive > MAX_VISIBLE_BOARDS) {
        overflowPill.textContent = `+${alive - MAX_VISIBLE_BOARDS} more`;
        overflowPill.classList.remove('hidden');
      } else {
        overflowPill.classList.add('hidden');
      }

      if (top) {
        leaderSpotlight.classList.remove('hidden');
        leaderName.textContent = top.nickname;
        if (top.team) {
          leaderTeam.textContent = top.team;
          leaderTeam.classList.remove('hidden');
        } else {
          leaderTeam.classList.add('hidden');
        }
        leaderScore.textContent = `${top.score.toLocaleString()} pts`;
        leaderCombo.textContent = `${top.combo}x`;
      } else {
        leaderSpotlight.classList.add('hidden');
      }
    }
  }

  function updateBoardAnchorTime(b, incomingSongTime, forceSnap = false) {
    if (typeof incomingSongTime !== 'number') return;
    const nowPerf = performance.now();
    b.anchorSongTime = incomingSongTime;
    b.anchorPerf = nowPerf;
    if (forceSnap || Math.abs(incomingSongTime - b.renderTime) > 0.35) {
      b.renderTime = incomingSongTime;
    }
  }

  function handleBarajSync(msg) {
    const b = getOrCreateBoard(msg);
    const stageChanged = b.stage !== msg.stage;
    b.stage = msg.stage || 4;
    if (stageChanged) {
      b.hitSet.clear();
      b.activeHolds.clear();
      b.firstNoteIdx = 0;
      const map = beatmaps.get(b.stage);
      b.stripeOffsets = map ? buildSeededOffsetsForMap(map, b.seed, getApproachTime(b.stage)) : null;
    }
    b.speed = msg.speed || 1.0;
    updateBoardAnchorTime(b, msg.songTime, stageChanged);
    b.lanes = msg.lanes || 0;
    b.score = typeof msg.score === 'number' ? msg.score : b.score;
    b.combo = typeof msg.combo === 'number' ? msg.combo : b.combo;
    if (b.combo > b.maxCombo) b.maxCombo = b.combo;
    b.lives = typeof msg.lives === 'number' ? msg.lives : b.lives;
    b.progress = typeof msg.progress === 'number' ? msg.progress : b.progress;
    if (msg.status) b.status = msg.status;
  }

  function handleBarajEvent(msg) {
    const b = getOrCreateBoard(msg);
    const action = msg.action;
    const prevStage = b.stage;
    b.stage = msg.stage || b.stage;
    b.speed = msg.speed || b.speed;
    if (typeof msg.songTime === 'number') {
      updateBoardAnchorTime(b, msg.songTime, action === 'start' || b.stage !== prevStage);
    }
    if (typeof msg.score === 'number') b.score = msg.score;
    if (typeof msg.combo === 'number') {
      b.combo = msg.combo;
      if (b.combo > b.maxCombo) b.maxCombo = b.combo;
    }
    if (typeof msg.lives === 'number') b.lives = msg.lives;
    if (msg.status) b.status = msg.status;
    if (typeof msg.eliminationSeq === 'number') b.eliminationSeq = msg.eliminationSeq;

    const lane = Math.min(3, Math.max(0, msg.lane || 0));

    if (action === 'start') {
      b.seed = msg.seed || b.seed || 1;
      const map = beatmaps.get(b.stage);
      b.stripeOffsets = map ? buildSeededOffsetsForMap(map, b.seed, getApproachTime(b.stage)) : null;
      b.hitSet.clear();
      b.activeHolds.clear();
      b.firstNoteIdx = 0;
      b.status = 'playing';
      b.lives = 3;
      b.score = 0;
      b.displayScore = 0;
      b.damageFlash = 0;
      b.shakeTimer = 0;
      b.missBlink = null;
      b.eliminationSeq = 0;
      championAnnounced = false;
      championOverlay.classList.add('hidden');
    } else if (action === 'hit' || action === 'hold_start') {
      if (msg.noteIndex >= 0) b.hitSet.add(msg.noteIndex);
      if (action === 'hold_start' && msg.noteIndex >= 0) {
        b.activeHolds.set(lane, msg.noteIndex);
      }
      b.laneFlash[lane] = 1.0;
      b.beatPulse = Math.max(b.beatPulse, msg.tier === 'perfect' ? 1.0 : 0.65);

      const tierColor = msg.tier === 'perfect' ? '#ffd166' : msg.tier === 'aproape' ? '#00f5d4' : '#dbe4ff';
      const tierTxt = msg.tier === 'perfect' ? 'PERFECT' : msg.tier === 'aproape' ? 'APROAPE' : 'MEH';

      if (b.lastBox) {
        const bx = b.lastBox.x;
        const by = b.lastBox.y;
        const bw = b.lastBox.w;
        const laneW = bw / 4;
        const cx = bx + lane * laneW + laneW * 0.5;
        const cy = by + cachedHeaderH + cachedBeatLineRelY;
        const fontSize = Math.max(10, Math.min(14, Math.round(bw * 0.052)));

        addRipple(cx, cy, tierColor, laneW * (msg.tier === 'perfect' ? 0.62 : 0.48));
        addFloatText(cx, cy - 14, tierTxt, tierColor, fontSize, 0.42);
        if (action === 'hit') {
          const offset = (b.stripeOffsets && msg.noteIndex >= 0 && msg.noteIndex < b.stripeOffsets.length)
            ? b.stripeOffsets[msg.noteIndex]
            : 0.5;
          addHitAnim(bx + lane * laneW + cachedPadX, cy - cachedTileH * offset, cachedTileW, cachedTileH, tierColor);
        }
        if (msg.tier !== 'meh') {
          spawnBoardSparks(cx, cy, tierColor, msg.tier === 'perfect' ? 6 : 3);
        }
      }

      if (b.combo >= 50 && b.combo % 50 === 0) {
        showKoBanner('kind-fire', `🔥 ${b.combo}x ON FIRE!`, `${b.nickname}${b.team ? ` [${b.team}]` : ''}`, `${b.score.toLocaleString()} pts`, 2600);
      }
    } else if (action === 'hold_end') {
      b.activeHolds.delete(lane);
      b.laneFlash[lane] = 1.0;
      b.beatPulse = 1.0;
      if (b.lastBox) {
        const laneW = b.lastBox.w / 4;
        const cx = b.lastBox.x + lane * laneW + laneW * 0.5;
        const cy = b.lastBox.y + cachedHeaderH + cachedBeatLineRelY;
        addRipple(cx, cy, '#ffd166', laneW * 0.64);
        addFloatText(cx, cy - 16, 'HOLD!', '#ffd166', Math.max(11, Math.round(b.lastBox.w * 0.055)), 0.45);
        spawnBoardSparks(cx, cy, '#ffd166', 6);
      }
    } else if (action === 'miss' || action === 'empty') {
      b.missBlink = { lane, life: 0.36, maxLife: 0.36 };
      if (b.lastBox) {
        const laneW = b.lastBox.w / 4;
        const cx = b.lastBox.x + lane * laneW + laneW * 0.5;
        const cy = b.lastBox.y + cachedHeaderH + cachedBeatLineRelY;
        addMissRing(cx, cy, laneW * 0.55);
      }
    } else if (action === 'life_lost') {
      b.damageFlash = 1.0;
      b.shakeTimer = 0.24;
      if (b.lastBox) {
        const laneW = b.lastBox.w / 4;
        const cx = b.lastBox.x + lane * laneW + laneW * 0.5;
        const cy = b.lastBox.y + cachedHeaderH + cachedBeatLineRelY;
        addFloatText(cx, cy - 18, '-1 ♥', '#ff3b5c', Math.max(12, Math.round(b.lastBox.w * 0.06)), 0.58);
      }
    } else if (action === 'eliminated') {
      b.status = 'eliminated';
      b.lives = 0;
      b.activeHolds.clear();
      b.damageFlash = 1.0;
      b.shakeTimer = 0.3;
      const rankOut = (msg.aliveCount || 0) + 1;
      playArenaSfx('ko');
      showKoBanner(
        'kind-ko',
        `💀 OUT #${rankOut}`,
        `${b.nickname}${b.team ? ` [${b.team}]` : ''}`,
        `${b.score.toLocaleString()} pts`,
        3200
      );
      checkShowdownAndChampion();
    } else if (action === 'pause') {
      b.status = 'paused';
      b.lanes = 0;
      if (typeof msg.songTime === 'number') {
        updateBoardAnchorTime(b, msg.songTime, true);
      }
    } else if (action === 'resume') {
      b.status = 'playing';
      if (typeof msg.songTime === 'number') {
        updateBoardAnchorTime(b, msg.songTime, true);
      }
    } else if (action === 'stage_clear') {
      b.status = 'cleared';
      b.progress = 1;
      if (b.lastBox) {
        addFloatText(b.lastBox.x + b.lastBox.w * 0.5, b.lastBox.y + cachedHeaderH + cachedPlayH * 0.45, 'STAGE CLEAR!', '#38ef7d', 14, 0.9);
      }
    }
  }

  // ==========================================================================
  // 60fps Single-Canvas Multi-Board Renderer (Phone-Parity + Zero Clip)
  // ==========================================================================
  function computeGridLayout(count) {
    let cols = 1;
    let rows = 1;
    if (count <= 2) { cols = Math.max(1, count); rows = 1; }
    else if (count <= 4) { cols = count; rows = 1; }
    else if (count <= 6) { cols = 3; rows = 2; }
    else if (count <= 8) { cols = 4; rows = 2; }
    else if (count <= 10) { cols = 5; rows = 2; }
    else { cols = 6; rows = 2; }
    return { cols, rows };
  }

  function strokeRoundedRect(x, y, w, h, r, strokeCol, lineW) {
    drawRoundedRectPath(ctx, x, y, w, h, r);
    ctx.strokeStyle = strokeCol;
    ctx.lineWidth = lineW;
    ctx.stroke();
  }

  function drawSingleBoard(b, rankIndex, x, y, w, h, nowSec) {
    const isElim = b.status === 'eliminated';
    const isAlive = !isElim;
    const isLeader = rankIndex === 0 && isAlive && b.score > 0;
    const mult = getComboMult(b.combo);
    const isLastLife = isAlive && b.lives === 1;

    let ox = x;
    let oy = y;
    if (b.shakeTimer > 0) {
      const mag = (b.shakeTimer / 0.25) * 5.5;
      ox += (Math.random() - 0.5) * mag * 2;
      oy += (Math.random() - 0.5) * mag * 1.4;
    }
    b.lastBox = { x: ox, y: oy, w, h };

    const headerH = Math.max(32, Math.round((cachedHeaderH / Math.max(1, spriteCacheH)) * h));
    const footerH = Math.max(30, Math.round((cachedFooterH / Math.max(1, spriteCacheH)) * h));
    const playY = oy + headerH;
    const playH = Math.max(40, h - headerH - footerH);
    const playBottom = playY + playH;
    const laneW = w / 4;
    const beatRelY = Math.round(playH * 0.80);
    const beatLineY = playY + beatRelY;
    const scaleX = w / Math.max(1, spriteCacheW);
    const scaleY = playH / Math.max(1, cachedPlayH);

    // 1. Blit pre-rendered static 4-lane obsidian playfield + Beat Line
    ctx.drawImage(playfieldSprite, ox, playY, w, playH);

    // 2. Silky pre-cached vertical neon lane flashes + Beat Line hit pulse
    const flashH = Math.round(cachedFlashH * scaleY);
    for (let l = 0; l < 4; l += 1) {
      const pressed = ((b.lanes >> l) & 1) === 1;
      const flashAlpha = pressed ? 0.92 : b.laneFlash[l];
      if (isAlive && flashAlpha > 0.02) {
        ctx.globalAlpha = flashAlpha;
        ctx.drawImage(laneFlashSprites[l], ox + l * laneW, playBottom - flashH, laneW, flashH);
      }
    }
    if (b.beatPulse > 0.04) {
      ctx.globalAlpha = 0.14 + b.beatPulse * 0.28;
      ctx.fillStyle = '#00f5d4';
      ctx.fillRect(ox, beatLineY - 5, w, 10);
    }
    ctx.globalAlpha = 1;

    // 3. Scrolling Phone-Parity Beatmap Tiles (Seeded stripeOffset + Accuracy Zones + Cached Sprites)
    const map = beatmaps.get(b.stage);
    if (map && Array.isArray(map.notes)) {
      const notes = map.notes;
      const approach = getApproachTime(b.stage);
      const pxPerSec = beatRelY / approach;
      const padX = cachedPadX * scaleX;
      const tileW = cachedTileW * scaleX;
      const tileH = cachedTileH * scaleY;
      const spriteDrawW = (cachedTileW + TILE_SPRITE_PAD * 2) * scaleX;
      const spriteDrawH = (cachedTileH + TILE_SPRITE_PAD * 2) * scaleY;
      const padDrawX = TILE_SPRITE_PAD * scaleX;
      const padDrawY = TILE_SPRITE_PAD * scaleY;
      const stripeDrawW = (cachedTileW + STRIPE_PAD_X * 2) * scaleX;
      const stripeDrawH = (cachedStripeHalfH * 2) * scaleY;
      const stripePadDrawX = STRIPE_PAD_X * scaleX;
      const stripeHalfDrawH = cachedStripeHalfH * scaleY;
      const offsets = b.stripeOffsets;

      while (b.firstNoteIdx < notes.length) {
        const fn = notes[b.firstNoteIdx];
        const isHoldingFirst = fn.hold > 0 && b.activeHolds.get(fn.lane) === b.firstNoteIdx;
        if (b.hitSet.has(b.firstNoteIdx) && !isHoldingFirst) {
          b.firstNoteIdx += 1;
          continue;
        }
        const fOff = offsets ? offsets[b.firstNoteIdx] : 0.5;
        const fHeadTop = beatLineY - (fn.time - b.renderTime) * pxPerSec - tileH * fOff;
        if (fHeadTop > playBottom + 14 && !isHoldingFirst) {
          b.firstNoteIdx += 1;
          continue;
        }
        break;
      }

      for (let i = b.firstNoteIdx; i < notes.length; i += 1) {
        const n = notes[i];
        const isHolding = n.hold > 0 && b.activeHolds.get(n.lane) === i;
        if (b.hitSet.has(i) && !isHolding) continue;

        const off = offsets ? offsets[i] : 0.5;
        const stripeY = beatLineY - (n.time - b.renderTime) * pxPerSec;
        const headTop = stripeY - tileH * off;
        const headBottom = headTop + tileH;
        const holdPx = (n.hold || 0) * pxPerSec;
        const topY = headTop - holdPx;

        if (headBottom < playY - 6) {
          if (headBottom < playY - tileH - 24) break;
          continue;
        }
        if (topY > playBottom + 6) continue;

        const tx = ox + n.lane * laneW + padX;
        const lCol = LANE_COLORS[n.lane];

        if (n.hold > 0) {
          // Lane-distinct narrow glowing hold ribbon + upward chevrons + bright release cap
          const beamW = Math.max(8, Math.round(tileW * 0.48));
          const beamX = tx + (tileW - beamW) * 0.5;
          const beamCx = tx + tileW * 0.5;
          const drawBottom = isHolding ? Math.min(headBottom, beatLineY) : (headTop + 4);
          const clampedTop = Math.max(playY, topY);
          const clampedBottom = Math.min(playBottom, drawBottom);
          const pH = clampedBottom - clampedTop;
          if (pH > 2) {
            ctx.fillStyle = isHolding ? `${lCol}aa` : `${lCol}44`;
            ctx.fillRect(beamX, clampedTop, beamW, pH);
            ctx.fillStyle = isHolding ? '#ffffff' : lCol;
            ctx.fillRect(beamX, clampedTop, 1.5, pH);
            ctx.fillRect(beamX + beamW - 1.5, clampedTop, 1.5, pH);
            ctx.fillStyle = isHolding ? '#ffffff' : 'rgba(255, 255, 255, 0.72)';
            ctx.fillRect(beamCx - 1.5, clampedTop + 2, 3, Math.max(2, pH - 4));

            // Stacked upward chevrons along narrow ribbon
            const chevStart = clampedBottom - 8;
            const chevEnd = clampedTop + 10;
            if (chevStart >= chevEnd) {
              const chW = Math.max(3, Math.round(beamW * 0.28));
              ctx.beginPath();
              for (let cy = chevStart; cy >= chevEnd; cy -= 18) {
                ctx.moveTo(beamCx - chW, cy + 3);
                ctx.lineTo(beamCx, cy - 2);
                ctx.lineTo(beamCx + chW, cy + 3);
              }
              ctx.strokeStyle = '#ffffff';
              ctx.lineWidth = 1.6;
              ctx.stroke();
            }

            // Bright top release cap pill with white core when visible
            if (topY >= playY - 2 && topY <= playBottom) {
              const capW = Math.min(tileW - 2, Math.round(beamW * 1.3));
              const capX = beamCx - capW * 0.5;
              ctx.fillStyle = isHolding ? '#ffffff' : lCol;
              ctx.fillRect(capX, clampedTop, capW, 6);
              ctx.fillStyle = '#ffffff';
              ctx.fillRect(capX + 2.5, clampedTop + 1.8, Math.max(2, capW - 5), 2.4);
            }
          }
          if (isHolding) {
            ctx.fillStyle = `${lCol}66`;
            ctx.fillRect(tx - 3, beatLineY - 7, tileW + 6, 14);
            ctx.fillStyle = lCol;
            ctx.fillRect(tx - 1, beatLineY - 4, tileW + 2, 8);
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(tx + 2, beatLineY - 1.5, tileW - 4, 3);
            continue;
          }
        }

        // Draw phone-parity rounded tile + accuracy-zone/gold-stripe sprite
        if (headTop >= playY - 2 && headBottom <= playBottom + 2) {
          const baseSprite = n.hold > 0 ? holdHeadSprites[n.lane] : (n.tag === 'clap' ? clapTileSprite : tileSprites[n.lane]);
          ctx.drawImage(baseSprite, tx - padDrawX, headTop - padDrawY, spriteDrawW, spriteDrawH);
          if (stripeY - stripeHalfDrawH >= playY - 2 && stripeY + stripeHalfDrawH <= playBottom + 2) {
            ctx.drawImage(stripeZoneSprite, tx - stripePadDrawX, stripeY - stripeHalfDrawH, stripeDrawW, stripeDrawH);
          } else if (stripeY >= playY && stripeY <= playBottom) {
            ctx.fillStyle = '#ffd166';
            ctx.fillRect(tx + 1, stripeY - 2, tileW - 2, 4);
          }
        } else if (headBottom > playY && headTop < playBottom) {
          const cy1 = Math.max(playY, headTop);
          const cy2 = Math.min(playBottom, headBottom);
          const ch = cy2 - cy1;
          if (ch > 2) {
            ctx.fillStyle = n.tag === 'clap' ? '#24183d' : '#151d36';
            ctx.fillRect(tx, cy1, tileW, ch);
            ctx.strokeStyle = n.tag === 'clap' ? '#ff2e93' : lCol;
            ctx.lineWidth = 1.4;
            ctx.strokeRect(tx + 0.5, cy1 + 0.5, tileW - 1, ch - 1);
            if (stripeY - 2 >= playY && stripeY + 2 <= playBottom) {
              ctx.fillStyle = '#ffd166';
              ctx.fillRect(tx + 1, stripeY - 2, tileW - 2, 4);
            }
          }
        }
      }
    }

    // 4. 4-Blink Miss Cue (same as phone!)
    if (b.missBlink) {
      const blinkPhase = (1 - b.missBlink.life / b.missBlink.maxLife) * 4;
      if (Math.floor(blinkPhase * 2) % 2 === 0) {
        ctx.globalAlpha = 0.52;
        ctx.fillStyle = '#ff3b5c';
        ctx.fillRect(ox + b.missBlink.lane * laneW + cachedPadX * scaleX, beatLineY - cachedTileH * 0.5 * scaleY, cachedTileW * scaleX, cachedTileH * scaleY);
        ctx.globalAlpha = 1;
      }
    }

    // 5. Red Damage Flash + 1-LIFE Danger Pill + Paused Freeze Veil
    if (b.damageFlash > 0.02) {
      ctx.fillStyle = `rgba(255, 59, 92, ${(b.damageFlash * 0.42).toFixed(3)})`;
      ctx.fillRect(ox, playY, w, playH);
    }
    if (b.status === 'paused') {
      ctx.fillStyle = 'rgba(5, 7, 14, 0.56)';
      ctx.fillRect(ox, playY, w, playH);
      const pillW = Math.min(w - 16, 108);
      const pillH = 28;
      const px = ox + (w - pillW) * 0.5;
      const py = playY + (playH - pillH) * 0.5;
      ctx.fillStyle = 'rgba(14, 19, 32, 0.94)';
      drawRoundedRectPath(ctx, px, py, pillW, pillH, 9);
      ctx.fill();
      strokeRoundedRect(px, py, pillW, pillH, 9, '#ffd166', 1.6);
      ctx.fillStyle = '#ffd166';
      ctx.font = '900 12px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('⏸ PAUSED', ox + w * 0.5, py + pillH * 0.5 + 0.5);
    } else if (isLastLife || (isAlive && b.speed > 1.001)) {
      const isOd = b.speed > 1.001;
      const blink = 0.68 + 0.32 * Math.sin(nowSec * 9);
      ctx.globalAlpha = blink;
      const pillW = isOd ? 96 : 64;
      ctx.fillStyle = isOd ? 'rgba(255, 46, 147, 0.92)' : 'rgba(255, 59, 92, 0.9)';
      ctx.fillRect(ox + w * 0.5 - pillW * 0.5, playY + 6, pillW, 18);
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 10px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(isOd ? `⚡ ${b.speed.toFixed(1)}x · 1 LIFE` : '⚠ 1 LIFE', ox + w * 0.5, playY + 15.5);
      ctx.globalAlpha = 1;
    }

    // 6. Top Header Strip (painted cleanly over playfield edge — zero ctx.clip needed!)
    ctx.fillStyle = isLeader ? '#1d1924' : '#111728';
    ctx.fillRect(ox, oy, w, headerH);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.fillRect(ox, oy + headerH - 1, w, 1);

    const pad = 8;
    const rankStr = isLeader ? '👑#1' : `#${rankIndex + 1}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = '900 12px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.fillStyle = isLeader ? '#ffd166' : (rankIndex === 1 ? '#d4deef' : rankIndex === 2 ? '#e09f67' : '#8b98ba');
    ctx.fillText(rankStr, ox + pad, oy + headerH * 0.5);

    const nameOffset = isLeader ? 42 : 30;
    const heartsWidth = 54;
    const maxNameW = Math.max(40, w - nameOffset - heartsWidth - pad * 2);
    ctx.font = '800 13px -apple-system, BlinkMacSystemFont, sans-serif';
    if (Math.abs(b.cachedNameW - maxNameW) > 4) {
      let dispName = b.team ? `${b.nickname} · ${b.team}` : b.nickname;
      while (dispName.length > 3 && ctx.measureText(dispName).width > maxNameW) {
        dispName = `${dispName.slice(0, -2)}…`;
      }
      b.cachedName = dispName;
      b.cachedNameW = maxNameW;
    }
    ctx.fillStyle = '#ffffff';
    ctx.fillText(b.cachedName, ox + nameOffset, oy + headerH * 0.5);

    for (let hi = 0; hi < 3; hi += 1) {
      const hx = ox + w - pad - (2 - hi) * 16 - 16;
      const hy = oy + headerH * 0.5 - 10;
      ctx.drawImage(hi < b.lives ? heartFilledSprite : heartEmptySprite, hx, hy, 20, 20);
    }

    // 7. Bottom Footer Strip (Smooth rolled-up Score, Combo + Multiplier, Progress Bar)
    const fy = oy + h - footerH;
    ctx.fillStyle = '#111728';
    ctx.fillRect(ox, fy, w, footerH);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.fillRect(ox, fy, w, 1);

    ctx.fillStyle = mult >= 3 ? '#ff2e93' : '#00f5d4';
    ctx.fillRect(ox, fy, Math.max(0, Math.min(1, b.progress)) * w, 3);

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = '900 16px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.fillStyle = isLeader ? '#ffd166' : '#ffffff';
    ctx.fillText(Math.round(b.displayScore).toLocaleString(), ox + pad, fy + footerH * 0.56);

    ctx.textAlign = 'right';
    ctx.font = '900 13px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.fillStyle = mult >= 3 ? '#ff5db1' : mult >= 2 ? '#ffd166' : '#00f5d4';
    ctx.fillText(mult > 1 ? `${b.combo}x (${mult}x)` : `${b.combo}x`, ox + w - pad, fy + footerH * 0.56);

    // 8. Outer Dynamic Status Frame
    let borderCol = 'rgba(255, 255, 255, 0.14)';
    let borderW = 1.5;
    if (isLastLife) {
      const pulse = 0.55 + 0.45 * Math.sin(nowSec * 10);
      borderCol = `rgba(255, 59, 92, ${pulse.toFixed(2)})`;
      borderW = 3;
    } else if (mult >= 3) {
      borderCol = '#ff2e93';
      borderW = 2.8;
    } else if (isLeader || b.leadPulse > 0.1) {
      borderCol = '#ffd166';
      borderW = b.leadPulse > 0.1 ? 3.5 : 2.8;
    } else if (mult >= 2) {
      borderCol = 'rgba(0, 245, 212, 0.65)';
      borderW = 2;
    }
    strokeRoundedRect(ox + 0.75, oy + 0.75, w - 1.5, h - 1.5, 10, borderCol, borderW);
  }

  function computeTargetDpr() {
    if (adaptiveLowDpr) return 1.25;
    return Math.min(window.devicePixelRatio || 1, 2);
  }

  function resizeArenaCanvas() {
    const rect = arenaStage.getBoundingClientRect();
    cssW = Math.max(320, Math.floor(rect.width));
    cssH = Math.max(240, Math.floor(rect.height));
    dpr = computeTargetDpr();
    canvas.width = Math.floor(cssW * dpr);
    canvas.height = Math.floor(cssH * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    buildHeartSprites();
    spriteCacheW = 0; // force sprite rebuild at crisp target DPR
    resizeConfetti();
  }

  function renderFrame(nowPerf) {
    const rawDt = (nowPerf - lastPerf) / 1000;
    lastPerf = nowPerf;
    const dt = Math.min(0.05, Math.max(0, rawDt));
    const nowSec = nowPerf / 1000;

    // Adaptive Retina guard: stay at crisp 2x on M1, only step down if another host drops <42fps
    if (boards.size > 0 && !adaptiveLowDpr && dpr > 1.25) {
      if (rawDt > 0.024 && rawDt < 0.25) {
        slowFrameStreak += 1;
        if (slowFrameStreak >= 36) {
          adaptiveLowDpr = true;
          slowFrameStreak = 0;
          resizeArenaCanvas();
        }
      } else if (slowFrameStreak > 0) {
        slowFrameStreak -= 1;
      }
    }

    // 1. True Wall-Clock-Anchored 60fps Clock Interpolation (ZERO sawtooth jitter!)
    let maxLiveRenderTime = -999;
    for (const b of boards.values()) {
      if (b.status === 'playing') {
        b.renderTime += dt * b.speed;
        const predictedTime = b.anchorSongTime + ((nowPerf - b.anchorPerf) / 1000) * b.speed;
        const err = predictedTime - b.renderTime;
        if (Math.abs(err) > 0.35) {
          b.renderTime = predictedTime;
        } else if (Math.abs(err) > 0.014) {
          // Gentle critically-damped slew only outside 14ms LAN jitter deadzone
          b.renderTime += err * Math.min(1, dt * 5.5);
        }
        if (b.renderTime > maxLiveRenderTime) maxLiveRenderTime = b.renderTime;
      }

      // Smooth score roll-up
      if (b.displayScore !== b.score) {
        const diff = b.score - b.displayScore;
        if (Math.abs(diff) < 2) b.displayScore = b.score;
        else b.displayScore += diff * Math.min(1, dt * 16);
      }

      for (let l = 0; l < 4; l += 1) {
        if (b.laneFlash[l] > 0) b.laneFlash[l] = Math.max(0, b.laneFlash[l] - dt * 5.2);
      }
      if (b.beatPulse > 0) b.beatPulse = Math.max(0, b.beatPulse - dt * 6.5);
      if (b.leadPulse > 0) b.leadPulse = Math.max(0, b.leadPulse - dt * 1.4);
      if (b.damageFlash > 0) b.damageFlash = Math.max(0, b.damageFlash - dt * 3.2);
      if (b.shakeTimer > 0) b.shakeTimer = Math.max(0, b.shakeTimer - dt);
      if (b.missBlink) {
        b.missBlink.life -= dt;
        if (b.missBlink.life <= 0) b.missBlink = null;
      }
    }

    // Beat-Locked Projector Megalovania Start: fires the exact frame live boards cross songTime >= 0!
    if (musicArmedForRound && !musicPlayingRound && maxLiveRenderTime >= 0) {
      startProjectorMusicAt(maxLiveRenderTime);
    }

    // 2. Update Zero-GC Arcade Juice Pools
    for (let i = sparkCount - 1; i >= 0; i -= 1) {
      const s = sparkPool[i];
      s.life -= dt;
      if (s.life <= 0) {
        sparkCount -= 1;
        if (i < sparkCount) { const tmp = sparkPool[i]; sparkPool[i] = sparkPool[sparkCount]; sparkPool[sparkCount] = tmp; }
      } else {
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.vy += 280 * dt;
      }
    }

    for (let i = rippleCount - 1; i >= 0; i -= 1) {
      const r = ripplePool[i];
      r.life -= dt;
      if (r.life <= 0) {
        rippleCount -= 1;
        if (i < rippleCount) { const tmp = ripplePool[i]; ripplePool[i] = ripplePool[rippleCount]; ripplePool[rippleCount] = tmp; }
      }
    }

    for (let i = hitAnimCount - 1; i >= 0; i -= 1) {
      const a = hitAnimPool[i];
      a.elapsed += dt;
      if (a.elapsed >= a.duration) {
        hitAnimCount -= 1;
        if (i < hitAnimCount) { const tmp = hitAnimPool[i]; hitAnimPool[i] = hitAnimPool[hitAnimCount]; hitAnimPool[hitAnimCount] = tmp; }
      }
    }

    for (let i = floatTextCount - 1; i >= 0; i -= 1) {
      const f = floatTextPool[i];
      f.life -= dt;
      if (f.life <= 0) {
        floatTextCount -= 1;
        if (i < floatTextCount) { const tmp = floatTextPool[i]; floatTextPool[i] = floatTextPool[floatTextCount]; floatTextPool[floatTextCount] = tmp; }
      } else {
        f.y -= 44 * dt;
      }
    }

    for (let i = missRingCount - 1; i >= 0; i -= 1) {
      const r = missRingPool[i];
      r.life -= dt;
      if (r.life <= 0) {
        missRingCount -= 1;
        if (i < missRingCount) { const tmp = missRingPool[i]; missRingPool[i] = missRingPool[missRingCount]; missRingPool[missRingCount] = tmp; }
      }
    }

    // 3. Header Telemetry, KO Graveyard Strip & Beat-Synced Backdrop Pulse
    const sorted = getSortedBoards();
    const aliveBoards = sorted.filter(isBoardAlive);
    const eliminatedBoards = sorted.filter((b) => b.status === 'eliminated');

    updateHeaderAndLeadTelemetry(sorted);
    renderKoStrip(eliminatedBoards, sorted.length);

    const anyPlaying = aliveBoards.some((b) => b.status === 'playing');
    if (anyPlaying) {
      const beatFrac = (nowSec * 2) % 1;
      const pulseBg = Math.max(0, 1 - beatFrac * 3.2);
      ctx.fillStyle = pulseBg > 0.05 ? `rgb(${5 + Math.round(pulseBg * 7)}, ${7 + Math.round(pulseBg * 9)}, ${14 + Math.round(pulseBg * 14)})` : '#05070e';
    } else {
      ctx.fillStyle = '#05070e';
    }
    ctx.fillRect(0, 0, cssW, cssH);

    // 4. Dynamic Survivor Zoom Grid with Smooth Layout Lerp!
    const boardsToRender = aliveBoards.length > 0 ? aliveBoards : sorted;
    if (boardsToRender.length > 0) {
      const visible = boardsToRender.slice(0, MAX_VISIBLE_BOARDS);
      const { cols, rows } = computeGridLayout(visible.length);
      const pad = 14;
      const gap = visible.length >= 9 ? 10 : 14;

      const maxCellW = (cssW - pad * 2 - gap * (cols - 1)) / cols;
      const maxCellH = (cssH - pad * 2 - gap * (rows - 1)) / rows;
      const cellH = Math.floor(maxCellH);
      const cellW = Math.floor(Math.min(maxCellW, visible.length <= 2 ? Math.min(440, cellH * 0.65) : maxCellW));

      ensureCellSprites(cellW, cellH);

      const totalGridW = cellW * cols + gap * (cols - 1);
      const totalGridH = cellH * rows + gap * (rows - 1);
      const startX = Math.floor((cssW - totalGridW) * 0.5);
      const startY = Math.floor((cssH - totalGridH) * 0.5);

      const lerpAlpha = Math.min(1, dt * 11);
      for (let i = 0; i < visible.length; i += 1) {
        const b = visible[i];
        const col = i % cols;
        const row = Math.floor(i / cols);
        const tx = startX + col * (cellW + gap);
        const ty = startY + row * (cellH + gap);

        if (b.curX === null) {
          b.curX = tx; b.curY = ty; b.curW = cellW; b.curH = cellH;
        } else {
          b.curX += (tx - b.curX) * lerpAlpha;
          b.curY += (ty - b.curY) * lerpAlpha;
          b.curW += (cellW - b.curW) * lerpAlpha;
          b.curH += (cellH - b.curH) * lerpAlpha;
          if (Math.abs(tx - b.curX) < 0.5) b.curX = tx;
          if (Math.abs(ty - b.curY) < 0.5) b.curY = ty;
          if (Math.abs(cellW - b.curW) < 0.5) b.curW = cellW;
          if (Math.abs(cellH - b.curH) < 0.5) b.curH = cellH;
        }
        drawSingleBoard(b, i, b.curX, b.curY, b.curW, b.curH, nowSec);
      }
    }

    // 5. Render Zero-GC Arcade Juice Overlays (Hit Anims, Ripples, Sparks, Float Texts, Miss Rings)
    if (hitAnimCount > 0) {
      for (let i = 0; i < hitAnimCount; i += 1) {
        const a = hitAnimPool[i];
        const k = Math.min(1, a.elapsed / a.duration);
        const scale = 1.0 + 0.06 * k;
        const w = a.w * scale;
        const h = a.h * scale;
        ctx.globalAlpha = 0.52 * (1 - k);
        ctx.fillStyle = a.color;
        ctx.fillRect(a.x - (w - a.w) * 0.5, a.y - (h - a.h) * 0.5, w, h);
      }
      ctx.globalAlpha = 1;
    }

    if (rippleCount > 0) {
      for (let i = 0; i < rippleCount; i += 1) {
        const r = ripplePool[i];
        const prog = 1 - r.life / r.maxLife;
        const eased = 1 - (1 - prog) * (1 - prog);
        ctx.globalAlpha = 0.62 * (1 - prog);
        ctx.strokeStyle = r.color;
        ctx.lineWidth = 2.2 * (1 - prog) + 0.8;
        ctx.beginPath();
        ctx.arc(r.x, r.y, 6 + eased * r.maxRadius, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    if (sparkCount > 0) {
      for (let i = 0; i < sparkCount; i += 1) {
        const s = sparkPool[i];
        ctx.globalAlpha = Math.max(0, s.life / s.maxLife);
        ctx.fillStyle = s.color;
        ctx.fillRect(s.x - 1.5, s.y - 1.5, s.size, s.size);
      }
      ctx.globalAlpha = 1;
    }

    if (floatTextCount > 0) {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let i = 0; i < floatTextCount; i += 1) {
        const f = floatTextPool[i];
        ctx.globalAlpha = Math.max(0, Math.min(1, (f.life / f.maxLife) * 1.4));
        ctx.fillStyle = f.color;
        ctx.font = `900 ${f.size}px -apple-system, BlinkMacSystemFont, sans-serif`;
        ctx.fillText(f.text, f.x, f.y);
      }
      ctx.globalAlpha = 1;
    }

    if (missRingCount > 0) {
      ctx.strokeStyle = '#ff3b5c';
      ctx.lineWidth = 3;
      for (let i = 0; i < missRingCount; i += 1) {
        const r = missRingPool[i];
        const prog = 1 - r.life / r.maxLife;
        ctx.globalAlpha = 1 - prog;
        ctx.beginPath();
        ctx.arc(r.x, r.y, 8 + prog * r.maxRadius, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    requestAnimationFrame(renderFrame);
  }

  // ==========================================================================
  // WebSocket Connection & Host Controls
  // ==========================================================================
  function sendWs(obj) {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(obj));
    }
  }

  function applyGameState(gs) {
    if (!gs) return;
    localGameState = {
      timerStatus: gs.timerStatus || 'idle',
      tieBreakerMode: Boolean(gs.tieBreakerMode)
    };
    btnToggleBaraj.textContent = localGameState.tieBreakerMode ? '⚡ Baraj: ON' : '⚡ Baraj: OFF';
    btnToggleBaraj.classList.toggle('active', localGameState.tieBreakerMode);
  }

  function connectWebSocket() {
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    ws = new WebSocket(`${proto}//${window.location.host}`);

    ws.addEventListener('open', () => {
      sendWs({ type: 'join_baraj' });
    });

    ws.addEventListener('message', (event) => {
      let msg;
      try { msg = JSON.parse(event.data); } catch (_) { return; }

      if (msg.type === 'baraj_welcome') {
        if (msg.info && msg.info.joinUrl) renderOfflineQr(msg.info.joinUrl);
        if (msg.gameState) applyGameState(msg.gameState);
        if (msg.config) {
          liveConfig = msg.config;
          spriteCacheW = 0;
        }
        if (msg.arena && Array.isArray(msg.arena.boards)) {
          boards.clear();
          msg.arena.boards.forEach((b) => getOrCreateBoard(b));
        }
      } else if (msg.type === 'baraj_sync') {
        handleBarajSync(msg);
      } else if (msg.type === 'baraj_event') {
        handleBarajEvent(msg);
      } else if (msg.type === 'baraj_reset') {
        boards.clear();
        resetPools();
        showdownAnnounced = false;
        championAnnounced = false;
        currentBarajLeaderId = null;
        stopProjectorMusic();
        championOverlay.classList.add('hidden');
      } else if (msg.type === 'baraj_sync_start') {
        boards.clear();
        resetPools();
        showdownAnnounced = false;
        championAnnounced = false;
        currentBarajLeaderId = null;
        roundStartedAtPerf = performance.now();
        stopProjectorMusic();
        championOverlay.classList.add('hidden');
        runSyncedCountdownVisual();
      } else if (msg.type === 'game_state' || msg.type === 'timer_sync') {
        applyGameState(msg.gameState);
      } else if (msg.type === 'config_update') {
        if (msg.config) {
          liveConfig = msg.config;
          spriteCacheW = 0;
        }
      } else if (msg.type === 'join_url_update') {
        if (msg.joinUrl) renderOfflineQr(msg.joinUrl);
      } else if (msg.type === 'host_auth_result') {
        if (msg.ok) {
          unlockedPin = hostPinInput.value;
          hostAuthError.classList.add('hidden');
          hostAuthForm.classList.add('hidden');
          hostControlsRow.classList.remove('hidden');
        } else {
          unlockedPin = '';
          hostAuthError.classList.remove('hidden');
          hostAuthForm.classList.remove('hidden');
          hostControlsRow.classList.add('hidden');
        }
      }
    });

    ws.addEventListener('close', () => {
      if (reconnectTimer) clearTimeout(reconnectTimer);
      reconnectTimer = setTimeout(connectWebSocket, 1500);
    });
  }

  // UI Event Bindings
  btnMusicToggle.addEventListener('click', () => {
    musicEnabled = !musicEnabled;
    initMusicEl();
    if (!musicEnabled) {
      stopProjectorMusic();
    }
    btnMusicToggle.textContent = musicEnabled ? '🎵 Music: ON' : '🎵 Music: OFF';
    btnMusicToggle.setAttribute('aria-pressed', musicEnabled ? 'true' : 'false');
    btnMusicToggle.classList.toggle('active', musicEnabled);
  });

  btnSfxToggle.addEventListener('click', () => {
    sfxEnabled = !sfxEnabled;
    if (sfxEnabled) ensureAudioCtx();
    btnSfxToggle.textContent = sfxEnabled ? '🔊 SFX: ON' : '🔇 SFX: OFF';
    btnSfxToggle.setAttribute('aria-pressed', sfxEnabled ? 'true' : 'false');
    btnSfxToggle.classList.toggle('active', sfxEnabled);
  });
  btnSfxToggle.classList.add('active');

  btnFullscreen.addEventListener('click', () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
  });

  btnChampDismiss.addEventListener('click', () => {
    championOverlay.classList.add('hidden');
  });

  hostToggleBtn.addEventListener('click', () => {
    hostPanel.classList.toggle('hidden');
    if (!hostPanel.classList.contains('hidden') && !unlockedPin) {
      hostPinInput.focus();
    }
  });

  hostAuthForm.addEventListener('submit', (e) => {
    e.preventDefault();
    sendWs({ type: 'host_auth', pin: hostPinInput.value });
  });

  btnSyncStart.addEventListener('click', () => {
    ensureAudioCtx();
    initMusicEl();
    sendWs({ type: 'host_cmd', pin: unlockedPin, action: 'baraj_sync_start' });
  });

  btnToggleBaraj.addEventListener('click', () => {
    sendWs({ type: 'host_cmd', pin: unlockedPin, action: 'toggle_tiebreaker' });
  });

  btnResetArena.addEventListener('click', () => {
    sendWs({ type: 'host_cmd', pin: unlockedPin, action: 'baraj_reset' });
  });

  // Boot
  window.addEventListener('resize', resizeArenaCanvas);
  resizeArenaCanvas();
  initMusicEl();
  loadAllBeatmaps();
  fetch('/api/info')
    .then((r) => (r.ok ? r.json() : null))
    .then((info) => {
      if (info && info.joinUrl) renderOfflineQr(info.joinUrl);
    })
    .catch(() => {});
  connectWebSocket();
  requestAnimationFrame(renderFrame);
})();

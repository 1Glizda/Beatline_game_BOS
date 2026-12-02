(function () {
  'use strict';

  // ==========================================================================
  // Constants & Beatmap Progression
  // ==========================================================================
  const SONG_FILES = {
    0: '/beatmaps/song0_tutorial.json',
    1: '/beatmaps/song1_children.json',
    2: '/beatmaps/song2_billie_jean.json',
    3: '/beatmaps/song3_avy_2009.json',
    4: '/beatmaps/song4_megalovania.json'
  };

  const LANE_COLORS = ['#00f5d4', '#38b6ff', '#ff2e93', '#ffd166'];
  const PROGRESS_THROTTLE_MS = 400;
  const RESTART_GUARD_MS = 350;

  let liveConfig = {
    eventTitle: 'BeatLine Party',
    trialDurationSec: 300,
    scoring: {
      perfectTolerancePx: 22,
      aproapeTolerancePx: 55,
      perfectPoints: 300,
      aproapePoints: 200,
      mehPoints: 100,
      holdTickPoints: 25,
      holdCompleteBonus: 150,
      holdReleaseTolerance: 0.72
    },
    rules: {
      suddenDeathMiss: true,
      suddenDeathEmptyLane: true,
      suddenDeathEarlyRelease: true,
      globalSpeedScale: 1.0,
      tileHeightScale: 1.0,
      vfxVolume: 0.78,
      overdriveStep: 0.10,
      tutorialEnabled: true,
      freePlayMode: false
    },
    vfx: {
      enabled: true,
      volume: 0.78,
      sizeScale: 1.0,
      position: 'center',
      mjEnabled: true,
      mjEvery: 10,
      sunshineEnabled: true,
      sunshineEvery: 5,
      fashionEnabled: true,
      fashionEvery: 17
    },
    songs: {
      1: { title: 'Children', artist: 'Robert Miles', approachTime: 1.15, enabled: true },
      2: { title: 'Billie Jean', artist: 'Michael Jackson', approachTime: 0.84, enabled: true },
      3: { title: 'Instrumentala Criminala 2009', artist: 'Avy', approachTime: 0.86, enabled: true },
      4: { title: 'Megalovania (Baraj)', artist: 'Toby Fox', approachTime: 0.72, enabled: true }
    }
  };

  // ==========================================================================
  // DOM Elements
  // ==========================================================================
  const canvas = document.getElementById('game-canvas');
  const ctx = canvas.getContext('2d', { alpha: false });

  const hud = document.getElementById('hud');
  const hudTimer = document.getElementById('hud-timer');
  const hudStageBadge = document.getElementById('hud-stage-badge');
  const hudSongTitle = document.getElementById('hud-song-title');
  const hudScore = document.getElementById('hud-score');
  const hudCombo = document.getElementById('hud-combo');
  const hudMultBadge = document.getElementById('hud-mult-badge');
  const hudProgressFill = document.getElementById('hud-progress-fill');
  const hudLives = document.getElementById('hud-lives');
  const hudHearts = hudLives ? Array.from(hudLives.querySelectorAll('.life-heart')) : [];
  const damageVignette = document.getElementById('damage-vignette');
  const hudExitBtn = document.getElementById('hud-exit-btn');
  const hudMuteBtn = document.getElementById('hud-mute-btn');
  const tutorialTip = document.getElementById('tutorial-tip');
  const announceBanner = document.getElementById('announce-banner');

  const gifOverlay = document.getElementById('gif-overlay');
  const gifOverlayImg = document.getElementById('gif-overlay-img');
  const tutorialComboPopup = document.getElementById('tutorial-combo-popup');
  const tutorialComboImg = document.getElementById('tutorial-combo-img');
  const tutorialComboLabel = document.getElementById('tutorial-combo-label');
  const mjComboPopup = document.getElementById('mj-combo-popup');
  const mjComboImg = document.getElementById('mj-combo-img');
  const mjComboLabel = document.getElementById('mj-combo-label');
  const stageBanner = document.getElementById('stage-banner');
  const stageBannerKicker = document.getElementById('stage-banner-kicker');
  const stageBannerTitle = document.getElementById('stage-banner-title');
  const countdownOverlay = document.getElementById('countdown-overlay');
  const countdownNum = document.getElementById('countdown-num');

  const screenJoin = document.getElementById('screen-join');
  const joinForm = document.getElementById('join-form');
  const nicknameInput = document.getElementById('nickname-input');
  const teamInput = document.getElementById('team-input');
  const teamPresets = document.getElementById('team-presets');

  const screenLobby = document.getElementById('screen-lobby');
  const lobbyNickname = document.getElementById('lobby-nickname');
  const lobbyBest = document.getElementById('lobby-best');
  const lobbyTimer = document.getElementById('lobby-timer');
  const lobbyModePill = document.getElementById('lobby-mode-pill');
  const lobbyStatusMsg = document.getElementById('lobby-status-msg');
  const lobbyMuteBtn = document.getElementById('lobby-mute-btn');
  const startRunBtn = document.getElementById('start-run-btn');
  const tutorialBtn = document.getElementById('tutorial-btn');
  const editorLinkBtn = document.getElementById('editor-link-btn');
  const freeplayPicker = document.getElementById('freeplay-picker');
  const freeplaySongList = document.getElementById('freeplay-song-list');
  const changeNameBtn = document.getElementById('change-name-btn');

  const screenResult = document.getElementById('screen-result');
  const resultBadge = document.getElementById('result-badge');
  const resultReason = document.getElementById('result-reason');
  const resultGrade = document.getElementById('result-grade');
  const resultAccuracy = document.getElementById('result-accuracy');
  const statPerfect = document.getElementById('stat-perfect');
  const statAproape = document.getElementById('stat-aproape');
  const statMeh = document.getElementById('stat-meh');
  const statMiss = document.getElementById('stat-miss');
  const resultScore = document.getElementById('result-score');
  const resultBest = document.getElementById('result-best');
  const resultStage = document.getElementById('result-stage');
  const resultRank = document.getElementById('result-rank');
  const resultTimer = document.getElementById('result-timer');
  const resultStatusNote = document.getElementById('result-status-note');
  const restartRunBtn = document.getElementById('restart-run-btn');
  const backLobbyBtn = document.getElementById('back-lobby-btn');

  // ==========================================================================
  // State
  // ==========================================================================
  const audio = new window.AudioEngine();
  const beatmapCache = new Map();

  let playerId = localStorage.getItem('beatline_player_id') || '';
  let nickname = localStorage.getItem('beatline_nickname') || '';
  let team = localStorage.getItem('beatline_team') || '';
  let bestScore = 0;
  let lastResetEpoch = 0;
  let wakeLockSentinel = null;

  async function requestWakeLock() {
    if (typeof navigator === 'undefined' || !navigator.wakeLock || wakeLockSentinel) return;
    try {
      wakeLockSentinel = await navigator.wakeLock.request('screen');
      wakeLockSentinel.addEventListener('release', () => {
        wakeLockSentinel = null;
      });
    } catch (_) {}
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && nickname) {
      requestWakeLock();
    }
  });

  let ws = null;
  let wsConnected = false;
  let reconnectTimer = null;

  let serverGameState = {
    timerStatus: 'idle',
    remainingMs: 300000,
    tieBreakerMode: false,
    resetEpoch: 0,
    syncedAtPerf: performance.now()
  };

  // Canvas geometry (CSS pixels)
  let cssWidth = window.innerWidth;
  let cssHeight = window.innerHeight;
  let dpr = Math.min(window.devicePixelRatio || 1, 2);
  let beatLineY = Math.round(cssHeight * 0.80);
  let tileHeight = 130;

  // Active Run State
  let uiScreen = 'join'; // 'join' | 'lobby' | 'playing' | 'result'
  let runActive = false;
  let isTutorial = false;
  let isDraftTest = false;
  let draftBeatmap = null;
  let selectedFreePlayStage = 1;
  let stageReady = false;

  // Check if launched from /editor "Test Chart" button
  try {
    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.get('testDraft') === '1') {
      const rawDraft = localStorage.getItem('beatline_editor_draft');
      if (rawDraft) {
        draftBeatmap = JSON.parse(rawDraft);
        isDraftTest = Boolean(draftBeatmap && Array.isArray(draftBeatmap.notes) && draftBeatmap.notes.length > 0);
      }
    }
  } catch (_) {
    isDraftTest = false;
    draftBeatmap = null;
  }
  const MAX_LIVES = 3;
  let lives = MAX_LIVES;
  let screenShakeTimer = 0;
  let runScore = 0;
  let runStats = { perfect: 0, aproape: 0, meh: 0, miss: 0 };
  let countdownEpoch = 0;

  function getComboMultiplier(c) {
    if (c >= 40) return 3;
    if (c >= 20) return 2;
    return 1;
  }

  function updateComboUI() {
    hudCombo.textContent = `${combo}x`;
    if (!hudMultBadge) return;
    const m = getComboMultiplier(combo);
    if (m > 1) {
      hudMultBadge.textContent = `${m}x`;
      hudMultBadge.classList.remove('hidden');
      hudMultBadge.classList.toggle('tier-3', m >= 3);
    } else {
      hudMultBadge.classList.add('hidden');
      hudMultBadge.classList.remove('tier-3');
    }
  }

  function renderResultBreakdown() {
    const total = runStats.perfect + runStats.aproape + runStats.meh + runStats.miss;
    const weighted = runStats.perfect * 1.0 + runStats.aproape * 0.7 + runStats.meh * 0.35;
    const accPct = total > 0 ? Math.round((weighted / total) * 100) : 0;

    if (statPerfect) statPerfect.textContent = String(runStats.perfect);
    if (statAproape) statAproape.textContent = String(runStats.aproape);
    if (statMeh) statMeh.textContent = String(runStats.meh);
    if (statMiss) statMiss.textContent = String(runStats.miss);
    if (resultAccuracy) resultAccuracy.textContent = `${accPct}%`;

    if (resultGrade) {
      let grade = 'C';
      let cls = 'grade-c';
      if (accPct >= 97 && runStats.miss === 0 && total > 0) { grade = 'S+'; cls = 'grade-splus'; }
      else if (accPct >= 90 && total > 0) { grade = 'S'; cls = 'grade-s'; }
      else if (accPct >= 78 && total > 0) { grade = 'A'; cls = 'grade-a'; }
      else if (accPct >= 62 && total > 0) { grade = 'B'; cls = 'grade-b'; }
      resultGrade.textContent = grade;
      resultGrade.className = `grade-pill ${cls}`;
    }
  }

  function cancelCountdown() {
    countdownEpoch += 1;
    if (countdownOverlay) countdownOverlay.classList.add('hidden');
  }

  async function runStartCountdown() {
    if (!countdownOverlay || !countdownNum) return true;
    const myEpoch = ++countdownEpoch;
    const steps = [
      { label: '3', sfx: 'countdown_tick', ms: 460, isGo: false },
      { label: '2', sfx: 'countdown_tick', ms: 460, isGo: false },
      { label: '1', sfx: 'countdown_tick', ms: 460, isGo: false },
      { label: 'GO!', sfx: 'countdown_go', ms: 320, isGo: true }
    ];
    countdownOverlay.classList.remove('hidden');
    for (const step of steps) {
      if (!runActive || myEpoch !== countdownEpoch) {
        countdownOverlay.classList.add('hidden');
        return false;
      }
      countdownNum.textContent = step.label;
      countdownNum.classList.toggle('go', step.isGo);
      countdownNum.style.animation = 'none';
      void countdownNum.offsetWidth;
      countdownNum.style.animation = '';
      audio.playSfx(step.sfx);
      await new Promise((r) => setTimeout(r, step.ms));
    }
    if (myEpoch === countdownEpoch) {
      countdownOverlay.classList.add('hidden');
    }
    return runActive && myEpoch === countdownEpoch;
  }
  let combo = 0;
  let maxCombo = 0;
  let currentStage = 1;
  let speedMultiplier = 1.0;
  let currentSong = null;
  let tiles = [];
  let backingEvents = [];
  let nextBackingIdx = 0;
  let hitNotesCount = 0;
  let totalSongNotes = 0;
  let songTime = 0;
  let transitionBreather = false;
  let transitionTimer = null;
  let lastProgressSentAt = 0;
  let lastFramePerf = performance.now();
  let resultShownAt = 0;
  let gifTimeout = null;
  let tutorialPopupTimeout = null;
  let mjPopupTimeout = null;
  let comboVfxActive = false;
  const comboVfxQueue = [];
  const comboVfxBlobs = new Map();
  let announceTimeout = null;

  function preloadComboVfxGraphics() {
    for (const key of ['combo_mj', 'combo_sunshine', 'combo_fashion']) {
      if (comboVfxBlobs.has(key)) continue;
      const url = audio.getGraphicUrl(key) || `/assets/gifs/${key}.webp`;
      fetch(url, { cache: 'no-store' })
        .then((r) => (r.ok ? r.blob() : null))
        .then((blob) => {
          if (blob) comboVfxBlobs.set(key, URL.createObjectURL(blob));
        })
        .catch(() => {});
    }
  }

  function playNextComboVfx() {
    if (comboVfxActive || comboVfxQueue.length === 0 || !mjComboPopup) return;
    const item = comboVfxQueue.shift();
    comboVfxActive = true;

    const vf = liveConfig.vfx || {};
    const sizeScale = Math.max(0.6, Math.min(1.6, Number(vf.sizeScale || 1.0)));
    mjComboPopup.style.setProperty('--vfx-scale', String(sizeScale));
    mjComboPopup.style.setProperty('--vfx-dur', `${(item.durationMs / 1000).toFixed(2)}s`);
    mjComboPopup.classList.toggle('corner-mode', vf.position === 'corner');

    if (mjComboImg) {
      const cachedBlob = comboVfxBlobs.get(item.key);
      const src = cachedBlob || audio.getGraphicUrl(item.key) || `/assets/gifs/${item.key}.webp`;
      if (cachedBlob) mjComboImg.src = '';
      mjComboImg.src = src;
    }
    if (mjComboLabel) {
      mjComboLabel.textContent = item.labelText;
    }

    audio.playSfx(item.key);
    mjComboPopup.classList.add('hidden');
    void mjComboPopup.offsetWidth;
    mjComboPopup.classList.remove('hidden');

    if (mjPopupTimeout) clearTimeout(mjPopupTimeout);
    mjPopupTimeout = setTimeout(() => {
      mjPopupTimeout = null;
      comboVfxActive = false;
      mjComboPopup.classList.add('hidden');
      if (runActive && comboVfxQueue.length > 0) {
        playNextComboVfx();
      }
    }, item.durationMs);
  }

  function showComboVfxPopup(key, labelText, durationMs = 1750) {
    if (!mjComboPopup) return;
    // Never interrupt an active popup; queue up to 2 upcoming popups so each plays its full duration
    if (comboVfxActive) {
      if (comboVfxQueue.length >= 2) comboVfxQueue.shift();
      comboVfxQueue.push({ key, labelText, durationMs });
      return;
    }
    comboVfxQueue.push({ key, labelText, durationMs });
    playNextComboVfx();
  }

  function hideMjComboPopup() {
    if (mjPopupTimeout) clearTimeout(mjPopupTimeout);
    mjPopupTimeout = null;
    comboVfxActive = false;
    comboVfxQueue.length = 0;
    if (mjComboPopup) mjComboPopup.classList.add('hidden');
  }

  function showTutorialCornerPopup(labelText, durationMs = 2200) {
    if (!tutorialComboPopup) return;
    if (tutorialComboImg) {
      const url = audio.getGraphicUrl('tutorial_oiia') || '/assets/gifs/tutorial_oiia.webp';
      if (!tutorialComboImg.src.endsWith(url)) {
        tutorialComboImg.src = url;
      }
    }
    if (tutorialComboLabel) {
      tutorialComboLabel.textContent = labelText;
    }
    // Restart pop animation cleanly
    tutorialComboPopup.classList.add('hidden');
    void tutorialComboPopup.offsetWidth;
    tutorialComboPopup.classList.remove('hidden');
    if (tutorialPopupTimeout) clearTimeout(tutorialPopupTimeout);
    tutorialPopupTimeout = setTimeout(() => {
      tutorialComboPopup.classList.add('hidden');
    }, durationMs);
  }

  function hideTutorialCornerPopup() {
    if (tutorialPopupTimeout) clearTimeout(tutorialPopupTimeout);
    if (tutorialComboPopup) tutorialComboPopup.classList.add('hidden');
  }

  function renderLivesUI(animIndex = -1, animType = '') {
    if (!hudLives) return;
    hudLives.classList.toggle('danger', lives === 1);
    for (let i = 0; i < hudHearts.length; i += 1) {
      const el = hudHearts[i];
      const isLost = i >= lives;
      el.classList.toggle('lost', isLost);
      el.classList.remove('breaking', 'healing');
      if (i === animIndex && animType) {
        void el.offsetWidth;
        el.classList.add(animType);
      }
    }
    if (damageVignette) {
      damageVignette.classList.toggle('low-life', runActive && lives === 1);
    }
  }

  function flashDamageVignette() {
    if (!damageVignette) return;
    damageVignette.classList.add('flash');
    void damageVignette.offsetWidth;
    requestAnimationFrame(() => {
      damageVignette.classList.remove('flash');
    });
  }

  function resetLives() {
    lives = MAX_LIVES;
    screenShakeTimer = 0;
    if (damageVignette) {
      damageVignette.classList.remove('flash', 'low-life');
    }
    renderLivesUI();
  }

  function handleMistake(reasonText, xPos, yPos) {
    runStats.miss += 1;
    combo = 0;
    updateComboUI();
    queueHitEvent({ kind: 'combo_break' });

    const lostIdx = lives - 1;
    lives = Math.max(0, lives - 1);
    renderLivesUI(lostIdx, 'breaking');
    flashDamageVignette();
    screenShakeTimer = 0.20;

    const fx = typeof xPos === 'number' ? xPos : cssWidth * 0.5;
    const fy = typeof yPos === 'number' ? yPos : beatLineY - 28;
    floatingTexts.push({
      x: fx,
      y: fy,
      text: lives > 0 ? '💔 -1 LIFE' : '💀 WIPEOUT!',
      color: '#ff3b5c',
      life: 0.65,
      maxLife: 0.65
    });

    if (lives <= 0) {
      triggerFail(reasonText);
      return true;
    }

    audio.playSfx('life_lost');
    triggerHaptic([22, 30, 26]);
    return false;
  }

  function showAnnouncement(text) {
    if (!text || !announceBanner) return;
    announceBanner.textContent = text;
    announceBanner.classList.remove('hidden');
    if (announceTimeout) clearTimeout(announceTimeout);
    announceTimeout = setTimeout(() => {
      announceBanner.classList.add('hidden');
    }, 4500);
  }

  function getEnabledStandardStages() {
    const out = [];
    for (const s of [1, 2, 3]) {
      const cfg = liveConfig.songs && liveConfig.songs[String(s)];
      if (!cfg || cfg.enabled !== false) out.push(s);
    }
    return out.length > 0 ? out : [1];
  }

  function getEffectiveApproachTime(map) {
    if (!map) return 1.0;
    const songCfg = liveConfig.songs && liveConfig.songs[String(map.stage)];
    const baseApproach = (songCfg && songCfg.approachTime) || map.approachTime || 1.0;
    const scale = (liveConfig.rules && liveConfig.rules.globalSpeedScale) || 1.0;
    return Math.max(0.45, Math.min(2.2, baseApproach / scale));
  }

  function applyLiveConfig(cfg) {
    if (!cfg || typeof cfg !== 'object') return;
    liveConfig = {
      ...liveConfig,
      ...cfg,
      scoring: { ...liveConfig.scoring, ...(cfg.scoring || {}) },
      rules: { ...liveConfig.rules, ...(cfg.rules || {}) },
      vfx: { ...liveConfig.vfx, ...(cfg.vfx || {}) },
      songs: { ...liveConfig.songs, ...(cfg.songs || {}) }
    };
    if (tutorialBtn) {
      tutorialBtn.classList.toggle('hidden', liveConfig.rules.tutorialEnabled === false);
    }
    const vfxVol = (liveConfig.vfx && typeof liveConfig.vfx.volume === 'number')
      ? liveConfig.vfx.volume
      : liveConfig.rules.vfxVolume;
    if (typeof vfxVol === 'number') {
      audio.setVfxVolume(vfxVol);
    }
    if (currentSong) {
      updateStageTileGeometry(true);
    }
    syncUiWithGameState();
  }

  // Visual effects & haptics
  const CAN_VIBRATE = typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
  function triggerHaptic(pattern) {
    if (!CAN_VIBRATE || audio.isMuted()) return;
    try {
      navigator.vibrate(pattern);
    } catch (_) {}
  }

  const laneFlash = [0, 0, 0, 0]; // 0..1 brightness per lane
  const laneActivePointers = [new Set(), new Set(), new Set(), new Set()];
  const pointerToLane = new Map();
  const particles = [];
  const floatingTexts = [];
  const missRings = [];
  const hitAnims = []; // Tile tap pulse + fade (0->67ms->150ms, scale 1.0->1.03->1.05)
  const tapRipples = []; // Expanding beat-line ring ripples on hit
  let beatLinePulse = 0; // 0..1 glow spike on Beat Line
  let hudBounceTimer = 0;
  let missBlink = null; // { lane, headTop, holdPx, life, maxLife } 4-blink feedback

  if (nickname) {
    nicknameInput.value = nickname;
  }
  if (teamInput && team) {
    teamInput.value = team;
  }
  function syncTeamChipHighlight() {
    if (!teamPresets) return;
    const val = (teamInput ? teamInput.value.trim() : team).toLowerCase();
    teamPresets.querySelectorAll('.team-chip').forEach((btn) => {
      btn.classList.toggle('active', (btn.dataset.team || '').toLowerCase() === val);
    });
  }
  if (teamPresets && teamInput) {
    teamPresets.addEventListener('click', (e) => {
      const btn = e.target.closest('.team-chip');
      if (!btn) return;
      teamInput.value = btn.dataset.team || '';
      syncTeamChipHighlight();
    });
    teamInput.addEventListener('input', syncTeamChipHighlight);
    syncTeamChipHighlight();
  }

  // ==========================================================================
  // Helpers
  // ==========================================================================
  function formatClock(ms) {
    const totalSec = Math.max(0, Math.ceil(ms / 1000));
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  function getLiveRemainingMs() {
    if (serverGameState.timerStatus === 'running') {
      const elapsed = performance.now() - serverGameState.syncedAtPerf;
      return Math.max(0, serverGameState.remainingMs - elapsed);
    }
    return Math.max(0, serverGameState.remainingMs);
  }

  function updateMuteButtons() {
    const icon = audio.isMuted() ? '🔇' : '🔊';
    hudMuteBtn.textContent = icon;
    lobbyMuteBtn.textContent = icon;
  }

  function toggleMute() {
    audio.setMuted(!audio.isMuted());
    updateMuteButtons();
  }

  function showGifOverlay(key, durationMs = 1500) {
    const url = audio.getGraphicUrl(key);
    gifOverlayImg.src = url;
    gifOverlay.classList.remove('hidden');
    if (gifTimeout) clearTimeout(gifTimeout);
    gifTimeout = setTimeout(() => {
      gifOverlay.classList.add('hidden');
    }, durationMs);
  }

  function hideGifOverlay() {
    if (gifTimeout) clearTimeout(gifTimeout);
    gifOverlay.classList.add('hidden');
    hideTutorialCornerPopup();
    hideMjComboPopup();
  }

  const LEVEL_GAP_PX = 8;

  function computeMinDeltaT(notes) {
    let minD = 0.5;
    for (let i = 1; i < notes.length; i += 1) {
      const prevEnd = notes[i - 1].time + (notes[i - 1].hold || 0);
      const d = notes[i].time - prevEnd;
      if (d > 0 && d < minD) minD = d;
    }
    return minD;
  }

  function updateStageTileGeometry(reclampExisting = false) {
    const sizeScale = Math.max(0.6, Math.min(1.5, Number((liveConfig.rules && liveConfig.rules.tileHeightScale) || 1.0)));
    const baseHeight = Math.max(64, Math.min(192, Math.round(cssHeight * 0.148 * sizeScale)));
    tileHeight = baseHeight;
    if (!currentSong) return;

    const pxPerSec = beatLineY / getEffectiveApproachTime(currentSong);
    if (reclampExisting && tiles.length > 1) {
      for (let i = 1; i < tiles.length; i += 1) {
        if (tiles[i].lane !== tiles[i - 1].lane) continue;
        const prevEnd = tiles[i - 1].time + (tiles[i - 1].hold || 0);
        const deltaPx = (tiles[i].time - prevEnd) * pxPerSec;
        const slack = (deltaPx - LEVEL_GAP_PX) / tileHeight - 1;
        const lo = Math.max(0.2, tiles[i - 1].stripeOffset - slack);
        if (tiles[i].stripeOffset < lo) {
          tiles[i].stripeOffset = Math.min(0.8, lo);
        }
      }
    }
  }

  function assignNonOverlappingOffsets(tileList, approachTime) {
    if (!tileList.length) return;
    const pxPerSec = beatLineY / approachTime;
    tileList[0].stripeOffset = 0.2 + Math.random() * 0.6;

    for (let i = 1; i < tileList.length; i += 1) {
      const prevEnd = tileList[i - 1].time + (tileList[i - 1].hold || 0);
      const deltaPx = (tileList[i].time - prevEnd) * pxPerSec;
      const slack = (deltaPx - LEVEL_GAP_PX) / tileHeight - 1;
      const lo = Math.max(0.2, tileList[i - 1].stripeOffset - slack);
      const safeLo = Math.min(0.8, lo);
      tileList[i].stripeOffset = safeLo + Math.random() * (0.8 - safeLo);
    }
  }

  function resizeCanvas() {
    cssWidth = window.innerWidth;
    cssHeight = window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 2);

    canvas.width = Math.floor(cssWidth * dpr);
    canvas.height = Math.floor(cssHeight * dpr);
    canvas.style.width = `${cssWidth}px`;
    canvas.style.height = `${cssHeight}px`;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    beatLineY = Math.round(cssHeight * 0.80);
    updateStageTileGeometry(true);
  }

  window.addEventListener('resize', resizeCanvas);
  resizeCanvas();

  // ==========================================================================
  // Beatmap Loading
  // ==========================================================================
  async function loadBeatmap(stage) {
    if (isDraftTest && draftBeatmap) {
      return draftBeatmap;
    }
    if (beatmapCache.has(stage)) {
      return beatmapCache.get(stage);
    }
    const url = SONG_FILES[stage] || SONG_FILES[1];
    const res = await fetch(url, { cache: 'no-cache' });
    if (!res.ok) throw new Error(`Failed to load ${url}`);
    const data = await res.json();
    beatmapCache.set(stage, data);
    return data;
  }

  async function preloadAllBeatmaps() {
    for (const stage of [0, 1, 2, 3, 4]) {
      loadBeatmap(stage).catch(() => {});
    }
  }

  // ==========================================================================
  // WebSocket Connection
  // ==========================================================================
  function sendWs(obj) {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(obj));
    }
  }

  function applyServerGameState(gs) {
    if (!gs) return;
    const prevEpoch = lastResetEpoch;
    serverGameState = {
      timerStatus: gs.timerStatus || 'idle',
      remainingMs: typeof gs.remainingMs === 'number' ? gs.remainingMs : 300000,
      tieBreakerMode: Boolean(gs.tieBreakerMode),
      resetEpoch: gs.resetEpoch || 0,
      syncedAtPerf: performance.now()
    };

    if (serverGameState.resetEpoch > prevEpoch) {
      lastResetEpoch = serverGameState.resetEpoch;
      bestScore = 0;
      lobbyBest.textContent = '0';
      resultBest.textContent = '0';
    }

    syncUiWithGameState();
  }

  function isFreePlayActive() {
    return Boolean(liveConfig.rules && liveConfig.rules.freePlayMode);
  }

  function renderFreePlaySongChips() {
    if (!freeplaySongList) return;
    const chips = freeplaySongList.querySelectorAll('.song-chip');
    chips.forEach((btn) => {
      const stg = Number(btn.dataset.stage);
      if (stg >= 1 && stg <= 4 && liveConfig.songs && liveConfig.songs[String(stg)]) {
        btn.textContent = `S${stg} · ${liveConfig.songs[String(stg)].title}`;
      }
      btn.classList.toggle('active', stg === selectedFreePlayStage);
    });
  }

  function syncUiWithGameState() {
    const freePlay = isFreePlayActive();
    const rem = getLiveRemainingMs();
    const formatted = (freePlay || isDraftTest) ? '∞ FREE' : formatClock(rem);
    hudTimer.textContent = formatted;
    lobbyTimer.textContent = formatted;
    resultTimer.textContent = formatted;

    if (freeplayPicker) {
      freeplayPicker.classList.toggle('hidden', !freePlay || isDraftTest);
      if (freePlay) renderFreePlaySongChips();
    }
    if (editorLinkBtn) {
      editorLinkBtn.classList.toggle('hidden', !freePlay && !isDraftTest);
    }

    // Mode pill
    if (isDraftTest && draftBeatmap) {
      lobbyModePill.textContent = `EDITOR DRAFT TEST: ${draftBeatmap.title || draftBeatmap.id}`;
      lobbyModePill.classList.add('baraj');
    } else if (freePlay) {
      lobbyModePill.textContent = '∞ FREE PLAY · Unlimited Testing Mode';
      lobbyModePill.classList.remove('baraj');
    } else if (serverGameState.tieBreakerMode) {
      lobbyModePill.textContent = 'TIE-BREAKER (BARAJ): Megalovania';
      lobbyModePill.classList.add('baraj');
    } else {
      lobbyModePill.textContent = '3-Song Trial: Children → Billie Jean → Avy 2009';
      lobbyModePill.classList.remove('baraj');
    }

    const st = serverGameState.timerStatus;
    lobbyStatusMsg.classList.remove('live', 'ended');

    if (isDraftTest && draftBeatmap) {
      lobbyStatusMsg.textContent = `Playtesting your edited chart (${draftBeatmap.notes.length} tiles). Scores stay local.`;
      lobbyStatusMsg.classList.add('live');
      startRunBtn.disabled = false;
      startRunBtn.textContent = '▶ PLAYTEST EDITED CHART';
      restartRunBtn.disabled = false;
      restartRunBtn.textContent = 'REPLAY DRAFT CHART';
      resultStatusNote.classList.remove('hidden');
      resultStatusNote.textContent = 'Editor Draft Test — return to /editor to tweak tiles or save.';
      return;
    }

    startRunBtn.textContent = 'TAP TO START RUN';

    if (freePlay) {
      lobbyStatusMsg.textContent = 'FREE PLAY OPEN! Pick any song & play anytime with no time limit.';
      lobbyStatusMsg.classList.add('live');
      startRunBtn.disabled = false;
      if (!isTutorial) {
        restartRunBtn.disabled = false;
        restartRunBtn.textContent = 'REPLAY SONG (0 PTS)';
        resultStatusNote.classList.add('hidden');
      }
    } else if (st === 'running' && rem > 0) {
      lobbyStatusMsg.textContent = 'LIVE NOW! Tap Start to chase the top score!';
      lobbyStatusMsg.classList.add('live');
      startRunBtn.disabled = false;
      if (!isTutorial) {
        restartRunBtn.disabled = false;
        restartRunBtn.textContent = 'RESTART RUN (0 PTS)';
        resultStatusNote.classList.add('hidden');
      }
    } else if (st === 'paused') {
      lobbyStatusMsg.textContent = 'Session paused by Host…';
      startRunBtn.disabled = true;
      if (!isTutorial) {
        restartRunBtn.disabled = true;
        resultStatusNote.classList.remove('hidden');
        resultStatusNote.textContent = 'Session paused by Host.';
      }
    } else if (st === 'finished' || (st === 'running' && rem <= 0)) {
      lobbyStatusMsg.textContent = '5-Minute Time Trial Finished!';
      lobbyStatusMsg.classList.add('ended');
      startRunBtn.disabled = true;
      if (!isTutorial) {
        restartRunBtn.disabled = true;
        resultStatusNote.classList.remove('hidden');
        resultStatusNote.textContent = 'Time is up! Check the big screen for final winners.';
      }

      if (runActive && !isTutorial) {
        finishRunTimeUp();
      }
    } else {
      lobbyStatusMsg.textContent = 'Waiting for Host to start the 5-minute clock…';
      startRunBtn.disabled = true;
      if (!isTutorial) {
        restartRunBtn.disabled = true;
        resultStatusNote.classList.remove('hidden');
        resultStatusNote.textContent = 'Waiting for Host to start the timer.';
      }
    }

    if (isTutorial && uiScreen === 'result') {
      restartRunBtn.disabled = false;
      restartRunBtn.textContent = 'REPLAY TUTORIAL';
      resultStatusNote.classList.remove('hidden');
      resultStatusNote.textContent = (freePlay || (st === 'running' && rem > 0))
        ? 'Ready to play! Tap Back to Lobby to pick a song.'
        : 'Practice mode — scores are not submitted to the leaderboard.';
    }
  }

  function connectWebSocket() {
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    ws = new WebSocket(`${proto}//${window.location.host}`);

    ws.addEventListener('open', () => {
      wsConnected = true;
      if (nickname) {
        sendWs({ type: 'join', playerId, nickname, team });
      }
    });

    ws.addEventListener('message', (event) => {
      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch (_) {
        return;
      }

      if (msg.type === 'welcome') {
        playerId = msg.playerId;
        localStorage.setItem('beatline_player_id', playerId);
        if (msg.player) {
          bestScore = Math.max(bestScore, msg.player.bestScore || 0);
          lobbyNickname.textContent = msg.player.team
            ? `${msg.player.nickname} · ${msg.player.team}`
            : msg.player.nickname;
          lobbyBest.textContent = String(bestScore);
        }
        if (msg.gameState) {
          lastResetEpoch = msg.gameState.resetEpoch || 0;
          applyServerGameState(msg.gameState);
        }
        if (msg.config) {
          applyLiveConfig(msg.config);
        }
        if (uiScreen === 'join') {
          showScreen('lobby');
        }
      } else if (msg.type === 'game_state' || msg.type === 'timer_sync') {
        applyServerGameState(msg.gameState);
      } else if (msg.type === 'config_update') {
        applyLiveConfig(msg.config);
      } else if (msg.type === 'beatmap_updated') {
        beatmapCache.clear();
        preloadAllBeatmaps();
        showAnnouncement(`Chart updated: ${msg.songId}`);
      } else if (msg.type === 'announcement') {
        showAnnouncement(msg.message);
      } else if (msg.type === 'kicked') {
        runActive = false;
        stageReady = false;
        audio.stopTrack();
        showAnnouncement('Removed from session by Host.');
        showScreen('join');
      } else if (msg.type === 'run_ack') {
        if (typeof msg.runScore === 'number') {
          resultScore.textContent = String(msg.runScore);
        }
        if (typeof msg.bestScore === 'number') {
          bestScore = msg.bestScore;
          lobbyBest.textContent = String(bestScore);
          resultBest.textContent = String(bestScore);
        }
        if (msg.rank && msg.totalPlayers) {
          resultRank.textContent = `#${msg.rank}/${msg.totalPlayers}`;
        }
      }
    });

    ws.addEventListener('close', () => {
      wsConnected = false;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      reconnectTimer = setTimeout(connectWebSocket, 1500);
    });

    ws.addEventListener('error', () => {
      // Handled by close listener
    });
  }

  // ==========================================================================
  // Screen Management
  // ==========================================================================
  function showScreen(name) {
    uiScreen = name;
    screenJoin.classList.toggle('hidden', name !== 'join');
    screenLobby.classList.toggle('hidden', name !== 'lobby');
    screenResult.classList.toggle('hidden', name !== 'result');
    hud.classList.toggle('hidden', name !== 'playing');
    hudExitBtn.classList.toggle('hidden', !(name === 'playing' && (isTutorial || isDraftTest || isFreePlayActive())));
    tutorialTip.classList.toggle('hidden', !(name === 'playing' && isTutorial));
  }

  // ==========================================================================
  // Gameplay Lifecycle
  // ==========================================================================
  async function startTutorialRun() {
    await audio.unlock();
    await audio.loadManifest();

    if (transitionTimer) {
      clearTimeout(transitionTimer);
      transitionTimer = null;
    }

    hideGifOverlay();
    stageBanner.classList.add('hidden');
    particles.length = 0;
    floatingTexts.length = 0;
    missRings.length = 0;
    hitAnims.length = 0;
    tapRipples.length = 0;
    beatLinePulse = 0;
    hudBounceTimer = 0;
    missBlink = null;

    isTutorial = true;
    resetLives();
    runScore = 0;
    runStats = { perfect: 0, aproape: 0, meh: 0, miss: 0 };
    combo = 0;
    maxCombo = 0;
    updateComboUI();
    requestWakeLock();
    speedMultiplier = 1.0;
    currentStage = 0;
    runActive = true;

    tutorialTip.textContent = 'TAP when the gold stripe hits the Beat Line!';
    showScreen('playing');
    await beginStage(0);
  }

  function exitTutorialToLobby() {
    cancelCountdown();
    runActive = false;
    stageReady = false;
    isTutorial = false;
    transitionBreather = false;
    if (transitionTimer) {
      clearTimeout(transitionTimer);
      transitionTimer = null;
    }
    audio.stopTrack();
    hideGifOverlay();
    stageBanner.classList.add('hidden');
    showScreen('lobby');
    syncUiWithGameState();
  }

  async function startNewRun() {
    const canStart = isDraftTest || isFreePlayActive() || (serverGameState.timerStatus === 'running' && getLiveRemainingMs() > 0);
    if (!canStart) {
      return;
    }
    await audio.unlock();
    await audio.loadManifest();

    if (transitionTimer) {
      clearTimeout(transitionTimer);
      transitionTimer = null;
    }

    hideGifOverlay();
    stageBanner.classList.add('hidden');
    particles.length = 0;
    floatingTexts.length = 0;
    missRings.length = 0;
    hitAnims.length = 0;
    tapRipples.length = 0;
    beatLinePulse = 0;
    hudBounceTimer = 0;
    missBlink = null;

    isTutorial = false;
    resetLives();
    runScore = 0;
    runStats = { perfect: 0, aproape: 0, meh: 0, miss: 0 };
    combo = 0;
    maxCombo = 0;
    updateComboUI();
    requestWakeLock();
    speedMultiplier = 1.0;

    if (isDraftTest && draftBeatmap) {
      currentStage = typeof draftBeatmap.stage === 'number' ? draftBeatmap.stage : 1;
    } else if (isFreePlayActive()) {
      if (selectedFreePlayStage === 0) {
        return startTutorialRun();
      }
      currentStage = selectedFreePlayStage;
    } else {
      const enabledStages = getEnabledStandardStages();
      currentStage = serverGameState.tieBreakerMode ? 4 : enabledStages[0];
    }

    runActive = true;
    pendingHitEvents.length = 0;
    showScreen('playing');
    await beginStage(currentStage, true);
  }

  async function beginStage(stage, isInitialRunStart = false) {
    stageReady = false;
    cancelCountdown();
    audio.stopTrack();
    tiles = [];

    const map = await loadBeatmap(stage);
    if (!runActive || currentStage !== stage) return;

    currentSong = map;
    updateStageTileGeometry(false);

    const songCfg = liveConfig.songs && liveConfig.songs[String(stage)];
    const displayTitle = (songCfg && songCfg.title) || map.title;
    hudStageBadge.textContent = stage === 0 ? 'TUT' : `S${stage}`;
    hudSongTitle.textContent = speedMultiplier > 1 ? `${displayTitle} (Overdrive)` : displayTitle;
    hudScore.textContent = String(runScore);
    updateComboUI();
    hudProgressFill.style.width = '0%';

    // Wait for MP3 track decode BEFORE countdown & songTime so audio & tiles lock sample-accurately
    if (audio.hasCustomTrack(map.audioKey)) {
      await audio.preloadAudioKey(map.audioKey);
      if (!runActive || currentStage !== stage) return;
    }

    // Crisp 3-2-1-GO! countdown before tiles begin scrolling
    const ok = await runStartCountdown();
    if (!ok || !runActive || currentStage !== stage) return;

    if (!isTutorial && !isDraftTest) {
      if (isInitialRunStart) {
        sendWs({ type: 'run_start', stage: currentStage });
      } else {
        sendWs({ type: 'stage_start', stage: currentStage, speedMultiplier });
      }
    }

    songTime = 0;
    hitNotesCount = 0;
    totalSongNotes = map.notes.length;
    transitionBreather = false;

    const preparedTiles = map.notes.map((n, index) => ({
      id: index,
      time: n.time,
      lane: n.lane,
      midi: n.midi,
      dur: n.dur || 0.25,
      hold: n.hold || 0,
      tag: n.tag || '',
      stripeOffset: 0.5,
      hit: false,
      holding: false,
      holdPointerId: null,
      holdProgress: 0,
      holdTicksAwarded: 0
    }));
    assignNonOverlappingOffsets(preparedTiles, getEffectiveApproachTime(map));
    tiles = preparedTiles;

    backingEvents = (map.backing || []).map((b) => ({ ...b }));
    nextBackingIdx = 0;

    if (audio.hasCustomTrack(map.audioKey)) {
      audio.startTrack(map.audioKey, 0, speedMultiplier);
    }

    stageReady = true;
    lastFramePerf = performance.now();
  }

  const pendingHitEvents = [];

  function queueHitEvent(ev) {
    if (isTutorial || isDraftTest) return;
    pendingHitEvents.push(ev);
    if (pendingHitEvents.length >= 16) {
      flushHitEvents(true);
    }
  }

  function flushHitEvents(force = false) {
    if (isTutorial || isDraftTest) return;
    if (pendingHitEvents.length === 0) return;
    const now = performance.now();
    if (!force && now - lastProgressSentAt < PROGRESS_THROTTLE_MS) return;
    lastProgressSentAt = now;

    const batch = pendingHitEvents.splice(0, 40);
    sendWs({
      type: 'hit_batch',
      events: batch
    });
  }

  function sendProgress(force = false) {
    flushHitEvents(force);
  }

  function triggerSongClear() {
    if (!runActive || transitionBreather) return;
    transitionBreather = true;
    audio.stopTrack();
    audio.playSfx('song_clear');
    showGifOverlay('song_clear', 1700);

    if (isTutorial || isDraftTest) {
      runActive = false;
      stageReady = false;
      transitionBreather = false;
      resultBadge.textContent = isDraftTest ? 'DRAFT CLEARED!' : 'TUTORIAL COMPLETE!';
      resultBadge.className = 'result-badge done';
      resultReason.textContent = isDraftTest
        ? '100% cleared! Your custom chart plays smoothly.'
        : 'O-I-I-A-I! You mastered Taps & Holds!';
      resultScore.textContent = String(runScore);
      resultBest.textContent = String(bestScore);
      resultStage.textContent = isDraftTest ? 'DRAFT' : 'TUT';
      resultRank.textContent = isDraftTest ? 'Editor' : 'Practice';
      renderResultBreakdown();
      resultShownAt = performance.now();
      showScreen('result');
      syncUiWithGameState();
      return;
    }

    const overdriveStep = (liveConfig.rules && typeof liveConfig.rules.overdriveStep === 'number') ? liveConfig.rules.overdriveStep : 0.10;
    const enabledStd = getEnabledStandardStages();
    const curIdx = enabledStd.indexOf(currentStage);
    const stageTitleOf = (s) => (liveConfig.songs && liveConfig.songs[String(s)] && liveConfig.songs[String(s)].title) || `Stage ${s}`;

    let nextStage = 4;
    let nextBannerTitle = '';
    if (serverGameState.tieBreakerMode) {
      nextStage = 4;
      speedMultiplier = Math.min(1.40, speedMultiplier + overdriveStep);
      stageBannerKicker.textContent = 'BARAJ CLEARED!';
      nextBannerTitle = `Overdrive ${stageTitleOf(4)} (+${Math.round(overdriveStep * 100)}% Speed)`;
    } else if (curIdx !== -1 && curIdx + 1 < enabledStd.length) {
      nextStage = enabledStd[curIdx + 1];
      stageBannerKicker.textContent = 'STAGE CLEAR!';
      nextBannerTitle = `Stage ${nextStage}: ${stageTitleOf(nextStage)}`;
    } else if (currentStage !== 4 && (!liveConfig.songs['4'] || liveConfig.songs['4'].enabled !== false)) {
      nextStage = 4;
      stageBannerKicker.textContent = 'TRIAL CLEARED!';
      nextBannerTitle = `Bonus Stage 4: ${stageTitleOf(4)}!`;
    } else {
      nextStage = currentStage === 4 ? 4 : enabledStd[0];
      speedMultiplier = Math.min(1.40, speedMultiplier + overdriveStep);
      stageBannerKicker.textContent = 'ALL SONGS CLEARED!';
      nextBannerTitle = `Overdrive Stage ${nextStage} (+${Math.round(overdriveStep * 100)}% Speed)`;
    }

    stageBannerTitle.textContent = nextBannerTitle;
    stageBanner.classList.remove('hidden');

    // Bonus +1 life recovery on stage clear if below max lives!
    if (lives < MAX_LIVES) {
      const healedIdx = lives;
      lives += 1;
      renderLivesUI(healedIdx, 'healing');
      audio.playSfx('life_heal');
      floatingTexts.push({
        x: cssWidth * 0.5,
        y: beatLineY - 60,
        text: '❤️ +1 LIFE!',
        color: '#ffd166',
        life: 0.85,
        maxLife: 0.85
      });
    }

    currentStage = nextStage;
    flushHitEvents(true);

    transitionTimer = setTimeout(async () => {
      stageBanner.classList.add('hidden');
      if (!runActive) return;
      await beginStage(nextStage);
    }, 2000);
  }

  function triggerFail(reasonText) {
    cancelCountdown();
    if (!runActive) return;
    runActive = false;
    stageReady = false;
    transitionBreather = false;
    if (transitionTimer) {
      clearTimeout(transitionTimer);
      transitionTimer = null;
    }

    audio.stopTrack();
    audio.playSfx('fail');
    triggerHaptic([32, 28, 52]);
    if (damageVignette) damageVignette.classList.remove('flash', 'low-life');
    stageBanner.classList.add('hidden');
    showGifOverlay('fail', 1800);

    if (!isTutorial && !isDraftTest) {
      if (runScore > bestScore) {
        bestScore = runScore;
      }

      const finalHits = pendingHitEvents.splice(0, 40);
      sendWs({
        type: 'run_end',
        reason: 'failed',
        finalHits
      });
    }

    resultBadge.textContent = isDraftTest ? 'DRAFT WIPEOUT' : isTutorial ? 'PRACTICE WIPEOUT' : 'WIPEOUT!';
    resultBadge.className = 'result-badge fail';
    resultReason.textContent = reasonText;
    resultScore.textContent = String(runScore);
    resultBest.textContent = String(bestScore);
    resultStage.textContent = isDraftTest ? 'DRAFT' : isTutorial ? 'TUT' : `S${currentStage}`;
    resultRank.textContent = isDraftTest ? 'Editor' : isTutorial ? 'Practice' : '…';
    renderResultBreakdown();

    resultShownAt = performance.now();
    showScreen('result');
    syncUiWithGameState();
  }

  function finishRunTimeUp() {
    cancelCountdown();
    if (!runActive) return;
    runActive = false;
    stageReady = false;
    transitionBreather = false;
    if (transitionTimer) {
      clearTimeout(transitionTimer);
      transitionTimer = null;
    }

    audio.stopTrack();
    audio.playSfx('song_clear');
    stageBanner.classList.add('hidden');

    if (runScore > bestScore) {
      bestScore = runScore;
    }

    const finalHits = pendingHitEvents.splice(0, 40);
    sendWs({
      type: 'run_end',
      reason: 'time_up',
      finalHits
    });

    resultBadge.textContent = "TIME'S UP!";
    resultBadge.className = 'result-badge done';
    resultReason.textContent = '5-Minute Time Trial Completed!';
    resultScore.textContent = String(runScore);
    resultBest.textContent = String(bestScore);
    resultStage.textContent = `S${currentStage}`;
    resultRank.textContent = '…';
    renderResultBreakdown();

    resultShownAt = performance.now();
    showScreen('result');
    syncUiWithGameState();
  }

  // ==========================================================================
  // Input Handling (Multi-touch Pointer Events + Hold Tiles)
  // ==========================================================================
  function getTileGeometry(tile) {
    const pxPerSec = beatLineY / getEffectiveApproachTime(currentSong);
    const stripeY = beatLineY - (tile.time - songTime) * pxPerSec;
    const headTop = stripeY - tileHeight * tile.stripeOffset;
    const headBottom = headTop + tileHeight;
    const holdPx = (tile.hold || 0) * pxPerSec;
    const topY = headTop - holdPx;
    return { stripeY, tileY: headTop, headTop, headBottom, topY, holdPx };
  }

  function spawnHoldSparks(lane) {
    const laneW = cssWidth / 4;
    const cx = lane * laneW + laneW / 2;
    const color = LANE_COLORS[lane];
    for (let i = 0; i < 3; i += 1) {
      const angle = -Math.PI * (0.15 + Math.random() * 0.7);
      const speed = 70 + Math.random() * 130;
      particles.push({
        x: cx + (Math.random() - 0.5) * (laneW * 0.45),
        y: beatLineY,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        size: 3.2,
        color: i === 0 ? '#ffd166' : color,
        life: 0.28,
        maxLife: 0.28
      });
    }
  }

  function completeHoldTile(tile, fullFinish) {
    if (!tile.holding || tile.hit) return;
    tile.holding = false;
    tile.holdPointerId = null;
    tile.hit = true;
    hitNotesCount += 1;

    const fullBonus = liveConfig.scoring.holdCompleteBonus;
    const mult = getComboMultiplier(combo);
    const bonus = (fullFinish ? fullBonus : Math.round(fullBonus * 0.67)) * mult;
    runScore += bonus;
    audio.playSfx('hold_complete');
    triggerHaptic(11);
    beatLinePulse = 1.0;
    hudBounceTimer = 0.14;

    const laneW = cssWidth / 4;
    const cx = tile.lane * laneW + laneW / 2;
    tapRipples.push({
      x: cx,
      y: beatLineY,
      color: '#ffd166',
      life: 0.24,
      maxLife: 0.24,
      maxRadius: laneW * 0.62
    });
    floatingTexts.push({
      x: cx,
      y: beatLineY - 34,
      text: `HOLD +${bonus}!`,
      color: '#ffd166',
      life: 0.52,
      maxLife: 0.52
    });
    spawnHoldSparks(tile.lane);
    spawnHoldSparks(tile.lane);

    hudScore.textContent = String(runScore);
    hudProgressFill.style.width = `${Math.round((hitNotesCount / totalSongNotes) * 100)}%`;
    queueHitEvent({
      kind: 'hold_complete',
      noteIndex: tile.id,
      full: Boolean(fullFinish),
      ticks: tile.holdTicksAwarded
    });
    flushHitEvents(false);

    if (hitNotesCount >= totalSongNotes) {
      triggerSongClear();
    }
  }

  function spawnHitEffects(lane, y, tier, pts, tile) {
    const laneW = cssWidth / 4;
    const cx = lane * laneW + laneW / 2;
    const color = tier === 'perfect' ? '#ffd166' : tier === 'aproape' ? '#00f5d4' : '#e2e8ff';
    const label = tier === 'perfect' ? `PERFECT! +${pts}` : tier === 'aproape' ? `APROAPE! +${pts}` : `MEH +${pts}`;

    beatLinePulse = Math.max(beatLinePulse, tier === 'perfect' ? 1.0 : tier === 'aproape' ? 0.68 : 0.38);
    hudBounceTimer = 0.13;

    // Expanding Beat Line ripple ring (dot/circle_light style)
    tapRipples.push({
      x: cx,
      y: beatLineY,
      color,
      life: 0.20,
      maxLife: 0.20,
      maxRadius: laneW * (tier === 'perfect' ? 0.62 : 0.48)
    });

    // Tile scale-pulse & flash fade (Piano Tiles 2 67ms->133ms 1.03->1.05 keyframe feel)
    if (tile) {
      const geo = getTileGeometry(tile);
      hitAnims.push({
        lane,
        headTop: geo.headTop,
        holdPx: tile.hold > 0 ? geo.holdPx : 0,
        color: LANE_COLORS[lane],
        tierColor: color,
        elapsed: 0,
        duration: 0.165
      });
    }

    floatingTexts.push({
      x: cx,
      y: Math.min(beatLineY - 26, y),
      text: label,
      color,
      life: 0.55,
      maxLife: 0.55
    });

    const count = tier === 'perfect' ? 14 : tier === 'aproape' ? 9 : 4;
    for (let i = 0; i < count; i += 1) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
      const speed = 90 + Math.random() * 190;
      particles.push({
        x: cx,
        y: beatLineY,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 40,
        size: tier === 'perfect' ? 4.5 : 3.5,
        color,
        life: 0.42,
        maxLife: 0.42
      });
    }
  }

  function findBestCandidateInLane(targetLane, tapY) {
    // Piano Tiles 2 speed-adaptive vertical hitbox padding:
    // Upper margin scales with scroll speed (~9.4%-26% of tileHeight), lower margin extends
    // up to 0.42 * tileHeight below the tile head; earliest tile (smallest t.time) wins.
    const approach = getEffectiveApproachTime(currentSong);
    const speedRatio = Math.min(2.8, Math.max(1.0, 1.15 / Math.max(0.45, approach)));
    const upperPad = Math.max(16, Math.round(tileHeight * 0.094 * speedRatio));
    const lowerPad = Math.max(22, Math.round(tileHeight * 0.42));

    let candidate = null;
    let candidateStripeY = 0;

    for (let i = 0; i < tiles.length; i += 1) {
      const t = tiles[i];
      if (t.hit || t.holding || t.lane !== targetLane) continue;

      const { stripeY, headTop, headBottom, topY } = getTileGeometry(t);
      if (headBottom < -upperPad) continue;

      const crossesBeatLine = headTop - upperPad <= beatLineY + 24 && headBottom + lowerPad >= beatLineY - 24;
      const directTileTap = tapY >= topY - upperPad && tapY <= headBottom + lowerPad;

      if (crossesBeatLine || directTileTap) {
        if (!candidate || t.time < candidate.time) {
          candidate = t;
          candidateStripeY = stripeY;
        }
      }
    }
    return candidate ? { candidate, candidateStripeY } : null;
  }

  function handleLaneTap(lane, tapX, tapY, pointerId) {
    if (!runActive || !currentSong || !stageReady) return;

    laneFlash[lane] = 1.0;
    if (transitionBreather) return;

    let match = findBestCandidateInLane(lane, tapY);
    let hitLane = lane;

    // Horizontal lane-edge forgiveness (Piano Tiles 2 adjacent-border snap):
    // If finger landed within 11% of a lane divider and the tapped lane has no candidate,
    // check the neighboring lane so rapid finger rolls don't misfire on pixel borders.
    if (!match) {
      const laneW = cssWidth / 4;
      const posInLane = tapX - lane * laneW;
      const borderTol = laneW * 0.11;
      let neighborLane = -1;
      if (posInLane <= borderTol && lane > 0) {
        neighborLane = lane - 1;
      } else if (posInLane >= laneW - borderTol && lane < 3) {
        neighborLane = lane + 1;
      }
      if (neighborLane !== -1) {
        const neighborMatch = findBestCandidateInLane(neighborLane, tapY);
        if (neighborMatch) {
          match = neighborMatch;
          hitLane = neighborLane;
          laneFlash[hitLane] = 1.0;
        }
      }
    }

    if (!match) {
      const laneW = cssWidth / 4;
      missRings.push({
        x: lane * laneW + laneW / 2,
        y: tapY,
        life: 0.4,
        maxLife: 0.4
      });
      missBlink = {
        lane,
        headTop: tapY - tileHeight * 0.5,
        holdPx: 0,
        life: 0.38,
        maxLife: 0.38
      };
      if (liveConfig.rules.suddenDeathEmptyLane !== false) {
        handleMistake('Tapped an empty lane!', lane * laneW + laneW / 2, tapY - 14);
      } else {
        combo = 0;
        hudCombo.textContent = '0x';
        triggerHaptic([18, 20, 22]);
        queueHitEvent({ kind: 'combo_break' });
        audio.playSfx('meh');
        floatingTexts.push({ x: lane * laneW + laneW / 2, y: tapY - 12, text: 'EMPTY!', color: '#ff3b5c', life: 0.45, maxLife: 0.45 });
      }
      return;
    }

    const { candidate, candidateStripeY } = match;
    const dist = Math.abs(candidateStripeY - beatLineY);
    let tier = 'meh';
    let pts = liveConfig.scoring.mehPoints;
    if (dist <= liveConfig.scoring.perfectTolerancePx) {
      tier = 'perfect';
      pts = liveConfig.scoring.perfectPoints;
      runStats.perfect += 1;
    } else if (dist <= liveConfig.scoring.aproapeTolerancePx) {
      tier = 'aproape';
      pts = liveConfig.scoring.aproapePoints;
      runStats.aproape += 1;
    } else {
      runStats.meh += 1;
    }

    combo += 1;
    const mult = getComboMultiplier(combo);
    const awardedPts = pts * mult;
    runScore += awardedPts;
    if (combo > maxCombo) maxCombo = combo;
    queueHitEvent({
      kind: 'tap',
      noteIndex: candidate.id,
      tier
    });

    audio.playNote(candidate.midi, candidate.hold > 0 ? candidate.hold : candidate.dur, currentSong.synthVoice, tier);
    audio.playSfx(tier);

    // Combo milestone VFX + SFX triggers (Priority: Fashion 17x -> MJ 10x -> Sunshine 5x)
    const vf = liveConfig.vfx || {};
    let triggeredComboVfx = false;
    if (isTutorial && (combo === 4 || combo === 8 || combo === 12 || combo === 16)) {
      audio.playSfx(combo >= 12 ? 'combo30' : 'combo15');
      showTutorialCornerPopup(`${combo}x OIIA!`, 2300);
      triggeredComboVfx = true;
    } else if (!isTutorial && vf.enabled !== false && combo > 0) {
      const fashionEvery = Math.max(1, Math.round(Number(vf.fashionEvery) || 17));
      const mjEvery = Math.max(1, Math.round(Number(vf.mjEvery) || 10));
      const sunshineEvery = Math.max(1, Math.round(Number(vf.sunshineEvery) || 5));

      if (vf.fashionEnabled !== false && combo % fashionEvery === 0) {
        showComboVfxPopup('combo_fashion', `${combo}x FASHION!`, 2450);
        triggeredComboVfx = true;
      } else if (vf.mjEnabled !== false && combo % mjEvery === 0) {
        showComboVfxPopup('combo_mj', `${combo}x!`, 2150);
        triggeredComboVfx = true;
      } else if (vf.sunshineEnabled !== false && combo % sunshineEvery === 0) {
        showComboVfxPopup('combo_sunshine', `${combo}x SUNSHINE!`, 3050);
        triggeredComboVfx = true;
      }
    }

    // Tactile micro-haptics synchronized to accuracy & milestones
    if (triggeredComboVfx) {
      triggerHaptic([12, 20, 16]);
    } else if (tier === 'perfect') {
      triggerHaptic(9);
    } else if (tier === 'aproape') {
      triggerHaptic(5);
    }

    spawnHitEffects(hitLane, candidateStripeY, tier, awardedPts, candidate.hold > 0 ? null : candidate);

    if (candidate.hold > 0) {
      // Hold tile stays active until held to completion (or released cleanly near tail)
      candidate.holding = true;
      candidate.holdPointerId = pointerId;
      candidate.holdProgress = 0;
      candidate.holdTicksAwarded = 0;
      hudScore.textContent = String(runScore);
      updateComboUI();
      sendProgress(false);
      return;
    }

    candidate.hit = true;
    hitNotesCount += 1;

    hudScore.textContent = String(runScore);
    updateComboUI();
    hudProgressFill.style.width = `${Math.round((hitNotesCount / totalSongNotes) * 100)}%`;

    sendProgress(false);

    if (hitNotesCount >= totalSongNotes) {
      triggerSongClear();
    }
  }

  canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    audio.unlock();

    if (!runActive) return;

    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const lane = Math.min(3, Math.max(0, Math.floor((x / cssWidth) * 4)));

    pointerToLane.set(e.pointerId, lane);
    laneActivePointers[lane].add(e.pointerId);
    handleLaneTap(lane, x, y, e.pointerId);
  }, { passive: false });

  canvas.addEventListener('pointermove', (e) => {
    if (!runActive) return;
    const oldLane = pointerToLane.get(e.pointerId);
    if (oldLane === undefined) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const newLane = Math.min(3, Math.max(0, Math.floor((x / cssWidth) * 4)));
    if (newLane !== oldLane) {
      laneActivePointers[oldLane].delete(e.pointerId);
      laneActivePointers[newLane].add(e.pointerId);
      pointerToLane.set(e.pointerId, newLane);
    }
  }, { passive: true });

  function releasePointer(e) {
    const lane = pointerToLane.get(e.pointerId);
    if (lane !== undefined) {
      laneActivePointers[lane].delete(e.pointerId);
      pointerToLane.delete(e.pointerId);
    }

    if (!runActive || !stageReady || transitionBreather) return;

    for (let i = 0; i < tiles.length; i += 1) {
      const t = tiles[i];
      if (!t.holding || t.holdPointerId !== e.pointerId) continue;

      const progress = Math.max(
        t.holdProgress,
        Math.max(0, (songTime - t.time) / Math.max(0.05, t.hold))
      );

      if (progress >= liveConfig.scoring.holdReleaseTolerance) {
        completeHoldTile(t, false);
      } else if (liveConfig.rules.suddenDeathEarlyRelease !== false) {
        t.holding = false;
        t.holdPointerId = null;
        t.hit = true;
        hitNotesCount += 1;
        hudProgressFill.style.width = `${Math.round((hitNotesCount / totalSongNotes) * 100)}%`;
        const laneW = cssWidth / 4;
        const died = handleMistake('Released hold tile too early!', t.lane * laneW + laneW / 2, beatLineY - 24);
        if (!died && hitNotesCount >= totalSongNotes) triggerSongClear();
      } else {
        t.holding = false;
        t.holdPointerId = null;
        t.hit = true;
        hitNotesCount += 1;
        combo = 0;
        hudCombo.textContent = '0x';
        hudProgressFill.style.width = `${Math.round((hitNotesCount / totalSongNotes) * 100)}%`;
        if (hitNotesCount >= totalSongNotes) triggerSongClear();
      }
      break;
    }
  }

  canvas.addEventListener('pointerup', releasePointer);
  canvas.addEventListener('pointercancel', releasePointer);
  canvas.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
  canvas.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  // ==========================================================================
  // Main 60fps Canvas Render & Sync Loop
  // ==========================================================================
  function updateAndRender(nowPerf) {
    const rawDt = (nowPerf - lastFramePerf) / 1000;
    lastFramePerf = nowPerf;
    const dt = Math.min(0.05, Math.max(0, rawDt));

    // Keep timers ticking smoothly in HUD/Lobby/Result
    const freePlay = isFreePlayActive();
    const rem = getLiveRemainingMs();
    const clockStr = (freePlay || isDraftTest) ? '∞ FREE' : formatClock(rem);
    if (uiScreen === 'playing') hudTimer.textContent = clockStr;
    if (uiScreen === 'lobby') lobbyTimer.textContent = clockStr;
    if (uiScreen === 'result') resultTimer.textContent = clockStr;

    if (runActive && !isTutorial && !isDraftTest && !freePlay && serverGameState.timerStatus === 'running' && rem <= 0) {
      finishRunTimeUp();
    }

    // Update gameplay clock & backing events (locked to Web Audio track clock when MP3 plays)
    if (runActive && currentSong && stageReady && !transitionBreather) {
      const trackTime = audio.getTrackTime();
      if (trackTime !== null) {
        songTime = trackTime;
      } else {
        songTime += dt * speedMultiplier;
      }

      if (isTutorial) {
        if (songTime < 3.6) {
          tutorialTip.textContent = 'TAP when the gold stripe hits the Beat Line!';
        } else if (songTime < 6.8) {
          tutorialTip.textContent = 'NEXT: Press & HOLD the glowing ▲ HOLD tile!';
        } else if (songTime < 9.7) {
          tutorialTip.textContent = 'Nice! Watch for one more ▲ HOLD tile!';
        } else {
          tutorialTip.textContent = 'Final O-I-I-A-I combo — finish strong!';
        }
      }

      while (nextBackingIdx < backingEvents.length && backingEvents[nextBackingIdx].time <= songTime) {
        audio.playBackingEvent(backingEvents[nextBackingIdx]);
        nextBackingIdx += 1;
      }

      // Update active hold tiles & check bottom-edge miss for unpressed tiles
      for (let i = 0; i < tiles.length; i += 1) {
        const t = tiles[i];
        if (t.hit) continue;

        if (t.holding) {
          laneFlash[t.lane] = 0.95;
          const elapsedHold = Math.max(0, songTime - t.time);
          t.holdProgress = Math.min(1, elapsedHold / Math.max(0.05, t.hold));

          const expectedTicks = Math.floor(elapsedHold / 0.12);
          while (t.holdTicksAwarded < expectedTicks && t.holdTicksAwarded < 20) {
            t.holdTicksAwarded += 1;
            runScore += liveConfig.scoring.holdTickPoints;
            hudScore.textContent = String(runScore);
            beatLinePulse = Math.max(beatLinePulse, 0.35);
            audio.playSfx('hold_tick');
            spawnHoldSparks(t.lane);
            sendProgress(false);
          }

          if (songTime >= t.time + t.hold - 0.04) {
            completeHoldTile(t, true);
          }
          continue;
        }

        const { headTop } = getTileGeometry(t);
        if (headTop > cssHeight) {
          t.hit = true;
          hitNotesCount += 1;
          hudProgressFill.style.width = `${Math.round((hitNotesCount / totalSongNotes) * 100)}%`;
          if (liveConfig.rules.suddenDeathMiss !== false) {
            missBlink = {
              lane: t.lane,
              headTop: cssHeight - tileHeight,
              holdPx: 0,
              life: 0.38,
              maxLife: 0.38
            };
            const laneW = cssWidth / 4;
            const died = handleMistake('Missed a tile!', t.lane * laneW + laneW / 2, cssHeight - 50);
            if (died) break;
            if (hitNotesCount >= totalSongNotes) {
              triggerSongClear();
              break;
            }
          } else {
            combo = 0;
            hudCombo.textContent = '0x';
            queueHitEvent({ kind: 'combo_break' });
            if (hitNotesCount >= totalSongNotes) {
              triggerSongClear();
              break;
            }
          }
        }
      }
    }

    // Decay lane flashes
    for (let l = 0; l < 4; l += 1) {
      if (laneActivePointers[l].size > 0) {
        laneFlash[l] = 0.85;
      } else {
        laneFlash[l] = Math.max(0, laneFlash[l] - dt * 4.5);
      }
    }

    // Update particles, floating texts, miss rings
    for (let i = particles.length - 1; i >= 0; i -= 1) {
      const p = particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        particles.splice(i, 1);
      } else {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy += 320 * dt;
      }
    }

    for (let i = floatingTexts.length - 1; i >= 0; i -= 1) {
      const f = floatingTexts[i];
      f.life -= dt;
      if (f.life <= 0) {
        floatingTexts.splice(i, 1);
      } else {
        f.y -= 48 * dt;
      }
    }

    for (let i = missRings.length - 1; i >= 0; i -= 1) {
      const r = missRings[i];
      r.life -= dt;
      if (r.life <= 0) missRings.splice(i, 1);
    }

    for (let i = hitAnims.length - 1; i >= 0; i -= 1) {
      const a = hitAnims[i];
      a.elapsed += dt;
      if (a.elapsed >= a.duration) hitAnims.splice(i, 1);
    }

    for (let i = tapRipples.length - 1; i >= 0; i -= 1) {
      const r = tapRipples[i];
      r.life -= dt;
      if (r.life <= 0) tapRipples.splice(i, 1);
    }

    if (beatLinePulse > 0) {
      beatLinePulse = Math.max(0, beatLinePulse - dt * 7.2);
    }

    if (hudBounceTimer > 0) {
      hudBounceTimer = Math.max(0, hudBounceTimer - dt);
      const bump = 1 + 0.14 * (hudBounceTimer / 0.14);
      hudCombo.style.transform = `scale(${bump.toFixed(3)})`;
      hudScore.style.transform = `scale(${(1 + 0.08 * (hudBounceTimer / 0.14)).toFixed(3)})`;
    } else if (hudCombo.style.transform) {
      hudCombo.style.transform = '';
      hudScore.style.transform = '';
    }

    if (missBlink) {
      missBlink.life -= dt;
      if (missBlink.life <= 0) missBlink = null;
    }

    if (screenShakeTimer > 0) {
      screenShakeTimer = Math.max(0, screenShakeTimer - dt);
    }

    // Render background & 4 lanes (with crisp micro-shake on life loss)
    ctx.save();
    if (screenShakeTimer > 0) {
      const mag = (screenShakeTimer / 0.20) * 6;
      ctx.translate((Math.random() - 0.5) * mag * 2, (Math.random() - 0.5) * mag * 1.4);
    }
    ctx.fillStyle = '#070914';
    ctx.fillRect(-10, -10, cssWidth + 20, cssHeight + 20);

    const laneW = cssWidth / 4;
    for (let l = 0; l < 4; l += 1) {
      const lx = l * laneW;
      ctx.fillStyle = l % 2 === 0 ? '#0a0e22' : '#0d1229';
      ctx.fillRect(lx, 0, laneW, cssHeight);

      if (laneFlash[l] > 0.01) {
        const grad = ctx.createLinearGradient(0, beatLineY - 220, 0, cssHeight);
        grad.addColorStop(0, 'rgba(255,255,255,0)');
        grad.addColorStop(0.75, `${LANE_COLORS[l]}44`);
        grad.addColorStop(1, `${LANE_COLORS[l]}18`);
        ctx.fillStyle = grad;
        ctx.fillRect(lx, 0, laneW, cssHeight);
      }

      if (l > 0) {
        ctx.strokeStyle = 'rgba(130, 160, 255, 0.14)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(lx, 0);
        ctx.lineTo(lx, cssHeight);
        ctx.stroke();
      }
    }

    // Beat Line at bottom of screen (single target line to align tile zones with)
    const perfTol = Math.max(4, Number((liveConfig.scoring && liveConfig.scoring.perfectTolerancePx) || 22));
    const aproapeTol = Math.max(perfTol + 4, Number((liveConfig.scoring && liveConfig.scoring.aproapeTolerancePx) || 55));

    if (beatLinePulse > 0.05) {
      ctx.fillStyle = `rgba(0, 245, 212, ${(0.12 + beatLinePulse * 0.22).toFixed(3)})`;
      ctx.fillRect(0, beatLineY - 8, cssWidth, 16);
    }

    const lineHalf = 2 + beatLinePulse * 2.5;
    ctx.fillStyle = '#00f5d4';
    ctx.fillRect(0, beatLineY - lineHalf, cssWidth, lineHalf * 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.fillRect(0, beatLineY - 0.75, cssWidth, 1.5);

    function drawTileAccuracyZones(tx, tHeadTop, tW, tStripeY) {
      // Draw full APROAPE & PERFECT zones centered on stripeY (never clipped at tile edges)
      const aTop = tStripeY - aproapeTol;
      const aHeight = aproapeTol * 2;
      ctx.fillStyle = 'rgba(56, 182, 255, 0.20)';
      ctx.beginPath();
      ctx.roundRect(tx + 1, aTop, tW - 2, aHeight, 6);
      ctx.fill();
      ctx.strokeStyle = 'rgba(56, 182, 255, 0.55)';
      ctx.lineWidth = 1;
      ctx.stroke();

      const pTop = tStripeY - perfTol;
      const pHeight = perfTol * 2;
      ctx.fillStyle = 'rgba(255, 209, 102, 0.28)';
      ctx.beginPath();
      ctx.roundRect(tx + 1, pTop, tW - 2, pHeight, 5);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 209, 102, 0.78)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // Draw Tiles (Normal Tap Tiles + Long Hold Tiles)
    if (runActive && currentSong && stageReady) {
      const padX = Math.max(5, Math.round(laneW * 0.08));
      const tileW = laneW - padX * 2;

      for (let i = 0; i < tiles.length; i += 1) {
        const t = tiles[i];
        if (t.hit) continue;

        const { stripeY, headTop, headBottom, topY, holdPx } = getTileGeometry(t);
        if (headBottom < -10 || topY > cssHeight + 10) continue;

        const x = t.lane * laneW + padX;
        const laneColor = LANE_COLORS[t.lane];

        if (t.hold > 0) {
          // Hold Tile: glowing pillar extending UP from the head to topY
          const drawBottom = t.holding ? Math.min(headBottom, beatLineY) : headBottom;
          const pillarHeight = Math.max(12, drawBottom - topY);

          const pillarGrad = ctx.createLinearGradient(0, topY, 0, drawBottom);
          if (t.holding) {
            pillarGrad.addColorStop(0, `${laneColor}aa`);
            pillarGrad.addColorStop(1, '#ffd166ee');
          } else {
            pillarGrad.addColorStop(0, `${laneColor}44`);
            pillarGrad.addColorStop(1, '#1d2a5cdd');
          }

          ctx.fillStyle = pillarGrad;
          ctx.strokeStyle = t.holding ? '#ffd166' : laneColor;
          ctx.lineWidth = t.holding ? 3 : 2;
          ctx.beginPath();
          ctx.roundRect(x, topY, tileW, pillarHeight, 10);
          ctx.fill();
          ctx.stroke();

          // Glowing center guide rail along hold pillar
          const railX = x + tileW / 2 - 4;
          ctx.fillStyle = t.holding ? '#ffffff' : `${laneColor}aa`;
          ctx.beginPath();
          ctx.roundRect(railX, topY + 10, 8, Math.max(6, pillarHeight - 22), 4);
          ctx.fill();

          // Top rounded release cap
          ctx.fillStyle = t.holding ? '#ffffff' : laneColor;
          ctx.beginPath();
          ctx.roundRect(x + 8, topY + 4, tileW - 16, 6, 3);
          ctx.fill();

          if (!t.holding) {
            // Solid Head Cap at bottom of hold tile with APROAPE/PERFECT zones + sweet-spot stripe
            ctx.fillStyle = '#18224a';
            ctx.beginPath();
            ctx.roundRect(x, headTop, tileW, tileHeight, 10);
            ctx.fill();

            drawTileAccuracyZones(x, headTop, tileW, stripeY);

            ctx.strokeStyle = laneColor;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.roundRect(x, headTop, tileW, tileHeight, 10);
            ctx.stroke();

            // HOLD badge inside pillar just above head
            if (holdPx > 26) {
              ctx.fillStyle = '#ffffff';
              ctx.font = '900 11px -apple-system, BlinkMacSystemFont, sans-serif';
              ctx.textAlign = 'center';
              ctx.fillText('▲ HOLD', x + tileW / 2, headTop - 8);
            }

            // Random Sweet-Spot Stripe on Hold Head
            ctx.fillStyle = '#ffd166';
            ctx.fillRect(x + 2, stripeY - 3.5, tileW - 4, 7);
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(x + 4, stripeY - 1, tileW - 8, 2);
            ctx.fillStyle = '#ff2e93';
            ctx.fillRect(x - 2, stripeY - 5, 5, 10);
            ctx.fillRect(x + tileW - 3, stripeY - 5, 5, 10);
          } else {
            // Active holding energy glow right on the Beat Line
            ctx.fillStyle = '#ffd166';
            ctx.beginPath();
            ctx.roundRect(x - 2, beatLineY - 6, tileW + 4, 12, 6);
            ctx.fill();
          }
          continue;
        }

        // Standard Single-Tap Tile
        ctx.fillStyle = t.tag === 'clap' ? '#261a4a' : '#18224a';
        ctx.beginPath();
        ctx.roundRect(x, headTop, tileW, tileHeight, 10);
        ctx.fill();

        // Inner top sheen
        ctx.fillStyle = t.tag === 'clap' ? '#ff2e9344' : `${laneColor}28`;
        ctx.fillRect(x + 3, headTop + 3, tileW - 6, 12);

        drawTileAccuracyZones(x, headTop, tileW, stripeY);

        ctx.strokeStyle = t.tag === 'clap' ? '#ff2e93' : laneColor;
        ctx.lineWidth = t.tag === 'clap' ? 2.6 : 2;
        ctx.beginPath();
        ctx.roundRect(x, headTop, tileW, tileHeight, 10);
        ctx.stroke();

        // Random Sweet-Spot Stripe
        ctx.fillStyle = '#ffd166';
        ctx.fillRect(x + 2, stripeY - 3.5, tileW - 4, 7);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(x + 4, stripeY - 1, tileW - 8, 2);

        // Side tick notches for rapid visual tracking
        ctx.fillStyle = '#ff2e93';
        ctx.fillRect(x - 2, stripeY - 5, 5, 10);
        ctx.fillRect(x + tileW - 3, stripeY - 5, 5, 10);
      }
    }

    // Draw hit micro-animations (Piano Tiles 2 67ms->150ms scale 1.0->1.05 & alpha fade)
    const animPadX = Math.max(5, Math.round(laneW * 0.08));
    const animBaseW = laneW - animPadX * 2;
    for (let i = 0; i < hitAnims.length; i += 1) {
      const a = hitAnims[i];
      const t = a.elapsed;
      let scale = 1.0;
      let alpha = 0.55;
      if (t <= 0.067) {
        const k = t / 0.067;
        scale = 1.0 + 0.03 * k;
        alpha = 0.55 * (1 - 0.05 * k);
      } else {
        const k = Math.min(1, (t - 0.067) / Math.max(0.01, a.duration - 0.067));
        scale = 1.03 + 0.025 * k;
        alpha = 0.595 * (1 - k);
      }
      const w = animBaseW * scale;
      const h = tileHeight * scale;
      const x = a.lane * laneW + animPadX - (w - animBaseW) * 0.5;
      const y = a.headTop - (h - tileHeight) * 0.5;
      ctx.save();
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.fillStyle = a.tierColor;
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, 10);
      ctx.fill();
      ctx.restore();
    }

    // Draw Beat Line expanding ripples
    for (let i = 0; i < tapRipples.length; i += 1) {
      const r = tapRipples[i];
      const prog = 1 - r.life / r.maxLife;
      const eased = 1 - (1 - prog) * (1 - prog);
      ctx.globalAlpha = 0.65 * (1 - prog);
      ctx.strokeStyle = r.color;
      ctx.lineWidth = 3 * (1 - prog) + 1;
      ctx.beginPath();
      ctx.arc(r.x, r.y, 12 + eased * r.maxRadius, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // Draw 4-blink miss tile cue (Piano Tiles 2 tile_miss Blink x4 style)
    if (missBlink) {
      const blinkPhase = (1 - missBlink.life / missBlink.maxLife) * 4;
      if (Math.floor(blinkPhase * 2) % 2 === 0) {
        const mx = missBlink.lane * laneW + animPadX;
        ctx.save();
        ctx.globalAlpha = 0.65;
        ctx.fillStyle = '#ff3b5c';
        ctx.beginPath();
        ctx.roundRect(mx, missBlink.headTop, animBaseW, tileHeight, 10);
        ctx.fill();
        ctx.restore();
      }
    }

    // Draw particles
    for (let i = 0; i < particles.length; i += 1) {
      const p = particles[i];
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Draw floating accuracy text
    ctx.textAlign = 'center';
    ctx.font = '900 15px -apple-system, BlinkMacSystemFont, sans-serif';
    for (let i = 0; i < floatingTexts.length; i += 1) {
      const f = floatingTexts[i];
      ctx.globalAlpha = Math.max(0, f.life / f.maxLife);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, f.y);
    }
    ctx.globalAlpha = 1;

    // Draw miss rings
    for (let i = 0; i < missRings.length; i += 1) {
      const r = missRings[i];
      const progress = 1 - r.life / r.maxLife;
      ctx.globalAlpha = 1 - progress;
      ctx.strokeStyle = '#ff3b5c';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(r.x, r.y, 16 + progress * 34, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.restore();

    requestAnimationFrame(updateAndRender);
  }

  // ==========================================================================
  // UI Event Bindings
  // ==========================================================================
  joinForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const cleaned = nicknameInput.value.trim().slice(0, 20);
    if (!cleaned) return;

    nickname = cleaned;
    team = teamInput ? teamInput.value.trim().slice(0, 14) : '';
    localStorage.setItem('beatline_nickname', nickname);
    localStorage.setItem('beatline_team', team);
    lobbyNickname.textContent = team ? `${nickname} · ${team}` : nickname;
    requestWakeLock();

    await audio.unlock();
    await audio.loadManifest();
    audio.preloadKnownAssets();
    preloadComboVfxGraphics();
    preloadAllBeatmaps();

    if (ws && ws.readyState === WebSocket.OPEN) {
      sendWs({ type: 'join', playerId, nickname, team });
    } else {
      connectWebSocket();
    }
    showScreen('lobby');
  });

  if (freeplaySongList) {
    freeplaySongList.addEventListener('click', (e) => {
      const btn = e.target.closest('.song-chip');
      if (!btn) return;
      selectedFreePlayStage = Number(btn.dataset.stage);
      renderFreePlaySongChips();
    });
  }

  startRunBtn.addEventListener('click', () => {
    startNewRun();
  });

  tutorialBtn.addEventListener('click', () => {
    startTutorialRun();
  });

  hudExitBtn.addEventListener('click', () => {
    exitTutorialToLobby();
  });

  restartRunBtn.addEventListener('click', () => {
    if (performance.now() - resultShownAt < RESTART_GUARD_MS) return;
    if (isTutorial) {
      startTutorialRun();
    } else {
      startNewRun();
    }
  });

  backLobbyBtn.addEventListener('click', () => {
    isTutorial = false;
    hideGifOverlay();
    showScreen('lobby');
    syncUiWithGameState();
  });

  changeNameBtn.addEventListener('click', () => {
    showScreen('join');
    setTimeout(() => nicknameInput.focus(), 50);
  });

  hudMuteBtn.addEventListener('click', toggleMute);
  lobbyMuteBtn.addEventListener('click', toggleMute);

  // ==========================================================================
  // Boot
  // ==========================================================================
  audio.loadManifest().then(() => {
    audio.preloadAudioKey('combo_mj');
    audio.preloadAudioKey('combo_sunshine');
    audio.preloadAudioKey('combo_fashion');
    preloadComboVfxGraphics();
  });
  connectWebSocket();
  updateMuteButtons();
  if (isDraftTest) {
    if (!nickname) nickname = 'Editor';
    lobbyNickname.textContent = nickname;
    showScreen('lobby');
    syncUiWithGameState();
  }
  requestAnimationFrame(updateAndRender);
})();

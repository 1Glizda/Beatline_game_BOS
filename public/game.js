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
      tileSfxVolume: 1.0,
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
  const hudPauseBtn = document.getElementById('hud-pause-btn');
  const hudExitBtn = document.getElementById('hud-exit-btn');
  const hudMuteBtn = document.getElementById('hud-mute-btn');
  const screenPause = document.getElementById('screen-pause');
  const pauseStageTitle = document.getElementById('pause-stage-title');
  const pauseComboVolSlider = document.getElementById('pause-combo-vol-slider');
  const pauseComboVolVal = document.getElementById('pause-combo-vol-val');
  const pauseResumeBtn = document.getElementById('pause-resume-btn');
  const pauseRestartBtn = document.getElementById('pause-restart-btn');
  const pauseLobbyBtn = document.getElementById('pause-lobby-btn');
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
  const lobbyLiteBtn = document.getElementById('lobby-lite-btn');
  const lobbyMuteBtn = document.getElementById('lobby-mute-btn');
  const comboVolSlider = document.getElementById('combo-vol-slider');
  const comboVolVal = document.getElementById('combo-vol-val');
  const startRunBtn = document.getElementById('start-run-btn');
  const tutorialBtn = document.getElementById('tutorial-btn');
  const editorLinkBtn = document.getElementById('editor-link-btn');
  const freeplayPicker = document.getElementById('freeplay-picker');
  const freeplaySongList = document.getElementById('freeplay-song-list');
  const tournamentPicker = document.getElementById('tournament-picker');
  const tournamentStageList = document.getElementById('tournament-stage-list');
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
  const resultScoreLabel = document.getElementById('result-score-label');
  const resultScore = document.getElementById('result-score');
  const resultBest = document.getElementById('result-best');
  const resultStage = document.getElementById('result-stage');
  const resultRank = document.getElementById('result-rank');
  const resultTimer = document.getElementById('result-timer');
  const resultStagePicker = document.getElementById('result-stage-picker');
  const resultStageList = document.getElementById('result-stage-list');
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

  // Per-stage device-persisted Tournament Progression
  const STORAGE_TOURNAMENT_KEY = 'beatline_tournament_v1';
  let stageBestScores = { 1: 0, 2: 0, 3: 0, 4: 0 };
  let overdriveBonus = 0;
  let unlockedStages = [1];
  let selectedTournamentStage = 1;
  let stageScore = 0;

  function sumStageScores(scoresObj) {
    if (!scoresObj) return 0;
    return (scoresObj[1] || 0) + (scoresObj[2] || 0) + (scoresObj[3] || 0) + (scoresObj[4] || 0);
  }

  function saveTournamentProgressToDevice() {
    try {
      localStorage.setItem(STORAGE_TOURNAMENT_KEY, JSON.stringify({
        resetEpoch: lastResetEpoch,
        stageBestScores,
        overdriveBonus,
        unlockedStages,
        selectedStage: selectedTournamentStage
      }));
    } catch (_) {}
  }

  function loadTournamentProgressFromDevice() {
    try {
      const raw = localStorage.getItem(STORAGE_TOURNAMENT_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return;
      if (typeof parsed.resetEpoch === 'number') {
        lastResetEpoch = parsed.resetEpoch;
      }
      if (parsed.stageBestScores && typeof parsed.stageBestScores === 'object') {
        for (const s of [1, 2, 3, 4]) {
          const v = Number(parsed.stageBestScores[s] || 0);
          stageBestScores[s] = Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0;
        }
      }
      if (typeof parsed.overdriveBonus === 'number' && Number.isFinite(parsed.overdriveBonus) && parsed.overdriveBonus >= 0) {
        overdriveBonus = Math.floor(parsed.overdriveBonus);
      }
      if (Array.isArray(parsed.unlockedStages) && parsed.unlockedStages.length > 0) {
        const clean = parsed.unlockedStages
          .map((n) => Number(n))
          .filter((n) => n >= 1 && n <= 4);
        if (clean.length > 0) {
          unlockedStages = Array.from(new Set(clean)).sort((a, b) => a - b);
        }
      }
      const sel = Number(parsed.selectedStage);
      if (unlockedStages.includes(sel)) {
        selectedTournamentStage = sel;
      } else {
        selectedTournamentStage = unlockedStages[unlockedStages.length - 1] || 1;
      }
      bestScore = sumStageScores(stageBestScores) + overdriveBonus;
      if (lobbyBest) lobbyBest.textContent = bestScore.toLocaleString();
    } catch (_) {}
  }

  function resetTournamentProgress(newEpoch) {
    lastResetEpoch = newEpoch;
    const first = getEnabledStandardStages()[0] || 1;
    stageBestScores = { 1: 0, 2: 0, 3: 0, 4: 0 };
    overdriveBonus = 0;
    unlockedStages = [first];
    selectedTournamentStage = first;
    bestScore = 0;
    if (lobbyBest) lobbyBest.textContent = '0';
    if (resultBest) resultBest.textContent = '0';
    saveTournamentProgressToDevice();
  }

  function unlockStageLocal(stg) {
    const n = Number(stg);
    if (!(n >= 1 && n <= 4)) return;
    if (!unlockedStages.includes(n)) {
      unlockedStages.push(n);
      unlockedStages.sort((a, b) => a - b);
    }
    saveTournamentProgressToDevice();
  }

  function commitCurrentStageScore() {
    if (isTutorial || isDraftTest) return;
    const stg = currentStage;
    if (stg >= 1 && stg <= 4) {
      if (speedMultiplier <= 1.001 && stageScore > (stageBestScores[stg] || 0)) {
        stageBestScores[stg] = stageScore;
      }
      bestScore = Math.max(bestScore, sumStageScores(stageBestScores) + overdriveBonus);
      if (lobbyBest) lobbyBest.textContent = bestScore.toLocaleString();
      saveTournamentProgressToDevice();
    }
  }

  function syncFromServerProgress(serverStageScores, serverUnlocked, serverBestScore, serverOverdriveBonus) {
    if (serverStageScores && typeof serverStageScores === 'object') {
      for (const s of [1, 2, 3, 4]) {
        const sv = Number(serverStageScores[s] || 0);
        if (Number.isFinite(sv) && sv >= 0) {
          stageBestScores[s] = Math.max(stageBestScores[s] || 0, Math.floor(sv));
        }
      }
    }
    if (typeof serverOverdriveBonus === 'number' && Number.isFinite(serverOverdriveBonus) && serverOverdriveBonus >= 0) {
      overdriveBonus = Math.max(overdriveBonus, Math.floor(serverOverdriveBonus));
    }
    if (Array.isArray(serverUnlocked) && serverUnlocked.length > 0) {
      const merged = new Set(unlockedStages);
      for (const n of serverUnlocked) {
        const v = Number(n);
        if (v >= 1 && v <= 4) merged.add(v);
      }
      unlockedStages = Array.from(merged).sort((a, b) => a - b);
    }
    if (!unlockedStages.includes(selectedTournamentStage)) {
      selectedTournamentStage = unlockedStages[unlockedStages.length - 1] || 1;
    }
    bestScore = Math.max(sumStageScores(stageBestScores) + overdriveBonus, Number(serverBestScore || 0));
    if (lobbyBest) lobbyBest.textContent = bestScore.toLocaleString();
    if (resultBest) resultBest.textContent = bestScore.toLocaleString();
    saveTournamentProgressToDevice();
  }

  function formatCompactScore(n) {
    const num = Number(n || 0);
    if (num <= 0) return '-';
    if (num >= 10000) return `${(num / 1000).toFixed(1)}k`;
    return num.toLocaleString();
  }

  loadTournamentProgressFromDevice();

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
    } else if (document.visibilityState === 'hidden') {
      // A call, notification or app switch mid-run: stop the song and hold the run on the pause card
      // instead of letting tiles fall unseen (pauseRun ignores this outside a live, unpaused run)
      pauseRun();
    }
  });

  // Same query as the "Rotate your phone" cover in tactile.css: the cover hides the field, so the run must stop under it
  const sidewaysPhone = window.matchMedia('(orientation: landscape) and (pointer: coarse) and (max-height: 520px)');
  sidewaysPhone.addEventListener('change', (e) => { if (e.matches) pauseRun(); });

  let ws = null;
  let wsConnected = false;
  let reconnectTimer = null;
  let barajSpectatorsActive = false;
  let lastBarajSyncAt = 0;
  let lastBarajLanesMask = -1;
  let currentStageSeed = 1;

  function makeSeededRng(seed) {
    let a = (seed >>> 0) || 1;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function shouldStreamBarajTelemetry() {
    return !isTutorial && !isDraftTest && (barajSpectatorsActive || serverGameState.tieBreakerMode);
  }

  function getPressedLanesMask() {
    return (laneActivePointers[0].size > 0 ? 1 : 0) |
      (laneActivePointers[1].size > 0 ? 2 : 0) |
      (laneActivePointers[2].size > 0 ? 4 : 0) |
      (laneActivePointers[3].size > 0 ? 8 : 0);
  }

  function emitBarajEvent(action, lane = 0, tier = '', noteIndex = -1) {
    if (!shouldStreamBarajTelemetry()) return;
    const payload = {
      type: 'baraj_event',
      stage: currentStage,
      songTime: Math.round(songTime * 1000) / 1000,
      speed: speedMultiplier,
      lane,
      action,
      tier,
      noteIndex,
      score: stageScore,
      combo,
      lives
    };
    if (action === 'start') {
      payload.seed = currentStageSeed;
    }
    sendWs(payload);
  }

  function emitBarajSync(nowPerf, forceOnLaneChange = false) {
    if (!shouldStreamBarajTelemetry()) return;
    const mask = getPressedLanesMask();
    const laneChanged = forceOnLaneChange && mask !== lastBarajLanesMask;
    if (!laneChanged && nowPerf - lastBarajSyncAt < 160) return;
    if (laneChanged && nowPerf - lastBarajSyncAt < 45) return;
    lastBarajSyncAt = nowPerf;
    lastBarajLanesMask = mask;
    sendWs({
      type: 'baraj_sync',
      stage: currentStage,
      songTime: Math.round(songTime * 1000) / 1000,
      speed: speedMultiplier,
      lanes: mask,
      score: stageScore,
      combo,
      lives,
      progress: totalSongNotes > 0 ? Math.round((hitNotesCount / totalSongNotes) * 1000) / 1000 : 0
    });
  }

  let serverGameState = {
    timerStatus: 'idle',
    remainingMs: 300000,
    tieBreakerMode: false,
    resetEpoch: 0,
    syncedAtPerf: performance.now()
  };

  // Canvas geometry & mobile performance state
  const IS_MOBILE = (typeof navigator !== 'undefined') && (
    (navigator.maxTouchPoints || 0) > 0 || /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '')
  );
  let liteMode = localStorage.getItem('beatline_lite_mode') === '1';
  let adaptiveLowDpr = false;
  let slowFrameStreak = 0;

  let cssWidth = window.innerWidth;
  let cssHeight = window.innerHeight;
  let canvasRectLeft = 0;
  let canvasRectTop = 0;
  let dpr = 1;
  let beatLineY = Math.round(cssHeight * 0.80);
  let tileHeight = 130;
  let cachedTilePadX = 6;
  let cachedTileW = 80;
  let bgNeedsStaticPaint = true;

  // Offscreen caches (zero per-frame gradients or rounded-rect path rebuilds)
  const bgCanvas = document.createElement('canvas');
  const bgCtx = bgCanvas.getContext('2d', { alpha: false });
  const laneFlashGrads = [null, null, null, null];
  const tileSprites = [null, null, null, null];
  const holdHeadSprites = [null, null, null, null];
  let clapTileSprite = null;
  const releaseCapSprites = [];
  const releaseCapLitSprites = [];
  let stripeZoneSprite = null;
  let stripeZoneHalfH = 60;
  const TILE_SPRITE_PAD = 4;
  const STRIPE_SPRITE_PAD_X = 4;

  // Cached DOM state to eliminate 60fps DOM thrashing
  let lastHudTimerStr = '';
  let lastLobbyTimerStr = '';
  let lastResultTimerStr = '';
  let lastHudScoreVal = -1;
  let lastHudComboVal = -1;
  let lastHudMultVal = -1;
  let lastHudProgressQ = -1;
  let lastTutorialTipText = '';

  function setHudScore(val) {
    if (val === lastHudScoreVal) return;
    lastHudScoreVal = val;
    hudScore.textContent = String(val);
  }

  function setHudProgress(ratio) {
    const clamped = Math.max(0, Math.min(1, ratio || 0));
    const q = Math.round(clamped * 200); // 0.5% granularity avoids pointless style writes
    if (q === lastHudProgressQ) return;
    lastHudProgressQ = q;
    hudProgressFill.style.transform = `scaleX(${(q / 200).toFixed(4)})`;
  }

  function setTutorialTip(text) {
    if (text === lastTutorialTipText) return;
    lastTutorialTipText = text;
    tutorialTip.textContent = text;
  }

  function computeTargetDpr() {
    if (liteMode || adaptiveLowDpr) return 1;
    const raw = window.devicePixelRatio || 1;
    return IS_MOBILE ? Math.min(raw, 1.5) : Math.min(raw, 2);
  }

  function syncLiteButtonUI() {
    document.body.classList.toggle('lite-mode', liteMode);
    if (lobbyLiteBtn) {
      lobbyLiteBtn.classList.toggle('active', liteMode);
      lobbyLiteBtn.setAttribute('aria-pressed', liteMode ? 'true' : 'false');
      lobbyLiteBtn.textContent = liteMode ? 'Lite ON' : 'Lite';
    }
  }

  function setLiteMode(enabled) {
    liteMode = Boolean(enabled);
    localStorage.setItem('beatline_lite_mode', liteMode ? '1' : '0');
    syncLiteButtonUI();
    resizeCanvas();
  }

  // Active Run State
  let uiScreen = 'join'; // 'join' | 'lobby' | 'playing' | 'result'
  let runActive = false;
  let isTutorial = false;
  let isDraftTest = false;
  let draftBeatmap = null;
  let selectedFreePlayStage = 1;
  let stageReady = false;
  let runPaused = false;
  let pausedSongTime = 0;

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
    if (combo !== lastHudComboVal) {
      lastHudComboVal = combo;
      hudCombo.textContent = `${combo}x`;
      hudCombo.classList.toggle('is-zero', combo < 2); // a combo starts meaning something at 2
    }
    if (!hudMultBadge) return;
    const m = getComboMultiplier(combo);
    if (m !== lastHudMultVal) {
      lastHudMultVal = m;
      if (m > 1) {
        hudMultBadge.textContent = `${m}x`;
        hudMultBadge.classList.remove('hidden');
        hudMultBadge.classList.toggle('tier-3', m >= 3);
      } else {
        hudMultBadge.classList.add('hidden');
        hudMultBadge.classList.remove('tier-3');
      }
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
  let pendingTrackAudioKey = null;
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
    if (lives > 0) addFloatingText(fx, fy, '-1 LIFE', '#ff3b5c', 0.65);

    if (lives <= 0) {
      triggerFail(reasonText);
      return true;
    }

    if (liteMode) screenShakeTimer = 0;
    const approxLane = typeof xPos === 'number' ? Math.min(3, Math.max(0, Math.floor((xPos / Math.max(1, cssWidth)) * 4))) : 0;
    emitBarajEvent('life_lost', approxLane);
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

  // "20-Minute" from the host's configured trial length, so the copy never contradicts the clock
  function trialLabel() {
    const sec = Number(liveConfig.trialDurationSec) || 300;
    return sec % 60 === 0 ? `${sec / 60}-Minute` : `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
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
    if (liveConfig.rules && typeof liveConfig.rules.tileSfxVolume === 'number') {
      audio.setTileSfxVolume(liveConfig.rules.tileSfxVolume);
    }
    if (currentSong) {
      updateStageTileGeometry(true);
    } else {
      rebuildTileSpriteCache();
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

  // Zero-GC Fixed-Size Object Pools (O(1) swap-remove, zero splice churn)
  const MAX_PARTICLES = IS_MOBILE ? 36 : 64;
  const particlePool = Array.from({ length: MAX_PARTICLES }, () => ({ x: 0, y: 0, vx: 0, vy: 0, size: 3, color: '#fff', life: 0, maxLife: 1 }));
  let particleCount = 0;

  const MAX_TEXTS = 16;
  const textPool = Array.from({ length: MAX_TEXTS }, () => ({ x: 0, y: 0, text: '', color: '#fff', life: 0, maxLife: 1 }));
  let textCount = 0;

  const MAX_MISS_RINGS = 8;
  const missRingPool = Array.from({ length: MAX_MISS_RINGS }, () => ({ x: 0, y: 0, life: 0, maxLife: 1 }));
  let missRingCount = 0;

  const MAX_HIT_ANIMS = 12;
  const hitAnimPool = Array.from({ length: MAX_HIT_ANIMS }, () => ({ lane: 0, headTop: 0, tierColor: '#fff', elapsed: 0, duration: 0.16 }));
  let hitAnimCount = 0;

  const MAX_RIPPLES = 12;
  const ripplePool = Array.from({ length: MAX_RIPPLES }, () => ({ x: 0, y: 0, color: '#fff', life: 0, maxLife: 1, maxRadius: 40 }));
  let rippleCount = 0;

  function resetVisualPools() {
    particleCount = 0;
    textCount = 0;
    missRingCount = 0;
    hitAnimCount = 0;
    rippleCount = 0;
  }

  function addParticle(x, y, vx, vy, size, color, life) {
    if (liteMode) return;
    let slot;
    if (particleCount < MAX_PARTICLES) {
      slot = particlePool[particleCount++];
    } else {
      slot = particlePool[0];
    }
    slot.x = x; slot.y = y; slot.vx = vx; slot.vy = vy;
    slot.size = size; slot.color = color; slot.life = life; slot.maxLife = life;
  }

  function addFloatingText(x, y, text, color, life) {
    const slot = textCount < MAX_TEXTS ? textPool[textCount++] : textPool[0];
    // Keep labels above the brass rail (the ivory keys would swallow them) and fully on screen
    const halfW = Math.min(cssWidth * 0.5, 7 + text.length * 5.5);
    slot.x = Math.max(halfW, Math.min(cssWidth - halfW, x));
    slot.y = Math.min(y, beatLineY - 28);
    slot.text = text; slot.color = color;
    slot.life = life; slot.maxLife = life;
  }

  function addMissRing(x, y, life) {
    if (liteMode) return;
    const slot = missRingCount < MAX_MISS_RINGS ? missRingPool[missRingCount++] : missRingPool[0];
    slot.x = x; slot.y = y; slot.life = life; slot.maxLife = life;
  }

  function addHitAnim(lane, headTop, tierColor, duration) {
    if (liteMode) return;
    const slot = hitAnimCount < MAX_HIT_ANIMS ? hitAnimPool[hitAnimCount++] : hitAnimPool[0];
    slot.lane = lane; slot.headTop = headTop; slot.tierColor = tierColor;
    slot.elapsed = 0; slot.duration = duration;
  }

  function addTapRipple(x, y, color, life, maxRadius) {
    if (liteMode) return;
    const slot = rippleCount < MAX_RIPPLES ? ripplePool[rippleCount++] : ripplePool[0];
    slot.x = x; slot.y = y; slot.color = color;
    slot.life = life; slot.maxLife = life; slot.maxRadius = maxRadius;
  }

  let firstActiveTileIdx = 0;
  let beatLinePulse = 0; // 0..1 glow spike on Beat Line
  let hudBounceTimer = 0;
  let missBlink = null; // { lane, headTop, holdPx, life, maxLife } 4-blink feedback

  const STATIC_TEAMS = ['Crtv', 'Comm', 'Sales', 'HR', 'Rnd', 'IT'];
  const matchedStaticTeam = STATIC_TEAMS.find((t) => t.toLowerCase() === team.toLowerCase());
  team = matchedStaticTeam || '';

  if (nickname) {
    nicknameInput.value = nickname;
  }
  if (teamInput) {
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
    const icon = audio.isMuted() ? '<svg class="ico" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4V5z"/><path d="m22 9-6 6M16 9l6 6"/></svg>' : '<svg class="ico" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4V5z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/></svg>';
    hudMuteBtn.innerHTML = icon;
    lobbyMuteBtn.innerHTML = icon;
  }

  function toggleMute() {
    audio.setMuted(!audio.isMuted());
    updateMuteButtons();
  }

  // Wipeout / stage clear: a neon banner drawn in HTML; a host-uploaded graphic still wins
  const VERDICTS = {
    fail: { title: 'Wipeout', sub: 'Your best score is saved', tone: 'fail' },
    song_clear: { title: 'Stage clear', sub: 'Keep the combo going', tone: 'clear' }
  };
  function showGifOverlay(key, durationMs = 1500, text = null) {
    const listed = audio.manifest && audio.manifest.gifs && audio.manifest.gifs[key];
    // the stock badge SVGs are replaced by the banner; any other file the host drops in still shows
    const custom = listed && !String(listed).split('?')[0].endsWith(`/${key}.svg`) ? listed : null;
    const v = VERDICTS[key];
    gifOverlayImg.hidden = Boolean(v && !custom);
    if (custom || !v) gifOverlayImg.src = audio.getGraphicUrl(key);
    gifOverlay.dataset.tone = v && !custom ? v.tone : '';
    if (v) {
      document.getElementById('verdict-title').textContent = (text && text.title) || v.title;
      document.getElementById('verdict-sub').textContent = (text && text.sub) || v.sub;
    }
    gifOverlay.style.setProperty('--verdict-dur', `${durationMs}ms`);
    gifOverlay.classList.add('hidden');
    void gifOverlay.offsetWidth;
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
    rebuildTileSpriteCache();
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

  function assignNonOverlappingOffsets(tileList, approachTime, seed) {
    if (!tileList.length) return;
    const rng = typeof seed === 'number' ? makeSeededRng(seed) : Math.random;
    const pxPerSec = beatLineY / approachTime;
    tileList[0].stripeOffset = 0.2 + rng() * 0.6;

    for (let i = 1; i < tileList.length; i += 1) {
      const prevEnd = tileList[i - 1].time + (tileList[i - 1].hold || 0);
      const deltaPx = (tileList[i].time - prevEnd) * pxPerSec;
      const slack = (deltaPx - LEVEL_GAP_PX) / tileHeight - 1;
      const lo = Math.max(0.2, tileList[i - 1].stripeOffset - slack);
      const safeLo = Math.min(0.8, lo);
      tileList[i].stripeOffset = safeLo + rng() * (0.8 - safeLo);
    }
  }

  function drawRoundedRectPath(targetCtx, x, y, w, h, r) {
    if (typeof targetCtx.roundRect === 'function') {
      targetCtx.beginPath();
      targetCtx.roundRect(x, y, w, h, r);
      return;
    }
    const rad = Math.min(r, w * 0.5, h * 0.5);
    targetCtx.beginPath();
    targetCtx.moveTo(x + rad, y);
    targetCtx.lineTo(x + w - rad, y);
    targetCtx.quadraticCurveTo(x + w, y, x + w, y + rad);
    targetCtx.lineTo(x + w, y + h - rad);
    targetCtx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
    targetCtx.lineTo(x + rad, y + h);
    targetCtx.quadraticCurveTo(x, y + h, x, y + h - rad);
    targetCtx.lineTo(x, y + rad);
    targetCtx.quadraticCurveTo(x, y, x + rad, y);
    targetCtx.closePath();
  }

  function buildSingleTileSprite(fillColor, sheenColor, borderColor, borderWidth) {
    const c = document.createElement('canvas');
    const w = Math.max(12, cachedTileW);
    const h = Math.max(24, tileHeight);
    const pad = TILE_SPRITE_PAD;
    c.width = Math.ceil((w + pad * 2) * dpr);
    c.height = Math.ceil((h + pad * 2) * dpr);
    const sctx = c.getContext('2d');
    sctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    sctx.fillStyle = fillColor;
    drawRoundedRectPath(sctx, pad, pad, w, h, 10);
    sctx.fill();

    // Subtle top highlight sheen
    sctx.fillStyle = sheenColor;
    sctx.fillRect(pad + 3, pad + 3, w - 6, 10);

    sctx.strokeStyle = borderColor;
    sctx.lineWidth = borderWidth;
    drawRoundedRectPath(sctx, pad, pad, w, h, 10);
    sctx.stroke();

    return c;
  }

  function rebuildTileSpriteCache() {
    const laneW = cssWidth / 4;
    cachedTilePadX = Math.max(5, Math.round(laneW * 0.08));
    cachedTileW = Math.max(16, laneW - cachedTilePadX * 2);

    const HOLD_BG_TINTS = ['#0b2426', '#0d1f33', '#291026', '#251c0d'];
    for (let l = 0; l < 4; l += 1) {
      const col = LANE_COLORS[l];
      tileSprites[l] = buildSingleTileSprite('#151d36', `${col}26`, col, 2);

      // Per-lane Hold Head sprite (lane-colored border + tinted body + lane-colored ▲ HOLD pill)
      const hc = buildSingleTileSprite(HOLD_BG_TINTS[l], `${col}40`, col, 2.6);
      const hctx = hc.getContext('2d');
      const pad = TILE_SPRITE_PAD;
      const pillW = Math.min(cachedTileW - 10, 56);
      const pillH = 16;
      const px = pad + (cachedTileW - pillW) * 0.5;
      const py = pad + 5;
      hctx.fillStyle = col;
      drawRoundedRectPath(hctx, px, py, pillW, pillH, 6);
      hctx.fill();
      hctx.fillStyle = l === 2 ? '#ffffff' : '#070a12';
      hctx.font = '900 10px -apple-system, BlinkMacSystemFont, sans-serif';
      hctx.textAlign = 'center';
      hctx.textBaseline = 'middle';
      hctx.fillText('▲ HOLD', pad + cachedTileW * 0.5, py + pillH * 0.5 + 0.5);
      holdHeadSprites[l] = hc;

      // RELEASE pill at the end of the hold: outlined while it comes down, filled when it is time to let go
      const capW = Math.min(cachedTileW - 6, 76);
      const capH = 22;
      for (const lit of [false, true]) {
        const cp = document.createElement('canvas');
        cp.width = Math.ceil((capW + 8) * dpr);
        cp.height = Math.ceil((capH + 8) * dpr);
        const cctx = cp.getContext('2d');
        cctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        cctx.fillStyle = lit ? col : '#0b0f1a';
        drawRoundedRectPath(cctx, 4, 4, capW, capH, capH / 2);
        cctx.fill();
        cctx.strokeStyle = lit ? '#ffffff' : col;
        cctx.lineWidth = 2;
        drawRoundedRectPath(cctx, 5, 5, capW - 2, capH - 2, capH / 2 - 1);
        cctx.stroke();
        cctx.fillStyle = lit ? (l === 2 ? '#ffffff' : '#070a12') : col;
        cctx.font = '900 9px -apple-system, BlinkMacSystemFont, sans-serif';
        cctx.textAlign = 'center';
        cctx.textBaseline = 'middle';
        cctx.fillText('RELEASE', 4 + capW / 2, 4 + capH / 2 + 0.5);
        (lit ? releaseCapLitSprites : releaseCapSprites)[l] = { canvas: cp, w: capW + 8, h: capH + 8 };
      }
    }
    clapTileSprite = buildSingleTileSprite('#24183d', '#ff2e9338', '#ff2e93', 2.5);

    // Pre-render accuracy zones + gold sweet-spot stripe + side notches
    const perfTol = Math.max(4, Number((liveConfig.scoring && liveConfig.scoring.perfectTolerancePx) || 22));
    const aproapeTol = Math.max(perfTol + 4, Number((liveConfig.scoring && liveConfig.scoring.aproapeTolerancePx) || 55));
    stripeZoneHalfH = Math.ceil(aproapeTol + 4);

    const sc = document.createElement('canvas');
    const sw = cachedTileW + STRIPE_SPRITE_PAD_X * 2;
    const sh = stripeZoneHalfH * 2;
    sc.width = Math.ceil(sw * dpr);
    sc.height = Math.ceil(sh * dpr);
    const sctx = sc.getContext('2d');
    sctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const cy = stripeZoneHalfH;
    const ox = STRIPE_SPRITE_PAD_X;
    const tw = cachedTileW;

    // APROAPE zone
    sctx.fillStyle = 'rgba(56, 182, 255, 0.16)';
    drawRoundedRectPath(sctx, ox + 1, cy - aproapeTol, tw - 2, aproapeTol * 2, 6);
    sctx.fill();
    sctx.strokeStyle = 'rgba(56, 182, 255, 0.45)';
    sctx.lineWidth = 1;
    sctx.stroke();

    // PERFECT zone
    sctx.fillStyle = 'rgba(255, 209, 102, 0.24)';
    drawRoundedRectPath(sctx, ox + 1, cy - perfTol, tw - 2, perfTol * 2, 5);
    sctx.fill();
    sctx.strokeStyle = 'rgba(255, 209, 102, 0.72)';
    sctx.lineWidth = 1;
    sctx.stroke();

    // Suggestive Target Line: glowing gold-white alignment bar framed by inward-pointing arrows (▸ ━━━ ◂)
    sctx.fillStyle = 'rgba(255, 209, 102, 0.32)';
    sctx.fillRect(ox + 2, cy - 5.5, tw - 4, 11);
    sctx.fillStyle = '#ffd166';
    sctx.fillRect(ox + 6, cy - 2.5, tw - 12, 5);
    sctx.fillStyle = '#ffffff';
    sctx.fillRect(ox + 8, cy - 0.9, tw - 16, 1.8);

    // Left inward aiming arrow (▸)
    sctx.fillStyle = '#ffffff';
    sctx.beginPath();
    sctx.moveTo(ox + 1, cy - 5.5);
    sctx.lineTo(ox + 9, cy);
    sctx.lineTo(ox + 1, cy + 5.5);
    sctx.closePath();
    sctx.fill();

    // Right inward aiming arrow (◂)
    sctx.beginPath();
    sctx.moveTo(ox + tw - 1, cy - 5.5);
    sctx.lineTo(ox + tw - 9, cy);
    sctx.lineTo(ox + tw - 1, cy + 5.5);
    sctx.closePath();
    sctx.fill();

    stripeZoneSprite = sc;
  }

  function rebuildBgAndLaneCache() {
    bgCanvas.width = Math.max(1, Math.floor(cssWidth * dpr));
    bgCanvas.height = Math.max(1, Math.floor(cssHeight * dpr));
    bgCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const laneW = cssWidth / 4;
    for (let l = 0; l < 4; l += 1) {
      const lx = l * laneW;
      bgCtx.fillStyle = l % 2 === 0 ? '#080c16' : '#0b101d';
      bgCtx.fillRect(lx, 0, laneW + 0.5, cssHeight);

      if (l > 0) {
        bgCtx.fillStyle = 'rgba(255, 255, 255, 0.06)';
        bgCtx.fillRect(Math.round(lx), 0, 1, cssHeight);
      }

      // Pre-create per-lane flash gradient once (zero per-frame gradient allocation)
      const grad = ctx.createLinearGradient(0, beatLineY - 210, 0, cssHeight);
      grad.addColorStop(0, 'rgba(255,255,255,0)');
      grad.addColorStop(0.75, `${LANE_COLORS[l]}36`);
      grad.addColorStop(1, `${LANE_COLORS[l]}12`);
      laneFlashGrads[l] = grad;
    }

    // Crisp static Beat Line baked into backdrop
    bgCtx.fillStyle = 'rgba(0, 245, 212, 0.14)';
    bgCtx.fillRect(0, beatLineY - 5, cssWidth, 10);
    bgCtx.fillStyle = '#00f5d4';
    bgCtx.fillRect(0, beatLineY - 2, cssWidth, 4);
    bgCtx.fillStyle = 'rgba(255, 255, 255, 0.9)';
    bgCtx.fillRect(0, beatLineY - 0.75, cssWidth, 1.5);

    bgNeedsStaticPaint = true;
  }

  function resizeCanvas() {
    // measure the fixed full-screen container: on iOS innerHeight lags behind the toolbar showing/hiding
    const box = (canvas.parentElement || document.documentElement).getBoundingClientRect();
    cssWidth = Math.round(box.width) || window.innerWidth;
    cssHeight = Math.round(box.height) || window.innerHeight;
    dpr = computeTargetDpr();

    canvas.width = Math.floor(cssWidth * dpr);
    canvas.height = Math.floor(cssHeight * dpr);
    canvas.style.width = `${cssWidth}px`;
    canvas.style.height = `${cssHeight}px`;

    const rect = canvas.getBoundingClientRect();
    canvasRectLeft = rect.left;
    canvasRectTop = rect.top;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    beatLineY = Math.round(cssHeight * 0.80);
    rebuildBgAndLaneCache();
    updateStageTileGeometry(true);
  }

  window.addEventListener('resize', resizeCanvas);
  window.addEventListener('orientationchange', () => setTimeout(resizeCanvas, 250));
  if (window.visualViewport) window.visualViewport.addEventListener('resize', resizeCanvas);
  syncLiteButtonUI();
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
      resetTournamentProgress(serverGameState.resetEpoch);
    }

    syncUiWithGameState();
  }

  function isFreePlayActive() {
    return Boolean(liveConfig.rules && liveConfig.rules.freePlayMode);
  }

  function isTournamentTimedMode() {
    return !isFreePlayActive() && !isDraftTest && !serverGameState.tieBreakerMode;
  }

  function renderTournamentStagePickers() {
    const showTournament = isTournamentTimedMode();
    if (tournamentPicker) {
      tournamentPicker.classList.toggle('hidden', !showTournament);
    }
    if (resultStagePicker) {
      resultStagePicker.classList.toggle('hidden', !showTournament || isTutorial);
    }
    if (!showTournament) return;

    if (!unlockedStages.includes(selectedTournamentStage)) {
      selectedTournamentStage = unlockedStages[unlockedStages.length - 1] || getEnabledStandardStages()[0] || 1;
    }

    const baseStages = serverGameState.tieBreakerMode ? [1, 2, 3, 4] : [1, 2, 3];
    const allStages = baseStages.filter((s) => {
      const cfg = liveConfig.songs && liveConfig.songs[String(s)];
      return !cfg || cfg.enabled !== false;
    });

    if (tournamentStageList) {
      tournamentStageList.textContent = '';
      for (const s of allStages) {
        const isUnlocked = unlockedStages.includes(s);
        const isActive = s === selectedTournamentStage;
        const sc = stageBestScores[s] || 0;
        const songCfg = liveConfig.songs && liveConfig.songs[String(s)];
        const title = (songCfg && songCfg.title) || `Stage ${s}`;

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `stage-card-btn${isActive ? ' active' : ''}${isUnlocked ? '' : ' locked'}`;
        btn.dataset.stage = String(s);
        btn.disabled = !isUnlocked;

        // Row: lane-coloured stage key | song + artist | best score or state
        const codeEl = document.createElement('span');
        codeEl.className = `stage-card-code lane-${(s - 1) % 4}`;
        codeEl.textContent = `S${s}`;
        const meta = document.createElement('span');
        meta.className = 'stage-card-meta';
        const titleEl = document.createElement('span');
        titleEl.className = 'stage-card-title';
        titleEl.textContent = title;
        const artistEl = document.createElement('span');
        artistEl.className = 'stage-card-artist';
        artistEl.textContent = (songCfg && songCfg.artist) || '';
        meta.appendChild(titleEl);
        meta.appendChild(artistEl);
        const scoreEl = document.createElement('span');
        scoreEl.className = `stage-card-score${sc > 0 ? '' : ' empty'}${isUnlocked ? '' : ' is-locked'}`;
        scoreEl.textContent = sc > 0 ? sc.toLocaleString() : (isUnlocked ? 'Ready' : 'Locked');

        btn.appendChild(codeEl);
        btn.appendChild(meta);
        btn.appendChild(scoreEl);
        tournamentStageList.appendChild(btn);
      }
    }

    if (resultStageList) {
      resultStageList.textContent = '';
      for (const s of allStages) {
        const isUnlocked = unlockedStages.includes(s);
        const isActive = s === selectedTournamentStage;
        const sc = stageBestScores[s] || 0;

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `result-stage-btn${isActive ? ' active' : ''}${isUnlocked ? '' : ' locked'}`;
        btn.dataset.stage = String(s);
        btn.disabled = !isUnlocked;

        const codeEl = document.createElement('span');
        codeEl.className = `rs-code stage-card-code lane-${(s - 1) % 4}`;
        codeEl.textContent = isUnlocked ? `S${s}` : ``;
        const scoreEl = document.createElement('span');
        scoreEl.className = 'rs-score';
        scoreEl.textContent = isUnlocked ? formatCompactScore(sc) : `S${s}`;

        btn.appendChild(codeEl);
        btn.appendChild(scoreEl);
        resultStageList.appendChild(btn);
      }
    }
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
    renderTournamentStagePickers();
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
      startRunBtn.textContent = 'PLAYTEST EDITED CHART';
      restartRunBtn.disabled = false;
      restartRunBtn.textContent = 'REPLAY DRAFT CHART';
      resultStatusNote.classList.remove('hidden');
      resultStatusNote.textContent = 'Editor Draft Test: return to /editor to tweak tiles or save.';
      return;
    }

    // No server: say so, instead of a stale "Waiting for Host" that sends people looking for the host
    if (!wsConnected && !isTutorial) {
      lobbyStatusMsg.textContent = wsLostOnce
        ? 'Not connected to the game. Check you are on the party Wi-Fi; it reconnects by itself.'
        : 'Connecting to the game…';
      lobbyStatusMsg.classList.add('ended');
      startRunBtn.disabled = true;
      restartRunBtn.disabled = true;
      resultStatusNote.classList.remove('hidden');
      resultStatusNote.textContent = lobbyStatusMsg.textContent;
      return;
    }

    const selSongCfg = liveConfig.songs && liveConfig.songs[String(selectedTournamentStage)];
    const selLabel = isTournamentTimedMode()
      ? `S${selectedTournamentStage}${selSongCfg ? ` · ${selSongCfg.title}` : ''}`
      : '';
    startRunBtn.textContent = isTournamentTimedMode()
      ? `PLAY ${selLabel.toUpperCase()}`
      : 'TAP TO START RUN';

    if (freePlay) {
      lobbyStatusMsg.textContent = 'FREE PLAY OPEN! Pick any song & play anytime with no time limit.';
      lobbyStatusMsg.classList.add('live');
      startRunBtn.disabled = false;
      if (!isTutorial) {
        restartRunBtn.disabled = false;
        restartRunBtn.textContent = 'REPLAY SONG';
        resultStatusNote.classList.add('hidden');
      }
    } else if (st === 'running' && rem > 0) {
      lobbyStatusMsg.textContent = 'LIVE NOW! Each stage saves its own best score.';
      lobbyStatusMsg.classList.add('live');
      startRunBtn.disabled = false;
      if (!isTutorial) {
        restartRunBtn.disabled = false;
        restartRunBtn.textContent = isTournamentTimedMode()
          ? (selectedTournamentStage === currentStage ? `RETRY S${selectedTournamentStage}` : `PLAY S${selectedTournamentStage}`)
          : 'PLAY AGAIN';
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
      lobbyStatusMsg.textContent = `${trialLabel()} Time Trial Finished!`;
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
      lobbyStatusMsg.textContent = `Waiting for Host to start the ${trialLabel().toLowerCase()} clock…`;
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
        : 'Practice mode: scores are not submitted to the leaderboard.';
    }
  }

  // iOS can leave a socket "open" but dead after the phone locks or Safari is backgrounded: no close
  // event ever fires, so the lobby stays frozen on stale state (e.g. "Waiting for Host" while the clock runs).
  let lastServerMsgAt = 0;
  let wsLostOnce = false;
  function forceReconnect() {
    const old = ws;
    ws = null;
    wsConnected = false;
    if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
    try { if (old) old.close(); } catch (_) {}
    connectWebSocket();
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') forceReconnect();
  });
  window.addEventListener('pageshow', (e) => { if (e.persisted) forceReconnect(); });
  // While the clock runs the server pushes timer_sync to phones every 5 s; silence for 12 s means a dead socket
  setInterval(() => {
    if (wsConnected && serverGameState.timerStatus === 'running' && Date.now() - lastServerMsgAt > 12000) {
      forceReconnect();
    }
  }, 4000);

  function connectWebSocket() {
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const sock = new WebSocket(`${proto}//${window.location.host}`);
    ws = sock;
    lastServerMsgAt = Date.now();

    ws.addEventListener('open', () => {
      if (sock !== ws) return;
      wsConnected = true;
      syncUiWithGameState();
      if (nickname) {
        sendWs({ type: 'join', playerId, nickname, team });
      }
    });

    ws.addEventListener('message', (event) => {
      if (sock !== ws) return;
      lastServerMsgAt = Date.now();
      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch (_) {
        return;
      }

      if (msg.type === 'welcome') {
        playerId = msg.playerId;
        localStorage.setItem('beatline_player_id', playerId);
        if (msg.gameState) {
          const serverEpoch = msg.gameState.resetEpoch || 0;
          if (serverEpoch > lastResetEpoch) {
            resetTournamentProgress(serverEpoch);
          } else {
            lastResetEpoch = serverEpoch;
          }
          applyServerGameState(msg.gameState);
        }
        if (msg.player) {
          lobbyNickname.textContent = msg.player.team
            ? `${msg.player.nickname} · ${msg.player.team}`
            : msg.player.nickname;
          syncFromServerProgress(msg.player.stageBestScores, msg.player.unlockedStages, msg.player.bestScore, msg.player.overdriveBonus);
        }
        if (msg.config) {
          applyLiveConfig(msg.config);
        }
        if (typeof msg.barajSpectators === 'boolean') {
          barajSpectatorsActive = msg.barajSpectators;
        }
        if (uiScreen === 'join') {
          showScreen('lobby');
        }
      } else if (msg.type === 'baraj_spectator_state') {
        barajSpectatorsActive = Boolean(msg.active);
      } else if (msg.type === 'baraj_sync_start') {
        if (nickname && !isDraftTest) {
          const barajStage = Number(msg.stage) || 4;
          barajSpectatorsActive = true;
          serverGameState.tieBreakerMode = true;
          selectedFreePlayStage = barajStage;
          if (serverGameState.timerStatus !== 'running') {
            serverGameState.timerStatus = 'running';
          }
          showAnnouncement('BARAJ ARENA · MEGALOVANIA!');
          if (uiScreen === 'lobby' || uiScreen === 'result' || runActive) {
            runActive = false;
            stageReady = false;
            startNewRun(barajStage);
          }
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
        if (typeof msg.stageScore === 'number') {
          resultScore.textContent = msg.stageScore.toLocaleString();
        } else if (typeof msg.runScore === 'number') {
          resultScore.textContent = msg.runScore.toLocaleString();
        }
        syncFromServerProgress(msg.stageBestScores, msg.unlockedStages, msg.bestScore, msg.overdriveBonus);
        if (msg.rank && msg.totalPlayers) {
          resultRank.textContent = `#${msg.rank}/${msg.totalPlayers}`;
        }
        renderTournamentStagePickers();
      }
    });

    ws.addEventListener('close', () => {
      if (sock !== ws) return; // an old socket we replaced on purpose
      wsConnected = false;
      wsLostOnce = true;
      syncUiWithGameState();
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
    bgNeedsStaticPaint = true;
    if (name !== 'playing') {
      runPaused = false;
      if (screenPause) screenPause.classList.add('hidden');
    }
    screenJoin.classList.toggle('hidden', name !== 'join');
    screenLobby.classList.toggle('hidden', name !== 'lobby');
    screenResult.classList.toggle('hidden', name !== 'result');
    hud.classList.toggle('hidden', name !== 'playing');
    hudExitBtn.classList.toggle('hidden', !(name === 'playing' && (isTutorial || isDraftTest || isFreePlayActive())));
    tutorialTip.classList.toggle('hidden', !(name === 'playing' && isTutorial));
  }

  function pauseRun() {
    if (!runActive || !stageReady || runPaused || transitionBreather) return;
    // A finger on a hold cannot be followed across the pause (it lifts, or the OS cancels the touch
    // when a call or notification comes in): bank the hold instead of charging a life for the release
    for (let i = firstActiveTileIdx; i < tiles.length; i += 1) {
      if (tiles[i].holding) completeHoldTile(tiles[i], false);
    }
    if (!runActive || transitionBreather) return; // that hold was the song's last note
    runPaused = true;
    pausedSongTime = songTime;
    audio.stopTrack();
    for (let l = 0; l < 4; l += 1) laneActivePointers[l].clear();
    pointerToLane.clear();
    emitBarajEvent('pause', 0);
    if (pauseStageTitle) {
      const songCfg = liveConfig.songs && liveConfig.songs[String(currentStage)];
      const title = (songCfg && songCfg.title) || (currentSong && currentSong.title) || `Stage ${currentStage}`;
      pauseStageTitle.textContent = currentStage === 0 ? `TUT · ${title}` : `S${currentStage} · ${title}`;
    }
    if (screenPause) screenPause.classList.remove('hidden');
  }

  async function resumeRun() {
    if (!runActive || !runPaused) return;
    if (screenPause) screenPause.classList.add('hidden');

    const ok = await runStartCountdown();
    if (!ok || !runActive || !runPaused) return;

    // step back a little so a tile that was on the line when paused can be read and hit again
    songTime = pausedSongTime > 0 ? Math.max(0, pausedSongTime - 1.2) : pausedSongTime;
    runPaused = false;
    emitBarajEvent('resume', 0);
    if (currentSong && audio.hasCustomTrack(currentSong.audioKey)) {
      if (audio.hasSampleAccurateTrack(currentSong.audioKey)) {
        pendingTrackAudioKey = null;
        audio.startTrack(currentSong.audioKey, songTime, speedMultiplier);
      } else if (songTime < 0) {
        pendingTrackAudioKey = currentSong.audioKey;
      } else {
        pendingTrackAudioKey = null;
        audio.startTrack(currentSong.audioKey, songTime, speedMultiplier);
      }
    }
    lastFramePerf = performance.now();
  }

  function exitPausedRunToLobby() {
    runPaused = false;
    if (screenPause) screenPause.classList.add('hidden');
    if (!isTutorial && !isDraftTest && runActive) {
      commitCurrentStageScore();
      const finalHits = pendingHitEvents.splice(0, 40);
      sendWs({ type: 'run_end', reason: 'aborted', finalHits });
    }
    exitTutorialToLobby();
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
    resetVisualPools();
    beatLinePulse = 0;
    hudBounceTimer = 0;
    missBlink = null;

    isTutorial = true;
    resetLives();
    runScore = 0;
    runStats = { perfect: 0, aproape: 0, meh: 0, miss: 0 };
    combo = 0;
    maxCombo = 0;
    setHudScore(0);
    updateComboUI();
    requestWakeLock();
    speedMultiplier = 1.0;
    currentStage = 0;
    runActive = true;

    setTutorialTip('TAP when the gold stripe hits the Beat Line!');
    showScreen('playing');
    await beginStage(0);
  }

  function exitTutorialToLobby() {
    cancelCountdown();
    pendingTrackAudioKey = null;
    runPaused = false;
    if (screenPause) screenPause.classList.add('hidden');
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

  async function startNewRun(forcedStage = null) {
    const canStart = Boolean(forcedStage) || isDraftTest || isFreePlayActive() || (serverGameState.timerStatus === 'running' && getLiveRemainingMs() > 0);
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
    resetVisualPools();
    beatLinePulse = 0;
    hudBounceTimer = 0;
    missBlink = null;

    isTutorial = false;
    resetLives();
    runScore = 0;
    stageScore = 0;
    runStats = { perfect: 0, aproape: 0, meh: 0, miss: 0 };
    combo = 0;
    maxCombo = 0;
    setHudScore(0);
    updateComboUI();
    requestWakeLock();
    speedMultiplier = 1.0;

    if (typeof forcedStage === 'number' && forcedStage >= 1 && forcedStage <= 4) {
      currentStage = forcedStage;
    } else if (isDraftTest && draftBeatmap) {
      currentStage = typeof draftBeatmap.stage === 'number' ? draftBeatmap.stage : 1;
    } else if (serverGameState.tieBreakerMode) {
      currentStage = 4;
    } else if (isFreePlayActive()) {
      if (selectedFreePlayStage === 0) {
        return startTutorialRun();
      }
      currentStage = selectedFreePlayStage;
    } else {
      const enabledStages = getEnabledStandardStages();
      if (unlockedStages.includes(selectedTournamentStage)) {
        currentStage = selectedTournamentStage;
      } else {
        currentStage = unlockedStages[unlockedStages.length - 1] || enabledStages[0];
        selectedTournamentStage = currentStage;
      }
    }

    runActive = true;
    pendingHitEvents.length = 0;
    showScreen('playing');
    await beginStage(currentStage, true);
  }

  async function beginStage(stage, isInitialRunStart = false) {
    stageReady = false;
    pendingTrackAudioKey = null;
    cancelCountdown();
    audio.stopTrack();
    tiles = [];

    const map = await loadBeatmap(stage);
    if (!runActive || currentStage !== stage) return;

    currentSong = map;
    updateStageTileGeometry(false);

    const songCfg = liveConfig.songs && liveConfig.songs[String(stage)];
    const displayTitle = (songCfg && songCfg.title) || map.title;
    stageScore = 0;
    hudStageBadge.textContent = stage === 0 ? 'TUT' : `S${stage}`;
    hudSongTitle.textContent = speedMultiplier > 1 ? `${displayTitle} (Overdrive)` : displayTitle;
    setHudScore(stageScore);
    updateComboUI();
    setHudProgress(0);

    // Decode active song into a sample-accurate Web Audio buffer BEFORE countdown (0ms startup jitter!)
    if (audio.hasCustomTrack(map.audioKey)) {
      await audio.preloadAudioKey(map.audioKey);
      if (!runActive || currentStage !== stage) return;
      await audio.prepareTrack(map.audioKey);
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
    const approachTime = getEffectiveApproachTime(map);
    currentStageSeed = ((Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) & 0x7fffffff) || 1;
    assignNonOverlappingOffsets(preparedTiles, approachTime, currentStageSeed);
    tiles = preparedTiles;
    firstActiveTileIdx = 0;

    // Ensure the very first tile(s) always scroll in smoothly from above the top edge (never pop in mid-screen)
    const pxPerSec = beatLineY / approachTime;
    let initialSongTime = 0;
    const checkCount = Math.min(preparedTiles.length, 4);
    for (let i = 0; i < checkCount; i += 1) {
      const ft = preparedTiles[i];
      const bottomOffset = tileHeight * (1 - ft.stripeOffset);
      const neededLeadSec = (beatLineY + bottomOffset + 24) / pxPerSec;
      const candidateStart = ft.time - neededLeadSec;
      if (candidateStart < initialSongTime) {
        initialSongTime = candidateStart;
      }
    }
    songTime = initialSongTime;

    backingEvents = (map.backing || []).map((b) => ({ ...b }));
    nextBackingIdx = 0;

    if (audio.hasCustomTrack(map.audioKey)) {
      if (audio.hasSampleAccurateTrack(map.audioKey)) {
        // Schedule audio on the exact hardware sample matching initialSongTime (even negative lead-in!)
        pendingTrackAudioKey = null;
        audio.startTrack(map.audioKey, songTime, speedMultiplier);
      } else if (songTime < 0) {
        pendingTrackAudioKey = map.audioKey;
      } else {
        pendingTrackAudioKey = null;
        audio.startTrack(map.audioKey, 0, speedMultiplier);
      }
    } else {
      pendingTrackAudioKey = null;
    }

    stageReady = true;
    lastFramePerf = performance.now();
    lastBarajSyncAt = 0;
    emitBarajEvent('start', 0);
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
    pendingTrackAudioKey = null;
    audio.stopTrack();
    audio.playSfx('song_clear');

    if (isTutorial || isDraftTest) {
      // banner first, then the result card (so the banner never covers the card)
      showGifOverlay('song_clear', 1200, { title: isDraftTest ? 'Cleared' : 'Well done', sub: isDraftTest ? 'Your draft plays through' : 'Tutorial complete' });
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
      setTimeout(() => {
        if (runActive || uiScreen !== 'playing') return;
        resultShownAt = performance.now();
        showScreen('result');
        syncUiWithGameState();
      }, 1200);
      return;
    }

    const overdriveStep = (liveConfig.rules && typeof liveConfig.rules.overdriveStep === 'number') ? liveConfig.rules.overdriveStep : 0.10;
    const enabledStd = getEnabledStandardStages();
    const curIdx = enabledStd.indexOf(currentStage);
    const stageTitleOf = (s) => (liveConfig.songs && liveConfig.songs[String(s)] && liveConfig.songs[String(s)].title) || `Stage ${s}`;

    const wasOverdrive = speedMultiplier > 1.001;
    let nextStage = 4;
    let nextBannerTitle = '';
    if (serverGameState.tieBreakerMode) {
      nextStage = 4;
      speedMultiplier = Math.min(1.40, speedMultiplier + overdriveStep);
      stageBannerKicker.textContent = 'BARAJ OVERDRIVE · 1 LIFE!';
      nextBannerTitle = `Overdrive ${stageTitleOf(4)} (+${Math.round(overdriveStep * 100)}% Speed)`;
    } else if (curIdx !== -1 && curIdx + 1 < enabledStd.length) {
      nextStage = enabledStd[curIdx + 1];
      stageBannerKicker.textContent = wasOverdrive ? 'OVERDRIVE CLEAR · 1 LIFE!' : 'STAGE CLEAR!';
      nextBannerTitle = wasOverdrive
        ? `Overdrive S${nextStage}: ${stageTitleOf(nextStage)}`
        : `Stage ${nextStage}: ${stageTitleOf(nextStage)}`;
    } else {
      nextStage = enabledStd[0];
      speedMultiplier = Math.min(1.40, speedMultiplier + overdriveStep);
      stageBannerKicker.textContent = 'ALL 3 CLEARED · OVERDRIVE (1 LIFE!)';
      nextBannerTitle = `Overdrive Stage ${nextStage} (+${Math.round(overdriveStep * 100)}% Speed · Bonus Pts!)`;
    }

    stageBannerTitle.textContent = nextBannerTitle;
    const k = stageBannerKicker.textContent;
    const shortTitle = serverGameState.tieBreakerMode ? 'Overdrive' : k.startsWith('ALL 3') ? 'All 3 cleared' : wasOverdrive ? 'Overdrive clear' : 'Stage clear';
    const oneLife = speedMultiplier > 1.001 ? ' · 1 life' : '';
    showGifOverlay('song_clear', 2000, { title: shortTitle, sub: `Next: ${nextBannerTitle}${oneLife}` });

    // Overdrive = 1-Heart Sudden Death! Normal progression recovers +1 life up to MAX_LIVES.
    if (speedMultiplier > 1.001) {
      lives = 1;
      renderLivesUI();
      addFloatingText(cssWidth * 0.5, beatLineY - 60, 'OVERDRIVE · 1 HEART!', '#ff2e93', 1.0);
    } else if (lives < MAX_LIVES) {
      const healedIdx = lives;
      lives += 1;
      renderLivesUI(healedIdx, 'healing');
      audio.playSfx('life_heal');
      addFloatingText(cssWidth * 0.5, beatLineY - 60, '+1 LIFE!', '#ffd166', 0.85);
    }

    // Save completed stage score to device & unlock the next stage immediately!
    emitBarajEvent('stage_clear', 0);
    commitCurrentStageScore();
    unlockStageLocal(nextStage);
    selectedTournamentStage = nextStage;
    saveTournamentProgressToDevice();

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
    pendingTrackAudioKey = null;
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
    showGifOverlay('fail', 900);

    if (!isTutorial && !isDraftTest) {
      // Save current stage's score at the point of death without resetting other stages
      emitBarajEvent('eliminated', 0);
      commitCurrentStageScore();
      selectedTournamentStage = currentStage;
      saveTournamentProgressToDevice();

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
    if (resultScoreLabel) {
      resultScoreLabel.textContent = isTutorial ? 'Tutorial score' : isDraftTest ? 'Draft score' : `S${currentStage} score`;
    }
    resultScore.textContent = (isTutorial || isDraftTest ? runScore : stageScore).toLocaleString();
    resultBest.textContent = bestScore.toLocaleString();
    resultStage.textContent = isDraftTest ? 'DRAFT' : isTutorial ? 'TUT' : `S${currentStage}`;
    resultRank.textContent = isDraftTest ? 'Editor' : isTutorial ? 'Practice' : '…';
    renderResultBreakdown();

    // Let the WIPEOUT stamp and the blinking missed tile land on the field first, then bring in the card
    if (failRevealTimer) clearTimeout(failRevealTimer);
    failRevealTimer = setTimeout(() => {
      failRevealTimer = null;
      if (runActive || uiScreen !== 'playing') return; // a new run or another screen took over meanwhile
      resultShownAt = performance.now();
      showScreen('result');
      syncUiWithGameState();
    }, 900);
  }
  let failRevealTimer = null;

  function finishRunTimeUp() {
    cancelCountdown();
    pendingTrackAudioKey = null;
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

    commitCurrentStageScore();
    selectedTournamentStage = currentStage;
    saveTournamentProgressToDevice();

    const finalHits = pendingHitEvents.splice(0, 40);
    sendWs({
      type: 'run_end',
      reason: 'time_up',
      finalHits
    });

    resultBadge.textContent = "TIME'S UP!";
    resultBadge.className = 'result-badge done';
    resultReason.textContent = `${trialLabel()} Time Trial Completed!`;
    if (resultScoreLabel) resultScoreLabel.textContent = `S${currentStage} score`;
    resultScore.textContent = stageScore.toLocaleString();
    resultBest.textContent = bestScore.toLocaleString();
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
  function getTileGeometry(tile, pxPerSecOverride) {
    const pxPerSec = pxPerSecOverride || (beatLineY / getEffectiveApproachTime(currentSong));
    const stripeY = beatLineY - (tile.time - songTime) * pxPerSec;
    const headTop = stripeY - tileHeight * tile.stripeOffset;
    const headBottom = headTop + tileHeight;
    const holdPx = (tile.hold || 0) * pxPerSec;
    const topY = headTop - holdPx;
    return { stripeY, tileY: headTop, headTop, headBottom, topY, holdPx };
  }

  function spawnHoldSparks(lane) {
    if (liteMode) return;
    const laneW = cssWidth / 4;
    const cx = lane * laneW + laneW / 2;
    const color = LANE_COLORS[lane];
    const count = IS_MOBILE ? 2 : 3;
    for (let i = 0; i < count; i += 1) {
      const angle = -Math.PI * (0.15 + Math.random() * 0.7);
      const speed = 70 + Math.random() * 130;
      addParticle(
        cx + (Math.random() - 0.5) * (laneW * 0.45),
        beatLineY,
        Math.cos(angle) * speed,
        Math.sin(angle) * speed,
        3.2,
        i === 0 ? '#ffd166' : color,
        0.28
      );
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
    stageScore += bonus;
    if (speedMultiplier > 1.001 && !isTutorial && !isDraftTest) {
      overdriveBonus += bonus;
    }
    audio.playSfx('hold_complete');
    triggerHaptic(11);
    beatLinePulse = 1.0;
    if (!liteMode) hudBounceTimer = 0.14;

    const laneW = cssWidth / 4;
    const cx = tile.lane * laneW + laneW / 2;
    addTapRipple(cx, beatLineY, '#ffd166', 0.24, laneW * 0.62);
    addFloatingText(cx, beatLineY - 34, `HOLD +${bonus}!`, '#ffd166', 0.52);
    spawnHoldSparks(tile.lane);

    setHudScore(stageScore);
    setHudProgress(hitNotesCount / Math.max(1, totalSongNotes));
    emitBarajEvent('hold_end', tile.lane, 'perfect', tile.id);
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
    const label = tier === 'perfect' ? `PERFECT +${pts}` : tier === 'aproape' ? `APROAPE +${pts}` : `MEH +${pts}`;

    beatLinePulse = Math.max(beatLinePulse, tier === 'perfect' ? 1.0 : tier === 'aproape' ? 0.68 : 0.38);
    if (!liteMode) hudBounceTimer = 0.12;

    addFloatingText(cx, Math.min(beatLineY - 26, y), label, color, 0.48);

    if (liteMode) return;

    addTapRipple(cx, beatLineY, color, 0.20, laneW * (tier === 'perfect' ? 0.62 : 0.48));

    if (tile) {
      const geo = getTileGeometry(tile);
      addHitAnim(lane, geo.headTop, color, 0.16);
    }

    const baseCount = tier === 'perfect' ? 10 : tier === 'aproape' ? 6 : 3;
    const count = IS_MOBILE ? Math.min(baseCount, 7) : baseCount;
    for (let i = 0; i < count; i += 1) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
      const speed = 90 + Math.random() * 180;
      addParticle(
        cx,
        beatLineY,
        Math.cos(angle) * speed,
        Math.sin(angle) * speed - 40,
        tier === 'perfect' ? 4.2 : 3.2,
        color,
        0.38
      );
    }
  }

  function findBestCandidateInLane(targetLane, tapY) {
    // Piano Tiles 2 speed-adaptive vertical hitbox padding:
    // Upper margin scales with scroll speed (~9.4%-26% of tileHeight), lower margin extends
    // up to 0.42 * tileHeight below the tile head; earliest tile (smallest t.time) wins.
    const approach = getEffectiveApproachTime(currentSong);
    const pxPerSec = beatLineY / approach;
    const speedRatio = Math.min(2.8, Math.max(1.0, 1.15 / Math.max(0.45, approach)));
    const upperPad = Math.max(16, Math.round(tileHeight * 0.094 * speedRatio));
    const lowerPad = Math.max(22, Math.round(tileHeight * 0.42));

    let candidate = null;
    let candidateStripeY = 0;

    for (let i = firstActiveTileIdx; i < tiles.length; i += 1) {
      const t = tiles[i];
      if (t.hit || t.holding || t.lane !== targetLane) continue;

      const { stripeY, headTop, headBottom, topY } = getTileGeometry(t, pxPerSec);
      if (headBottom < -upperPad) break;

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
    if (!runActive || !currentSong || !stageReady || runPaused) return;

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
      addMissRing(lane * laneW + laneW / 2, tapY, 0.4);
      missBlink = {
        lane,
        headTop: tapY - tileHeight * 0.5,
        holdPx: 0,
        life: 0.38,
        maxLife: 0.38
      };
      emitBarajEvent('empty', lane);
      if (liveConfig.rules.suddenDeathEmptyLane !== false) {
        handleMistake('Tapped an empty lane!', lane * laneW + laneW / 2, tapY - 14);
      } else {
        combo = 0;
        updateComboUI();
        triggerHaptic([18, 20, 22]);
        queueHitEvent({ kind: 'combo_break' });
        audio.playSfx('meh');
        addFloatingText(lane * laneW + laneW / 2, tapY - 12, 'EMPTY!', '#ff3b5c', 0.45);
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
    stageScore += awardedPts;
    if (speedMultiplier > 1.001 && !isTutorial && !isDraftTest) {
      overdriveBonus += awardedPts;
    }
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
      setHudScore(stageScore);
      updateComboUI();
      emitBarajEvent('hold_start', hitLane, tier, candidate.id);
      sendProgress(false);
      return;
    }

    candidate.hit = true;
    hitNotesCount += 1;

    setHudScore(stageScore);
    updateComboUI();
    setHudProgress(hitNotesCount / Math.max(1, totalSongNotes));
    emitBarajEvent('hit', hitLane, tier, candidate.id);

    sendProgress(false);

    if (hitNotesCount >= totalSongNotes) {
      triggerSongClear();
    }
  }

  canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    audio.unlock();

    if (!runActive) return;

    const x = e.clientX - canvasRectLeft;
    const y = e.clientY - canvasRectTop;
    const lane = Math.min(3, Math.max(0, Math.floor((x / cssWidth) * 4)));

    // Keep receiving this finger's move/up even if it slides over the HUD or off the canvas,
    // so a hold is not left stuck or dropped (touch already does this implicitly; mouse and pen do not)
    try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
    pointerToLane.set(e.pointerId, lane);
    laneActivePointers[lane].add(e.pointerId);
    handleLaneTap(lane, x, y, e.pointerId);
  }, { passive: false });

  canvas.addEventListener('pointermove', (e) => {
    if (!runActive) return;
    const oldLane = pointerToLane.get(e.pointerId);
    if (oldLane === undefined) return;
    const x = e.clientX - canvasRectLeft;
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

    if (!runActive || !stageReady || transitionBreather || runPaused) return;

    for (let i = firstActiveTileIdx; i < tiles.length; i += 1) {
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
        setHudProgress(hitNotesCount / Math.max(1, totalSongNotes));
        const laneW = cssWidth / 4;
        const died = handleMistake('Released hold tile too early!', t.lane * laneW + laneW / 2, beatLineY - 24);
        if (!died && hitNotesCount >= totalSongNotes) triggerSongClear();
      } else {
        t.holding = false;
        t.holdPointerId = null;
        t.hit = true;
        hitNotesCount += 1;
        combo = 0;
        updateComboUI();
        setHudProgress(hitNotesCount / Math.max(1, totalSongNotes));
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

  // Keyboard bindings: 1, 2, 3, 4 (top row + numpad) with full hold-tile support
  const KEY_TO_LANE = {
    '1': 0, Digit1: 0, Numpad1: 0,
    '2': 1, Digit2: 1, Numpad2: 1,
    '3': 2, Digit3: 2, Numpad3: 2,
    '4': 3, Digit4: 3, Numpad4: 3
  };
  const KEY_POINTER_BASE = 9000;
  const heldKeyLanes = new Set();

  function getLaneFromKeyEvent(e) {
    if (e.code in KEY_TO_LANE) return KEY_TO_LANE[e.code];
    if (e.key in KEY_TO_LANE) return KEY_TO_LANE[e.key];
    return -1;
  }

  window.addEventListener('keydown', (e) => {
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
    const tag = e.target && e.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if ((e.key === 'Escape' || e.key === 'p' || e.key === 'P') && runActive && uiScreen === 'playing' && stageReady) {
      e.preventDefault();
      if (runPaused) resumeRun();
      else pauseRun();
      return;
    }
    const lane = getLaneFromKeyEvent(e);
    if (lane === -1) return;
    if (!runActive || uiScreen !== 'playing' || runPaused) return;

    e.preventDefault();
    if (heldKeyLanes.has(lane)) return;
    heldKeyLanes.add(lane);
    audio.unlock();

    const pid = KEY_POINTER_BASE + lane;
    pointerToLane.set(pid, lane);
    laneActivePointers[lane].add(pid);
    const laneW = cssWidth / 4;
    handleLaneTap(lane, lane * laneW + laneW * 0.5, beatLineY, pid);
  });

  window.addEventListener('keyup', (e) => {
    const lane = getLaneFromKeyEvent(e);
    if (lane === -1 || !heldKeyLanes.has(lane)) return;
    heldKeyLanes.delete(lane);
    releasePointer({ pointerId: KEY_POINTER_BASE + lane });
  });

  window.addEventListener('blur', () => {
    if (heldKeyLanes.size === 0) return;
    for (const lane of Array.from(heldKeyLanes)) {
      heldKeyLanes.delete(lane);
      releasePointer({ pointerId: KEY_POINTER_BASE + lane });
    }
  });

  // ==========================================================================
  // Main 60fps Canvas Render & Sync Loop (Sprite-Cached & Zero-GC)
  // ==========================================================================
  function updateAndRender(nowPerf) {
    const rawDt = (nowPerf - lastFramePerf) / 1000;
    lastFramePerf = nowPerf;
    const dt = Math.min(0.05, Math.max(0, rawDt));

    // Adaptive DPR downgrade: if a phone consistently drops below ~40fps during gameplay, step DPR down to 1x
    if (runActive && stageReady && !liteMode && !adaptiveLowDpr && dpr > 1) {
      if (rawDt > 0.025 && rawDt < 0.25) {
        slowFrameStreak += 1;
        if (slowFrameStreak >= 32) {
          adaptiveLowDpr = true;
          slowFrameStreak = 0;
          resizeCanvas();
        }
      } else if (slowFrameStreak > 0) {
        slowFrameStreak -= 1;
      }
    }

    // Update visible timer text ONLY when the formatted second actually changes
    const freePlay = isFreePlayActive();
    const rem = getLiveRemainingMs();
    const clockStr = (freePlay || isDraftTest) ? '∞ FREE' : formatClock(rem);
    if (uiScreen === 'playing' && clockStr !== lastHudTimerStr) {
      lastHudTimerStr = clockStr;
      hudTimer.textContent = clockStr;
    } else if (uiScreen === 'lobby' && clockStr !== lastLobbyTimerStr) {
      lastLobbyTimerStr = clockStr;
      lobbyTimer.textContent = clockStr;
    } else if (uiScreen === 'result' && clockStr !== lastResultTimerStr) {
      lastResultTimerStr = clockStr;
      resultTimer.textContent = clockStr;
    }

    if (runActive && !isTutorial && !isDraftTest && !freePlay && serverGameState.timerStatus === 'running' && rem <= 0) {
      finishRunTimeUp();
    }

    // Idle screens (Join/Lobby/Result): paint static backdrop once, then skip 60fps canvas redraws!
    if (uiScreen !== 'playing') {
      if (bgNeedsStaticPaint) {
        ctx.drawImage(bgCanvas, 0, 0, cssWidth, cssHeight);
        bgNeedsStaticPaint = false;
      }
      requestAnimationFrame(updateAndRender);
      return;
    }

    const pxPerSec = currentSong ? (beatLineY / getEffectiveApproachTime(currentSong)) : 600;

    // Update gameplay clock & backing events (sample-accurate hardware audio clock, 100% constant tile velocity!)
    if (runActive && currentSong && stageReady && !transitionBreather && !runPaused) {
      const prevSongTime = songTime;
      if (pendingTrackAudioKey) {
        songTime += dt * speedMultiplier;
        if (songTime >= 0) {
          const keyToStart = pendingTrackAudioKey;
          pendingTrackAudioKey = null;
          audio.startTrack(keyToStart, Math.max(0, songTime), speedMultiplier);
        }
      } else if (audio.hasSampleAccurateTrack(currentSong.audioKey)) {
        const trackTime = audio.getTrackTime();
        if (trackTime !== null) {
          songTime = Math.max(prevSongTime, trackTime);
        } else {
          songTime += dt * speedMultiplier;
        }
      } else {
        songTime += dt * speedMultiplier;
        const trackTime = audio.getTrackTime();
        if (trackTime !== null && trackTime > 0.015) {
          const drift = trackTime - songTime;
          if (drift > 0.45) {
            songTime = trackTime;
          } else if (drift > 0.018) {
            songTime += drift * Math.min(1, dt * 6.0);
          } else if (drift < -0.018) {
            const eased = songTime + drift * Math.min(1, dt * 4.5);
            songTime = Math.max(prevSongTime + dt * speedMultiplier * 0.55, eased);
          }
        }
      }

      if (isTutorial) {
        if (songTime < 3.6) {
          setTutorialTip('TAP when the gold stripe hits the Beat Line!');
        } else if (songTime < 6.8) {
          setTutorialTip('NEXT: Press & HOLD the glowing ▲ HOLD tile!');
        } else if (songTime < 9.7) {
          setTutorialTip('Nice! Watch for one more ▲ HOLD tile!');
        } else {
          setTutorialTip('Final O-I-I-A-I combo, finish strong!');
        }
      }

      while (nextBackingIdx < backingEvents.length && backingEvents[nextBackingIdx].time <= songTime) {
        audio.playBackingEvent(backingEvents[nextBackingIdx]);
        nextBackingIdx += 1;
      }

      // Advance active window cursor past already-hit tiles
      while (firstActiveTileIdx < tiles.length && tiles[firstActiveTileIdx].hit) {
        firstActiveTileIdx += 1;
      }

      emitBarajSync(nowPerf, true);

      // Update active hold tiles & check bottom-edge miss for unpressed tiles
      for (let i = firstActiveTileIdx; i < tiles.length; i += 1) {
        const t = tiles[i];
        if (t.hit) continue;

        if (t.holding) {
          laneFlash[t.lane] = 0.95;
          const elapsedHold = Math.max(0, songTime - t.time);
          t.holdProgress = Math.min(1, elapsedHold / Math.max(0.05, t.hold));

          const expectedTicks = Math.floor(elapsedHold / 0.12);
          while (t.holdTicksAwarded < expectedTicks && t.holdTicksAwarded < 20) {
            t.holdTicksAwarded += 1;
            const tickPts = liveConfig.scoring.holdTickPoints;
            runScore += tickPts;
            stageScore += tickPts;
            if (speedMultiplier > 1.001 && !isTutorial && !isDraftTest) {
              overdriveBonus += tickPts;
            }
            setHudScore(stageScore);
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

        const stripeY = beatLineY - (t.time - songTime) * pxPerSec;
        const headTop = stripeY - tileHeight * t.stripeOffset;
        if (headTop < -tileHeight - 60) break;

        if (headTop > cssHeight) {
          t.hit = true;
          hitNotesCount += 1;
          setHudProgress(hitNotesCount / Math.max(1, totalSongNotes));
          if (liveConfig.rules.suddenDeathMiss !== false) {
            missBlink = {
              lane: t.lane,
              headTop: cssHeight - tileHeight,
              holdPx: 0,
              life: 0.38,
              maxLife: 0.38
            };
            emitBarajEvent('miss', t.lane, '', t.id);
            const laneW = cssWidth / 4;
            const died = handleMistake('Missed a tile!', t.lane * laneW + laneW / 2, cssHeight - 50);
            if (died) break;
            if (hitNotesCount >= totalSongNotes) {
              triggerSongClear();
              break;
            }
          } else {
            combo = 0;
            updateComboUI();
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
      } else if (laneFlash[l] > 0) {
        laneFlash[l] = Math.max(0, laneFlash[l] - dt * 5.0);
      }
    }

    // Update fixed-size object pools with O(1) swap-remove (zero GC allocations)
    for (let i = particleCount - 1; i >= 0; i -= 1) {
      const p = particlePool[i];
      p.life -= dt;
      if (p.life <= 0) {
        particleCount -= 1;
        if (i < particleCount) {
          const tmp = particlePool[i];
          particlePool[i] = particlePool[particleCount];
          particlePool[particleCount] = tmp;
        }
      } else {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy += 320 * dt;
      }
    }

    for (let i = textCount - 1; i >= 0; i -= 1) {
      const f = textPool[i];
      f.life -= dt;
      if (f.life <= 0) {
        textCount -= 1;
        if (i < textCount) {
          const tmp = textPool[i];
          textPool[i] = textPool[textCount];
          textPool[textCount] = tmp;
        }
      } else {
        f.y -= 52 * dt;
      }
    }

    for (let i = missRingCount - 1; i >= 0; i -= 1) {
      const r = missRingPool[i];
      r.life -= dt;
      if (r.life <= 0) {
        missRingCount -= 1;
        if (i < missRingCount) {
          const tmp = missRingPool[i];
          missRingPool[i] = missRingPool[missRingCount];
          missRingPool[missRingCount] = tmp;
        }
      }
    }

    for (let i = hitAnimCount - 1; i >= 0; i -= 1) {
      const a = hitAnimPool[i];
      a.elapsed += dt;
      if (a.elapsed >= a.duration) {
        hitAnimCount -= 1;
        if (i < hitAnimCount) {
          const tmp = hitAnimPool[i];
          hitAnimPool[i] = hitAnimPool[hitAnimCount];
          hitAnimPool[hitAnimCount] = tmp;
        }
      }
    }

    for (let i = rippleCount - 1; i >= 0; i -= 1) {
      const r = ripplePool[i];
      r.life -= dt;
      if (r.life <= 0) {
        rippleCount -= 1;
        if (i < rippleCount) {
          const tmp = ripplePool[i];
          ripplePool[i] = ripplePool[rippleCount];
          ripplePool[rippleCount] = tmp;
        }
      }
    }

    if (beatLinePulse > 0) {
      beatLinePulse = Math.max(0, beatLinePulse - dt * 7.5);
    }

    if (!liteMode && hudBounceTimer > 0) {
      hudBounceTimer = Math.max(0, hudBounceTimer - dt);
      const bump = 1 + 0.12 * (hudBounceTimer / 0.14);
      hudCombo.style.transform = `scale(${bump.toFixed(3)})`;
      hudScore.style.transform = `scale(${(1 + 0.06 * (hudBounceTimer / 0.14)).toFixed(3)})`;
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

    // 1. Blit pre-rendered static 4-lane obsidian backdrop + Beat Line in ONE drawImage call
    const isShaking = !liteMode && screenShakeTimer > 0;
    if (isShaking) {
      const mag = (screenShakeTimer / 0.20) * 5;
      ctx.save();
      ctx.translate((Math.random() - 0.5) * mag * 2, (Math.random() - 0.5) * mag * 1.4);
    }
    ctx.drawImage(bgCanvas, 0, 0, cssWidth, cssHeight);

    // 2. Active Lane Flashes (pre-cached gradients or flat alpha in Lite Mode)
    const laneW = cssWidth / 4;
    for (let l = 0; l < 4; l += 1) {
      if (laneFlash[l] > 0.02) {
        ctx.globalAlpha = laneFlash[l];
        if (liteMode) {
          ctx.fillStyle = `${LANE_COLORS[l]}1c`;
          ctx.fillRect(l * laneW, beatLineY - 180, laneW, cssHeight - (beatLineY - 180));
        } else {
          ctx.fillStyle = laneFlashGrads[l];
          ctx.fillRect(l * laneW, beatLineY - 210, laneW, cssHeight - (beatLineY - 210));
        }
      }
    }
    ctx.globalAlpha = 1;

    // 3. Beat Line Pulse (only drawn when pulsing; static Beat Line is already on bgCanvas)
    if (!liteMode && beatLinePulse > 0.04) {
      ctx.globalAlpha = 0.14 + beatLinePulse * 0.26;
      ctx.fillStyle = '#00f5d4';
      ctx.fillRect(0, beatLineY - 7, cssWidth, 14);
      ctx.globalAlpha = 1;
    }

    // 4. Draw Visible Tiles (2 drawImage calls per tap tile — zero per-frame gradients or roundRects!)
    if (runActive && currentSong && stageReady) {
      const padX = cachedTilePadX;
      const tileW = cachedTileW;
      const spriteDrawW = tileW + TILE_SPRITE_PAD * 2;
      const spriteDrawH = tileHeight + TILE_SPRITE_PAD * 2;
      const stripeDrawW = tileW + STRIPE_SPRITE_PAD_X * 2;
      const stripeDrawH = stripeZoneHalfH * 2;

      for (let i = firstActiveTileIdx; i < tiles.length; i += 1) {
        const t = tiles[i];
        if (t.hit) continue;

        const stripeY = beatLineY - (t.time - songTime) * pxPerSec;
        const headTop = stripeY - tileHeight * t.stripeOffset;
        const headBottom = headTop + tileHeight;
        const holdPx = (t.hold || 0) * pxPerSec;
        const topY = headTop - holdPx;

        if (headBottom < -12) {
          if (headBottom < -(tileHeight + 48)) break;
          continue;
        }
        if (topY > cssHeight + 12) continue;

        const x = t.lane * laneW + padX;
        const laneColor = LANE_COLORS[t.lane];

        if (t.hold > 0) {
          // Lane-distinct Hold Tile: narrow centered lane-colored ribbon + upward chevrons + bright release cap
          const beamW = Math.max(18, Math.round(tileW * 0.48));
          const beamX = x + (tileW - beamW) * 0.5;
          const beamCx = x + tileW * 0.5;
          const drawBottom = t.holding ? Math.min(headBottom, beatLineY) : (headTop + 10);
          const ribbonTop = Math.min(topY, drawBottom - 8);
          const ribbonH = Math.max(8, drawBottom - ribbonTop);

          // 1. Rounded lane-coloured ribbon with side rails and a white core (brighter while held)
          ctx.fillStyle = t.holding ? `${laneColor}99` : `${laneColor}38`;
          drawRoundedRectPath(ctx, beamX, ribbonTop, beamW, ribbonH, Math.min(8, beamW / 2));
          ctx.fill();
          ctx.strokeStyle = t.holding ? '#ffffff' : laneColor;
          ctx.lineWidth = 2;
          ctx.stroke();
          ctx.fillStyle = t.holding ? '#ffffff' : 'rgba(255, 255, 255, 0.6)';
          const coreW = t.holding ? 5 : 3;
          ctx.fillRect(beamCx - coreW * 0.5, ribbonTop + 12, coreW, Math.max(2, ribbonH - 18));

          // 2. A few chevrons pointing up to RELEASE (sparser than before, so the ribbon reads as one piece)
          const chevStart = drawBottom - 22;
          const chevEnd = ribbonTop + 30;
          if (chevStart >= chevEnd) {
            const chevHalfW = Math.max(5, Math.round(beamW * 0.26));
            ctx.beginPath();
            for (let cy = chevStart; cy >= chevEnd; cy -= 48) {
              ctx.moveTo(beamCx - chevHalfW, cy + 5);
              ctx.lineTo(beamCx, cy - 3);
              ctx.lineTo(beamCx + chevHalfW, cy + 5);
            }
            ctx.strokeStyle = t.holding ? '#ffffff' : 'rgba(255, 255, 255, 0.75)';
            ctx.lineWidth = 2.2;
            ctx.stroke();
          }

          // 3. RELEASE pill at the end; it fills in when the end is about to reach the Beat Line
          const letGo = t.holding && (beatLineY - topY) < 70;
          const cap = (letGo ? releaseCapLitSprites : releaseCapSprites)[t.lane];
          if (cap) ctx.drawImage(cap.canvas, beamCx - cap.w / 2, ribbonTop - cap.h / 2, cap.w, cap.h);

          if (!t.holding) {
            // 4. Dedicated lane-colored HOLD head sprite + aiming target stripe
            ctx.drawImage(holdHeadSprites[t.lane] || tileSprites[t.lane], x - TILE_SPRITE_PAD, headTop - TILE_SPRITE_PAD, spriteDrawW, spriteDrawH);
            ctx.drawImage(stripeZoneSprite, x - STRIPE_SPRITE_PAD_X, stripeY - stripeZoneHalfH, stripeDrawW, stripeDrawH);
          } else {
            // 5. Tactile active-hold Beat Line energy anchor in lane color + white core
            ctx.fillStyle = `${laneColor}66`;
            ctx.fillRect(x - 4, beatLineY - 11, tileW + 8, 22);
            ctx.fillStyle = laneColor;
            ctx.fillRect(x - 2, beatLineY - 6, tileW + 4, 12);
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(x + 4, beatLineY - 2, tileW - 8, 4);
          }
          continue;
        }

        // Standard Tap Tile: 2 ultra-fast cached GPU sprite blits
        const baseSprite = t.tag === 'clap' ? clapTileSprite : tileSprites[t.lane];
        ctx.drawImage(baseSprite, x - TILE_SPRITE_PAD, headTop - TILE_SPRITE_PAD, spriteDrawW, spriteDrawH);
        ctx.drawImage(stripeZoneSprite, x - STRIPE_SPRITE_PAD_X, stripeY - stripeZoneHalfH, stripeDrawW, stripeDrawH);
      }
    }

    // 5. Hit Micro-Animations (zero ctx.save/restore)
    if (!liteMode && hitAnimCount > 0) {
      const animPadX = cachedTilePadX;
      const animBaseW = cachedTileW;
      for (let i = 0; i < hitAnimCount; i += 1) {
        const a = hitAnimPool[i];
        const t = a.elapsed;
        let scale = 1.0;
        let alpha = 0.48;
        if (t <= 0.067) {
          const k = t / 0.067;
          scale = 1.0 + 0.03 * k;
          alpha = 0.48 * (1 - 0.05 * k);
        } else {
          const k = Math.min(1, (t - 0.067) / Math.max(0.01, a.duration - 0.067));
          scale = 1.03 + 0.025 * k;
          alpha = 0.46 * (1 - k);
        }
        const w = animBaseW * scale;
        const h = tileHeight * scale;
        const x = a.lane * laneW + animPadX - (w - animBaseW) * 0.5;
        const y = a.headTop - (h - tileHeight) * 0.5;
        ctx.globalAlpha = Math.max(0, alpha);
        ctx.fillStyle = a.tierColor;
        ctx.fillRect(x, y, w, h);
      }
      ctx.globalAlpha = 1;
    }

    // 6. Beat Line Ripples
    if (!liteMode && rippleCount > 0) {
      for (let i = 0; i < rippleCount; i += 1) {
        const r = ripplePool[i];
        const prog = 1 - r.life / r.maxLife;
        const eased = 1 - (1 - prog) * (1 - prog);
        ctx.globalAlpha = 0.58 * (1 - prog);
        ctx.strokeStyle = r.color;
        ctx.lineWidth = 2.5 * (1 - prog) + 1;
        ctx.beginPath();
        ctx.arc(r.x, r.y, 12 + eased * r.maxRadius, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    // 7. 4-Blink Miss Tile Cue
    if (missBlink) {
      const blinkPhase = (1 - missBlink.life / missBlink.maxLife) * 4;
      if (Math.floor(blinkPhase * 2) % 2 === 0) {
        ctx.globalAlpha = 0.58;
        ctx.fillStyle = '#ff3b5c';
        ctx.fillRect(missBlink.lane * laneW + cachedTilePadX, missBlink.headTop, cachedTileW, tileHeight);
        ctx.globalAlpha = 1;
      }
    }

    // 8. Particles (crisp squares are 3x faster than arc() on mobile GPUs!)
    if (!liteMode && particleCount > 0) {
      for (let i = 0; i < particleCount; i += 1) {
        const p = particlePool[i];
        ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
        ctx.fillStyle = p.color;
        const sz = p.size * 1.7;
        ctx.fillRect(p.x - sz * 0.5, p.y - sz * 0.5, sz, sz);
      }
      ctx.globalAlpha = 1;
    }

    // 9. Floating Accuracy Text
    if (textCount > 0) {
      ctx.textAlign = 'center';
      ctx.font = '900 18px -apple-system, BlinkMacSystemFont, sans-serif';
      for (let i = 0; i < textCount; i += 1) {
        const f = textPool[i];
        ctx.globalAlpha = Math.max(0, f.life / f.maxLife);
        ctx.fillStyle = f.color;
        ctx.fillText(f.text, f.x, f.y);
      }
      ctx.globalAlpha = 1;
    }

    // 10. Miss Rings
    if (!liteMode && missRingCount > 0) {
      ctx.strokeStyle = '#ff3b5c';
      ctx.lineWidth = 3.5;
      for (let i = 0; i < missRingCount; i += 1) {
        const r = missRingPool[i];
        const progress = 1 - r.life / r.maxLife;
        ctx.globalAlpha = 1 - progress;
        ctx.beginPath();
        ctx.arc(r.x, r.y, 14 + progress * 32, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    if (isShaking) {
      ctx.restore();
    }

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

  function handleTournamentStageClick(e) {
    const btn = e.target.closest('[data-stage]');
    if (!btn || btn.disabled) return;
    const stg = Number(btn.dataset.stage);
    if (!unlockedStages.includes(stg)) return;
    selectedTournamentStage = stg;
    saveTournamentProgressToDevice();
    syncUiWithGameState();
  }

  if (tournamentStageList) {
    tournamentStageList.addEventListener('click', handleTournamentStageClick);
  }
  if (resultStageList) {
    resultStageList.addEventListener('click', handleTournamentStageClick);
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

  if (hudPauseBtn) {
    hudPauseBtn.addEventListener('click', () => {
      if (runPaused) resumeRun();
      else pauseRun();
    });
  }
  if (pauseResumeBtn) {
    pauseResumeBtn.addEventListener('click', () => {
      resumeRun();
    });
  }
  if (pauseRestartBtn) {
    pauseRestartBtn.addEventListener('click', () => {
      runPaused = false;
      if (screenPause) screenPause.classList.add('hidden');
      if (isTutorial) startTutorialRun();
      else startNewRun();
    });
  }
  if (pauseLobbyBtn) {
    pauseLobbyBtn.addEventListener('click', () => {
      exitPausedRunToLobby();
    });
  }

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
  if (lobbyLiteBtn) {
    lobbyLiteBtn.addEventListener('click', () => {
      setLiteMode(!liteMode);
    });
  }

  function applySavedComboVolume(pctVal) {
    const pct = Math.max(0, Math.min(100, Math.round(Number(pctVal))));
    const safePct = Number.isFinite(pct) ? pct : 100;
    audio.setUserVfxVolume(safePct / 100);
    if (comboVolSlider) comboVolSlider.value = String(safePct);
    // custom slider track fill (iOS ignores accent-color on range inputs)
    for (const el of [comboVolSlider, pauseComboVolSlider]) if (el) el.style.setProperty('--fill', `${safePct}%`);
    if (comboVolVal) comboVolVal.textContent = `${safePct}%`;
    if (pauseComboVolSlider) pauseComboVolSlider.value = String(safePct);
    if (pauseComboVolVal) pauseComboVolVal.textContent = `${safePct}%`;
  }

  const savedComboVol = localStorage.getItem('beatline_combo_vol');
  applySavedComboVolume(savedComboVol !== null ? savedComboVol : 100);
  if (comboVolSlider) {
    comboVolSlider.addEventListener('input', () => {
      const pct = Number(comboVolSlider.value);
      localStorage.setItem('beatline_combo_vol', String(pct));
      applySavedComboVolume(pct);
    });
  }
  if (pauseComboVolSlider) {
    pauseComboVolSlider.addEventListener('input', () => {
      const pct = Number(pauseComboVolSlider.value);
      localStorage.setItem('beatline_combo_vol', String(pct));
      applySavedComboVolume(pct);
    });
  }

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

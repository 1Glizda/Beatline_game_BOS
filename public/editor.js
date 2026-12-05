(function () {
  'use strict';

  const LANE_COLORS = ['#00f5d4', '#38b6ff', '#ff2e93', '#ffd166'];
  const DEFAULT_MIDI = [64, 67, 71, 74];
  const RULER_HEIGHT = 36;
  const TILE_HEAD_WIDTH = 22;
  const MIN_HOLD_SEC = 0.22;
  const RECORD_HOLD_THRESHOLD_SEC = 0.28;

  const params = new URLSearchParams(window.location.search);
  const nativeToken = params.get('token') || '';
  let cachedPin = '';
  let editorPublicSave = false;

  // Per-User Editor Session
  let editorUserId = localStorage.getItem('beatline_editor_user_id') || '';
  if (!editorUserId) {
    editorUserId = `ed_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    localStorage.setItem('beatline_editor_user_id', editorUserId);
  }
  let authorName = localStorage.getItem('beatline_editor_author') || localStorage.getItem('beatline_nickname') || '';
  let draftSaveTimer = null;
  let suppressAutoDraft = false;
  let pendingPinAction = null; // { type: 'save_official' } | { type: 'promote', submissionId }

  // DOM
  const songSelect = document.getElementById('song-select');
  const authorNameInput = document.getElementById('author-name-input');
  const draftStatus = document.getElementById('draft-status');
  const btnResetOfficial = document.getElementById('btn-reset-official');
  const btnTestChart = document.getElementById('btn-test-chart');
  const btnSubmitChart = document.getElementById('btn-submit-chart');
  const btnToggleSubs = document.getElementById('btn-toggle-subs');
  const btnSaveServer = document.getElementById('btn-save-server');
  const btnExportJson = document.getElementById('btn-export-json');
  const btnImportJson = document.getElementById('btn-import-json');
  const btnSaveServerM = document.getElementById('btn-save-server-m');
  const btnExportJsonM = document.getElementById('btn-export-json-m');
  const btnImportJsonM = document.getElementById('btn-import-json-m');
  const btnToggleMore = document.getElementById('btn-toggle-more');
  const toolbarExtra = document.getElementById('toolbar-extra');
  const recordPads = document.getElementById('record-pads');
  const importFileInput = document.getElementById('import-file-input');

  const submissionsPanel = document.getElementById('submissions-panel');
  const subsSongLabel = document.getElementById('subs-song-label');
  const submissionsList = document.getElementById('submissions-list');
  const btnRefreshSubs = document.getElementById('btn-refresh-subs');
  const btnCloseSubs = document.getElementById('btn-close-subs');

  const submitModal = document.getElementById('submit-modal');
  const submitForm = document.getElementById('submit-form');
  const submitAuthorInput = document.getElementById('submit-author-input');
  const submitNameInput = document.getElementById('submit-name-input');
  const submitCancelBtn = document.getElementById('submit-cancel-btn');

  const pinModalTitle = document.getElementById('pin-modal-title');
  const pinModalDesc = document.getElementById('pin-modal-desc');

  if (authorName) {
    authorNameInput.value = authorName;
  }

  const btnPlay = document.getElementById('btn-play');
  const btnStart = document.getElementById('btn-start');
  const timeReadout = document.getElementById('time-readout');
  const speedSelect = document.getElementById('speed-select');
  const btnSetA = document.getElementById('btn-set-a');
  const btnSetB = document.getElementById('btn-set-b');
  const btnLoop = document.getElementById('btn-loop');
  const btnHitTicks = document.getElementById('btn-hit-ticks');
  const btnMetronome = document.getElementById('btn-metronome');
  const btnRecord = document.getElementById('btn-record');
  const snapSelect = document.getElementById('snap-select');
  const bpmInput = document.getElementById('bpm-input');
  const phaseInput = document.getElementById('phase-input');
  const approachInput = document.getElementById('approach-input');
  const zoomSlider = document.getElementById('zoom-slider');
  const btnUndo = document.getElementById('btn-undo');
  const overlapBadge = document.getElementById('overlap-badge');
  const btnAutofix = document.getElementById('btn-autofix');

  const timelineScroll = document.getElementById('timeline-scroll');
  const canvas = document.getElementById('timeline-canvas');
  const ctx = canvas.getContext('2d');

  const inspTime = document.getElementById('insp-time');
  const inspLane = document.getElementById('insp-lane');
  const inspHold = document.getElementById('insp-hold');
  const inspTag = document.getElementById('insp-tag');
  const btnDeleteTile = document.getElementById('btn-delete-tile');
  const metaCounts = document.getElementById('meta-counts');

  const pinModal = document.getElementById('pin-modal');
  const pinForm = document.getElementById('pin-form');
  const pinInput = document.getElementById('pin-input');
  const pinError = document.getElementById('pin-error');
  const pinCancelBtn = document.getElementById('pin-cancel-btn');
  const toastEl = document.getElementById('toast');

  // Audio Engine State (Web Audio API for sample-accurate playhead, waveform, hit ticks & metronome)
  let audioCtx = null;
  let audioBuffer = null;
  let activeSource = null;
  let isPlaying = false;
  let playheadSec = 0;
  let playStartCtxTime = 0;
  let playStartOffsetSec = 0;
  let playbackRate = 1.0;
  let waveformPeaks = null; // Float32Array of peak amplitudes per 20ms bucket
  const WAVE_BUCKET_SEC = 0.02;

  // Editor State
  let currentSongId = songSelect.value;
  let beatmap = null;
  let notes = [];
  let songDuration = 32;
  let bpm = 120;
  let phaseSec = 0;
  let approachTime = 1.0;
  let pxPerSec = Number(zoomSlider.value) || 180;
  let snapDiv = Number(snapSelect.value) || 2;

  let hitTicksEnabled = true;
  let metronomeEnabled = false;
  let tapRecordEnabled = false;
  let activeTool = 'edit'; // 'edit' | 'pan' | 'erase'
  let loopEnabled = false;
  let loopA = null;
  let loopB = null;

  let selectedId = null;
  const selectedIds = new Set();
  let clipboardNotes = [];
  let selectBox = null; // { startX, startY, curX, curY }
  let nextUid = 1;
  let undoStack = [];
  let overlapIds = new Set();

  // Playback tick tracking
  let prevPlayheadSec = 0;

  // Tap-to-record active keys
  const activeRecordKeys = new Map(); // lane -> { startTime, noteObj }

  // Dragging interaction
  let dragState = null; // { mode: 'scrub' | 'move' | 'resize', note, origTime, origLane, origHold, offsetX }
  let toastTimer = null;

  // ==========================================================================
  // Audio Helpers (with iOS Silent-Mode Playback Unlock)
  // ==========================================================================
  const SILENT_WAV = 'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';
  let iosAudioUnlocked = false;

  function unlockIosPlayback() {
    if (typeof navigator !== 'undefined' && navigator.audioSession) {
      try { navigator.audioSession.type = 'playback'; } catch (_) {}
    }
    if (!iosAudioUnlocked && typeof document !== 'undefined') {
      try {
        const a = document.createElement('audio');
        a.setAttribute('playsinline', '');
        a.playsInline = true;
        a.src = SILENT_WAV;
        a.volume = 0.01;
        const p = a.play();
        if (p && typeof p.then === 'function') {
          p.then(() => { iosAudioUnlocked = true; a.pause(); }).catch(() => {});
        } else {
          iosAudioUnlocked = true;
        }
      } catch (_) {}
    }
  }

  window.addEventListener('touchstart', unlockIosPlayback, { passive: true });
  window.addEventListener('pointerdown', unlockIosPlayback, { passive: true });

  function ensureAudioCtx() {
    unlockIosPlayback();
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      audioCtx = new AC({ latencyHint: 'interactive' });
    }
    if (audioCtx.state === 'suspended' || audioCtx.state === 'interrupted') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function playHitTick(lane = 0, isRelease = false) {
    const ac = ensureAudioCtx();
    const now = ac.currentTime;
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    const freqs = [880, 987.77, 1174.66, 1318.51];
    osc.type = isRelease ? 'sine' : 'triangle';
    osc.frequency.setValueAtTime(isRelease ? 660 : freqs[lane % 4], now);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(isRelease ? 0.14 : 0.24, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (isRelease ? 0.055 : 0.075));
    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start(now);
    osc.stop(now + 0.085);
  }

  function playMetronomeClick(accent = false) {
    const ac = ensureAudioCtx();
    const now = ac.currentTime;
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(accent ? 1500 : 1000, now);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(accent ? 0.14 : 0.08, now + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.03);
    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start(now);
    osc.stop(now + 0.035);
  }

  function buildWaveformPeaks(buffer) {
    const ch = buffer.getChannelData(0);
    const sr = buffer.sampleRate;
    const bucketSamples = Math.max(1, Math.floor(sr * WAVE_BUCKET_SEC));
    const count = Math.ceil(ch.length / bucketSamples);
    const peaks = new Float32Array(count);
    for (let i = 0; i < count; i += 1) {
      let max = 0;
      const start = i * bucketSamples;
      const end = Math.min(ch.length, start + bucketSamples);
      for (let j = start; j < end; j += 4) {
        const v = Math.abs(ch[j]);
        if (v > max) max = v;
      }
      peaks[i] = max;
    }
    return peaks;
  }

  function stopPlayback(resetBtn = true) {
    if (activeSource) {
      const s = activeSource;
      activeSource = null;
      try {
        s.onended = null;
        s.stop();
        s.disconnect();
      } catch (_) {}
    }
    isPlaying = false;
    activeRecordKeys.clear();
    if (resetBtn) {
      btnPlay.textContent = 'Play';
    }
  }

  function startPlayback(fromSec = playheadSec) {
    if (!audioBuffer) {
      showToast('Audio still loading…');
      return;
    }
    stopPlayback(false);
    const ac = ensureAudioCtx();

    // If at/near the end of the song, automatically restart from the beginning!
    let offset = fromSec;
    if (offset >= songDuration - 0.15 || offset < 0) {
      offset = 0;
      timelineScroll.scrollLeft = 0;
    }
    offset = Math.max(0, Math.min(offset, Math.max(0, songDuration - 0.05)));

    const src = ac.createBufferSource();
    src.buffer = audioBuffer;
    src.playbackRate.value = playbackRate;
    src.connect(ac.destination);
    src.start(0, offset);

    activeSource = src;
    playStartCtxTime = ac.currentTime;
    playStartOffsetSec = offset;
    playheadSec = offset;
    prevPlayheadSec = offset;
    isPlaying = true;
    btnPlay.textContent = 'Pause';

    src.onended = () => {
      if (activeSource === src) {
        stopPlayback(true);
        if (loopEnabled && loopA !== null && loopB !== null && loopB > loopA + 0.2) {
          startPlayback(loopA);
        } else {
          playheadSec = songDuration;
          prevPlayheadSec = songDuration;
        }
      }
    };
  }

  function getCurrentPlayhead() {
    if (!isPlaying || !audioCtx) return playheadSec;
    return playStartOffsetSec + Math.max(0, audioCtx.currentTime - playStartCtxTime) * playbackRate;
  }

  // ==========================================================================
  // Utility & Validation (Single-Tile-Per-Horizontal-Level Invariant)
  // ==========================================================================
  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.remove('hidden');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.add('hidden'), 2400);
  }

  function formatTime(sec) {
    const s = Math.max(0, sec);
    const m = Math.floor(s / 60);
    const rem = s - m * 60;
    const whole = Math.floor(rem);
    const ms = Math.floor((rem - whole) * 1000);
    return `${String(m).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
  }

  function snapTime(t) {
    const clamped = Math.max(0.05, Math.min(songDuration - 0.1, t));
    if (!snapDiv || bpm <= 0) return Math.round(clamped * 1000) / 1000;
    const step = (60 / bpm) / snapDiv;
    const snapped = phaseSec + Math.round((clamped - phaseSec) / step) * step;
    return Math.round(Math.max(0.05, Math.min(songDuration - 0.1, snapped)) * 1000) / 1000;
  }

  function getMinSafeGapSec() {
    // Matches game.js single-level non-overlap budget (~0.24 * approachTime, floor 0.18s)
    return Math.round(Math.max(0.18, approachTime * 0.24) * 1000) / 1000;
  }

  function sortNotes() {
    notes.sort((a, b) => a.time - b.time || a.lane - b.lane);
  }

  function pushUndo() {
    const snapshot = notes.map((n) => ({ ...n }));
    undoStack.push(snapshot);
    if (undoStack.length > 50) undoStack.shift();
  }

  function undo() {
    if (undoStack.length === 0) return;
    notes = undoStack.pop();
    selectedId = null;
    recomputeValidationAndUI();
    showToast('Undid last change');
  }

  function getDraftStorageKey(songId) {
    return `beatline_draft_${editorUserId}_${songId}`;
  }

  function scheduleDraftSave() {
    if (suppressAutoDraft || !currentSongId || notes.length === 0) return;
    if (draftSaveTimer) clearTimeout(draftSaveTimer);
    draftSaveTimer = setTimeout(() => {
      try {
        const draft = buildExportBeatmap();
        localStorage.setItem(getDraftStorageKey(currentSongId), JSON.stringify({
          savedAt: Date.now(),
          phaseSec,
          beatmap: draft
        }));
        draftStatus.textContent = 'Draft saved';
        draftStatus.classList.add('saved');
      } catch (_) {}
    }, 280);
  }

  function recomputeValidationAndUI(saveDraft = true) {
    sortNotes();
    overlapIds = new Set();
    const minSafe = getMinSafeGapSec();
    let minGap = Infinity;

    for (let i = 1; i < notes.length; i += 1) {
      const prev = notes[i - 1];
      const curr = notes[i];
      const prevEnd = prev.time + (prev.hold || 0);
      const gap = curr.time - prevEnd;
      if (gap < minGap) minGap = gap;
      if (gap < minSafe - 0.002) {
        overlapIds.add(prev._uid);
        overlapIds.add(curr._uid);
      }
    }

    const overlapPairs = countOverlapPairs();
    if (overlapPairs === 0) {
      overlapBadge.className = 'status-pill ok';
      overlapBadge.textContent = '0 Overlaps';
    } else {
      overlapBadge.className = 'status-pill bad';
      overlapBadge.textContent = `${overlapPairs} Overlap${overlapPairs > 1 ? 's' : ''}`;
    }

    const holdCount = notes.filter((n) => (n.hold || 0) > 0).length;
    const minGapStr = Number.isFinite(minGap) ? `${minGap.toFixed(3)}s` : '-';
    metaCounts.textContent = `${notes.length} tiles · ${holdCount} holds · minGap: ${minGapStr} (safe ≥ ${minSafe.toFixed(2)}s)`;
    updateInspector();
    if (saveDraft) scheduleDraftSave();
  }

  function countOverlapPairs() {
    const minSafe = getMinSafeGapSec();
    let count = 0;
    for (let i = 1; i < notes.length; i += 1) {
      const prevEnd = notes[i - 1].time + (notes[i - 1].hold || 0);
      if (notes[i].time - prevEnd < minSafe - 0.002) count += 1;
    }
    return count;
  }

  function autoFixOverlaps() {
    if (notes.length < 2) return;
    pushUndo();
    sortNotes();
    const minSafe = getMinSafeGapSec() + 0.005;
    let fixed = 0;

    for (let i = 1; i < notes.length; i += 1) {
      const prev = notes[i - 1];
      const curr = notes[i];
      const prevEnd = prev.time + (prev.hold || 0);
      if (curr.time - prevEnd < minSafe) {
        // First try shortening a hold tile if prev is a hold
        if (prev.hold > 0) {
          const maxHold = curr.time - prev.time - minSafe;
          if (maxHold >= MIN_HOLD_SEC) {
            prev.hold = Math.round(maxHold * 1000) / 1000;
            prev.dur = prev.hold;
            fixed += 1;
            continue;
          } else {
            prev.hold = 0;
            prev.dur = 0.24;
            fixed += 1;
          }
        }
        // If still too close, nudge curr forward to maintain strict single-level clearance
        if (curr.time - prev.time < minSafe) {
          curr.time = Math.round(Math.min(songDuration - 0.2, prev.time + minSafe) * 1000) / 1000;
          fixed += 1;
        }
      }
    }
    recomputeValidationAndUI();
    showToast(fixed > 0 ? `Auto-fixed ${fixed} overlap(s)!` : 'No overlaps to fix.');
  }

  function getSelectedNote() {
    return notes.find((n) => n._uid === selectedId) || null;
  }

  function updateInspector() {
    const n = getSelectedNote();
    const disabled = !n;
    inspTime.disabled = disabled;
    inspLane.disabled = disabled;
    inspHold.disabled = disabled;
    inspTag.disabled = disabled;
    btnDeleteTile.disabled = disabled;
    if (!n) {
      inspTime.value = '';
      inspHold.value = '';
      return;
    }
    inspTime.value = n.time.toFixed(3);
    inspLane.value = String(n.lane);
    inspHold.value = (n.hold || 0).toFixed(3);
    inspTag.value = n.tag || '';
  }

  function buildExportBeatmap() {
    sortNotes();
    let minGap = Infinity;
    for (let i = 1; i < notes.length; i += 1) {
      const g = notes[i].time - (notes[i - 1].time + (notes[i - 1].hold || 0));
      if (g < minGap) minGap = g;
    }
    const cleanNotes = notes.map((n) => {
      const out = {
        time: Math.round(n.time * 1000) / 1000,
        lane: n.lane,
        midi: n.midi || DEFAULT_MIDI[n.lane],
        dur: n.hold > 0 ? Math.round(n.hold * 1000) / 1000 : 0.24
      };
      if (n.hold >= MIN_HOLD_SEC) out.hold = Math.round(n.hold * 1000) / 1000;
      if (n.tag) out.tag = n.tag;
      return out;
    });

    return {
      ...(beatmap || {}),
      id: currentSongId,
      bpm: Number(bpmInput.value) || bpm,
      duration: Math.round(songDuration * 1000) / 1000,
      approachTime: Number(approachInput.value) || approachTime,
      minDeltaT: Number.isFinite(minGap) ? Math.round(Math.max(0.05, minGap) * 1000) / 1000 : 0.5,
      leadIn: cleanNotes.length > 0 ? cleanNotes[0].time : 1.0,
      notes: cleanNotes
    };
  }

  // ==========================================================================
  // Song Loading (Beatmap JSON + MP3 Audio Decode for Waveform)
  // ==========================================================================
  async function loadSong(songId, ignoreLocalDraft = false) {
    stopPlayback(true);
    suppressAutoDraft = true;
    currentSongId = songId;
    selectedId = null;
    undoStack = [];
    loopA = null;
    loopB = null;
    loopEnabled = false;
    btnLoop.textContent = 'Loop: OFF';
    btnLoop.classList.remove('active');
    playheadSec = 0;
    waveformPeaks = null;
    audioBuffer = null;

    showToast(`Loading ${songId}…`);

    const bmRes = await fetch(`/api/beatmaps/${encodeURIComponent(songId)}`, { cache: 'no-store' });
    if (!bmRes.ok) {
      suppressAutoDraft = false;
      showToast(`Failed to load beatmap ${songId}`);
      return;
    }
    const officialBm = await bmRes.json();
    beatmap = officialBm;

    const knownPhase = {
      song0_tutorial: 0.0,
      song1_children: 0.228,
      song2_billie_jean: 0.206,
      song3_avy_2009: 0.375,
      song4_megalovania: 0.468
    };
    phaseSec = knownPhase[songId] !== undefined ? knownPhase[songId] : 0;

    // Restore per-user local draft if present
    let restoredDraft = false;
    if (!ignoreLocalDraft) {
      try {
        const raw = localStorage.getItem(getDraftStorageKey(songId));
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && parsed.beatmap && Array.isArray(parsed.beatmap.notes) && parsed.beatmap.notes.length > 0) {
            beatmap = { ...officialBm, ...parsed.beatmap };
            if (typeof parsed.phaseSec === 'number') phaseSec = parsed.phaseSec;
            restoredDraft = true;
          }
        }
      } catch (_) {}
    }

    bpm = beatmap.bpm || 120;
    approachTime = beatmap.approachTime || 1.0;
    songDuration = beatmap.duration || 32;

    bpmInput.value = String(bpm);
    phaseInput.value = String(phaseSec);
    approachInput.value = String(approachTime);

    notes = (beatmap.notes || []).map((n) => ({
      _uid: nextUid++,
      time: Number(n.time) || 0,
      lane: Math.max(0, Math.min(3, Math.floor(Number(n.lane) || 0))),
      midi: n.midi || DEFAULT_MIDI[n.lane || 0],
      dur: n.dur || 0.24,
      hold: Number(n.hold) || 0,
      tag: n.tag || ''
    }));

    if (restoredDraft) {
      draftStatus.textContent = 'Draft restored';
      draftStatus.classList.add('saved');
    } else {
      draftStatus.textContent = 'Official chart';
      draftStatus.classList.remove('saved');
    }

    recomputeValidationAndUI(false);
    suppressAutoDraft = false;
    resizeTimelineCanvas();
    fetchSubmissionsForCurrentSong();

    // Fetch and decode MP3 audio for playback + waveform visualization
    try {
      const ac = ensureAudioCtx();
      const audioKey = beatmap.audioKey || songId;
      const res = await fetch(`/assets/audio/${encodeURIComponent(audioKey)}.mp3`);
      if (res.ok) {
        const arr = await res.arrayBuffer();
        const decoded = await ac.decodeAudioData(arr);
        if (currentSongId === songId) {
          audioBuffer = decoded;
          songDuration = decoded.duration;
          waveformPeaks = buildWaveformPeaks(decoded);
          resizeTimelineCanvas();
          showToast(restoredDraft ? `Restored your draft for ${beatmap.title || songId}` : `Ready: ${beatmap.title || songId}`);
        }
      }
    } catch (_) {
      showToast('Loaded beatmap (no MP3 waveform available)');
    }
  }

  // ==========================================================================
  // Canvas Sizing & Rendering (60fps)
  // ==========================================================================
  const timelineSpacer = document.createElement('div');
  timelineSpacer.style.height = '1px';
  timelineSpacer.style.pointerEvents = 'none';
  timelineSpacer.style.marginTop = '-1px';
  timelineScroll.appendChild(timelineSpacer);

  let currentDpr = Math.min(window.devicePixelRatio || 1, 2);

  function resizeTimelineCanvas() {
    const viewW = Math.max(320, timelineScroll.clientWidth);
    const viewH = Math.max(260, timelineScroll.clientHeight);
    const totalW = Math.max(viewW, Math.ceil((songDuration + 2) * pxPerSec));
    currentDpr = Math.min(window.devicePixelRatio || 1, 2);

    canvas.width = Math.floor(viewW * currentDpr);
    canvas.height = Math.floor(viewH * currentDpr);
    canvas.style.width = `${viewW}px`;
    canvas.style.height = `${viewH}px`;
    canvas.style.position = 'sticky';
    canvas.style.left = '0px';
    canvas.style.top = '0px';
    canvas.style.display = 'block';
    timelineSpacer.style.width = `${totalW}px`;
  }

  window.addEventListener('resize', resizeTimelineCanvas);

  function timeToX(sec) {
    return sec * pxPerSec;
  }

  function xToTime(x) {
    return Math.max(0, Math.min(songDuration, x / pxPerSec));
  }

  function getLaneMetrics() {
    const h = timelineScroll.clientHeight;
    const lanesH = Math.max(100, h - RULER_HEIGHT);
    const laneH = lanesH / 4;
    return { h, lanesH, laneH };
  }

  function triggerPlaybackFeedback(fromSec, toSec) {
    if (toSec <= fromSec || toSec - fromSec > 0.25) return;

    if (hitTicksEnabled) {
      for (let i = 0; i < notes.length; i += 1) {
        const n = notes[i];
        if (n.time > fromSec && n.time <= toSec) {
          playHitTick(n.lane, false);
        }
        if (n.hold > 0) {
          const endT = n.time + n.hold;
          if (endT > fromSec && endT <= toSec) {
            playHitTick(n.lane, true);
          }
        }
      }
    }

    if (metronomeEnabled && bpm > 0) {
      const beatDur = 60 / bpm;
      const prevBeat = Math.floor((fromSec - phaseSec) / beatDur);
      const currBeat = Math.floor((toSec - phaseSec) / beatDur);
      if (currBeat > prevBeat && currBeat >= 0) {
        playMetronomeClick(currBeat % 4 === 0);
      }
    }
  }

  function renderFrame() {
    if (isPlaying) {
      const cur = getCurrentPlayhead();
      if (loopEnabled && loopA !== null && loopB !== null && loopB > loopA + 0.2 && cur >= loopB) {
        startPlayback(loopA);
      } else {
        triggerPlaybackFeedback(prevPlayheadSec, cur);
        playheadSec = cur;
        prevPlayheadSec = cur;

        // Smoothly follow playhead when it approaches right edge of scroll viewport
        const px = timeToX(playheadSec);
        const viewW = timelineScroll.clientWidth;
        if (px > timelineScroll.scrollLeft + viewW * 0.78 || px < timelineScroll.scrollLeft) {
          timelineScroll.scrollLeft = Math.max(0, px - viewW * 0.22);
        }
      }
    }

    // Update live tap-to-record holds
    if (isPlaying && activeRecordKeys.size > 0) {
      for (const rec of activeRecordKeys.values()) {
        const heldDur = playheadSec - rec.startTime;
        if (heldDur >= RECORD_HOLD_THRESHOLD_SEC) {
          rec.noteObj.hold = Math.round(heldDur * 1000) / 1000;
          rec.noteObj.dur = rec.noteObj.hold;
        }
      }
    }

    const nextTimeText = `${formatTime(playheadSec)} / ${formatTime(songDuration)}`;
    if (timeReadout.textContent !== nextTimeText) {
      timeReadout.textContent = nextTimeText;
    }

    // Phones use the vertical portrait stage instead of the horizontal timeline
    if (isMobile) {
      renderMobileFrame();
      requestAnimationFrame(renderFrame);
      return;
    }

    const { h, laneH } = getLaneMetrics();
    const scrollL = timelineScroll.scrollLeft;
    const viewW = timelineScroll.clientWidth;
    ctx.setTransform(currentDpr, 0, 0, currentDpr, -scrollL * currentDpr, 0);
    const visStartX = Math.max(0, scrollL - 40);
    const visEndX = scrollL + viewW + 40;
    const visStartT = xToTime(visStartX);
    const visEndT = xToTime(visEndX);

    // Clear visible slice
    ctx.fillStyle = '#060812';
    ctx.fillRect(visStartX, 0, visEndX - visStartX, h);

    // Draw 4 lane bands
    for (let l = 0; l < 4; l += 1) {
      const ly = RULER_HEIGHT + l * laneH;
      ctx.fillStyle = l % 2 === 0 ? '#0a0f22' : '#0d1329';
      ctx.fillRect(visStartX, ly, visEndX - visStartX, laneH);
      ctx.strokeStyle = 'rgba(130, 160, 255, 0.12)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(visStartX, ly);
      ctx.lineTo(visEndX, ly);
      ctx.stroke();
    }

    // Draw Audio Waveform backdrop behind lanes
    if (waveformPeaks) {
      const midY = RULER_HEIGHT + (h - RULER_HEIGHT) / 2;
      const maxAmpH = (h - RULER_HEIGHT) * 0.44;
      const startBucket = Math.max(0, Math.floor(visStartT / WAVE_BUCKET_SEC));
      const endBucket = Math.min(waveformPeaks.length - 1, Math.ceil(visEndT / WAVE_BUCKET_SEC));

      ctx.fillStyle = 'rgba(0, 245, 212, 0.14)';
      for (let b = startBucket; b <= endBucket; b += 1) {
        const amp = waveformPeaks[b];
        if (amp < 0.01) continue;
        const bx = timeToX(b * WAVE_BUCKET_SEC);
        const bw = Math.max(1.5, WAVE_BUCKET_SEC * pxPerSec - 0.5);
        const bh = amp * maxAmpH;
        ctx.fillRect(bx, midY - bh, bw, bh * 2);
      }
    }

    // Draw BPM Beat & Subdivision Grid Lines
    if (bpm > 0) {
      const beatDur = 60 / bpm;
      const sub = snapDiv > 0 ? snapDiv : 2;
      const stepDur = beatDur / sub;
      const firstStep = Math.floor((visStartT - phaseSec) / stepDur);
      const lastStep = Math.ceil((visEndT - phaseSec) / stepDur);

      for (let k = firstStep; k <= lastStep; k += 1) {
        const gt = phaseSec + k * stepDur;
        if (gt < 0 || gt > songDuration) continue;
        const gx = timeToX(gt);
        const isMainBeat = (k % sub === 0);
        const isBar = isMainBeat && ((Math.round(k / sub) % 4) === 0);

        ctx.strokeStyle = isBar
          ? 'rgba(255, 209, 102, 0.34)'
          : isMainBeat
            ? 'rgba(255, 255, 255, 0.16)'
            : 'rgba(255, 255, 255, 0.06)';
        ctx.lineWidth = isBar ? 1.5 : 1;
        ctx.beginPath();
        ctx.moveTo(gx, RULER_HEIGHT);
        ctx.lineTo(gx, h);
        ctx.stroke();
      }
    }

    // Draw Time Ruler
    ctx.fillStyle = '#111629';
    ctx.fillRect(visStartX, 0, visEndX - visStartX, RULER_HEIGHT);
    ctx.strokeStyle = 'rgba(130, 160, 255, 0.22)';
    ctx.beginPath();
    ctx.moveTo(visStartX, RULER_HEIGHT);
    ctx.lineTo(visEndX, RULER_HEIGHT);
    ctx.stroke();

    // Loop A-B highlight
    if (loopA !== null && loopB !== null && loopB > loopA) {
      const ax = timeToX(loopA);
      const bx = timeToX(loopB);
      ctx.fillStyle = loopEnabled ? 'rgba(0, 245, 212, 0.22)' : 'rgba(255, 255, 255, 0.08)';
      ctx.fillRect(ax, 0, bx - ax, RULER_HEIGHT);
      ctx.strokeStyle = '#00f5d4';
      ctx.lineWidth = 2;
      ctx.strokeRect(ax, 1, bx - ax, RULER_HEIGHT - 2);
    }

    // Second ticks on ruler
    ctx.fillStyle = '#9aa7cc';
    ctx.font = '700 10px ui-monospace, Menlo, monospace';
    ctx.textAlign = 'left';
    const secStart = Math.max(0, Math.floor(visStartT));
    const secEnd = Math.ceil(visEndT);
    for (let s = secStart; s <= secEnd; s += 1) {
      const sx = timeToX(s);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(sx, RULER_HEIGHT - 10);
      ctx.lineTo(sx, RULER_HEIGHT);
      ctx.stroke();
      ctx.fillText(`${s}s`, sx + 3, 14);
    }

    // Draw Tiles (Tap & Hold)
    const padY = Math.max(10, Math.round(laneH * 0.16));
    const tileH = Math.max(24, laneH - padY * 2);

    for (let i = 0; i < notes.length; i += 1) {
      const n = notes[i];
      const x = timeToX(n.time);
      const holdW = (n.hold || 0) * pxPerSec;
      const totalW = Math.max(TILE_HEAD_WIDTH, TILE_HEAD_WIDTH + holdW);
      if (x + totalW < visStartX || x > visEndX) continue;

      const y = RULER_HEIGHT + n.lane * laneH + padY;
      const color = LANE_COLORS[n.lane];
      const isSelected = n._uid === selectedId || selectedIds.has(n._uid);
      const hasOverlap = overlapIds.has(n._uid);

      // Hold tail ribbon
      if (n.hold > 0) {
        ctx.fillStyle = `${color}44`;
        ctx.strokeStyle = hasOverlap ? '#ff3b5c' : color;
        ctx.lineWidth = isSelected ? 2.5 : 1.5;
        ctx.beginPath();
        ctx.roundRect(x, y + 4, totalW, tileH - 8, 7);
        ctx.fill();
        ctx.stroke();

        // Right-edge drag handle for hold resizing
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(x + totalW - 5, y + 8, 4, tileH - 16);
      }

      // Tile head block
      ctx.fillStyle = n.tag === 'clap' ? '#32184f' : '#1b2654';
      ctx.strokeStyle = hasOverlap ? '#ff3b5c' : isSelected ? '#ffffff' : color;
      ctx.lineWidth = hasOverlap ? 3 : isSelected ? 3 : 2;
      ctx.beginPath();
      ctx.roundRect(x - 2, y, TILE_HEAD_WIDTH, tileH, 6);
      ctx.fill();
      ctx.stroke();

      // Golden beat-alignment stripe right at exact n.time (x)
      ctx.fillStyle = '#ffd166';
      ctx.fillRect(x - 1, y + 3, 4, tileH - 6);

      if (hasOverlap) {
        ctx.fillStyle = '#ff3b5c';
        ctx.font = '900 10px -apple-system, sans-serif';
        ctx.fillText('!', x + 6, y + 13);
      }
    }

    // Draw Marquee Selection Box
    if (selectBox) {
      const bx = Math.min(selectBox.startX, selectBox.curX);
      const by = Math.min(selectBox.startY, selectBox.curY);
      const bw = Math.abs(selectBox.curX - selectBox.startX);
      const bh = Math.abs(selectBox.curY - selectBox.startY);
      ctx.fillStyle = 'rgba(0, 245, 212, 0.14)';
      ctx.fillRect(bx, by, bw, bh);
      ctx.strokeStyle = '#00f5d4';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(bx, by, bw, bh);
    }

    // Draw Playhead line
    const phX = timeToX(playheadSec);
    ctx.strokeStyle = '#ff2e93';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(phX, 0);
    ctx.lineTo(phX, h);
    ctx.stroke();

    ctx.fillStyle = '#ff2e93';
    ctx.beginPath();
    ctx.moveTo(phX - 7, 0);
    ctx.lineTo(phX + 7, 0);
    ctx.lineTo(phX, 11);
    ctx.closePath();
    ctx.fill();

    requestAnimationFrame(renderFrame);
  }

  // ==========================================================================
  // Mouse / Pointer Editing on Timeline Canvas
  // ==========================================================================
  function hitTestNote(mx, my) {
    const { laneH } = getLaneMetrics();
    const lane = Math.floor((my - RULER_HEIGHT) / laneH);
    if (lane < 0 || lane > 3) return null;

    for (let i = notes.length - 1; i >= 0; i -= 1) {
      const n = notes[i];
      if (n.lane !== lane) continue;
      const x = timeToX(n.time);
      const totalW = Math.max(TILE_HEAD_WIDTH, TILE_HEAD_WIDTH + (n.hold || 0) * pxPerSec);
      // Generous touch-friendly right-edge resize handle hit zone
      if (mx >= x + totalW - 10 && mx <= x + totalW + 14) {
        return { note: n, part: 'resize' };
      }
      if (mx >= x - 8 && mx <= x + totalW + 4) {
        return { note: n, part: 'body' };
      }
    }
    return null;
  }

  canvas.addEventListener('pointerdown', (e) => {
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left + timelineScroll.scrollLeft;
    const my = e.clientY - rect.top;

    // Right-click always deletes tile
    if (e.button === 2) {
      const hit = hitTestNote(mx, my);
      if (hit) {
        pushUndo();
        notes = notes.filter((n) => n._uid !== hit.note._uid);
        if (selectedId === hit.note._uid) selectedId = null;
        recomputeValidationAndUI();
      }
      return;
    }

    // Clicking the ruler always scrubs playhead
    if (my <= RULER_HEIGHT) {
      const t = xToTime(mx);
      playheadSec = t;
      prevPlayheadSec = t;
      if (isPlaying) startPlayback(t);
      dragState = { mode: 'scrub' };
      canvas.setPointerCapture(e.pointerId);
      return;
    }

    // Pan tool: 1-finger horizontal scroll without touching tiles
    if (activeTool === 'pan') {
      dragState = {
        mode: 'pan',
        startClientX: e.clientX,
        startScrollLeft: timelineScroll.scrollLeft
      };
      canvas.setPointerCapture(e.pointerId);
      return;
    }

    const hit = hitTestNote(mx, my);

    // Erase tool: 1-tap tile deletion (ideal for mobile thumbs!)
    if (activeTool === 'erase') {
      if (hit) {
        pushUndo();
        notes = notes.filter((n) => n._uid !== hit.note._uid);
        if (selectedId === hit.note._uid) selectedId = null;
        recomputeValidationAndUI();
      }
      return;
    }

    if (hit) {
      if (e.shiftKey) {
        if (selectedIds.has(hit.note._uid)) {
          selectedIds.delete(hit.note._uid);
          if (selectedId === hit.note._uid) selectedId = selectedIds.size ? Array.from(selectedIds)[0] : null;
        } else {
          selectedIds.add(hit.note._uid);
          selectedId = hit.note._uid;
        }
        updateInspector();
        return;
      }

      if (!selectedIds.has(hit.note._uid)) {
        selectedIds.clear();
        selectedIds.add(hit.note._uid);
      }
      selectedId = hit.note._uid;
      updateInspector();
      pushUndo();

      if (hit.part !== 'resize' && selectedIds.size > 1) {
        const groupOffsets = [];
        for (const n of notes) {
          if (selectedIds.has(n._uid)) {
            groupOffsets.push({ note: n, origTime: n.time, origLane: n.lane });
          }
        }
        dragState = {
          mode: 'move_group',
          anchorNote: hit.note,
          anchorOrigTime: hit.note.time,
          offsetX: mx - timeToX(hit.note.time),
          groupOffsets
        };
      } else {
        dragState = {
          mode: hit.part === 'resize' ? 'resize' : 'move',
          note: hit.note,
          offsetX: mx - timeToX(hit.note.time)
        };
      }
      canvas.setPointerCapture(e.pointerId);
      return;
    }

    // Marquee selection in Select tool or Shift+Drag on empty space
    if (activeTool === 'select' || e.shiftKey) {
      if (!e.shiftKey) {
        selectedIds.clear();
        selectedId = null;
      }
      selectBox = { startX: mx, startY: my, curX: mx, curY: my };
      dragState = { mode: 'marquee', additive: e.shiftKey, baseIds: new Set(selectedIds) };
      canvas.setPointerCapture(e.pointerId);
      return;
    }

    // Empty lane click -> add new tile!
    selectedIds.clear();
    const { laneH } = getLaneMetrics();
    const lane = Math.max(0, Math.min(3, Math.floor((my - RULER_HEIGHT) / laneH)));
    const newTime = snapTime(xToTime(mx));
    pushUndo();
    const newNote = {
      _uid: nextUid++,
      time: newTime,
      lane,
      midi: DEFAULT_MIDI[lane],
      dur: 0.24,
      hold: 0,
      tag: ''
    };
    notes.push(newNote);
    selectedId = newNote._uid;
    selectedIds.add(newNote._uid);
    recomputeValidationAndUI();
    playHitTick(lane, false);

    // Allow immediately dragging rightward to turn the new tile into a hold!
    dragState = { mode: 'resize', note: newNote };
    canvas.setPointerCapture(e.pointerId);
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!dragState) return;
    if (dragState.mode === 'pan') {
      const dx = e.clientX - dragState.startClientX;
      timelineScroll.scrollLeft = Math.max(0, dragState.startScrollLeft - dx);
      return;
    }

    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left + timelineScroll.scrollLeft;
    const my = e.clientY - rect.top;

    if (dragState.mode === 'scrub') {
      const t = xToTime(mx);
      playheadSec = t;
      prevPlayheadSec = t;
      if (isPlaying) startPlayback(t);
      return;
    }

    if (dragState.mode === 'marquee' && selectBox) {
      selectBox.curX = mx;
      selectBox.curY = my;
      const bx1 = Math.min(selectBox.startX, selectBox.curX);
      const bx2 = Math.max(selectBox.startX, selectBox.curX);
      const by1 = Math.min(selectBox.startY, selectBox.curY);
      const by2 = Math.max(selectBox.startY, selectBox.curY);
      const { laneH } = getLaneMetrics();
      const padY = Math.max(10, Math.round(laneH * 0.16));
      const tileH = Math.max(24, laneH - padY * 2);

      selectedIds.clear();
      if (dragState.additive) {
        dragState.baseIds.forEach((id) => selectedIds.add(id));
      }
      for (const n of notes) {
        const nx = timeToX(n.time);
        const nw = Math.max(TILE_HEAD_WIDTH, TILE_HEAD_WIDTH + (n.hold || 0) * pxPerSec);
        const ny = RULER_HEIGHT + n.lane * laneH + padY;
        if (nx + nw >= bx1 && nx <= bx2 && ny + tileH >= by1 && ny <= by2) {
          selectedIds.add(n._uid);
        }
      }
      selectedId = selectedIds.size ? Array.from(selectedIds)[0] : null;
      return;
    }

    if (dragState.mode === 'move_group') {
      const targetT = snapTime(xToTime(mx - dragState.offsetX));
      const dt = targetT - dragState.anchorOrigTime;
      for (const item of dragState.groupOffsets) {
        item.note.time = Math.max(0, Math.min(songDuration, Math.round((item.origTime + dt) * 1000) / 1000));
      }
      dragState.changed = true;
      return;
    }

    if (dragState.mode === 'move') {
      const { laneH } = getLaneMetrics();
      const lane = Math.max(0, Math.min(3, Math.floor((my - RULER_HEIGHT) / laneH)));
      const newT = snapTime(xToTime(mx - dragState.offsetX));
      dragState.note.time = newT;
      dragState.note.lane = lane;
      dragState.changed = true;
    } else if (dragState.mode === 'resize') {
      const endT = snapTime(xToTime(mx));
      const holdLen = endT - dragState.note.time;
      if (holdLen >= MIN_HOLD_SEC) {
        dragState.note.hold = Math.round(Math.min(8, holdLen) * 1000) / 1000;
        dragState.note.dur = dragState.note.hold;
      } else {
        dragState.note.hold = 0;
        dragState.note.dur = 0.24;
      }
      dragState.changed = true;
    }
  });

  canvas.addEventListener('pointerup', () => {
    selectBox = null;
    if (dragState && dragState.mode === 'marquee') {
      updateInspector();
      if (selectedIds.size > 0) showToast(`Selected ${selectedIds.size} tile${selectedIds.size > 1 ? 's' : ''}`);
    } else if (dragState && dragState.changed) {
      recomputeValidationAndUI();
    }
    dragState = null;
  });

  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  function copySelectedNotes() {
    const sel = notes.filter((n) => selectedIds.has(n._uid) || n._uid === selectedId).sort((a, b) => a.time - b.time);
    if (sel.length === 0) {
      showToast('Select tile(s) first.');
      return;
    }
    const baseT = sel[0].time;
    clipboardNotes = sel.map((n) => ({
      dt: n.time - baseT,
      lane: n.lane,
      midi: n.midi,
      dur: n.dur,
      hold: n.hold || 0,
      tag: n.tag || ''
    }));
    showToast(`Copied ${clipboardNotes.length} tile${clipboardNotes.length > 1 ? 's' : ''}!`);
  }

  function pasteCopiedNotes() {
    if (!clipboardNotes || clipboardNotes.length === 0) {
      showToast('Clipboard is empty.');
      return;
    }
    pushUndo();
    const anchorT = snapTime(isPlaying ? getCurrentPlayhead() : playheadSec);
    selectedIds.clear();
    let firstId = null;
    for (const c of clipboardNotes) {
      const t = Math.round(Math.min(songDuration - 0.05, Math.max(0, anchorT + c.dt)) * 1000) / 1000;
      const newNote = {
        _uid: nextUid++,
        time: t,
        lane: c.lane,
        midi: c.midi,
        dur: c.dur,
        hold: c.hold,
        tag: c.tag
      };
      notes.push(newNote);
      selectedIds.add(newNote._uid);
      if (firstId === null) firstId = newNote._uid;
    }
    selectedId = firstId;
    recomputeValidationAndUI();
    showToast(`Pasted ${clipboardNotes.length} tile${clipboardNotes.length > 1 ? 's' : ''} at ${formatTime(anchorT)}!`);
  }

  function deleteSelectedNotes() {
    if (selectedIds.size === 0 && selectedId === null) return;
    pushUndo();
    notes = notes.filter((n) => !selectedIds.has(n._uid) && n._uid !== selectedId);
    selectedIds.clear();
    selectedId = null;
    recomputeValidationAndUI();
  }

  const btnCopySel = document.getElementById('btn-copy-sel');
  const btnPasteSel = document.getElementById('btn-paste-sel');
  const btnDelSel = document.getElementById('btn-del-sel');
  if (btnCopySel) btnCopySel.addEventListener('click', copySelectedNotes);
  if (btnPasteSel) btnPasteSel.addEventListener('click', pasteCopiedNotes);
  if (btnDelSel) btnDelSel.addEventListener('click', deleteSelectedNotes);

  // ==========================================================================
  // Keyboard Shortcuts & Live Tap-to-Record (D/F/J/K or 1/2/3/4)
  // ==========================================================================
  const KEY_TO_LANE = { KeyD: 0, Digit1: 0, KeyF: 1, Digit2: 1, KeyJ: 2, Digit3: 2, KeyK: 3, Digit4: 3 };

  window.addEventListener('keydown', (e) => {
    if (e.target && ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) return;

    if (e.code === 'Space') {
      e.preventDefault();
      if (isPlaying) stopPlayback(true);
      else startPlayback(playheadSec);
      return;
    }

    if ((e.metaKey || e.ctrlKey) && e.code === 'KeyZ') {
      e.preventDefault();
      undo();
      return;
    }

    if ((e.metaKey || e.ctrlKey) && e.code === 'KeyA') {
      e.preventDefault();
      selectedIds.clear();
      notes.forEach((n) => selectedIds.add(n._uid));
      selectedId = notes.length ? notes[0]._uid : null;
      showToast(`Selected all ${selectedIds.size} tiles`);
      return;
    }

    if ((e.metaKey || e.ctrlKey) && e.code === 'KeyC') {
      e.preventDefault();
      copySelectedNotes();
      return;
    }

    if ((e.metaKey || e.ctrlKey) && e.code === 'KeyV') {
      e.preventDefault();
      pasteCopiedNotes();
      return;
    }

    if ((e.code === 'Backspace' || e.code === 'Delete') && (selectedIds.size > 0 || selectedId !== null)) {
      e.preventDefault();
      deleteSelectedNotes();
      return;
    }

    if (tapRecordEnabled && !e.repeat && KEY_TO_LANE[e.code] !== undefined) {
      e.preventDefault();
      const lane = KEY_TO_LANE[e.code];
      const curT = isPlaying ? getCurrentPlayhead() : playheadSec;
      const placedT = snapTime(curT);
      pushUndo();
      const noteObj = {
        _uid: nextUid++,
        time: placedT,
        lane,
        midi: DEFAULT_MIDI[lane],
        dur: 0.24,
        hold: 0,
        tag: ''
      };
      notes.push(noteObj);
      selectedId = noteObj._uid;
      activeRecordKeys.set(lane, { startTime: placedT, noteObj });
      playHitTick(lane, false);
      recomputeValidationAndUI();
    }
  });

  window.addEventListener('keyup', (e) => {
    const lane = KEY_TO_LANE[e.code];
    if (lane !== undefined && activeRecordKeys.has(lane)) {
      const rec = activeRecordKeys.get(lane);
      activeRecordKeys.delete(lane);
      const curT = isPlaying ? getCurrentPlayhead() : playheadSec;
      const heldDur = curT - rec.startTime;
      if (heldDur >= RECORD_HOLD_THRESHOLD_SEC) {
        rec.noteObj.hold = Math.round(Math.min(8, heldDur) * 1000) / 1000;
        rec.noteObj.dur = rec.noteObj.hold;
      } else {
        rec.noteObj.hold = 0;
        rec.noteObj.dur = 0.24;
      }
      recomputeValidationAndUI();
    }
  });

  // ==========================================================================
  // Community Submissions Panel & Actions
  // ==========================================================================
  function formatSubDate(ts) {
    try {
      return new Date(ts).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    } catch (_) {
      return '';
    }
  }

  async function fetchSubmissionsForCurrentSong() {
    const songId = currentSongId;
    subsSongLabel.textContent = `Charts for ${songSelect.options[songSelect.selectedIndex]?.text || songId}`;
    try {
      const res = await fetch(`/api/submissions?songId=${encodeURIComponent(songId)}`, { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      if (currentSongId !== songId) return;
      const list = Array.isArray(data.submissions) ? data.submissions : [];
      btnToggleSubs.textContent = `Submissions (${list.length})`;
      renderSubmissionsList(list);
    } catch (_) {}
  }

  function renderSubmissionsList(list) {
    submissionsList.textContent = '';
    if (!list.length) {
      const empty = document.createElement('div');
      empty.className = 'subs-empty';
      empty.textContent = 'No submissions yet for this song. Edit tiles and click Submit Chart!';
      submissionsList.appendChild(empty);
      return;
    }

    const canHostDelete = Boolean(nativeToken || cachedPin);

    for (const sub of list) {
      const card = document.createElement('div');
      card.className = `sub-card${sub.promotedAt ? ' promoted' : ''}`;

      const top = document.createElement('div');
      top.className = 'sub-top';
      const nameEl = document.createElement('div');
      nameEl.className = 'sub-name';
      nameEl.textContent = sub.chartName;
      top.appendChild(nameEl);
      if (sub.promotedAt) {
        const badge = document.createElement('span');
        badge.className = 'sub-badge';
        badge.textContent = 'OFFICIAL';
        top.appendChild(badge);
      }

      const meta = document.createElement('div');
      meta.className = 'sub-meta';
      meta.textContent = `by ${sub.authorName} · ${formatSubDate(sub.updatedAt || sub.createdAt)}`;

      const stats = document.createElement('div');
      stats.className = 'sub-stats';
      stats.textContent = `${sub.noteCount} tiles · ${sub.holdCount} holds · minGap ${Number(sub.minDeltaT).toFixed(3)}s`;

      const actions = document.createElement('div');
      actions.className = 'sub-actions';

      const loadBtn = document.createElement('button');
      loadBtn.className = 'btn sm';
      loadBtn.type = 'button';
      loadBtn.textContent = 'Load';
      loadBtn.addEventListener('click', () => loadSubmissionIntoEditor(sub.id));

      const playBtn = document.createElement('button');
      playBtn.className = 'btn sm accent';
      playBtn.type = 'button';
      playBtn.textContent = 'Playtest';
      playBtn.addEventListener('click', () => playtestSubmission(sub.id));

      const promoteBtn = document.createElement('button');
      promoteBtn.className = 'btn sm warn';
      promoteBtn.type = 'button';
      promoteBtn.textContent = 'Set Official';
      promoteBtn.addEventListener('click', () => requestPromoteSubmission(sub.id));

      actions.append(loadBtn, playBtn, promoteBtn);

      if (sub.authorId === editorUserId || canHostDelete) {
        const delBtn = document.createElement('button');
        delBtn.className = 'btn sm danger';
        delBtn.type = 'button';
        delBtn.textContent = '';
        delBtn.title = 'Delete submission';
        delBtn.addEventListener('click', () => deleteSubmission(sub.id));
        actions.appendChild(delBtn);
      }

      card.append(top, meta, stats, actions);
      submissionsList.appendChild(card);
    }
  }

  async function fetchFullSubmission(subId) {
    const res = await fetch(`/api/submissions/${encodeURIComponent(subId)}`, { cache: 'no-store' });
    if (!res.ok) return null;
    const data = await res.json();
    return data && data.submission ? data.submission : null;
  }

  async function loadSubmissionIntoEditor(subId) {
    const sub = await fetchFullSubmission(subId);
    if (!sub || !sub.beatmap) {
      showToast('Could not load submission.');
      return;
    }
    pushUndo();
    const bm = sub.beatmap;
    if (bm.bpm) { bpm = Number(bm.bpm); bpmInput.value = String(bpm); }
    if (bm.approachTime) { approachTime = Number(bm.approachTime); approachInput.value = String(approachTime); }
    notes = (bm.notes || []).map((n) => ({
      _uid: nextUid++,
      time: Number(n.time) || 0,
      lane: Math.max(0, Math.min(3, Math.floor(Number(n.lane) || 0))),
      midi: n.midi || DEFAULT_MIDI[n.lane || 0],
      dur: n.dur || 0.24,
      hold: Number(n.hold) || 0,
      tag: n.tag || ''
    }));
    selectedId = null;
    recomputeValidationAndUI(true);
    showToast(`Loaded "${sub.chartName}" by ${sub.authorName}`);
  }

  async function playtestSubmission(subId) {
    const sub = await fetchFullSubmission(subId);
    if (!sub || !sub.beatmap) {
      showToast('Could not load submission.');
      return;
    }
    stopPlayback(true);
    localStorage.setItem('beatline_editor_draft', JSON.stringify({
      ...sub.beatmap,
      title: `${sub.chartName} (${sub.authorName})`
    }));
    window.open('/?testDraft=1', '_blank');
  }

  async function promoteSubmission(subId, pinOverride = '') {
    const headers = { 'Content-Type': 'application/json' };
    if (nativeToken) headers['x-control-token'] = nativeToken;
    const pinToUse = pinOverride || cachedPin;
    if (pinToUse) headers['x-host-pin'] = pinToUse;

    const res = await fetch(`/api/submissions/${encodeURIComponent(subId)}/promote`, {
      method: 'POST',
      headers
    });
    if (res.status === 401) {
      pendingPinAction = { type: 'promote', submissionId: subId };
      pinModalTitle.textContent = 'Enter Host PIN to Set Official';
      pinModalDesc.textContent = 'Promoting makes this community chart the official live song for all players.';
      pinError.classList.toggle('hidden', !pinOverride);
      pinModal.classList.remove('hidden');
      pinInput.focus();
      return;
    }
    const data = await res.json();
    if (!res.ok || !data.ok) {
      showToast(data.error || 'Promote failed.');
      return;
    }
    if (pinOverride) cachedPin = pinOverride;
    pinModal.classList.add('hidden');
    pinError.classList.add('hidden');
    showToast('Promoted to Official Live Beatmap!');
    fetchSubmissionsForCurrentSong();
  }

  function requestPromoteSubmission(subId) {
    if (!nativeToken && !cachedPin) {
      pendingPinAction = { type: 'promote', submissionId: subId };
      pinModalTitle.textContent = 'Enter Host PIN to Set Official';
      pinModalDesc.textContent = 'Promoting makes this community chart the official live song for all players.';
      pinError.classList.add('hidden');
      pinModal.classList.remove('hidden');
      pinInput.focus();
    } else {
      promoteSubmission(subId);
    }
  }

  async function deleteSubmission(subId) {
    const headers = { 'x-author-id': editorUserId };
    if (nativeToken) headers['x-control-token'] = nativeToken;
    if (cachedPin) headers['x-host-pin'] = cachedPin;

    const res = await fetch(`/api/submissions/${encodeURIComponent(subId)}`, {
      method: 'DELETE',
      headers
    });
    if (res.ok) {
      showToast('Submission deleted.');
      fetchSubmissionsForCurrentSong();
    } else {
      showToast('Could not delete submission.');
    }
  }

  // ==========================================================================
  // Save Official, Submit Community Chart, Playtest, Export & Import
  // ==========================================================================
  async function saveToServer(pinOverride = '') {
    const payload = buildExportBeatmap();
    const headers = { 'Content-Type': 'application/json' };
    if (nativeToken) headers['x-control-token'] = nativeToken;
    const pinToUse = pinOverride || cachedPin;
    if (pinToUse) headers['x-host-pin'] = pinToUse;

    const res = await fetch(`/api/beatmaps/${encodeURIComponent(currentSongId)}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload)
    });

    if (res.status === 401) {
      pendingPinAction = { type: 'save_official' };
      pinModalTitle.textContent = 'Enter Host PIN to Save Official';
      pinModalDesc.textContent = 'Saving overwrites the official song for all connected players.';
      pinError.classList.toggle('hidden', !pinOverride);
      pinModal.classList.remove('hidden');
      pinInput.focus();
      return;
    }

    const data = await res.json();
    if (!res.ok || !data.ok) {
      showToast(data.error || 'Save failed.');
      return;
    }

    if (pinOverride) cachedPin = pinOverride;
    pinModal.classList.add('hidden');
    pinError.classList.add('hidden');
    showToast(
      data.persistedToDisk
        ? `Saved official ${currentSongId} (${data.noteCount} tiles)!`
        : `Saved official ${currentSongId} in server memory!`
    );
  }

  btnSaveServer.addEventListener('click', () => {
    if (!editorPublicSave && !nativeToken && !cachedPin) {
      pendingPinAction = { type: 'save_official' };
      pinModalTitle.textContent = 'Enter Host PIN to Save Official';
      pinModalDesc.textContent = 'Saving overwrites the official song for all connected players.';
      pinError.classList.add('hidden');
      pinModal.classList.remove('hidden');
      pinInput.focus();
    } else {
      saveToServer();
    }
  });

  pinForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const pin = pinInput.value;
    if (pendingPinAction && pendingPinAction.type === 'promote') {
      promoteSubmission(pendingPinAction.submissionId, pin);
    } else {
      saveToServer(pin);
    }
  });

  pinCancelBtn.addEventListener('click', () => {
    pinModal.classList.add('hidden');
  });

  btnSubmitChart.addEventListener('click', () => {
    submitAuthorInput.value = authorNameInput.value.trim() || authorName || '';
    submitNameInput.value = '';
    submitModal.classList.remove('hidden');
    (submitAuthorInput.value ? submitNameInput : submitAuthorInput).focus();
  });

  submitCancelBtn.addEventListener('click', () => {
    submitModal.classList.add('hidden');
  });

  submitForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const cleanAuthor = submitAuthorInput.value.trim().slice(0, 24);
    if (!cleanAuthor) return;
    authorName = cleanAuthor;
    authorNameInput.value = authorName;
    localStorage.setItem('beatline_editor_author', authorName);

    const chartName = submitNameInput.value.trim().slice(0, 40) || `${authorName}'s Chart`;
    const res = await fetch(`/api/submissions/${encodeURIComponent(currentSongId)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        authorId: editorUserId,
        authorName,
        chartName,
        beatmap: buildExportBeatmap()
      })
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      showToast(data.error || 'Submission failed.');
      return;
    }
    submitModal.classList.add('hidden');
    submissionsPanel.classList.remove('hidden');
    resizeTimelineCanvas();
    await fetchSubmissionsForCurrentSong();
    showToast(`Submitted "${chartName}"!`);
  });

  authorNameInput.addEventListener('change', () => {
    authorName = authorNameInput.value.trim().slice(0, 24);
    localStorage.setItem('beatline_editor_author', authorName);
  });

  btnResetOfficial.addEventListener('click', () => {
    localStorage.removeItem(getDraftStorageKey(currentSongId));
    loadSong(currentSongId, true);
    showToast('Reset to official chart');
  });

  btnToggleSubs.addEventListener('click', () => {
    submissionsPanel.classList.toggle('hidden');
    resizeTimelineCanvas();
    if (!submissionsPanel.classList.contains('hidden')) {
      fetchSubmissionsForCurrentSong();
    }
  });
  btnCloseSubs.addEventListener('click', () => {
    submissionsPanel.classList.add('hidden');
    resizeTimelineCanvas();
  });
  btnRefreshSubs.addEventListener('click', fetchSubmissionsForCurrentSong);

  btnTestChart.addEventListener('click', () => {
    stopPlayback(true);
    const draft = buildExportBeatmap();
    localStorage.setItem('beatline_editor_draft', JSON.stringify(draft));
    window.open('/?testDraft=1', '_blank');
  });

  btnExportJson.addEventListener('click', () => {
    const data = buildExportBeatmap();
    const blob = new Blob([JSON.stringify(data, null, 2) + '\n'], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${currentSongId}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`Exported ${currentSongId}.json`);
  });

  btnImportJson.addEventListener('click', () => importFileInput.click());
  importFileInput.addEventListener('change', async () => {
    const file = importFileInput.files && importFileInput.files[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!Array.isArray(parsed.notes)) throw new Error('Invalid beatmap JSON');
      pushUndo();
      if (parsed.bpm) { bpm = Number(parsed.bpm); bpmInput.value = String(bpm); }
      if (parsed.approachTime) { approachTime = Number(parsed.approachTime); approachInput.value = String(approachTime); }
      notes = parsed.notes.map((n) => ({
        _uid: nextUid++,
        time: Number(n.time) || 0,
        lane: Math.max(0, Math.min(3, Math.floor(Number(n.lane) || 0))),
        midi: n.midi || DEFAULT_MIDI[n.lane || 0],
        dur: n.dur || 0.24,
        hold: Number(n.hold) || 0,
        tag: n.tag || ''
      }));
      selectedId = null;
      recomputeValidationAndUI();
      showToast(`Imported ${notes.length} tiles!`);
    } catch (_) {
      showToast('Invalid beatmap JSON file.');
    }
    importFileInput.value = '';
  });

  // ==========================================================================
  // Toolbar & Inspector Bindings
  // ==========================================================================
  songSelect.addEventListener('change', () => loadSong(songSelect.value));
  btnPlay.addEventListener('click', () => (isPlaying ? stopPlayback(true) : startPlayback(playheadSec)));
  btnStart.addEventListener('click', () => {
    playheadSec = 0;
    prevPlayheadSec = 0;
    timelineScroll.scrollLeft = 0;
    if (isPlaying) startPlayback(0);
  });

  speedSelect.addEventListener('change', () => {
    playbackRate = Number(speedSelect.value) || 1.0;
    if (isPlaying) startPlayback(getCurrentPlayhead());
  });

  btnSetA.addEventListener('click', () => {
    loopA = Math.round(playheadSec * 1000) / 1000;
    showToast(`Loop A set at ${loopA.toFixed(2)}s`);
  });
  btnSetB.addEventListener('click', () => {
    loopB = Math.round(playheadSec * 1000) / 1000;
    showToast(`Loop B set at ${loopB.toFixed(2)}s`);
  });
  btnLoop.addEventListener('click', () => {
    loopEnabled = !loopEnabled;
    btnLoop.textContent = loopEnabled ? 'Loop: ON' : 'Loop: OFF';
    btnLoop.classList.toggle('active', loopEnabled);
  });

  btnHitTicks.addEventListener('click', () => {
    hitTicksEnabled = !hitTicksEnabled;
    btnHitTicks.textContent = hitTicksEnabled ? 'Ticks' : 'Ticks';
    btnHitTicks.classList.toggle('active', hitTicksEnabled);
  });

  btnMetronome.addEventListener('click', () => {
    metronomeEnabled = !metronomeEnabled;
    btnMetronome.classList.toggle('active', metronomeEnabled);
  });

  btnRecord.addEventListener('click', () => {
    tapRecordEnabled = !tapRecordEnabled;
    btnRecord.classList.toggle('recording', tapRecordEnabled);
    if (recordPads) {
      recordPads.classList.toggle('hidden', !tapRecordEnabled);
      resizeTimelineCanvas();
    }
    if (tapRecordEnabled) showToast('Tap-Record ON: Use the 4 pads below or D/F/J/K!');
  });

  // 3-Mode Tool Switcher (Edit / Pan / Erase)
  document.querySelectorAll('.tool-mode').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tool-mode').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      activeTool = btn.dataset.tool || 'edit';
      canvas.style.cursor = activeTool === 'pan' ? 'grab' : activeTool === 'erase' ? 'not-allowed' : 'crosshair';
    });
  });

  // Mobile collapsible tools drawer + mobile Save/Export/Import mirrors
  if (btnToggleMore && toolbarExtra) {
    btnToggleMore.addEventListener('click', () => {
      toolbarExtra.classList.toggle('open');
      btnToggleMore.classList.toggle('active', toolbarExtra.classList.contains('open'));
      resizeTimelineCanvas();
    });
  }
  if (btnSaveServerM) btnSaveServerM.addEventListener('click', () => btnSaveServer.click());
  if (btnExportJsonM) btnExportJsonM.addEventListener('click', () => btnExportJson.click());
  if (btnImportJsonM) btnImportJsonM.addEventListener('click', () => btnImportJson.click());

  // Touch Tap-to-Record 4-Lane Drum Pads (works great with thumbs on iPhone & Android!)
  if (recordPads) {
    recordPads.querySelectorAll('.rec-pad').forEach((pad) => {
      const lane = Number(pad.dataset.lane);
      pad.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        unlockIosPlayback();
        pad.classList.add('pressed');
        const curT = isPlaying ? getCurrentPlayhead() : playheadSec;
        const placedT = snapTime(curT);
        pushUndo();
        const noteObj = {
          _uid: nextUid++,
          time: placedT,
          lane,
          midi: DEFAULT_MIDI[lane],
          dur: 0.24,
          hold: 0,
          tag: ''
        };
        notes.push(noteObj);
        selectedId = noteObj._uid;
        activeRecordKeys.set(lane, { startTime: placedT, noteObj });
        playHitTick(lane, false);
        recomputeValidationAndUI();
      }, { passive: false });

      const endPad = (e) => {
        e.preventDefault();
        pad.classList.remove('pressed');
        if (activeRecordKeys.has(lane)) {
          const rec = activeRecordKeys.get(lane);
          activeRecordKeys.delete(lane);
          const curT = isPlaying ? getCurrentPlayhead() : playheadSec;
          const heldDur = curT - rec.startTime;
          if (heldDur >= RECORD_HOLD_THRESHOLD_SEC) {
            rec.noteObj.hold = Math.round(Math.min(8, heldDur) * 1000) / 1000;
            rec.noteObj.dur = rec.noteObj.hold;
          } else {
            rec.noteObj.hold = 0;
            rec.noteObj.dur = 0.24;
          }
          recomputeValidationAndUI();
        }
      };
      pad.addEventListener('pointerup', endPad);
      pad.addEventListener('pointercancel', endPad);
    });
  }

  snapSelect.addEventListener('change', () => { snapDiv = Number(snapSelect.value) || 0; });
  bpmInput.addEventListener('input', () => { bpm = Math.max(40, Math.min(260, Number(bpmInput.value) || 120)); });
  phaseInput.addEventListener('input', () => { phaseSec = Math.max(0, Number(phaseInput.value) || 0); });
  approachInput.addEventListener('input', () => {
    approachTime = Math.max(0.45, Math.min(2.2, Number(approachInput.value) || 1.0));
    recomputeValidationAndUI();
  });

  zoomSlider.addEventListener('input', () => {
    const centerT = xToTime(timelineScroll.scrollLeft + timelineScroll.clientWidth / 2);
    pxPerSec = Number(zoomSlider.value) || 180;
    resizeTimelineCanvas();
    timelineScroll.scrollLeft = Math.max(0, timeToX(centerT) - timelineScroll.clientWidth / 2);
  });

  btnUndo.addEventListener('click', undo);
  btnAutofix.addEventListener('click', autoFixOverlaps);

  // Inspector edits
  inspTime.addEventListener('change', () => {
    const n = getSelectedNote();
    if (!n) return;
    pushUndo();
    n.time = Math.max(0, Math.min(songDuration - 0.1, Number(inspTime.value) || 0));
    recomputeValidationAndUI();
  });
  inspLane.addEventListener('change', () => {
    const n = getSelectedNote();
    if (!n) return;
    pushUndo();
    n.lane = Number(inspLane.value) || 0;
    recomputeValidationAndUI();
  });
  inspHold.addEventListener('change', () => {
    const n = getSelectedNote();
    if (!n) return;
    pushUndo();
    const v = Number(inspHold.value) || 0;
    n.hold = v >= MIN_HOLD_SEC ? Math.round(Math.min(8, v) * 1000) / 1000 : 0;
    n.dur = n.hold > 0 ? n.hold : 0.24;
    recomputeValidationAndUI();
  });
  inspTag.addEventListener('change', () => {
    const n = getSelectedNote();
    if (!n) return;
    pushUndo();
    n.tag = inspTag.value || '';
  });
  btnDeleteTile.addEventListener('click', () => {
    if (selectedId === null) return;
    pushUndo();
    notes = notes.filter((n) => n._uid !== selectedId);
    selectedId = null;
    recomputeValidationAndUI();
  });

  // ==========================================================================
  // Mobile Portrait Editor: vertical lanes, Record + Tweak modes, inertia
  // ==========================================================================
  const mobileMQ = window.matchMedia('(max-width: 820px)');
  let isMobile = mobileMQ.matches;
  let mobileMode = 'record'; // 'record' | 'tweak'
  let mPxPerSec = 300;
  let mW = 0;
  let mH = 0;
  let mBeatY = 0;
  let mLastTs = performance.now();
  let mVelocity = 0; // playhead seconds per second (momentum after a flick)
  let mScrubbing = false;
  const mLaneGlow = [0, 0, 0, 0];
  const mLaneHeld = [0, 0, 0, 0];
  const mPointers = new Map();
  let mLastTimeText = '';
  let mLastPillKey = '';
  let mLastPlayIcon = '';
  let mLastFixBad = null;
  let mLastHintKey = '';
  const M_HEAD_H = 28;
  const M_SCRUB_THRESHOLD = 8;
  const M_TILE_THRESHOLD = 6;

  const mobileStage = document.getElementById('mobile-stage');
  const mobileCanvas = document.getElementById('mobile-canvas');
  const mctx = mobileCanvas.getContext('2d');
  const mTimePill = document.getElementById('m-time-pill');
  const mModeHint = document.getElementById('m-mode-hint');
  const tilePill = document.getElementById('tile-pill');
  const pillMinus = document.getElementById('pill-minus');
  const pillPlus = document.getElementById('pill-plus');
  const pillHold = document.getElementById('pill-hold');
  const pillDelete = document.getElementById('pill-delete');
  const btnMPlay = document.getElementById('btn-m-play');
  const btnMenu = document.getElementById('btn-menu');
  const btnModeRecord = document.getElementById('m-mode-record');
  const btnModeTweak = document.getElementById('m-mode-tweak');
  const btnMUndo = document.getElementById('m-undo');
  const btnMFix = document.getElementById('m-fix');
  const btnMSubs = document.getElementById('m-subs');
  const menuSheet = document.getElementById('menu-sheet');
  const msClose = document.getElementById('ms-close');
  const msDraft = document.getElementById('ms-draft');
  const msAuthor = document.getElementById('ms-author');
  const msSpeed = document.getElementById('ms-speed');
  const msSnap = document.getElementById('ms-snap');
  const msBpm = document.getElementById('ms-bpm');
  const msPhase = document.getElementById('ms-phase');
  const msApproach = document.getElementById('ms-approach');
  const msZoom = document.getElementById('ms-zoom');
  const msLoopA = document.getElementById('ms-loop-a');
  const msLoopB = document.getElementById('ms-loop-b');
  const msLoop = document.getElementById('ms-loop');
  const msMetro = document.getElementById('ms-metro');
  const msTicks = document.getElementById('ms-ticks');
  const msSave = document.getElementById('ms-save');
  const msExport = document.getElementById('ms-export');
  const msImport = document.getElementById('ms-import');
  const msResetOfficial = document.getElementById('ms-reset-official');
  const msTips = document.getElementById('ms-tips');
  const mobileTips = document.getElementById('mobile-tips');
  const tipsDismiss = document.getElementById('tips-dismiss');

  function mClamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  // Future is ABOVE the beat line (tiles fall down toward it) - identical to the real game.
  function mTimeToY(t) {
    return mBeatY - (t - playheadSec) * mPxPerSec;
  }

  function mYToTime(y) {
    return playheadSec + (mBeatY - y) / mPxPerSec;
  }

  function resizeMobileCanvas() {
    if (!isMobile) return;
    const w = mobileStage.clientWidth;
    const h = mobileStage.clientHeight;
    if (w < 10 || h < 10) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    mW = w;
    mH = h;
    mBeatY = Math.round(h * 0.7);
    mobileCanvas.width = Math.floor(w * dpr);
    mobileCanvas.height = Math.floor(h * dpr);
    mctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function applyMobileLayout() {
    isMobile = mobileMQ.matches;
    document.body.classList.toggle('mobile-mode', isMobile);
    if (isMobile) {
      requestAnimationFrame(resizeMobileCanvas);
      maybeShowTips();
    } else {
      mPointers.clear();
      resizeTimelineCanvas();
    }
  }

  function mobileTipsSeen() {
    try { return localStorage.getItem('beatline_editor_tips_seen') === '1'; } catch (_) { return true; }
  }

  function maybeShowTips() {
    if (isMobile && !mobileTipsSeen()) {
      mobileTips.classList.remove('hidden');
    }
  }

  // Audible + visual feedback while scrubbing / flicking through the song
  function scrubFeedback(from, to) {
    if (from === to) return;
    const lo = Math.min(from, to);
    const hi = Math.max(from, to);
    if (hi - lo > 0.4) return;
    let ticks = 0;
    if (hitTicksEnabled) {
      for (let i = 0; i < notes.length && ticks < 3; i += 1) {
        const n = notes[i];
        if (n.time > lo && n.time <= hi) {
          playHitTick(n.lane, false);
          ticks += 1;
        }
      }
    }
    if (metronomeEnabled && bpm > 0) {
      const beatDur = 60 / bpm;
      const a = Math.floor((lo - phaseSec) / beatDur);
      const b = Math.floor((hi - phaseSec) / beatDur);
      if (b > a && b >= 0) playMetronomeClick(b % 4 === 0);
    }
  }

  function renderMobileFrame() {
    const nowMs = performance.now();
    const dt = Math.min(0.05, Math.max(0, (nowMs - mLastTs) / 1000));
    mLastTs = nowMs;
    if (!mW || !mH) {
      resizeMobileCanvas();
      if (!mW || !mH) return;
    }

    // Inertial momentum after a flick
    if (isPlaying) {
      mVelocity = 0;
    } else if (!mScrubbing && Math.abs(mVelocity) > 0.05) {
      const prev = playheadSec;
      playheadSec = mClamp(playheadSec + mVelocity * dt, 0, songDuration);
      if (playheadSec <= 0 || playheadSec >= songDuration) mVelocity = 0;
      scrubFeedback(prev, playheadSec);
      prevPlayheadSec = playheadSec;
      mVelocity *= Math.pow(0.04, dt);
    }

    for (let l = 0; l < 4; l += 1) {
      if (mLaneHeld[l] > 0) mLaneGlow[l] = 1;
      else mLaneGlow[l] = Math.max(0, mLaneGlow[l] - dt * 3.2);
    }

    const laneW = mW / 4;
    const beatY = mBeatY;
    const beatDur = bpm > 0 ? 60 / bpm : 0.5;
    const beatPhase = (((playheadSec - phaseSec) / beatDur) % 1 + 1) % 1;
    const pulse = Math.exp(-beatPhase * 7);
    const tTop = mYToTime(0);
    const tBot = mYToTime(mH);

    // Lane backgrounds
    mctx.fillStyle = '#060812';
    mctx.fillRect(0, 0, mW, mH);
    for (let l = 0; l < 4; l += 1) {
      mctx.fillStyle = l % 2 === 0 ? '#0a0f22' : '#0d1329';
      mctx.fillRect(l * laneW, 0, laneW, mH);
      if (l > 0) {
        mctx.fillStyle = 'rgba(130, 160, 255, 0.14)';
        mctx.fillRect(l * laneW - 0.5, 0, 1, mH);
      }
    }

    // Audio waveform backdrop
    if (waveformPeaks) {
      const startB = Math.max(0, Math.floor(tBot / WAVE_BUCKET_SEC));
      const endB = Math.min(waveformPeaks.length - 1, Math.ceil(tTop / WAVE_BUCKET_SEC));
      const maxHalfW = mW * 0.46;
      const barH = Math.max(1.5, WAVE_BUCKET_SEC * mPxPerSec);
      mctx.fillStyle = 'rgba(0, 245, 212, 0.14)';
      for (let b = startB; b <= endB; b += 1) {
        const amp = waveformPeaks[b];
        if (amp < 0.01) continue;
        const y = mTimeToY((b + 1) * WAVE_BUCKET_SEC);
        const hw = amp * maxHalfW;
        mctx.fillRect(mW / 2 - hw, y, hw * 2, barH);
      }
    }

    // Beat / sub-beat grid
    if (bpm > 0) {
      const sub = snapDiv > 0 ? snapDiv : 2;
      const stepDur = beatDur / sub;
      const firstStep = Math.floor((tBot - phaseSec) / stepDur);
      const lastStep = Math.ceil((tTop - phaseSec) / stepDur);
      mctx.font = '700 10px ui-monospace, Menlo, monospace';
      mctx.textAlign = 'left';
      for (let k = firstStep; k <= lastStep; k += 1) {
        const gt = phaseSec + k * stepDur;
        if (gt < 0 || gt > songDuration) continue;
        const y = Math.round(mTimeToY(gt)) + 0.5;
        const isMain = k % sub === 0;
        const isBar = isMain && Math.round(k / sub) % 4 === 0;
        mctx.fillStyle = isBar
          ? 'rgba(255, 209, 102, 0.38)'
          : isMain
            ? 'rgba(255, 255, 255, 0.17)'
            : 'rgba(255, 255, 255, 0.06)';
        mctx.fillRect(0, y, mW, isBar ? 2 : 1);
        if (isBar) {
          mctx.fillStyle = 'rgba(255, 209, 102, 0.8)';
          mctx.fillText(`${gt.toFixed(1)}s`, 4, y - 3);
        }
      }
    }

    // Before-start / after-end dimming + markers
    const yStart = mTimeToY(0);
    if (yStart < mH) {
      mctx.fillStyle = 'rgba(0, 0, 0, 0.58)';
      mctx.fillRect(0, yStart, mW, mH - yStart);
      mctx.fillStyle = '#9aa7cc';
      mctx.fillRect(0, yStart - 1, mW, 2);
    }
    const yEnd = mTimeToY(songDuration);
    if (yEnd > 0) {
      mctx.fillStyle = 'rgba(0, 0, 0, 0.58)';
      mctx.fillRect(0, 0, mW, Math.min(mH, yEnd));
      mctx.fillStyle = '#ff2e93';
      mctx.fillRect(0, yEnd - 1, mW, 2);
    }

    // Loop A/B markers
    if (loopA !== null) {
      const ya = mTimeToY(loopA);
      mctx.fillStyle = '#00f5d4';
      mctx.fillRect(0, ya - 1, mW, 2);
      mctx.fillText('A', 6, ya - 4);
    }
    if (loopB !== null) {
      const yb2 = mTimeToY(loopB);
      mctx.fillStyle = '#ff2e93';
      mctx.fillRect(0, yb2 - 1, mW, 2);
      mctx.fillText('B', 6, yb2 - 4);
    }

    // Lane press beams
    for (let l = 0; l < 4; l += 1) {
      if (mLaneGlow[l] <= 0.01) continue;
      const g = mctx.createLinearGradient(0, beatY - 280, 0, beatY + 20);
      g.addColorStop(0, `${LANE_COLORS[l]}00`);
      g.addColorStop(1, `${LANE_COLORS[l]}`);
      mctx.globalAlpha = 0.5 * mLaneGlow[l];
      mctx.fillStyle = g;
      mctx.fillRect(l * laneW, beatY - 280, laneW, 300);
      mctx.globalAlpha = 1;
    }

    // Record-mode thumb zones
    if (mobileMode === 'record') {
      for (let l = 0; l < 4; l += 1) {
        const zoneTop = beatY + 6;
        mctx.fillStyle = `${LANE_COLORS[l]}${mLaneHeld[l] > 0 ? '44' : '16'}`;
        mctx.fillRect(l * laneW + 3, zoneTop, laneW - 6, mH - zoneTop - 4);
        mctx.fillStyle = `${LANE_COLORS[l]}cc`;
        mctx.font = '900 16px -apple-system, sans-serif';
        mctx.textAlign = 'center';
        mctx.fillText(String(l + 1), l * laneW + laneW / 2, mH - 18);
      }
    }

    // Beat Line (pulses on every BPM beat)
    mctx.fillStyle = `rgba(0, 245, 212, ${0.1 + 0.28 * pulse})`;
    mctx.fillRect(0, beatY - 16, mW, 32);
    mctx.fillStyle = '#00f5d4';
    mctx.fillRect(0, beatY - 2, mW, 4);
    mctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
    mctx.fillRect(0, beatY - 0.5, mW, 1);

    // Tiles
    const padX = Math.max(4, laneW * 0.08);
    const tileW = laneW - padX * 2;
    for (let i = 0; i < notes.length; i += 1) {
      const n = notes[i];
      const yb = mTimeToY(n.time);
      const holdPx = (n.hold || 0) * mPxPerSec;
      const yt = yb - holdPx;
      if (yb + M_HEAD_H < 0 || yt - M_HEAD_H > mH) continue;

      const x = n.lane * laneW + padX;
      const color = LANE_COLORS[n.lane];
      const selected = n._uid === selectedId;
      const overlap = overlapIds.has(n._uid);
      mctx.globalAlpha = yb > beatY + 3 ? 0.5 : 1;

      if (holdPx > 0) {
        mctx.fillStyle = `${color}40`;
        mctx.strokeStyle = overlap ? '#ff3b5c' : color;
        mctx.lineWidth = selected ? 3 : 2;
        mctx.beginPath();
        mctx.roundRect(x, yt, tileW, holdPx, 9);
        mctx.fill();
        mctx.stroke();
        mctx.fillStyle = `${color}99`;
        mctx.beginPath();
        mctx.roundRect(x + tileW / 2 - 3, yt + 14, 6, Math.max(4, holdPx - 28), 3);
        mctx.fill();
        if (mobileMode === 'tweak') {
          mctx.fillStyle = '#ffffff';
          mctx.beginPath();
          mctx.roundRect(x + tileW * 0.25, yt - 5, tileW * 0.5, 10, 5);
          mctx.fill();
        }
      }

      mctx.fillStyle = n.tag === 'clap' ? '#32184f' : '#1b2654';
      mctx.strokeStyle = overlap ? '#ff3b5c' : selected ? '#ffffff' : color;
      mctx.lineWidth = overlap || selected ? 3 : 2;
      mctx.beginPath();
      mctx.roundRect(x, yb - M_HEAD_H / 2, tileW, M_HEAD_H, 9);
      mctx.fill();
      mctx.stroke();
      mctx.fillStyle = '#ffd166';
      mctx.fillRect(x + 4, yb - 2, tileW - 8, 4);
      mctx.globalAlpha = 1;
    }

    // ---- DOM HUD updates (only when values change) ----
    const timeText = `${formatTime(playheadSec).slice(0, -1)} / ${formatTime(songDuration).slice(0, -1)}`;
    if (timeText !== mLastTimeText) {
      mTimePill.textContent = timeText;
      mLastTimeText = timeText;
    }
    const playIcon = isPlaying ? '<svg class="ico" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>' : '<svg class="ico" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m7 4 13 8-13 8V4z"/></svg>';
    if (playIcon !== mLastPlayIcon) {
      btnMPlay.innerHTML = playIcon;
      mLastPlayIcon = playIcon;
    }
    const bad = overlapBadge.classList.contains('bad');
    if (bad !== mLastFixBad) {
      btnMFix.classList.toggle('bad', bad);
      btnMFix.textContent = bad ? 'Fix' : 'Fix';
      mLastFixBad = bad;
    }

    const sel = mobileMode === 'tweak' ? getSelectedNote() : null;
    let hintText = '';
    let hintRec = false;
    if (mobileMode === 'record') {
      if (isPlaying) {
        hintText = '● REC · tap or hold the lanes';
        hintRec = true;
      } else {
        hintText = 'Press , then tap or hold the lanes';
      }
    } else if (!sel) {
      hintText = 'Swipe to scrub · tap a lane to add a tile';
    }
    const hintKey = `${hintText}|${hintRec}`;
    if (hintKey !== mLastHintKey) {
      mModeHint.textContent = hintText;
      mModeHint.classList.toggle('hidden', !hintText);
      mModeHint.classList.toggle('rec', hintRec);
      mLastHintKey = hintKey;
    }

    if (sel) {
      const yb = mTimeToY(sel.time);
      const yt = yb - (sel.hold || 0) * mPxPerSec;
      const pw = tilePill.offsetWidth || 230;
      const cx = (sel.lane + 0.5) * laneW;
      const left = mClamp(cx - pw / 2, 6, Math.max(6, mW - pw - 6));
      let top = yt - M_HEAD_H / 2 - 52;
      if (top < 44) top = yb + M_HEAD_H / 2 + 10;
      top = mClamp(top, 44, Math.max(44, mH - 60));
      const pillKey = `${Math.round(left)}|${Math.round(top)}|${sel.hold > 0}`;
      if (pillKey !== mLastPillKey) {
        tilePill.style.left = `${Math.round(left)}px`;
        tilePill.style.top = `${Math.round(top)}px`;
        pillHold.textContent = sel.hold > 0 ? '→ Tap' : '→ Hold';
        mLastPillKey = pillKey;
      }
      tilePill.classList.remove('hidden');
    } else {
      tilePill.classList.add('hidden');
      mLastPillKey = '';
    }
  }

  // ---- Touch: Record mode helpers ----
  function mRecordDown(lane) {
    if (activeRecordKeys.has(lane)) return false;
    const placedT = snapTime(getCurrentPlayhead());
    pushUndo();
    const noteObj = {
      _uid: nextUid++,
      time: placedT,
      lane,
      midi: DEFAULT_MIDI[lane],
      dur: 0.24,
      hold: 0,
      tag: ''
    };
    notes.push(noteObj);
    activeRecordKeys.set(lane, { startTime: placedT, noteObj });
    mLaneHeld[lane] += 1;
    playHitTick(lane, false);
    if (navigator.vibrate) navigator.vibrate(8);
    recomputeValidationAndUI();
    return true;
  }

  function mRecordUp(lane) {
    mLaneHeld[lane] = Math.max(0, mLaneHeld[lane] - 1);
    const rec = activeRecordKeys.get(lane);
    if (!rec) return;
    activeRecordKeys.delete(lane);
    const heldDur = getCurrentPlayhead() - rec.startTime;
    if (heldDur >= RECORD_HOLD_THRESHOLD_SEC) {
      rec.noteObj.hold = Math.round(Math.min(8, heldDur) * 1000) / 1000;
      rec.noteObj.dur = rec.noteObj.hold;
    } else {
      rec.noteObj.hold = 0;
      rec.noteObj.dur = 0.24;
    }
    recomputeValidationAndUI();
  }

  // ---- Touch: pointer handling on the vertical canvas ----
  function mPointerPos(e) {
    const r = mobileCanvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  function mLaneAt(x) {
    return mClamp(Math.floor(x / (mW / 4)), 0, 3);
  }

  function mHitTest(x, y) {
    const lane = mLaneAt(x);
    for (let i = notes.length - 1; i >= 0; i -= 1) {
      const n = notes[i];
      if (n.lane !== lane) continue;
      const yb = mTimeToY(n.time);
      const yt = yb - (n.hold || 0) * mPxPerSec;
      if (n.hold > 0 && yb - yt > 44 && Math.abs(y - yt) <= 24) {
        return { note: n, part: 'resize' };
      }
      if (y >= yt - M_HEAD_H / 2 - 8 && y <= yb + M_HEAD_H / 2 + 8) {
        return { note: n, part: 'body' };
      }
    }
    return null;
  }

  mobileCanvas.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    unlockIosPlayback();
    ensureAudioCtx();
    const { x, y } = mPointerPos(e);
    const lane = mLaneAt(x);
    try { mobileCanvas.setPointerCapture(e.pointerId); } catch (_) {}

    // Record mode while playing: every finger is a drum pad
    if (mobileMode === 'record' && isPlaying) {
      if (mRecordDown(lane)) {
        mPointers.set(e.pointerId, { kind: 'rec', lane });
      }
      return;
    }

    // Everything else is a single-finger gesture; ignore extra fingers
    for (const other of mPointers.values()) {
      if (other.kind !== 'rec') return;
    }
    mVelocity = 0;
    mScrubbing = false;

    const st = {
      kind: 'pending',
      startX: x,
      startY: y,
      lastY: y,
      lastTs: e.timeStamp,
      lastMoveTs: 0,
      vel: 0,
      lane,
      hit: null,
      wasSelected: false,
      offsetT: 0
    };
    if (mobileMode === 'tweak') {
      const hit = mHitTest(x, y);
      if (hit) {
        st.hit = hit;
        st.wasSelected = selectedId === hit.note._uid;
        st.offsetT = mYToTime(y) - hit.note.time;
        selectedId = hit.note._uid;
        updateInspector();
      }
    }
    mPointers.set(e.pointerId, st);
  }, { passive: false });

  mobileCanvas.addEventListener('pointermove', (e) => {
    const st = mPointers.get(e.pointerId);
    if (!st || st.kind === 'rec') return;
    e.preventDefault();
    const { x, y } = mPointerPos(e);

    if (st.kind === 'pending') {
      const moved = Math.hypot(x - st.startX, y - st.startY);
      if (st.hit) {
        if (moved < M_TILE_THRESHOLD) return;
        pushUndo();
        st.kind = st.hit.part === 'resize' ? 'resize' : 'move';
      } else {
        if (moved < M_SCRUB_THRESHOLD) return;
        if (isPlaying) stopPlayback(true);
        st.kind = 'scrub';
        st.lastY = st.startY;
        st.lastTs = e.timeStamp - 16;
        mScrubbing = true;
      }
    }

    if (st.kind === 'scrub') {
      const dy = y - st.lastY;
      const prev = playheadSec;
      const nt = mClamp(prev + dy / mPxPerSec, 0, songDuration);
      const dtS = Math.max(0.008, (e.timeStamp - st.lastTs) / 1000);
      st.vel = st.vel * 0.55 + ((nt - prev) / dtS) * 0.45;
      scrubFeedback(prev, nt);
      playheadSec = nt;
      prevPlayheadSec = nt;
      st.lastY = y;
      st.lastTs = e.timeStamp;
      st.lastMoveTs = e.timeStamp;
      return;
    }

    if (st.kind === 'move') {
      const n = st.hit.note;
      n.time = snapTime(mYToTime(y) - st.offsetT);
      n.lane = mLaneAt(x);
      recomputeValidationAndUI();
    } else if (st.kind === 'resize') {
      const n = st.hit.note;
      const holdLen = snapTime(mYToTime(y)) - n.time;
      if (holdLen >= MIN_HOLD_SEC) {
        n.hold = Math.round(Math.min(8, holdLen) * 1000) / 1000;
        n.dur = n.hold;
      } else {
        n.hold = 0;
        n.dur = 0.24;
      }
      recomputeValidationAndUI();
    }
  }, { passive: false });

  function mEndPointer(e) {
    const st = mPointers.get(e.pointerId);
    if (!st) return;
    mPointers.delete(e.pointerId);
    try { mobileCanvas.releasePointerCapture(e.pointerId); } catch (_) {}

    if (st.kind === 'rec') {
      mRecordUp(st.lane);
      return;
    }

    if (st.kind === 'scrub') {
      mScrubbing = false;
      const sinceMove = e.timeStamp - st.lastMoveTs;
      mVelocity = sinceMove < 90 && Math.abs(st.vel) > 0.4 ? mClamp(st.vel, -12, 12) : 0;
      return;
    }

    if (st.kind === 'pending') {
      if (e.type === 'pointercancel') return;
      if (st.hit) {
        // Tapping the already-selected tile again deselects it
        if (st.wasSelected) {
          selectedId = null;
          updateInspector();
        }
        return;
      }
      if (mobileMode === 'tweak') {
        const lane = st.lane;
        const t = snapTime(mYToTime(st.startY));
        pushUndo();
        const nn = {
          _uid: nextUid++,
          time: t,
          lane,
          midi: DEFAULT_MIDI[lane],
          dur: 0.24,
          hold: 0,
          tag: ''
        };
        notes.push(nn);
        selectedId = nn._uid;
        mLaneGlow[lane] = 1;
        playHitTick(lane, false);
        if (navigator.vibrate) navigator.vibrate(8);
        recomputeValidationAndUI();
      } else {
        mLaneGlow[st.lane] = 1;
        showToast('Press Play first, then tap or hold the lanes');
      }
      return;
    }

    // Finished moving / resizing a tile
    recomputeValidationAndUI();
  }

  mobileCanvas.addEventListener('pointerup', mEndPointer);
  mobileCanvas.addEventListener('pointercancel', mEndPointer);
  mobileCanvas.addEventListener('contextmenu', (e) => e.preventDefault());

  // ---- Floating tile pill actions ----
  function mNudgeSelected(delta) {
    const n = getSelectedNote();
    if (!n) return;
    pushUndo();
    n.time = Math.max(0, Math.round((n.time + delta) * 1000) / 1000);
    playHitTick(n.lane, false);
    recomputeValidationAndUI();
  }

  pillMinus.addEventListener('click', () => mNudgeSelected(-0.02));
  pillPlus.addEventListener('click', () => mNudgeSelected(0.02));
  pillHold.addEventListener('click', () => {
    const n = getSelectedNote();
    if (!n) return;
    pushUndo();
    if (n.hold > 0) {
      n.hold = 0;
      n.dur = 0.24;
    } else {
      const len = Math.round(Math.max(MIN_HOLD_SEC * 2, bpm > 0 ? 60 / bpm : 0.5) * 1000) / 1000;
      n.hold = len;
      n.dur = len;
    }
    recomputeValidationAndUI();
  });
  pillDelete.addEventListener('click', () => {
    if (selectedId === null) return;
    pushUndo();
    notes = notes.filter((n) => n._uid !== selectedId);
    selectedId = null;
    recomputeValidationAndUI();
  });

  // ---- Dock + top bar ----
  function setMobileMode(mode) {
    mobileMode = mode;
    btnModeRecord.classList.toggle('active', mode === 'record');
    btnModeTweak.classList.toggle('active', mode === 'tweak');
    if (mode === 'record') {
      selectedId = null;
      updateInspector();
    }
    mLastPillKey = '';
    mLastHintKey = '';
  }

  btnModeRecord.addEventListener('click', () => setMobileMode('record'));
  btnModeTweak.addEventListener('click', () => setMobileMode('tweak'));
  btnMPlay.addEventListener('click', () => btnPlay.click());
  btnMUndo.addEventListener('click', () => btnUndo.click());
  btnMFix.addEventListener('click', () => btnAutofix.click());
  btnMSubs.addEventListener('click', () => btnToggleSubs.click());

  // ---- Menu sheet (mirrors the desktop controls) ----
  function syncSheetFromState() {
    msAuthor.value = authorNameInput.value;
    msSpeed.value = speedSelect.value;
    msSnap.value = snapSelect.value;
    msBpm.value = bpmInput.value;
    msPhase.value = phaseInput.value;
    msApproach.value = approachInput.value;
    msZoom.value = String(mPxPerSec);
    msDraft.textContent = draftStatus.textContent;
    msLoop.classList.toggle('active', loopEnabled);
    msMetro.classList.toggle('active', metronomeEnabled);
    msTicks.classList.toggle('active', hitTicksEnabled);
  }

  function openSheet() {
    syncSheetFromState();
    menuSheet.classList.remove('hidden');
  }

  function closeSheet() {
    menuSheet.classList.add('hidden');
  }

  function mirrorField(msEl, origEl, eventName) {
    msEl.addEventListener(eventName, () => {
      origEl.value = msEl.value;
      origEl.dispatchEvent(new Event(eventName, { bubbles: true }));
    });
  }

  mirrorField(msAuthor, authorNameInput, 'change');
  mirrorField(msSpeed, speedSelect, 'change');
  mirrorField(msSnap, snapSelect, 'change');
  mirrorField(msBpm, bpmInput, 'input');
  mirrorField(msPhase, phaseInput, 'input');
  mirrorField(msApproach, approachInput, 'input');
  msZoom.addEventListener('input', () => {
    mPxPerSec = Number(msZoom.value) || 300;
  });

  btnMenu.addEventListener('click', openSheet);
  msClose.addEventListener('click', closeSheet);
  menuSheet.addEventListener('click', (e) => {
    if (e.target === menuSheet) closeSheet();
  });
  msLoopA.addEventListener('click', () => btnSetA.click());
  msLoopB.addEventListener('click', () => btnSetB.click());
  msLoop.addEventListener('click', () => {
    btnLoop.click();
    msLoop.classList.toggle('active', loopEnabled);
  });
  msMetro.addEventListener('click', () => {
    btnMetronome.click();
    msMetro.classList.toggle('active', metronomeEnabled);
  });
  msTicks.addEventListener('click', () => {
    btnHitTicks.click();
    msTicks.classList.toggle('active', hitTicksEnabled);
  });
  msSave.addEventListener('click', () => {
    closeSheet();
    btnSaveServer.click();
  });
  msExport.addEventListener('click', () => {
    closeSheet();
    btnExportJson.click();
  });
  msImport.addEventListener('click', () => {
    closeSheet();
    btnImportJson.click();
  });
  msResetOfficial.addEventListener('click', () => {
    closeSheet();
    btnResetOfficial.click();
  });
  msTips.addEventListener('click', () => {
    closeSheet();
    mobileTips.classList.remove('hidden');
  });

  // ---- One-time quick start tips ----
  tipsDismiss.addEventListener('click', () => {
    mobileTips.classList.add('hidden');
    try { localStorage.setItem('beatline_editor_tips_seen', '1'); } catch (_) {}
  });

  // ---- Layout reactivity ----
  if (mobileMQ.addEventListener) mobileMQ.addEventListener('change', applyMobileLayout);
  else if (mobileMQ.addListener) mobileMQ.addListener(applyMobileLayout);
  window.addEventListener('resize', resizeMobileCanvas);
  window.addEventListener('orientationchange', () => setTimeout(resizeMobileCanvas, 250));
  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(() => resizeMobileCanvas()).observe(mobileStage);
  }
  document.body.classList.toggle('mobile-mode', isMobile);
  if (isMobile) maybeShowTips();

  // Boot
  fetch('/api/info')
    .then((r) => (r.ok ? r.json() : null))
    .then((info) => {
      if (info && info.editorPublicSave) editorPublicSave = true;
    })
    .catch(() => {});

  loadSong(currentSongId);
  requestAnimationFrame(renderFrame);
})();

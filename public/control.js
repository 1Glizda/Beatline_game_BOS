(function () {
  'use strict';

  const params = new URLSearchParams(window.location.search);
  const nativeToken = params.get('token') || '';
  let hostPin = '';

  const modeGate = document.getElementById('mode-gate');
  const btnChooseLan = document.getElementById('btn-choose-lan');
  const btnChooseWeb = document.getElementById('btn-choose-web');
  const authGate = document.getElementById('auth-gate');
  const authForm = document.getElementById('auth-form');
  const authPinInput = document.getElementById('auth-pin-input');
  const authErr = document.getElementById('auth-err');
  const toastEl = document.getElementById('toast');

  const railLan = document.getElementById('rail-lan');
  const towerQr = document.getElementById('tower-qr');
  const towerJoinUrl = document.getElementById('tower-join-url');
  const btnCopyUrl = document.getElementById('btn-copy-url');

  const deckStatusPill = document.getElementById('deck-status-pill');
  const deckBarajPill = document.getElementById('deck-baraj-pill');
  const deckClock = document.getElementById('deck-clock');
  const btnStartPause = document.getElementById('btn-start-pause');
  const btnResetTimer = document.getElementById('btn-reset-timer');
  const btnAdd30 = document.getElementById('btn-add-30');
  const btnSub30 = document.getElementById('btn-sub-30');
  const btnBaraj = document.getElementById('btn-baraj');
  const btnWipe = document.getElementById('btn-wipe');
  const btnWipeConfirm = document.getElementById('btn-wipe-confirm');
  const btnWipeCancel = document.getElementById('btn-wipe-cancel');

  const kpiConnected = document.getElementById('kpi-connected');
  const kpiActive = document.getElementById('kpi-active');
  const kpiTotal = document.getElementById('kpi-total');
  const kpiRuns = document.getElementById('kpi-runs');

  const announceForm = document.getElementById('announce-form');
  const announceInput = document.getElementById('announce-input');
  const rosterBody = document.getElementById('roster-body');

  const configForm = document.getElementById('config-form');
  const btnResetDefaults = document.getElementById('btn-reset-defaults');
  const songsGrid = document.getElementById('songs-grid');
  const btnSaveSongs = document.getElementById('btn-save-songs');
  const assetsSummary = document.getElementById('assets-summary');
  const consoleOutput = document.getElementById('console-output');
  const btnClearLogs = document.getElementById('btn-clear-logs');

  let ws = null;
  let toastTimer = null;
  let currentConfig = null;
  let currentJoinUrl = '';
  let localState = { timerStatus: 'idle', remainingMs: 300000, tieBreakerMode: false, syncedAtPerf: performance.now() };

  // Expose native Swift log hook
  window.appendNativeLog = function (line) {
    if (!consoleOutput) return;
    if (consoleOutput.textContent.startsWith('[Control Tower] Ready.')) {
      consoleOutput.textContent = '';
    }
    consoleOutput.textContent += line;
    if (consoleOutput.textContent.length > 40000) {
      consoleOutput.textContent = consoleOutput.textContent.slice(-30000);
    }
    consoleOutput.scrollTop = consoleOutput.scrollHeight;
  };

  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.remove('hidden');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.add('hidden'), 2200);
  }

  function authHeaders() {
    const h = { 'Content-Type': 'application/json' };
    if (nativeToken) h['x-control-token'] = nativeToken;
    if (hostPin) h['x-host-pin'] = hostPin;
    return h;
  }

  function formatClock(ms) {
    const sec = Math.max(0, Math.ceil(ms / 1000));
    return `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
  }

  function renderQr(url) {
    if (!url || url === currentJoinUrl) return;
    currentJoinUrl = url;
    towerJoinUrl.textContent = url;
    railLan.textContent = url.replace('http://', '');
    if (typeof window.qrcode !== 'function') return;
    try {
      const qr = window.qrcode(0, 'M');
      qr.addData(url);
      qr.make();
      const count = qr.getModuleCount();
      const size = towerQr.width;
      const ctx = towerQr.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, size, size);
      const q = 2;
      const cell = size / (count + q * 2);
      ctx.fillStyle = '#070914';
      for (let r = 0; r < count; r += 1) {
        for (let c = 0; c < count; c += 1) {
          if (qr.isDark(r, c)) {
            const x = Math.floor((c + q) * cell);
            const y = Math.floor((r + q) * cell);
            ctx.fillRect(x, y, Math.ceil((c + q + 1) * cell) - x, Math.ceil((r + q + 1) * cell) - y);
          }
        }
      }
    } catch (_) {}
  }

  function updateClock() {
    const rem = localState.timerStatus === 'running'
      ? Math.max(0, localState.remainingMs - (performance.now() - localState.syncedAtPerf))
      : Math.max(0, localState.remainingMs);
    deckClock.textContent = formatClock(rem);
  }

  function applyGameState(gs) {
    if (!gs) return;
    localState = {
      timerStatus: gs.timerStatus || 'idle',
      remainingMs: typeof gs.remainingMs === 'number' ? gs.remainingMs : 300000,
      tieBreakerMode: Boolean(gs.tieBreakerMode),
      syncedAtPerf: performance.now()
    };
    const st = localState.timerStatus;
    deckStatusPill.className = `pill ${st}`;
    deckStatusPill.textContent = st.toUpperCase();
    deckBarajPill.classList.toggle('hidden', !localState.tieBreakerMode);

    btnStartPause.textContent = st === 'running' ? 'Pause Timer' : st === 'paused' ? 'Resume Timer' : 'Start Timer';
    btnBaraj.textContent = localState.tieBreakerMode ? 'Baraj (Megalovania): ON' : 'Baraj (Megalovania): OFF';
    btnBaraj.classList.toggle('active', localState.tieBreakerMode);
    updateClock();
  }

  async function sendHostCmd(body) {
    const res = await fetch('/api/host/cmd', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify(body)
    });
    if (res.status === 401) {
      authGate.classList.remove('hidden');
      return null;
    }
    return res.json();
  }

  function renderRoster(rankings, stats) {
    if (stats) {
      kpiConnected.textContent = String(stats.connectedPlayers || 0);
      kpiActive.textContent = String(stats.activePlayers || 0);
      kpiTotal.textContent = String(stats.totalPlayers || 0);
      kpiRuns.textContent = String(stats.totalRuns || 0);
    }
    rosterBody.textContent = '';
    if (!Array.isArray(rankings) || rankings.length === 0) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = 8;
      td.className = 'empty-cell';
      td.textContent = 'No players connected yet.';
      tr.appendChild(td);
      rosterBody.appendChild(tr);
      return;
    }

    const frag = document.createDocumentFragment();
    for (const p of rankings) {
      const tr = document.createElement('tr');

      const tdRank = document.createElement('td');
      tdRank.textContent = `#${p.rank}`;

      const tdName = document.createElement('td');
      tdName.textContent = p.nickname;

      const tdStatus = document.createElement('td');
      const st = p.connected ? (p.status === 'playing' ? 'playing' : 'lobby') : 'offline';
      tdStatus.className = `status-dot ${st}`;
      tdStatus.textContent = st === 'playing' ? 'Playing' : st === 'lobby' ? 'Lobby' : 'Offline';

      const tdScore = document.createElement('td');
      tdScore.className = 'num';
      tdScore.textContent = p.bestScore.toLocaleString();

      const tdStage = document.createElement('td');
      tdStage.textContent = `S${p.status === 'playing' ? p.currentStage : (p.bestStage || 1)}`;

      const tdCombo = document.createElement('td');
      tdCombo.className = 'num';
      tdCombo.textContent = `${p.status === 'playing' ? p.currentCombo : (p.bestCombo || 0)}x`;

      const tdRuns = document.createElement('td');
      tdRuns.className = 'num';
      tdRuns.textContent = String(p.runs || 0);

      const tdAct = document.createElement('td');
      const kickBtn = document.createElement('button');
      kickBtn.className = 'kick-btn';
      kickBtn.type = 'button';
      kickBtn.textContent = 'Kick';
      kickBtn.addEventListener('click', async () => {
        await sendHostCmd({ action: 'kick_player', playerId: p.id });
        showToast(`Removed ${p.nickname}`);
      });
      tdAct.appendChild(kickBtn);

      tr.append(tdRank, tdName, tdStatus, tdScore, tdStage, tdCombo, tdRuns, tdAct);
      frag.appendChild(tr);
    }
    rosterBody.appendChild(frag);
  }

  // Config Editor Binding
  function populateConfigForm(cfg) {
    if (!cfg) return;
    currentConfig = cfg;
    document.getElementById('cfg-eventTitle').value = cfg.eventTitle || 'BeatLine Party';
    document.getElementById('cfg-hostPin').value = cfg.hostPin || hostPin || '1234';
    document.getElementById('cfg-trialDurationSec').value = cfg.trialDurationSec || 300;

    const sc = cfg.scoring || {};
    document.getElementById('cfg-perfectTolerancePx').value = sc.perfectTolerancePx;
    document.getElementById('cfg-aproapeTolerancePx').value = sc.aproapeTolerancePx;
    document.getElementById('cfg-perfectPoints').value = sc.perfectPoints;
    document.getElementById('cfg-aproapePoints').value = sc.aproapePoints;
    document.getElementById('cfg-mehPoints').value = sc.mehPoints;
    document.getElementById('cfg-holdTickPoints').value = sc.holdTickPoints;
    document.getElementById('cfg-holdCompleteBonus').value = sc.holdCompleteBonus;
    document.getElementById('cfg-holdReleaseTolerance').value = sc.holdReleaseTolerance;

    const ru = cfg.rules || {};
    const vf = cfg.vfx || {};
    document.getElementById('cfg-globalSpeedScale').value = ru.globalSpeedScale;
    document.getElementById('cfg-tileHeightScale').value = ru.tileHeightScale || 1.0;
    document.getElementById('cfg-tileSfxVolume').value = ru.tileSfxVolume !== undefined ? ru.tileSfxVolume : 1.0;
    document.getElementById('cfg-vfxVolume').value = vf.volume !== undefined ? vf.volume : (ru.vfxVolume !== undefined ? ru.vfxVolume : 0.78);
    document.getElementById('cfg-vfxEnabled').checked = vf.enabled !== false;
    document.getElementById('cfg-vfxSizeScale').value = vf.sizeScale !== undefined ? vf.sizeScale : 1.0;
    document.getElementById('cfg-vfxPosition').value = vf.position === 'corner' ? 'corner' : 'center';
    document.getElementById('cfg-vfxSunshineEnabled').checked = vf.sunshineEnabled !== false;
    document.getElementById('cfg-vfxSunshineEvery').value = vf.sunshineEvery || 5;
    document.getElementById('cfg-vfxMjEnabled').checked = vf.mjEnabled !== false;
    document.getElementById('cfg-vfxMjEvery').value = vf.mjEvery || 10;
    document.getElementById('cfg-vfxFashionEnabled').checked = vf.fashionEnabled !== false;
    document.getElementById('cfg-vfxFashionEvery').value = vf.fashionEvery || 17;
    document.getElementById('cfg-overdriveStep').value = ru.overdriveStep;
    document.getElementById('cfg-freePlayMode').checked = Boolean(ru.freePlayMode);
    document.getElementById('cfg-suddenDeathMiss').checked = ru.suddenDeathMiss !== false;
    document.getElementById('cfg-suddenDeathEmptyLane').checked = ru.suddenDeathEmptyLane !== false;
    document.getElementById('cfg-suddenDeathEarlyRelease').checked = ru.suddenDeathEarlyRelease !== false;
    document.getElementById('cfg-tutorialEnabled').checked = ru.tutorialEnabled !== false;

    updateSliderLabels();
    renderSongsEditor(cfg.songs || {});
  }

  function updateSliderLabels() {
    document.getElementById('val-globalSpeedScale').textContent = `${Number(document.getElementById('cfg-globalSpeedScale').value).toFixed(2)}x`;
    document.getElementById('val-tileHeightScale').textContent = `${Number(document.getElementById('cfg-tileHeightScale').value).toFixed(2)}x`;
    document.getElementById('val-vfxVolume').textContent = `${Math.round(Number(document.getElementById('cfg-vfxVolume').value) * 100)}%`;
    const tileSfxPct = Math.round(Number(document.getElementById('cfg-tileSfxVolume').value) * 100);
    document.getElementById('val-tileSfxVolume').textContent = tileSfxPct === 0 ? 'OFF' : `${tileSfxPct}%`;
    document.getElementById('val-vfxSizeScale').textContent = `${Number(document.getElementById('cfg-vfxSizeScale').value).toFixed(2)}x`;
    document.getElementById('val-overdriveStep').textContent = `+${Math.round(Number(document.getElementById('cfg-overdriveStep').value) * 100)}%`;
    document.getElementById('val-perfectTolerancePx').textContent = `${document.getElementById('cfg-perfectTolerancePx').value} px`;
    document.getElementById('val-aproapeTolerancePx').textContent = `${document.getElementById('cfg-aproapeTolerancePx').value} px`;
    document.getElementById('val-holdReleaseTolerance').textContent = `${Math.round(Number(document.getElementById('cfg-holdReleaseTolerance').value) * 100)}%`;
  }

  function renderSongsEditor(songs) {
    songsGrid.textContent = '';
    const labels = {
      1: 'STAGE 1 (EASY)',
      2: 'STAGE 2 (MEDIUM)',
      3: 'STAGE 3 (HARD)',
      4: 'STAGE 4 (TIE-BREAKER / BARAJ)'
    };

    for (const k of ['1', '2', '3', '4']) {
      const s = songs[k] || { title: `Stage ${k}`, artist: '', approachTime: 1.0, enabled: true };
      const card = document.createElement('div');
      card.className = 'panel';

      const head = document.createElement('div');
      head.className = 'panel-header';
      const span = document.createElement('span');
      span.textContent = labels[k];
      const chkLbl = document.createElement('label');
      chkLbl.className = 'toggle-item';
      const chk = document.createElement('input');
      chk.type = 'checkbox';
      chk.id = `song-enabled-${k}`;
      chk.checked = s.enabled !== false;
      chkLbl.append(chk, document.createTextNode('Enabled'));
      head.append(span, chkLbl);

      const fTitle = document.createElement('div');
      fTitle.className = 'field';
      const lTitle = document.createElement('label');
      lTitle.textContent = 'Song Title';
      const iTitle = document.createElement('input');
      iTitle.id = `song-title-${k}`;
      iTitle.value = s.title;
      fTitle.append(lTitle, iTitle);

      const fArtist = document.createElement('div');
      fArtist.className = 'field';
      const lArtist = document.createElement('label');
      lArtist.textContent = 'Artist';
      const iArtist = document.createElement('input');
      iArtist.id = `song-artist-${k}`;
      iArtist.value = s.artist;
      fArtist.append(lArtist, iArtist);

      const fSpeed = document.createElement('div');
      fSpeed.className = 'range-field';
      const rHead = document.createElement('div');
      rHead.className = 'range-head';
      const rLbl = document.createElement('label');
      rLbl.textContent = 'Approach Time (lower = faster)';
      const rVal = document.createElement('strong');
      rVal.className = 'cyan tabular';
      rVal.id = `song-speed-val-${k}`;
      rVal.textContent = `${Number(s.approachTime).toFixed(2)}s`;
      rHead.append(rLbl, rVal);
      const rIn = document.createElement('input');
      rIn.type = 'range';
      rIn.id = `song-approach-${k}`;
      rIn.min = '0.50';
      rIn.max = '1.80';
      rIn.step = '0.02';
      rIn.value = String(s.approachTime);
      rIn.addEventListener('input', () => {
        rVal.textContent = `${Number(rIn.value).toFixed(2)}s`;
      });
      fSpeed.append(rHead, rIn);

      card.append(head, fTitle, fArtist, fSpeed);
      songsGrid.appendChild(card);
    }
  }

  function gatherConfigFromUI() {
    const songs = {};
    for (const k of ['1', '2', '3', '4']) {
      songs[k] = {
        title: document.getElementById(`song-title-${k}`).value,
        artist: document.getElementById(`song-artist-${k}`).value,
        approachTime: Number(document.getElementById(`song-approach-${k}`).value),
        enabled: document.getElementById(`song-enabled-${k}`).checked
      };
    }
    return {
      eventTitle: document.getElementById('cfg-eventTitle').value,
      hostPin: document.getElementById('cfg-hostPin').value,
      trialDurationSec: Number(document.getElementById('cfg-trialDurationSec').value),
      scoring: {
        perfectTolerancePx: Number(document.getElementById('cfg-perfectTolerancePx').value),
        aproapeTolerancePx: Number(document.getElementById('cfg-aproapeTolerancePx').value),
        perfectPoints: Number(document.getElementById('cfg-perfectPoints').value),
        aproapePoints: Number(document.getElementById('cfg-aproapePoints').value),
        mehPoints: Number(document.getElementById('cfg-mehPoints').value),
        holdTickPoints: Number(document.getElementById('cfg-holdTickPoints').value),
        holdCompleteBonus: Number(document.getElementById('cfg-holdCompleteBonus').value),
        holdReleaseTolerance: Number(document.getElementById('cfg-holdReleaseTolerance').value)
      },
      rules: {
        freePlayMode: document.getElementById('cfg-freePlayMode').checked,
        suddenDeathMiss: document.getElementById('cfg-suddenDeathMiss').checked,
        suddenDeathEmptyLane: document.getElementById('cfg-suddenDeathEmptyLane').checked,
        suddenDeathEarlyRelease: document.getElementById('cfg-suddenDeathEarlyRelease').checked,
        globalSpeedScale: Number(document.getElementById('cfg-globalSpeedScale').value),
        tileHeightScale: Number(document.getElementById('cfg-tileHeightScale').value),
        tileSfxVolume: Number(document.getElementById('cfg-tileSfxVolume').value),
        vfxVolume: Number(document.getElementById('cfg-vfxVolume').value),
        overdriveStep: Number(document.getElementById('cfg-overdriveStep').value),
        tutorialEnabled: document.getElementById('cfg-tutorialEnabled').checked
      },
      vfx: {
        enabled: document.getElementById('cfg-vfxEnabled').checked,
        volume: Number(document.getElementById('cfg-vfxVolume').value),
        sizeScale: Number(document.getElementById('cfg-vfxSizeScale').value),
        position: document.getElementById('cfg-vfxPosition').value,
        sunshineEnabled: document.getElementById('cfg-vfxSunshineEnabled').checked,
        sunshineEvery: Number(document.getElementById('cfg-vfxSunshineEvery').value),
        mjEnabled: document.getElementById('cfg-vfxMjEnabled').checked,
        mjEvery: Number(document.getElementById('cfg-vfxMjEvery').value),
        fashionEnabled: document.getElementById('cfg-vfxFashionEnabled').checked,
        fashionEvery: Number(document.getElementById('cfg-vfxFashionEvery').value)
      },
      songs
    };
  }

  async function saveConfig() {
    const payload = gatherConfigFromUI();
    const res = await fetch('/api/config', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify(payload)
    });
    if (res.status === 401) {
      authGate.classList.remove('hidden');
      return;
    }
    const data = await res.json();
    if (data && data.ok && data.config) {
      if (hostPin && data.config.hostPin) hostPin = data.config.hostPin;
      populateConfigForm(data.config);
      showToast('Live config saved & pushed to all clients!');
    }
  }

  async function loadConfigAndAssets() {
    const cfgRes = await fetch('/api/config', { headers: authHeaders() });
    if (cfgRes.ok) {
      const cfg = await cfgRes.json();
      populateConfigForm(cfg);
    }
    const assetsRes = await fetch('/api/assets');
    if (assetsRes.ok) {
      const assets = await assetsRes.json();
      assetsSummary.textContent = '';
      const audioKeys = Object.entries(assets.audio || {});
      const gifKeys = Object.entries(assets.gifs || {});
      for (const [k, url] of audioKeys) {
        const pill = document.createElement('span');
        pill.className = 'asset-pill';
        pill.textContent = `${k} (${url.split('/').pop()})`;
        assetsSummary.appendChild(pill);
      }
      for (const [k, url] of gifKeys) {
        const pill = document.createElement('span');
        pill.className = 'asset-pill';
        pill.textContent = `${k} (${url.split('/').pop()})`;
        assetsSummary.appendChild(pill);
      }
    }
  }

  function connectWs() {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    ws = new WebSocket(`${proto}//${window.location.host}`);
    ws.addEventListener('open', () => {
      ws.send(JSON.stringify({ type: 'join_leaderboard' }));
    });
    ws.addEventListener('message', (e) => {
      let msg;
      try { msg = JSON.parse(e.data); } catch (_) { return; }
      if (msg.type === 'leaderboard_welcome') {
        if (msg.info && msg.info.joinUrl) renderQr(msg.info.joinUrl);
        applyGameState(msg.gameState);
        if (msg.leaderboard) renderRoster(msg.leaderboard.rankings, msg.leaderboard.stats);
      } else if (msg.type === 'leaderboard_update') {
        renderRoster(msg.rankings, msg.stats);
      } else if (msg.type === 'game_state' || msg.type === 'timer_sync') {
        applyGameState(msg.gameState);
      } else if (msg.type === 'join_url_update') {
        if (msg.joinUrl) {
          renderQr(msg.joinUrl);
          showToast(msg.isPublic ? 'Live on Web! QR updated.' : 'Switched back to LAN QR.');
        }
      } else if (msg.type === 'host_auth_result') {
        if (msg.ok) {
          hostPin = authPinInput.value;
          authErr.classList.add('hidden');
          authGate.classList.add('hidden');
          loadConfigAndAssets();
        } else {
          authErr.classList.remove('hidden');
        }
      }
    });
    ws.addEventListener('close', () => setTimeout(connectWs, 1500));
  }

  // Tabs
  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.nav-btn').forEach((b) => b.classList.remove('active'));
      document.querySelectorAll('.tab-panel').forEach((p) => p.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById(`tab-${btn.dataset.tab}`).classList.add('active');
    });
  });

  // Live Deck Controls
  btnStartPause.addEventListener('click', () => {
    sendHostCmd({ action: localState.timerStatus === 'running' ? 'pause' : 'start' });
  });
  btnResetTimer.addEventListener('click', () => sendHostCmd({ action: 'reset_timer' }));
  btnAdd30.addEventListener('click', () => sendHostCmd({ action: 'add_time', deltaSec: 30 }));
  btnSub30.addEventListener('click', () => sendHostCmd({ action: 'add_time', deltaSec: -30 }));
  btnBaraj.addEventListener('click', () => sendHostCmd({ action: 'toggle_tiebreaker' }));

  btnWipe.addEventListener('click', () => {
    btnWipe.classList.add('hidden');
    btnWipeConfirm.classList.remove('hidden');
    btnWipeCancel.classList.remove('hidden');
  });
  btnWipeCancel.addEventListener('click', () => {
    btnWipe.classList.remove('hidden');
    btnWipeConfirm.classList.add('hidden');
    btnWipeCancel.classList.add('hidden');
  });
  btnWipeConfirm.addEventListener('click', async () => {
    await sendHostCmd({ action: 'reset_leaderboard' });
    btnWipe.classList.remove('hidden');
    btnWipeConfirm.classList.add('hidden');
    btnWipeCancel.classList.add('hidden');
    showToast('Leaderboard cleared!');
  });

  announceForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = announceInput.value.trim();
    if (!text) return;
    await sendHostCmd({ action: 'announce', message: text });
    announceInput.value = '';
    showToast('Announcement broadcasted!');
  });

  document.querySelectorAll('.chip[data-msg]').forEach((chip) => {
    chip.addEventListener('click', async () => {
      await sendHostCmd({ action: 'announce', message: chip.dataset.msg });
      showToast('Announcement broadcasted!');
    });
  });

  document.querySelectorAll('.dur-preset').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.getElementById('cfg-trialDurationSec').value = btn.dataset.sec;
    });
  });

  let autoSaveTimer = null;
  function scheduleAutoSaveConfig() {
    if (autoSaveTimer) clearTimeout(autoSaveTimer);
    autoSaveTimer = setTimeout(() => {
      autoSaveTimer = null;
      saveConfig();
    }, 180);
  }

  ['cfg-globalSpeedScale', 'cfg-tileHeightScale', 'cfg-tileSfxVolume', 'cfg-vfxVolume', 'cfg-vfxSizeScale', 'cfg-overdriveStep', 'cfg-perfectTolerancePx', 'cfg-aproapeTolerancePx', 'cfg-holdReleaseTolerance'].forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('input', updateSliderLabels);
    el.addEventListener('change', scheduleAutoSaveConfig);
  });

  ['cfg-freePlayMode', 'cfg-suddenDeathMiss', 'cfg-suddenDeathEmptyLane', 'cfg-suddenDeathEarlyRelease', 'cfg-tutorialEnabled', 'cfg-vfxEnabled', 'cfg-vfxPosition', 'cfg-vfxSunshineEnabled', 'cfg-vfxSunshineEvery', 'cfg-vfxMjEnabled', 'cfg-vfxMjEvery', 'cfg-vfxFashionEnabled', 'cfg-vfxFashionEvery'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.addEventListener('change', scheduleAutoSaveConfig);
  });

  configForm.addEventListener('submit', (e) => {
    e.preventDefault();
    saveConfig();
  });
  btnSaveSongs.addEventListener('click', saveConfig);

  btnResetDefaults.addEventListener('click', async () => {
    const res = await fetch('/api/config/reset', { method: 'POST', headers: authHeaders() });
    if (res.ok) {
      const data = await res.json();
      populateConfigForm(data.config);
      showToast('Reset to default settings!');
    }
  });

  btnCopyUrl.addEventListener('click', () => {
    if (!currentJoinUrl) return;
    navigator.clipboard?.writeText(currentJoinUrl).then(() => showToast('Join URL copied!')).catch(() => {});
  });

  btnClearLogs.addEventListener('click', () => {
    consoleOutput.textContent = '';
  });

  authForm.addEventListener('submit', (e) => {
    e.preventDefault();
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'host_auth', pin: authPinInput.value }));
    }
  });

  // Mode Picker (LAN vs Internet)
  if (btnChooseLan) {
    btnChooseLan.addEventListener('click', () => {
      modeGate.classList.add('hidden');
      if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.controlTower) {
        window.webkit.messageHandlers.controlTower.postMessage({ action: 'useLan' });
      }
      showToast('Hosting on Local Wi-Fi (LAN)');
    });
  }
  if (btnChooseWeb) {
    btnChooseWeb.addEventListener('click', () => {
      modeGate.classList.add('hidden');
      if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.controlTower) {
        window.webkit.messageHandlers.controlTower.postMessage({ action: 'goLiveWeb' });
        showToast('Starting Public Internet Tunnel…');
      } else {
        showToast('Click "Go Live (Web)" in the desktop toolbar.');
      }
    });
  }

  // Boot
  const navEditorLink = document.getElementById('nav-editor-link');
  if (navEditorLink && nativeToken) {
    navEditorLink.href = `/editor?token=${encodeURIComponent(nativeToken)}`;
  }
  if (!nativeToken) {
    authGate.classList.remove('hidden');
  } else {
    loadConfigAndAssets();
    if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.controlTower && modeGate) {
      modeGate.classList.remove('hidden');
    }
  }
  connectWs();
  setInterval(updateClock, 250);
})();

(function () {
  'use strict';

  const STAGE_NAMES = {
    1: 'S1 · Children',
    2: 'S2 · Billie Jean',
    3: 'S3 · Avy 2009',
    4: 'S4 · Megalovania'
  };

  // DOM Elements
  const announceBanner = document.getElementById('announce-banner');
  const brandTitle = document.getElementById('brand-title');
  const legPerfectLabel = document.getElementById('leg-perfect-label');
  const legPerfectPts = document.getElementById('leg-perfect-pts');
  const legAproapeLabel = document.getElementById('leg-aproape-label');
  const legAproapePts = document.getElementById('leg-aproape-pts');
  const legMehPts = document.getElementById('leg-meh-pts');
  const stagesMini = document.getElementById('stages-mini');
  const statusBadge = document.getElementById('status-badge');
  const barajBadge = document.getElementById('baraj-badge');
  const statConnected = document.getElementById('stat-connected');
  const statActive = document.getElementById('stat-active');
  const statRuns = document.getElementById('stat-runs');
  const giantTimer = document.getElementById('giant-timer');
  const rankingsBody = document.getElementById('rankings-body');
  const qrCanvas = document.getElementById('qr-canvas');
  const joinUrlText = document.getElementById('join-url-text');

  // Host Control Elements
  const hostToggleBtn = document.getElementById('host-toggle-btn');
  const hostPanel = document.getElementById('host-panel');
  const hostAuthForm = document.getElementById('host-auth-form');
  const hostPinInput = document.getElementById('host-pin-input');
  const hostAuthError = document.getElementById('host-auth-error');
  const hostControlsRow = document.getElementById('host-controls-row');
  const btnStartPause = document.getElementById('btn-start-pause');
  const btnResetTimer = document.getElementById('btn-reset-timer');
  const btnTiebreaker = document.getElementById('btn-tiebreaker');
  const btnResetBoard = document.getElementById('btn-reset-board');
  const btnConfirmReset = document.getElementById('btn-confirm-reset');
  const btnCancelReset = document.getElementById('btn-cancel-reset');
  const btnFullscreen = document.getElementById('btn-fullscreen');

  let ws = null;
  let reconnectTimer = null;
  let unlockedPin = '';
  let lastRenderedQrUrl = '';
  let announceTimer = null;

  function showAnnouncement(text) {
    if (!text) return;
    announceBanner.textContent = text;
    announceBanner.classList.remove('hidden');
    if (announceTimer) clearTimeout(announceTimer);
    announceTimer = setTimeout(() => {
      announceBanner.classList.add('hidden');
    }, 5000);
  }

  function applyPublicConfig(cfg) {
    if (!cfg) return;
    if (cfg.eventTitle && brandTitle) {
      brandTitle.textContent = cfg.eventTitle;
    }
    if (cfg.scoring) {
      if (legPerfectLabel) legPerfectLabel.textContent = `PERFECT (≤${cfg.scoring.perfectTolerancePx}px)`;
      if (legPerfectPts) legPerfectPts.textContent = `${cfg.scoring.perfectPoints} pts`;
      if (legAproapeLabel) legAproapeLabel.textContent = `APROAPE (≤${cfg.scoring.aproapeTolerancePx}px)`;
      if (legAproapePts) legAproapePts.textContent = `${cfg.scoring.aproapePoints} pts`;
      if (legMehPts) legMehPts.textContent = `${cfg.scoring.mehPoints} pts`;
    }
    if (cfg.songs) {
      for (const k of ['1', '2', '3', '4']) {
        if (cfg.songs[k]) {
          STAGE_NAMES[Number(k)] = `S${k} · ${cfg.songs[k].title}`;
        }
      }
      if (stagesMini) {
        stagesMini.textContent = '';
        for (const k of ['1', '2', '3', '4']) {
          const s = cfg.songs[k];
          if (!s) continue;
          const row = document.createElement('div');
          const badge = document.createElement('span');
          badge.className = k === '4' ? 'stg baraj' : 'stg';
          badge.textContent = `S${k}`;
          row.appendChild(badge);
          const suffix = s.enabled === false ? ' (Disabled)' : '';
          row.appendChild(document.createTextNode(` ${s.artist} — ${s.title}${suffix}`));
          stagesMini.appendChild(row);
        }
      }
    }
  }

  let localGameState = {
    timerStatus: 'idle',
    remainingMs: 300000,
    tieBreakerMode: false,
    syncedAtPerf: performance.now()
  };

  // ==========================================================================
  // Offline QR Code Rendering (using bundled /vendor/qrcode.min.js)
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
      const ctx = qrCanvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, size, size);

      const quietModules = 2;
      const totalModules = count + quietModules * 2;
      const cell = size / totalModules;

      ctx.fillStyle = '#070914';
      for (let r = 0; r < count; r += 1) {
        for (let c = 0; c < count; c += 1) {
          if (qr.isDark(r, c)) {
            const x = Math.floor((c + quietModules) * cell);
            const y = Math.floor((r + quietModules) * cell);
            const w = Math.ceil((c + quietModules + 1) * cell) - x;
            const h = Math.ceil((r + quietModules + 1) * cell) - y;
            ctx.fillRect(x, y, w, h);
          }
        }
      }
    } catch (_) {
      // Leave URL text visible even if QR fails
    }
  }

  // ==========================================================================
  // Timer & Game State Sync
  // ==========================================================================
  function getLiveRemainingMs() {
    if (localGameState.timerStatus === 'running') {
      const elapsed = performance.now() - localGameState.syncedAtPerf;
      return Math.max(0, localGameState.remainingMs - elapsed);
    }
    return Math.max(0, localGameState.remainingMs);
  }

  function formatClock(ms) {
    const totalSec = Math.max(0, Math.ceil(ms / 1000));
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  function updateClockDisplay() {
    const rem = getLiveRemainingMs();
    giantTimer.textContent = formatClock(rem);
    giantTimer.classList.remove('warning', 'critical');
    if (localGameState.timerStatus === 'running' || localGameState.timerStatus === 'paused') {
      if (rem > 0 && rem <= 15000) {
        giantTimer.classList.add('critical');
      } else if (rem > 15000 && rem <= 60000) {
        giantTimer.classList.add('warning');
      }
    }
  }

  function applyGameState(gs) {
    if (!gs) return;
    localGameState = {
      timerStatus: gs.timerStatus || 'idle',
      remainingMs: typeof gs.remainingMs === 'number' ? gs.remainingMs : 300000,
      tieBreakerMode: Boolean(gs.tieBreakerMode),
      syncedAtPerf: performance.now()
    };

    const st = localGameState.timerStatus;
    statusBadge.className = `status-badge ${st}`;
    statusBadge.textContent = st.toUpperCase();

    barajBadge.classList.toggle('hidden', !localGameState.tieBreakerMode);

    if (st === 'running') {
      btnStartPause.textContent = '⏸ Pause Timer';
    } else if (st === 'paused') {
      btnStartPause.textContent = '▶ Resume Timer';
    } else {
      btnStartPause.textContent = '▶ Start Timer';
    }

    btnTiebreaker.textContent = localGameState.tieBreakerMode ? '⚡ Baraj: ON' : '⚡ Baraj: OFF';
    btnTiebreaker.classList.toggle('active', localGameState.tieBreakerMode);

    updateClockDisplay();
  }

  // ==========================================================================
  // Leaderboard Rendering (Safe DOM construction, zero innerHTML XSS)
  // ==========================================================================
  function renderLeaderboard(rankings, stats) {
    if (stats) {
      statConnected.textContent = String(stats.connectedPlayers || 0);
      statActive.textContent = String(stats.activePlayers || 0);
      statRuns.textContent = String(stats.totalRuns || 0);
    }

    rankingsBody.textContent = '';

    if (!Array.isArray(rankings) || rankings.length === 0) {
      const tr = document.createElement('tr');
      tr.className = 'empty-row';
      const td = document.createElement('td');
      td.colSpan = 5;
      td.textContent = 'Waiting for players to scan the QR code and join…';
      tr.appendChild(td);
      rankingsBody.appendChild(tr);
      return;
    }

    const fragment = document.createDocumentFragment();
    const limit = Math.min(rankings.length, 50);

    for (let i = 0; i < limit; i += 1) {
      const p = rankings[i];
      const tr = document.createElement('tr');

      // Rank cell
      const tdRank = document.createElement('td');
      tdRank.className = 'col-rank';
      const rankPill = document.createElement('span');
      rankPill.className = `rank-pill${p.rank <= 3 ? ` r${p.rank}` : ''}`;
      rankPill.textContent = `#${p.rank}`;
      tdRank.appendChild(rankPill);

      // Player cell
      const tdName = document.createElement('td');
      tdName.className = 'col-name';
      const playerWrap = document.createElement('div');
      playerWrap.className = 'player-cell';
      const dot = document.createElement('span');
      dot.className = `live-dot${p.status === 'playing' ? ' playing' : p.connected ? ' connected' : ''}`;
      const nameSpan = document.createElement('span');
      nameSpan.textContent = p.nickname;
      playerWrap.appendChild(dot);
      playerWrap.appendChild(nameSpan);
      tdName.appendChild(playerWrap);

      // Score cell
      const tdScore = document.createElement('td');
      tdScore.className = 'col-score score-main';
      tdScore.textContent = p.bestScore.toLocaleString();

      // Current Stage cell
      const tdStage = document.createElement('td');
      tdStage.className = 'col-stage';
      const stageToShow = p.status === 'playing' ? p.currentStage : (p.bestStage || p.currentStage || 1);
      const stageTag = document.createElement('span');
      stageTag.className = `stage-tag${stageToShow === 4 ? ' s4' : ''}`;
      stageTag.textContent = STAGE_NAMES[stageToShow] || `S${stageToShow}`;
      tdStage.appendChild(stageTag);

      // Combo cell
      const tdCombo = document.createElement('td');
      tdCombo.className = 'col-combo combo-main';
      const comboVal = p.status === 'playing' ? p.currentCombo : (p.bestCombo || 0);
      tdCombo.textContent = `${comboVal}x`;

      tr.appendChild(tdRank);
      tr.appendChild(tdName);
      tr.appendChild(tdScore);
      tr.appendChild(tdStage);
      tr.appendChild(tdCombo);
      fragment.appendChild(tr);
    }

    rankingsBody.appendChild(fragment);
  }

  // ==========================================================================
  // WebSocket Connection
  // ==========================================================================
  function sendWs(obj) {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(obj));
    }
  }

  function connectWebSocket() {
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    ws = new WebSocket(`${proto}//${window.location.host}`);

    ws.addEventListener('open', () => {
      sendWs({ type: 'join_leaderboard' });
    });

    ws.addEventListener('message', (event) => {
      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch (_) {
        return;
      }

      if (msg.type === 'leaderboard_welcome') {
        if (msg.info && msg.info.joinUrl) {
          renderOfflineQr(msg.info.joinUrl);
        }
        applyGameState(msg.gameState);
        if (msg.config) applyPublicConfig(msg.config);
        if (msg.leaderboard) {
          renderLeaderboard(msg.leaderboard.rankings, msg.leaderboard.stats);
        }
      } else if (msg.type === 'leaderboard_update') {
        renderLeaderboard(msg.rankings, msg.stats);
      } else if (msg.type === 'game_state' || msg.type === 'timer_sync') {
        applyGameState(msg.gameState);
      } else if (msg.type === 'config_update') {
        applyPublicConfig(msg.config);
      } else if (msg.type === 'join_url_update') {
        if (msg.joinUrl) renderOfflineQr(msg.joinUrl);
      } else if (msg.type === 'announcement') {
        showAnnouncement(msg.message);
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

  // ==========================================================================
  // Host Control Bar Interactions
  // ==========================================================================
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

  btnStartPause.addEventListener('click', () => {
    const action = localGameState.timerStatus === 'running' ? 'pause' : 'start';
    sendWs({ type: 'host_cmd', pin: unlockedPin, action });
  });

  btnResetTimer.addEventListener('click', () => {
    sendWs({ type: 'host_cmd', pin: unlockedPin, action: 'reset_timer' });
  });

  btnTiebreaker.addEventListener('click', () => {
    sendWs({ type: 'host_cmd', pin: unlockedPin, action: 'toggle_tiebreaker' });
  });

  function hideResetConfirm() {
    btnResetBoard.classList.remove('hidden');
    btnConfirmReset.classList.add('hidden');
    btnCancelReset.classList.add('hidden');
  }

  btnResetBoard.addEventListener('click', () => {
    btnResetBoard.classList.add('hidden');
    btnConfirmReset.classList.remove('hidden');
    btnCancelReset.classList.remove('hidden');
  });

  btnCancelReset.addEventListener('click', hideResetConfirm);

  btnConfirmReset.addEventListener('click', () => {
    sendWs({ type: 'host_cmd', pin: unlockedPin, action: 'reset_leaderboard' });
    hideResetConfirm();
  });

  btnFullscreen.addEventListener('click', () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
  });

  // ==========================================================================
  // Boot
  // ==========================================================================
  fetch('/api/info')
    .then((r) => (r.ok ? r.json() : null))
    .then((info) => {
      if (info && info.joinUrl) {
        renderOfflineQr(info.joinUrl);
      }
    })
    .catch(() => {});

  connectWebSocket();
  setInterval(updateClockDisplay, 200);
})();

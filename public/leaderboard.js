(function () {
  'use strict';

  const STAGE_NAMES = {
    1: 'S1 · Children',
    2: 'S2 · Billie Jean',
    3: 'S3 · Avy 2009',
    4: 'S4 · Megalovania'
  };

  // DOM Elements
  const confettiCanvas = document.getElementById('confetti-canvas');
  const hypeBanner = document.getElementById('hype-banner');
  const hypeKicker = document.getElementById('hype-kicker');
  const hypeMain = document.getElementById('hype-main');
  const hypeSub = document.getElementById('hype-sub');
  const announceBanner = document.getElementById('announce-banner');
  const projectorShell = document.getElementById('projector-shell');
  const boardTitle = document.getElementById('board-title');
  const boardSub = document.getElementById('board-sub');
  const thStageScores = document.getElementById('th-stage-scores');
  const brandTitle = document.getElementById('brand-title');
  const leaderboardSidebar = document.getElementById('leaderboard-sidebar');
  const teamsCard = document.getElementById('teams-card');
  const teamsList = document.getElementById('teams-list');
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
  let hypeTimer = null;
  const confettiPieces = [];
  let confettiRaf = 0;

  function resizeConfettiCanvas() {
    if (!confettiCanvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    confettiCanvas.width = Math.floor(window.innerWidth * dpr);
    confettiCanvas.height = Math.floor(window.innerHeight * dpr);
  }
  resizeConfettiCanvas();
  window.addEventListener('resize', resizeConfettiCanvas);

  function spawnConfettiBurst(kind) {
    if (!confettiCanvas) return;
    const w = confettiCanvas.width;
    const h = confettiCanvas.height;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const palette = kind === 'on_fire'
      ? ['#ff2e93', '#ff7b00', '#ffd166', '#00f5d4', '#a855f7']
      : ['#ffd166', '#ffb703', '#00f5d4', '#ff2e93', '#38ef7d', '#ffffff'];
    const count = kind === 'new_leader' ? 110 : 75;
    for (let i = 0; i < count; i += 1) {
      const fromLeft = i % 2 === 0;
      const originX = fromLeft ? w * (0.18 + Math.random() * 0.25) : w * (0.57 + Math.random() * 0.25);
      const originY = h * (0.12 + Math.random() * 0.14);
      const angle = (fromLeft ? -0.35 : -Math.PI + 0.35) + (Math.random() - 0.5) * 1.4;
      const speed = (6 + Math.random() * 11) * dpr;
      confettiPieces.push({
        x: originX,
        y: originY,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 4 * dpr,
        size: (6 + Math.random() * 7) * dpr,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 0.28,
        color: palette[i % palette.length],
        life: 1.0,
        decay: 0.007 + Math.random() * 0.007
      });
    }
    if (!confettiRaf) {
      confettiRaf = requestAnimationFrame(stepConfetti);
    }
  }

  function stepConfetti() {
    if (!confettiCanvas) {
      confettiRaf = 0;
      return;
    }
    const ctx = confettiCanvas.getContext('2d');
    const w = confettiCanvas.width;
    const h = confettiCanvas.height;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    ctx.clearRect(0, 0, w, h);

    for (let i = confettiPieces.length - 1; i >= 0; i -= 1) {
      const p = confettiPieces[i];
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.26 * dpr;
      p.vx *= 0.985;
      p.rot += p.vrot;
      p.life -= p.decay;
      if (p.life <= 0 || p.y > h + 40) {
        confettiPieces.splice(i, 1);
        continue;
      }
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, p.life * 1.4));
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.size * 0.5, -p.size * 0.3, p.size, p.size * 0.6);
      ctx.restore();
    }

    if (confettiPieces.length > 0) {
      confettiRaf = requestAnimationFrame(stepConfetti);
    } else {
      ctx.clearRect(0, 0, w, h);
      confettiRaf = 0;
    }
  }

  function showHypeEvent(ev) {
    if (!ev || !hypeBanner) return;
    const isLeader = ev.kind === 'new_leader';
    const isFire = ev.kind === 'on_fire';
    if (!isLeader && !isFire) return;

    hypeBanner.classList.remove('hidden', 'kind-leader', 'kind-fire');
    void hypeBanner.offsetWidth;
    hypeBanner.classList.add(isLeader ? 'kind-leader' : 'kind-fire');

    const teamSuffix = ev.team ? ` [${ev.team}]` : '';
    if (isLeader) {
      hypeKicker.textContent = 'NEW #1!';
      hypeMain.textContent = `${ev.nickname || 'Player'}${teamSuffix}`;
      hypeSub.textContent = `${Number(ev.score || 0).toLocaleString()} pts`;
    } else {
      hypeKicker.textContent = `${Number(ev.combo || 50)}x ON FIRE!`;
      hypeMain.textContent = `${ev.nickname || 'Player'}${teamSuffix}`;
      hypeSub.textContent = `${Number(ev.score || 0).toLocaleString()} pts`;
    }

    spawnConfettiBurst(ev.kind);

    if (hypeTimer) clearTimeout(hypeTimer);
    hypeTimer = setTimeout(() => {
      hypeBanner.classList.add('hidden');
    }, 4200);
  }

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
    if (cfg.trialDurationSec) {
      const sec = Number(cfg.trialDurationSec);
      const label = document.getElementById('clock-label');
      if (label) label.textContent = sec % 60 === 0 ? `${sec / 60}-MINUTE TIME TRIAL` : 'TIME TRIAL';
      btnResetTimer.textContent = `↺ Reset ${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
    }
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
        const stageKeys = localGameState.tieBreakerMode ? ['1', '2', '3', '4'] : ['1', '2', '3'];
        for (const k of stageKeys) {
          const s = cfg.songs[k];
          if (!s) continue;
          const row = document.createElement('div');
          const badge = document.createElement('span');
          badge.className = k === '4' ? 'stg baraj' : 'stg';
          badge.textContent = `S${k}`;
          row.appendChild(badge);
          const suffix = s.enabled === false ? ' (Disabled)' : '';
          row.appendChild(document.createTextNode(` ${s.artist} · ${s.title}${suffix}`));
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

  let lastClockText = '';
  let lastClockClass = '';

  function updateClockDisplay() {
    const rem = getLiveRemainingMs();
    const text = formatClock(rem);
    if (text !== lastClockText) {
      lastClockText = text;
      giantTimer.textContent = text;
    }
    let nextClass = '';
    if (localGameState.timerStatus === 'running' || localGameState.timerStatus === 'paused') {
      if (rem > 0 && rem <= 15000) {
        nextClass = 'critical';
      } else if (rem > 15000 && rem <= 60000) {
        nextClass = 'warning';
      }
    }
    if (nextClass !== lastClockClass) {
      lastClockClass = nextClass;
      giantTimer.classList.remove('warning', 'critical');
      if (nextClass) giantTimer.classList.add(nextClass);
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

    const isFinished = st === 'finished';
    const isBaraj = localGameState.tieBreakerMode;
    if (projectorShell) {
      projectorShell.classList.toggle('tournament-finished', isFinished);
    }
    if (thStageScores) {
      thStageScores.textContent = isBaraj ? 'STAGE SCORES (S1–S4)' : 'STAGE SCORES (S1–S3)';
    }
    if (boardTitle) {
      boardTitle.textContent = isFinished ? 'FINAL TOURNAMENT RESULTS' : 'LIVE RANKINGS';
    }
    if (boardSub) {
      const stageRange = isBaraj ? 'S1 + S2 + S3 + S4' : 'S1 + S2 + S3';
      boardSub.textContent = isFinished
        ? `Per-Stage Breakdown · Total = Best ${stageRange}`
        : `Total = Best ${stageRange} · 3 Lives`;
    }

    barajBadge.classList.toggle('hidden', !localGameState.tieBreakerMode);

    if (st === 'running') {
      btnStartPause.textContent = 'Pause Timer';
    } else if (st === 'paused') {
      btnStartPause.textContent = 'Resume Timer';
    } else {
      btnStartPause.textContent = 'Start Timer';
    }

    btnTiebreaker.textContent = localGameState.tieBreakerMode ? 'Baraj: ON' : 'Baraj: OFF';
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
      if (p.rank <= 3) {
        tr.className = `podium-${p.rank}`;
      }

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
      if (p.team) {
        const teamSpan = document.createElement('span');
        teamSpan.className = 'team-tag';
        teamSpan.textContent = p.team;
        playerWrap.appendChild(teamSpan);
      }
      tdName.appendChild(playerWrap);

      // Score cell
      const tdScore = document.createElement('td');
      tdScore.className = 'col-score score-main';
      tdScore.textContent = p.bestScore.toLocaleString();

      // Per-Stage Best Scores cell (S1..S3, plus S4 only when Baraj Mode is ON)
      const tdStage = document.createElement('td');
      tdStage.className = 'col-stage';
      const stageRow = document.createElement('div');
      stageRow.className = 'stage-scores-row';
      const maxStageCol = localGameState.tieBreakerMode ? 4 : 3;
      stageRow.style.gridTemplateColumns = `repeat(${maxStageCol}, minmax(0, 1fr))`;
      const sMap = p.stageBestScores || {};
      for (let s = 1; s <= maxStageCol; s += 1) {
        const val = Number(sMap[s] || 0);
        const isLiveStage = p.status === 'playing' && p.currentStage === s;
        const pill = document.createElement('div');
        pill.className = `stage-score-pill${val > 0 ? ' has-score' : ''}${isLiveStage ? ' live-now' : ''}`;
        const lbl = document.createElement('span');
        lbl.className = 'ss-lbl';
        lbl.textContent = `S${s}`;
        const num = document.createElement('span');
        num.className = 'ss-val';
        num.textContent = val > 0 ? val.toLocaleString() : '-';
        pill.appendChild(lbl);
        pill.appendChild(num);
        stageRow.appendChild(pill);
      }
      tdStage.appendChild(stageRow);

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

  function renderTeamRankings(teamRankings) {
    if (!teamsCard || !teamsList) return;
    const list = Array.isArray(teamRankings) ? teamRankings : [];
    const hasTeams = list.length > 0;
    teamsCard.classList.toggle('hidden', !hasTeams);
    if (leaderboardSidebar) {
      leaderboardSidebar.classList.toggle('has-teams', hasTeams);
    }
    teamsList.textContent = '';
    if (!hasTeams) return;

    const fragment = document.createDocumentFragment();
    const limit = Math.min(list.length, 6);
    for (let i = 0; i < limit; i += 1) {
      const t = list[i];
      const row = document.createElement('div');
      row.className = `team-row${t.rank === 1 ? ' t1' : ''}`;

      const rankEl = document.createElement('span');
      rankEl.className = 'team-rank tabular';
      rankEl.textContent = `#${t.rank}`;

      const infoEl = document.createElement('div');
      infoEl.className = 'team-info';
      const nameEl = document.createElement('span');
      nameEl.className = 'team-name';
      nameEl.textContent = t.team;
      const metaEl = document.createElement('span');
      metaEl.className = 'team-meta';
      const memberLabel = t.members === 1 ? '1 player' : `${t.members} players`;
      metaEl.textContent = t.activeCount > 0 ? `${memberLabel} · ${t.activeCount} live` : memberLabel;
      infoEl.appendChild(nameEl);
      infoEl.appendChild(metaEl);

      const scoresEl = document.createElement('div');
      scoresEl.className = 'team-scores';
      const totalEl = document.createElement('span');
      totalEl.className = 'team-total';
      totalEl.textContent = Number(t.totalScore || 0).toLocaleString();
      const avgEl = document.createElement('span');
      avgEl.className = 'team-avg';
      avgEl.textContent = `avg ${Number(t.avgScore || 0).toLocaleString()}`;
      scoresEl.appendChild(totalEl);
      scoresEl.appendChild(avgEl);

      row.appendChild(rankEl);
      row.appendChild(infoEl);
      row.appendChild(scoresEl);
      fragment.appendChild(row);
    }
    teamsList.appendChild(fragment);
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
          renderTeamRankings(msg.leaderboard.teamRankings);
        }
      } else if (msg.type === 'leaderboard_update') {
        renderLeaderboard(msg.rankings, msg.stats);
        renderTeamRankings(msg.teamRankings);
      } else if (msg.type === 'hype_event') {
        showHypeEvent(msg);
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

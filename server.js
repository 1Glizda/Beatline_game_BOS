'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');
const express = require('express');
const { WebSocketServer, WebSocket } = require('ws');

// ============================================================================
// Configuration & Persistent Live Game Config
// ============================================================================
const PORT = Number(process.env.PORT) || 3000;
const IS_PRODUCTION = process.env.NODE_ENV === 'production';
let runtimePublicUrl = process.env.PUBLIC_URL ? String(process.env.PUBLIC_URL).trim().replace(/\/+$/, '') : '';
const GENERATED_PROD_PIN = (!process.env.HOST_PIN && (IS_PRODUCTION || runtimePublicUrl))
  ? String(Math.floor(100000 + Math.random() * 900000))
  : null;
const ENV_HOST_PIN = process.env.HOST_PIN ? String(process.env.HOST_PIN) : GENERATED_PROD_PIN;
const CONTROL_TOKEN = process.env.CONTROL_TOKEN ? String(process.env.CONTROL_TOKEN) : null;
const ENV_FREE_PLAY = process.env.FREE_PLAY_MODE === 'true' || process.env.FREE_PLAY_MODE === '1';
const EDITOR_PUBLIC_SAVE = process.env.EDITOR_PUBLIC_SAVE === 'true' || process.env.EDITOR_PUBLIC_SAVE === '1';
const BEATMAP_ALLOWLIST = new Set([
  'song0_tutorial',
  'song1_children',
  'song2_billie_jean',
  'song3_avy_2009',
  'song4_megalovania'
]);
const beatmapOverrides = new Map();
const LEADERBOARD_BROADCAST_MS = 250;
const HEARTBEAT_INTERVAL_MS = 22000; // 22s keeps WSS alive behind Cloudflare/Render/Fly proxies
const PUBLIC_DIR = path.join(__dirname, 'public');
const CONFIG_FILE = path.join(__dirname, 'game-config.json');
const SUBMISSIONS_FILE = path.join(__dirname, 'submissions.json');
let configDiskWritable = true;
let submissionsDiskWritable = true;

const DEFAULT_CONFIG = {
  eventTitle: 'BeatLine Party',
  hostPin: ENV_HOST_PIN || '1234',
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
    freePlayMode: ENV_FREE_PLAY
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

function clampNum(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function sanitizeText(raw, maxLen, fallback) {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.replace(/[\u0000-\u001F\u007F<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, maxLen);
  return cleaned || fallback;
}

function normalizeConfig(input, base = DEFAULT_CONFIG) {
  const src = input && typeof input === 'object' ? input : {};
  const sc = src.scoring && typeof src.scoring === 'object' ? src.scoring : {};
  const ru = src.rules && typeof src.rules === 'object' ? src.rules : {};
  const vf = src.vfx && typeof src.vfx === 'object' ? src.vfx : {};
  const so = src.songs && typeof src.songs === 'object' ? src.songs : {};

  const perfectTol = Math.round(clampNum(sc.perfectTolerancePx, 8, 45, base.scoring.perfectTolerancePx));
  const aproapeTol = Math.round(
    clampNum(sc.aproapeTolerancePx, perfectTol + 6, 95, Math.max(perfectTol + 6, base.scoring.aproapeTolerancePx))
  );

  const songs = {};
  for (const k of ['1', '2', '3', '4']) {
    const defS = base.songs[k] || DEFAULT_CONFIG.songs[k];
    const inS = so[k] && typeof so[k] === 'object' ? so[k] : {};
    songs[k] = {
      title: sanitizeText(inS.title, 40, defS.title),
      artist: sanitizeText(inS.artist, 32, defS.artist),
      approachTime: Math.round(clampNum(inS.approachTime, 0.50, 2.00, defS.approachTime) * 100) / 100,
      enabled: typeof inS.enabled === 'boolean' ? inS.enabled : defS.enabled
    };
  }
  // Ensure at least one standard stage (1..3) remains enabled
  if (!songs['1'].enabled && !songs['2'].enabled && !songs['3'].enabled) {
    songs['1'].enabled = true;
  }

  let pin = sanitizeText(src.hostPin !== undefined ? String(src.hostPin) : base.hostPin, 12, base.hostPin);
  if (pin.length < 2) pin = base.hostPin;

  return {
    eventTitle: sanitizeText(src.eventTitle, 36, base.eventTitle),
    hostPin: pin,
    trialDurationSec: Math.round(clampNum(src.trialDurationSec, 30, 3600, base.trialDurationSec)),
    scoring: {
      perfectTolerancePx: perfectTol,
      aproapeTolerancePx: aproapeTol,
      perfectPoints: Math.round(clampNum(sc.perfectPoints, 50, 1000, base.scoring.perfectPoints)),
      aproapePoints: Math.round(clampNum(sc.aproapePoints, 25, 800, base.scoring.aproapePoints)),
      mehPoints: Math.round(clampNum(sc.mehPoints, 10, 500, base.scoring.mehPoints)),
      holdTickPoints: Math.round(clampNum(sc.holdTickPoints, 0, 200, base.scoring.holdTickPoints)),
      holdCompleteBonus: Math.round(clampNum(sc.holdCompleteBonus, 0, 500, base.scoring.holdCompleteBonus)),
      holdReleaseTolerance: Math.round(clampNum(sc.holdReleaseTolerance, 0.40, 0.95, base.scoring.holdReleaseTolerance) * 100) / 100
    },
    rules: {
      suddenDeathMiss: typeof ru.suddenDeathMiss === 'boolean' ? ru.suddenDeathMiss : base.rules.suddenDeathMiss,
      suddenDeathEmptyLane: typeof ru.suddenDeathEmptyLane === 'boolean' ? ru.suddenDeathEmptyLane : base.rules.suddenDeathEmptyLane,
      suddenDeathEarlyRelease: typeof ru.suddenDeathEarlyRelease === 'boolean' ? ru.suddenDeathEarlyRelease : base.rules.suddenDeathEarlyRelease,
      globalSpeedScale: Math.round(clampNum(ru.globalSpeedScale, 0.70, 1.40, base.rules.globalSpeedScale) * 100) / 100,
      tileHeightScale: Math.round(clampNum(ru.tileHeightScale, 0.60, 1.50, base.rules.tileHeightScale || 1.0) * 100) / 100,
      tileSfxVolume: Math.round(clampNum(ru.tileSfxVolume, 0.0, 1.50, base.rules.tileSfxVolume !== undefined ? base.rules.tileSfxVolume : 1.0) * 100) / 100,
      vfxVolume: Math.round(clampNum(ru.vfxVolume, 0.0, 1.50, base.rules.vfxVolume !== undefined ? base.rules.vfxVolume : 0.78) * 100) / 100,
      overdriveStep: Math.round(clampNum(ru.overdriveStep, 0.00, 0.25, base.rules.overdriveStep) * 100) / 100,
      tutorialEnabled: typeof ru.tutorialEnabled === 'boolean' ? ru.tutorialEnabled : base.rules.tutorialEnabled,
      freePlayMode: typeof ru.freePlayMode === 'boolean' ? ru.freePlayMode : base.rules.freePlayMode
    },
    vfx: {
      enabled: typeof vf.enabled === 'boolean' ? vf.enabled : base.vfx.enabled,
      volume: Math.round(clampNum(vf.volume !== undefined ? vf.volume : ru.vfxVolume, 0.0, 1.50, base.vfx.volume) * 100) / 100,
      sizeScale: Math.round(clampNum(vf.sizeScale, 0.60, 1.60, base.vfx.sizeScale) * 100) / 100,
      position: vf.position === 'corner' ? 'corner' : (vf.position === 'center' ? 'center' : base.vfx.position),
      mjEnabled: typeof vf.mjEnabled === 'boolean' ? vf.mjEnabled : base.vfx.mjEnabled,
      mjEvery: Math.round(clampNum(vf.mjEvery, 1, 100, base.vfx.mjEvery)),
      sunshineEnabled: typeof vf.sunshineEnabled === 'boolean' ? vf.sunshineEnabled : base.vfx.sunshineEnabled,
      sunshineEvery: Math.round(clampNum(vf.sunshineEvery, 1, 100, base.vfx.sunshineEvery)),
      fashionEnabled: typeof vf.fashionEnabled === 'boolean' ? vf.fashionEnabled : base.vfx.fashionEnabled,
      fashionEvery: Math.round(clampNum(vf.fashionEvery, 1, 100, base.vfx.fashionEvery))
    },
    songs
  };
}

function loadConfigFromDisk() {
  try {
    if (fs.existsSync(CONFIG_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
      const normalized = normalizeConfig(parsed, DEFAULT_CONFIG);
      if (ENV_HOST_PIN) normalized.hostPin = ENV_HOST_PIN;
      if (ENV_FREE_PLAY) normalized.rules.freePlayMode = true;
      return normalized;
    }
  } catch (_) {
    // Fall back to defaults on corrupt file
  }
  const initial = normalizeConfig({}, DEFAULT_CONFIG);
  saveConfigToDisk(initial);
  return initial;
}

function saveConfigToDisk(cfg) {
  if (!configDiskWritable) return;
  try {
    fs.writeFileSync(CONFIG_FILE, JSON.stringify(cfg, null, 2) + '\n', 'utf8');
  } catch (err) {
    configDiskWritable = false;
    console.warn(`[Config] Read-only or ephemeral filesystem (${err.code || err.message}); keeping config in memory.`);
  }
}

let gameConfig = loadConfigFromDisk();

function getTrialDurationMs() {
  return gameConfig.trialDurationSec * 1000;
}

function getHostPin() {
  return gameConfig.hostPin;
}

function getPublicConfig() {
  return {
    eventTitle: gameConfig.eventTitle,
    trialDurationSec: gameConfig.trialDurationSec,
    scoring: gameConfig.scoring,
    rules: gameConfig.rules,
    vfx: gameConfig.vfx,
    songs: gameConfig.songs
  };
}

function isHostAuthorized(pin, token) {
  if (CONTROL_TOKEN && token && String(token) === CONTROL_TOKEN) {
    return true;
  }
  return String(pin || '') === getHostPin();
}

// ============================================================================
// Simple Auth Rate Limiter (protects PIN endpoints on public internet)
// ============================================================================
const AUTH_WINDOW_MS = 5 * 60 * 1000;
const AUTH_MAX_FAILS = 10;
const authFailuresByIp = new Map();

function getClientIp(req) {
  if (!req) return 'unknown';
  const fwd = req.headers && req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return (req.ip || (req.socket && req.socket.remoteAddress) || 'unknown');
}

function isAuthRateLimited(ip) {
  const rec = authFailuresByIp.get(ip);
  if (!rec) return false;
  if (Date.now() > rec.resetAt) {
    authFailuresByIp.delete(ip);
    return false;
  }
  return rec.count >= AUTH_MAX_FAILS;
}

function recordAuthFailure(ip) {
  const now = Date.now();
  const rec = authFailuresByIp.get(ip);
  if (!rec || now > rec.resetAt) {
    authFailuresByIp.set(ip, { count: 1, resetAt: now + AUTH_WINDOW_MS });
  } else {
    rec.count += 1;
  }
}

function clearAuthFailures(ip) {
  authFailuresByIp.delete(ip);
}

function resolveJoinUrlFromParts(proto, host) {
  if (runtimePublicUrl) return runtimePublicUrl;
  if (host) {
    const cleanHost = String(host).trim();
    const isLocal = cleanHost.startsWith('localhost') || cleanHost.startsWith('127.0.0.1') || cleanHost.startsWith('[::1]');
    if (!isLocal) {
      const cleanProto = String(proto || 'http').split(',')[0].trim().toLowerCase() === 'https' ? 'https' : 'http';
      return `${cleanProto}://${cleanHost}`;
    }
  }
  return JOIN_URL;
}

function resolveJoinUrl(req) {
  if (runtimePublicUrl) return runtimePublicUrl;
  if (req) {
    const proto = req.headers['x-forwarded-proto'] || req.protocol || 'http';
    const host = req.get ? req.get('host') : req.headers.host;
    return resolveJoinUrlFromParts(proto, host);
  }
  return JOIN_URL;
}

// ============================================================================
// LAN IPv4 Detection
// ============================================================================
function isPrivateIpv4(ip) {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some(Number.isNaN)) return false;
  if (parts[0] === 10) return true;
  if (parts[0] === 192 && parts[1] === 168) return true;
  if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
  return false;
}

function getLocalLanIp() {
  const nets = os.networkInterfaces();
  const candidates = [];

  for (const [iface, addrs] of Object.entries(nets)) {
    if (!Array.isArray(addrs)) continue;
    for (const addr of addrs) {
      if (addr.family === 'IPv4' && !addr.internal) {
        candidates.push({ iface, address: addr.address });
      }
    }
  }

  const en0Private = candidates.find((c) => c.iface === 'en0' && isPrivateIpv4(c.address));
  if (en0Private) return en0Private.address;

  const anyPrivate = candidates.find((c) => isPrivateIpv4(c.address));
  if (anyPrivate) return anyPrivate.address;

  if (candidates.length > 0) return candidates[0].address;
  return '127.0.0.1';
}

const LAN_IP = getLocalLanIp();
const JOIN_URL = `http://${LAN_IP}:${PORT}`;

// ============================================================================
// Asset Manifest Scanner (Offline Drop-in Override Support)
// ============================================================================
const AUDIO_EXT_PRIORITY = ['.mp3', '.ogg', '.wav', '.m4a'];
const GRAPHIC_EXT_PRIORITY = ['.gif', '.webp', '.png', '.svg'];

function scanPreferredAssets(dirPath, priorityList, urlPrefix) {
  const map = {};
  if (!fs.existsSync(dirPath)) return map;

  let files = [];
  try {
    files = fs.readdirSync(dirPath);
  } catch (_) {
    return map;
  }

  const rank = new Map();
  for (const file of files) {
    if (file.startsWith('.')) continue;
    const ext = path.extname(file).toLowerCase();
    const extIdx = priorityList.indexOf(ext);
    if (extIdx === -1) continue;

    const base = path.basename(file, path.extname(file));
    if (!rank.has(base) || extIdx < rank.get(base)) {
      rank.set(base, extIdx);
      map[base] = `${urlPrefix}/${file}`;
    }
  }

  return map;
}

function getAssetsManifest() {
  return {
    audio: scanPreferredAssets(
      path.join(PUBLIC_DIR, 'assets', 'audio'),
      AUDIO_EXT_PRIORITY,
      '/assets/audio'
    ),
    gifs: scanPreferredAssets(
      path.join(PUBLIC_DIR, 'assets', 'gifs'),
      GRAPHIC_EXT_PRIORITY,
      '/assets/gifs'
    )
  };
}

// ============================================================================
// Express App & HTTP Routes
// ============================================================================
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '512kb' }));

function readBeatmapById(songId) {
  if (!BEATMAP_ALLOWLIST.has(songId)) return null;
  if (beatmapOverrides.has(songId)) {
    return beatmapOverrides.get(songId);
  }
  const filePath = path.join(PUBLIC_DIR, 'beatmaps', `${songId}.json`);
  if (!fs.existsSync(filePath)) return null;
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

const STAGE_TO_SONG_ID = {
  1: 'song1_children',
  2: 'song2_billie_jean',
  3: 'song3_avy_2009',
  4: 'song4_megalovania'
};
const serverBeatmapCache = new Map();

function getStageBeatmap(stage) {
  const songId = STAGE_TO_SONG_ID[stage];
  if (!songId) return null;
  if (beatmapOverrides.has(songId)) {
    return beatmapOverrides.get(songId);
  }
  if (!serverBeatmapCache.has(songId)) {
    const loaded = readBeatmapById(songId);
    if (loaded) serverBeatmapCache.set(songId, loaded);
  }
  return serverBeatmapCache.get(songId) || null;
}

function invalidateServerBeatmapCache(songId) {
  if (songId) serverBeatmapCache.delete(songId);
  else serverBeatmapCache.clear();
}

function sanitizeBeatmapPayload(songId, existing, body) {
  if (!body || typeof body !== 'object' || !Array.isArray(body.notes) || body.notes.length === 0 || body.notes.length > 2000) {
    return { error: 'Beatmap must include a non-empty notes array (1..2000 notes).' };
  }

  const defaultMidiByLane = [64, 67, 71, 74];
  const cleanedNotes = [];
  for (const raw of body.notes) {
    if (!raw || typeof raw !== 'object') continue;
    const t = Number(raw.time);
    const lane = Math.floor(Number(raw.lane));
    if (!Number.isFinite(t) || t < 0 || !Number.isFinite(lane) || lane < 0 || lane > 3) {
      return { error: 'Every note must have valid non-negative time and lane 0..3.' };
    }
    const holdVal = Number(raw.hold || 0);
    const hold = Number.isFinite(holdVal) && holdVal >= 0.15 ? Math.round(Math.min(8, holdVal) * 1000) / 1000 : 0;
    const midiVal = Math.round(Number(raw.midi));
    const midi = Number.isFinite(midiVal) && midiVal >= 24 && midiVal <= 108 ? midiVal : defaultMidiByLane[lane];
    const durVal = Number(raw.dur);
    const dur = hold > 0 ? hold : (Number.isFinite(durVal) && durVal > 0.05 ? Math.round(Math.min(2, durVal) * 1000) / 1000 : 0.24);

    const noteObj = {
      time: Math.round(t * 1000) / 1000,
      lane,
      midi,
      dur
    };
    if (hold > 0) noteObj.hold = hold;
    if (typeof raw.tag === 'string' && raw.tag.trim()) {
      noteObj.tag = sanitizeText(raw.tag, 16, '');
    }
    cleanedNotes.push(noteObj);
  }

  if (cleanedNotes.length === 0) {
    return { error: 'No valid notes provided.' };
  }

  cleanedNotes.sort((a, b) => a.time - b.time || a.lane - b.lane);

  // Recompute exact minDeltaT across all consecutive tiles (including hold tails)
  let minGap = Infinity;
  for (let i = 1; i < cleanedNotes.length; i += 1) {
    const prevEnd = cleanedNotes[i - 1].time + (cleanedNotes[i - 1].hold || 0);
    const gap = cleanedNotes[i].time - prevEnd;
    if (gap < minGap) minGap = gap;
  }
  const computedMinDeltaT = cleanedNotes.length > 1
    ? Math.round(Math.max(0.05, minGap) * 1000) / 1000
    : 0.5;

  const base = existing || {};
  const bpm = Math.round(clampNum(body.bpm, 40, 260, base.bpm || 120) * 100) / 100;
  const approachTime = Math.round(clampNum(body.approachTime, 0.45, 2.2, base.approachTime || 1.0) * 100) / 100;
  const duration = Math.round(clampNum(body.duration, 5, 600, base.duration || (cleanedNotes[cleanedNotes.length - 1].time + 2)) * 1000) / 1000;

  return {
    beatmap: {
      id: songId,
      stage: base.stage !== undefined ? base.stage : Number(songId.replace(/\D/g, '')) || 1,
      title: sanitizeText(body.title, 48, base.title || songId),
      artist: sanitizeText(body.artist, 40, base.artist || ''),
      difficulty: sanitizeText(body.difficulty, 20, base.difficulty || 'Custom'),
      bpm,
      duration,
      approachTime,
      minDeltaT: computedMinDeltaT,
      synthVoice: sanitizeText(body.synthVoice, 24, base.synthVoice || 'piano_trance'),
      audioKey: base.audioKey || songId,
      leadIn: cleanedNotes[0].time,
      notes: cleanedNotes,
      backing: Array.isArray(body.backing) ? body.backing : (base.backing || [])
    }
  };
}

// Serve dynamically edited beatmaps cleanly before static middleware
app.get('/beatmaps/:filename', (req, res, next) => {
  const match = String(req.params.filename || '').match(/^([a-z0-9_]+)\.json$/);
  if (match && beatmapOverrides.has(match[1])) {
    res.setHeader('Cache-Control', 'no-cache');
    return res.json(beatmapOverrides.get(match[1]));
  }
  return next();
});

// Long-lived browser caching for heavy static media (saves bandwidth for 150+ mobile clients)
const mediaCacheOpts = { etag: true, maxAge: '1d', setHeaders: (res) => res.setHeader('Cache-Control', 'public, max-age=86400') };
app.use('/assets/audio', express.static(path.join(PUBLIC_DIR, 'assets', 'audio'), mediaCacheOpts));
app.use('/assets/gifs', express.static(path.join(PUBLIC_DIR, 'assets', 'gifs'), mediaCacheOpts));
app.use('/beatmaps', express.static(path.join(PUBLIC_DIR, 'beatmaps'), mediaCacheOpts));
app.use('/vendor', express.static(path.join(PUBLIC_DIR, 'vendor'), mediaCacheOpts));

app.use(express.static(PUBLIC_DIR, {
  etag: true,
  maxAge: 0
}));

app.get('/healthz', (req, res) => {
  let connectedPlayers = 0;
  for (const p of players.values()) {
    if (p.connected) connectedPlayers += 1;
  }
  res.json({
    status: 'ok',
    uptimeSec: Math.floor(process.uptime()),
    connectedPlayers
  });
});

app.get('/', (req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
});

app.get('/leaderboard', (req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, 'leaderboard.html'));
});

app.get('/control', (req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, 'control.html'));
});

app.get('/editor', (req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, 'editor.html'));
});

app.get('/baraj', (req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, 'baraj.html'));
});

app.get('/api/info', (req, res) => {
  res.json({
    lanIp: LAN_IP,
    port: PORT,
    joinUrl: resolveJoinUrl(req),
    trialDurationMs: getTrialDurationMs(),
    eventTitle: gameConfig.eventTitle,
    editorPublicSave: EDITOR_PUBLIC_SAVE,
    freePlayMode: Boolean(gameConfig.rules.freePlayMode)
  });
});

app.get('/api/assets', (req, res) => {
  res.json(getAssetsManifest());
});

app.get('/api/beatmaps/:songId', (req, res) => {
  const songId = String(req.params.songId || '');
  if (!BEATMAP_ALLOWLIST.has(songId)) {
    return res.status(404).json({ ok: false, error: 'Unknown beatmap ID.' });
  }
  try {
    const bm = readBeatmapById(songId);
    if (!bm) return res.status(404).json({ ok: false, error: 'Beatmap not found.' });
    res.setHeader('Cache-Control', 'no-store');
    return res.json(bm);
  } catch (err) {
    return res.status(500).json({ ok: false, error: 'Failed to read beatmap.' });
  }
});

function backupOfficialBeatmap(songId, incomingBeatmap) {
  try {
    const prev = readBeatmapById(songId);
    if (!prev || !Array.isArray(prev.notes) || prev.notes.length === 0) return null;
    if (incomingBeatmap && JSON.stringify(prev.notes) === JSON.stringify(incomingBeatmap.notes)) {
      return null;
    }
    const now = Date.now();
    const d = new Date(now);
    const stamp = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    const holdCount = prev.notes.filter((n) => (n.hold || 0) > 0).length;
    const backupRec = {
      id: `bak_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      songId,
      authorId: 'sys_backup',
      authorName: 'Auto Backup',
      chartName: `Previous Official (${stamp})`,
      createdAt: now,
      updatedAt: now,
      promotedAt: null,
      noteCount: prev.notes.length,
      holdCount,
      minDeltaT: prev.minDeltaT || 0.2,
      beatmap: prev
    };
    submissions.unshift(backupRec);
    if (submissions.length > 500) submissions = submissions.slice(0, 500);
    saveSubmissionsToDisk();
    return backupRec;
  } catch (_) {
    return null;
  }
}

function promoteOfficialBeatmap(songId, cleanBeatmap) {
  backupOfficialBeatmap(songId, cleanBeatmap);
  beatmapOverrides.set(songId, cleanBeatmap);
  invalidateServerBeatmapCache(songId);

  let persistedToDisk = false;
  try {
    const outPath = path.join(PUBLIC_DIR, 'beatmaps', `${songId}.json`);
    fs.writeFileSync(outPath, JSON.stringify(cleanBeatmap, null, 2) + '\n', 'utf8');
    persistedToDisk = true;
  } catch (err) {
    console.warn(`[Beatmap] Could not write ${songId}.json to disk (${err.code || err.message}); active in memory.`);
  }

  broadcastToRole('all', {
    type: 'beatmap_updated',
    songId,
    updatedAt: Date.now()
  });

  return persistedToDisk;
}

// ============================================================================
// Community Chart Submissions Store (submissions.json + in-memory fallback)
// ============================================================================
const SUBMISSION_WINDOW_MS = 5 * 60 * 1000;
const SUBMISSION_MAX_PER_WINDOW = 25;
const submissionsByIp = new Map();

function isSubmissionRateLimited(ip) {
  const now = Date.now();
  const rec = submissionsByIp.get(ip);
  if (!rec || now > rec.resetAt) return false;
  return rec.count >= SUBMISSION_MAX_PER_WINDOW;
}

function recordSubmissionAttempt(ip) {
  const now = Date.now();
  const rec = submissionsByIp.get(ip);
  if (!rec || now > rec.resetAt) {
    submissionsByIp.set(ip, { count: 1, resetAt: now + SUBMISSION_WINDOW_MS });
  } else {
    rec.count += 1;
  }
}

function loadSubmissionsFromDisk() {
  try {
    if (fs.existsSync(SUBMISSIONS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(SUBMISSIONS_FILE, 'utf8'));
      if (Array.isArray(parsed)) return parsed;
    }
  } catch (_) {}
  return [];
}

function saveSubmissionsToDisk() {
  if (!submissionsDiskWritable) return false;
  try {
    fs.writeFileSync(SUBMISSIONS_FILE, JSON.stringify(submissions, null, 2) + '\n', 'utf8');
    return true;
  } catch (err) {
    submissionsDiskWritable = false;
    console.warn(`[Submissions] Could not write submissions.json (${err.code || err.message}); keeping in memory.`);
    return false;
  }
}

function summarizeSubmission(sub) {
  return {
    id: sub.id,
    songId: sub.songId,
    authorId: sub.authorId,
    authorName: sub.authorName,
    chartName: sub.chartName,
    createdAt: sub.createdAt,
    updatedAt: sub.updatedAt,
    promotedAt: sub.promotedAt || null,
    noteCount: sub.noteCount,
    holdCount: sub.holdCount,
    minDeltaT: sub.minDeltaT
  };
}

let submissions = loadSubmissionsFromDisk();

app.post('/api/beatmaps/:songId', (req, res) => {
  const songId = String(req.params.songId || '');
  if (!BEATMAP_ALLOWLIST.has(songId)) {
    return res.status(400).json({ ok: false, error: 'Invalid songId.' });
  }
  if (!EDITOR_PUBLIC_SAVE && !requireHostHttpAuth(req, res)) {
    return;
  }

  let existing = null;
  try {
    existing = readBeatmapById(songId);
  } catch (_) {}

  const parsed = sanitizeBeatmapPayload(songId, existing, req.body);
  if (parsed.error) {
    return res.status(400).json({ ok: false, error: parsed.error });
  }

  const cleanBeatmap = parsed.beatmap;
  const persistedToDisk = promoteOfficialBeatmap(songId, cleanBeatmap);

  return res.json({
    ok: true,
    songId,
    minDeltaT: cleanBeatmap.minDeltaT,
    noteCount: cleanBeatmap.notes.length,
    persistedToDisk,
    beatmap: cleanBeatmap
  });
});

app.get('/api/submissions', (req, res) => {
  const songId = req.query.songId ? String(req.query.songId) : '';
  let list = submissions;
  if (songId) {
    if (!BEATMAP_ALLOWLIST.has(songId)) {
      return res.status(400).json({ ok: false, error: 'Invalid songId.' });
    }
    list = submissions.filter((s) => s.songId === songId);
  }
  const sorted = [...list].sort((a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt));
  res.setHeader('Cache-Control', 'no-store');
  return res.json({
    ok: true,
    submissions: sorted.map(summarizeSubmission)
  });
});

app.get('/api/submissions/:submissionId', (req, res) => {
  const subId = sanitizePlayerId(req.params.submissionId);
  const found = submissions.find((s) => s.id === subId);
  if (!found) {
    return res.status(404).json({ ok: false, error: 'Submission not found.' });
  }
  res.setHeader('Cache-Control', 'no-store');
  return res.json({ ok: true, submission: found });
});

app.post('/api/submissions/:songId', (req, res) => {
  const songId = String(req.params.songId || '');
  if (!BEATMAP_ALLOWLIST.has(songId)) {
    return res.status(400).json({ ok: false, error: 'Invalid songId.' });
  }
  const ip = getClientIp(req);
  if (isSubmissionRateLimited(ip)) {
    return res.status(429).json({ ok: false, error: 'Too many submissions. Please wait a few minutes.' });
  }

  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const authorName = sanitizeText(body.authorName, 24, '');
  if (!authorName) {
    return res.status(400).json({ ok: false, error: 'Author name is required.' });
  }
  const authorId = sanitizePlayerId(body.authorId) || `u_${Date.now().toString(36)}`;
  const chartName = sanitizeText(body.chartName, 40, `${authorName}'s Chart`);

  let existing = null;
  try {
    existing = readBeatmapById(songId);
  } catch (_) {}

  const rawBeatmap = body.beatmap && typeof body.beatmap === 'object' ? body.beatmap : body;
  const parsed = sanitizeBeatmapPayload(songId, existing, rawBeatmap);
  if (parsed.error) {
    return res.status(400).json({ ok: false, error: parsed.error });
  }

  recordSubmissionAttempt(ip);
  const cleanBeatmap = parsed.beatmap;
  const now = Date.now();
  const holdCount = cleanBeatmap.notes.filter((n) => (n.hold || 0) > 0).length;

  const record = {
    id: `sub_${now.toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    songId,
    authorId,
    authorName,
    chartName,
    createdAt: now,
    updatedAt: now,
    promotedAt: null,
    noteCount: cleanBeatmap.notes.length,
    holdCount,
    minDeltaT: cleanBeatmap.minDeltaT,
    beatmap: cleanBeatmap
  };

  submissions.unshift(record);
  if (submissions.length > 500) {
    submissions = submissions.slice(0, 500);
  }
  const persistedToDisk = saveSubmissionsToDisk();

  return res.status(201).json({
    ok: true,
    persistedToDisk,
    submission: summarizeSubmission(record)
  });
});

app.post('/api/submissions/:submissionId/promote', (req, res) => {
  if (!requireHostHttpAuth(req, res)) return;
  const subId = sanitizePlayerId(req.params.submissionId);
  const found = submissions.find((s) => s.id === subId);
  if (!found) {
    return res.status(404).json({ ok: false, error: 'Submission not found.' });
  }

  const persistedToDisk = promoteOfficialBeatmap(found.songId, found.beatmap);
  found.promotedAt = Date.now();
  saveSubmissionsToDisk();

  return res.json({
    ok: true,
    submissionId: found.id,
    songId: found.songId,
    minDeltaT: found.beatmap.minDeltaT,
    noteCount: found.beatmap.notes.length,
    persistedToDisk
  });
});

app.delete('/api/submissions/:submissionId', (req, res) => {
  const subId = sanitizePlayerId(req.params.submissionId);
  const idx = submissions.findIndex((s) => s.id === subId);
  if (idx === -1) {
    return res.status(404).json({ ok: false, error: 'Submission not found.' });
  }

  const target = submissions[idx];
  const isHost = isHostAuthorized(req.headers['x-host-pin'], req.headers['x-control-token']);
  const reqAuthorId = sanitizePlayerId(req.headers['x-author-id'] || (req.body && req.body.authorId) || '');
  const isOwner = Boolean(reqAuthorId && reqAuthorId === target.authorId);

  if (!isHost && !isOwner) {
    return res.status(403).json({ ok: false, error: 'Only the chart author or Host can delete this submission.' });
  }

  submissions.splice(idx, 1);
  saveSubmissionsToDisk();
  return res.json({ ok: true, deletedId: subId });
});

function requireHostHttpAuth(req, res) {
  const ip = getClientIp(req);
  if (isAuthRateLimited(ip)) {
    res.status(429).json({ ok: false, error: 'Too many failed PIN attempts. Try again later.' });
    return false;
  }
  if (!isHostAuthorized(req.headers['x-host-pin'], req.headers['x-control-token'])) {
    recordAuthFailure(ip);
    res.status(401).json({ ok: false, error: 'Unauthorized host credentials.' });
    return false;
  }
  clearAuthFailures(ip);
  return true;
}

app.get('/api/config', (req, res) => {
  const ip = getClientIp(req);
  const authed = !isAuthRateLimited(ip) && isHostAuthorized(req.headers['x-host-pin'], req.headers['x-control-token']);
  res.json(authed ? gameConfig : getPublicConfig());
});

app.post('/api/config', (req, res) => {
  if (!requireHostHttpAuth(req, res)) return;
  const prevDuration = gameConfig.trialDurationSec;
  gameConfig = normalizeConfig(req.body, gameConfig);
  saveConfigToDisk(gameConfig);

  if (gameState.timerStatus === 'idle' && gameConfig.trialDurationSec !== prevDuration) {
    gameState.remainingMs = getTrialDurationMs();
    broadcastGameState();
  }

  broadcastConfigUpdate();
  return res.json({ ok: true, config: gameConfig });
});

app.post('/api/config/reset', (req, res) => {
  if (!requireHostHttpAuth(req, res)) return;
  gameConfig = normalizeConfig({}, DEFAULT_CONFIG);
  saveConfigToDisk(gameConfig);
  if (gameState.timerStatus === 'idle') {
    gameState.remainingMs = getTrialDurationMs();
    broadcastGameState();
  }
  broadcastConfigUpdate();
  return res.json({ ok: true, config: gameConfig });
});

app.post('/api/host/cmd', (req, res) => {
  if (!requireHostHttpAuth(req, res)) return;
  const result = executeHostCommand(req.body || {});
  return res.json({ ok: true, ...result, gameState: serializeGameState() });
});

const server = http.createServer(app);

// ============================================================================
// Game & Leaderboard State
// ============================================================================
const players = new Map();

const gameState = {
  timerStatus: 'idle', // 'idle' | 'running' | 'paused' | 'finished'
  remainingMs: getTrialDurationMs(),
  endTimestamp: null,
  tieBreakerMode: false,
  resetEpoch: 0
};

let leaderboardDirty = false;
let timerSyncTickCounter = 0;

// ----------------------------------------------------------------------------
// Event state on disk: a crash, a sleeping laptop or a closed launcher must not wipe
// the night's leaderboard or the clock. Written only when it changed, atomically.
// ----------------------------------------------------------------------------
const EVENT_STATE_FILE = process.env.EVENT_STATE_FILE || path.join(__dirname, 'event-state.json');
let lastSavedEventState = '';

function saveEventState() {
  const json = JSON.stringify({
    savedAt: Date.now(),
    gameState: {
      timerStatus: gameState.timerStatus,
      remainingMs: gameState.timerStatus === 'running' ? getRemainingMs() : gameState.remainingMs,
      endTimestamp: gameState.endTimestamp,
      tieBreakerMode: gameState.tieBreakerMode,
      resetEpoch: gameState.resetEpoch
    },
    players: [...players.values()].map((p) => ({ ...p, connected: false, activeRun: null, status: 'ready' }))
  });
  // the clock's own countdown changes remainingMs every save; compare without it
  const fingerprint = json.replace(/"savedAt":\d+,/, '').replace(/"remainingMs":\d+,/, '');
  if (fingerprint === lastSavedEventState) return;
  try {
    const tmp = `${EVENT_STATE_FILE}.tmp`;
    fs.writeFileSync(tmp, json, 'utf8');
    fs.renameSync(tmp, EVENT_STATE_FILE);
    lastSavedEventState = fingerprint;
  } catch (err) {
    console.warn('[state] could not save event state:', err.message);
  }
}

function loadEventState() {
  let data;
  try {
    data = JSON.parse(fs.readFileSync(EVENT_STATE_FILE, 'utf8'));
  } catch (_) {
    return;
  }
  if (!data || !Array.isArray(data.players)) return;
  for (const p of data.players) {
    if (!p || typeof p.id !== 'string' || !p.id) continue;
    ensurePlayerStageState(p);
    players.set(p.id, { ...p, connected: false, activeRun: null, status: 'ready' });
  }
  const g = data.gameState || {};
  if (['idle', 'running', 'paused', 'finished'].includes(g.timerStatus)) {
    gameState.timerStatus = g.timerStatus;
    gameState.remainingMs = toSafeNonNegInt(g.remainingMs, gameState.remainingMs);
    gameState.endTimestamp = g.timerStatus === 'running' && Number.isFinite(g.endTimestamp) ? g.endTimestamp : null;
    if (gameState.timerStatus === 'running' && gameState.endTimestamp === null) gameState.timerStatus = 'paused';
    gameState.tieBreakerMode = Boolean(g.tieBreakerMode);
    gameState.resetEpoch = toSafeNonNegInt(g.resetEpoch, 0);
  }
  console.log(`[state] restored ${players.size} players, clock ${gameState.timerStatus}`);
}

function sanitizeNickname(raw) {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u001F\u007F<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 20);
}

function sanitizePlayerId(raw) {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
}

function toSafeNonNegInt(val, fallback = 0) {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return Math.floor(n);
}

function clampStage(val) {
  const n = toSafeNonNegInt(val, 1);
  if (n < 1) return 1;
  if (n > 4) return 4;
  return n;
}

function getFirstEnabledStandardStage() {
  for (const s of [1, 2, 3]) {
    const cfg = gameConfig.songs && gameConfig.songs[String(s)];
    if (!cfg || cfg.enabled !== false) return s;
  }
  return 1;
}

function createEmptyStageScores() {
  return { 1: 0, 2: 0, 3: 0, 4: 0 };
}

function createInitialUnlockedStages() {
  const first = getFirstEnabledStandardStage();
  return gameState.tieBreakerMode ? [4] : [first];
}

function sumStageScores(stageBestScores) {
  if (!stageBestScores || typeof stageBestScores !== 'object') return 0;
  return (stageBestScores[1] || 0) + (stageBestScores[2] || 0) + (stageBestScores[3] || 0) + (stageBestScores[4] || 0);
}

function ensurePlayerStageState(player) {
  if (!player.stageBestScores || typeof player.stageBestScores !== 'object') {
    player.stageBestScores = createEmptyStageScores();
  }
  if (typeof player.overdriveBonus !== 'number' || !Number.isFinite(player.overdriveBonus) || player.overdriveBonus < 0) {
    player.overdriveBonus = 0;
  }
  if (!Array.isArray(player.unlockedStages) || player.unlockedStages.length === 0) {
    player.unlockedStages = createInitialUnlockedStages();
  }
}

function unlockPlayerStage(player, stage) {
  ensurePlayerStageState(player);
  const stg = clampStage(stage);
  if (!player.unlockedStages.includes(stg)) {
    player.unlockedStages.push(stg);
    player.unlockedStages.sort((a, b) => a - b);
  }
}

function getRemainingMs() {
  if (gameState.timerStatus === 'running' && gameState.endTimestamp !== null) {
    return Math.max(0, gameState.endTimestamp - Date.now());
  }
  return Math.max(0, gameState.remainingMs);
}

function serializeGameState() {
  return {
    timerStatus: gameState.timerStatus,
    remainingMs: getRemainingMs(),
    tieBreakerMode: gameState.tieBreakerMode,
    resetEpoch: gameState.resetEpoch,
    serverNow: Date.now()
  };
}

function getSortedRankings() {
  const list = Array.from(players.values());
  list.sort((a, b) => {
    if (b.bestScore !== a.bestScore) return b.bestScore - a.bestScore;
    if (b.bestCombo !== a.bestCombo) return b.bestCombo - a.bestCombo;
    if (b.bestStage !== a.bestStage) return b.bestStage - a.bestStage;
    return a.nickname.localeCompare(b.nickname);
  });
  return list;
}

let currentLeaderId = null;

// ============================================================================
// Live Baraj Arena State (Lightweight 60fps State-Synced Mirror for 7-12+ Phones)
// ============================================================================
const barajBoards = new Map();
let barajRoundId = 1;
let barajEliminationSeq = 0;

function hasBarajSpectators() {
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN && client.role === 'baraj') {
      return true;
    }
  }
  return false;
}

function broadcastBarajSpectatorState() {
  broadcastToRole('player', {
    type: 'baraj_spectator_state',
    active: hasBarajSpectators()
  });
}

function serializeBarajArena() {
  return {
    roundId: barajRoundId,
    boards: Array.from(barajBoards.values()).map((b) => ({
      playerId: b.playerId,
      nickname: b.nickname,
      team: b.team,
      stage: b.stage,
      songTime: b.songTime,
      speed: b.speed,
      lanes: b.lanes,
      score: b.score,
      combo: b.combo,
      maxCombo: b.maxCombo,
      lives: b.lives,
      progress: b.progress,
      status: b.status,
      seed: b.seed || 0,
      hitNotes: b.hitNotes,
      eliminatedAt: b.eliminatedAt,
      eliminationSeq: b.eliminationSeq,
      updatedAt: b.updatedAt
    }))
  };
}

function resetBarajArena() {
  barajBoards.clear();
  barajEliminationSeq = 0;
  barajRoundId += 1;
  broadcastToRole('baraj', {
    type: 'baraj_reset',
    roundId: barajRoundId
  });
}

function getOrCreateBarajBoard(player, stage, now) {
  let b = barajBoards.get(player.id);
  if (!b) {
    b = {
      playerId: player.id,
      nickname: player.nickname,
      team: player.team || '',
      stage: clampStage(stage),
      songTime: 0,
      speed: 1.0,
      lanes: 0,
      score: 0,
      combo: 0,
      maxCombo: 0,
      lives: 3,
      progress: 0,
      status: 'playing',
      seed: 0,
      hitNotes: [],
      eliminatedAt: null,
      eliminationSeq: 0,
      updatedAt: now
    };
    barajBoards.set(player.id, b);
  } else {
    b.nickname = player.nickname;
    b.team = player.team || '';
    b.updatedAt = now;
  }
  return b;
}

function countBarajAlive() {
  let alive = 0;
  let total = 0;
  for (const b of barajBoards.values()) {
    total += 1;
    if (b.status === 'playing' || b.status === 'paused' || b.status === 'cleared') alive += 1;
  }
  return { alive, total };
}

function broadcastHypeEvent(payload) {
  broadcastToRole('leaderboard', {
    type: 'hype_event',
    ...payload,
    timestamp: Date.now()
  });
}

function checkAndBroadcastNewLeader() {
  const sorted = getSortedRankings();
  if (sorted.length === 0) {
    currentLeaderId = null;
    return;
  }
  const top = sorted[0];
  if (top.bestScore > 0 && top.id !== currentLeaderId) {
    const hadPreviousLeader = currentLeaderId !== null;
    currentLeaderId = top.id;
    if (hadPreviousLeader || sorted.length >= 1) {
      broadcastHypeEvent({
        kind: 'new_leader',
        nickname: top.nickname,
        team: top.team || '',
        score: top.bestScore,
        combo: top.bestCombo
      });
    }
  }
}

function buildLeaderboardPayload() {
  const sorted = getSortedRankings();
  let connectedPlayers = 0;
  let activePlayers = 0;
  let totalRuns = 0;
  const teamMap = new Map();

  const rankings = sorted.map((p, idx) => {
    if (p.connected) connectedPlayers += 1;
    if (p.connected && p.status === 'playing') activePlayers += 1;
    totalRuns += p.runs;

    if (p.team) {
      const key = p.team.toLowerCase();
      let rec = teamMap.get(key);
      if (!rec) {
        rec = { team: p.team, totalScore: 0, bestScore: 0, members: 0, activeCount: 0 };
        teamMap.set(key, rec);
      }
      rec.totalScore += p.bestScore;
      if (p.bestScore > rec.bestScore) rec.bestScore = p.bestScore;
      rec.members += 1;
      if (p.connected && p.status === 'playing') rec.activeCount += 1;
    }

    ensurePlayerStageState(p);
    return {
      rank: idx + 1,
      id: p.id,
      nickname: p.nickname,
      team: p.team || '',
      bestScore: p.bestScore,
      stageBestScores: { ...p.stageBestScores },
      overdriveBonus: p.overdriveBonus || 0,
      unlockedStages: [...p.unlockedStages],
      bestStage: p.bestStage,
      bestCombo: p.bestCombo,
      currentScore: p.currentScore,
      currentStage: p.currentStage,
      currentCombo: p.currentCombo,
      status: p.status,
      runs: p.runs,
      connected: p.connected
    };
  });

  const teamRankings = Array.from(teamMap.values())
    .map((t) => ({
      ...t,
      avgScore: t.members > 0 ? Math.round(t.totalScore / t.members) : 0
    }))
    .sort((a, b) => {
      if (b.totalScore !== a.totalScore) return b.totalScore - a.totalScore;
      if (b.avgScore !== a.avgScore) return b.avgScore - a.avgScore;
      return a.team.localeCompare(b.team);
    })
    .map((t, idx) => ({ rank: idx + 1, ...t }));

  return {
    rankings,
    teamRankings,
    stats: {
      connectedPlayers,
      activePlayers,
      totalPlayers: sorted.length,
      totalRuns
    }
  };
}

// ============================================================================
// WebSocket Server (Low-overhead for ~150 simultaneous mobile clients)
// ============================================================================
const wss = new WebSocketServer({
  server,
  maxPayload: 16 * 1024,
  perMessageDeflate: false
});

function safeSend(ws, jsonString) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(jsonString);
  }
}

function broadcastToRole(role, payloadObj) {
  const msg = JSON.stringify(payloadObj);
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN && (role === 'all' || client.role === role)) {
      client.send(msg);
    }
  }
}

function broadcastGameState() {
  broadcastToRole('all', {
    type: 'game_state',
    gameState: serializeGameState()
  });
}

function broadcastConfigUpdate() {
  broadcastToRole('all', {
    type: 'config_update',
    config: getPublicConfig()
  });
}

function broadcastLeaderboardNow() {
  const payload = buildLeaderboardPayload();
  broadcastToRole('leaderboard', {
    type: 'leaderboard_update',
    rankings: payload.rankings,
    teamRankings: payload.teamRankings,
    stats: payload.stats
  });
  leaderboardDirty = false;
}

function executeHostCommand(cmd) {
  const action = cmd.action;
  if (action === 'start') {
    if (gameState.timerStatus === 'idle' || gameState.timerStatus === 'finished') {
      gameState.remainingMs = getTrialDurationMs();
    }
    if (gameState.timerStatus !== 'running') {
      gameState.timerStatus = 'running';
      gameState.endTimestamp = Date.now() + gameState.remainingMs;
      broadcastGameState();
    }
  } else if (action === 'pause') {
    if (gameState.timerStatus === 'running') {
      gameState.remainingMs = getRemainingMs();
      gameState.timerStatus = 'paused';
      gameState.endTimestamp = null;
      broadcastGameState();
    }
  } else if (action === 'reset_timer') {
    gameState.timerStatus = 'idle';
    gameState.remainingMs = getTrialDurationMs();
    gameState.endTimestamp = null;
    broadcastGameState();
  } else if (action === 'add_time') {
    const deltaMs = Math.round(clampNum(cmd.deltaSec, -600, 600, 30) * 1000);
    const current = getRemainingMs();
    const next = Math.max(0, Math.min(3600 * 1000, current + deltaMs));
    gameState.remainingMs = next;
    if (gameState.timerStatus === 'running') {
      gameState.endTimestamp = Date.now() + next;
    }
    if (next > 0 && gameState.timerStatus === 'finished') {
      gameState.timerStatus = 'paused';
      gameState.endTimestamp = null;
    }
    broadcastGameState();
  } else if (action === 'set_timer') {
    const secs = Math.round(clampNum(cmd.seconds, 10, 3600, gameConfig.trialDurationSec));
    gameState.remainingMs = secs * 1000;
    if (gameState.timerStatus === 'running') {
      gameState.endTimestamp = Date.now() + gameState.remainingMs;
    }
    broadcastGameState();
  } else if (action === 'toggle_tiebreaker') {
    gameState.tieBreakerMode = !gameState.tieBreakerMode;
    leaderboardDirty = true;
    broadcastGameState();
  } else if (action === 'baraj_sync_start') {
    gameState.tieBreakerMode = true;
    if (gameState.timerStatus === 'idle' || gameState.timerStatus === 'finished') {
      gameState.remainingMs = getTrialDurationMs();
    }
    if (gameState.timerStatus !== 'running') {
      gameState.timerStatus = 'running';
      gameState.endTimestamp = Date.now() + gameState.remainingMs;
    }
    resetBarajArena();
    leaderboardDirty = true;
    broadcastGameState();
    broadcastToRole('all', {
      type: 'baraj_sync_start',
      roundId: barajRoundId,
      stage: 4,
      serverNow: Date.now()
    });
  } else if (action === 'baraj_reset') {
    resetBarajArena();
  } else if (action === 'reset_leaderboard') {
    for (const [id, p] of players.entries()) {
      if (!p.connected) {
        players.delete(id);
      } else {
        p.bestScore = 0;
        p.stageBestScores = createEmptyStageScores();
        p.overdriveBonus = 0;
        p.unlockedStages = createInitialUnlockedStages();
        p.bestStage = gameState.tieBreakerMode ? 4 : getFirstEnabledStandardStage();
        p.bestCombo = 0;
        p.currentScore = 0;
        p.currentStage = gameState.tieBreakerMode ? 4 : getFirstEnabledStandardStage();
        p.currentCombo = 0;
        p.status = 'ready';
        p.runs = 0;
        p.activeRun = null;
      }
    }
    gameState.resetEpoch += 1;
    currentLeaderId = null;
    broadcastGameState();
    broadcastLeaderboardNow();
  } else if (action === 'kick_player') {
    const targetId = sanitizePlayerId(cmd.playerId);
    if (targetId && players.has(targetId)) {
      players.delete(targetId);
      for (const client of wss.clients) {
        if (client.role === 'player' && client.playerId === targetId) {
          safeSend(client, JSON.stringify({ type: 'kicked', message: 'Removed by Host.' }));
          client.close();
        }
      }
      broadcastLeaderboardNow();
    }
  } else if (action === 'announce') {
    const message = sanitizeText(cmd.message, 120, '');
    if (message) {
      broadcastToRole('all', {
        type: 'announcement',
        message,
        timestamp: Date.now()
      });
    }
  } else if (action === 'set_public_url') {
    const raw = typeof cmd.url === 'string' ? cmd.url.trim().replace(/\/+$/, '') : '';
    if (raw === '' || /^https?:\/\/[a-zA-Z0-9._:-]+$/i.test(raw)) {
      runtimePublicUrl = raw;
      const effectiveUrl = runtimePublicUrl || JOIN_URL;
      broadcastToRole('leaderboard', {
        type: 'join_url_update',
        joinUrl: effectiveUrl,
        isPublic: Boolean(runtimePublicUrl)
      });
    }
  }
  return { action, joinUrl: runtimePublicUrl || JOIN_URL };
}

function isPlayerStillConnected(playerId, excludeWs) {
  for (const client of wss.clients) {
    if (
      client !== excludeWs &&
      client.readyState === WebSocket.OPEN &&
      client.role === 'player' &&
      client.playerId === playerId
    ) {
      return true;
    }
  }
  return false;
}

function computePlayerRank(playerId) {
  const sorted = getSortedRankings();
  const idx = sorted.findIndex((p) => p.id === playerId);
  return {
    rank: idx === -1 ? sorted.length : idx + 1,
    totalPlayers: sorted.length
  };
}

// ============================================================================
// Authoritative Server-Side Scoring & Per-Connection Rate Limiting
// ============================================================================
function checkWsRateLimit(ws, bucket, maxCount, windowMs, now) {
  if (!ws.rateLimits) ws.rateLimits = {};
  let arr = ws.rateLimits[bucket];
  if (!arr) {
    arr = [];
    ws.rateLimits[bucket] = arr;
  }
  const cutoff = now - windowMs;
  while (arr.length > 0 && arr[0] < cutoff) {
    arr.shift();
  }
  if (arr.length >= maxCount) {
    return false;
  }
  arr.push(now);
  return true;
}

function canPlayerStartOfficialRun() {
  if (gameConfig.rules && gameConfig.rules.freePlayMode) return true;
  return gameState.timerStatus === 'running' && getRemainingMs() > 0;
}

function getComboMultiplier(comboVal) {
  if (comboVal >= 40) return 3;
  if (comboVal >= 20) return 2;
  return 1;
}

function applyRunScoreCeiling(activeRun, now) {
  const elapsedSec = Math.max(1, (now - activeRun.startedAt) / 1000);
  const maxPerNote = ((gameConfig.scoring.perfectPoints || 300) + (gameConfig.scoring.holdCompleteBonus || 150)) * 3 + 20 * (gameConfig.scoring.holdTickPoints || 25);
  // Defense-in-depth hard ceiling: even 15 notes/sec of max 3x hold tiles cannot exceed this
  const ceiling = Math.ceil((elapsedSec + 5) * 15 * maxPerNote);
  if (activeRun.score > ceiling) {
    activeRun.score = ceiling;
  }
}

function scoreHitBatch(player, events, now) {
  const run = player.activeRun;
  if (!run || !Array.isArray(events) || events.length === 0) return false;

  const scoring = gameConfig.scoring;
  const maxEvents = Math.min(events.length, 40);
  const elapsedStageSec = ((now - run.stageStartedAt) / 1000) * run.speedMultiplier;
  let mutated = false;

  const isOverdrive = run.speedMultiplier > 1.001;
  let overdriveDelta = 0;

  for (let i = 0; i < maxEvents; i += 1) {
    const ev = events[i];
    if (!ev || typeof ev !== 'object') continue;

    if (ev.kind === 'combo_break') {
      run.combo = 0;
      mutated = true;
      continue;
    }

    const noteIndex = Number(ev.noteIndex);
    if (!Number.isInteger(noteIndex) || noteIndex < 0 || noteIndex >= run.notes.length) {
      continue;
    }
    const note = run.notes[noteIndex];
    if (!note) continue;

    if (ev.kind === 'tap') {
      if (run.hitIndices.has(noteIndex)) continue; // Each note can only be tapped once per stage
      // Timing plausibility: cannot hit notes far in the future of the stage clock
      if (note.time > elapsedStageSec + 4.0) continue;

      let pts = 0;
      if (ev.tier === 'perfect') pts = scoring.perfectPoints;
      else if (ev.tier === 'aproape') pts = scoring.aproapePoints;
      else if (ev.tier === 'meh') pts = scoring.mehPoints;
      else continue;

      run.hitIndices.add(noteIndex);
      run.combo += 1;
      const mult = getComboMultiplier(run.combo);
      const awarded = pts * mult;
      run.score += awarded;
      run.stageScore += awarded;
      if (isOverdrive) overdriveDelta += awarded;
      if (run.combo > run.maxCombo) run.maxCombo = run.combo;
      run.totalHits += 1;
      if (run.combo >= 50 && run.combo % 50 === 0) {
        broadcastHypeEvent({
          kind: 'on_fire',
          nickname: player.nickname,
          team: player.team || '',
          combo: run.combo,
          score: run.score
        });
      }
      mutated = true;
    } else if (ev.kind === 'hold_complete') {
      const holdDur = Number(note.hold || 0);
      if (holdDur <= 0) continue;
      if (!run.hitIndices.has(noteIndex)) continue; // Must have tapped the hold head first
      if (run.holdCompleted.has(noteIndex)) continue; // Cannot complete the same hold twice

      const maxTicks = Math.min(20, Math.floor(holdDur / 0.12));
      const ticks = Math.min(maxTicks, toSafeNonNegInt(ev.ticks, 0));
      const tickPts = ticks * scoring.holdTickPoints;
      const fullBonus = scoring.holdCompleteBonus;
      const mult = getComboMultiplier(run.combo);
      const bonus = (ev.full ? fullBonus : Math.round(fullBonus * 0.67)) * mult;

      run.holdCompleted.add(noteIndex);
      run.score += tickPts + bonus;
      run.stageScore += tickPts + bonus;
      if (isOverdrive) overdriveDelta += tickPts + bonus;
      mutated = true;
    }
  }

  if (mutated) {
    applyRunScoreCeiling(run, now);
    if (run.stageScore > run.score) run.stageScore = run.score;
    ensurePlayerStageState(player);
    player.currentScore = run.stageScore;
    player.currentCombo = run.combo;
    player.currentStage = run.stage;
    player.status = 'playing';
    player.connected = true;
    player.lastSeen = now;

    if (isOverdrive) {
      player.overdriveBonus += overdriveDelta;
    } else if (run.stageScore > (player.stageBestScores[run.stage] || 0)) {
      player.stageBestScores[run.stage] = run.stageScore;
    }
    const newTotalBest = Math.max(player.bestScore, sumStageScores(player.stageBestScores) + player.overdriveBonus);
    let improvedBest = false;
    if (newTotalBest > player.bestScore) {
      player.bestScore = newTotalBest;
      improvedBest = true;
    }
    if (run.maxCombo > player.bestCombo) player.bestCombo = run.maxCombo;
    if (run.stage > player.bestStage) player.bestStage = run.stage;
    if (improvedBest) checkAndBroadcastNewLeader();
    leaderboardDirty = true;
  }
  return mutated;
}

wss.on('connection', (ws, req) => {
  ws.role = 'unknown';
  ws.playerId = null;
  ws.isAlive = true;
  ws.clientIp = getClientIp(req);
  ws.upgradeJoinUrl = resolveJoinUrlFromParts(
    req && req.headers ? req.headers['x-forwarded-proto'] : 'http',
    req && req.headers ? req.headers.host : ''
  );

  ws.on('pong', () => {
    ws.isAlive = true;
  });

  ws.on('message', (rawData) => {
    let msg;
    try {
      msg = JSON.parse(rawData.toString('utf8'));
    } catch (_) {
      return;
    }
    if (!msg || typeof msg !== 'object') return;

    const now = Date.now();

    switch (msg.type) {
      case 'join': {
        const nickname = sanitizeNickname(msg.nickname);
        if (!nickname) {
          safeSend(ws, JSON.stringify({ type: 'error', message: 'Nickname is required.' }));
          return;
        }
        const team = sanitizeText(msg.team, 14, '');

        let playerId = sanitizePlayerId(msg.playerId);
        if (!playerId) {
          playerId = `p_${now.toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
        }

        ws.role = 'player';
        ws.playerId = playerId;

        let player = players.get(playerId);
        if (player) {
          ensurePlayerStageState(player);
          player.nickname = nickname;
          player.team = team;
          player.connected = true;
          player.lastSeen = now;
        } else {
          const initialStage = gameState.tieBreakerMode ? 4 : getFirstEnabledStandardStage();
          player = {
            id: playerId,
            nickname,
            team,
            bestScore: 0,
            stageBestScores: createEmptyStageScores(),
            overdriveBonus: 0,
            unlockedStages: createInitialUnlockedStages(),
            bestStage: initialStage,
            bestCombo: 0,
            currentScore: 0,
            currentStage: initialStage,
            currentCombo: 0,
            status: 'ready',
            runs: 0,
            connected: true,
            lastSeen: now,
            activeRun: null
          };
          players.set(playerId, player);
        }

        leaderboardDirty = true;

        safeSend(ws, JSON.stringify({
          type: 'welcome',
          playerId: player.id,
          player: {
            id: player.id,
            nickname: player.nickname,
            team: player.team || '',
            bestScore: player.bestScore,
            stageBestScores: { ...player.stageBestScores },
            overdriveBonus: player.overdriveBonus || 0,
            unlockedStages: [...player.unlockedStages],
            bestStage: player.bestStage,
            bestCombo: player.bestCombo,
            runs: player.runs
          },
          gameState: serializeGameState(),
          config: getPublicConfig(),
          barajSpectators: hasBarajSpectators()
        }));
        break;
      }

      case 'run_start': {
        if (ws.role !== 'player' || !ws.playerId) return;
        const player = players.get(ws.playerId);
        if (!player) return;
        if (!checkWsRateLimit(ws, 'run_start', 6, 10000, now)) {
          safeSend(ws, JSON.stringify({ type: 'error', message: 'Too many run starts. Slow down.' }));
          return;
        }
        if (!canPlayerStartOfficialRun()) {
          safeSend(ws, JSON.stringify({ type: 'error', message: 'Session is not currently running.' }));
          return;
        }

        ensurePlayerStageState(player);
        const requestedStage = clampStage(msg.stage);
        const isFreePlay = Boolean(gameConfig.rules && gameConfig.rules.freePlayMode);
        let stage;
        if (gameState.tieBreakerMode && !isFreePlay) {
          stage = 4;
          unlockPlayerStage(player, 4);
        } else if (isFreePlay) {
          stage = requestedStage;
          unlockPlayerStage(player, stage);
        } else {
          // Tournament timed play: allow any already-unlocked stage; otherwise clamp to highest unlocked stage
          if (player.unlockedStages.includes(requestedStage)) {
            stage = requestedStage;
          } else {
            stage = player.unlockedStages[player.unlockedStages.length - 1] || getFirstEnabledStandardStage();
          }
        }
        const beatmap = getStageBeatmap(stage);
        if (!beatmap || !Array.isArray(beatmap.notes)) return;

        player.activeRun = {
          startedAt: now,
          stageStartedAt: now,
          stage,
          speedMultiplier: 1.0,
          notes: beatmap.notes,
          hitIndices: new Set(),
          holdCompleted: new Set(),
          score: 0,
          stageScore: 0,
          combo: 0,
          maxCombo: 0,
          totalHits: 0
        };
        player.currentScore = 0;
        player.currentCombo = 0;
        player.currentStage = stage;
        player.status = 'playing';
        player.connected = true;
        player.lastSeen = now;
        leaderboardDirty = true;
        break;
      }

      case 'stage_start': {
        if (ws.role !== 'player' || !ws.playerId) return;
        const player = players.get(ws.playerId);
        if (!player || !player.activeRun) return;
        if (!checkWsRateLimit(ws, 'stage_start', 10, 10000, now)) return;

        const prevStage = player.activeRun.stage;
        const nextStage = clampStage(msg.stage);
        const beatmap = getStageBeatmap(nextStage);
        if (!beatmap || !Array.isArray(beatmap.notes)) return;

        ensurePlayerStageState(player);
        // Persist previous stage best before advancing & unlock the newly reached stage
        if (player.activeRun.speedMultiplier <= 1.001 && player.activeRun.stageScore > (player.stageBestScores[prevStage] || 0)) {
          player.stageBestScores[prevStage] = player.activeRun.stageScore;
        }
        unlockPlayerStage(player, nextStage);
        const recomputedTotal = sumStageScores(player.stageBestScores) + (player.overdriveBonus || 0);
        if (recomputedTotal > player.bestScore) {
          player.bestScore = recomputedTotal;
          checkAndBroadcastNewLeader();
        }

        const speed = clampNum(msg.speedMultiplier, 1.0, 1.4, player.activeRun.speedMultiplier);
        player.activeRun.stage = nextStage;
        player.activeRun.stageStartedAt = now;
        player.activeRun.speedMultiplier = speed;
        player.activeRun.notes = beatmap.notes;
        player.activeRun.hitIndices = new Set();
        player.activeRun.holdCompleted = new Set();
        if (nextStage !== prevStage) {
          player.activeRun.stageScore = 0;
        }

        player.currentStage = nextStage;
        if (nextStage > player.bestStage) player.bestStage = nextStage;
        player.lastSeen = now;
        leaderboardDirty = true;
        break;
      }

      case 'hit_batch': {
        if (ws.role !== 'player' || !ws.playerId) return;
        const player = players.get(ws.playerId);
        if (!player || !player.activeRun) return;
        if (!checkWsRateLimit(ws, 'hit_batch', 15, 5000, now)) {
          return;
        }
        scoreHitBatch(player, msg.events, now);
        break;
      }

      case 'progress': {
        // Never trust client-reported score/combo/stage fields.
        // Kept as a lightweight presence keepalive only.
        if (ws.role !== 'player' || !ws.playerId) return;
        const player = players.get(ws.playerId);
        if (!player) return;
        player.connected = true;
        player.lastSeen = now;
        break;
      }

      case 'run_end': {
        if (ws.role !== 'player' || !ws.playerId) return;
        const player = players.get(ws.playerId);
        if (!player) return;
        if (!checkWsRateLimit(ws, 'run_end', 6, 10000, now)) {
          safeSend(ws, JSON.stringify({ type: 'error', message: 'Rate limit exceeded on run_end.' }));
          return;
        }

        // Process any final trailing hits attached to run_end before finalizing
        if (player.activeRun && Array.isArray(msg.finalHits) && msg.finalHits.length > 0) {
          scoreHitBatch(player, msg.finalHits, now);
        }

        // Authoritative score comes strictly from server-tracked activeRun (NEVER msg.score!)
        ensurePlayerStageState(player);
        const run = player.activeRun;
        const finalScore = run ? run.score : 0;
        const finalStageScore = run ? run.stageScore : 0;
        const finalMaxCombo = run ? run.maxCombo : 0;
        const finalStage = run ? run.stage : player.currentStage;
        const reason = typeof msg.reason === 'string' ? msg.reason : 'failed';

        // Save score at point of death/completion for this stage without ever downgrading other stages
        if (run && run.speedMultiplier <= 1.001 && finalStageScore > (player.stageBestScores[finalStage] || 0)) {
          player.stageBestScores[finalStage] = finalStageScore;
        }
        const totalBest = Math.max(player.bestScore, sumStageScores(player.stageBestScores) + (player.overdriveBonus || 0));
        if (totalBest > player.bestScore) {
          player.bestScore = totalBest;
          checkAndBroadcastNewLeader();
        }
        if (finalMaxCombo > player.bestCombo) {
          player.bestCombo = finalMaxCombo;
        }
        if (finalStage > player.bestStage) {
          player.bestStage = finalStage;
        }

        if (run) {
          player.runs += 1;
        }
        player.activeRun = null;
        player.currentScore = 0;
        player.currentCombo = 0;
        player.currentStage = finalStage;
        player.status = reason === 'completed' || reason === 'time_up' ? 'completed' : 'failed';
        player.connected = true;
        player.lastSeen = now;

        leaderboardDirty = true;

        const rankInfo = computePlayerRank(player.id);
        safeSend(ws, JSON.stringify({
          type: 'run_ack',
          runScore: finalScore,
          stageScore: finalStageScore,
          stage: finalStage,
          bestScore: player.bestScore,
          stageBestScores: { ...player.stageBestScores },
          overdriveBonus: player.overdriveBonus || 0,
          unlockedStages: [...player.unlockedStages],
          bestCombo: player.bestCombo,
          bestStage: player.bestStage,
          runs: player.runs,
          rank: rankInfo.rank,
          totalPlayers: rankInfo.totalPlayers
        }));
        break;
      }

      case 'join_leaderboard': {
        ws.role = 'leaderboard';
        const payload = buildLeaderboardPayload();
        safeSend(ws, JSON.stringify({
          type: 'leaderboard_welcome',
          info: {
            lanIp: LAN_IP,
            port: PORT,
            joinUrl: runtimePublicUrl || ws.upgradeJoinUrl || JOIN_URL,
            trialDurationMs: getTrialDurationMs()
          },
          gameState: serializeGameState(),
          config: getPublicConfig(),
          leaderboard: payload
        }));
        break;
      }

      case 'join_baraj': {
        ws.role = 'baraj';
        safeSend(ws, JSON.stringify({
          type: 'baraj_welcome',
          info: {
            lanIp: LAN_IP,
            port: PORT,
            joinUrl: runtimePublicUrl || ws.upgradeJoinUrl || JOIN_URL
          },
          gameState: serializeGameState(),
          config: getPublicConfig(),
          arena: serializeBarajArena()
        }));
        broadcastBarajSpectatorState();
        break;
      }

      case 'baraj_sync': {
        if (ws.role !== 'player' || !ws.playerId) return;
        if (!hasBarajSpectators() && !gameState.tieBreakerMode) return;
        if (!checkWsRateLimit(ws, 'baraj_sync', 20, 1000, now)) return;
        const player = players.get(ws.playerId);
        if (!player) return;

        const stage = clampStage(msg.stage);
        const board = getOrCreateBarajBoard(player, stage, now);
        board.stage = stage;
        board.songTime = clampNum(msg.songTime, -5, 600, board.songTime);
        board.speed = clampNum(msg.speed, 0.5, 2.0, 1.0);
        board.lanes = toSafeNonNegInt(msg.lanes, 0) & 0x0f;
        board.score = player.activeRun ? player.activeRun.stageScore : toSafeNonNegInt(msg.score, board.score);
        board.combo = player.activeRun ? player.activeRun.combo : toSafeNonNegInt(msg.combo, board.combo);
        if (board.combo > board.maxCombo) board.maxCombo = board.combo;
        board.lives = Math.min(3, toSafeNonNegInt(msg.lives, board.lives));
        board.progress = clampNum(msg.progress, 0, 1, board.progress);
        if (board.status !== 'eliminated') {
          board.status = 'playing';
        }

        broadcastToRole('baraj', {
          type: 'baraj_sync',
          roundId: barajRoundId,
          playerId: board.playerId,
          nickname: board.nickname,
          team: board.team,
          stage: board.stage,
          songTime: board.songTime,
          speed: board.speed,
          lanes: board.lanes,
          score: board.score,
          combo: board.combo,
          lives: board.lives,
          progress: board.progress,
          status: board.status
        });
        break;
      }

      case 'baraj_event': {
        if (ws.role !== 'player' || !ws.playerId) return;
        if (!hasBarajSpectators() && !gameState.tieBreakerMode) return;
        if (!checkWsRateLimit(ws, 'baraj_event', 45, 1000, now)) return;
        const player = players.get(ws.playerId);
        if (!player) return;

        const VALID_ACTIONS = new Set(['start', 'hit', 'hold_start', 'hold_end', 'miss', 'empty', 'life_lost', 'stage_clear', 'eliminated', 'pause', 'resume']);
        const action = typeof msg.action === 'string' && VALID_ACTIONS.has(msg.action) ? msg.action : '';
        if (!action) return;

        const stage = clampStage(msg.stage);
        const board = getOrCreateBarajBoard(player, stage, now);
        board.stage = stage;
        board.songTime = clampNum(msg.songTime, -5, 600, board.songTime);
        board.speed = clampNum(msg.speed, 0.5, 2.0, 1.0);
        const lane = Math.min(3, toSafeNonNegInt(msg.lane, 0));
        const noteIndex = Number.isInteger(msg.noteIndex) && msg.noteIndex >= 0 && msg.noteIndex < 2000 ? msg.noteIndex : -1;
        const tier = (msg.tier === 'perfect' || msg.tier === 'aproape' || msg.tier === 'meh') ? msg.tier : '';

        if (action === 'start') {
          board.seed = toSafeNonNegInt(msg.seed, 0) & 0x7fffffff;
          board.hitNotes = [];
          board.lives = 3;
          board.score = 0;
          board.combo = 0;
          board.progress = 0;
          board.status = 'playing';
          board.eliminatedAt = null;
          board.eliminationSeq = 0;
        } else if (action === 'hit' || action === 'hold_start') {
          if (noteIndex >= 0 && board.hitNotes.length < 400) {
            board.hitNotes.push(noteIndex);
          }
          board.status = 'playing';
        } else if (action === 'stage_clear') {
          board.status = 'cleared';
          board.progress = 1;
        } else if (action === 'pause') {
          if (board.status !== 'eliminated') {
            board.status = 'paused';
            board.lanes = 0;
          }
        } else if (action === 'resume') {
          if (board.status === 'paused') {
            board.status = 'playing';
          }
        } else if (action === 'eliminated') {
          if (board.status !== 'eliminated') {
            board.status = 'eliminated';
            board.lives = 0;
            board.eliminatedAt = now;
            barajEliminationSeq += 1;
            board.eliminationSeq = barajEliminationSeq;
          }
        }

        if (action !== 'start') {
          board.score = player.activeRun ? player.activeRun.stageScore : toSafeNonNegInt(msg.score, board.score);
          board.combo = player.activeRun ? player.activeRun.combo : toSafeNonNegInt(msg.combo, board.combo);
          if (board.combo > board.maxCombo) board.maxCombo = board.combo;
          if (action !== 'eliminated') {
            board.lives = Math.min(3, toSafeNonNegInt(msg.lives, board.lives));
          }
        }

        const counts = countBarajAlive();
        broadcastToRole('baraj', {
          type: 'baraj_event',
          roundId: barajRoundId,
          playerId: board.playerId,
          nickname: board.nickname,
          team: board.team,
          stage: board.stage,
          songTime: board.songTime,
          speed: board.speed,
          lane,
          action,
          tier,
          noteIndex,
          score: board.score,
          combo: board.combo,
          lives: board.lives,
          status: board.status,
          seed: board.seed || 0,
          eliminationSeq: board.eliminationSeq,
          aliveCount: counts.alive,
          totalCount: counts.total
        });
        break;
      }

      case 'host_auth': {
        if (isAuthRateLimited(ws.clientIp)) {
          safeSend(ws, JSON.stringify({
            type: 'host_auth_result',
            ok: false,
            error: 'Too many failed PIN attempts. Try again later.'
          }));
          return;
        }
        const ok = isHostAuthorized(msg.pin, msg.token);
        if (ok) clearAuthFailures(ws.clientIp);
        else recordAuthFailure(ws.clientIp);
        safeSend(ws, JSON.stringify({
          type: 'host_auth_result',
          ok
        }));
        break;
      }

      case 'host_cmd': {
        if (isAuthRateLimited(ws.clientIp)) {
          safeSend(ws, JSON.stringify({
            type: 'host_auth_result',
            ok: false,
            error: 'Too many failed PIN attempts. Try again later.'
          }));
          return;
        }
        if (!isHostAuthorized(msg.pin, msg.token)) {
          recordAuthFailure(ws.clientIp);
          safeSend(ws, JSON.stringify({
            type: 'host_auth_result',
            ok: false,
            error: 'Invalid host PIN.'
          }));
          return;
        }
        clearAuthFailures(ws.clientIp);
        executeHostCommand(msg);
        break;
      }

      default:
        break;
    }
  });

  ws.on('close', () => {
    if (ws.role === 'baraj') {
      broadcastBarajSpectatorState();
    } else if (ws.role === 'player' && ws.playerId) {
      const player = players.get(ws.playerId);
      if (player && !isPlayerStillConnected(ws.playerId, ws)) {
        player.connected = false;
        if (player.status === 'playing') {
          player.status = 'disconnected';
        }
        leaderboardDirty = true;
        const board = barajBoards.get(ws.playerId);
        if (board && board.status === 'playing') {
          board.status = 'disconnected';
          broadcastToRole('baraj', {
            type: 'baraj_sync',
            roundId: barajRoundId,
            playerId: board.playerId,
            nickname: board.nickname,
            team: board.team,
            stage: board.stage,
            songTime: board.songTime,
            speed: board.speed,
            lanes: 0,
            score: board.score,
            combo: board.combo,
            lives: board.lives,
            progress: board.progress,
            status: 'disconnected'
          });
        }
      }
    }
  });

  ws.on('error', () => {
    // Ignore socket errors gracefully to protect the event loop
  });
});

// ============================================================================
// Periodic Intervals (Throttled Broadcast, Timer Sync, Heartbeat)
// ============================================================================
const leaderboardInterval = setInterval(() => {
  if (leaderboardDirty) {
    broadcastLeaderboardNow();
  }
}, LEADERBOARD_BROADCAST_MS);

const timerInterval = setInterval(() => {
  if (gameState.timerStatus === 'running') {
    const remaining = getRemainingMs();
    if (remaining <= 0) {
      gameState.timerStatus = 'finished';
      gameState.remainingMs = 0;
      gameState.endTimestamp = null;
      broadcastGameState();
      broadcastLeaderboardNow();
      return;
    }

    timerSyncTickCounter += 1;
    const syncPayload = {
      type: 'timer_sync',
      gameState: serializeGameState()
    };

    if (timerSyncTickCounter % 5 === 0) {
      broadcastToRole('all', syncPayload);
    } else {
      broadcastToRole('leaderboard', syncPayload);
    }
  }
}, 1000);

const heartbeatInterval = setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.isAlive === false) {
      ws.terminate();
      continue;
    }
    ws.isAlive = false;
    ws.ping();
  }
}, HEARTBEAT_INTERVAL_MS);

wss.on('close', () => {
  clearInterval(leaderboardInterval);
  clearInterval(timerInterval);
  clearInterval(heartbeatInterval);
});

// ============================================================================
// Server Startup
// ============================================================================
loadEventState();
setInterval(saveEventState, 2000);
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => { saveEventState(); process.exit(0); });
}

server.listen(PORT, '0.0.0.0', () => {
  const effectiveUrl = runtimePublicUrl || JOIN_URL;
  console.log('');
  console.log('==============================================================');
  console.log(`  ${gameConfig.eventTitle} — Offline Rhythm Server Ready`);
  console.log('==============================================================');
  console.log(`  Mobile Join URL       : ${effectiveUrl}`);
  console.log(`  Host Leaderboard      : ${runtimePublicUrl ? `${runtimePublicUrl}/leaderboard` : `http://localhost:${PORT}/leaderboard`}`);
  console.log(`  Control Tower         : ${runtimePublicUrl ? `${runtimePublicUrl}/control` : `http://localhost:${PORT}/control`}`);
  console.log(`  Host PIN              : ${getHostPin()}${GENERATED_PROD_PIN ? ' (auto-generated for production)' : ''}`);
  console.log('==============================================================');
  console.log('');
});

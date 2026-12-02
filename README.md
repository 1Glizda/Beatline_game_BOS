# BeatLine Party — Offline Local Multiplayer Rhythm Game

100% offline-ready 4-lane rhythm party game designed to run on a MacBook Air M1 (8GB RAM) and serve ~150 simultaneous mobile browser clients over local Wi-Fi, with a live TV/projector leaderboard.

## Quick Start (macOS)

```bash
cd /Users/bobo/Downloads/TeamBuildingGame_BOS
npm install
node server.js
```

On startup, the server prints:
- **Mobile Join URL**: `http://<LAN_IP>:3000` (encoded into the offline QR code on `/leaderboard`)
- **Host Leaderboard**: `http://localhost:3000/leaderboard`
- **Host PIN**: `1234` (override with `HOST_PIN=9999 node server.js`)

## macOS Party Hosting Checklist (150 Players)

1. **Prevent Sleep:** Open a second terminal tab and run `caffeinate -dimsu` so the MacBook does not sleep or throttle Wi-Fi mid-session.
2. **Router & Wi-Fi:** Connect the MacBook via Ethernet to the local Wi-Fi router if available (or ensure AP/Client Isolation is **disabled** so phones can reach the MacBook's LAN IP).
3. **macOS Firewall:** If the macOS Application Firewall is enabled (`System Settings -> Network -> Firewall`), allow incoming connections for `node` when prompted (or temporarily disable it for the event).
4. **File Descriptor Limit (optional for >150 sockets):** Run `ulimit -n 4096` before `node server.js`.
5. **Projector View:** Open `http://localhost:3000/leaderboard` in Safari or Chrome and click **Host Controls -> Fullscreen**.

## Environment Variables

- `PORT` — HTTP/WebSocket port (default: `3000`)
- `HOST_PIN` — Host control bar PIN (default: `1234`)

## Custom Audio (`.mp3` / `.ogg`) & Overlay GIFs (`.gif`)

The game includes a full Web Audio API polyphonic synth + animated SVG overlays so it works immediately with zero external assets. To drop in custom files without changing any code:

### Custom Audio (`public/assets/audio/`)
Place `.mp3` or `.ogg` files matching these base names (automatically detected via `/api/assets`):
- **Songs:**
  - `song1_children.mp3` (Stage 1 — Robert Miles - Children)
  - `song2_billie_jean.mp3` (Stage 2 — Michael Jackson - Billie Jean)
  - `song3_avy_2009.mp3` (Stage 3 — Avy - Instrumentala Criminala 2009)
  - `song4_megalovania.mp3` (Stage 4 — Megalovania / Baraj)
- **SFX:**
  - `perfect.mp3`, `aproape.mp3`, `meh.mp3`
  - `combo15.mp3`, `combo30.mp3`, `combo50.mp3`
  - `song_clear.mp3`, `fail.mp3`

### Custom GIFs (`public/assets/gifs/`)
Place `.gif` (or `.webp`/`.png`) files matching these base names to override the built-in animated `.svg` placeholders:
- `combo15.gif`
- `combo30.gif`
- `combo50.gif`
- `song_clear.gif`
- `fail.gif`

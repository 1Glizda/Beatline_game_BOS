# Hosting BeatLine Party Over the Public Internet (HTTPS + WSS)

Because all player scores and the 5-minute countdown live in memory inside a single Node.js process, deploy to a **single-instance host** that supports persistent WebSockets (`wss://`).

---

## Option 1 — Fastest & Free (30 Seconds): Cloudflare Tunnel on Your MacBook

Best if you want to keep using **`BeatLine Control Tower.app`** locally while letting anyone join over 4G/5G/public internet via an instant `https://*.trycloudflare.com` URL.

```bash
# 1. Install cloudflared once
brew install cloudflared

# 2. Start the server (or double-click BeatLine Control Tower.app)
cd /Users/bobo/Downloads/TeamBuildingGame_BOS
HOST_PIN=849201 node server.js

# 3. In a second terminal tab, expose port 3000 over HTTPS/WSS
cloudflared tunnel --url http://localhost:3000
```

Copy the printed `https://xxxx.trycloudflare.com` URL and open:
- **Projector Leaderboard:** `https://xxxx.trycloudflare.com/leaderboard` (the QR code auto-updates to the public HTTPS URL!)
- **Control Tower:** `https://xxxx.trycloudflare.com/control` (unlock with your `HOST_PIN`)

---

## Option 2 — Dedicated Cloud Host: Fly.io (Recommended for Events)

Includes a ready-to-use `fly.toml` configured with `auto_stop_machines = "off"`, `min_machines_running = 1`, `force_https = true`, `512MB RAM`, and up to 500 concurrent WebSocket connections.

```bash
# 1. Install Fly CLI & log in
brew install flyctl
fly auth login

# 2. Launch (creates the app using fly.toml + Dockerfile; choose a unique app name if taken)
cd /Users/bobo/Downloads/TeamBuildingGame_BOS
fly launch --no-deploy

# 3. Set your production Host PIN and Public URL
fly secrets set HOST_PIN=849201 PUBLIC_URL=https://<your-app-name>.fly.dev

# 4. Deploy!
fly deploy
```

---

## Option 3 — Dedicated Cloud Host: Render (1-Click Blueprint)

1. Push `/Users/bobo/Downloads/TeamBuildingGame_BOS` to a GitHub repository.
2. In the Render dashboard, click **New → Blueprint** and select your repo (`render.yaml` is detected automatically).
3. Enter your `HOST_PIN` (and `PUBLIC_URL`, e.g. `https://beatline-party.onrender.com`) when prompted.
4. Deploy — Render automatically provides HTTPS + WSS and monitors `/healthz`.

---

## Verification Checklist After Deploying

Replace `BASE_URL` with your deployed HTTPS URL (e.g. `https://beatline-party.fly.dev`):

```bash
BASE_URL="https://beatline-party.fly.dev"

# Health check & public join URL
curl -s "$BASE_URL/healthz" && echo ""
curl -s "$BASE_URL/api/info" && echo ""

# Verify 24h media caching header on MP3 assets
curl -sI "$BASE_URL/assets/audio/song1_children.mp3" | grep -i cache-control

# Verify /leaderboard and /control load
curl -s -o /dev/null -w "leaderboard=%{http_code}\n" "$BASE_URL/leaderboard"
curl -s -o /dev/null -w "control=%{http_code}\n" "$BASE_URL/control"
```

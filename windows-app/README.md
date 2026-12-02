# BeatLine Control Tower — Windows App

Zero-install native Windows WPF Control Tower launcher for Windows 10 & Windows 11.

## Prerequisites on Windows
1. **Node.js v20+** installed (`https://nodejs.org`) and `npm install` run once in the project folder.
2. *(Optional, for 1-click **Go Live (Web)** internet hosting)*: Install Cloudflare Tunnel once in PowerShell:
   ```powershell
   winget install --id Cloudflare.cloudflared
   ```

## How to Launch
Double-click **`BeatLine Control Tower (Windows).bat`** in the root folder.

### Features
- **Auto-starts `node server.js`** with an automatic per-launch Control Tower auth token.
- **Opens the Control Tower UI** in a clean chromeless Edge desktop app window (where you can edit scoring, speed, sudden-death rules, songs, broadcast announcements, and moderate players).
- **Go Live (Web):** Starts a free instant `https://*.trycloudflare.com` HTTPS/WSS tunnel and automatically switches the live projector & Control Tower QR codes to the public internet link.
- **Keep Awake:** Uses Windows native `SetThreadExecutionState` to prevent PC sleep/screen lock during your event.
- **Clean Shutdown:** Closing the Control Tower window automatically stops `node`, `cloudflared`, and sleep prevention.

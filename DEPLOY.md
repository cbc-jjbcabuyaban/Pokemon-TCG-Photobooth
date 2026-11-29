# Deploying PokéBooth to Render

PokéBooth is not a static site. The screens are static files, but `server.ts` must run
continuously. It holds a live connection to every screen for sync, keeps the latest
card state in memory, and saves photos, printed cards and templates to disk. So it
deploys as one Render **Web Service** with a **persistent disk**.

## First deploy

1. In Render: **New + → Blueprint**, pick this repo and the branch to deploy.
2. Render reads `render.yaml` and creates:
   - the `pokebooth` web service (Starter plan, 1 instance)
   - a 1 GB disk mounted at `/var/data`, where `DATA_DIR` points
3. Confirm. The first build runs `npm ci && npm run build`, then `npm start`.
4. Open `https://<service>.onrender.com/` (operator) and `/display` (guest screen).

## What the settings do

| Setting | Value | Why |
|---|---|---|
| Plan | Starter (paid) | Disks need a paid instance; free instances sleep after 15 min idle |
| Instances | 1 | Sync state and photos live in one instance; more would split them |
| `DATA_DIR` | `/var/data` | Photos, printed cards and templates survive restarts and deploys |
| `NODE_ENV` | `production` | Serves the built screens from `dist/` |
| Health check | `/api/health` | Render restarts the service if this stops answering |

## Running locally

```bash
npm install          # .npmrc sets legacy-peer-deps, no flag needed
npm run dev          # http://localhost:3000 (PORT in .env to change)
```

To save event photos on another drive, set `DATA_DIR` in `.env` (see `.env.example`).

## Before using it at a real event

- **No login.** Anyone with the URL can open the operator screen and list or download
  every guest photo (`/api/photos/list`). Add access protection before sharing the link.
- **Internet at the venue.** Every photo goes phone or PC → Render → screens. Slow venue
  Wi-Fi means slow captures.
- **Cameras need HTTPS.** Render provides it. Allow camera access in the browser on
  the device that shows `/display`.
- **One operator and one guest screen.** Extra open screens each run a countdown and
  take their own photo.
- **Still loaded from the internet:** Google Fonts, the MediaPipe background-removal
  model, and Pokémon sprite images.
- **Artwork licensing:** the frames, sprites and default card art include Pokémon and
  fan-made artwork. Check commercial-use rights before running paid events.

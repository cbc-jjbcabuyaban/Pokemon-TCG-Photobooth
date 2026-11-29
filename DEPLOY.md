# Deploying PokéBooth

PokéBooth is not a static site. The screens are static files, but `server.ts` must run
continuously. It holds a live connection to every screen for sync, keeps the latest
card state in memory, and saves photos, printed cards and templates to disk.

There are two free ways to run it:

| | Render (free plan) | Your PC (local) |
|---|---|---|
| Cost | $0 | $0 |
| Address | `https://<name>.onrender.com`, with HTTPS | `http://localhost:3000` on the PC |
| Needs internet | Yes, for every photo | No |
| Photos and printed cards | **Wiped** on restart, redeploy or sleep | Kept, in any folder or drive (`DATA_DIR`) |
| Best for | Demos and showing the team | Real events |

## Render, free plan

1. Sign up at render.com with GitHub and give Render access to this repository.
2. **New + → Blueprint**, pick this repo and the `feature/Daryll-Own-Revision` branch.
3. Render reads `render.yaml`: one `pokebooth` web service on the **Free** plan. Click **Apply**.
4. Wait for the **Logs** tab to show `[PokéBooth Server] Live on ...` (the first build takes a few minutes).
5. Open `https://<name>.onrender.com/` (operator) and `/display` (guest screen, allow the camera).

Render redeploys automatically on every push to that branch.

**Free-plan rules for using it**

- Photos and printed cards on the server disappear when the service restarts, redeploys
  or sleeps. During an event, press **Save PNG** or print each card right away.
- The service sleeps after 15 minutes without visitors, and the first visit after that
  takes about a minute. An open operator screen keeps it awake.
- Uploaded custom templates are lost too. The three built-in layouts are part of the code
  and always there.

To upgrade later, set `plan: starter` and add the disk shown in the comments in `render.yaml`.

## Your PC (local)

```bash
npm install
npm run dev          # http://localhost:3000; set PORT in .env to change it
```

To keep event photos on another drive, set `DATA_DIR` in `.env` (see `.env.example`).

## Device setup at an event

| Device | Opens | Camera button (display top bar) |
|---|---|---|
| Laptop | `/` (operator) | — |
| Phone that takes the photos | `/display` | **BACK** or **FRONT** |
| Tablet or TV that only shows | `/display` | **CAM OFF** (mirror) |

Shortcut links: `/display?camera=back`, `/display?camera=front`, `/display?camera=off`.

- A **CAM OFF** screen never takes photos. It shows the camera screen's live picture,
  sent directly between the devices (WebRTC). Its SNAP PHOTO button works as a remote shutter.
- If the Wi-Fi blocks devices from talking to each other (common on hotel and venue
  guest Wi-Fi), the mirror switches after about 10 s to a slower backup picture through
  the server, at about 3 frames a second. Your own hotspot or router gives the smooth
  direct picture.
- Open everything through the HTTPS address. Phones only allow the camera on HTTPS.

## Before using it at a real event

- **No login.** Anyone with the URL can open the operator screen and list or download
  every guest photo (`/api/photos/list`). Keep the Render URL private until access
  protection is added.
- **Cameras need HTTPS or localhost.** Render provides HTTPS. Allow camera access on the
  device showing `/display`.
- **One operator and one guest screen.** Extra open screens each run a countdown and take
  their own photo.
- **Still loaded from the internet:** Google Fonts, the MediaPipe background-removal model,
  and Pokémon sprite images.
- **Artwork licensing:** the frames, sprites and default card art include Pokémon and
  fan-made artwork. Check commercial-use rights before running paid events.

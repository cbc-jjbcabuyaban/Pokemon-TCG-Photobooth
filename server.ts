/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import 'dotenv/config'; // optional local overrides from .env (see .env.example)
import express from 'express';
import type { Request, Response } from 'express';
import path from 'path';
import fs from 'fs';
import os from 'os';
import https from 'https';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';
import chokidar from 'chokidar';
import QRCode from 'qrcode';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;
const HTTPS_PORT = process.env.HTTPS_PORT ? parseInt(process.env.HTTPS_PORT, 10) : 3443;
let activeHttpsUrl: string | null = null;

// Behind a hosting proxy (Render), trust X-Forwarded-* so req.protocol is https
// and QR download links point at the public https address.
app.set('trust proxy', 1);

// Increase payload limits for 300 DPI high-res canvas data URLs
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));

// Folders. DATA_DIR puts guest photos, printed cards and custom templates somewhere
// other than the app folder: a persistent disk on Render (e.g. /var/data), or any
// local folder or drive (e.g. D:/PokeBooth). Defaults to the app folder.
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : __dirname;
const INCOMING_DIR = path.resolve(DATA_DIR, 'incoming_photos');
const RENDERED_DIR = path.resolve(DATA_DIR, 'rendered_cards');
const TEMPLATES_DIR = path.resolve(DATA_DIR, 'templates');
const TEMPLATES_OVERLAYS_DIR = path.resolve(TEMPLATES_DIR, 'overlays');
const WIFI_CONFIG_PATH = path.resolve(DATA_DIR, 'wifi_config.json');
const CERTS_DIR = path.resolve(DATA_DIR, 'certs');

interface WifiConfig {
  ssid: string;
  password: string;
  security: 'WPA' | 'WEP' | 'nopass';
}

/** Detects the best local LAN IPv4 address so phones on the same Wi-Fi/hotspot can reach this server. */
function getLocalLanIp(): string | null {
  try {
    const nets = os.networkInterfaces();
    const candidates: Array<{ name: string; address: string }> = [];
    for (const [name, addrs] of Object.entries(nets)) {
      if (!addrs) continue;
      for (const info of addrs) {
        if (info.family === 'IPv4' && !info.internal) {
          candidates.push({ name, address: info.address });
        }
      }
    }
    if (candidates.length === 0) return null;
    // Prefer standard private LAN addresses (192.168.x.x, 10.x.x.x, 172.16-31.x.x)
    const privateNet = candidates.find(
      (c) =>
        c.address.startsWith('192.168.') ||
        c.address.startsWith('10.') ||
        /^172\.(1[6-9]|2\d|3[0-1])\./.test(c.address)
    );
    return (privateNet || candidates[0]).address;
  } catch {
    return null;
  }
}

function readWifiConfig(): WifiConfig {
  try {
    if (fs.existsSync(WIFI_CONFIG_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(WIFI_CONFIG_PATH, 'utf-8'));
      const ssid = typeof parsed.ssid === 'string' ? parsed.ssid.trim() : '';
      const password = typeof parsed.password === 'string' ? parsed.password : '';
      const security: WifiConfig['security'] =
        parsed.security === 'WEP' || parsed.security === 'nopass' ? parsed.security : password ? 'WPA' : 'nopass';
      return { ssid, password, security };
    }
  } catch {}
  const envSsid = (process.env.WIFI_SSID || '').trim();
  const envPass = process.env.WIFI_PASSWORD || '';
  return {
    ssid: envSsid,
    password: envPass,
    security: envPass ? 'WPA' : 'nopass'
  };
}

function escapeWifiField(val: string): string {
  return val.replace(/([\\;,:"])/g, '\\$1');
}

function resolvePublicBaseUrl(req: Request): { baseUrl: string; lanIp: string | null } {
  const lanIp = getLocalLanIp();
  const reqHost = req.get('host') || `localhost:${PORT}`;
  const isLoopback = /^localhost(:\d+)?$/i.test(reqHost) || /^127\.0\.0\.1(:\d+)?$/.test(reqHost);
  const isLocalHttps = Boolean(lanIp && reqHost === `${lanIp}:${HTTPS_PORT}`);
  // Always serve guest card download QRs over local HTTP when running locally so guest phones
  // never hit a self-signed certificate warning when scanning to download their card.
  if ((isLoopback || isLocalHttps) && lanIp) {
    return { baseUrl: `http://${lanIp}:${PORT}`, lanIp };
  }
  return { baseUrl: `${req.protocol}://${reqHost}`, lanIp };
}

/**
 * Generates (and caches) a self-signed TLS cert with SANs for localhost + the current LAN IP
 * so phones/tablets on local Wi-Fi can open https://<lanIp>:3443/display and use their camera.
 */
function ensureLocalHttpsCert(lanIp: string | null): { key: Buffer; cert: Buffer } | null {
  try {
    if (!fs.existsSync(CERTS_DIR)) {
      fs.mkdirSync(CERTS_DIR, { recursive: true });
    }
    const keyPath = path.join(CERTS_DIR, 'local-key.pem');
    const certPath = path.join(CERTS_DIR, 'local-cert.pem');
    const ipStampPath = path.join(CERTS_DIR, 'local-cert.ip');
    const expectedStamp = lanIp || 'localhost';

    const cachedStamp = fs.existsSync(ipStampPath) ? fs.readFileSync(ipStampPath, 'utf-8').trim() : '';
    if (fs.existsSync(keyPath) && fs.existsSync(certPath) && cachedStamp === expectedStamp) {
      return {
        key: fs.readFileSync(keyPath),
        cert: fs.readFileSync(certPath)
      };
    }

    const sanEntries = ['DNS:localhost', 'IP:127.0.0.1'];
    if (lanIp) sanEntries.push(`IP:${lanIp}`);

    const cfgPath = path.join(CERTS_DIR, 'openssl.cnf');
    const cfg = [
      '[req]',
      'default_bits = 2048',
      'prompt = no',
      'default_md = sha256',
      'x509_extensions = v3_req',
      'distinguished_name = dn',
      '[dn]',
      'CN = PokeBooth Local',
      '[v3_req]',
      'basicConstraints = CA:FALSE',
      'keyUsage = digitalSignature, keyEncipherment',
      'extendedKeyUsage = serverAuth',
      `subjectAltName = ${sanEntries.join(',')}`
    ].join('\n');
    fs.writeFileSync(cfgPath, cfg, 'utf-8');

    execFileSync(
      'openssl',
      [
        'req',
        '-x509',
        '-newkey',
        'rsa:2048',
        '-sha256',
        '-days',
        '365',
        '-nodes',
        '-keyout',
        keyPath,
        '-out',
        certPath,
        '-config',
        cfgPath,
        '-extensions',
        'v3_req'
      ],
      { stdio: 'ignore' }
    );
    fs.writeFileSync(ipStampPath, expectedStamp, 'utf-8');

    return {
      key: fs.readFileSync(keyPath),
      cert: fs.readFileSync(certPath)
    };
  } catch (err) {
    console.warn('[PokéBooth Server] Could not create local HTTPS cert (openssl unavailable):', err);
    return null;
  }
}

if (!fs.existsSync(INCOMING_DIR)) {
  fs.mkdirSync(INCOMING_DIR, { recursive: true });
}
if (!fs.existsSync(RENDERED_DIR)) {
  fs.mkdirSync(RENDERED_DIR, { recursive: true });
}
if (!fs.existsSync(TEMPLATES_DIR)) {
  fs.mkdirSync(TEMPLATES_DIR, { recursive: true });
}
if (!fs.existsSync(TEMPLATES_OVERLAYS_DIR)) {
  fs.mkdirSync(TEMPLATES_OVERLAYS_DIR, { recursive: true });
}

// Explicit handler for incoming photos with proper URI decoding and MIME types
app.get('/incoming_photos/:filename', (req: Request, res: Response, next) => {
  try {
    const safeFilename = path.basename(decodeURIComponent(req.params.filename));
    const targetPath = path.join(INCOMING_DIR, safeFilename);

    if (fs.existsSync(targetPath)) {
      const ext = path.extname(safeFilename).toLowerCase();
      if (ext === '.svg') {
        res.setHeader('Content-Type', 'image/svg+xml');
      } else if (ext === '.png') {
        res.setHeader('Content-Type', 'image/png');
      } else if (ext === '.jpg' || ext === '.jpeg') {
        res.setHeader('Content-Type', 'image/jpeg');
      } else if (ext === '.webp') {
        res.setHeader('Content-Type', 'image/webp');
      }
      return res.sendFile(targetPath);
    }
  } catch (err) {
    console.error('Error serving incoming photo:', err);
  }
  next();
});

// Serve static photo, card, and template overlay files
app.use('/incoming_photos', express.static(INCOMING_DIR));
app.use('/rendered_cards', express.static(RENDERED_DIR));
app.use('/templates/overlays', express.static(TEMPLATES_OVERLAYS_DIR));

// Helper to escape XML characters in generated SVGs
function escapeXml(unsafe: string): string {
  return unsafe.replace(/[<>&'"]/g, (c) => {
    switch (c) {
      case '<': return '&lt;';
      case '>': return '&gt;';
      case '&': return '&amp;';
      case '\'': return '&apos;';
      case '"': return '&quot;';
      default: return c;
    }
  });
}

// Maintain latest photo tracking
interface PhotoEntry {
  filename: string;
  url: string;
  timestamp: number;
  size: number;
}

let latestPhoto: PhotoEntry | null = null;
const sseClients: Response[] = [];

function notifyClients(photo: PhotoEntry) {
  for (const client of sseClients) {
    client.write(`data: ${JSON.stringify(photo)}\n\n`);
  }
}

// Helper to find newest image in incoming_photos
function scanLatestPhoto(): PhotoEntry | null {
  try {
    const files = fs.readdirSync(INCOMING_DIR).filter((f) => {
      const ext = path.extname(f).toLowerCase();
      return ['.jpg', '.jpeg', '.png', '.webp', '.bmp', '.svg'].includes(ext);
    });

    if (files.length === 0) return null;

    let newest: { file: string; mtime: number; size: number } | null = null;
    for (const file of files) {
      const fullPath = path.join(INCOMING_DIR, file);
      const stat = fs.statSync(fullPath);
      if (!newest || stat.mtimeMs > newest.mtime) {
        newest = { file, mtime: stat.mtimeMs, size: stat.size };
      }
    }

    if (!newest) return null;
    return {
      filename: newest.file,
      url: `/incoming_photos/${encodeURIComponent(newest.file)}`,
      timestamp: newest.mtime,
      size: newest.size
    };
  } catch (err) {
    console.error('Error scanning incoming photos:', err);
    return null;
  }
}

// Initialize latest photo
latestPhoto = scanLatestPhoto();

// Set up chokidar watcher on INCOMING_DIR
const watcher = chokidar.watch(INCOMING_DIR, {
  ignored: /(^|[\/\\])\../, // ignore dotfiles
  persistent: true,
  ignoreInitial: false,
  awaitWriteFinish: {
    stabilityThreshold: 400,
    pollInterval: 100
  }
});

watcher.on('add', (filePath) => {
  const filename = path.basename(filePath);
  const ext = path.extname(filename).toLowerCase();
  if (['.jpg', '.jpeg', '.png', '.webp', '.bmp', '.svg'].includes(ext)) {
    try {
      const stat = fs.statSync(filePath);
      const photo: PhotoEntry = {
        filename,
        url: `/incoming_photos/${encodeURIComponent(filename)}`,
        timestamp: stat.mtimeMs,
        size: stat.size
      };
      latestPhoto = photo;
      notifyClients(photo);
    } catch {
      // File might still be in flux
    }
  }
});

// Seed sample photos if incoming_photos is empty
function seedSamplePhotos() {
  const existing = fs.readdirSync(INCOMING_DIR);
  if (existing.length === 0) {
    const samplePath = path.join(INCOMING_DIR, 'sample_guest_pikachu_fan.svg');
    const sampleSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900" viewBox="0 0 1200 900">
      <defs>
        <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#312e81"/>
          <stop offset="50%" stop-color="#4c1d95"/>
          <stop offset="100%" stop-color="#831843"/>
        </linearGradient>
      </defs>
      <rect width="1200" height="900" fill="url(#bg)"/>
      <circle cx="600" cy="380" r="180" fill="#facc15" opacity="0.9"/>
      <circle cx="530" cy="350" r="24" fill="#0f172a"/>
      <circle cx="670" cy="350" r="24" fill="#0f172a"/>
      <circle cx="480" cy="410" r="32" fill="#ef4444"/>
      <circle cx="720" cy="410" r="32" fill="#ef4444"/>
      <path d="M 560 420 Q 600 460 640 420" stroke="#0f172a" stroke-width="8" fill="none" stroke-linecap="round"/>
      <path d="M 440 240 L 360 80 L 460 180 Z" fill="#facc15"/>
      <path d="M 760 240 L 840 80 L 740 180 Z" fill="#facc15"/>
      <rect x="300" y="620" width="600" height="180" rx="20" fill="rgba(0,0,0,0.5)"/>
      <text x="600" y="680" font-family="sans-serif" font-size="36" font-weight="bold" fill="#ffffff" text-anchor="middle">DSLR TETHER SIMULATION</text>
      <text x="600" y="730" font-family="sans-serif" font-size="22" fill="#e2e8f0" text-anchor="middle">Sarah &amp; David Wedding Guest • Camera 1</text>
      <text x="600" y="770" font-family="sans-serif" font-size="18" fill="#a78bfa" text-anchor="middle">ISO 400 • 50mm f/1.8 • 1/160s</text>
    </svg>`;
    fs.writeFileSync(samplePath, sampleSvg);
    latestPhoto = {
      filename: 'sample_guest_pikachu_fan.svg',
      url: '/incoming_photos/sample_guest_pikachu_fan.svg',
      timestamp: Date.now(),
      size: sampleSvg.length
    };
  }
}
seedSamplePhotos();

// -------------------------------------------------------------
// API ROUTES
// -------------------------------------------------------------

// -------------------------------------------------------------
// CAMERA MIRROR BACKUP FRAMES
// When a mirror screen can't connect to the camera screen directly (WebRTC blocked by
// the Wi-Fi), the camera screen posts small JPEG frames here and mirrors fetch the newest.
// Kept in memory only (one frame), never written to disk.
// -------------------------------------------------------------
let mirrorFrame: { buf: Buffer; type: string; facing: string; at: number } | null = null;

app.post('/api/mirror/frame', express.raw({ type: ['image/jpeg', 'image/webp'], limit: '2mb' }), (req: Request, res: Response) => {
  if (!Buffer.isBuffer(req.body) || req.body.length === 0) return res.status(400).end();
  mirrorFrame = {
    buf: req.body,
    type: req.get('content-type') || 'image/jpeg',
    facing: req.get('x-facing') === 'back' ? 'back' : 'front',
    at: Date.now()
  };
  res.status(204).end();
});

app.get('/api/mirror/frame', (_req: Request, res: Response) => {
  // Older than 5 s = the camera screen stopped sending: no frame
  if (!mirrorFrame || Date.now() - mirrorFrame.at > 5000) return res.status(204).end();
  res.set({
    'Content-Type': mirrorFrame.type,
    'Cache-Control': 'no-store',
    'X-Facing': mirrorFrame.facing,
    'X-Frame-At': String(mirrorFrame.at)
  });
  res.send(mirrorFrame.buf);
});

// Health check
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok', time: Date.now() });
});

// Latest photo in incoming_photos
app.get('/api/photos/latest', (_req: Request, res: Response) => {
  if (!latestPhoto) {
    latestPhoto = scanLatestPhoto();
  }
  const files = fs.readdirSync(INCOMING_DIR);
  res.json({
    latest: latestPhoto,
    totalCount: files.length,
    incomingPath: './incoming_photos'
  });
});

// All incoming photos list
app.get('/api/photos/list', (_req: Request, res: Response) => {
  try {
    const files = fs.readdirSync(INCOMING_DIR).filter((f) => {
      const ext = path.extname(f).toLowerCase();
      return ['.jpg', '.jpeg', '.png', '.webp', '.bmp', '.svg'].includes(ext);
    });

    const list: PhotoEntry[] = files.map((file) => {
      const stat = fs.statSync(path.join(INCOMING_DIR, file));
      return {
        filename: file,
        url: `/incoming_photos/${encodeURIComponent(file)}`,
        timestamp: stat.mtimeMs,
        size: stat.size
      };
    });

    list.sort((a, b) => b.timestamp - a.timestamp);
    res.json({ photos: list, incomingPath: './incoming_photos' });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// SSE endpoint for instant photo detection
app.get('/api/photos/stream', (req: Request, res: Response) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  sseClients.push(res);

  if (latestPhoto) {
    res.write(`data: ${JSON.stringify(latestPhoto)}\n\n`);
  }

  req.on('close', () => {
    const idx = sseClients.indexOf(res);
    if (idx !== -1) sseClients.splice(idx, 1);
  });
});

// -------------------------------------------------------------
// DISPLAY SYNCHRONIZATION (CROSS-WINDOW & CROSS-DEVICE)
// -------------------------------------------------------------
// Only the latest card state is kept for newly opened screens. One-off events
// (countdown ticks, flash, ping/pong) are relayed live but never replayed later.
let latestSyncMessage: any = null;
const syncSseClients: Response[] = [];

function notifySyncClients(message: any) {
  if (message.type === 'SYNC_STATE') latestSyncMessage = message;
  const data = `data: ${JSON.stringify(message)}\n\n`;
  for (let i = syncSseClients.length - 1; i >= 0; i--) {
    try {
      syncSseClients[i].write(data);
    } catch {
      syncSseClients.splice(i, 1);
    }
  }
}

// Keep idle SSE connections open (some browsers and proxies drop silent streams)
setInterval(() => {
  for (const list of [syncSseClients, sseClients]) {
    for (let i = list.length - 1; i >= 0; i--) {
      try {
        list[i].write(': keepalive\n\n');
      } catch {
        list.splice(i, 1);
      }
    }
  }
}, 20000);

// Get current display sync state
app.get('/api/sync/state', (_req: Request, res: Response) => {
  res.json({ message: latestSyncMessage });
});

// Broadcast state update across all windows/displays
app.post('/api/sync/broadcast', (req: Request, res: Response) => {
  const message = req.body;
  if (!message || !message.type) {
    return res.status(400).json({ error: 'Invalid sync message' });
  }
  notifySyncClients(message);
  res.json({ success: true, timestamp: Date.now() });
});

// SSE endpoint for display synchronization
app.get('/api/sync/stream', (req: Request, res: Response) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  syncSseClients.push(res);

  // Send current state immediately on connection
  if (latestSyncMessage) {
    res.write(`data: ${JSON.stringify(latestSyncMessage)}\n\n`);
  }

  req.on('close', () => {
    const idx = syncSseClients.indexOf(res);
    if (idx !== -1) syncSseClients.splice(idx, 1);
  });
});

// Simulate DSLR shutter release by dropping a new sample photo
app.post('/api/photos/simulate', (req: Request, res: Response) => {
  try {
    const time = Date.now();
    const guestNames = [
      'Pikachu Fan',
      'Charizard Trainer',
      'Misty & Brock',
      'Professor Oak',
      'Eevee Enthusiast',
      'Wedding Party Crew'
    ];
    const chosenName = guestNames[Math.floor(Math.random() * guestNames.length)];
    const safeBaseName = chosenName.replace(/[^a-zA-Z0-9_-]/g, '_').replace(/_+/g, '_');
    const filename = `DSLR_${time}_${safeBaseName}.svg`;
    const filePath = path.join(INCOMING_DIR, filename);

    const hue1 = (time % 360);
    const hue2 = (hue1 + 60) % 360;

    const svgContent = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900" viewBox="0 0 1200 900">
      <defs>
        <linearGradient id="bg_${time}" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="hsl(${hue1}, 70%, 25%)"/>
          <stop offset="100%" stop-color="hsl(${hue2}, 75%, 20%)"/>
        </linearGradient>
      </defs>
      <rect width="1200" height="900" fill="url(#bg_${time})"/>
      <circle cx="600" cy="380" r="170" fill="hsl(${hue1}, 80%, 65%)"/>
      <circle cx="530" cy="350" r="22" fill="#0f172a"/>
      <circle cx="670" cy="350" r="22" fill="#0f172a"/>
      <circle cx="480" cy="410" r="30" fill="#ef4444"/>
      <circle cx="720" cy="410" r="30" fill="#ef4444"/>
      <path d="M 550 420 Q 600 470 650 420" stroke="#0f172a" stroke-width="8" fill="none" stroke-linecap="round"/>
      <rect x="250" y="620" width="700" height="190" rx="20" fill="rgba(0,0,0,0.6)"/>
      <text x="600" y="680" font-family="sans-serif" font-size="34" font-weight="900" fill="#ffffff" text-anchor="middle">CAPTURED: ${escapeXml(chosenName.toUpperCase())}</text>
      <text x="600" y="730" font-family="sans-serif" font-size="22" fill="#cbd5e1" text-anchor="middle">Canon EOS R6 Mark II • Tethered Ingest</text>
      <text x="600" y="770" font-family="sans-serif" font-size="18" fill="#38bdf8" text-anchor="middle">Saved to ./incoming_photos • ${escapeXml(new Date().toLocaleTimeString())}</text>
    </svg>`;

    fs.writeFileSync(filePath, svgContent);

    const newPhoto: PhotoEntry = {
      filename,
      url: `/incoming_photos/${encodeURIComponent(filename)}`,
      timestamp: time,
      size: svgContent.length
    };
    latestPhoto = newPhoto;
    notifyClients(newPhoto);

    res.json({ success: true, photo: newPhoto });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Upload endpoint for drag & drop fallback
app.post('/api/photos/upload', (req: Request, res: Response) => {
  try {
    const { filename, dataUrl } = req.body;
    if (!dataUrl) {
      return res.status(400).json({ error: 'Missing dataUrl in request body' });
    }

    const matches = dataUrl.match(/^data:([A-Za-z-+\/]+);base64,(.+)$/);
    if (!matches || matches.length !== 3) {
      return res.status(400).json({ error: 'Invalid dataUrl format' });
    }

    const buffer = Buffer.from(matches[2], 'base64');
    const safeName = `UPLOAD_${Date.now()}_${(filename || 'guest_photo.png').replace(/[^a-zA-Z0-9_\-.]/g, '_')}`;
    const targetPath = path.join(INCOMING_DIR, safeName);

    fs.writeFileSync(targetPath, buffer);

    const newPhoto: PhotoEntry = {
      filename: safeName,
      url: `/incoming_photos/${encodeURIComponent(safeName)}`,
      timestamp: Date.now(),
      size: buffer.length
    };
    latestPhoto = newPhoto;
    notifyClients(newPhoto);

    res.json({ success: true, photo: newPhoto });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Save rendered 300 DPI card to ./rendered_cards/
app.post('/api/cards/save', (req: Request, res: Response) => {
  try {
    const { filename, dataUrl, guestName, templateId } = req.body;
    if (!dataUrl || !filename) {
      return res.status(400).json({ error: 'Missing dataUrl or filename' });
    }

    const matches = dataUrl.match(/^data:([A-Za-z-+\/]+);base64,(.+)$/);
    if (!matches || matches.length !== 3) {
      return res.status(400).json({ error: 'Invalid dataUrl format' });
    }

    const buffer = Buffer.from(matches[2], 'base64');
    const safeFilename = path.basename(filename);
    const targetPath = path.join(RENDERED_DIR, safeFilename);

    fs.writeFileSync(targetPath, buffer);

    // Save lightweight JSON meta alongside
    const metaPath = path.join(RENDERED_DIR, `${safeFilename}.json`);
    fs.writeFileSync(
      metaPath,
      JSON.stringify(
        {
          filename: safeFilename,
          guestName: guestName || 'Guest',
          templateId: templateId || 'classic',
          timestamp: Date.now(),
          size: buffer.length
        },
        null,
        2
      )
    );

    res.json({
      success: true,
      filename: safeFilename,
      url: `/rendered_cards/${encodeURIComponent(safeFilename)}`
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// List recent rendered cards
app.get('/api/cards/recent', (_req: Request, res: Response) => {
  try {
    const files = fs.readdirSync(RENDERED_DIR).filter((f) => {
      const ext = path.extname(f).toLowerCase();
      return ['.png', '.jpg', '.jpeg'].includes(ext);
    });

    const cards = files.map((file) => {
      const fullPath = path.join(RENDERED_DIR, file);
      const stat = fs.statSync(fullPath);
      let guestName = file.replace(/^[0-9]+_[0-9]+_/, '').replace(/\.png$/i, '').replace(/_/g, ' ');
      let templateId = 'classic';

      const metaPath = path.join(RENDERED_DIR, `${file}.json`);
      if (fs.existsSync(metaPath)) {
        try {
          const meta = JSON.parse(fs.readFileSync(metaPath, 'utf-8'));
          if (meta.guestName) guestName = meta.guestName;
          if (meta.templateId) templateId = meta.templateId;
        } catch {}
      }

      return {
        filename: file,
        url: `/rendered_cards/${encodeURIComponent(file)}`,
        guestName,
        templateId,
        timestamp: stat.mtimeMs,
        size: stat.size
      };
    });

    cards.sort((a, b) => b.timestamp - a.timestamp);
    res.json({ cards, renderedDir: './rendered_cards' });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Download endpoint
app.get('/api/cards/download/:filename', (req: Request, res: Response) => {
  const safeFilename = path.basename(req.params.filename);
  const targetPath = path.join(RENDERED_DIR, safeFilename);

  if (!fs.existsSync(targetPath)) {
    return res.status(404).send('Card file not found');
  }

  res.download(targetPath, safeFilename);
});

// Mobile-friendly 100% offline card download page (no external assets required)
app.get('/card/:filename', (req: Request, res: Response) => {
  const safeFilename = path.basename(req.params.filename);
  const targetPath = path.join(RENDERED_DIR, safeFilename);

  if (!fs.existsSync(targetPath)) {
    return res.status(404).send('Card not found');
  }

  const encoded = encodeURIComponent(safeFilename);
  const imgUrl = `/rendered_cards/${encoded}`;
  const dlUrl = `/api/cards/download/${encoded}`;

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Your PokéBooth Card</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0; min-height: 100vh; padding: 20px 16px 32px;
      background: #0b0e17; color: #f8fafc;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 16px;
    }
    h1 { margin: 0; font-size: 18px; letter-spacing: 0.04em; color: #ffcb05; text-align: center; }
    .card-img {
      width: 100%; max-width: 380px; border-radius: 18px;
      box-shadow: 0 18px 40px rgba(0,0,0,0.65); border: 2px solid rgba(255,255,255,0.18);
      display: block;
    }
    .btn {
      display: inline-block; width: 100%; max-width: 380px; text-align: center;
      padding: 15px 20px; border-radius: 14px; background: #ffcb05; color: #0f172a;
      font-weight: 800; font-size: 16px; text-decoration: none;
      box-shadow: 0 6px 18px rgba(255, 203, 5, 0.25);
    }
    .tip { margin: 0; font-size: 13px; color: #94a3b8; text-align: center; max-width: 340px; line-height: 1.45; }
  </style>
</head>
<body>
  <h1>★ YOUR POKÉBOOTH CARD ★</h1>
  <img class="card-img" src="${imgUrl}" alt="Your PokéBooth Card" />
  <a class="btn" href="${dlUrl}" download="${escapeXml(safeFilename)}">Download Full 300 DPI Card</a>
  <p class="tip">On iPhone: tap Download or press and hold the card image above, then tap <strong>Save to Photos</strong>.</p>
</body>
</html>`);
});

// Generate QR Code data URL for guest mobile download (auto-uses LAN IP when accessed on localhost)
app.get('/api/qr/:filename', async (req: Request, res: Response) => {
  try {
    const safeFilename = path.basename(req.params.filename);
    const { baseUrl, lanIp } = resolvePublicBaseUrl(req);
    const downloadUrl = `${baseUrl}/card/${encodeURIComponent(safeFilename)}`;

    const qrDataUrl = await QRCode.toDataURL(downloadUrl, {
      margin: 1,
      width: 280,
      color: {
        dark: '#0f172a',
        light: '#ffffff'
      }
    });

    res.json({ qrDataUrl, downloadUrl, lanIp });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Local Booth Wi-Fi config & Wi-Fi Join QR code (works 100% offline with router/hotspot)
app.get('/api/network/wifi', async (req: Request, res: Response) => {
  try {
    const config = readWifiConfig();
    const { baseUrl, lanIp } = resolvePublicBaseUrl(req);
    let wifiQrDataUrl: string | null = null;
    if (config.ssid) {
      const sec = config.password ? (config.security === 'WEP' ? 'WEP' : 'WPA') : 'nopass';
      const wifiPayload = `WIFI:T:${sec};S:${escapeWifiField(config.ssid)};P:${escapeWifiField(config.password)};;`;
      wifiQrDataUrl = await QRCode.toDataURL(wifiPayload, {
        margin: 1,
        width: 280,
        color: { dark: '#0f172a', light: '#ffffff' }
      });
    }
    res.json({
      ...config,
      lanIp,
      port: PORT,
      baseUrl,
      httpsDisplayUrl: activeHttpsUrl ? `${activeHttpsUrl}/display` : null,
      wifiQrDataUrl
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/network/wifi', async (req: Request, res: Response) => {
  try {
    const ssid = typeof req.body?.ssid === 'string' ? req.body.ssid.trim() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const security: WifiConfig['security'] = password
      ? req.body?.security === 'WEP'
        ? 'WEP'
        : 'WPA'
      : 'nopass';
    const nextConfig: WifiConfig = { ssid, password, security };
    fs.writeFileSync(WIFI_CONFIG_PATH, JSON.stringify(nextConfig, null, 2), 'utf-8');

    const { baseUrl, lanIp } = resolvePublicBaseUrl(req);
    let wifiQrDataUrl: string | null = null;
    if (ssid) {
      const wifiPayload = `WIFI:T:${security};S:${escapeWifiField(ssid)};P:${escapeWifiField(password)};;`;
      wifiQrDataUrl = await QRCode.toDataURL(wifiPayload, {
        margin: 1,
        width: 280,
        color: { dark: '#0f172a', light: '#ffffff' }
      });
    }
    res.json({
      success: true,
      ...nextConfig,
      lanIp,
      port: PORT,
      baseUrl,
      httpsDisplayUrl: activeHttpsUrl ? `${activeHttpsUrl}/display` : null,
      wifiQrDataUrl
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// -------------------------------------------------------------
// CUSTOM TEMPLATES API
// -------------------------------------------------------------

// List all custom templates
app.get('/api/templates', (_req: Request, res: Response) => {
  try {
    const files = fs.readdirSync(TEMPLATES_DIR).filter((f) => f.endsWith('.json'));
    const templates = files
      .map((file) => {
        try {
          const content = fs.readFileSync(path.join(TEMPLATES_DIR, file), 'utf-8');
          return JSON.parse(content);
        } catch {
          return null;
        }
      })
      .filter(Boolean);

    res.json({ templates, templatesDir: './templates' });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Save or update custom template
app.post('/api/templates', (req: Request, res: Response) => {
  try {
    const templateData = req.body.template || req.body;
    if (!templateData || !templateData.name) {
      return res.status(400).json({ error: 'Missing template configuration or name' });
    }

    const rawId = templateData.id || `custom_${Date.now()}`;
    const safeId = String(rawId).replace(/[^a-zA-Z0-9_-]/g, '_');
    const filename = `${safeId}.json`;
    const targetPath = path.join(TEMPLATES_DIR, filename);

    const enrichedTemplate = {
      ...templateData,
      id: safeId,
      isCustom: true,
      updatedAt: Date.now()
    };

    fs.writeFileSync(targetPath, JSON.stringify(enrichedTemplate, null, 2), 'utf-8');
    res.json({ success: true, template: enrichedTemplate });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Upload template frame / overlay graphic (transparent PNG, WebP, SVG)
app.post('/api/templates/upload-overlay', (req: Request, res: Response) => {
  try {
    const { dataUrl, filename } = req.body;
    if (!dataUrl) {
      return res.status(400).json({ error: 'Missing dataUrl in request body' });
    }

    const matches = dataUrl.match(/^data:([A-Za-z-+\/]+);base64,(.+)$/);
    if (!matches || matches.length !== 3) {
      return res.status(400).json({ error: 'Invalid dataUrl format' });
    }

    const buffer = Buffer.from(matches[2], 'base64');
    const origName = (filename || 'template_overlay.png').replace(/[^a-zA-Z0-9_\-.]/g, '_');
    const safeFilename = `OVERLAY_${Date.now()}_${origName}`;
    const targetPath = path.join(TEMPLATES_OVERLAYS_DIR, safeFilename);

    fs.writeFileSync(targetPath, buffer);

    res.json({
      success: true,
      url: `/templates/overlays/${encodeURIComponent(safeFilename)}`,
      filename: safeFilename
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Delete custom template
app.delete('/api/templates/:id', (req: Request, res: Response) => {
  try {
    const safeId = path.basename(req.params.id).replace(/[^a-zA-Z0-9_-]/g, '_');
    const targetPath = path.join(TEMPLATES_DIR, `${safeId}.json`);

    if (fs.existsSync(targetPath)) {
      fs.unlinkSync(targetPath);
      return res.json({ success: true, id: safeId });
    }
    res.status(404).json({ error: 'Template not found' });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// -------------------------------------------------------------
// VITE DEV MIDDLEWARE OR STATIC PROD SERVING
// -------------------------------------------------------------
async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa'
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    const lanIp = getLocalLanIp();
    console.log(`[PokéBooth Server] Live on http://0.0.0.0:${PORT}`);
    if (lanIp) {
      console.log(`[PokéBooth Server] Local LAN: http://${lanIp}:${PORT}`);
    }
    console.log(`[PokéBooth Server] Watching hotfolder: ${INCOMING_DIR}`);
    console.log(`[PokéBooth Server] Archiving rendered cards to: ${RENDERED_DIR}`);
  });

  // Start local HTTPS server on HTTPS_PORT (default 3443) so phones/tablets on local Wi-Fi
  // can access their own camera at https://<lanIp>:3443/display (skipped on Render/cloud).
  const enableLocalHttps = process.env.DISABLE_HTTPS !== 'true' && !process.env.RENDER;
  if (enableLocalHttps) {
    const lanIp = getLocalLanIp();
    const creds = ensureLocalHttpsCert(lanIp);
    if (creds) {
      const httpsServer = https.createServer(creds, app);
      httpsServer.on('error', (err: any) => {
        console.warn(`[PokéBooth Server] Local HTTPS port ${HTTPS_PORT} unavailable:`, err?.message || err);
      });
      httpsServer.listen(HTTPS_PORT, '0.0.0.0', () => {
        activeHttpsUrl = `https://${lanIp || 'localhost'}:${HTTPS_PORT}`;
        console.log(`[PokéBooth Server] HTTPS Camera Display: ${activeHttpsUrl}/display`);
      });
    }
  }
}

startServer().catch((err) => {
  console.error('Failed to start PokéBooth server:', err);
  process.exit(1);
});

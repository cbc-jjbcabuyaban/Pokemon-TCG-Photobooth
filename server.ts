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
const RENDERED_SOURCES_DIR = path.resolve(RENDERED_DIR, 'sources');
const TEMPLATES_DIR = path.resolve(DATA_DIR, 'templates');
const TEMPLATES_OVERLAYS_DIR = path.resolve(TEMPLATES_DIR, 'overlays');
const WIFI_CONFIG_PATH = path.resolve(DATA_DIR, 'wifi_config.json');
const COUNTER_PATH = path.resolve(DATA_DIR, 'card_counter.json');
const PRINT_QUEUE_PATH = path.resolve(DATA_DIR, 'print_queue.json');
const PRINT_QUEUE_PAUSED_PATH = path.resolve(DATA_DIR, 'print_queue_paused.json');
const MAX_PRINT_COPIES = 9;

type PrintQueueStatus = 'waiting' | 'printed' | 'claimed' | 'failed';

interface PrintQueueEntry {
  id: string;
  filename: string;
  guestName: string;
  sequenceNumber: string;
  imageUrl: string;
  copies: number; // copies the guest requested
  remaining: number; // copies still to be plotted onto a sheet
  status: PrintQueueStatus;
  createdAt: number;
  printedAt?: number;
  claimedAt?: number;
  failedAt?: number;
  failureReason?: string;
}

function readPrintQueue(): PrintQueueEntry[] {
  try {
    if (fs.existsSync(PRINT_QUEUE_PATH)) {
      const raw = JSON.parse(fs.readFileSync(PRINT_QUEUE_PATH, 'utf-8'));
      if (Array.isArray(raw)) return raw as PrintQueueEntry[];
    }
  } catch {}
  return [];
}

function writePrintQueue(entries: PrintQueueEntry[]) {
  try {
    fs.writeFileSync(PRINT_QUEUE_PATH, JSON.stringify(entries, null, 2));
  } catch (err) {
    console.warn('Could not persist print_queue.json:', err);
  }
}

function readPrintQueuePaused(): boolean {
  try {
    return JSON.parse(fs.readFileSync(PRINT_QUEUE_PAUSED_PATH, 'utf-8')) === true;
  } catch {
    return false;
  }
}

function writePrintQueuePaused(paused: boolean) {
  try {
    fs.writeFileSync(PRINT_QUEUE_PAUSED_PATH, JSON.stringify(paused));
  } catch (err) {
    console.warn('Could not persist print_queue_paused.json:', err);
  }
}
const CERTS_DIR = path.resolve(DATA_DIR, 'certs');

interface CardCounterConfig {
  nextNumber: number;
  setTotal: number;
}

function formatCollectorNumber(num: number, setTotal: number): string {
  const padWidth = Math.max(3, String(Math.max(1, setTotal)).length);
  return `${String(Math.max(1, num)).padStart(padWidth, '0')}/${setTotal}`;
}

function parseCollectorNumber(seq?: string): { num: number; total: number } | null {
  const m = /^\s*(\d+)\s*\/\s*(\d+)\s*$/.exec(seq || '');
  if (!m) return null;
  return { num: parseInt(m[1], 10), total: parseInt(m[2], 10) };
}

function readCardCounter(): CardCounterConfig {
  try {
    if (fs.existsSync(COUNTER_PATH)) {
      const raw = JSON.parse(fs.readFileSync(COUNTER_PATH, 'utf-8'));
      const nextNumber = Math.max(1, parseInt(raw.nextNumber, 10) || 1);
      const setTotal = Math.max(1, parseInt(raw.setTotal, 10) || 150);
      return { nextNumber, setTotal };
    }
  } catch {}
  // Bootstrap from existing saved cards count so numbering continues seamlessly
  let existingCount = 0;
  try {
    if (fs.existsSync(RENDERED_DIR)) {
      existingCount = fs.readdirSync(RENDERED_DIR).filter((f) => /\.(png|jpe?g)$/i.test(f)).length;
    }
  } catch {}
  return { nextNumber: existingCount + 1, setTotal: 150 };
}

function writeCardCounter(cfg: CardCounterConfig) {
  try {
    fs.writeFileSync(
      COUNTER_PATH,
      JSON.stringify(
        {
          nextNumber: Math.max(1, Math.floor(cfg.nextNumber)),
          setTotal: Math.max(1, Math.floor(cfg.setTotal))
        },
        null,
        2
      )
    );
  } catch (err) {
    console.warn('Could not persist card_counter.json:', err);
  }
}

/** Standard IEEE 802.3 CRC-32 table for pure-Node ZIP creation (zero external dependencies). */
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32Buffer(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC32_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** Builds a standard Store-mode (method 0) ZIP archive buffer—fast and optimal for PNGs + CSV. */
function buildZipBuffer(entries: Array<{ name: string; data: Buffer; date?: Date }>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const data = entry.data;
    const crc = crc32Buffer(data);
    const d = entry.date || new Date();
    const dosTime =
      ((d.getHours() & 0x1f) << 11) |
      ((d.getMinutes() & 0x3f) << 5) |
      ((d.getSeconds() >> 1) & 0x1f);
    const dosDate =
      (((Math.max(1980, d.getFullYear()) - 1980) & 0x7f) << 9) |
      (((d.getMonth() + 1) & 0x0f) << 5) |
      (d.getDate() & 0x1f);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0); // local file header signature
    localHeader.writeUInt16LE(20, 4); // version needed
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 flag
    localHeader.writeUInt16LE(0, 8); // compression method: store
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(data.length, 18);
    localHeader.writeUInt32LE(data.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, data);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0); // central dir signature
    centralHeader.writeUInt16LE(20, 4); // version made by
    centralHeader.writeUInt16LE(20, 6); // version needed
    centralHeader.writeUInt16LE(0x0800, 8); // UTF-8 flag
    centralHeader.writeUInt16LE(0, 10); // store
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(data.length, 20);
    centralHeader.writeUInt32LE(data.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + data.length;
  }

  const centralSize = centralParts.reduce((sum, b) => sum + b.length, 0);
  const endRecord = Buffer.alloc(22);
  endRecord.writeUInt32LE(0x06054b50, 0); // EOCD signature
  endRecord.writeUInt16LE(0, 4);
  endRecord.writeUInt16LE(0, 6);
  endRecord.writeUInt16LE(entries.length, 8);
  endRecord.writeUInt16LE(entries.length, 10);
  endRecord.writeUInt32LE(centralSize, 12);
  endRecord.writeUInt32LE(offset, 16);
  endRecord.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, ...centralParts, endRecord]);
}

function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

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
if (!fs.existsSync(RENDERED_SOURCES_DIR)) {
  fs.mkdirSync(RENDERED_SOURCES_DIR, { recursive: true });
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

// Clear incoming/test images only. Finished cards, card metadata and print jobs stay untouched.
app.delete('/api/photos/testing', (_req: Request, res: Response) => {
  try {
    const imageExtensions = new Set(['.jpg', '.jpeg', '.png', '.webp', '.bmp', '.svg']);
    const filenames = fs.readdirSync(INCOMING_DIR).filter((filename) => imageExtensions.has(path.extname(filename).toLowerCase()));
    for (const filename of filenames) {
      const fullPath = path.join(INCOMING_DIR, filename);
      if (fs.statSync(fullPath).isFile()) fs.unlinkSync(fullPath);
    }
    latestPhoto = null;
    res.json({ success: true, cleared: filenames.length });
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
    const {
      filename,
      dataUrl,
      guestName,
      templateId,
      sequenceNumber,
      quote,
      coupleNames,
      weddingDate,
      cardState,
      template,
      sourcePhotoDataUrl
    } = req.body;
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

    // If a raw/unframed source photo data URL was provided (e.g. webcam/chroma capture),
    // persist it in ./rendered_cards/sources/ so guest phones can pan/zoom/rotate it cleanly.
    let storedCardState = cardState && typeof cardState === 'object' ? { ...cardState } : undefined;
    const rawSource =
      typeof sourcePhotoDataUrl === 'string' && sourcePhotoDataUrl.startsWith('data:image/')
        ? sourcePhotoDataUrl
        : typeof storedCardState?.photoUrl === 'string' && storedCardState.photoUrl.startsWith('data:image/')
        ? storedCardState.photoUrl
        : null;

    if (rawSource) {
      const srcMatch = rawSource.match(/^data:image\/([a-zA-Z0-9+.-]+);base64,(.+)$/);
      if (srcMatch && srcMatch.length === 3) {
        const ext = srcMatch[1].toLowerCase().includes('jpeg') || srcMatch[1].toLowerCase().includes('jpg') ? 'jpg' : 'png';
        const baseName = safeFilename.replace(/\.[^.]+$/, '');
        const sourceFilename = `${baseName}_source.${ext}`;
        fs.writeFileSync(path.join(RENDERED_SOURCES_DIR, sourceFilename), Buffer.from(srcMatch[2], 'base64'));
        if (storedCardState) {
          storedCardState.photoUrl = `/rendered_cards/sources/${encodeURIComponent(sourceFilename)}`;
        }
      }
    }

    // Update persisted collector number counter (supports Secret Rare mode when num > setTotal)
    const counter = readCardCounter();
    const usedSeq = (typeof sequenceNumber === 'string' && sequenceNumber.trim())
      ? sequenceNumber.trim()
      : formatCollectorNumber(counter.nextNumber, counter.setTotal);
    const parsed = parseCollectorNumber(usedSeq);
    const isSecretRare = parsed ? parsed.num > parsed.total : false;
    const nextNum = parsed ? Math.max(counter.nextNumber + 1, parsed.num + 1) : counter.nextNumber + 1;
    const nextTotal = parsed ? parsed.total : counter.setTotal;
    writeCardCounter({ nextNumber: nextNum, setTotal: nextTotal });

    // Save JSON meta alongside (powers Digital Guestbook, Pokédex Gallery, and QR Mobile Editor)
    const metaPath = path.join(RENDERED_DIR, `${safeFilename}.json`);
    fs.writeFileSync(
      metaPath,
      JSON.stringify(
        {
          filename: safeFilename,
          guestName: guestName || 'Guest',
          templateId: templateId || 'classic',
          sequenceNumber: usedSeq,
          isSecretRare,
          quote: typeof quote === 'string' ? quote : '',
          coupleNames: typeof coupleNames === 'string' ? coupleNames : '',
          weddingDate: typeof weddingDate === 'string' ? weddingDate : '',
          cardState: storedCardState,
          template: template && typeof template === 'object' ? template : undefined,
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
      url: `/rendered_cards/${encodeURIComponent(safeFilename)}`,
      sequenceNumber: usedSeq,
      isSecretRare,
      nextSequenceNumber: formatCollectorNumber(nextNum, nextTotal),
      nextNumber: nextNum,
      setTotal: nextTotal
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Load editable card metadata & locked frame config for guest mobile editor (/edit?card=:filename)
app.get('/api/cards/edit/:filename', (req: Request, res: Response) => {
  try {
    const safeFilename = path.basename(req.params.filename);
    const targetPath = path.join(RENDERED_DIR, safeFilename);
    const metaPath = path.join(RENDERED_DIR, `${safeFilename}.json`);

    if (!fs.existsSync(targetPath)) {
      return res.status(404).json({ error: 'Card not found' });
    }

    let meta: any = {};
    if (fs.existsSync(metaPath)) {
      try {
        meta = JSON.parse(fs.readFileSync(metaPath, 'utf-8'));
      } catch {}
    }

    const encoded = encodeURIComponent(safeFilename);
    const existingQueueEntry = readPrintQueue().find((e) => e.filename === safeFilename) || null;
    res.json({
      filename: safeFilename,
      imageUrl: `/rendered_cards/${encoded}`,
      downloadUrl: `/api/cards/download/${encoded}`,
      guestName: meta.guestName || 'Guest',
      templateId: meta.templateId || 'classic',
      sequenceNumber: meta.sequenceNumber || '',
      quote: meta.quote || '',
      coupleNames: meta.coupleNames || '',
      weddingDate: meta.weddingDate || '',
      cardState: meta.cardState || null,
      template: meta.template || null,
      printQueueEntry: existingQueueEntry,
      timestamp: meta.timestamp || fs.statSync(targetPath).mtimeMs
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Update an existing saved card's photo transform, event logo placement & allowed text fields (frame is strictly locked!)
app.post('/api/cards/update/:filename', (req: Request, res: Response) => {
  try {
    const safeFilename = path.basename(req.params.filename);
    const targetPath = path.join(RENDERED_DIR, safeFilename);
    const metaPath = path.join(RENDERED_DIR, `${safeFilename}.json`);

    if (!fs.existsSync(targetPath)) {
      return res.status(404).json({ error: 'Card not found' });
    }

    const { dataUrl, cardPatch } = req.body;
    if (!dataUrl || typeof dataUrl !== 'string') {
      return res.status(400).json({ error: 'Missing dataUrl' });
    }

    const matches = dataUrl.match(/^data:([A-Za-z-+\/]+);base64,(.+)$/);
    if (!matches || matches.length !== 3) {
      return res.status(400).json({ error: 'Invalid dataUrl format' });
    }

    const buffer = Buffer.from(matches[2], 'base64');
    fs.writeFileSync(targetPath, buffer);

    let existingMeta: any = {};
    if (fs.existsSync(metaPath)) {
      try {
        existingMeta = JSON.parse(fs.readFileSync(metaPath, 'utf-8'));
      } catch {}
    }

    // Only allow safe text, photo, and event logo placement fields — NEVER allow changing templateId or template!
    const existingState = existingMeta.cardState && typeof existingMeta.cardState === 'object' ? { ...existingMeta.cardState } : {};
    const patch = cardPatch && typeof cardPatch === 'object' ? cardPatch : {};

    const allowedTextKeys = [
      'guestName',
      'hp',
      'stage',
      'selectedAttackIndex',
      'customAttackDamage',
      'customAttackDescription',
      'flavorText',
      'isMirrorMode'
    ] as const;

    for (const key of allowedTextKeys) {
      if (patch[key] !== undefined) {
        existingState[key] = patch[key];
      }
    }

    if (typeof patch.eventLogoOffsetX === 'number' && Number.isFinite(patch.eventLogoOffsetX)) {
      existingState.eventLogoOffsetX = Math.max(-600, Math.min(600, Math.round(patch.eventLogoOffsetX)));
    }
    if (typeof patch.eventLogoOffsetY === 'number' && Number.isFinite(patch.eventLogoOffsetY)) {
      existingState.eventLogoOffsetY = Math.max(-600, Math.min(600, Math.round(patch.eventLogoOffsetY)));
    }
    if (typeof patch.eventLogoScale === 'number' && Number.isFinite(patch.eventLogoScale)) {
      existingState.eventLogoScale = Math.max(0.5, Math.min(1.5, Number(patch.eventLogoScale.toFixed(2))));
    }

    if (patch.photoTransform && typeof patch.photoTransform === 'object') {
      const pt = patch.photoTransform;
      existingState.photoTransform = {
        zoom: typeof pt.zoom === 'number' ? Math.max(0.5, Math.min(3.0, pt.zoom)) : existingState.photoTransform?.zoom ?? 1,
        panX: typeof pt.panX === 'number' ? Math.max(-800, Math.min(800, pt.panX)) : existingState.photoTransform?.panX ?? 0,
        panY: typeof pt.panY === 'number' ? Math.max(-800, Math.min(800, pt.panY)) : existingState.photoTransform?.panY ?? 0,
        rotation: typeof pt.rotation === 'number' ? Math.max(-180, Math.min(180, pt.rotation)) : existingState.photoTransform?.rotation ?? 0
      };
    }

    // Enforce original locked templateId & template
    const lockedTemplateId = existingMeta.templateId || existingState.templateId || 'classic';
    existingState.templateId = lockedTemplateId;

    const updatedMeta = {
      ...existingMeta,
      filename: safeFilename,
      templateId: lockedTemplateId,
      guestName: typeof existingState.guestName === 'string' && existingState.guestName.trim()
        ? existingState.guestName.trim()
        : existingMeta.guestName || 'Guest',
      quote: typeof existingState.customAttackDescription === 'string'
        ? existingState.customAttackDescription
        : existingMeta.quote || '',
      cardState: existingState,
      updatedAt: Date.now(),
      size: buffer.length
    };

    fs.writeFileSync(metaPath, JSON.stringify(updatedMeta, null, 2));

    res.json({
      success: true,
      filename: safeFilename,
      url: `/rendered_cards/${encodeURIComponent(safeFilename)}?t=${Date.now()}`,
      downloadUrl: `/api/cards/download/${encodeURIComponent(safeFilename)}`
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// -------------------------------------------------------------
// PRINT QUEUE: guests confirm copies from their phone; the master screen plots them into the sheet grid
// -------------------------------------------------------------
app.get('/api/print-queue', (_req: Request, res: Response) => {
  res.json({ entries: readPrintQueue(), paused: readPrintQueuePaused() });
});

app.post('/api/print-queue/pause', (req: Request, res: Response) => {
  const paused = req.body?.paused === true;
  writePrintQueuePaused(paused);
  res.json({ success: true, paused });
});

app.post('/api/print-queue/reorder', (req: Request, res: Response) => {
  const ids: string[] = Array.isArray(req.body?.ids) ? (req.body.ids as unknown[]).map((id: unknown) => String(id)) : [];
  const entries = readPrintQueue();
  const waiting = entries.filter((e) => e.status === 'waiting').sort((a, b) => a.createdAt - b.createdAt);
  const waitingById = new Map(waiting.map((entry) => [entry.id, entry]));
  const reordered: PrintQueueEntry[] = ids.map((id: string) => waitingById.get(id)).filter((entry: PrintQueueEntry | undefined): entry is PrintQueueEntry => Boolean(entry));
  for (const entry of waiting) if (!ids.includes(entry.id)) reordered.push(entry);
  let index = 0;
  const next = entries.map((entry) => entry.status === 'waiting' ? reordered[index++] : entry);
  writePrintQueue(next);
  res.json({ success: true, entries: next });
});

app.post('/api/print-queue', (req: Request, res: Response) => {
  try {
    if (readPrintQueuePaused()) {
      return res.status(423).json({ error: 'The print queue is paused. Please ask the booth attendant for help.' });
    }
    const safeFilename = path.basename(String(req.body?.filename || ''));
    if (!safeFilename || !fs.existsSync(path.join(RENDERED_DIR, safeFilename))) {
      return res.status(404).json({ error: 'Card not found' });
    }

    const entries = readPrintQueue();
    // Block reprinting or sending a second print request for a card already in the queue/printed/claimed
    const alreadySent = entries.find((e) => e.filename === safeFilename);
    if (alreadySent) {
      return res.status(409).json({
        error: 'This card has already been sent to print. Ask the booth attendant if you need a reprint.',
        entry: alreadySent
      });
    }

    // Multiple copies are only allowed for group photos (2+ people); solo photos are strictly limited to 1 copy
    const peopleCount = Math.max(1, Math.min(MAX_PRINT_COPIES, parseInt(String(req.body?.peopleCount), 10) || 1));
    const maxAllowedCopies = peopleCount >= 2 ? Math.min(MAX_PRINT_COPIES, peopleCount) : 1;
    const copies = Math.max(1, Math.min(maxAllowedCopies, parseInt(String(req.body?.copies), 10) || 1));

    let guestName = 'Guest';
    let sequenceNumber = '';
    const metaPath = path.join(RENDERED_DIR, `${safeFilename}.json`);
    if (fs.existsSync(metaPath)) {
      try {
        const meta = JSON.parse(fs.readFileSync(metaPath, 'utf-8'));
        if (meta.guestName) guestName = meta.guestName;
        if (meta.sequenceNumber) sequenceNumber = meta.sequenceNumber;
      } catch {}
    }

    const imageUrl = `/rendered_cards/${encodeURIComponent(safeFilename)}?v=${Date.now()}`;
    const entry: PrintQueueEntry = {
      id: `pq_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      filename: safeFilename,
      guestName,
      sequenceNumber,
      imageUrl,
      copies,
      remaining: copies,
      status: 'waiting',
      createdAt: Date.now()
    };
    entries.push(entry);
    writePrintQueue(entries);
    res.json({ success: true, entry, waitingAhead: entries.filter((e) => e.status === 'waiting' && e.createdAt < entry.createdAt).length });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Master screen reports how many copies of each entry were just printed on a sheet
app.post('/api/print-queue/consume', (req: Request, res: Response) => {
  try {
    const counts = req.body?.counts && typeof req.body.counts === 'object' ? req.body.counts : {};
    const entries = readPrintQueue();
    for (const e of entries) {
      const n = parseInt(String(counts[e.id]), 10);
      if (!n || n < 1 || e.status !== 'waiting') continue;
      e.remaining = Math.max(0, e.remaining - n);
      if (e.remaining === 0) {
        e.status = 'printed';
        e.printedAt = Date.now();
      }
    }
    writePrintQueue(entries);
    res.json({ success: true, entries });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/print-queue/:id/status', (req: Request, res: Response) => {
  try {
    const status = String(req.body?.status || '') as PrintQueueStatus;
    if (!['waiting', 'printed', 'claimed', 'failed'].includes(status)) {
      return res.status(400).json({ error: 'Invalid status' });
    }
    const entries = readPrintQueue();
    const entry = entries.find((e) => e.id === req.params.id);
    if (!entry) return res.status(404).json({ error: 'Queue entry not found' });
    entry.status = status;
    if (status === 'printed') {
      entry.remaining = 0;
      entry.printedAt = entry.printedAt || Date.now();
    } else if (status === 'claimed') {
      entry.remaining = 0;
      entry.claimedAt = Date.now();
    } else if (status === 'failed') {
      entry.failedAt = Date.now();
      entry.failureReason = String(req.body?.reason || 'Printing failed').slice(0, 240);
    } else {
      entry.remaining = entry.copies;
      delete entry.failedAt;
      delete entry.failureReason;
    }
    writePrintQueue(entries);
    res.json({ success: true, entry });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/print-queue/:id', (req: Request, res: Response) => {
  try {
    const entries = readPrintQueue().filter((e) => e.id !== req.params.id);
    writePrintQueue(entries);
    res.json({ success: true });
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
      let sequenceNumber: string | undefined;
      let isSecretRare = false;
      let quote = '';

      const metaPath = path.join(RENDERED_DIR, `${file}.json`);
      if (fs.existsSync(metaPath)) {
        try {
          const meta = JSON.parse(fs.readFileSync(metaPath, 'utf-8'));
          if (meta.guestName) guestName = meta.guestName;
          if (meta.templateId) templateId = meta.templateId;
          if (meta.sequenceNumber) sequenceNumber = meta.sequenceNumber;
          if (typeof meta.isSecretRare === 'boolean') isSecretRare = meta.isSecretRare;
          if (typeof meta.quote === 'string') quote = meta.quote;
        } catch {}
      }

      if (sequenceNumber && !isSecretRare) {
        const parsed = parseCollectorNumber(sequenceNumber);
        if (parsed && parsed.num > parsed.total) isSecretRare = true;
      }

      return {
        filename: file,
        url: `/rendered_cards/${encodeURIComponent(file)}`,
        guestName,
        templateId,
        sequenceNumber,
        isSecretRare,
        quote,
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

// Persisted Collector Number Counter (with Secret Rare Mode when nextNumber > setTotal)
app.get('/api/keepsake/counter', (_req: Request, res: Response) => {
  const counter = readCardCounter();
  res.json({
    nextNumber: counter.nextNumber,
    setTotal: counter.setTotal,
    formatted: formatCollectorNumber(counter.nextNumber, counter.setTotal),
    isSecretRare: counter.nextNumber > counter.setTotal
  });
});

app.post('/api/keepsake/counter', (req: Request, res: Response) => {
  const current = readCardCounter();
  const nextNumber = req.body?.nextNumber !== undefined
    ? Math.max(1, parseInt(String(req.body.nextNumber), 10) || current.nextNumber)
    : current.nextNumber;
  const setTotal = req.body?.setTotal !== undefined
    ? Math.max(1, parseInt(String(req.body.setTotal), 10) || current.setTotal)
    : current.setTotal;
  writeCardCounter({ nextNumber, setTotal });
  res.json({
    nextNumber,
    setTotal,
    formatted: formatCollectorNumber(nextNumber, setTotal),
    isSecretRare: nextNumber > setTotal
  });
});

function buildGuestbookRows() {
  const files = fs.existsSync(RENDERED_DIR)
    ? fs.readdirSync(RENDERED_DIR).filter((f) => /\.(png|jpe?g)$/i.test(f))
    : [];

  const rows = files.map((file) => {
    const fullPath = path.join(RENDERED_DIR, file);
    const stat = fs.statSync(fullPath);
    let guestName = file.replace(/^[0-9]+_[0-9]+_/, '').replace(/\.png$/i, '').replace(/_/g, ' ');
    let templateId = 'classic';
    let sequenceNumber = '';
    let isSecretRare = false;
    let quote = '';
    let timestamp = stat.mtimeMs;

    const metaPath = path.join(RENDERED_DIR, `${file}.json`);
    if (fs.existsSync(metaPath)) {
      try {
        const meta = JSON.parse(fs.readFileSync(metaPath, 'utf-8'));
        if (meta.guestName) guestName = meta.guestName;
        if (meta.templateId) templateId = meta.templateId;
        if (meta.sequenceNumber) sequenceNumber = meta.sequenceNumber;
        if (typeof meta.isSecretRare === 'boolean') isSecretRare = meta.isSecretRare;
        if (typeof meta.quote === 'string') quote = meta.quote;
        if (typeof meta.timestamp === 'number') timestamp = meta.timestamp;
      } catch {}
    }

    const parsed = parseCollectorNumber(sequenceNumber);
    if (parsed && parsed.num > parsed.total) isSecretRare = true;

    return {
      sequenceNumber,
      isSecretRare,
      guestName,
      quote,
      templateId,
      timestamp,
      isoDate: new Date(timestamp).toISOString(),
      filename: file
    };
  });

  rows.sort((a, b) => a.timestamp - b.timestamp);
  return rows;
}

function buildGuestbookCsv(rows: ReturnType<typeof buildGuestbookRows>): string {
  const header = ['Collector #', 'Secret Rare', 'Guest Name', 'Card Message / Quote', 'Card Style', 'Captured At', 'Filename'];
  const lines = [header.map(escapeCsvCell).join(',')];
  for (const r of rows) {
    lines.push(
      [
        r.sequenceNumber || '-',
        r.isSecretRare ? 'YES (SECRET RARE)' : 'No',
        r.guestName,
        r.quote,
        r.templateId,
        r.isoDate,
        r.filename
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }
  return '\uFEFF' + lines.join('\r\n'); // UTF-8 BOM for clean Excel opening
}

// Digital Guestbook Export (CSV or JSON)
app.get('/api/keepsake/guestbook', (req: Request, res: Response) => {
  try {
    const rows = buildGuestbookRows();
    const format = String(req.query.format || 'json').toLowerCase();
    if (format === 'csv') {
      const csv = buildGuestbookCsv(rows);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="PokeBooth_Wedding_Guestbook.csv"');
      return res.send(csv);
    }
    const counter = readCardCounter();
    res.setHeader('Content-Disposition', 'attachment; filename="PokeBooth_Wedding_Guestbook.json"');
    return res.json({
      exportedAt: new Date().toISOString(),
      totalCards: rows.length,
      secretRareCount: rows.filter((r) => r.isSecretRare).length,
      setTotal: counter.setTotal,
      entries: rows
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Bulk Download All Wedding Cards + Guestbook CSV as a single ZIP
app.get('/api/keepsake/export-zip', (_req: Request, res: Response) => {
  try {
    const files = fs.existsSync(RENDERED_DIR)
      ? fs.readdirSync(RENDERED_DIR).filter((f) => /\.(png|jpe?g)$/i.test(f)).sort()
      : [];

    const zipEntries: Array<{ name: string; data: Buffer; date?: Date }> = [];
    for (const file of files) {
      const fullPath = path.join(RENDERED_DIR, file);
      const stat = fs.statSync(fullPath);
      zipEntries.push({
        name: `cards/${file}`,
        data: fs.readFileSync(fullPath),
        date: stat.mtime
      });
    }

    const rows = buildGuestbookRows();
    zipEntries.push({
      name: 'Wedding_Guestbook.csv',
      data: Buffer.from(buildGuestbookCsv(rows), 'utf8'),
      date: new Date()
    });

    const zipBuf = buildZipBuffer(zipEntries);
    const stamp = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="PokeBooth_Wedding_Cards_${stamp}.zip"`);
    res.setHeader('Content-Length', String(zipBuf.length));
    res.send(zipBuf);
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
  <a class="btn" href="/edit?card=${encoded}" style="background:#38bdf8;color:#0f172a;">Adjust Photo &amp; Card Text</a>
  <a class="btn" href="${dlUrl}" download="${escapeXml(safeFilename)}">Download Full 300 DPI Card</a>
  <p class="tip">On iPhone: tap Download or press and hold the card image above, then tap <strong>Save to Photos</strong>.</p>
</body>
</html>`);
});

// Generate QR Code data URL for guest mobile editor & download (auto-uses LAN IP when accessed on localhost)
app.get('/api/qr/:filename', async (req: Request, res: Response) => {
  try {
    const safeFilename = path.basename(req.params.filename);
    const { baseUrl, lanIp } = resolvePublicBaseUrl(req);
    const editUrl = `${baseUrl}/edit?card=${encodeURIComponent(safeFilename)}`;
    const directDownloadUrl = `${baseUrl}/card/${encodeURIComponent(safeFilename)}`;

    const qrDataUrl = await QRCode.toDataURL(editUrl, {
      margin: 1,
      width: 280,
      color: {
        dark: '#0f172a',
        light: '#ffffff'
      }
    });

    res.json({ qrDataUrl, downloadUrl: editUrl, editUrl, directDownloadUrl, lanIp });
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

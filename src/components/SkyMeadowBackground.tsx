/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { memo, useEffect, useRef } from 'react';

/* -------------------------------------------------------------
 * SKY MEADOW: animated pixel-art seaside sky for the guest screen.
 *
 * Drawn at low resolution on a canvas and scaled up with crisp pixels.
 * Static: sky bands with dithered steps, bright horizon, sea, ground.
 * Animated: clouds drifting at two depths, the grass fringe swaying in
 * a travelling wind wave, and a pair of doves gliding across the sky.
 *
 * Band positions are fractions of the screen height, matched to the
 * reference art (horizon at ~71%, sea to ~77%, ground from ~80%).
 * ------------------------------------------------------------- */

const SKY_BANDS: Array<[number, string]> = [
  // [ends at fraction of height, colour]
  [0.49, '#79caf9'],
  [0.523, '#80cdf9'],
  [0.55, '#87d0fa'],
  [0.576, '#90d3fa'],
  [0.598, '#9cd7f9'],
  [0.64, '#a6dbfa'],
  [0.675, '#b0def8'],
  [0.693, '#bae2f8'],
  [0.7, '#d0eaf9'],
  [0.705, '#e2f3fb'],
  [0.709, '#effbf7'], // bright horizon line
  [0.713, '#b2dbef'],
  [0.717, '#85aeec']
];
const SEA_END = 0.766;
const SEA = '#6a92f2';
const SEA_EDGE = '#5f86e0';
const GRASS_TOP = 0.772; // where the light fringe sits solid
const GRASS_END = 0.797;
const GRASS_LIGHT = '#b1e46c';
const GRASS_TIP = '#c6ef84';
const GRASS_MARK = '#93cb5f';
const GROUND = '#7fac71';
const GROUND_EDGE = '#8fc56a';

const CLOUD_HI = '#f4f9ff';
const CLOUD_MID = '#e6e5f9';
const CLOUD_SHADE = '#d3ddf3';

/** Small seeded PRNG so the scene looks the same on every load. */
function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Tiny far-away cloud: a little rounded pill, 2-4 rows tall. */
function makeSmallCloudSprite(width: number, rand: () => number): HTMLCanvasElement {
  const rows = width >= 9 ? 4 : width >= 6 ? 3 : 2;
  const c = document.createElement('canvas');
  c.width = width;
  c.height = rows;
  const ctx = c.getContext('2d')!;
  const bump = Math.floor(width * (0.3 + rand() * 0.3)); // where the top hump sits
  for (let y = 0; y < rows; y++) {
    const isTop = y === 0;
    const isBottom = y === rows - 1;
    let from = isTop ? Math.max(1, bump - Math.ceil(width / 4)) : isBottom ? 1 : 0;
    let to = isTop ? Math.min(width - 2, bump + Math.ceil(width / 4)) : isBottom ? width - 2 : width - 1;
    if (rows === 2) { from = isTop ? 1 : 0; to = isTop ? width - 2 : width - 1; }
    ctx.fillStyle = isBottom ? CLOUD_SHADE : isTop ? CLOUD_HI : CLOUD_MID;
    ctx.fillRect(from, y, to - from + 1, 1);
  }
  return c;
}

/** Pixel cloud sprite: a row of round puffs with a flat base, lit from the top left. */
function makeCloudSprite(width: number, rand: () => number): HTMLCanvasElement {
  if (width < 14) return makeSmallCloudSprite(width, rand);
  const puffCount = Math.max(1, Math.round(width / 9));
  const puffs: Array<{ cx: number; cy: number; r: number }> = [];
  const base = Math.max(3, Math.round(width * 0.42));
  for (let i = 0; i < puffCount; i++) {
    const t = puffCount === 1 ? 0.5 : i / (puffCount - 1);
    const hump = Math.sin(t * Math.PI); // taller in the middle
    const r = Math.max(2, Math.round((width / puffCount) * (0.55 + 0.35 * hump) + rand() * 2));
    puffs.push({ cx: Math.round(r + t * (width - 2 * r)), cy: base - Math.round(r * (0.45 + 0.4 * hump)), r });
  }
  const h = base + 2;
  const c = document.createElement('canvas');
  c.width = width;
  c.height = h;
  const ctx = c.getContext('2d')!;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < width; x++) {
      let inside: { cx: number; cy: number; r: number } | null = null;
      for (const p of puffs) {
        const dx = x + 0.5 - p.cx;
        const dy = y + 0.5 - p.cy;
        if (dx * dx + dy * dy <= p.r * p.r && y <= base) {
          inside = p;
          break;
        }
      }
      if (!inside) continue;
      const shade = (x + 0.5 - inside.cx + (y + 0.5 - inside.cy) * 1.3) / inside.r;
      let colour = CLOUD_MID;
      if (y >= base - 1 || shade > 0.55) colour = CLOUD_SHADE;
      else if (shade < -0.55) colour = CLOUD_HI;
      // dithered step between mid and shade
      else if (shade > 0.3 && (x + y) % 2 === 0) colour = CLOUD_SHADE;
      ctx.fillStyle = colour;
      ctx.fillRect(x, y, 1, 1);
    }
  }
  return c;
}

/* -------------------------------------------------------------
 * FLYING PAIR: two pixel doves (pink and blue ribbon) that glide across
 * the sky together, flapping, then rest off-screen before the next pass.
 * Sprites are built from simple shapes, snapped to a fixed palette,
 * then outlined, so they read as hand-made pixel art.
 * ------------------------------------------------------------- */
const DOVE_PALETTE: Record<number, string> = {
  1: '#ffffff', // body
  2: '#d9e0f0', // wing / belly shade
  3: '#f2a43a', // beak
  4: '#1d2433', // eye
  6: '#aebbd8', // wing tip feathers
  7: '#50607e' // outline
};
const DOVE_W = 26;
const DOVE_H = 20;

function stampShape(grid: Uint8Array, label: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas');
  c.width = DOVE_W;
  c.height = DOVE_H;
  const g = c.getContext('2d')!;
  g.fillStyle = '#000';
  draw(g);
  const d = g.getImageData(0, 0, DOVE_W, DOVE_H).data;
  for (let i = 0; i < DOVE_W * DOVE_H; i++) if (d[i * 4 + 3] > 110) grid[i] = label;
}

/** Four flap frames (up, mid, down, mid) of a dove facing left, with a coloured neck ribbon. */
function makeDoveFrames(ribbon: string): HTMLCanvasElement[] {
  // Broad wing as a quad: shoulder (front/back) to wing tip (front/back), per flap frame
  const wings: Array<{ front: [number, number]; back: [number, number] }> = [
    { front: [10, 0.5], back: [16.5, 0] }, // up
    { front: [17, 4], back: [23, 5.5] }, // level glide
    { front: [10.5, 18.5], back: [16, 19.5] }, // down
    { front: [17, 4], back: [23, 5.5] } // level glide
  ];
  return wings.map(({ front, back }) => {
    const [tipX, tipY] = [(front[0] + back[0]) / 2, (front[1] + back[1]) / 2];
    const grid = new Uint8Array(DOVE_W * DOVE_H);
    const fill = (shape: (g: CanvasRenderingContext2D) => void) => (g: CanvasRenderingContext2D) => {
      g.beginPath();
      shape(g);
      g.fill();
    };
    stampShape(grid, 1, fill((g) => { g.moveTo(16, 9.5); g.lineTo(22, 8); g.lineTo(22.5, 13.5); g.lineTo(16, 12.5); })); // tail fan
    stampShape(grid, 1, fill((g) => g.ellipse(12.5, 10.5, 6, 4, -0.12, 0, Math.PI * 2))); // plump body
    stampShape(grid, 1, fill((g) => g.arc(6.5, 7.5, 3.1, 0, Math.PI * 2))); // head
    // belly shade
    for (let y = 12; y < DOVE_H; y++) for (let x = 7; x < 19; x++) if (grid[y * DOVE_W + x] === 1) grid[y * DOVE_W + x] = 2;
    // broad wing from the shoulder; outer third is darker flight feathers
    const wing = new Uint8Array(DOVE_W * DOVE_H);
    stampShape(wing, 2, fill((g) => { g.moveTo(9, 9.5); g.lineTo(front[0], front[1]); g.lineTo(back[0], back[1]); g.lineTo(16, 10.5); }));
    for (let i = 0; i < wing.length; i++) {
      if (!wing[i]) continue;
      const x = i % DOVE_W;
      const y = Math.floor(i / DOVE_W);
      const far = Math.hypot(x - 12.5, y - 10) / Math.hypot(tipX - 12.5, tipY - 10);
      grid[i] = far > 0.66 ? 6 : 2;
    }
    // ribbon round the neck, beak, eye
    for (let y = 6; y < 12; y++) for (const x of [8, 9]) if (grid[y * DOVE_W + x] === 1 || grid[y * DOVE_W + x] === 2) grid[y * DOVE_W + x] = 5;
    grid[8 * DOVE_W + 3] = 3;
    grid[8 * DOVE_W + 2] = 3;
    grid[7 * DOVE_W + 2] = 3;
    grid[7 * DOVE_W + 5] = 4;
    // 1 px outline around the whole bird
    const out = grid.slice();
    for (let y = 0; y < DOVE_H; y++) {
      for (let x = 0; x < DOVE_W; x++) {
        if (grid[y * DOVE_W + x]) continue;
        const near = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => {
          const nx = x + dx;
          const ny = y + dy;
          return nx >= 0 && ny >= 0 && nx < DOVE_W && ny < DOVE_H && grid[ny * DOVE_W + nx] && grid[ny * DOVE_W + nx] !== 7;
        });
        if (near) out[y * DOVE_W + x] = 7;
      }
    }
    const c = document.createElement('canvas');
    c.width = DOVE_W;
    c.height = DOVE_H;
    const g = c.getContext('2d')!;
    for (let i = 0; i < out.length; i++) {
      if (!out[i]) continue;
      g.fillStyle = out[i] === 5 ? ribbon : DOVE_PALETTE[out[i]];
      g.fillRect(i % DOVE_W, Math.floor(i / DOVE_W), 1, 1);
    }
    return c;
  });
}

interface Flight {
  active: boolean;
  dir: 1 | -1; // -1 = flying right-to-left
  start: number;
  duration: number;
  baseY: number;
  next: number;
}

interface Cloud {
  sprite: HTMLCanvasElement;
  x: number;
  y: number;
  speed: number; // art px per second
}

/** Draws the static sky, sea and ground with 2-row checker dithering between sky bands. */
function drawStaticScene(ctx: CanvasRenderingContext2D, w: number, h: number, rand: () => number) {
  let top = 0;
  SKY_BANDS.forEach(([end, colour], i) => {
    const bottom = Math.round(end * h);
    ctx.fillStyle = colour;
    ctx.fillRect(0, top, w, bottom - top);
    const next = SKY_BANDS[i + 1];
    if (next && bottom - top > 4) {
      // Dither the last two rows into the next band: 25% then 50% of pixels
      ctx.fillStyle = next[1];
      for (let x = 0; x < w; x++) {
        if (x % 4 === 0) ctx.fillRect(x, bottom - 2, 1, 1);
        if ((x + bottom) % 2 === 0) ctx.fillRect(x, bottom - 1, 1, 1);
      }
    }
    top = bottom;
  });

  const seaEnd = Math.round(SEA_END * h);
  ctx.fillStyle = SEA;
  ctx.fillRect(0, top, w, seaEnd - top);
  ctx.fillStyle = SEA_EDGE;
  ctx.fillRect(0, seaEnd - 1, w, 1);

  const grassTop = Math.round(GRASS_TOP * h);
  const grassEnd = Math.round(GRASS_END * h);
  ctx.fillStyle = GRASS_LIGHT;
  ctx.fillRect(0, seaEnd, w, grassEnd - seaEnd);
  ctx.fillStyle = GROUND;
  ctx.fillRect(0, grassEnd, w, h - grassEnd);

  // Jagged lower edge of the light grass hanging into the ground
  for (let x = 0; x < w; x++) {
    const drop = Math.floor(rand() * 3);
    if (drop > 0) {
      ctx.fillStyle = GRASS_LIGHT;
      ctx.fillRect(x, grassEnd, 1, drop);
    }
    if (rand() < 0.5) {
      ctx.fillStyle = GROUND_EDGE;
      ctx.fillRect(x, grassEnd + drop, 1, 1);
    }
  }
  // Little darker tuft marks inside the fringe
  for (let x = 4; x < w - 4; x += 9 + Math.floor(rand() * 14)) {
    const y = grassTop + 2 + Math.floor(rand() * Math.max(1, grassEnd - grassTop - 4));
    ctx.fillStyle = GRASS_MARK;
    ctx.fillRect(x, y, 1, 1);
    ctx.fillRect(x + 2, y, 1, 1);
    ctx.fillRect(x + 1, y + 1, 1, 1);
  }
}

export const SkyMeadowBackground: React.FC = memo(() => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    let w = 0;
    let h = 0;
    let staticLayer: HTMLCanvasElement | null = null;
    let clouds: Cloud[] = [];
    let bladeHeights: number[] = [];
    let rafId = 0;
    let lastDraw = 0;
    let lastTime = performance.now();

    const doveLead = makeDoveFrames('#f06a8a');
    const doveWing = makeDoveFrames('#4a8cf0');
    const flight: Flight = { active: false, dir: -1, start: 0, duration: 1, baseY: 0, next: lastTime / 1000 + 2.5 };

    /** The pair crosses the upper sky in ~20-30 s, bobbing gently, then rests 6-14 s off-screen. */
    const drawFlyers = (t: number) => {
      if (!flight.active) {
        if (t < flight.next) return;
        flight.active = true;
        flight.dir = flight.dir === -1 ? 1 : -1;
        flight.start = t;
        flight.duration = (w + 140) / 18; // 18 art px per second
        flight.baseY = Math.round(h * (0.1 + Math.random() * 0.22));
      }
      const p = (t - flight.start) / flight.duration;
      if (p >= 1) {
        flight.active = false;
        flight.next = t + 6 + Math.random() * 8;
        return;
      }
      const startX = flight.dir === -1 ? w + 40 : -70;
      const endX = flight.dir === -1 ? -70 : w + 40;
      const birds = [
        { frames: doveLead, dx: 0, dy: 0, phase: 0 },
        { frames: doveWing, dx: 30, dy: 10, phase: 1.6 } // trails behind and a little lower
      ];
      for (const b of birds) {
        const x = startX + (endX - startX) * p - flight.dir * b.dx;
        const y = flight.baseY + b.dy + Math.sin(p * Math.PI * 4 + b.phase) * 4 - p * 10;
        const frame = b.frames[Math.floor(t * 7 + b.phase) % 4];
        ctx.save();
        if (flight.dir === 1) {
          // sprites face left; mirror them when flying right
          ctx.translate(Math.round(x) + DOVE_W, Math.round(y));
          ctx.scale(-1, 1);
          ctx.drawImage(frame, 0, 0);
        } else {
          ctx.drawImage(frame, Math.round(x), Math.round(y));
        }
        ctx.restore();
      }
    };

    const build = () => {
      const rect = canvas.getBoundingClientRect();
      // One art pixel = 3-6 screen pixels, so the scene stays chunky on any display
      const pixel = Math.min(6, Math.max(3, Math.round(rect.width / 420)));
      w = Math.max(80, Math.ceil(rect.width / pixel));
      h = Math.max(60, Math.ceil(rect.height / pixel));
      canvas.width = w;
      canvas.height = h;
      ctx.imageSmoothingEnabled = false;

      const rand = mulberry32(20261129);
      staticLayer = document.createElement('canvas');
      staticLayer.width = w;
      staticLayer.height = h;
      drawStaticScene(staticLayer.getContext('2d')!, w, h, rand);

      // Clouds: a few big ones low over the horizon, small far ones scattered around them
      clouds = [];
      const span = w * 1.4;
      const bigCount = Math.max(4, Math.round(w / 70));
      for (let i = 0; i < bigCount; i++) {
        const size = Math.round(26 + rand() * 20);
        clouds.push({
          sprite: makeCloudSprite(size, rand),
          x: (i / bigCount) * span + rand() * 30 - w * 0.2,
          y: Math.round(h * (0.5 + rand() * 0.09)),
          speed: 2.2 + rand() * 1.2
        });
      }
      const smallCount = Math.max(6, Math.round(w / 40));
      for (let i = 0; i < smallCount; i++) {
        const size = Math.round(4 + rand() * 9);
        clouds.push({
          sprite: makeCloudSprite(size, rand),
          x: rand() * span - w * 0.2,
          y: Math.round(h * (0.49 + rand() * 0.16)),
          speed: 1 + rand() * 0.8
        });
      }
      clouds.sort((a, b) => a.sprite.width - b.sprite.width); // far (small) clouds behind

      bladeHeights = Array.from({ length: w }, () => 1 + Math.floor(rand() * 4));
    };

    const draw = (now: number) => {
      if (!staticLayer) return;
      const dt = Math.min(0.25, (now - lastTime) / 1000);
      lastTime = now;
      const t = now / 1000;

      ctx.drawImage(staticLayer, 0, 0);

      // Clouds drift right and wrap around
      const span = w * 1.4;
      for (const c of clouds) {
        if (!reduceMotion) c.x += c.speed * dt;
        if (c.x > w + 10) c.x -= span;
        ctx.drawImage(c.sprite, Math.round(c.x), c.y);
      }

      if (!reduceMotion) drawFlyers(t);

      // Grass fringe: blades poke up over the sea edge and sway in a wind wave
      const seaEnd = Math.round(SEA_END * h);
      for (let x = 0; x < w; x++) {
        const wave = reduceMotion ? 0 : Math.sin(t * 1.6 - x * 0.09) + 0.5 * Math.sin(t * 2.9 - x * 0.23);
        const height = bladeHeights[x] + (wave > 1.1 ? 1 : 0);
        const lean = wave > 0.6 ? 1 : wave < -0.9 ? -1 : 0;
        const tipY = seaEnd - height;
        ctx.fillStyle = GRASS_LIGHT;
        ctx.fillRect(x, tipY + 1, 1, height - 1);
        ctx.fillStyle = GRASS_TIP;
        ctx.fillRect(x + lean, tipY, 1, 1);
      }
    };

    const loop = (now: number) => {
      // Pixel art only needs ~20 fps; keeps the guest screen light on the GPU
      if (now - lastDraw >= 50) {
        draw(now);
        lastDraw = now;
      }
      rafId = requestAnimationFrame(loop);
    };

    build();
    draw(performance.now());
    if (!reduceMotion) rafId = requestAnimationFrame(loop);

    const ro = new ResizeObserver(() => {
      build();
      draw(performance.now());
    });
    ro.observe(canvas);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, []);

  return (
    <div className="absolute inset-0 pointer-events-none overflow-hidden select-none z-0" style={{ backgroundColor: '#79caf9' }}>
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="absolute inset-0 w-full h-full block"
        style={{ imageRendering: 'pixelated' }}
      />
    </div>
  );
});

SkyMeadowBackground.displayName = 'SkyMeadowBackground';

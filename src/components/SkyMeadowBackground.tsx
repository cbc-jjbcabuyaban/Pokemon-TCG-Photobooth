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
 * a travelling wind wave, the flying pair crossing the upper sky, and
 * sprites taking turns popping up out of the grass.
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
  let base = Math.max(3, Math.round(width * 0.42));
  for (let i = 0; i < puffCount; i++) {
    const t = puffCount === 1 ? 0.5 : i / (puffCount - 1);
    const hump = Math.sin(t * Math.PI); // taller in the middle
    const r = Math.max(2, Math.round((width / puffCount) * (0.55 + 0.35 * hump) + rand() * 2));
    puffs.push({ cx: Math.round(r + t * (width - 2 * r)), cy: base - Math.round(r * (0.45 + 0.4 * hump)), r });
  }
  // Make room above the tallest puff so no cloud gets a flat, cut-off top
  const topMost = Math.min(...puffs.map((p) => p.cy - p.r));
  const lift = topMost < 1 ? Math.ceil(1 - topMost) : 0;
  if (lift) {
    puffs.forEach((p) => (p.cy += lift));
    base += lift;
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
 * FLYING PAIR: the two flyers from the reference art cross the upper sky
 * in the reference formation (blue leads low-left, red trails high-right),
 * heading left and gently down, then rest off-screen before the next pass.
 * They are full-resolution images moved with CSS transforms, so the art
 * is shown exactly as supplied and moves smoothly at the display's frame rate.
 * ------------------------------------------------------------- */
const FLYER_BLUE_SRC = '/backgrounds/sky_flyer_blue.png'; // 175 x 94
const FLYER_RED_SRC = '/backgrounds/sky_flyer_red.png'; // 143 x 74
const FLYER_RED_SCALE = 143 / 175; // red's width relative to blue, as in the reference
const FLYER_RED_OFFSET = { x: 122 / 175, y: -64 / 175 }; // red's position from blue, in blue widths

/* -------------------------------------------------------------
 * GRASS PEEKERS: the four supplied sprites take turns popping up out of
 * the grass on either side of the card, wait a moment with a small hop,
 * then duck back down. A copy of the grass band is drawn in front of
 * them, so their feet stay hidden in the grass.
 * ------------------------------------------------------------- */
const PEEKERS = [
  { src: '/backgrounds/grass_pikachu.png', aspect: 348 / 399 },
  { src: '/backgrounds/grass_treecko.png', aspect: 331 / 364 },
  { src: '/backgrounds/grass_torchic.png', aspect: 203 / 302 },
  { src: '/backgrounds/grass_mudkip.png', aspect: 309 / 330 }
];
const PEEK_RISE = 0.55; // s
const PEEK_HOLD = 3.1; // s
const PEEK_SINK = 0.5; // s

interface Peek {
  index: number; // which sprite is up (or next)
  showing: boolean;
  start: number;
  next: number;
  x: number; // css px
  side: number; // alternates 0 = left of the card, 1 = right
}

interface Flight {
  active: boolean;
  start: number;
  duration: number;
  baseY: number; // css px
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
  const blueRef = useRef<HTMLImageElement | null>(null);
  const redRef = useRef<HTMLImageElement | null>(null);
  const grassRef = useRef<HTMLCanvasElement | null>(null);
  const peekBoxRef = useRef<HTMLDivElement | null>(null);
  const peekRefs = useRef<Array<HTMLImageElement | null>>([]);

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

    let cssW = 0;
    let cssH = 0;
    let flyerW = 160;
    const flight: Flight = { active: false, start: 0, duration: 1, baseY: 0, next: lastTime / 1000 + 2 };

    const hideFlyers = () => {
      for (const el of [blueRef.current, redRef.current]) if (el) el.style.visibility = 'hidden';
    };

    /** Moves the pair across the sky; called every animation frame for smooth motion. */
    const flyFlyers = (t: number) => {
      const blue = blueRef.current;
      const red = redRef.current;
      if (!blue || !red) return;
      if (!flight.active) {
        if (t < flight.next) return hideFlyers();
        flight.active = true;
        flight.start = t;
        const travel = cssW + 20 + flyerW * (1 + FLYER_RED_OFFSET.x) + 60;
        flight.duration = travel / Math.max(60, cssW / 15); // about 15-18 s per crossing
        flight.baseY = Math.max(flyerW * FLYER_RED_OFFSET.y * -1 + 96, cssH * (0.14 + Math.random() * 0.12));
      }
      const p = (t - flight.start) / flight.duration;
      if (p >= 1) {
        flight.active = false;
        flight.next = t + 5 + Math.random() * 6;
        return hideFlyers();
      }
      const startX = cssW + 20;
      const endX = -flyerW * (1 + FLYER_RED_OFFSET.x) - 60;
      const x = startX + (endX - startX) * p;
      const wave = p * Math.PI * 2.4;
      const by = flight.baseY + p * cssH * 0.07 + Math.sin(wave) * cssH * 0.012;
      blue.style.transform = `translate3d(${x.toFixed(1)}px, ${by.toFixed(1)}px, 0) rotate(${(Math.cos(wave) * 2).toFixed(2)}deg)`;
      const rx = x + flyerW * FLYER_RED_OFFSET.x;
      const ry = flight.baseY + flyerW * FLYER_RED_OFFSET.y + p * cssH * 0.07 + Math.sin(wave + 0.9) * cssH * 0.012;
      red.style.transform = `translate3d(${rx.toFixed(1)}px, ${ry.toFixed(1)}px, 0) rotate(${(Math.cos(wave + 0.9) * 2).toFixed(2)}deg)`;
      blue.style.visibility = 'visible';
      red.style.visibility = 'visible';
    };

    const grassCanvas = grassRef.current;
    const gctx = grassCanvas?.getContext('2d') ?? null;
    let peekH = 120; // css px
    let peekBottom = 0; // css px: sprites stand on the bottom edge of the grass band
    const peek: Peek = { index: 0, showing: false, start: 0, next: lastTime / 1000 + 1.5, x: 0, side: 0 };

    const easeOutBack = (x: number) => 1 + 2.2 * Math.pow(x - 1, 3) + 1.2 * Math.pow(x - 1, 2);

    /** One sprite at a time rises out of the grass, hops once, then ducks back down. */
    const peekFromGrass = (t: number) => {
      const imgs = peekRefs.current;
      if (!peek.showing) {
        if (t < peek.next) return;
        peek.showing = true;
        peek.start = t;
        peek.side = 1 - peek.side;
        const el = imgs[peek.index];
        const spriteW = peekH * PEEKERS[peek.index].aspect;
        // left or right of the card, clear of the screen edge
        const [from, to] = peek.side === 0 ? [0.05, 0.27] : [0.7, 0.93];
        peek.x = cssW * (from + Math.random() * (to - from)) - (peek.side === 1 ? spriteW : 0);
        if (el) el.style.visibility = 'visible';
      }
      const el = imgs[peek.index];
      const age = t - peek.start;
      const total = PEEK_RISE + PEEK_HOLD + PEEK_SINK;
      if (age >= total) {
        if (el) el.style.visibility = 'hidden';
        peek.showing = false;
        peek.index = (peek.index + 1) % PEEKERS.length;
        peek.next = t + 1.2 + Math.random() * 1.3;
        return;
      }
      let up: number; // 0 = hidden below the grass, 1 = fully up
      if (age < PEEK_RISE) up = easeOutBack(age / PEEK_RISE);
      else if (age < PEEK_RISE + PEEK_HOLD) up = 1;
      else up = 1 - Math.pow((age - PEEK_RISE - PEEK_HOLD) / PEEK_SINK, 2);
      // one small hop in the middle of the wait
      const hopT = (age - PEEK_RISE - 1.1) / 0.45;
      const hop = hopT > 0 && hopT < 1 ? Math.sin(hopT * Math.PI) * peekH * 0.08 : 0;
      const y = peekBottom - peekH + (1 - up) * (peekH + 8) - hop;
      if (el) el.style.transform = `translate3d(${peek.x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
    };

    const build = () => {
      const rect = canvas.getBoundingClientRect();
      cssW = rect.width;
      cssH = rect.height;
      flyerW = Math.round(Math.min(320, Math.max(150, cssW * 0.15)));
      if (blueRef.current) blueRef.current.style.width = `${flyerW}px`;
      if (redRef.current) redRef.current.style.width = `${Math.round(flyerW * FLYER_RED_SCALE)}px`;
      // One art pixel = 3-6 screen pixels, so the scene stays chunky on any display
      const pixel = Math.min(6, Math.max(3, Math.round(rect.width / 420)));
      w = Math.max(80, Math.ceil(rect.width / pixel));
      h = Math.max(60, Math.ceil(rect.height / pixel));
      canvas.width = w;
      canvas.height = h;
      ctx.imageSmoothingEnabled = false;
      if (grassCanvas && gctx) {
        grassCanvas.width = w;
        grassCanvas.height = h;
        gctx.imageSmoothingEnabled = false;
      }
      // Peekers stand in the grass band; the box clips them at its bottom edge
      peekBottom = (Math.round(GRASS_END * h) / h) * cssH;
      peekH = Math.round(Math.min(170, Math.max(90, cssH * 0.14)));
      if (peekBoxRef.current) peekBoxRef.current.style.height = `${peekBottom.toFixed(1)}px`;
      peekRefs.current.forEach((el) => {
        if (el) el.style.height = `${peekH}px`;
      });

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


      // Grass fringe, drawn on the front layer so peekers hide behind it:
      // the grass band, then blades poking up over the sea edge, swaying in a wind wave
      const seaEnd = Math.round(SEA_END * h);
      const g = gctx ?? ctx;
      if (gctx) {
        const bandH = Math.round(GRASS_END * h) + 3 - seaEnd;
        gctx.clearRect(0, 0, w, h);
        gctx.drawImage(staticLayer, 0, seaEnd, w, bandH, 0, seaEnd, w, bandH);
      }
      for (let x = 0; x < w; x++) {
        const wave = reduceMotion ? 0 : Math.sin(t * 1.6 - x * 0.09) + 0.5 * Math.sin(t * 2.9 - x * 0.23);
        const height = bladeHeights[x] + (wave > 1.1 ? 1 : 0);
        const lean = wave > 0.6 ? 1 : wave < -0.9 ? -1 : 0;
        const tipY = seaEnd - height;
        g.fillStyle = GRASS_LIGHT;
        g.fillRect(x, tipY + 1, 1, height - 1);
        g.fillStyle = GRASS_TIP;
        g.fillRect(x + lean, tipY, 1, 1);
      }
    };

    const loop = (now: number) => {
      flyFlyers(now / 1000);
      peekFromGrass(now / 1000);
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
      {[
        { ref: redRef, src: FLYER_RED_SRC },
        { ref: blueRef, src: FLYER_BLUE_SRC }
      ].map(({ ref, src }) => (
        <img
          key={src}
          ref={ref}
          src={src}
          alt=""
          aria-hidden="true"
          draggable={false}
          className="absolute left-0 top-0 h-auto max-w-none"
          style={{ visibility: 'hidden', willChange: 'transform', transformOrigin: '50% 50%' }}
        />
      ))}
      <div ref={peekBoxRef} className="absolute left-0 top-0 w-full overflow-hidden">
        {PEEKERS.map((p, i) => (
          <img
            key={p.src}
            ref={(el) => {
              peekRefs.current[i] = el;
            }}
            src={p.src}
            alt=""
            aria-hidden="true"
            draggable={false}
            className="absolute left-0 top-0 w-auto max-w-none"
            style={{ visibility: 'hidden', willChange: 'transform' }}
          />
        ))}
      </div>
      <canvas
        ref={grassRef}
        aria-hidden="true"
        className="absolute inset-0 w-full h-full block"
        style={{ imageRendering: 'pixelated' }}
      />
    </div>
  );
});

SkyMeadowBackground.displayName = 'SkyMeadowBackground';

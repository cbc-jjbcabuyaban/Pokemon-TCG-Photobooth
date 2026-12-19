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
const FLYER_PAIR_SRC = '/backgrounds/sky_flyer_pair.png?v=2'; // 24 frames x (152 x 136)
const FLYER_FRAMES = 24;
const FLYER_FPS = 12; // smooth 24-frame flying loop for the Latios & Latias pair
const FLYER_PAIR_ASPECT = 152 / 136;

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
const LEAFEON_PIXEL_SRC = '/backgrounds/grass_leafeon.png';
const MIMIKYU_PIXEL_SRC = '/backgrounds/grass_mimikyu.png';
const WALK_RIGHT_SRC = '/backgrounds/mimikyu_leafeon_walk_right.png';
const CUDDLE_PAIR_SRC = '/backgrounds/mimikyu_leafeon_cuddle.png';
const WALK_LEFT_SRC = '/backgrounds/mimikyu_leafeon_walk_left.png';
const WALK_FRAMES = 6;
const WALK_CELL_ASPECT = 159 / 143;
const WALK_FPS = 7;
const CUDDLE_FPS = 4.5;
const CUDDLE_HOLD_DUR = 4.6; // s staying in the open area cuddling with hearts
/** Random foreground Pokémon visitors — All 28 starters across Gen 1–9! */
const WALK_VISITORS = [
  // Gen 1 (20-frame: 6 walk-right + 8 emote + 6 walk-left)
  { id: 'bulbasaur', src: '/backgrounds/walk_bulbasaur.png?v=3', walkFrames: 6, idleFrames: 8 },
  { id: 'charmander', src: '/backgrounds/walk_charmander.png?v=3', walkFrames: 6, idleFrames: 8 },
  { id: 'squirtle', src: '/backgrounds/walk_squirtle.png?v=3', walkFrames: 6, idleFrames: 8 },
  { id: 'pikachu', src: '/backgrounds/walk_pikachu.png?v=3', walkFrames: 6, idleFrames: 8 },
  // Gen 2
  { id: 'chikorita', src: '/backgrounds/walk_chikorita.png?v=1', walkFrames: 2, idleFrames: 8 },
  { id: 'cyndaquil', src: '/backgrounds/walk_cyndaquil.png?v=1', walkFrames: 2, idleFrames: 8 },
  { id: 'totodile', src: '/backgrounds/walk_totodile.png?v=3', walkFrames: 6, idleFrames: 8 },
  // Gen 3
  { id: 'treecko', src: '/backgrounds/walk_treecko.png?v=3', walkFrames: 6, idleFrames: 8 },
  { id: 'torchic', src: '/backgrounds/walk_torchic.png?v=2', walkFrames: 4, idleFrames: 8 },
  { id: 'mudkip', src: '/backgrounds/walk_mudkip.png?v=2', walkFrames: 4, idleFrames: 8 },
  // Gen 4
  { id: 'turtwig', src: '/backgrounds/walk_turtwig.png?v=2', walkFrames: 4, idleFrames: 8 },
  { id: 'chimchar', src: '/backgrounds/walk_chimchar.png?v=2', walkFrames: 4, idleFrames: 8 },
  { id: 'piplup', src: '/backgrounds/walk_piplup.png?v=2', walkFrames: 4, idleFrames: 8 },
  // Gen 5
  { id: 'snivy', src: '/backgrounds/walk_snivy.png?v=2', walkFrames: 4, idleFrames: 8 },
  { id: 'tepig', src: '/backgrounds/walk_tepig.png?v=2', walkFrames: 4, idleFrames: 8 },
  { id: 'oshawott', src: '/backgrounds/walk_oshawott.png?v=2', walkFrames: 4, idleFrames: 8 },
  // Gen 6
  { id: 'chespin', src: '/backgrounds/walk_chespin.png?v=2', walkFrames: 4, idleFrames: 8 },
  // Fennekin's final sheet cells contain clipped ear/tuft pixels from neighboring poses.
  // Reuse its clean walk cycle on exit instead of sampling those cells.
  { id: 'fennekin', src: '/backgrounds/walk_fennekin.png?v=3', walkFrames: 4, idleFrames: 8, cleanExitFrames: true },
  { id: 'froakie', src: '/backgrounds/walk_froakie.png?v=2', walkFrames: 4, idleFrames: 8 },
  // Gen 7
  { id: 'rowlet', src: '/backgrounds/walk_rowlet.png?v=3', walkFrames: 4, idleFrames: 8 },
  { id: 'litten', src: '/backgrounds/walk_litten.png?v=4', walkFrames: 4, idleFrames: 8 },
  { id: 'popplio', src: '/backgrounds/walk_popplio.png?v=3', walkFrames: 4, idleFrames: 8 },
  // Gen 8
  { id: 'grookey', src: '/backgrounds/walk_grookey.png?v=2', walkFrames: 4, idleFrames: 8 },
  { id: 'scorbunny', src: '/backgrounds/walk_scorbunny.png?v=2', walkFrames: 4, idleFrames: 8 },
  { id: 'sobble', src: '/backgrounds/walk_sobble.png?v=2', walkFrames: 4, idleFrames: 8 },
  // Gen 9
  { id: 'sprigatito', src: '/backgrounds/walk_sprigatito.png?v=2', walkFrames: 4, idleFrames: 8 },
  { id: 'fuecoco', src: '/backgrounds/walk_fuecoco.png?v=2', walkFrames: 4, idleFrames: 8 },
  { id: 'quaxly', src: '/backgrounds/walk_quaxly.png?v=2', walkFrames: 4, idleFrames: 8 }
];
const VISITOR_SLOTS = 3; // up to 3 simultaneous starters on showcase screen (2 on sides during photo capture)
const VISITOR_CELL_ASPECT = 92 / 104;
const VISITOR_WALK_FPS_2F = 5.5;
const VISITOR_WALK_FPS_4F = 7.5;
const VISITOR_WALK_FPS_6F = 8.5;
const VISITOR_IDLE_FPS = 3.8;
const VISITOR_HOLD_DUR = 4.6; // s playing through the 8 expressive celebration frames in the open meadow
const TOTAL_PEEK_SLOTS = PEEKERS.length + 1; // 4 single grass peekers + 1 Leafeon & Mimikyu pair (alternates back peek & front visit)
const PAIR_PEEK_INDEX = PEEKERS.length;
const PEEK_RISE = 0.55; // s
const PEEK_HOLD = 3.1; // s
const PEEK_PAIR_HOLD = 4.4; // s (slightly longer so guests enjoy the floating hearts)
const PEEK_SINK = 0.5; // s

/** Crisp 8-bit pixel-art heart SVG matching the pixel-art meadow style */
const PixelHeart: React.FC<{ className?: string; fill?: string }> = ({
  className = 'w-6 h-6',
  fill = '#f43f5e'
}) => (
  <svg
    viewBox="0 0 11 10"
    className={className}
    style={{ shapeRendering: 'crispEdges' }}
    aria-hidden="true"
  >
    <path
      d="M2,0 h2 v1 h1 v1 h1 v-1 h1 v-1 h2 v1 h1 v1 h1 v3 h-1 v1 h-1 v1 h-1 v1 h-1 v1 h-1 v1 h-1 v-1 h-1 v-1 h-1 v-1 h-1 v-1 h-1 v-1 h-1 v-3 h1 v-1 h1 z"
      fill="#1e1b4b"
    />
    <path
      d="M2,1 h2 v1 h1 v1 h1 v-1 h1 v-1 h2 v1 h1 v3 h-1 v1 h-1 v1 h-1 v1 h-1 v1 h-1 v-1 h-1 v-1 h-1 v-1 h-1 v-1 h-1 v-3 h1 z"
      fill={fill}
    />
    <rect x="2" y="2" width="1" height="1" fill="#ffffff" />
    <rect x="3" y="2" width="1" height="1" fill="#fecdd3" />
  </svg>
);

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

interface SkyMeadowBackgroundProps {
  /** When true (e.g. Start/Showcase screen with no card/camera active), Pokémon can also walk to the center meadow. */
  allowCenterVisitors?: boolean;
}

export const SkyMeadowBackground: React.FC<SkyMeadowBackgroundProps> = memo(({ allowCenterVisitors = false }) => {
  const allowCenterRef = useRef<boolean>(allowCenterVisitors);
  allowCenterRef.current = allowCenterVisitors;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const flyerBoxRef = useRef<HTMLDivElement | null>(null);
  const flyerImgRef = useRef<HTMLImageElement | null>(null);
  const grassRef = useRef<HTMLCanvasElement | null>(null);
  const peekBoxRef = useRef<HTMLDivElement | null>(null);
  const peekRefs = useRef<Array<HTMLImageElement | null>>([]);
  const pairPeekRef = useRef<HTMLDivElement | null>(null);
  const pairHeartsRef = useRef<HTMLDivElement | null>(null);
  const walkPairRef = useRef<HTMLDivElement | null>(null);
  const walkRightImgRef = useRef<HTMLImageElement | null>(null);
  const cuddleImgRef = useRef<HTMLImageElement | null>(null);
  const walkLeftImgRef = useRef<HTMLImageElement | null>(null);
  const visitorBoxRefs = useRef<Array<HTMLDivElement | null>>([]);
  const visitorSlotImgRefs = useRef<Array<HTMLImageElement | null>>([]);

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
    let flyerW = 240;
    let flyerH = Math.round(flyerW / FLYER_PAIR_ASPECT);
    const flight: Flight = { active: false, start: 0, duration: 1, baseY: 0, next: lastTime / 1000 + 2 };

    const hideFlyers = () => {
      if (flyerBoxRef.current) flyerBoxRef.current.style.visibility = 'hidden';
    };

    /** Moves the Latios & Latias pair across the sky and animates their 24-frame flying loop. */
    const flyFlyers = (t: number) => {
      const box = flyerBoxRef.current;
      if (!box) return;
      if (!flight.active) {
        if (t < flight.next) return hideFlyers();
        flight.active = true;
        flight.start = t;
        const travel = cssW + 20 + flyerW + 60;
        flight.duration = travel / Math.max(60, cssW / 15); // about 15-18 s per crossing
        flight.baseY = Math.max(48, cssH * (0.1 + Math.random() * 0.12));
      }
      const age = t - flight.start;
      const p = age / flight.duration;
      if (p >= 1) {
        flight.active = false;
        flight.next = t + 5 + Math.random() * 6;
        return hideFlyers();
      }
      const frame = Math.floor(age * FLYER_FPS) % FLYER_FRAMES;
      if (flyerImgRef.current) {
        flyerImgRef.current.style.transform = `translate3d(${-(frame * flyerW)}px, 0, 0)`;
      }
      const startX = cssW + 20;
      const endX = -flyerW - 60;
      const x = startX + (endX - startX) * p;
      const wave = p * Math.PI * 2.4;
      const by = flight.baseY + p * cssH * 0.07 + Math.sin(wave) * cssH * 0.012;
      box.style.transform = `translate3d(${x.toFixed(1)}px, ${by.toFixed(1)}px, 0) rotate(${(Math.cos(wave) * 2).toFixed(2)}deg)`;
      box.style.visibility = 'visible';
    };

    const grassCanvas = grassRef.current;
    const gctx = grassCanvas?.getContext('2d') ?? null;
    let peekH = 120; // css px
    let peekBottom = 0; // css px: sprites stand on the bottom edge of the grass band
    let walkH = 175; // css px: foreground walking Mimikyu & Leafeon height
    let walkW = Math.round(walkH * WALK_CELL_ASPECT);
    let visitorH = 148; // css px: random foreground starter visitor height
    let visitorW = Math.round(visitorH * VISITOR_CELL_ASPECT);
    const peek: Peek = { index: PAIR_PEEK_INDEX, showing: false, start: 0, next: lastTime / 1000 + 0.8, x: 0, side: 0 };
    // Alternates Mimikyu & Leafeon between foreground 3-phase visit (in front) and grass peek (at the back)
    let nextPairIsFrontWalk = true;
    let currentPairIsFrontWalk = false;
    let walkSide: 0 | 1 = 0; // 0 = enter from left, 1 = enter from right
    let walkRestX = 48;
    let walkTravelDur = 2.4;

    // Multiple simultaneous random foreground starter visitors (guaranteed non-overlapping with each other & Mimikyu/Leafeon)
    const visitors = Array.from({ length: VISITOR_SLOTS }, (_, slotIdx) => ({
      active: false,
      index: (slotIdx * 2) % WALK_VISITORS.length,
      lastIndex: -1,
      side: (slotIdx % 2) as 0 | 1,
      start: 0,
      next: lastTime / 1000 + (slotIdx === 0 ? 0.9 + Math.random() * 0.9 : slotIdx === 1 ? 2.1 + Math.random() * 1.4 : 3.2 + Math.random() * 1.6),
      restX: 48,
      depthOffset: 0,
      travelDur: 2.2
    }));

    const SPOT_GAP_PX = 24;

    /** Collects horizontal intervals currently claimed by all active foreground sprites (Mimikyu/Leafeon + all starter slots). */
    const getOccupiedRanges = (excludeId: string): Array<[number, number]> => {
      const ranges: Array<[number, number]> = [];
      if (excludeId !== 'pair' && peek.showing && peek.index === PAIR_PEEK_INDEX && currentPairIsFrontWalk) {
        ranges.push([walkRestX - SPOT_GAP_PX, walkRestX + walkW + SPOT_GAP_PX]);
      }
      for (let i = 0; i < VISITOR_SLOTS; i++) {
        if (excludeId === `visitor-${i}`) continue;
        if (visitors[i].active) {
          ranges.push([visitors[i].restX - SPOT_GAP_PX, visitors[i].restX + visitorW + SPOT_GAP_PX]);
        }
      }
      return ranges;
    };

    /** Picks a non-overlapping horizontal resting spot across allowed meadow zones (includes center when camera/card is inactive). */
    const pickNonOverlappingSpot = (
      spriteW: number,
      excludeId: string,
      allowCenter: boolean
    ): { x: number; side: 0 | 1 } | null => {
      const occupied = getOccupiedRanges(excludeId);
      const minEdge = 12;
      const maxEdge = Math.max(minEdge, cssW - spriteW - 12);

      const bands: Array<[number, number]> = [];
      const leftMax = Math.max(minEdge, Math.min(maxEdge, cssW * 0.25 - spriteW));
      const rightMin = Math.min(maxEdge, Math.max(minEdge, cssW * 0.75));
      bands.push([minEdge, leftMax]);
      bands.push([rightMin, maxEdge]);
      if (allowCenter) {
        const cMin = Math.max(minEdge, cssW * 0.27);
        const cMax = Math.max(cMin, Math.min(maxEdge, cssW * 0.73 - spriteW));
        bands.push([cMin, cMax]);
      }

      // Try up to 28 random candidates across shuffled zones
      for (let attempt = 0; attempt < 28; attempt++) {
        const band = bands[Math.floor(Math.random() * bands.length)];
        const candX = Math.round(band[0] + Math.random() * Math.max(0, band[1] - band[0]));
        const overlaps = occupied.some(([a, b]) => candX < b && candX + spriteW > a);
        if (!overlaps) {
          const center = candX + spriteW * 0.5;
          const side: 0 | 1 = center < cssW * 0.5 ? 0 : 1;
          return { x: candX, side };
        }
      }
      return null;
    };

    const setVisitorSprite = (slotIdx: number, activeIdx: number, frame: number) => {
      const imgEl = visitorSlotImgRefs.current[slotIdx];
      const spec = WALK_VISITORS[activeIdx];
      if (!imgEl || !spec) return;
      const totalFrames = spec.walkFrames * 2 + spec.idleFrames;
      if (imgEl.dataset.visitorId !== spec.id) {
        imgEl.dataset.visitorId = spec.id;
        imgEl.src = spec.src;
      }
      imgEl.style.width = `${visitorW * totalFrames}px`;
      imgEl.style.height = `${visitorH}px`;
      imgEl.style.visibility = 'visible';
      imgEl.style.transform = `translate3d(${-(frame * visitorW)}px, 0, 0)`;
    };

    /** Up to 2-3 random Gen 1 & Gen 2 starter Pokémon visit simultaneously in non-overlapping spots (including center on the Start screen). */
    const updateRandomVisitors = (t: number) => {
      if (WALK_VISITORS.length === 0) return;
      const allowCenter = allowCenterRef.current;

      for (let slotIdx = 0; slotIdx < VISITOR_SLOTS; slotIdx++) {
        const v = visitors[slotIdx];
        const box = visitorBoxRefs.current[slotIdx];
        if (!box) continue;

        if (!v.active) {
          // Slot 2 only activates on the wide-open Showcase/Start screen (when center meadow is available)
          if (slotIdx >= 2 && !allowCenter) continue;
          if (t < v.next) continue;

          const spot = pickNonOverlappingSpot(visitorW, `visitor-${slotIdx}`, allowCenter);
          if (!spot) {
            v.next = t + 0.8;
            continue;
          }

          v.active = true;
          v.start = t;
          v.restX = spot.x;
          v.side = spot.side;
          v.depthOffset = Math.round((Math.random() - 0.5) * 22);

          // Exclude any Pokémon currently active in another slot and avoid immediate repeat
          const otherActiveIds = new Set(
            visitors.filter((_, j) => j !== slotIdx && visitors[j].active).map((o) => o.index)
          );
          const candidates = WALK_VISITORS.map((_, idx) => idx).filter(
            (idx) => !otherActiveIds.has(idx) && idx !== v.lastIndex
          );
          const pool = candidates.length > 0
            ? candidates
            : WALK_VISITORS.map((_, idx) => idx).filter((idx) => !otherActiveIds.has(idx));
          const chosen = pool[Math.floor(Math.random() * pool.length)] ?? 0;
          v.index = chosen;
          v.lastIndex = chosen;

          const edgeX = v.side === 0 ? -visitorW - 12 : cssW + 12;
          const dist = Math.abs(v.restX - edgeX);
          v.travelDur = Math.max(1.5, Math.min(3.8, dist / 120));
          box.style.visibility = 'visible';
        }

        const age = t - v.start;
        const enterEnd = v.travelDur;
        const holdEnd = enterEnd + VISITOR_HOLD_DUR;
        const exitEnd = holdEnd + v.travelDur;

        if (age >= exitEnd) {
          box.style.visibility = 'hidden';
          const imgEl = visitorSlotImgRefs.current[slotIdx];
          if (imgEl) imgEl.style.visibility = 'hidden';
          v.active = false;
          v.next = t + 1.8 + Math.random() * 3.0;
          continue;
        }

        const edgeX = v.side === 0 ? -visitorW - 12 : cssW + 12;
        const baseY = Math.max(
          cssH * 0.54,
          Math.min(cssH - visitorH - 104, peekBottom - visitorH * 0.68 + v.depthOffset)
        );

        const spec = WALK_VISITORS[v.index] || WALK_VISITORS[0];
        const walkFps =
          spec.walkFrames >= 6
            ? VISITOR_WALK_FPS_6F
            : spec.walkFrames >= 4
            ? VISITOR_WALK_FPS_4F
            : VISITOR_WALK_FPS_2F;
        const leftWalkOffset = spec.walkFrames + spec.idleFrames;

        let x = v.restX;
        let y = baseY;
        let frame = spec.walkFrames;

        if (age < enterEnd) {
          const p = age / v.travelDur;
          x = edgeX + (v.restX - edgeX) * p;
          y = baseY - Math.abs(Math.sin(age * Math.PI * 3.2)) * 2.5;
          const step = Math.floor(age * walkFps) % spec.walkFrames;
          frame = v.side === 0 ? step : leftWalkOffset + step;
        } else if (age < holdEnd) {
          const holdAge = age - enterEnd;
          x = v.restX;
          y = baseY;
          // Cycle through all 8 expressive emote/play frames
          frame = spec.walkFrames + (Math.floor(holdAge * VISITOR_IDLE_FPS) % spec.idleFrames);
        } else {
          const exitAge = age - holdEnd;
          const p = exitAge / v.travelDur;
          x = v.restX + (edgeX - v.restX) * p;
          y = baseY - Math.abs(Math.sin(exitAge * Math.PI * 3.2)) * 2.5;
          const step = Math.floor(exitAge * walkFps) % spec.walkFrames;
          frame = spec.cleanExitFrames
            ? step
            : v.side === 0
            ? leftWalkOffset + step
            : step; // use clean entry poses for sheets with clipped exit cells
        }

        setVisitorSprite(slotIdx, v.index, frame);
        box.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
        // 2.5D Y-sort: sprites standing lower on screen (larger footY) always render in front of higher/farther sprites
        box.style.zIndex = String(Math.round(y + visitorH));
      }
    };

    const easeOutBack = (x: number) => 1 + 2.2 * Math.pow(x - 1, 3) + 1.2 * Math.pow(x - 1, 2);

    const setWalkSheet = (which: 'right' | 'cuddle' | 'left', frame: number) => {
      const rightEl = walkRightImgRef.current;
      const cuddleEl = cuddleImgRef.current;
      const leftEl = walkLeftImgRef.current;
      const shift = `translate3d(${-(frame * walkW)}px, 0, 0)`;
      if (rightEl) {
        rightEl.style.visibility = which === 'right' ? 'visible' : 'hidden';
        if (which === 'right') rightEl.style.transform = shift;
      }
      if (cuddleEl) {
        cuddleEl.style.visibility = which === 'cuddle' ? 'visible' : 'hidden';
        if (which === 'cuddle') cuddleEl.style.transform = shift;
      }
      if (leftEl) {
        leftEl.style.visibility = which === 'left' ? 'visible' : 'hidden';
        if (which === 'left') leftEl.style.transform = shift;
      }
    };

    /** Grass peekers take turns rising out of the back grass; Mimikyu & Leafeon cycle between peeking at the back and visiting in front. */
    const peekFromGrass = (t: number) => {
      const imgs = peekRefs.current;
      const pairEl = pairPeekRef.current;
      const heartsEl = pairHeartsRef.current;
      const walkEl = walkPairRef.current;
      const isPair = peek.index === PAIR_PEEK_INDEX;

      if (!peek.showing) {
        if (t < peek.next) return;
        peek.showing = true;
        peek.start = t;
        peek.side = Math.random() < 0.5 ? 0 : 1;

        if (isPair) {
          currentPairIsFrontWalk = nextPairIsFrontWalk;
          nextPairIsFrontWalk = !nextPairIsFrontWalk;
          if (currentPairIsFrontWalk) {
            // Find a non-overlapping foreground spot (can also use center meadow on Start/Showcase screen)
            const spot = pickNonOverlappingSpot(walkW, 'pair', allowCenterRef.current);
            if (!spot) {
              // Wait briefly if all foreground spots are momentarily occupied
              peek.showing = false;
              nextPairIsFrontWalk = true;
              peek.next = t + 0.8;
              return;
            }
            walkRestX = spot.x;
            walkSide = spot.side;
            const edgeX = walkSide === 0 ? -walkW - 12 : cssW + 12;
            const dist = Math.abs(walkRestX - edgeX);
            walkTravelDur = Math.max(1.6, Math.min(3.8, dist / 120));
            if (walkEl) walkEl.style.visibility = 'visible';
            if (pairEl) pairEl.style.visibility = 'hidden';
          } else {
            const spriteW = peekH * 3.1;
            const [from, to] = peek.side === 0 ? [0.04, 0.25] : [0.73, 0.94];
            peek.x = Math.max(
              8,
              Math.min(cssW - spriteW - 8, cssW * (from + Math.random() * (to - from)) - (peek.side === 1 ? spriteW : 0))
            );
            if (pairEl) pairEl.style.visibility = 'visible';
            if (heartsEl) heartsEl.style.opacity = '0';
            if (walkEl) walkEl.style.visibility = 'hidden';
          }
        } else {
          const spriteW = peekH * PEEKERS[peek.index].aspect;
          const [from, to] = peek.side === 0 ? [0.04, 0.25] : [0.73, 0.94];
          peek.x = Math.max(
            8,
            Math.min(cssW - spriteW - 8, cssW * (from + Math.random() * (to - from)) - (peek.side === 1 ? spriteW : 0))
          );
          const el = imgs[peek.index];
          if (el) el.style.visibility = 'visible';
        }
      }

      const age = t - peek.start;

      // Foreground Mimikyu & Leafeon 3-phase visit (shown in front):
      // Left entry:  1st (walk_right) -> 2nd (cuddle in open area) -> 3rd (walk_left exit)
      // Right entry: 3rd (walk_left)  -> 2nd (cuddle in open area) -> 1st (walk_right exit)
      if (isPair && currentPairIsFrontWalk) {
        const enterEnd = walkTravelDur;
        const holdEnd = enterEnd + CUDDLE_HOLD_DUR;
        const exitEnd = holdEnd + walkTravelDur;

        if (age >= exitEnd) {
          if (walkEl) walkEl.style.visibility = 'hidden';
          walkSide = walkSide === 0 ? 1 : 0;
          peek.showing = false;
          peek.index = (peek.index + 1) % TOTAL_PEEK_SLOTS;
          peek.next = t + 1.4 + Math.random() * 2.2;
          return;
        }

        const edgeX = walkSide === 0 ? -walkW - 12 : cssW + 12;
        // On Start screen (no bottom bar), sit comfortably in the foreground meadow; during active steps, stay clear above the bottom UI bar
        const bottomClearance = allowCenterRef.current ? Math.max(24, cssH * 0.03) : 120;
        const baseY = Math.max(
          cssH * 0.52,
          Math.min(cssH - walkH - bottomClearance, peekBottom - walkH * 0.65)
        );

        let x = walkRestX;
        let y = baseY;

        if (age < enterEnd) {
          const p = age / walkTravelDur;
          x = edgeX + (walkRestX - edgeX) * p;
          y = baseY - Math.abs(Math.sin(age * Math.PI * 3.5)) * 2.5;
          const frame = Math.floor(age * WALK_FPS) % WALK_FRAMES;
          setWalkSheet(walkSide === 0 ? 'right' : 'left', frame);
        } else if (age < holdEnd) {
          const holdAge = age - enterEnd;
          x = walkRestX;
          y = baseY;
          const frame = Math.floor(holdAge * CUDDLE_FPS) % WALK_FRAMES;
          setWalkSheet('cuddle', frame);
        } else {
          const exitAge = age - holdEnd;
          const p = exitAge / walkTravelDur;
          x = walkRestX + (edgeX - walkRestX) * p;
          y = baseY - Math.abs(Math.sin(exitAge * Math.PI * 3.5)) * 2.5;
          const frame = Math.floor(exitAge * WALK_FPS) % WALK_FRAMES;
          setWalkSheet(walkSide === 0 ? 'left' : 'right', frame);
        }

        if (walkEl) {
          walkEl.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
          // 2.5D Y-sort by foot position so closer (lower) sprites naturally render in front of farther (higher) sprites
          walkEl.style.zIndex = String(Math.round(y + walkH));
        }
        return;
      }

      const hold = isPair ? PEEK_PAIR_HOLD : PEEK_HOLD;
      const total = PEEK_RISE + hold + PEEK_SINK;
      if (age >= total) {
        if (isPair) {
          if (pairEl) pairEl.style.visibility = 'hidden';
          if (heartsEl) heartsEl.style.opacity = '0';
        } else {
          const el = imgs[peek.index];
          if (el) el.style.visibility = 'hidden';
        }
        peek.showing = false;
        peek.index = (peek.index + 1) % TOTAL_PEEK_SLOTS;
        peek.next = t + 1.4 + Math.random() * 2.2;
        return;
      }

      let up: number; // 0 = hidden below the grass, 1 = fully up
      if (age < PEEK_RISE) up = easeOutBack(age / PEEK_RISE);
      else if (age < PEEK_RISE + hold) up = 1;
      else up = 1 - Math.pow((age - PEEK_RISE - hold) / PEEK_SINK, 2);

      // Cute hop in the middle of the hold
      const hopT = (age - PEEK_RISE - 1.1) / 0.45;
      const hop = hopT > 0 && hopT < 1 ? Math.sin(hopT * Math.PI) * peekH * 0.08 : 0;

      if (isPair) {
        const pairH = peekH * 2.15; // larger pair sprites + headroom above for floating 8-bit hearts
        const y = peekBottom - pairH + (1 - up) * (pairH + 12) - hop;
        if (pairEl) pairEl.style.transform = `translate3d(${peek.x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
        if (heartsEl) {
          const showHearts = age >= PEEK_RISE * 0.85 && age <= PEEK_RISE + hold - 0.15;
          heartsEl.style.opacity = showHearts ? '1' : '0';
        }
      } else {
        const el = imgs[peek.index];
        const y = peekBottom - peekH + (1 - up) * (peekH + 8) - hop;
        if (el) el.style.transform = `translate3d(${peek.x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
      }
    };

    const build = () => {
      const rect = canvas.getBoundingClientRect();
      cssW = rect.width;
      cssH = rect.height;
      flyerW = Math.round(Math.min(440, Math.max(210, cssW * 0.21)));
      flyerH = Math.round(flyerW / FLYER_PAIR_ASPECT);
      if (flyerBoxRef.current) {
        flyerBoxRef.current.style.width = `${flyerW}px`;
        flyerBoxRef.current.style.height = `${flyerH}px`;
      }
      if (flyerImgRef.current) {
        flyerImgRef.current.style.width = `${flyerW * FLYER_FRAMES}px`;
        flyerImgRef.current.style.height = `${flyerH}px`;
      }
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
      // Peekers & foreground visitors scale proportionally up on large fullscreen TVs/monitors
      peekBottom = (Math.round(GRASS_END * h) / h) * cssH;
      peekH = Math.round(Math.min(240, Math.max(95, cssH * 0.15)));
      if (peekBoxRef.current) peekBoxRef.current.style.height = `${peekBottom.toFixed(1)}px`;
      peekRefs.current.forEach((el) => {
        if (el) el.style.height = `${peekH}px`;
      });
      if (pairPeekRef.current) {
        pairPeekRef.current.style.width = `${Math.round(peekH * 3.1)}px`;
        pairPeekRef.current.style.height = `${Math.round(peekH * 2.15)}px`;
      }
      walkH = Math.round(Math.min(310, Math.max(125, peekH * 1.48)));
      walkW = Math.round(walkH * WALK_CELL_ASPECT);
      if (walkPairRef.current) {
        walkPairRef.current.style.width = `${walkW}px`;
        walkPairRef.current.style.height = `${walkH}px`;
      }
      for (const imgEl of [walkRightImgRef.current, cuddleImgRef.current, walkLeftImgRef.current]) {
        if (imgEl) {
          imgEl.style.width = `${walkW * WALK_FRAMES}px`;
          imgEl.style.height = `${walkH}px`;
        }
      }
      visitorH = Math.round(Math.min(250, Math.max(108, peekH * 1.22)));
      visitorW = Math.round(visitorH * VISITOR_CELL_ASPECT);
      visitorBoxRefs.current.forEach((box) => {
        if (box) {
          box.style.width = `${visitorW}px`;
          box.style.height = `${visitorH}px`;
        }
      });
      visitorSlotImgRefs.current.forEach((imgEl, slotIdx) => {
        if (imgEl) {
          const spec = WALK_VISITORS[visitors[slotIdx]?.index ?? 0];
          const totalFrames = spec ? spec.walkFrames * 2 + spec.idleFrames : 12;
          imgEl.style.width = `${visitorW * totalFrames}px`;
          imgEl.style.height = `${visitorH}px`;
        }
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
      updateRandomVisitors(now / 1000);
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
    <>
      <div className="absolute inset-0 pointer-events-none overflow-hidden select-none z-0" style={{ backgroundColor: '#79caf9' }}>
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="absolute inset-0 w-full h-full block"
        style={{ imageRendering: 'pixelated' }}
      />
      <div
        ref={flyerBoxRef}
        aria-hidden="true"
        className="absolute left-0 top-0 overflow-hidden"
        style={{ visibility: 'hidden', willChange: 'transform', transformOrigin: '50% 50%' }}
      >
        <img
          ref={flyerImgRef}
          src={FLYER_PAIR_SRC}
          alt=""
          draggable={false}
          className="absolute left-0 top-0 block max-w-none"
          style={{ willChange: 'transform' }}
        />
      </div>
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
        {/* Leafeon & Mimikyu pixel-art pair peeking together out of the grass with floating 8-bit hearts */}
        <div
          ref={pairPeekRef}
          aria-hidden="true"
          className="absolute left-0 top-0 flex flex-col items-center justify-end"
          style={{ visibility: 'hidden', willChange: 'transform' }}
        >
          {/* Floating 8-bit hearts above them */}
          <div
            ref={pairHeartsRef}
            className="relative w-full flex-1 flex items-end justify-center transition-opacity duration-300 z-10"
            style={{ opacity: 0, marginBottom: '-12%' }}
          >
            <div className="absolute bottom-0 left-1/2 -translate-x-1/2 animate-flirt-heart-main">
              <PixelHeart className="w-7 h-7 sm:w-9 sm:h-9" fill="#f43f5e" />
            </div>
            <div className="absolute bottom-1 left-[28%] animate-flirt-heart-left">
              <PixelHeart className="w-5 h-5 sm:w-6 sm:h-6" fill="#fb7185" />
            </div>
            <div className="absolute bottom-1 right-[28%] animate-flirt-heart-right">
              <PixelHeart className="w-5 h-5 sm:w-6 sm:h-6" fill="#fda4af" />
            </div>
          </div>

          {/* Leafeon (facing right) & Mimikyu (facing left) pixel sprites standing in the grass */}
          <div
            className="flex items-end justify-center w-full"
            style={{ height: '77%', transform: 'translateY(10%)' }}
          >
            <img
              src={LEAFEON_PIXEL_SRC}
              alt=""
              draggable={false}
              className="h-full w-auto object-contain animate-flirt-nuzzle-left"
              style={{ imageRendering: 'pixelated', transform: 'scaleX(-1)', marginRight: '-14%' }}
            />
            <img
              src={MIMIKYU_PIXEL_SRC}
              alt=""
              draggable={false}
              className="h-[92%] w-auto object-contain animate-flirt-nuzzle-right"
              style={{ imageRendering: 'pixelated', marginLeft: '-14%' }}
            />
          </div>
        </div>
      </div>
      <canvas
        ref={grassRef}
        aria-hidden="true"
        className="absolute inset-0 w-full h-full block"
        style={{ imageRendering: 'pixelated' }}
      />
      </div>
      {/* Unified 2.5D Y-sorted foreground layer (z-30): sprites lower on screen (closer) always render in front of higher (farther) sprites */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden select-none z-30" aria-hidden="true">
        {Array.from({ length: VISITOR_SLOTS }, (_, slotIdx) => (
          <div
            key={`visitor-slot-${slotIdx}`}
            ref={(el) => {
              visitorBoxRefs.current[slotIdx] = el;
            }}
            className="absolute left-0 top-0 overflow-hidden"
            style={{ visibility: 'hidden', willChange: 'transform' }}
          >
            <img
              ref={(el) => {
                visitorSlotImgRefs.current[slotIdx] = el;
              }}
              src={WALK_VISITORS[0].src}
              alt=""
              draggable={false}
              className="absolute left-0 top-0 block max-w-none"
              style={{ visibility: 'hidden', imageRendering: 'pixelated', willChange: 'transform' }}
            />
          </div>
        ))}

        <div
          ref={walkPairRef}
          className="absolute left-0 top-0 overflow-hidden"
          style={{ visibility: 'hidden', willChange: 'transform' }}
        >
          <img
            ref={walkRightImgRef}
            src={WALK_RIGHT_SRC}
            alt=""
            draggable={false}
            className="absolute left-0 top-0 block max-w-none"
            style={{ visibility: 'hidden', imageRendering: 'pixelated', willChange: 'transform' }}
          />
          <img
            ref={cuddleImgRef}
            src={CUDDLE_PAIR_SRC}
            alt=""
            draggable={false}
            className="absolute left-0 top-0 block max-w-none"
            style={{ visibility: 'hidden', imageRendering: 'pixelated', willChange: 'transform' }}
          />
          <img
            ref={walkLeftImgRef}
            src={WALK_LEFT_SRC}
            alt=""
            draggable={false}
            className="absolute left-0 top-0 block max-w-none"
            style={{ visibility: 'hidden', imageRendering: 'pixelated', willChange: 'transform' }}
          />
        </div>
      </div>
    </>
  );
});

SkyMeadowBackground.displayName = 'SkyMeadowBackground';

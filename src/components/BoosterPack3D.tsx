import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';

interface Props {
  artworkUrl?: string | null;
  eventLogoUrl?: string | null;
  coupleNames?: string;
  opening: boolean;
  ripProgress?: number;
  ripDir?: 'ltr' | 'rtl';
  isDragging?: boolean;
  onPointerDown?: (e: React.PointerEvent<HTMLDivElement>) => void;
  onPointerMove?: (e: React.PointerEvent<HTMLDivElement>) => void;
  onPointerUp?: (e: React.PointerEvent<HTMLDivElement>) => void;
  onPointerCancel?: (e: React.PointerEvent<HTMLDivElement>) => void;
}

const PACK_WIDTH = 2.45;
const PACK_HEIGHT = 4.25;
const TEAR_V = 0.855; // Normalized V where top tear strip meets the main pouch
const SEAL_BOTTOM_V = 0.115;
const SEAL_TOP_V = 0.885;

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Computes half-thickness Z at normalized (u, v) on the booster pack pouch.
 * Produces a plump pillowed center that pinches cleanly into flat, ribbed top/bottom crimp seals.
 */
function evaluatePackHalfZ(u: number, v: number): number {
  const xNorm = u * 2 - 1; // -1..1
  const absX = Math.abs(xNorm);

  // Horizontal pillow profile: plump across center, smoothly pinched at left/right edges
  const xProfile = Math.pow(Math.max(0, 1 - Math.pow(absX, 2.35)), 0.62);

  // Vertical pillow profile: flat in top & bottom crimp zones, smooth transition into plump body
  const bottomRise = smoothstep(SEAL_BOTTOM_V - 0.015, SEAL_BOTTOM_V + 0.11, v);
  const topFall = 1 - smoothstep(SEAL_TOP_V - 0.11, SEAL_TOP_V + 0.015, v);
  const yProfile = bottomRise * topFall;

  // Base pillow thickness (where the cards sit inside)
  const pillowZ = 0.235 * xProfile * Math.pow(yProfile, 0.72);

  // Subtle foil pinch tension folds just inside the top & bottom seals
  const nearBottomCrease = Math.exp(-Math.pow((v - (SEAL_BOTTOM_V + 0.045)) / 0.032, 2));
  const nearTopCrease = Math.exp(-Math.pow((v - (SEAL_TOP_V - 0.045)) / 0.032, 2));
  const creaseRipple =
    (nearBottomCrease + nearTopCrease) *
    (1 - absX * 0.6) *
    Math.sin(u * Math.PI * 10) *
    0.009;

  // Vertical crimp ridges in the top & bottom heat-sealed bands
  const inBottomSeal = 1 - smoothstep(SEAL_BOTTOM_V - 0.01, SEAL_BOTTOM_V + 0.018, v);
  const inTopSeal = smoothstep(SEAL_TOP_V - 0.018, SEAL_TOP_V + 0.01, v);
  const sealMask = Math.max(inBottomSeal, inTopSeal);
  const crimpWave = sealMask * (0.014 + 0.011 * Math.sin(u * Math.PI * 46));

  // Minimum foil thickness so front & back never z-fight
  const baseFoil = 0.012;
  return baseFoil + pillowZ + creaseRipple + crimpWave;
}

/**
 * Builds a closed, smooth 3D foil pouch mesh for a vertical slice [vMin, vMax] of the pack.
 * Uses shared UVs [0..1] across the full pack so artwork maps seamlessly across the tear line.
 */
function createPackSliceGeometry(
  vMin: number,
  vMax: number,
  cols: number,
  rows: number,
  options: { serrateTop?: boolean; serrateBottom?: boolean; openBottom?: boolean; openTop?: boolean } = {}
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const gridStride = cols + 1;
  const frontOffset = 0;
  const backOffset = (rows + 1) * gridStride;

  const evalPos = (u: number, v: number, side: 1 | -1): [number, number, number] => {
    // Slight inward taper at the very top/bottom crimp corners for authentic pouch silhouette
    const x = (u - 0.5) * PACK_WIDTH;
    let y = (v - 0.5) * PACK_HEIGHT;

    // Fine serrated/zigzag cut along the outer top & bottom edges
    if (options.serrateTop && v > 0.992) {
      const tooth = Math.abs(((u * 26) % 1) * 2 - 1); // 0..1 triangle wave
      y -= tooth * 0.042;
    } else if (options.serrateBottom && v < 0.008) {
      const tooth = Math.abs(((u * 26) % 1) * 2 - 1);
      y += tooth * 0.042;
    }

    let z = evaluatePackHalfZ(u, v) * side;

    // Subtle vertical center fin-seal ridge on the back of the pack
    if (side === -1) {
      const fin = Math.exp(-Math.pow((u - 0.5) / 0.025, 2)) * 0.018;
      z -= fin;
    }

    return [x, y, z];
  };

  // Front shell vertices (side = +1)
  for (let r = 0; r <= rows; r++) {
    const v = vMin + (r / rows) * (vMax - vMin);
    for (let c = 0; c <= cols; c++) {
      const u = c / cols;
      const [x, y, z] = evalPos(u, v, 1);
      positions.push(x, y, z);
      uvs.push(u, v);
    }
  }

  // Back shell vertices (side = -1)
  for (let r = 0; r <= rows; r++) {
    const v = vMin + (r / rows) * (vMax - vMin);
    for (let c = 0; c <= cols; c++) {
      const u = c / cols;
      const [x, y, z] = evalPos(u, v, -1);
      positions.push(x, y, z);
      uvs.push(1 - u, v);
    }
  }

  // Front faces (CCW)
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const a = frontOffset + r * gridStride + c;
      const b = a + 1;
      const d = a + gridStride;
      const e = d + 1;
      indices.push(a, b, e, a, e, d);
    }
  }

  // Back faces (reversed winding)
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const a = backOffset + r * gridStride + c;
      const b = a + 1;
      const d = a + gridStride;
      const e = d + 1;
      indices.push(a, e, b, a, d, e);
    }
  }

  // Stitch left edge (c = 0) & right edge (c = cols)
  for (let r = 0; r < rows; r++) {
    const fl0 = frontOffset + r * gridStride;
    const fl1 = frontOffset + (r + 1) * gridStride;
    const bl0 = backOffset + r * gridStride;
    const bl1 = backOffset + (r + 1) * gridStride;
    indices.push(fl0, fl1, bl1, fl0, bl1, bl0);

    const fr0 = frontOffset + r * gridStride + cols;
    const fr1 = frontOffset + (r + 1) * gridStride + cols;
    const br0 = backOffset + r * gridStride + cols;
    const br1 = backOffset + (r + 1) * gridStride + cols;
    indices.push(fr0, br1, fr1, fr0, br0, br1);
  }

  // Stitch bottom edge (r = 0) unless open
  if (!options.openBottom) {
    for (let c = 0; c < cols; c++) {
      const f0 = frontOffset + c;
      const f1 = frontOffset + c + 1;
      const b0 = backOffset + c;
      const b1 = backOffset + c + 1;
      indices.push(f0, b1, f1, f0, b0, b1);
    }
  }

  // Stitch top edge (r = rows) unless open
  if (!options.openTop) {
    for (let c = 0; c < cols; c++) {
      const f0 = frontOffset + rows * gridStride + c;
      const f1 = frontOffset + rows * gridStride + c + 1;
      const b0 = backOffset + rows * gridStride + c;
      const b1 = backOffset + rows * gridStride + c + 1;
      indices.push(f0, f1, b1, f0, b1, b0);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates a studio softbox PMREM environment texture so metallic foil reflects crisp studio highlights.
 */
function createStudioEnvironment(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x0b1020);

  const addPanel = (
    w: number,
    h: number,
    color: number,
    intensity: number,
    pos: [number, number, number],
    lookAt: [number, number, number] = [0, 0, 0]
  ) => {
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(color).multiplyScalar(intensity),
      side: THREE.DoubleSide
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    mesh.position.set(...pos);
    mesh.lookAt(...lookAt);
    envScene.add(mesh);
  };

  // Overhead softbox
  addPanel(14, 8, 0xffffff, 2.2, [0, 9, 4]);
  // Key front-left soft strip
  addPanel(6, 14, 0xe0f2fe, 2.4, [-9, 2, 7]);
  // Warm gold right rim strip
  addPanel(6, 14, 0xfef08a, 1.9, [9, 1, 6]);
  // Cool cyan lower bounce
  addPanel(12, 5, 0x38bdf8, 1.1, [0, -8, 5]);
  // Violet back rim
  addPanel(10, 12, 0xa855f7, 1.4, [0, 3, -9]);

  const rt = pmrem.fromScene(envScene, 0.035);
  envScene.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose();
      (obj.material as THREE.Material).dispose();
    }
  });
  pmrem.dispose();
  return rt;
}

/**
 * Draws the metallic silver crimped top/bottom foil bands onto the pack canvas.
 */
function drawCrimpBands(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const topH = Math.round(h * (1 - SEAL_TOP_V));
  const botH = Math.round(h * SEAL_BOTTOM_V);

  const drawBand = (y0: number, bandH: number, isTop: boolean) => {
    const baseGrad = ctx.createLinearGradient(0, y0, w, y0);
    baseGrad.addColorStop(0, '#94a3b8');
    baseGrad.addColorStop(0.22, '#e2e8f0');
    baseGrad.addColorStop(0.5, '#f8fafc');
    baseGrad.addColorStop(0.78, '#cbd5e1');
    baseGrad.addColorStop(1, '#94a3b8');
    ctx.fillStyle = baseGrad;
    ctx.fillRect(0, y0, w, bandH);

    // Fine vertical crimp ribs
    const ribs = 46;
    const ribW = w / ribs;
    for (let i = 0; i < ribs; i++) {
      const rx = i * ribW;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.22)';
      ctx.fillRect(rx, y0, ribW * 0.35, bandH);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
      ctx.fillRect(rx + ribW * 0.4, y0, ribW * 0.25, bandH);
    }

    // Crisp heat-seal border line
    ctx.fillStyle = 'rgba(15, 23, 42, 0.55)';
    if (isTop) {
      ctx.fillRect(0, y0 + bandH - 6, w, 6);
    } else {
      ctx.fillRect(0, y0, w, 6);
    }
  };

  drawBand(0, topH, true);
  drawBand(h - botH, botH, false);

  // Subtle top crimp micro-branding
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '800 30px system-ui, -apple-system, sans-serif';
  ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
  ctx.fillText('POKÉBOOTH TCG  •  FOIL PACK', w / 2, topH * 0.54);
  ctx.restore();
}

/**
 * Draws the uploaded event logo cleanly onto the booster pack foil with a subtle drop shadow.
 */
function drawEventLogoOnPack(
  ctx: CanvasRenderingContext2D,
  logoImg: HTMLImageElement,
  w: number,
  h: number,
  hasCustomCover: boolean
) {
  const botY = Math.round(h * (1 - SEAL_BOTTOM_V));
  const maxW = hasCustomCover ? 480 : 420;
  const maxH = hasCustomCover ? 200 : 145;
  const scale = Math.min(maxW / Math.max(1, logoImg.width), maxH / Math.max(1, logoImg.height));
  const drawW = logoImg.width * scale;
  const drawH = logoImg.height * scale;
  const dx = (w - drawW) / 2;
  // On custom cover, place prominently in the lower-center above the bottom crimp;
  // on default cover, place neatly between the Pokéball emblem and the "1 RANDOM CARD" badge.
  const centerY = hasCustomCover ? botY - 155 : botY - 225;
  const dy = centerY - drawH / 2;

  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.7)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 5;
  ctx.drawImage(logoImg, dx, dy, drawW, drawH);
  ctx.restore();
}

/**
 * Generates the default PokéBooth Special Edition booster pack artwork canvas.
 */
function buildDefaultPackCanvas(coupleNames?: string, eventLogoImg?: HTMLImageElement | null): HTMLCanvasElement {
  const w = 1024;
  const h = 1600;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  const topY = Math.round(h * (1 - SEAL_TOP_V));
  const botY = Math.round(h * (1 - SEAL_BOTTOM_V));
  const bodyH = botY - topY;

  // Deep holographic royal blue -> indigo -> violet -> gold gradient
  const bg = ctx.createLinearGradient(0, topY, w, botY);
  bg.addColorStop(0, '#1e3a8a');
  bg.addColorStop(0.32, '#312e81');
  bg.addColorStop(0.68, '#581c87');
  bg.addColorStop(1, '#b45309');
  ctx.fillStyle = bg;
  ctx.fillRect(0, topY, w, bodyH);

  // Radial energy burst behind emblem
  const cx = w / 2;
  const cy = topY + bodyH * 0.5;
  const rad = ctx.createRadialGradient(cx, cy, 40, cx, cy, w * 0.62);
  rad.addColorStop(0, 'rgba(253, 224, 71, 0.45)');
  rad.addColorStop(0.35, 'rgba(56, 189, 248, 0.25)');
  rad.addColorStop(0.75, 'rgba(139, 92, 246, 0.08)');
  rad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = rad;
  ctx.fillRect(0, topY, w, bodyH);

  // Subtle holographic sunburst rays
  ctx.save();
  ctx.translate(cx, cy);
  for (let i = 0; i < 24; i++) {
    ctx.rotate((Math.PI * 2) / 24);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-28, -w);
    ctx.lineTo(28, -w);
    ctx.closePath();
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.045)' : 'rgba(253,224,71,0.035)';
    ctx.fill();
  }
  ctx.restore();

  // Diagonal holographic foil sheen stripes
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, topY, w, bodyH);
  ctx.clip();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
  ctx.lineWidth = 4;
  for (let x = -h; x < w + h; x += 36) {
    ctx.beginPath();
    ctx.moveTo(x, topY);
    ctx.lineTo(x + bodyH * 0.55, botY);
    ctx.stroke();
  }
  ctx.restore();

  // Gold foil inner framing lines along left/right edges
  ctx.strokeStyle = 'rgba(255, 203, 5, 0.45)';
  ctx.lineWidth = 6;
  ctx.strokeRect(36, topY + 28, w - 72, bodyH - 56);

  // Title: POKÉBOOTH
  ctx.save();
  ctx.textAlign = 'center';
  ctx.font = '900 108px system-ui, -apple-system, sans-serif';
  ctx.lineWidth = 18;
  ctx.strokeStyle = '#0f172a';
  ctx.lineJoin = 'round';
  ctx.strokeText('POKÉBOOTH', cx, topY + 175);
  const titleGrad = ctx.createLinearGradient(0, topY + 95, 0, topY + 190);
  titleGrad.addColorStop(0, '#fef08a');
  titleGrad.addColorStop(0.5, '#ffcb05');
  titleGrad.addColorStop(1, '#f59e0b');
  ctx.fillStyle = titleGrad;
  ctx.fillText('POKÉBOOTH', cx, topY + 175);

  // Subtitle: SPECIAL EDITION
  ctx.font = '800 34px system-ui, -apple-system, sans-serif';
  ctx.fillStyle = '#bae6fd';
  ctx.fillText('★  SPECIAL EDITION  ★', cx, topY + 235);
  ctx.restore();

  // Central Glowing Pokéball Emblem
  const r = 195;
  ctx.save();
  // Outer golden halo
  ctx.beginPath();
  ctx.arc(cx, cy, r + 26, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.65)';
  ctx.fill();
  ctx.lineWidth = 14;
  ctx.strokeStyle = '#ffcb05';
  ctx.stroke();

  // Top red half
  ctx.beginPath();
  ctx.arc(cx, cy, r, Math.PI, Math.PI * 2);
  const redGrad = ctx.createLinearGradient(cx, cy - r, cx, cy);
  redGrad.addColorStop(0, '#f87171');
  redGrad.addColorStop(0.45, '#ef4444');
  redGrad.addColorStop(1, '#b91c1c');
  ctx.fillStyle = redGrad;
  ctx.fill();

  // Bottom white half
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI);
  const whiteGrad = ctx.createLinearGradient(cx, cy, cx, cy + r);
  whiteGrad.addColorStop(0, '#ffffff');
  whiteGrad.addColorStop(1, '#cbd5e1');
  ctx.fillStyle = whiteGrad;
  ctx.fill();

  // Center band
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(cx - r - 4, cy - 20, (r + 4) * 2, 40);

  // Center button
  ctx.beginPath();
  ctx.arc(cx, cy, 56, 0, Math.PI * 2);
  ctx.fillStyle = '#0f172a';
  ctx.fill();
  ctx.lineWidth = 10;
  ctx.strokeStyle = '#ffcb05';
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, 28, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();

  // Specular highlight arc on top-left of pokeball
  ctx.beginPath();
  ctx.arc(cx - 58, cy - 75, 42, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.fill();
  ctx.restore();

  // Bottom text & badge
  ctx.save();
  ctx.textAlign = 'center';
  if (eventLogoImg) {
    drawEventLogoOnPack(ctx, eventLogoImg, w, h, false);
  } else if (coupleNames?.trim()) {
    ctx.font = '800 38px system-ui, -apple-system, sans-serif';
    ctx.fillStyle = '#fde68a';
    ctx.fillText(coupleNames.trim().slice(0, 28), cx, botY - 190);
  }

  // "1 RANDOM CARD" pill badge
  const pillW = 460;
  const pillH = 78;
  const pillX = cx - pillW / 2;
  const pillY = botY - 140;
  ctx.fillStyle = '#ffcb05';
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.roundRect(pillX, pillY, pillW, pillH, 22);
  ctx.fill();
  ctx.stroke();

  ctx.font = '900 38px system-ui, -apple-system, sans-serif';
  ctx.fillStyle = '#0f172a';
  ctx.textBaseline = 'middle';
  ctx.fillText('1 RANDOM CARD', cx, pillY + pillH / 2 + 2);
  ctx.restore();

  // Draw metallic silver crimp bands on top & bottom
  if (eventLogoImg) {
    drawEventLogoOnPack(ctx, eventLogoImg, w, h, true);
  }

  drawCrimpBands(ctx, w, h);
  return c;
}

/**
 * Composites a custom uploaded artwork image onto the foil pack between the metallic crimp bands.
 */
function buildCustomPackCanvas(img: HTMLImageElement, eventLogoImg?: HTMLImageElement | null): HTMLCanvasElement {
  const w = 1024;
  const h = 1600;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  const topY = Math.round(h * (1 - SEAL_TOP_V));
  const botY = Math.round(h * (1 - SEAL_BOTTOM_V));
  const bodyH = botY - topY;

  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, w, h);

  // Cover-fit custom artwork into the body area
  const imgAspect = img.width / Math.max(1, img.height);
  const boxAspect = w / bodyH;
  let sx = 0;
  let sy = 0;
  let sw = img.width;
  let sh = img.height;
  if (imgAspect > boxAspect) {
    sw = img.height * boxAspect;
    sx = (img.width - sw) / 2;
  } else {
    sh = img.width / boxAspect;
    sy = (img.height - sh) / 2;
  }
  ctx.drawImage(img, sx, sy, sw, sh, 0, topY, w, bodyH);

  // Subtle side foil edge shading so it wraps naturally around the pillowed pouch
  const sideShade = ctx.createLinearGradient(0, 0, w, 0);
  sideShade.addColorStop(0, 'rgba(15, 23, 42, 0.32)');
  sideShade.addColorStop(0.08, 'rgba(255, 255, 255, 0.08)');
  sideShade.addColorStop(0.5, 'rgba(0, 0, 0, 0)');
  sideShade.addColorStop(0.92, 'rgba(255, 255, 255, 0.08)');
  sideShade.addColorStop(1, 'rgba(15, 23, 42, 0.32)');
  ctx.fillStyle = sideShade;
  ctx.fillRect(0, topY, w, bodyH);

  if (eventLogoImg) {
    drawEventLogoOnPack(ctx, eventLogoImg, w, h, true);
  }

  drawCrimpBands(ctx, w, h);
  return c;
}

/**
 * Generates a matching roughness map: low roughness (shiny metal) on crimps, satin-foil on printed body.
 */
function buildRoughnessCanvas(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const ctx = c.getContext('2d')!;

  const topY = Math.round(512 * (1 - SEAL_TOP_V));
  const botY = Math.round(512 * (1 - SEAL_BOTTOM_V));

  // Printed body: satin foil (~0.32 roughness)
  ctx.fillStyle = '#525252';
  ctx.fillRect(0, 0, 256, 512);

  // Crimped seals: glossier brushed metal (~0.18 roughness)
  ctx.fillStyle = '#2e2e2e';
  ctx.fillRect(0, 0, 256, topY);
  ctx.fillRect(0, botY, 256, 512 - botY);

  return c;
}

/** Realistic 3D foil booster pack with pillowed pouch geometry, studio reflections, and live tear animation. */
export const BoosterPack3D: React.FC<Props> = ({
  artworkUrl,
  eventLogoUrl,
  coupleNames,
  opening,
  ripProgress = 0,
  ripDir = 'ltr',
  isDragging = false,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onPointerCancel
}) => {
  const hostRef = useRef<HTMLDivElement>(null);
  const stateRef = useRef({
    opening,
    ripProgress,
    ripDir,
    isDragging,
    pointerX: 0,
    pointerY: 0,
    hovering: false
  });
  stateRef.current.opening = opening;
  stateRef.current.ripProgress = ripProgress;
  stateRef.current.ripDir = ripDir;
  stateRef.current.isDragging = isDragging;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
    camera.position.set(0, 0, 8.6);

    const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.18;
    host.appendChild(renderer.domElement);

    // Studio environment map for rich metallic foil reflections
    const envRT = createStudioEnvironment(renderer);
    scene.environment = envRT.texture;

    // Studio 3-point lighting
    scene.add(new THREE.AmbientLight(0xffffff, 0.55));
    const keyLight = new THREE.DirectionalLight(0xffffff, 2.2);
    keyLight.position.set(-3.5, 4.5, 6.5);
    scene.add(keyLight);

    const warmRim = new THREE.DirectionalLight(0xffdf6b, 1.4);
    warmRim.position.set(4.5, 2.0, 3.5);
    scene.add(warmRim);

    const coolRim = new THREE.DirectionalLight(0x38bdf8, 1.2);
    coolRim.position.set(-4.0, -3.5, 2.5);
    scene.add(coolRim);

    // Build textures
    const defaultCanvas = buildDefaultPackCanvas(coupleNames);
    const colorTexture = new THREE.CanvasTexture(defaultCanvas);
    colorTexture.colorSpace = THREE.SRGBColorSpace;
    colorTexture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());

    const roughTexture = new THREE.CanvasTexture(buildRoughnessCanvas());

    const foilMaterial = new THREE.MeshPhysicalMaterial({
      map: colorTexture,
      roughnessMap: roughTexture,
      metalness: 0.52,
      roughness: 0.85, // multiplied by roughnessMap (0.18 on crimps, 0.32 on body)
      clearcoat: 0.92,
      clearcoatRoughness: 0.14,
      iridescence: 0.42,
      iridescenceIOR: 1.35,
      iridescenceThicknessRange: [140, 420],
      envMapIntensity: 1.25
    });

    // Load optional custom cover artwork and/or event logo, then composite onto the pack texture
    let active = true;
    let compositeTexture: THREE.CanvasTexture | null = null;
    const loadImage = (url: string) =>
      new Promise<HTMLImageElement | null>((resolve) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => resolve(img);
        img.onerror = () => resolve(null);
        img.src = url;
      });

    if (artworkUrl || eventLogoUrl) {
      Promise.all([
        artworkUrl ? loadImage(artworkUrl) : Promise.resolve(null),
        eventLogoUrl ? loadImage(eventLogoUrl) : Promise.resolve(null)
      ]).then(([coverImg, logoImg]) => {
        if (!active || (!coverImg && !logoImg)) return;
        const nextCanvas = coverImg
          ? buildCustomPackCanvas(coverImg, logoImg)
          : buildDefaultPackCanvas(coupleNames, logoImg);
        compositeTexture = new THREE.CanvasTexture(nextCanvas);
        compositeTexture.colorSpace = THREE.SRGBColorSpace;
        compositeTexture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
        foilMaterial.map = compositeTexture;
        foilMaterial.needsUpdate = true;
      });
    }

    // Root pack group
    const packGroup = new THREE.Group();
    scene.add(packGroup);

    // Main pouch body (below tear line)
    const bodyGeo = createPackSliceGeometry(0, TEAR_V, 64, 80, {
      serrateBottom: true,
      openTop: true
    });
    const bodyMesh = new THREE.Mesh(bodyGeo, foilMaterial);
    packGroup.add(bodyMesh);

    // Top tear strip (above tear line)
    const topGeo = createPackSliceGeometry(TEAR_V, 1, 64, 16, {
      serrateTop: true,
      openBottom: true
    });
    const topFlapPivot = new THREE.Group();
    const tearY = (TEAR_V - 0.5) * PACK_HEIGHT;
    topFlapPivot.position.set(0, tearY, 0);
    const topMesh = new THREE.Mesh(topGeo, foilMaterial);
    topMesh.position.set(0, -tearY, 0);
    topFlapPivot.add(topMesh);
    packGroup.add(topFlapPivot);

    // Glowing golden inner card edge that peeks out as you rip
    const cardEdgeGeo = new THREE.BoxGeometry(PACK_WIDTH * 0.78, 0.55, 0.04);
    const cardEdgeMat = new THREE.MeshStandardMaterial({
      color: 0xfef08a,
      emissive: 0xfacc15,
      emissiveIntensity: 1.6,
      metalness: 0.4,
      roughness: 0.2
    });
    const cardEdgeMesh = new THREE.Mesh(cardEdgeGeo, cardEdgeMat);
    cardEdgeMesh.position.set(0, tearY - 0.28, 0);
    cardEdgeMesh.visible = false;
    packGroup.add(cardEdgeMesh);

    // Resize handling
    const resize = () => {
      const w = host.clientWidth;
      const h = host.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(host);
    resize();

    let frame = 0;
    let burstElapsed = 0;
    const clock = new THREE.Clock();

    const animate = () => {
      frame = requestAnimationFrame(animate);
      const dt = Math.min(0.05, clock.getDelta());
      const t = clock.getElapsedTime();
      const { opening: isOpening, ripProgress: rp, ripDir: dir, isDragging: dragging, pointerX, pointerY, hovering } =
        stateRef.current;

      if (!isOpening) {
        burstElapsed = 0;

        // Smooth idle float + interactive pointer tilt
        const targetRotY = hovering && !dragging ? pointerX * 0.34 : Math.sin(t * 0.85) * 0.16;
        const targetRotX = hovering && !dragging ? -pointerY * 0.22 : Math.sin(t * 1.1) * 0.045;
        const pullRotZ = rp > 0 ? (dir === 'ltr' ? -1 : 1) * rp * 0.075 : 0;

        packGroup.rotation.y += (targetRotY - packGroup.rotation.y) * 0.08;
        packGroup.rotation.x += (targetRotX - packGroup.rotation.x) * 0.08;
        packGroup.rotation.z += (pullRotZ - packGroup.rotation.z) * 0.16;

        // Tension micro-jitter while actively ripping
        const jitterX = dragging && rp > 0.06 ? Math.sin(t * 58) * (0.015 + rp * 0.03) : 0;
        const jitterY = dragging && rp > 0.06 ? Math.cos(t * 46) * (0.01 + rp * 0.02) : 0;
        packGroup.position.x = jitterX;
        packGroup.position.y = Math.sin(t * 1.35) * 0.075 + jitterY;
        bodyMesh.position.y = 0;
        bodyMesh.rotation.x = 0;

        // Top tear strip peel-back animation following ripProgress
        const sign = dir === 'ltr' ? 1 : -1;
        topFlapPivot.position.x = sign * rp * 0.22;
        topFlapPivot.position.y = tearY + rp * 0.36;
        topFlapPivot.position.z = rp * 0.18;
        topFlapPivot.rotation.z = -sign * rp * 0.38;
        topFlapPivot.rotation.x = -rp * 0.42;

        // Inner glowing card peeks out once tear starts
        if (rp > 0.05) {
          cardEdgeMesh.visible = true;
          cardEdgeMesh.position.y = tearY - 0.24 + rp * 0.34;
          cardEdgeMat.emissiveIntensity = 1.2 + rp * 2.2;
        } else {
          cardEdgeMesh.visible = false;
        }
      } else {
        // Burst animation: top strip spirals off, pouch drops away
        burstElapsed += dt;
        const p = Math.min(1, burstElapsed / 0.75);
        const easeOut = 1 - Math.pow(1 - p, 3);
        const sign = dir === 'ltr' ? 1 : -1;

        topFlapPivot.position.x = sign * (0.22 + easeOut * 3.4);
        topFlapPivot.position.y = tearY + 0.36 + easeOut * 2.8;
        topFlapPivot.position.z = 0.18 + easeOut * 1.4;
        topFlapPivot.rotation.z = -sign * (0.38 + easeOut * 2.6);
        topFlapPivot.rotation.x = -0.42 - easeOut * 1.8;

        bodyMesh.position.y = -easeOut * 3.8;
        bodyMesh.rotation.x = easeOut * 0.45;
        cardEdgeMesh.visible = false;
      }

      renderer.render(scene, camera);
    };
    animate();

    return () => {
      active = false;
      cancelAnimationFrame(frame);
      observer.disconnect();
      bodyGeo.dispose();
      topGeo.dispose();
      cardEdgeGeo.dispose();
      cardEdgeMat.dispose();
      foilMaterial.dispose();
      colorTexture.dispose();
      compositeTexture?.dispose();
      roughTexture.dispose();
      envRT.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === host) {
        host.removeChild(renderer.domElement);
      }
    };
  }, [artworkUrl, eventLogoUrl, coupleNames]);

  const handleLocalPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    stateRef.current.pointerX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    stateRef.current.pointerY = ((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1;
    stateRef.current.hovering = true;
    onPointerMove?.(e);
  };

  const handleLocalPointerLeave = () => {
    stateRef.current.hovering = false;
    stateRef.current.pointerX = 0;
    stateRef.current.pointerY = 0;
  };

  return (
    <div
      ref={hostRef}
      className="h-full w-full touch-none cursor-grab active:cursor-grabbing"
      onPointerDown={onPointerDown}
      onPointerMove={handleLocalPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onPointerLeave={handleLocalPointerLeave}
    />
  );
};

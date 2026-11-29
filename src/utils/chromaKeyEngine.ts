/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { FilesetResolver, ImageSegmenter } from '@mediapipe/tasks-vision';
import { ChromaKeyConfig } from '../types/card';
import { getVirtualBackground } from '../config/virtualBackgrounds';

// Reusable canvas buffers to avoid memory allocation during 60 FPS rendering
let procCanvas: HTMLCanvasElement | null = null;
let procCtx: CanvasRenderingContext2D | null = null;

let bgCacheCanvas: HTMLCanvasElement | null = null;
let bgCacheCtx: CanvasRenderingContext2D | null = null;
let lastBgCacheKey = '';

let maskCanvas: HTMLCanvasElement | null = null;
let maskCtx: CanvasRenderingContext2D | null = null;

let smoothMaskCanvas: HTMLCanvasElement | null = null;
let smoothMaskCtx: CanvasRenderingContext2D | null = null;

let cleanPlateImageData: ImageData | null = null;

// MediaPipe Tasks Vision AI Segmenter instance
let aiSegmenter: ImageSegmenter | null = null;
let isAiLoading = false;
let aiStatus: 'idle' | 'loading' | 'ready' | 'error' = 'idle';
let lastAiTimestamp = 0;
let prevMaskFloatData: Float32Array | null = null;
const aiStatusListeners = new Set<(status: 'idle' | 'loading' | 'ready' | 'error') => void>();

export function subscribeAiStatus(listener: (status: 'idle' | 'loading' | 'ready' | 'error') => void): () => void {
  aiStatusListeners.add(listener);
  listener(aiStatus);
  return () => {
    aiStatusListeners.delete(listener);
  };
}

function notifyAiStatus(status: 'idle' | 'loading' | 'ready' | 'error') {
  aiStatus = status;
  aiStatusListeners.forEach((l) => {
    try {
      l(status);
    } catch {}
  });
}

export function getAiStatus(): 'idle' | 'loading' | 'ready' | 'error' {
  return aiStatus;
}

export function getAiSegmenterInstance(): ImageSegmenter | null {
  return aiSegmenter;
}

/**
 * Initialize MediaPipe AI Selfie Segmenter with GPU acceleration and CPU fallback
 */
export async function initAiSegmenter(): Promise<ImageSegmenter | null> {
  if (typeof window === 'undefined') return null;
  if (aiSegmenter) {
    notifyAiStatus('ready');
    return aiSegmenter;
  }
  if (isAiLoading) return null;

  isAiLoading = true;
  notifyAiStatus('loading');

  try {
    const vision = await FilesetResolver.forVisionTasks(
      'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/wasm'
    );

    try {
      aiSegmenter = await ImageSegmenter.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath:
            'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite',
          delegate: 'GPU'
        },
        runningMode: 'VIDEO',
        outputCategoryMask: false,
        outputConfidenceMasks: true
      });
    } catch (gpuErr) {
      console.warn('MediaPipe GPU delegate failed, falling back to CPU:', gpuErr);
      aiSegmenter = await ImageSegmenter.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath:
            'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite',
          delegate: 'CPU'
        },
        runningMode: 'VIDEO',
        outputCategoryMask: false,
        outputConfidenceMasks: true
      });
    }

    notifyAiStatus('ready');
    return aiSegmenter;
  } catch (err) {
    console.warn('AI segmenter initialization failed:', err);
    notifyAiStatus('error');
    return null;
  } finally {
    isAiLoading = false;
  }
}

// Auto-initialize AI segmenter in browser environment
if (typeof window !== 'undefined') {
  setTimeout(() => {
    initAiSegmenter().catch(() => {});
  }, 100);
}

function getProcContext(width: number, height: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  if (typeof document === 'undefined') return null;
  if (!procCanvas) {
    procCanvas = document.createElement('canvas');
    procCtx = procCanvas.getContext('2d', { willReadFrequently: true });
  }
  if (procCanvas.width !== width || procCanvas.height !== height) {
    procCanvas.width = width;
    procCanvas.height = height;
    procCtx = procCanvas.getContext('2d', { willReadFrequently: true });
  }
  if (!procCtx) return null;
  return { canvas: procCanvas, ctx: procCtx };
}

function getBgCacheContext(width: number, height: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  if (typeof document === 'undefined') return null;
  if (!bgCacheCanvas) {
    bgCacheCanvas = document.createElement('canvas');
    bgCacheCtx = bgCacheCanvas.getContext('2d');
  }
  if (bgCacheCanvas.width !== width || bgCacheCanvas.height !== height) {
    bgCacheCanvas.width = width;
    bgCacheCanvas.height = height;
    bgCacheCtx = bgCacheCanvas.getContext('2d');
  }
  if (!bgCacheCtx) return null;
  return { canvas: bgCacheCanvas, ctx: bgCacheCtx };
}

function getMaskCanvas(width: number, height: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  if (!maskCanvas) {
    maskCanvas = document.createElement('canvas');
    maskCtx = maskCanvas.getContext('2d');
  }
  if (maskCanvas.width !== width || maskCanvas.height !== height) {
    maskCanvas.width = width;
    maskCanvas.height = height;
    maskCtx = maskCanvas.getContext('2d');
  }
  return { canvas: maskCanvas, ctx: maskCtx! };
}

function getSmoothMaskCanvas(width: number, height: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  if (!smoothMaskCanvas) {
    smoothMaskCanvas = document.createElement('canvas');
    smoothMaskCtx = smoothMaskCanvas.getContext('2d');
  }
  if (smoothMaskCanvas.width !== width || smoothMaskCanvas.height !== height) {
    smoothMaskCanvas.width = width;
    smoothMaskCanvas.height = height;
    smoothMaskCtx = smoothMaskCanvas.getContext('2d');
  }
  return { canvas: smoothMaskCanvas, ctx: smoothMaskCtx! };
}

/**
 * Capture reference background frame for Difference / Clean Plate keying
 */
export function captureCleanPlate(
  videoElement: HTMLVideoElement | HTMLCanvasElement,
  width: number,
  height: number,
  isMirrorMode = false
): boolean {
  try {
    const buffer = getProcContext(width, height);
    if (!buffer) return false;
    const { ctx } = buffer;

    ctx.save();
    if (isMirrorMode) {
      ctx.translate(width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(videoElement, 0, 0, width, height);
    ctx.restore();

    cleanPlateImageData = ctx.getImageData(0, 0, width, height);
    return true;
  } catch (err) {
    console.warn('Failed to capture clean plate:', err);
    return false;
  }
}

export function hasCleanPlate(): boolean {
  return cleanPlateImageData !== null;
}

export function clearCleanPlate(): void {
  cleanPlateImageData = null;
}

/**
 * Parses Hex color code to RGB
 */
function hexToRgb(hex: string): { r: number; g: number; b: number } {
  let clean = hex.replace('#', '');
  if (clean.length === 3) {
    clean = clean.split('').map((c) => c + c).join('');
  }
  const num = parseInt(clean, 16);
  if (isNaN(num)) return { r: 0, g: 255, b: 0 };
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255
  };
}

/**
 * Renders or retrieves the cached virtual background
 */
export function renderVirtualBackground(
  destCtx: CanvasRenderingContext2D,
  backgroundId: string,
  width: number,
  height: number,
  customImageElement?: HTMLImageElement | null
): void {
  const isCustom = backgroundId === 'custom';
  const customSrc = customImageElement?.src || '';
  const cacheKey = `${backgroundId}_${Math.floor(width)}_${Math.floor(height)}_${isCustom ? customSrc : ''}`;

  if (lastBgCacheKey === cacheKey && bgCacheCanvas) {
    destCtx.drawImage(bgCacheCanvas, 0, 0, width, height);
    return;
  }

  const bgBuffer = getBgCacheContext(width, height);
  if (bgBuffer) {
    const vb = getVirtualBackground(backgroundId);
    vb.render(bgBuffer.ctx, width, height, customImageElement);
    lastBgCacheKey = cacheKey;
    destCtx.drawImage(bgBuffer.canvas, 0, 0, width, height);
  } else {
    const vb = getVirtualBackground(backgroundId);
    vb.render(destCtx, width, height, customImageElement);
  }
}

/**
 * Edge defringing filter: removes background color bleed on semi-transparent silhouette edges
 */
function defringeCutoutEdges(data: Uint8ClampedArray, width: number, height: number, defringeStrength = 0.5): void {
  if (defringeStrength <= 0) return;
  const len = data.length;
  const factor = Math.min(1.0, Math.max(0, defringeStrength));

  // Loop through pixels and decontaminate edge fringes (where alpha is between 15 and 230)
  for (let i = 0; i < len; i += 4) {
    const a = data[i + 3];
    if (a > 15 && a < 230) {
      // Semi-transparent edge pixel
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;

      // Softly clamp edge saturation towards luminance to eliminate chromatic aberration/halo
      data[i] = Math.round(r * (1 - factor * 0.4) + lum * (factor * 0.4));
      data[i + 1] = Math.round(g * (1 - factor * 0.4) + lum * (factor * 0.4));
      data[i + 2] = Math.round(b * (1 - factor * 0.4) + lum * (factor * 0.4));
    }
  }
}

/**
 * Real-time AI & Chroma Background Removal Engine
 * Executes with high-precision temporal smoothing, smoothstep alpha roll-off, and edge matting
 */
export function processChromaKeyFrame(
  videoElement: HTMLVideoElement | HTMLCanvasElement,
  config: ChromaKeyConfig,
  targetWidth: number,
  targetHeight: number,
  isMirrorMode = false
): HTMLCanvasElement | null {
  const buffer = getProcContext(targetWidth, targetHeight);
  if (!buffer) return null;
  const { canvas, ctx } = buffer;

  // 1. Draw raw video feed (accounting for mirror mode)
  ctx.save();
  ctx.clearRect(0, 0, targetWidth, targetHeight);
  if (isMirrorMode) {
    ctx.translate(targetWidth, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(videoElement, 0, 0, targetWidth, targetHeight);
  ctx.restore();

  // If keying is disabled, return mirrored video frame directly
  if (!config.enabled || config.mode === 'off') {
    return canvas;
  }

  const sim = Math.max(0.01, config.similarity);
  const smooth = Math.max(0.005, config.smoothness);
  const spill = Math.min(1.0, Math.max(0, config.spillSuppression));
  const defringe = config.edgeDefringe ?? 0.5;

  // -------------------------------------------------------------
  // MODE 1: HIGH-PRECISION AI PERSON / SUBJECT SEGMENTATION
  // -------------------------------------------------------------
  if (config.mode === 'ai') {
    if (aiSegmenter) {
      try {
        const now = performance.now();
        const ts = now > lastAiTimestamp ? now : lastAiTimestamp + 1;
        lastAiTimestamp = ts;

        const result = aiSegmenter.segmentForVideo(canvas, ts);
        const mask = result.confidenceMasks?.[0];

        if (mask) {
          const maskW = (mask as any).width || 256;
          const maskH = (mask as any).height || 256;
          const floatData = mask.getAsFloat32Array();
          const len = floatData.length;

          // Temporal smoothing (Exponential Moving Average) to eliminate edge jitter & swimming
          if (!prevMaskFloatData || prevMaskFloatData.length !== len) {
            prevMaskFloatData = new Float32Array(floatData);
          } else {
            const alphaWeight = 0.72; // 72% current frame, 28% previous frame
            for (let i = 0; i < len; i++) {
              prevMaskFloatData[i] = prevMaskFloatData[i] * (1 - alphaWeight) + floatData[i] * alphaWeight;
            }
          }

          const { canvas: mCanvas, ctx: mCtx } = getMaskCanvas(maskW, maskH);
          const imgData = mCtx.createImageData(maskW, maskH);
          const pixels = imgData.data;

          // Smoothstep thresholding for natural S-curve alpha roll-off
          const lowerThreshold = Math.max(0.03, sim * 0.4);
          const upperThreshold = Math.min(0.97, lowerThreshold + 0.18 + smooth * 0.55);
          const range = upperThreshold - lowerThreshold;

          for (let i = 0; i < len; i++) {
            const conf = prevMaskFloatData[i];
            const pIdx = i * 4;
            pixels[pIdx] = 255;
            pixels[pIdx + 1] = 255;
            pixels[pIdx + 2] = 255;

            if (conf <= lowerThreshold) {
              pixels[pIdx + 3] = 0;
            } else if (conf >= upperThreshold) {
              pixels[pIdx + 3] = 255;
            } else {
              // Cubic Hermite smoothstep for organic soft edges (hair strands & silhouettes)
              const t = (conf - lowerThreshold) / range;
              const smoothVal = t * t * (3 - 2 * t);
              pixels[pIdx + 3] = Math.round(smoothVal * 255);
            }
          }

          mCtx.putImageData(imgData, 0, 0);

          // Sub-pixel antialiasing pass: scale mask onto smooth buffer with slight edge filter
          const { canvas: sCanvas, ctx: sCtx } = getSmoothMaskCanvas(targetWidth, targetHeight);
          sCtx.clearRect(0, 0, targetWidth, targetHeight);
          sCtx.imageSmoothingEnabled = true;
          sCtx.imageSmoothingQuality = 'high';
          sCtx.drawImage(mCanvas, 0, 0, targetWidth, targetHeight);

          // Apply smoothed, anti-aliased mask onto video frame
          ctx.save();
          ctx.globalCompositeOperation = 'destination-in';
          ctx.drawImage(sCanvas, 0, 0, targetWidth, targetHeight);
          ctx.restore();

          if ((mask as any).close) {
            (mask as any).close();
          }

          // Optional edge defringing on cutout
          if (defringe > 0) {
            const frame = ctx.getImageData(0, 0, targetWidth, targetHeight);
            defringeCutoutEdges(frame.data, targetWidth, targetHeight, defringe);
            ctx.putImageData(frame, 0, 0);
          }

          return canvas;
        }
      } catch (err) {
        // Continue to fallback if segmenter frame dropped
      }
    } else if (aiStatus === 'idle') {
      initAiSegmenter().catch(() => {});
    }
  }

  // -------------------------------------------------------------
  // MODE 2: CLEAN PLATE DIFFERENCE KEYING (STATIC ROOM SUBTRACTION)
  // -------------------------------------------------------------
  const frame = ctx.getImageData(0, 0, targetWidth, targetHeight);
  const data = frame.data;
  const len = data.length;

  if (config.mode === 'difference' && cleanPlateImageData && cleanPlateImageData.data.length === len) {
    const cleanData = cleanPlateImageData.data;

    for (let i = 0; i < len; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];

      const cr = cleanData[i];
      const cg = cleanData[i + 1];
      const cb = cleanData[i + 2];

      const diff = (Math.abs(r - cr) + Math.abs(g - cg) + Math.abs(b - cb)) / 765;

      if (diff < sim) {
        data[i + 3] = 0;
      } else if (diff < sim + smooth) {
        const t = (diff - sim) / smooth;
        data[i + 3] = Math.round(t * t * (3 - 2 * t) * 255);
      }
    }
  } else if (config.mode === 'chroma') {
    // -------------------------------------------------------------
    // MODE 3: CHROMA KEY (GREEN / BLUE / CUSTOM COLOR KEYING)
    // -------------------------------------------------------------
    const keyRgb = hexToRgb(config.keyColor);
    const kr = keyRgb.r;
    const kg = keyRgb.g;
    const kb = keyRgb.b;

    const isGreenKey = kg > kr * 1.15 && kg > kb * 1.15;
    const isBlueKey = kb > kr * 1.15 && kb > kg * 1.15;

    for (let i = 0; i < len; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];

      let dist: number;

      if (isGreenKey) {
        const maxRB = Math.max(r, b);
        const greenDominance = (g - maxRB) / 255;
        const dr = (r - kr) / 255;
        const dg = (g - kg) / 255;
        const db = (b - kb) / 255;
        const euclid = Math.sqrt(dr * dr + dg * dg + db * db) / 1.732;

        dist = greenDominance > 0.08 ? euclid * 0.45 : euclid;
      } else if (isBlueKey) {
        const maxRG = Math.max(r, g);
        const blueDominance = (b - maxRG) / 255;
        const dr = (r - kr) / 255;
        const dg = (g - kg) / 255;
        const db = (b - kb) / 255;
        const euclid = Math.sqrt(dr * dr + dg * dg + db * db) / 1.732;

        dist = blueDominance > 0.08 ? euclid * 0.45 : euclid;
      } else {
        const dr = (r - kr) / 255;
        const dg = (g - kg) / 255;
        const db = (b - kb) / 255;
        dist = Math.sqrt(dr * dr + dg * dg + db * db) / 1.732;
      }

      if (dist < sim) {
        data[i + 3] = 0;
      } else if (dist < sim + smooth) {
        const t = (dist - sim) / smooth;
        const alpha = Math.round(t * t * (3 - 2 * t) * 255);
        data[i + 3] = alpha;

        if (spill > 0) {
          if (isGreenKey) {
            const maxRB = Math.max(r, b);
            if (g > maxRB) {
              data[i + 1] = Math.round(g * (1 - spill) + maxRB * spill);
            }
          } else if (isBlueKey) {
            const maxRG = Math.max(r, g);
            if (b > maxRG) {
              data[i + 2] = Math.round(b * (1 - spill) + maxRG * spill);
            }
          }
        }
      } else {
        if (spill > 0) {
          if (isGreenKey) {
            const maxRB = Math.max(r, b);
            if (g > maxRB) {
              data[i + 1] = Math.round(g * (1 - spill) + maxRB * spill);
            }
          } else if (isBlueKey) {
            const maxRG = Math.max(r, g);
            if (b > maxRG) {
              data[i + 2] = Math.round(b * (1 - spill) + maxRG * spill);
            }
          }
        }
      }
    }
  }

  if (defringe > 0) {
    defringeCutoutEdges(data, targetWidth, targetHeight, defringe);
  }

  ctx.putImageData(frame, 0, 0);
  return canvas;
}

/**
 * Studio-Grade Compositor: Renders keyed subject over virtual background
 * with Ground Drop Shadow & Volumetric Arena Light Wrap
 */
export function compositeKeyedSubjectWithEffects(
  destCtx: CanvasRenderingContext2D,
  keyedCanvas: HTMLCanvasElement,
  backgroundId: string,
  destX: number,
  destY: number,
  drawW: number,
  drawH: number,
  config: ChromaKeyConfig
): void {
  const vb = getVirtualBackground(backgroundId);
  const enableShadow = config.dropShadow !== false;
  const lightWrapAmount = config.lightWrap ?? 0.35;

  // 1. Soft Ground Contact Drop Shadow (anchors subject in 3D arena space)
  if (enableShadow) {
    destCtx.save();
    destCtx.shadowColor = 'rgba(0, 0, 0, 0.55)';
    destCtx.shadowBlur = 24;
    destCtx.shadowOffsetX = 0;
    destCtx.shadowOffsetY = 12;
    destCtx.drawImage(keyedCanvas, destX, destY, drawW, drawH);
    destCtx.restore();
  }

  // 2. Crisp Keyed Subject
  destCtx.drawImage(keyedCanvas, destX, destY, drawW, drawH);

  // 3. Volumetric Arena Light Wrap (ambient rim glow matching arena lighting)
  if (lightWrapAmount > 0 && vb.ambientColor) {
    destCtx.save();
    destCtx.translate(destX, destY);

    // Create soft light wrap layer
    const tempCanvas = document.createElement('canvas');
    tempCanvas.width = drawW;
    tempCanvas.height = drawH;
    const tCtx = tempCanvas.getContext('2d');
    if (tCtx) {
      // Draw keyed canvas with ambient color fill
      tCtx.drawImage(keyedCanvas, 0, 0, drawW, drawH);
      tCtx.globalCompositeOperation = 'source-in';
      tCtx.fillStyle = vb.ambientColor;
      tCtx.fillRect(0, 0, drawW, drawH);

      // Blend onto subject with feathering
      destCtx.globalAlpha = Math.min(0.6, lightWrapAmount);
      destCtx.globalCompositeOperation = 'screen';
      destCtx.filter = 'blur(4px)';
      destCtx.drawImage(tempCanvas, 0, 0, drawW, drawH);
      destCtx.filter = 'none';
    }
    destCtx.restore();
  }
}

/**
 * Creates a fully composited snapshot frame (Subject keyed onto Virtual Background)
 * Used when capturing photos so saved, printed, and downloaded cards retain the background!
 */
export function createCompositedSnapshot(
  videoElement: HTMLVideoElement | HTMLCanvasElement,
  config: ChromaKeyConfig,
  width: number,
  height: number,
  isMirrorMode = false,
  customImageElement?: HTMLImageElement | null
): string {
  const snapCanvas = document.createElement('canvas');
  snapCanvas.width = width;
  snapCanvas.height = height;
  const ctx = snapCanvas.getContext('2d');
  if (!ctx) return '';

  if (config.enabled && config.mode !== 'off') {
    // 1. Draw virtual background first
    renderVirtualBackground(ctx, config.backgroundId, width, height, customImageElement);

    // 2. Process keyed subject at full resolution
    const keyedSubject = processChromaKeyFrame(videoElement, config, width, height, isMirrorMode);
    if (keyedSubject) {
      compositeKeyedSubjectWithEffects(ctx, keyedSubject, config.backgroundId, 0, 0, width, height, config);
    }
  } else {
    // Standard direct photo capture
    ctx.save();
    if (isMirrorMode) {
      ctx.translate(width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(videoElement, 0, 0, width, height);
    ctx.restore();
  }

  return snapCanvas.toDataURL('image/png');
}

// In-memory memoization cache for background-removed static images
const staticImageCutoutCache = new Map<string, string>();

/**
 * Removes background from any static image (captured photo, imported photo)
 * with multi-pass segmentation, edge defringe, light wrap, and drop shadow.
 */
export async function removeBackgroundFromStaticImage(
  imageElement: HTMLImageElement,
  config: ChromaKeyConfig,
  customImageElement?: HTMLImageElement | null
): Promise<string> {
  const width = imageElement.naturalWidth || 1280;
  const height = imageElement.naturalHeight || 720;
  const cacheKey = `${imageElement.src}_${config.backgroundId}_${config.mode}_${config.similarity}_${config.smoothness}`;

  const cached = staticImageCutoutCache.get(cacheKey);
  if (cached) return cached;

  const resultCanvas = document.createElement('canvas');
  resultCanvas.width = width;
  resultCanvas.height = height;
  const rCtx = resultCanvas.getContext('2d');
  if (!rCtx) return '';

  // 1. Draw virtual background
  renderVirtualBackground(rCtx, config.backgroundId, width, height, customImageElement);

  // 2. Process image cutout using AI segmenter
  let segmenter = aiSegmenter;
  if (!segmenter) {
    segmenter = await initAiSegmenter();
  }

  if (segmenter) {
    try {
      const now = performance.now();
      const ts = now > lastAiTimestamp ? now : lastAiTimestamp + 1;
      lastAiTimestamp = ts;

      const imgCanvas = document.createElement('canvas');
      imgCanvas.width = width;
      imgCanvas.height = height;
      const iCtx = imgCanvas.getContext('2d');
      if (iCtx) {
        iCtx.drawImage(imageElement, 0, 0, width, height);
        const result = segmenter.segmentForVideo(imgCanvas, ts);
        const mask = result.confidenceMasks?.[0];

        if (mask) {
          const maskW = (mask as any).width || 256;
          const maskH = (mask as any).height || 256;
          const floatData = mask.getAsFloat32Array();

          const mCanvas = document.createElement('canvas');
          mCanvas.width = maskW;
          mCanvas.height = maskH;
          const mCtx = mCanvas.getContext('2d');
          if (mCtx) {
            const imgData = mCtx.createImageData(maskW, maskH);
            const pixels = imgData.data;
            const len = floatData.length;
            const threshold = 0.22;
            const feather = 0.18;

            for (let i = 0; i < len; i++) {
              const conf = floatData[i];
              const pIdx = i * 4;
              pixels[pIdx] = 255;
              pixels[pIdx + 1] = 255;
              pixels[pIdx + 2] = 255;

              if (conf <= threshold) {
                pixels[pIdx + 3] = 0;
              } else if (conf >= threshold + feather) {
                pixels[pIdx + 3] = 255;
              } else {
                const t = (conf - threshold) / feather;
                pixels[pIdx + 3] = Math.round(t * t * (3 - 2 * t) * 255);
              }
            }
            mCtx.putImageData(imgData, 0, 0);

            // High-resolution antialiasing filter
            const sCanvas = document.createElement('canvas');
            sCanvas.width = width;
            sCanvas.height = height;
            const sCtx = sCanvas.getContext('2d');
            if (sCtx) {
              sCtx.imageSmoothingEnabled = true;
              sCtx.imageSmoothingQuality = 'high';
              sCtx.drawImage(mCanvas, 0, 0, width, height);

              // Cut out image using mask
              iCtx.globalCompositeOperation = 'destination-in';
              iCtx.drawImage(sCanvas, 0, 0, width, height);
              iCtx.globalCompositeOperation = 'source-over';

              // Edge defringe
              const frame = iCtx.getImageData(0, 0, width, height);
              defringeCutoutEdges(frame.data, width, height, 0.5);
              iCtx.putImageData(frame, 0, 0);

              // Composite with effects onto result canvas
              compositeKeyedSubjectWithEffects(rCtx, imgCanvas, config.backgroundId, 0, 0, width, height, config);

              if ((mask as any).close) (mask as any).close();
              const finalDataUrl = resultCanvas.toDataURL('image/png');
              staticImageCutoutCache.set(cacheKey, finalDataUrl);
              return finalDataUrl;
            }
          }
        }
      }
    } catch (err) {
      console.warn('Static image AI segmentation error:', err);
    }
  }

  // Fallback: draw original image
  rCtx.drawImage(imageElement, 0, 0, width, height);
  const fallbackUrl = resultCanvas.toDataURL('image/png');
  return fallbackUrl;
}

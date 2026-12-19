/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { CardState, CardTemplateConfig } from '../types/card';
import { CARD_CORNER_RADIUS_CSS, CARD_WIDTH_PX, CARD_HEIGHT_PX } from '../utils/cardLogic';
import { renderCardToCanvas } from '../utils/canvasRenderer';
import { BoosterPack3D } from './BoosterPack3D';
import { Sparkles, ArrowRight, X, ChevronRight, ChevronLeft } from 'lucide-react';

interface BoosterPackModalProps {
  isOpen: boolean;
  cardState: CardState;
  templates: CardTemplateConfig[];
  currentTemplateId: string;
  coupleNames?: string;
  soundEnabled: boolean;
  onSelectLayout: (tpl: CardTemplateConfig) => void;
  onConfirmAndContinue: () => void;
  onClose: () => void;
}

type PackPhase = 'sealed' | 'burst' | 'revealed';
type RipDirection = 'ltr' | 'rtl';

interface SparkParticle {
  id: number;
  leftPct: number;
  dx: number;
  dy: number;
  size: number;
  color: string;
  dur: number;
}

/** Shared lazy AudioContext so rapid foil ticks never exceed Safari's context limit. */
let sharedAudioCtx: AudioContext | null = null;
function getAudioCtx(): AudioContext | null {
  try {
    if (!sharedAudioCtx) {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return null;
      sharedAudioCtx = new AudioCtx();
    }
    if (sharedAudioCtx.state === 'suspended') {
      sharedAudioCtx.resume().catch(() => {});
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

/** Tactile foil crinkle + rising tension pitch as the guest swipes across the tear seam */
function playCrinkleTick(progress: number) {
  try {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const len = Math.floor(ctx.sampleRate * 0.042);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const env = Math.pow(1 - i / len, 1.4);
      ch[i] = (Math.random() * 2 - 1) * env * (0.28 + progress * 0.22);
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.setValueAtTime(2.2, now);
    filter.frequency.setValueAtTime(1500 + progress * 3200, now);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.32, now);
    gain.gain.exponentialRampToValueAtTime(0.01, now + 0.042);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);

    // Subtle rising shimmer harmonic as you approach the snap point
    if (progress > 0.35) {
      const osc = ctx.createOscillator();
      const oGain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(660 + progress * 620, now);
      oGain.gain.setValueAtTime(0.055, now);
      oGain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
      osc.connect(oGain);
      oGain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.06);
    }
  } catch {}
}

/** Crisp foil snap + upward crystalline shimmer when the rip completes */
function playPackRipComplete() {
  try {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const duration = 0.36;
    const bufferSize = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      const env = Math.sin((i / bufferSize) * Math.PI);
      data[i] = (Math.random() * 2 - 1) * env * 0.55;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1900, now);
    filter.frequency.exponentialRampToValueAtTime(5600, now + duration);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.5, now);
    gain.gain.exponentialRampToValueAtTime(0.01, now + duration);
    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    noise.start(now);

    // Sparkling crystalline sweep
    [880, 1174.66, 1567.98].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      const t0 = now + 0.04 + idx * 0.055;
      osc.frequency.setValueAtTime(freq, t0);
      g.gain.setValueAtTime(0.14, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.26);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.26);
    });
  } catch {}
}

function playPullFanfare() {
  try {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [
      { f: 587.33, t: 0, d: 0.11 },
      { f: 783.99, t: 0.08, d: 0.11 },
      { f: 987.77, t: 0.16, d: 0.13 },
      { f: 1174.66, t: 0.26, d: 0.48 },
      { f: 1567.98, t: 0.31, d: 0.46 }
    ];
    notes.forEach(({ f, t, d }) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, now + t);
      gain.gain.setValueAtTime(0.2, now + t);
      gain.gain.exponentialRampToValueAtTime(0.001, now + t + d);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + t);
      osc.stop(now + t + d);
    });
  } catch {}
}

const SPARK_COLORS = ['#fde047', '#ffffff', '#38bdf8', '#f472b6', '#fbbf24'];

/** Precomputed radial burst sparks emitted when the foil pack tears open */
const BURST_SPARKS = Array.from({ length: 18 }, (_, i) => {
  const angle = (i / 18) * Math.PI * 2 + (i % 2) * 0.14;
  const dist = 78 + (i % 3) * 34;
  return {
    id: i,
    dx: Math.round(Math.cos(angle) * dist),
    dy: Math.round(Math.sin(angle) * dist) - 24,
    size: i % 3 === 0 ? 11 : 7,
    color: SPARK_COLORS[i % SPARK_COLORS.length],
    dur: 0.55 + (i % 4) * 0.1
  };
});

/** Crisp jagged foil tear SVG strip */
const SerratedFoilEdge: React.FC<{ flip?: boolean; className?: string }> = ({
  flip = false,
  className = ''
}) => (
  <svg
    viewBox="0 0 220 10"
    preserveAspectRatio="none"
    className={`w-full h-[8px] block pointer-events-none ${flip ? 'rotate-180' : ''} ${className}`}
    aria-hidden="true"
  >
    <polygon
      points="0,0 10,9 20,1 30,9 40,1 50,9 60,1 70,9 80,1 90,9 100,1 110,9 120,1 130,9 140,1 150,9 160,1 170,9 180,1 190,9 200,1 210,9 220,0 220,10 0,10"
      fill="#e2e8f0"
    />
  </svg>
);

export const BoosterPackModal: React.FC<BoosterPackModalProps> = ({
  isOpen,
  cardState,
  templates,
  currentTemplateId,
  coupleNames,
  soundEnabled,
  onSelectLayout,
  onConfirmAndContinue,
  onClose
}) => {
  const [phase, setPhase] = useState<PackPhase>('sealed');
  const [pulledTemplate, setPulledTemplate] = useState<CardTemplateConfig | null>(null);
  const [ripProgress, setRipProgress] = useState<number>(0);
  const [ripDir, setRipDir] = useState<RipDirection>('ltr');
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [isAutoRipping, setIsAutoRipping] = useState<boolean>(false);
  const [showFlash, setShowFlash] = useState<boolean>(false);
  const [liveSparks, setLiveSparks] = useState<SparkParticle[]>([]);
  const [tilt, setTilt] = useState<{ rx: number; ry: number; glareX: number; glareY: number }>({
    rx: 0,
    ry: 0,
    glareX: 50,
    glareY: 50
  });

  const tearZoneRef = useRef<HTMLDivElement | null>(null);
  const dragStartXRef = useRef<number>(0);
  const dragStartTimeRef = useRef<number>(0);
  const dragDirRef = useRef<RipDirection>('ltr');
  const lastTickStepRef = useRef<number>(0);
  const sparkIdRef = useRef<number>(1);
  const ripTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoRipRafRef = useRef<number | null>(null);
  const revealCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const spawnTearSparks = useCallback((progress: number, dir: RipDirection) => {
    const leftPct = dir === 'ltr' ? Math.round(progress * 100) : Math.round((1 - progress) * 100);
    const created: SparkParticle[] = Array.from({ length: 3 }, (_, idx) => {
      const id = sparkIdRef.current++;
      const spreadX = (dir === 'ltr' ? -1 : 1) * (18 + Math.random() * 44) + (Math.random() - 0.5) * 28;
      const spreadY = -(18 + Math.random() * 48) + idx * 8;
      return {
        id,
        leftPct,
        dx: Math.round(spreadX),
        dy: Math.round(spreadY),
        size: 5 + Math.round(Math.random() * 5),
        color: SPARK_COLORS[id % SPARK_COLORS.length],
        dur: 0.36 + Math.random() * 0.22
      };
    });
    setLiveSparks((prev) => [...prev.slice(-14), ...created]);
  }, []);

  // Render the full revealed card (frame + placeholder art + all card text, energies, GX logo, event logo)
  useEffect(() => {
    if (phase !== 'revealed' || !pulledTemplate) return;
    const draw = () => {
      const canvas = revealCanvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      renderCardToCanvas(
        ctx,
        {
          ...cardState,
          templateId: pulledTemplate.id,
          stage: pulledTemplate.defaultStage,
          hp: pulledTemplate.defaultHp,
          selectedAttackIndex: 0,
          isLiveViewActive: false,
          countdownSeconds: null,
          isFlashing: false
        },
        pulledTemplate,
        null,
        null,
        { hideLiveHud: true }
      );
    };
    draw();
    const t1 = setTimeout(draw, 150);
    const t2 = setTimeout(draw, 450);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [phase, pulledTemplate, cardState]);

  useEffect(() => {
    if (isOpen) {
      setPhase('sealed');
      setPulledTemplate(null);
      setRipProgress(0);
      setRipDir('ltr');
      setIsDragging(false);
      setIsAutoRipping(false);
      setShowFlash(false);
      setLiveSparks([]);
      setTilt({ rx: 0, ry: 0, glareX: 50, glareY: 50 });
    }
    return () => {
      if (ripTimerRef.current) clearTimeout(ripTimerRef.current);
      if (autoRipRafRef.current) cancelAnimationFrame(autoRipRafRef.current);
    };
  }, [isOpen]);

  if (!isOpen || templates.length === 0) return null;

  const completeRip = (dir: RipDirection = dragDirRef.current) => {
    if (phase !== 'sealed') return;
    if (autoRipRafRef.current) {
      cancelAnimationFrame(autoRipRafRef.current);
      autoRipRafRef.current = null;
    }
    setIsDragging(false);
    setIsAutoRipping(false);
    setRipDir(dir);
    setRipProgress(1);
    setPhase('burst');
    if (soundEnabled) playPackRipComplete();

    // Pick a random template (prefer a different one than currently shown when > 1)
    const lastId = pulledTemplate?.id || currentTemplateId;
    const pool = templates.length > 1 ? templates.filter((t) => t.id !== lastId) : templates;
    const picked = pool[Math.floor(Math.random() * pool.length)] || templates[0];

    setPulledTemplate(picked);
    onSelectLayout(picked);

    ripTimerRef.current = setTimeout(() => {
      setShowFlash(true);
      setPhase('revealed');
      setTilt({ rx: 0, ry: 0, glareX: 50, glareY: 50 });
      if (soundEnabled) playPullFanfare();
      setTimeout(() => setShowFlash(false), 180);
    }, 1180);
  };

  // Smooth animated rip when tapping the fallback button (so tapping still feels juicy!)
  const handleTapAutoRip = () => {
    if (phase !== 'sealed' || isAutoRipping) return;
    setIsAutoRipping(true);
    dragDirRef.current = 'ltr';
    setRipDir('ltr');
    lastTickStepRef.current = 0;
    const start = performance.now();
    const dur = 420;

    const stepAnim = (now: number) => {
      const p = Math.min(1, (now - start) / dur);
      const eased = p < 0.78
        ? (1 - Math.pow(1 - p / 0.78, 2.4)) * 0.72
        : 0.72 + (1 - Math.pow(1 - (p - 0.78) / 0.22, 1.6)) * 0.28;
      setRipProgress(eased);
      const tickStep = Math.floor(eased * 7);
      if (tickStep > lastTickStepRef.current) {
        lastTickStepRef.current = tickStep;
        if (soundEnabled) playCrinkleTick(eased);
        spawnTearSparks(eased, 'ltr');
      }
      if (p < 1) {
        autoRipRafRef.current = requestAnimationFrame(stepAnim);
      } else {
        autoRipRafRef.current = null;
        completeRip('ltr');
      }
    };
    autoRipRafRef.current = requestAnimationFrame(stepAnim);
  };

  // Interactive bi-directional swipe-to-rip pointer handlers (touch + mouse)
  const handleTearPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (phase !== 'sealed' || isAutoRipping) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const rect = tearZoneRef.current?.getBoundingClientRect();
    const relX = rect ? (e.clientX - rect.left) / Math.max(1, rect.width) : 0;
    const inferredDir: RipDirection = relX > 0.58 ? 'rtl' : 'ltr';
    dragDirRef.current = inferredDir;
    setRipDir(inferredDir);
    setIsDragging(true);
    dragStartXRef.current = e.clientX;
    dragStartTimeRef.current = performance.now();
    lastTickStepRef.current = 0;
  };

  const handleTearPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging || phase !== 'sealed') return;
    const rect = tearZoneRef.current?.getBoundingClientRect();
    const span = Math.max(110, (rect?.width || 220) * 0.78);
    const signedDelta = e.clientX - dragStartXRef.current;

    // Auto-flip direction if guest grabbed the center and swiped left
    if (ripProgress < 0.08 && Math.abs(signedDelta) > 10) {
      const nextDir: RipDirection = signedDelta < 0 ? 'rtl' : 'ltr';
      if (nextDir !== dragDirRef.current) {
        dragDirRef.current = nextDir;
        setRipDir(nextDir);
      }
    }

    const dirDelta = dragDirRef.current === 'ltr' ? signedDelta : -signedDelta;
    const nextProgress = Math.max(0, Math.min(1, dirDelta / span));
    setRipProgress(nextProgress);

    const step = Math.floor(nextProgress * 9);
    if (step > lastTickStepRef.current) {
      lastTickStepRef.current = step;
      if (soundEnabled) playCrinkleTick(nextProgress);
      spawnTearSparks(nextProgress, dragDirRef.current);
    }

    if (nextProgress >= 0.72) {
      completeRip(dragDirRef.current);
    }
  };

  const handleTearPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging || phase !== 'sealed') return;
    setIsDragging(false);
    const elapsed = Math.max(16, performance.now() - dragStartTimeRef.current);
    const signedDelta = e.clientX - dragStartXRef.current;
    const velocity = Math.abs(signedDelta) / elapsed; // px per ms
    // Fast confident flick (> 0.65 px/ms) or > 52% swipe finishes the rip!
    if (ripProgress >= 0.52 || (ripProgress >= 0.28 && velocity > 0.65)) {
      completeRip(dragDirRef.current);
    } else {
      setRipProgress(0);
    }
  };

  // Interactive 3D tilt for both the sealed pack and the revealed holographic card
  const handle3DTiltMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    setTilt({
      rx: (0.5 - py) * 18,
      ry: (px - 0.5) * 20,
      glareX: Math.round(px * 100),
      glareY: Math.round(py * 100)
    });
  };

  const reset3DTilt = () => setTilt({ rx: 0, ry: 0, glareX: 50, glareY: 50 });

  // Tension micro-shake while pulling across the foil seam
  const tearJitterX =
    isDragging && ripProgress > 0.08 ? Math.sin(ripProgress * 55) * (1.2 + ripProgress * 2.4) : 0;
  const tearJitterY =
    isDragging && ripProgress > 0.08 ? Math.cos(ripProgress * 43) * (0.8 + ripProgress * 1.4) : 0;
  const pullTiltDeg =
    phase === 'sealed' && ripProgress > 0
      ? (ripDir === 'ltr' ? 1 : -1) * ripProgress * 4.5
      : 0;
  const peelAngle = (ripDir === 'ltr' ? -1 : 1) * ripProgress * 22;
  const peelLiftY = -ripProgress * 18;
  const peelShiftX = (ripDir === 'ltr' ? 1 : -1) * ripProgress * 10;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/84 backdrop-blur-md flex items-center justify-center p-4"
      onClick={() => {
        if (phase === 'sealed' && !isDragging && !isAutoRipping) onClose();
      }}
    >
      {/* Golden burst flash on reveal */}
      {showFlash && (
        <div className="fixed inset-0 z-[60] bg-amber-100/65 pointer-events-none animate-pack-flash" />
      )}

      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-md bg-[#0d121d]/96 border-4 border-black outline-2 outline-[#ffcb05] rounded-3xl shadow-[10px_10px_0_#000] p-5 sm:p-7 flex flex-col items-center text-center gap-4 overflow-hidden"
      >
        {phase !== 'revealed' ? (
          <>
            <div className="space-y-1.5 pr-6 pl-6 relative z-20">
              <span className="block text-xs sm:text-sm text-[#ffcb05] uppercase tracking-wider">
                ★ Mystery Booster Pack ★
              </span>
              <p className="text-[9px] sm:text-[10px] text-sky-300 leading-relaxed">
                {phase === 'burst'
                  ? 'OPENING YOUR CARD...'
                  : ripProgress > 0.1
                  ? 'KEEP SWIPING TO RIP!'
                  : 'Swipe across the top to rip open!'}
              </p>
            </div>

            {/* 3D Interactive Pack Stage */}
            <div
              className="relative w-64 sm:w-72 h-[348px] sm:h-[388px] flex items-center justify-center"
              style={{ perspective: '950px' }}
              onPointerMove={phase === 'sealed' && !isDragging ? handle3DTiltMove : undefined}
              onPointerLeave={reset3DTilt}
            >
              {/* Compact reveal glow, a few sparks, and the emerging card */}
              {phase === 'burst' && (
                <>
                  <div
                    className="absolute left-1/2 top-[40%] w-36 h-44 -translate-x-1/2 -translate-y-1/2 rounded-full pointer-events-none animate-pack-reveal-halo z-10"
                    style={{
                      background: 'radial-gradient(ellipse, rgba(253,224,71,0.34) 0%, rgba(56,189,248,0.16) 42%, transparent 74%)',
                      filter: 'blur(12px)'
                    }}
                  />

                  {/* A small handful of sparks flick outward without a large radial burst */}
                  {BURST_SPARKS.slice(0, 7).map((sp) => (
                    <div
                      key={sp.id}
                      className="absolute left-1/2 top-[34%] rounded-sm pointer-events-none animate-pack-spark z-40"
                      style={{
                        width: `${sp.size}px`,
                        height: `${sp.size}px`,
                        backgroundColor: sp.color,
                        boxShadow: `0 0 12px ${sp.color}`,
                        ['--spark-x' as string]: `${sp.dx}px`,
                        ['--spark-y' as string]: `${sp.dy}px`,
                        ['--spark-dur' as string]: `${sp.dur}s`
                      }}
                    />
                  ))}

                  {/* Glowing mystery card emerging upward from inside the pack */}
                  <div
                    className="absolute z-30 w-44 sm:w-48 aspect-[63/88] rounded-2xl border border-amber-100/80 shadow-[0_0_14px_rgba(253,224,71,0.34),0_0_28px_rgba(56,189,248,0.16)] pointer-events-none animate-pack-card-emerge flex items-center justify-center overflow-hidden"
                    style={{
                      background:
                        'linear-gradient(135deg, #fef08a 0%, #ffffff 35%, #38bdf8 70%, #f472b6 100%)'
                    }}
                  >
                    <Sparkles className="w-12 h-12 text-amber-500 drop-shadow-[0_0_12px_#fff]" />
                  </div>
                </>
              )}

              {/* The 3D Foil Pack */}
              <div
                className={`hidden relative w-52 sm:w-56 h-[320px] sm:h-[356px] select-none ${
                  phase === 'sealed' && !isDragging && !isAutoRipping ? 'animate-pack-float' : ''
                }`}
                style={{
                  transform:
                    phase === 'sealed'
                      ? `translate3d(${tearJitterX.toFixed(1)}px, ${tearJitterY.toFixed(1)}px, 0) rotateX(${tilt.rx.toFixed(1)}deg) rotateY(${tilt.ry.toFixed(1)}deg) rotateZ(${pullTiltDeg.toFixed(1)}deg)`
                      : undefined,
                  transition: isDragging || isAutoRipping ? 'none' : 'transform 180ms ease-out',
                  transformStyle: 'preserve-3d'
                }}
              >
                {/* TOP FOIL FLAP (peels back dynamically along the swipe direction, then spirals off!) */}
                <div
                  className={`relative z-30 w-full ${
                    phase === 'burst'
                      ? ripDir === 'ltr'
                        ? 'animate-pack-top-fly-right'
                        : 'animate-pack-top-fly-left'
                      : ''
                  }`}
                  style={{
                    transformOrigin: ripDir === 'ltr' ? 'right bottom' : 'left bottom',
                    transform:
                      phase === 'sealed'
                        ? `translate3d(${peelShiftX.toFixed(1)}px, ${peelLiftY.toFixed(1)}px, 0) rotate(${peelAngle.toFixed(1)}deg)`
                        : undefined,
                    transition: isDragging || isAutoRipping ? 'none' : 'transform 240ms cubic-bezier(0.22, 1, 0.36, 1)'
                  }}
                >
                  <div
                    className="h-11 w-full rounded-t-xl border-x-4 border-t-4 border-black flex items-center justify-center overflow-hidden relative"
                    style={{
                      background:
                        'repeating-linear-gradient(90deg, #e2e8f0 0px, #cbd5e1 4px, #94a3b8 6px, #f8fafc 10px)'
                    }}
                  >
                    <span className="text-[8px] text-slate-800 tracking-widest uppercase">
                      POKÉBOOTH TCG
                    </span>
                  </div>
                  {/* Jagged foil underside revealed as it tears */}
                  {(ripProgress > 0.04 || phase === 'burst') && (
                    <div className="w-full -mt-[1px] opacity-95">
                      <SerratedFoilEdge flip />
                    </div>
                  )}
                </div>

                {/* GENEROUS INTERACTIVE SWIPE-TO-RIP HIT ZONE (touch + mouse, left->right OR right->left) */}
                {phase === 'sealed' && (
                  <div
                    ref={tearZoneRef}
                    onPointerDown={handleTearPointerDown}
                    onPointerMove={handleTearPointerMove}
                    onPointerUp={handleTearPointerUp}
                    onPointerCancel={handleTearPointerUp}
                    style={{ touchAction: 'none' }}
                    className="relative z-40 -my-8 h-20 w-[calc(100%+44px)] -ml-[22px] flex items-center cursor-grab active:cursor-grabbing"
                  >
                    {/* Live spark particles popping off the tear tip */}
                    {liveSparks.map((sp) => (
                      <div
                        key={sp.id}
                        className="absolute top-1/2 rounded-sm pointer-events-none animate-pack-spark z-50"
                        style={{
                          left: `${sp.leftPct}%`,
                          width: `${sp.size}px`,
                          height: `${sp.size}px`,
                          backgroundColor: sp.color,
                          boxShadow: `0 0 10px ${sp.color}`,
                          ['--spark-x' as string]: `${sp.dx}px`,
                          ['--spark-y' as string]: `${sp.dy}px`,
                          ['--spark-dur' as string]: `${sp.dur}s`
                        }}
                      />
                    ))}

                    {/* Dashed cut guide + glowing sliced energy beam */}
                    <div className="w-full px-3">
                      <div className="w-full h-[3px] border-t-2 border-dashed border-sky-200/85 relative">
                        <div
                          className="absolute -top-[4px] h-[8px] rounded-full bg-gradient-to-r from-amber-300 via-white to-sky-300 shadow-[0_0_16px_#38bdf8,0_0_28px_#facc15]"
                          style={{
                            width: `${Math.round(ripProgress * 100)}%`,
                            left: ripDir === 'ltr' ? 0 : undefined,
                            right: ripDir === 'rtl' ? 0 : undefined
                          }}
                        />
                      </div>
                    </div>

                    {/* Sliding Handle / Sparkle Indicator */}
                    <div
                      className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-10 h-10 rounded-full bg-[#ffcb05] border-2 border-black shadow-[0_0_18px_rgba(255,203,5,0.95)] flex items-center justify-center text-black pointer-events-none ${
                        !isDragging && !isAutoRipping && ripProgress === 0 ? 'animate-swipe-guide' : ''
                      }`}
                      style={{
                        left:
                          ripDir === 'ltr'
                            ? `${Math.max(8, Math.min(92, 8 + ripProgress * 84))}%`
                            : `${Math.max(8, Math.min(92, 92 - ripProgress * 84))}%`,
                        transform: `translate(-50%, -50%) scale(${isDragging ? 1.14 : 1})`
                      }}
                    >
                      {ripDir === 'ltr' ? (
                        <ChevronRight className="w-5 h-5 stroke-[3]" />
                      ) : (
                        <ChevronLeft className="w-5 h-5 stroke-[3]" />
                      )}
                    </div>
                  </div>
                )}

                {/* BRIGHT GOLDEN CARD EDGE & LIGHT PEEKING OUT OF THE UNZIPPED SEAM */}
                {(ripProgress > 0.04 || phase === 'burst') && (
                  <div
                    className="relative z-20 mx-auto rounded-t-md pointer-events-none overflow-hidden"
                    style={{
                      width: `${Math.min(96, 22 + ripProgress * 78)}%`,
                      height: phase === 'burst' ? '18px' : `${Math.max(4, Math.round(ripProgress * 16))}px`,
                      background:
                        'linear-gradient(90deg, #38bdf8, #ffffff, #fde047, #ffffff, #f472b6, #38bdf8)',
                      boxShadow: '0 0 26px #fde047, 0 0 46px #38bdf8',
                      marginLeft: ripDir === 'ltr' ? '2%' : 'auto',
                      marginRight: ripDir === 'rtl' ? '2%' : 'auto'
                    }}
                  />
                )}

                {/* MAIN HOLOGRAPHIC FOIL BODY (drops away cleanly on burst!) */}
                <div className={phase === 'burst' ? 'animate-pack-body-drop' : isDragging && ripProgress > 0.08 ? 'animate-pack-tear-ripple' : ''}>
                  <div
                    className="relative z-10 w-full h-[238px] sm:h-[270px] border-x-4 border-black overflow-hidden flex flex-col items-center justify-between py-5 px-4 shadow-[0_14px_30px_rgba(0,0,0,0.65)]"
                    style={{
                      background:
                        'linear-gradient(145deg, #1d4ed8 0%, #312e81 36%, #6d28d9 70%, #b45309 100%)'
                    }}
                  >
                    {/* Continuous animated prismatic foil sheen */}
                    <div
                      className="absolute inset-y-0 w-24 pointer-events-none opacity-30 mix-blend-screen animate-pack-foil-sheen"
                      style={{
                        background:
                          'linear-gradient(90deg, transparent, rgba(255,255,255,0.85), rgba(253,224,71,0.6), transparent)'
                      }}
                    />

                    {/* Dynamic 3D holographic glare following pointer */}
                    <div
                      className="absolute inset-0 pointer-events-none opacity-45 mix-blend-screen"
                      style={{
                        background: `radial-gradient(circle at ${tilt.glareX}% ${tilt.glareY}%, rgba(255,255,255,0.7) 0%, rgba(56,189,248,0.32) 32%, transparent 68%)`
                      }}
                    />

                    <div className="relative z-10 space-y-1">
                      <span className="block text-[10px] sm:text-xs text-[#ffcb05] drop-shadow-[0_2px_0_#000] uppercase">
                        POKÉBOOTH
                      </span>
                      <span className="block text-[8px] text-sky-200 uppercase tracking-widest">
                        SPECIAL EDITION
                      </span>
                    </div>

                    {/* Central Mystery Pokéball Emblem */}
                    <div className="relative z-10 w-24 h-24 sm:w-28 sm:h-28 rounded-full border-4 border-[#ffcb05] bg-slate-950/60 shadow-[0_0_26px_rgba(255,203,5,0.55)] flex items-center justify-center">
                      <svg viewBox="0 0 32 32" className="w-16 h-16 sm:w-20 sm:h-20" fill="none">
                        <circle cx="16" cy="16" r="14.5" stroke="#ffcb05" strokeWidth="2" fill="#0f172a" />
                        <path d="M 2 16 A 14 14 0 0 1 30 16 Z" fill="#ef4444" />
                        <path d="M 2 16 A 14 14 0 0 0 30 16 Z" fill="#f8fafc" />
                        <rect x="1.5" y="14.5" width="29" height="3" fill="#0f172a" />
                        <circle cx="16" cy="16" r="5" fill="#0f172a" stroke="#ffcb05" strokeWidth="1.5" />
                        <circle cx="16" cy="16" r="2.5" fill="#ffffff" />
                      </svg>
                    </div>

                    <div className="relative z-10 space-y-1.5">
                      {coupleNames?.trim() && (
                        <span className="block text-[8px] text-amber-200 truncate max-w-[180px]">
                          {coupleNames}
                        </span>
                      )}
                      <span className="inline-block px-2.5 py-1 rounded-lg bg-[#ffcb05] text-black text-[9px] uppercase border-2 border-black shadow-[2px_2px_0_#000]">
                        1 RANDOM CARD
                      </span>
                    </div>
                  </div>

                  {/* Bottom crimped foil seal */}
                  <div
                    className="relative z-10 h-7 w-full rounded-b-xl border-x-4 border-b-4 border-black"
                    style={{
                      background:
                        'repeating-linear-gradient(90deg, #e2e8f0 0px, #cbd5e1 4px, #94a3b8 6px, #f8fafc 10px)'
                    }}
                  />
                </div>
              </div>
              <div className="absolute inset-0 z-10 flex items-center justify-center pointer-events-none">
                <div className="w-60 sm:w-68 h-[340px] sm:h-[380px] pointer-events-auto">
                  <BoosterPack3D
                    artworkUrl={cardState.boosterPackArtworkUrl}
                    eventLogoUrl={cardState.showEventLogo !== false ? cardState.eventLogoUrl : null}
                    coupleNames={coupleNames}
                    opening={phase !== 'sealed'}
                    ripProgress={ripProgress}
                    ripDir={ripDir}
                    isDragging={isDragging}
                    onPointerDown={handleTearPointerDown}
                    onPointerMove={handleTearPointerMove}
                    onPointerUp={handleTearPointerUp}
                    onPointerCancel={handleTearPointerUp}
                  />
                </div>
              </div>
            </div>

            {/* Quick tap fallback button (triggers smooth animated rip) */}
            <button
              type="button"
              onClick={handleTapAutoRip}
              disabled={phase !== 'sealed' || isAutoRipping}
              className="relative z-20 w-full h-12 sm:h-14 bg-[#ffcb05] hover:bg-amber-300 text-black text-[10px] sm:text-xs uppercase rounded-2xl border-4 border-black shadow-[4px_4px_0_#000] flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              <Sparkles className="w-4 h-4 shrink-0" />
              <span>
                {phase === 'burst' || isAutoRipping ? 'RIPPING OPEN...' : 'SWIPE TOP OR TAP TO RIP!'}
              </span>
            </button>
          </>
        ) : (
          <>
            <div className="space-y-1.5 pr-4 pl-4">
              <span className="block text-xs sm:text-sm text-[#ffcb05] uppercase tracking-wider">
                ★ YOU PULLED ★
              </span>
              <span className="block text-xs sm:text-base text-white">
                {pulledTemplate?.name}
              </span>
            </div>

            {/* Revealed Full Card Preview with live 3D holographic tilt & prismatic foil glare */}
            {pulledTemplate && (
              <div
                style={{ perspective: '950px' }}
                onPointerMove={handle3DTiltMove}
                onPointerLeave={reset3DTilt}
                className="relative flex items-center justify-center py-1"
              >
                <div
                  style={{
                    borderRadius: CARD_CORNER_RADIUS_CSS,
                    transform: `rotateX(${tilt.rx.toFixed(1)}deg) rotateY(${tilt.ry.toFixed(1)}deg)`,
                    transition: 'transform 140ms ease-out'
                  }}
                  className="relative w-52 sm:w-60 aspect-[63/88] overflow-hidden border-2 border-[#ffcb05] bg-slate-950 shadow-[0_0_38px_rgba(255,203,5,0.6)] animate-pack-card-rise flex items-center justify-center"
                >
                  <canvas
                    ref={revealCanvasRef}
                    width={CARD_WIDTH_PX}
                    height={CARD_HEIGHT_PX}
                    className="w-full h-full block"
                  />
                  {/* Interactive prismatic foil glare */}
                  <div
                    className="absolute inset-0 pointer-events-none mix-blend-screen opacity-40"
                    style={{
                      background: `radial-gradient(circle at ${tilt.glareX}% ${tilt.glareY}%, rgba(255,255,255,0.82) 0%, rgba(255,203,5,0.34) 26%, rgba(56,189,248,0.28) 50%, rgba(244,114,182,0.22) 68%, transparent 80%)`
                    }}
                  />
                </div>
              </div>
            )}

            <div className="w-full space-y-2.5">
              <button
                type="button"
                onClick={onConfirmAndContinue}
                className="w-full h-12 sm:h-14 bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm uppercase rounded-2xl border-4 border-black shadow-[4px_4px_0_#000] flex items-center justify-center gap-2 cursor-pointer"
              >
                <span>USE THIS CARD</span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </button>
              <p className="text-[8px] sm:text-[9px] text-zinc-400 uppercase tracking-wide">
                Pack opened — this is your card style!
              </p>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

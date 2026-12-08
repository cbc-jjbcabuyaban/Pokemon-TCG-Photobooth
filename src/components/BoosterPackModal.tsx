/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import { CardState, CardTemplateConfig } from '../types/card';
import { CARD_CORNER_RADIUS_CSS, CARD_WIDTH_PX, CARD_HEIGHT_PX } from '../utils/cardLogic';
import { renderCardToCanvas } from '../utils/canvasRenderer';
import { Sparkles, ArrowRight, X, ChevronRight } from 'lucide-react';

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

/** Subtle foil crinkle tick while swiping across the tear seam */
function playCrinkleTick(progress: number) {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const len = Math.floor(ctx.sampleRate * 0.035);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      ch[i] = (Math.random() * 2 - 1) * (1 - i / len) * 0.3;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1600 + progress * 2400, ctx.currentTime);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.28, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.035);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start();
  } catch {}
}

/** Crisp foil tear + shimmer burst when the rip completes */
function playPackRipComplete() {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const duration = 0.34;
    const bufferSize = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      const env = Math.sin((i / bufferSize) * Math.PI);
      data[i] = (Math.random() * 2 - 1) * env * 0.5;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1800, ctx.currentTime);
    filter.frequency.exponentialRampToValueAtTime(4800, ctx.currentTime + duration);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.48, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + duration);
    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    noise.start();
  } catch {}
}

function playPullFanfare() {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const notes = [
      { f: 587.33, t: 0, d: 0.1 },
      { f: 783.99, t: 0.08, d: 0.1 },
      { f: 987.77, t: 0.16, d: 0.12 },
      { f: 1174.66, t: 0.26, d: 0.42 }
    ];
    notes.forEach(({ f, t, d }) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, ctx.currentTime + t);
      gain.gain.setValueAtTime(0.24, ctx.currentTime + t);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + t + d);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + t);
      osc.stop(ctx.currentTime + t + d);
    });
  } catch {}
}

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
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [showFlash, setShowFlash] = useState<boolean>(false);
  const [tilt, setTilt] = useState<{ rx: number; ry: number; glareX: number; glareY: number }>({
    rx: 0,
    ry: 0,
    glareX: 50,
    glareY: 50
  });

  const tearZoneRef = useRef<HTMLDivElement | null>(null);
  const dragStartXRef = useRef<number>(0);
  const lastTickStepRef = useRef<number>(0);
  const ripTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const revealCanvasRef = useRef<HTMLCanvasElement | null>(null);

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
      setIsDragging(false);
      setShowFlash(false);
      setTilt({ rx: 0, ry: 0, glareX: 50, glareY: 50 });
    }
    return () => {
      if (ripTimerRef.current) clearTimeout(ripTimerRef.current);
    };
  }, [isOpen]);

  if (!isOpen || templates.length === 0) return null;

  const completeRip = () => {
    if (phase !== 'sealed') return;
    setIsDragging(false);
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
      setTimeout(() => setShowFlash(false), 260);
    }, 680);
  };

  // Interactive swipe-to-rip pointer handlers (works with touch on iPad/phone & mouse on Mac)
  const handleTearPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (phase !== 'sealed') return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDragging(true);
    dragStartXRef.current = e.clientX;
    lastTickStepRef.current = 0;
  };

  const handleTearPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging || phase !== 'sealed') return;
    const rect = tearZoneRef.current?.getBoundingClientRect();
    const span = Math.max(120, (rect?.width || 220) * 0.85);
    const delta = Math.abs(e.clientX - dragStartXRef.current);
    const nextProgress = Math.max(0, Math.min(1, delta / span));
    setRipProgress(nextProgress);

    const step = Math.floor(nextProgress * 8);
    if (step > lastTickStepRef.current && soundEnabled) {
      lastTickStepRef.current = step;
      playCrinkleTick(nextProgress);
    }

    if (nextProgress >= 0.68) {
      completeRip();
    }
  };

  const handleTearPointerUp = () => {
    if (!isDragging || phase !== 'sealed') return;
    setIsDragging(false);
    if (ripProgress >= 0.62) {
      completeRip();
    } else {
      // Snap smoothly back if not swiped far enough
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

  return (
    <div
      className="fixed inset-0 z-50 bg-black/82 backdrop-blur-md flex items-center justify-center p-4"
      onClick={() => {
        if (phase === 'sealed' && !isDragging) onClose();
      }}
    >
      {/* Golden burst flash on reveal */}
      {showFlash && (
        <div className="fixed inset-0 z-[60] bg-amber-100/90 pointer-events-none transition-opacity duration-200" />
      )}

      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-md bg-[#0d121d]/96 border-4 border-black outline-2 outline-[#ffcb05] rounded-3xl shadow-[10px_10px_0_#000] p-5 sm:p-7 flex flex-col items-center text-center gap-4 overflow-hidden"
      >
        {/* Close button: only available before ripping the pack */}
        {phase === 'sealed' && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close booster pack"
            className="absolute top-3.5 right-3.5 z-30 w-8 h-8 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center text-zinc-200 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}

        {phase !== 'revealed' ? (
          <>
            <div className="space-y-1.5 pr-6 pl-6 relative z-20">
              <span className="block text-xs sm:text-sm text-[#ffcb05] uppercase tracking-wider">
                ★ Mystery Booster Pack ★
              </span>
              <p className="text-[9px] sm:text-[10px] text-sky-300 leading-relaxed">
                {phase === 'burst'
                  ? 'OPENING YOUR CARD...'
                  : 'Swipe across the top to rip open!'}
              </p>
            </div>

            {/* 3D Interactive Pack Stage */}
            <div
              className="relative w-60 sm:w-64 h-[340px] sm:h-[380px] flex items-center justify-center"
              style={{ perspective: '900px' }}
              onPointerMove={phase === 'sealed' && !isDragging ? handle3DTiltMove : undefined}
              onPointerLeave={reset3DTilt}
            >
              {/* God-rays & Shockwave Ring during burst */}
              {phase === 'burst' && (
                <>
                  <div
                    className="absolute inset-[-60px] rounded-full pointer-events-none animate-pack-god-rays z-10"
                    style={{
                      background:
                        'repeating-conic-gradient(from 0deg, rgba(255,203,5,0.65) 0deg 10deg, transparent 10deg 24deg)'
                    }}
                  />
                  <div className="absolute w-44 h-44 rounded-full border-4 border-amber-300 shadow-[0_0_40px_#fde047] pointer-events-none animate-pack-shockwave z-10" />
                </>
              )}

              {/* The 3D Foil Pack */}
              <div
                className={`relative w-52 sm:w-56 h-[320px] sm:h-[356px] select-none ${
                  phase === 'sealed' && !isDragging ? 'animate-pack-float' : ''
                }`}
                style={{
                  transform:
                    phase === 'sealed'
                      ? `rotateX(${tilt.rx.toFixed(1)}deg) rotateY(${tilt.ry.toFixed(1)}deg)`
                      : undefined,
                  transition: isDragging ? 'none' : 'transform 180ms ease-out',
                  transformStyle: 'preserve-3d'
                }}
              >
                {/* TOP FOIL FLAP (peels back dynamically while swiping, then flies off on burst!) */}
                <div
                  className={`relative z-30 h-11 w-full rounded-t-xl border-x-4 border-t-4 border-black flex items-center justify-center overflow-hidden ${
                    phase === 'burst' ? 'animate-pack-top-fly' : ''
                  }`}
                  style={{
                    background:
                      'repeating-linear-gradient(90deg, #e2e8f0 0px, #cbd5e1 4px, #94a3b8 6px, #f8fafc 10px)',
                    transformOrigin: 'right bottom',
                    transform:
                      phase === 'sealed'
                        ? `translateY(${(-ripProgress * 12).toFixed(1)}px) rotate(${(-ripProgress * 16).toFixed(1)}deg)`
                        : undefined,
                    transition: isDragging ? 'none' : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)'
                  }}
                >
                  <span className="text-[8px] text-slate-800 tracking-widest uppercase">
                    POKÉBOOTH TCG
                  </span>
                </div>

                {/* INTERACTIVE SWIPE-TO-RIP SEAM (Pokémon TCG Pocket glowing cut line) */}
                {phase === 'sealed' && (
                  <div
                    ref={tearZoneRef}
                    onPointerDown={handleTearPointerDown}
                    onPointerMove={handleTearPointerMove}
                    onPointerUp={handleTearPointerUp}
                    onPointerCancel={handleTearPointerUp}
                    style={{ touchAction: 'none' }}
                    className="relative z-40 -my-3 h-10 w-[calc(100%+24px)] -ml-3 flex items-center cursor-grab active:cursor-grabbing"
                  >
                    {/* Dashed cut guide */}
                    <div className="w-full h-[3px] border-t-2 border-dashed border-sky-200/80 relative">
                      {/* Glowing sliced energy trail following finger */}
                      <div
                        className="absolute left-0 -top-[3px] h-[6px] rounded-full bg-gradient-to-r from-amber-300 via-white to-sky-300 shadow-[0_0_14px_#38bdf8,0_0_24px_#facc15]"
                        style={{ width: `${Math.round(ripProgress * 100)}%` }}
                      />
                    </div>

                    {/* Sliding Handle / Sparkle Indicator */}
                    <div
                      className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-9 h-9 rounded-full bg-[#ffcb05] border-2 border-black shadow-[0_0_16px_rgba(255,203,5,0.9)] flex items-center justify-center text-black pointer-events-none ${
                        !isDragging && ripProgress === 0 ? 'animate-swipe-guide' : ''
                      }`}
                      style={{
                        left: `${Math.max(8, Math.min(94, 8 + ripProgress * 86))}%`
                      }}
                    >
                      <ChevronRight className="w-5 h-5 stroke-[3]" />
                    </div>
                  </div>
                )}

                {/* BRIGHT LIGHT GLOW PEEKING OUT OF THE OPEN SEAM */}
                {(ripProgress > 0.05 || phase === 'burst') && (
                  <div
                    className="relative z-20 w-full rounded-sm pointer-events-none"
                    style={{
                      height: phase === 'burst' ? '14px' : `${Math.round(ripProgress * 10)}px`,
                      background: 'linear-gradient(90deg, #38bdf8, #ffffff, #fde047, #ffffff, #38bdf8)',
                      boxShadow: '0 0 24px #fde047, 0 0 42px #38bdf8'
                    }}
                  />
                )}

                {/* MAIN HOLOGRAPHIC FOIL BODY (drops away cleanly on burst!) */}
                <div className={phase === 'burst' ? 'animate-pack-body-drop' : ''}>
                  <div
                    className="relative z-10 w-full h-[238px] sm:h-[270px] border-x-4 border-black overflow-hidden flex flex-col items-center justify-between py-5 px-4 shadow-[0_14px_30px_rgba(0,0,0,0.65)]"
                    style={{
                      background:
                        'linear-gradient(145deg, #1d4ed8 0%, #312e81 38%, #6d28d9 72%, #b45309 100%)'
                    }}
                  >
                    {/* Dynamic 3D holographic glare following pointer */}
                    <div
                      className="absolute inset-0 pointer-events-none opacity-45 mix-blend-screen"
                      style={{
                        background: `radial-gradient(circle at ${tilt.glareX}% ${tilt.glareY}%, rgba(255,255,255,0.65) 0%, rgba(56,189,248,0.28) 32%, transparent 68%)`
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
                    <div className="relative z-10 w-24 h-24 sm:w-28 sm:h-28 rounded-full border-4 border-[#ffcb05] bg-slate-950/60 shadow-[0_0_24px_rgba(255,203,5,0.5)] flex items-center justify-center">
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
            </div>

            {/* Quick tap fallback button */}
            <button
              type="button"
              onClick={completeRip}
              disabled={phase !== 'sealed'}
              className="relative z-20 w-full h-12 sm:h-14 bg-[#ffcb05] hover:bg-amber-300 text-black text-[10px] sm:text-xs uppercase rounded-2xl border-4 border-black shadow-[4px_4px_0_#000] flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              <Sparkles className="w-4 h-4 shrink-0" />
              <span>{phase === 'burst' ? 'OPENING...' : 'SWIPE TOP OR TAP TO RIP!'}</span>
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

            {/* Revealed Full Card Preview with live 3D holographic tilt & foil glare */}
            {pulledTemplate && (
              <div
                style={{ perspective: '900px' }}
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
                  className="relative w-52 sm:w-60 aspect-[63/88] overflow-hidden border-2 border-[#ffcb05] bg-slate-950 shadow-[0_0_36px_rgba(255,203,5,0.55)] animate-pack-card-rise flex items-center justify-center"
                >
                  <canvas
                    ref={revealCanvasRef}
                    width={CARD_WIDTH_PX}
                    height={CARD_HEIGHT_PX}
                    className="w-full h-full block"
                  />
                  {/* Interactive prismatic foil glare */}
                  <div
                    className="absolute inset-0 pointer-events-none mix-blend-screen opacity-35"
                    style={{
                      background: `radial-gradient(circle at ${tilt.glareX}% ${tilt.glareY}%, rgba(255,255,255,0.75) 0%, rgba(255,203,5,0.3) 28%, rgba(56,189,248,0.25) 52%, transparent 72%)`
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

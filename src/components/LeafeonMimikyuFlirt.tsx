/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { memo, useEffect, useState } from 'react';

const LEAFEON_ANIMATED =
  'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/showdown/470.gif';
const LEAFEON_STATIC =
  'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/470.png';

const MIMIKYU_ANIMATED =
  'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/showdown/778.gif';
const MIMIKYU_STATIC =
  'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/778.png';

/** Crisp 8-bit pixel-art heart SVG */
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

type Phase = 'reset' | 'walk_in' | 'flirt' | 'walk_out' | 'rest';

export interface LeafeonMimikyuFlirtProps {
  /** Width in px of the centered card so the pair stays cleanly in the left/right side margin. */
  cardWidth: number;
}

/**
 * Animated Leafeon (#470) & Mimikyu (#778) duo that walk in from off-screen and
 * from behind the card to meet in the open left or right margin, flirt with
 * floating 8-bit hearts above them, then turn around and walk back off.
 */
export const LeafeonMimikyuFlirt: React.FC<LeafeonMimikyuFlirtProps> = memo(({ cardWidth }) => {
  const [side, setSide] = useState<'left' | 'right'>(() => (Math.random() < 0.5 ? 'left' : 'right'));
  const [phase, setPhase] = useState<Phase>('rest');
  const isFirstAppearanceRef = React.useRef(true);
  const [viewportW, setViewportW] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1280
  );
  const [leafeonSrc, setLeafeonSrc] = useState(LEAFEON_ANIMATED);
  const [mimikyuSrc, setMimikyuSrc] = useState(MIMIKYU_ANIMATED);

  useEffect(() => {
    const onResize = () => setViewportW(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Choreography loop with random appearance timing:
  // initial rest (2–6s) -> reset (60ms) -> walk_in (2.8s) -> flirt (4–7s)
  // -> walk_out (2.8s) -> random rest (6–18s) -> random side -> repeat
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    if (phase === 'reset') {
      timer = setTimeout(() => setPhase('walk_in'), 60);
    } else if (phase === 'walk_in') {
      timer = setTimeout(() => setPhase('flirt'), 2800);
    } else if (phase === 'flirt') {
      const flirtMs = 4000 + Math.random() * 3000;
      timer = setTimeout(() => setPhase('walk_out'), flirtMs);
    } else if (phase === 'walk_out') {
      timer = setTimeout(() => setPhase('rest'), 2800);
    } else {
      const restMs = isFirstAppearanceRef.current
        ? 2000 + Math.random() * 4000
        : 6000 + Math.random() * 12000;
      isFirstAppearanceRef.current = false;
      timer = setTimeout(() => {
        setSide(Math.random() < 0.5 ? 'left' : 'right');
        setPhase('reset');
      }, restMs);
    }
    return () => clearTimeout(timer);
  }, [phase]);

  // Compute safe side-margin width outside the centered card
  const sideSpace = Math.max(0, (viewportW - cardWidth) / 2);

  // If the screen is ultra-narrow (no side margin clear of the card), hide cleanly
  if (sideSpace < 120) return null;

  const spriteSize = Math.round(Math.min(108, Math.max(58, sideSpace * 0.36)));
  const mimikyuSize = Math.round(spriteSize * 0.92);
  const gap = 8;

  // Meeting center X in the open left or right margin (completely clear of the centered card)
  const meetCenterX = side === 'left' ? sideSpace / 2 : viewportW - sideSpace / 2;
  const leafeonMeetX = meetCenterX - spriteSize - gap / 2;
  const mimikyuMeetX = meetCenterX + gap / 2;

  // Off-screen and behind-card start/exit X positions (always hidden by viewport edge or z-10 card)
  const behindCardX = viewportW / 2 - spriteSize / 2;
  const offLeftX = -spriteSize - 32;
  const offRightX = viewportW + 32;

  const leafeonStartX = side === 'left' ? offLeftX : behindCardX;
  const mimikyuStartX = side === 'left' ? behindCardX : offRightX;

  const isWalking = phase === 'walk_in' || phase === 'walk_out';
  const isFlirting = phase === 'flirt';
  const isAtMeet = phase === 'walk_in' || phase === 'flirt';
  const noTransition = phase === 'reset' || phase === 'rest';

  const leafeonX = isAtMeet ? leafeonMeetX : leafeonStartX;
  const mimikyuX = isAtMeet ? mimikyuMeetX : mimikyuStartX;

  // PokéAPI sprites face LEFT by default -> scaleX(-1) makes them face RIGHT.
  // - Leafeon walks RIGHT to meet (scaleX(-1)), faces RIGHT while flirting, turns LEFT to walk away (scaleX(1)).
  // - Mimikyu walks LEFT to meet (scaleX(1)), faces LEFT while flirting, turns RIGHT to walk away (scaleX(-1)).
  const leafeonFacingRight = phase !== 'walk_out';
  const mimikyuFacingRight = phase === 'walk_out';

  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 z-[5] pointer-events-none select-none overflow-hidden"
    >
      {/* Floating 8-bit hearts centered above their meeting spot while flirting */}
      <div
        className={`absolute h-16 w-28 -translate-x-1/2 flex items-end justify-center transition-opacity duration-300 ${
          isFlirting ? 'opacity-100' : 'opacity-0'
        }`}
        style={{
          left: `${meetCenterX}px`,
          bottom: `calc(16% + ${spriteSize + 6}px)`
        }}
      >
        {isFlirting && (
          <>
            <div className="absolute bottom-1 left-1/2 -translate-x-1/2 animate-flirt-heart-main">
              <PixelHeart
                className="w-7 h-7 sm:w-8 sm:h-8 drop-shadow-[0_2px_4px_rgba(0,0,0,0.45)]"
                fill="#f43f5e"
              />
            </div>
            <div className="absolute bottom-2 left-[24%] animate-flirt-heart-left">
              <PixelHeart
                className="w-5 h-5 drop-shadow-[0_2px_3px_rgba(0,0,0,0.4)]"
                fill="#fb7185"
              />
            </div>
            <div className="absolute bottom-2 right-[24%] animate-flirt-heart-right">
              <PixelHeart
                className="w-5 h-5 drop-shadow-[0_2px_3px_rgba(0,0,0,0.4)]"
                fill="#fda4af"
              />
            </div>
          </>
        )}
      </div>

      {/* Leafeon (#470) */}
      <div
        className="absolute flex flex-col items-center"
        style={{
          left: 0,
          bottom: '16%',
          transform: `translate3d(${leafeonX.toFixed(1)}px, 0, 0)`,
          transition: noTransition ? 'none' : 'transform 2800ms linear',
          visibility: phase === 'rest' ? 'hidden' : 'visible'
        }}
      >
        <div className={isFlirting ? 'animate-flirt-nuzzle-left' : isWalking ? 'animate-sprite-trot' : ''}>
          <img
            src={leafeonSrc}
            alt=""
            onError={() => {
              if (leafeonSrc !== LEAFEON_STATIC) setLeafeonSrc(LEAFEON_STATIC);
            }}
            style={{
              width: `${spriteSize}px`,
              height: `${spriteSize}px`,
              imageRendering: 'pixelated',
              transform: leafeonFacingRight ? 'scaleX(-1)' : 'scaleX(1)'
            }}
            className="object-contain drop-shadow-[0_6px_8px_rgba(0,0,0,0.45)]"
          />
        </div>
        <div className="w-12 h-2.5 -mt-1.5 rounded-full bg-black/30 blur-[2px]" />
      </div>

      {/* Mimikyu (#778) */}
      <div
        className="absolute flex flex-col items-center"
        style={{
          left: 0,
          bottom: '16%',
          transform: `translate3d(${mimikyuX.toFixed(1)}px, 0, 0)`,
          transition: noTransition ? 'none' : 'transform 2800ms linear',
          visibility: phase === 'rest' ? 'hidden' : 'visible'
        }}
      >
        <div className={isFlirting ? 'animate-flirt-nuzzle-right' : isWalking ? 'animate-sprite-trot' : ''}>
          <img
            src={mimikyuSrc}
            alt=""
            onError={() => {
              if (mimikyuSrc !== MIMIKYU_STATIC) setMimikyuSrc(MIMIKYU_STATIC);
            }}
            style={{
              width: `${mimikyuSize}px`,
              height: `${mimikyuSize}px`,
              imageRendering: 'pixelated',
              transform: mimikyuFacingRight ? 'scaleX(-1)' : 'scaleX(1)'
            }}
            className="object-contain drop-shadow-[0_6px_8px_rgba(0,0,0,0.45)]"
          />
        </div>
        <div className="w-11 h-2.5 -mt-1.5 rounded-full bg-black/30 blur-[2px]" />
      </div>
    </div>
  );
});

LeafeonMimikyuFlirt.displayName = 'LeafeonMimikyuFlirt';

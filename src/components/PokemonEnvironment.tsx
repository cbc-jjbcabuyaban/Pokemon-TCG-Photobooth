/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { memo } from 'react';

/* -------------------------------------------------------------
 * 1. GAME-ACCURATE GBA LAYERED ROUND PINE / OAK TREE
 * Crisp 8-bit / 16-bit pixel rendering with authentic highlights
 * Supports large, crisp scaling with shapeRendering: crispEdges
 * ------------------------------------------------------------- */
export const GbaTreeTile: React.FC<{
  size?: number;
  className?: string;
  style?: React.CSSProperties;
}> = memo(({ size = 96, className = '', style = {} }) => (
  <div
    className={`select-none shrink-0 pointer-events-none drop-shadow-[0_8px_16px_rgba(0,0,0,0.4)] ${className}`}
    style={{ width: `${size}px`, height: `${Math.floor(size * 1.15)}px`, ...style }}
  >
    <svg
      viewBox="0 0 40 46"
      className="w-full h-full block"
      style={{ shapeRendering: 'crispEdges' }}
    >
      {/* Tree Trunk */}
      <rect x="17" y="38" width="6" height="8" fill="#4e342e" />
      <rect x="18" y="38" width="4" height="8" fill="#795548" />

      {/* Tier 4: Base Canopy */}
      <ellipse cx="20" cy="34" rx="19" ry="9" fill="#143b12" />
      <ellipse cx="20" cy="33" rx="17" ry="8" fill="#28691f" />
      <ellipse cx="20" cy="31" rx="15" ry="6" fill="#469932" />
      <ellipse cx="20" cy="30" rx="11" ry="4" fill="#6bbe49" />

      {/* Tier 3: Mid-Lower Canopy */}
      <ellipse cx="20" cy="25" rx="16" ry="8" fill="#143b12" />
      <ellipse cx="20" cy="24" rx="14" ry="7" fill="#28691f" />
      <ellipse cx="20" cy="22" rx="12" ry="5" fill="#469932" />
      <ellipse cx="20" cy="21" rx="9" ry="3" fill="#6bbe49" />

      {/* Tier 2: Mid-Upper Canopy */}
      <ellipse cx="20" cy="17" rx="13" ry="7" fill="#143b12" />
      <ellipse cx="20" cy="16" rx="11" ry="6" fill="#28691f" />
      <ellipse cx="20" cy="14" rx="9" ry="4" fill="#469932" />
      <ellipse cx="20" cy="13" rx="6" ry="2.5" fill="#6bbe49" />

      {/* Tier 1: Top Tip */}
      <circle cx="20" cy="8" r="7" fill="#143b12" />
      <circle cx="20" cy="7" r="6" fill="#28691f" />
      <circle cx="20" cy="6" r="4.5" fill="#469932" />
      <circle cx="20" cy="5" r="2.5" fill="#88da6c" />
    </svg>
  </div>
));

GbaTreeTile.displayName = 'GbaTreeTile';

/* -------------------------------------------------------------
 * 2. GBA TALL GRASS TILE
 * Crisp pixel grass tuft used along tree roots and forest floor
 * ------------------------------------------------------------- */
export const GbaTallGrassTile: React.FC<{
  className?: string;
  size?: number;
}> = memo(({ className = '', size = 32 }) => (
  <div
    className={`relative select-none pointer-events-none shrink-0 ${className}`}
    style={{ width: `${size}px`, height: `${size}px` }}
  >
    <svg
      viewBox="0 0 32 32"
      width={size}
      height={size}
      className="w-full h-full block"
      style={{ shapeRendering: 'crispEdges' }}
    >
      <path d="M4,16 C3,10 6,4 10,4 C14,4 16,9 15,16 Z" fill="#1b4516" />
      <path d="M5,15 C4,11 7,6 10,6 C13,6 15,10 14,15 Z" fill="#357e28" />
      <path d="M7,12 C7,9 9,7 10,7 C12,7 13,9 13,12 Z" fill="#58b33f" />
      <rect x="9" y="5" width="2" height="3" fill="#88da6c" />

      <path d="M17,16 C16,9 19,3 23,3 C27,3 29,8 28,16 Z" fill="#1b4516" />
      <path d="M18,15 C17,10 20,5 23,5 C26,5 28,9 27,15 Z" fill="#357e28" />
      <path d="M20,12 C20,8 22,6 23,6 C25,6 26,8 26,12 Z" fill="#58b33f" />
      <rect x="22" y="4" width="2" height="3" fill="#88da6c" />

      <path d="M2,30 C1,22 4,16 8,16 C12,16 14,21 13,30 Z" fill="#1b4516" />
      <path d="M3,29 C2,23 5,18 8,18 C11,18 13,22 12,29 Z" fill="#357e28" />
      <path d="M5,26 C5,22 7,20 8,20 C10,20 11,22 11,26 Z" fill="#58b33f" />
      <rect x="7" y="17" width="2" height="3" fill="#88da6c" />

      <path d="M18,30 C17,21 20,15 24,15 C28,15 30,20 29,30 Z" fill="#1b4516" />
      <path d="M19,29 C18,22 21,17 24,17 C27,17 29,21 28,29 Z" fill="#357e28" />
      <path d="M21,26 C21,21 23,19 24,19 C26,19 27,21 27,26 Z" fill="#58b33f" />
      <rect x="23" y="16" width="2" height="3" fill="#88da6c" />
    </svg>
  </div>
));

GbaTallGrassTile.displayName = 'GbaTallGrassTile';

export interface PokemonEnvironmentBackgroundProps {
  soundEnabled?: boolean;
  isPortrait?: boolean;
}

/**
 * Clean 8-Bit Forest Environment Background:
 * - Removed all Pokémon sprites, houses, ponds, and background clutter
 * - Retained the lush retro 8-bit emerald grass meadow
 * - Prominent, much larger GBA round trees framing the forest canopy and borders
 * - Clean chalk battle stadium court lines framing the live card in the center
 * - Optimized for both Portrait and Landscape orientations
 */
export const PokemonEnvironmentBackground: React.FC<PokemonEnvironmentBackgroundProps> = memo(({
  isPortrait = false
}) => {
  return (
    <div className="absolute inset-0 pointer-events-none overflow-hidden select-none z-0">
      {/* 1. LUSH GBA EMERALD GRASS OVERWORLD BASE TILE */}
      <div
        className="absolute inset-0"
        style={{
          backgroundColor: '#52b65a',
          backgroundImage:
            'radial-gradient(circle at 16px 16px, #5fc367 2.5px, transparent 3px), radial-gradient(circle at 48px 48px, #48a650 2.5px, transparent 3px)',
          backgroundSize: '64px 64px'
        }}
      />

      {/* 2. CHALK WHITE BATTLE COURT LINES IN THE CENTER */}
      <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-0">
        <div
          className={`border-4 border-white/60 border-dashed rounded-2xl flex items-center justify-center relative shadow-[0_0_20px_rgba(255,255,255,0.2)] ${
            isPortrait
              ? 'w-[94vw] max-w-[680px] h-[76vh] max-h-[1100px]'
              : 'w-[88vw] max-w-[850px] h-[85vh] max-h-[1100px]'
          }`}
        >
          {/* Center Dividing Line */}
          <div className="absolute left-0 right-0 top-1/2 h-[2px] bg-white/40" />

          {/* Center Court Circle (Authentic Pokéball outline) */}
          <div className="w-32 h-32 sm:w-44 sm:h-44 border-4 border-white/60 rounded-full flex items-center justify-center relative">
            <div className="w-12 h-12 sm:w-18 sm:h-18 border-3 border-white/70 rounded-full flex items-center justify-center">
              <div className="w-4 h-4 sm:w-6 sm:h-6 bg-white/80 rounded-full" />
            </div>
            <div className="absolute left-0 w-10 sm:w-13 h-1 bg-white/60" />
            <div className="absolute right-0 w-10 sm:w-13 h-1 bg-white/60" />
          </div>

          {/* Red & Blue Trainer Corner Marks */}
          <div className="absolute top-3 left-3 w-4 h-4 sm:w-5 sm:h-5 bg-red-600/90 border-2 border-white shadow-md" />
          <div className="absolute top-3 right-3 w-4 h-4 sm:w-5 sm:h-5 bg-blue-600/90 border-2 border-white shadow-md" />
          <div className="absolute bottom-3 left-3 w-4 h-4 sm:w-5 sm:h-5 bg-blue-600/90 border-2 border-white shadow-md" />
          <div className="absolute bottom-3 right-3 w-4 h-4 sm:w-5 sm:h-5 bg-red-600/90 border-2 border-white shadow-md" />
        </div>
      </div>

      {/* 3. LARGE GBA TREES FRAMING THE ENVIRONMENT */}
      {isPortrait ? (
        /* ================= PORTRAIT SCREEN TREE FRAMING ================= */
        <>
          {/* Top Forest Canopy: Two overlapping tiers of giant GBA trees */}
          <div className="absolute -top-6 sm:-top-8 left-0 right-0 z-0 flex items-start justify-between px-0 pointer-events-none overflow-hidden">
            {/* Top Left Dense Grove */}
            <div className="flex -space-x-8 sm:-space-x-12 -ml-6 sm:-ml-8">
              <GbaTreeTile size={110} className="sm:scale-125 opacity-90" />
              <GbaTreeTile size={125} className="sm:scale-130 -ml-8 sm:-ml-12" />
              <GbaTreeTile size={105} className="sm:scale-120 -ml-8 sm:-ml-12" />
            </div>

            {/* Top Center Subtle Canopy Peek */}
            <div className="hidden sm:flex -space-x-8 -mt-2">
              <GbaTreeTile size={95} className="opacity-80" />
              <GbaTreeTile size={100} className="-ml-8 opacity-80" />
            </div>

            {/* Top Right Dense Grove */}
            <div className="flex -space-x-8 sm:-space-x-12 -mr-6 sm:-mr-8">
              <GbaTreeTile size={105} className="sm:scale-120" />
              <GbaTreeTile size={130} className="sm:scale-135 -ml-8 sm:-ml-12" />
              <GbaTreeTile size={115} className="sm:scale-125 -ml-8 sm:-ml-12" />
            </div>
          </div>

          {/* Upper Left & Right Flanking Trees */}
          <div className="absolute top-24 sm:top-28 left-0 z-0 pointer-events-none -ml-8 sm:-ml-6">
            <GbaTreeTile size={110} className="sm:scale-120" />
          </div>
          <div className="absolute top-24 sm:top-28 right-0 z-0 pointer-events-none -mr-8 sm:-mr-6">
            <GbaTreeTile size={110} className="sm:scale-120" />
          </div>

          {/* Lower Flanking Corner Trees (Above bottom controls) */}
          <div className="absolute bottom-16 sm:bottom-20 left-0 z-0 pointer-events-none -ml-8 sm:-ml-6 flex items-end">
            <GbaTreeTile size={115} className="sm:scale-125" />
          </div>
          <div className="absolute bottom-16 sm:bottom-20 right-0 z-0 pointer-events-none -mr-8 sm:-mr-6 flex items-end">
            <GbaTreeTile size={115} className="sm:scale-125" />
          </div>
        </>
      ) : (
        /* ================= LANDSCAPE SCREEN TREE FRAMING ================= */
        <>
          {/* Top Forest Canopy: Magnificent row of large trees */}
          <div className="absolute -top-6 sm:-top-8 left-0 right-0 z-0 flex items-start justify-between px-0 pointer-events-none overflow-hidden">
            <div className="flex -space-x-10 sm:-space-x-14 -ml-6 sm:-ml-10">
              <GbaTreeTile size={120} className="sm:scale-125" />
              <GbaTreeTile size={140} className="sm:scale-130 -ml-10 sm:-ml-14" />
              <GbaTreeTile size={125} className="sm:scale-120 -ml-10 sm:-ml-14" />
              <GbaTreeTile size={135} className="sm:scale-125 -ml-10 sm:-ml-14 hidden lg:block" />
            </div>

            <div className="flex -space-x-10 sm:-space-x-14 -mr-6 sm:-mr-10">
              <GbaTreeTile size={135} className="sm:scale-125 hidden lg:block" />
              <GbaTreeTile size={125} className="sm:scale-120 -ml-10 sm:-ml-14" />
              <GbaTreeTile size={145} className="sm:scale-130 -ml-10 sm:-ml-14" />
              <GbaTreeTile size={120} className="sm:scale-125 -ml-10 sm:-ml-14" />
            </div>
          </div>

          {/* Left Wing Tree Grove (Framing the left side of the stadium) */}
          <div className="absolute left-2 sm:left-4 top-[24%] bottom-[14%] z-0 flex flex-col justify-between pointer-events-none -ml-4 sm:ml-0">
            <div className="flex -space-x-8">
              <GbaTreeTile size={120} className="sm:scale-125" />
              <GbaTreeTile size={100} className="-ml-8 sm:scale-120" />
            </div>
            <div className="flex -space-x-8">
              <GbaTreeTile size={110} className="sm:scale-120" />
              <GbaTreeTile size={130} className="-ml-8 sm:scale-130" />
            </div>
          </div>

          {/* Right Wing Tree Grove (Framing the right side of the stadium) */}
          <div className="absolute right-2 sm:right-4 top-[24%] bottom-[14%] z-0 flex flex-col justify-between pointer-events-none items-end -mr-4 sm:mr-0">
            <div className="flex -space-x-8">
              <GbaTreeTile size={100} className="sm:scale-120" />
              <GbaTreeTile size={120} className="-ml-8 sm:scale-125" />
            </div>
            <div className="flex -space-x-8">
              <GbaTreeTile size={130} className="sm:scale-130" />
              <GbaTreeTile size={110} className="-ml-8 sm:scale-120" />
            </div>
          </div>
        </>
      )}

      {/* 4. CONTINUOUS GBA TALL GRASS MEADOW ALONG THE BOTTOM VIEWPORT */}
      <div className="absolute bottom-0 left-0 right-0 z-10 pointer-events-none flex items-end justify-center overflow-hidden">
        <div className="flex w-full min-w-full justify-between -space-x-1.5 opacity-90 drop-shadow-[0_-4px_6px_rgba(0,0,0,0.25)]">
          {Array.from({ length: isPortrait ? 28 : 48 }).map((_, i) => (
            <GbaTallGrassTile
              key={i}
              size={36}
              className="sm:w-[42px] sm:h-[42px]"
            />
          ))}
        </div>
      </div>
    </div>
  );
});

PokemonEnvironmentBackground.displayName = 'PokemonEnvironmentBackground';

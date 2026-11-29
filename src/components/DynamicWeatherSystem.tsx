/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo, memo } from 'react';

export type WeatherMode = 'petals' | 'clouds' | 'leaves' | 'rain';

interface PetalItem {
  id: number;
  left: number; // 0 to 100%
  size: number; // px
  duration: number; // s
  delay: number; // s
  swayDuration: number;
  color: string;
  initialRotation: number;
}

interface RainItem {
  id: number;
  left: number;
  height: number;
  duration: number;
  delay: number;
  opacity: number;
}

interface LeafItem {
  id: number;
  left: number;
  size: number;
  duration: number;
  delay: number;
  color: string;
}

/* 16-Bit Pixel Flower Petal SVG */
const PixelPetal: React.FC<{ size: number; color: string }> = memo(({ size, color }) => (
  <svg
    viewBox="0 0 16 16"
    width={size}
    height={size}
    className="block select-none"
    style={{ shapeRendering: 'crispEdges' }}
  >
    <path
      d="M8,1 C11,1 14,4 14,8 C14,12 11,15 8,15 C5,15 2,12 2,8 C2,4 5,1 8,1 Z"
      fill={color}
    />
    {/* Inner petal curve & darker vein */}
    <path d="M8,3 C9.5,3 12,5 12,8 C12,11 9.5,13 8,13 Z" fill="rgba(255,255,255,0.4)" />
    <rect x="7" y="5" width="1" height="6" fill="rgba(244,114,182,0.6)" />
  </svg>
));
PixelPetal.displayName = 'PixelPetal';

/* 16-Bit Pixel Forest Leaf SVG */
const PixelLeaf: React.FC<{ size: number; color: string }> = memo(({ size, color }) => (
  <svg
    viewBox="0 0 16 16"
    width={size}
    height={size}
    className="block select-none"
    style={{ shapeRendering: 'crispEdges' }}
  >
    <path
      d="M2,14 C2,8 6,2 14,2 C14,10 8,14 2,14 Z"
      fill={color}
    />
    <line x1="2" y1="14" x2="11" y2="5" stroke="#166534" strokeWidth="1" />
  </svg>
));
PixelLeaf.displayName = 'PixelLeaf';

/* 16-Bit Fluffy Pixel Cloud SVG (FireRed / Emerald style) */
export const GbaPixelCloud: React.FC<{
  width?: number;
  height?: number;
  opacity?: number;
  className?: string;
}> = memo(({ width = 160, height = 48, opacity = 0.5, className = '' }) => (
  <div
    className={`select-none shrink-0 pointer-events-none ${className}`}
    style={{ width: `${width}px`, height: `${height}px`, opacity }}
  >
    <svg
      viewBox="0 0 160 48"
      className="w-full h-full block filter drop-shadow-[0_4px_6px_rgba(0,0,0,0.15)]"
      style={{ shapeRendering: 'crispEdges' }}
    >
      {/* Cloud Base Tier */}
      <rect x="24" y="24" width="112" height="18" fill="#ffffff" rx="8" />
      <rect x="20" y="28" width="120" height="12" fill="#ffffff" rx="6" />

      {/* Cloud Puffs Tier 2 */}
      <circle cx="50" cy="22" r="16" fill="#ffffff" />
      <circle cx="80" cy="18" r="18" fill="#ffffff" />
      <circle cx="110" cy="22" r="15" fill="#ffffff" />

      {/* Soft Bottom Shadow in Cloud */}
      <rect x="24" y="34" width="112" height="6" fill="#e2e8f0" opacity="0.7" rx="3" />
      <circle cx="50" cy="28" r="8" fill="#e2e8f0" opacity="0.4" />
      <circle cx="80" cy="24" r="10" fill="#e2e8f0" opacity="0.4" />
      <circle cx="110" cy="28" r="8" fill="#e2e8f0" opacity="0.4" />
    </svg>
  </div>
));
GbaPixelCloud.displayName = 'GbaPixelCloud';

export interface DynamicWeatherSystemProps {
  initialMode?: WeatherMode;
  mode?: WeatherMode;
  onWeatherChange?: (mode: WeatherMode) => void;
  showSelector?: boolean;
}

export const DynamicWeatherSystem: React.FC<DynamicWeatherSystemProps> = ({
  initialMode = 'petals',
  mode,
  onWeatherChange,
  showSelector = true
}) => {
  const [internalMode, setInternalMode] = useState<WeatherMode>(initialMode);
  const currentMode = mode !== undefined ? mode : internalMode;

  // Sync mode changes
  const switchWeather = (nextMode: WeatherMode) => {
    setInternalMode(nextMode);
    if (onWeatherChange) onWeatherChange(nextMode);
  };

  // Generate deterministic petal particles
  const petals: PetalItem[] = useMemo(() => {
    const colors = ['#f472b6', '#fb7185', '#fda4af', '#fecdd3', '#ffffff', '#f43f5e'];
    return Array.from({ length: 24 }).map((_, i) => ({
      id: i,
      left: Math.random() * 115 - 10, // span full width plus margins
      size: 11 + Math.random() * 9,
      duration: 6.5 + Math.random() * 7,
      delay: Math.random() * 8,
      swayDuration: 2.4 + Math.random() * 2.2,
      color: colors[i % colors.length],
      initialRotation: Math.random() * 360
    }));
  }, []);

  // Generate rain streaks for rain mode
  const rainDrops: RainItem[] = useMemo(() => {
    return Array.from({ length: 48 }).map((_, i) => ({
      id: i,
      left: Math.random() * 105,
      height: 24 + Math.random() * 26,
      duration: 0.8 + Math.random() * 0.6,
      delay: Math.random() * 2,
      opacity: 0.4 + Math.random() * 0.5
    }));
  }, []);

  // Generate leaves for autumn mode
  const leaves: LeafItem[] = useMemo(() => {
    const leafColors = ['#65a30d', '#84cc16', '#eab308', '#f97316', '#22c55e'];
    return Array.from({ length: 20 }).map((_, i) => ({
      id: i,
      left: Math.random() * 110 - 5,
      size: 13 + Math.random() * 8,
      duration: 7 + Math.random() * 6,
      delay: Math.random() * 7,
      color: leafColors[i % leafColors.length]
    }));
  }, []);

  return (
    <div className="absolute inset-0 pointer-events-none overflow-hidden select-none z-10">
      {/* 1. SLOWLY DRIFTING HIGH-ALTITUDE FLUFFY CLOUDS (Active in all daytime modes) */}
      <div className="absolute top-2 left-0 right-0 h-32 overflow-hidden pointer-events-none opacity-60">
        {/* Cloud Layer 1: Fast drift */}
        <div
          className="absolute -top-1 animate-cloud-drift flex items-center gap-72 pointer-events-none"
          style={{ animationDuration: '46s' }}
        >
          <GbaPixelCloud width={180} height={52} opacity={0.65} />
          <GbaPixelCloud width={140} height={42} opacity={0.5} />
          <GbaPixelCloud width={200} height={56} opacity={0.7} />
        </div>

        {/* Cloud Layer 2: Slow Parallax drift */}
        <div
          className="absolute top-8 animate-cloud-drift flex items-center gap-96 pointer-events-none"
          style={{ animationDuration: '72s', animationDelay: '-18s' }}
        >
          <GbaPixelCloud width={130} height={38} opacity={0.4} />
          <GbaPixelCloud width={220} height={60} opacity={0.55} />
        </div>
      </div>

      {/* 2. OVERWORLD CLOUD SHADOWS DRIFTING OVER THE MEADOW (Authentic GBA game feel) */}
      <div className="absolute inset-0 pointer-events-none overflow-hidden z-0">
        <div className="w-[320px] h-[140px] rounded-full bg-black/10 blur-[12px] animate-cloud-shadow-1 pointer-events-none" />
        <div className="w-[420px] h-[180px] rounded-full bg-black/10 blur-[14px] animate-cloud-shadow-2 pointer-events-none" />
      </div>

      {/* 3. WARM SUNBEAMS & GOLDEN LIGHT RAYS */}
      <div className="absolute inset-0 pointer-events-none overflow-hidden z-0 animate-sunbeam opacity-15">
        <div
          className="absolute -top-20 -left-20 w-[140%] h-[140%] pointer-events-none"
          style={{
            background:
              'linear-gradient(135deg, rgba(254,240,138,0.18) 0%, transparent 40%, rgba(254,240,138,0.12) 60%, transparent 80%)'
          }}
        />
      </div>

      {/* 4. CHERRY BLOSSOM FLOWER PETAL BREEZE (Mode: 'petals') */}
      {currentMode === 'petals' && (
        <div className="absolute inset-0 pointer-events-none overflow-hidden">
          {petals.map((p) => (
            <div
              key={p.id}
              className="absolute top-0 pointer-events-none"
              style={{
                left: `${p.left}%`,
                animation: `petalFall ${p.duration}s linear infinite`,
                animationDelay: `${p.delay}s`
              }}
            >
              <div
                style={{
                  animation: `petalSway ${p.swayDuration}s ease-in-out infinite alternate`,
                  transform: `rotate(${p.initialRotation}deg)`
                }}
              >
                <PixelPetal size={p.size} color={p.color} />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* 5. GENTLE FOREST LEAF FLUTTER (Mode: 'leaves') */}
      {currentMode === 'leaves' && (
        <div className="absolute inset-0 pointer-events-none overflow-hidden">
          {leaves.map((l) => (
            <div
              key={l.id}
              className="absolute top-0 pointer-events-none"
              style={{
                left: `${l.left}%`,
                animation: `petalFall ${l.duration}s linear infinite`,
                animationDelay: `${l.delay}s`
              }}
            >
              <div style={{ animation: `petalSway 3s ease-in-out infinite alternate` }}>
                <PixelLeaf size={l.size} color={l.color} />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* 6. REFRESHING RAIN ROUTE (Mode: 'rain') */}
      {currentMode === 'rain' && (
        <div className="absolute inset-0 pointer-events-none overflow-hidden">
          {/* Subtle rain darken tint */}
          <div className="absolute inset-0 bg-blue-950/25 pointer-events-none" />
          {rainDrops.map((r) => (
            <div
              key={r.id}
              className="absolute pointer-events-none bg-gradient-to-b from-sky-200 to-transparent w-[1.5px]"
              style={{
                left: `${r.left}%`,
                height: `${r.height}px`,
                opacity: r.opacity,
                transform: 'rotate(15deg)',
                animation: `rainDrop ${r.duration}s linear infinite`,
                animationDelay: `${r.delay}s`
              }}
            />
          ))}
        </div>
      )}

      {/* 7. RETRO 16-BIT WEATHER MODE TOGGLE BADGE */}
      {showSelector && (
        <div className="absolute top-16 right-4 z-40 pointer-events-auto">
          <button
            type="button"
            onClick={() => {
              const modes: WeatherMode[] = ['petals', 'clouds', 'leaves', 'rain'];
              const nextIndex = (modes.indexOf(currentMode) + 1) % modes.length;
              switchWeather(modes[nextIndex]);
            }}
            className="flex items-center gap-1.5 px-2.5 py-1 bg-black/85 hover:bg-black border-2 border-[#ffcb05] shadow-[0_2px_0_#000] active:translate-y-0.5 cursor-pointer text-left transition-all"
            title="Click to toggle dynamic overworld weather!"
          >
            <span className="font-pixel text-[9px] text-[#ffcb05]">WEATHER:</span>
            <span className="font-retro text-[10px] text-white">
              {currentMode === 'petals' && '🌸 PETAL BREEZE'}
              {currentMode === 'clouds' && '☁️ CLEAR DRIFT'}
              {currentMode === 'leaves' && '🍃 AUTUMN LEAF'}
              {currentMode === 'rain' && '🌧️ SUMMER RAIN'}
            </span>
          </button>
        </div>
      )}
    </div>
  );
};

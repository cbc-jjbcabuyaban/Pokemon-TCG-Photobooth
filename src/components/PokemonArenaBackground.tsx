/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { memo } from 'react';

interface PokemonArenaBackgroundProps {
  themeColor?: string;
}

/**
 * Simple, elegant Pokémon TCG Arena background.
 * Replaces the busy retro tilemap with a clean, high-end stadium broadcast aesthetic:
 * - Deep arena gradient with soft stadium floodlights
 * - Iconic, minimalist Pokéball geometric silhouette centered behind the card
 * - Gentle ambient holo-foil stardust particles
 * - Responsive stadium pedestal lighting that highlights the live card
 */
export const PokemonArenaBackground: React.FC<PokemonArenaBackgroundProps> = memo(({
  themeColor = '#ffcb05'
}) => {
  return (
    <div className="absolute inset-0 pointer-events-none overflow-hidden select-none z-0">
      {/* 1. Deep Arena Gradient Canvas */}
      <div className="absolute inset-0 bg-gradient-to-b from-[#05070c] via-[#090d18] to-[#06080f]" />

      {/* 2. Soft Stadium Overhead Floodlights (Angled from top corners) */}
      <div
        className="absolute -top-32 -left-32 w-[60vw] h-[60vw] rounded-full blur-[140px] opacity-20 pointer-events-none"
        style={{
          background: 'radial-gradient(circle, rgba(56, 189, 248, 0.4) 0%, rgba(56, 189, 248, 0) 70%)'
        }}
      />
      <div
        className="absolute -top-32 -right-32 w-[60vw] h-[60vw] rounded-full blur-[140px] opacity-20 pointer-events-none"
        style={{
          background: 'radial-gradient(circle, rgba(245, 158, 11, 0.4) 0%, rgba(245, 158, 11, 0) 70%)'
        }}
      />

      {/* 3. Center Ambient Pedestal Bloom (dynamically reactive to active card theme) */}
      <div
        className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[70vmin] h-[70vmin] rounded-full blur-[120px] opacity-25 transition-all duration-700 pointer-events-none"
        style={{ backgroundColor: themeColor }}
      />

      {/* 4. Iconic Minimalist Pokéball Geometric Line-Art Watermark */}
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[68vmin] max-w-[850px] aspect-square flex items-center justify-center opacity-12 pointer-events-none">
        <svg
          viewBox="0 0 200 200"
          className="w-full h-full text-white"
          fill="none"
          stroke="currentColor"
          strokeWidth="3.5"
        >
          {/* Outer Ring */}
          <circle cx="100" cy="100" r="92" strokeWidth="4" />
          
          {/* Equator Horizontal Dividing Line with center gap */}
          <line x1="8" y1="100" x2="68" y2="100" strokeWidth="4" />
          <line x1="132" y1="100" x2="192" y2="100" strokeWidth="4" />

          {/* Outer Center Button Ring */}
          <circle cx="100" cy="100" r="32" strokeWidth="4" />

          {/* Inner Center Trigger Button */}
          <circle cx="100" cy="100" r="16" strokeWidth="3" />
          <circle cx="100" cy="100" r="7" fill="currentColor" opacity="0.6" />
        </svg>
      </div>

      {/* 5. Delicate Floating Holo-Foil Stardust Sparkles */}
      <div className="absolute inset-0 pointer-events-none overflow-hidden opacity-30">
        {/* Sparkle 1 */}
        <div
          className="absolute top-[18%] left-[12%] text-amber-300 text-sm animate-sparkle-twinkle"
          style={{ animationDuration: '3.2s' }}
        >
          ✦
        </div>
        {/* Sparkle 2 */}
        <div
          className="absolute top-[28%] right-[14%] text-sky-300 text-xs animate-sparkle-twinkle"
          style={{ animationDuration: '2.8s', animationDelay: '0.6s' }}
        >
          ★
        </div>
        {/* Sparkle 3 */}
        <div
          className="absolute bottom-[22%] left-[16%] text-amber-400 text-xs animate-sparkle-twinkle"
          style={{ animationDuration: '3.6s', animationDelay: '1.2s' }}
        >
          ✦
        </div>
        {/* Sparkle 4 */}
        <div
          className="absolute bottom-[26%] right-[18%] text-purple-300 text-sm animate-sparkle-twinkle"
          style={{ animationDuration: '4.1s', animationDelay: '1.8s' }}
        >
          ★
        </div>
        {/* Sparkle 5 */}
        <div
          className="absolute top-[12%] right-[28%] text-amber-200 text-xs animate-sparkle-twinkle"
          style={{ animationDuration: '2.5s', animationDelay: '0.9s' }}
        >
          ✦
        </div>
        {/* Sparkle 6 */}
        <div
          className="absolute bottom-[14%] left-[30%] text-sky-200 text-sm animate-sparkle-twinkle"
          style={{ animationDuration: '3.8s', animationDelay: '1.5s' }}
        >
          ✦
        </div>
      </div>

      {/* 6. Subtle Floor Pedestal Horizon Glow */}
      <div
        className="absolute bottom-0 left-1/2 -translate-x-1/2 w-[85vw] max-w-[1200px] h-24 rounded-[100%] blur-3xl opacity-20 pointer-events-none"
        style={{
          background: 'radial-gradient(ellipse at center, rgba(255, 203, 5, 0.4) 0%, rgba(255, 203, 5, 0) 75%)'
        }}
      />
    </div>
  );
});

PokemonArenaBackground.displayName = 'PokemonArenaBackground';

/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useRef, useEffect, useState, useCallback } from 'react';
import { CardState, CardTemplateConfig } from '../types/card';
import {
  renderCardToCanvas,
  getCachedTemplateImage,
  getTemplateOverlayUrl,
  CARD_PLACEHOLDER_URL,
  BASIC_SV_ENERGY_PROFILES
} from '../utils/canvasRenderer';
import { CARD_WIDTH_PX, CARD_HEIGHT_PX, CARD_CORNER_RADIUS_CSS } from '../utils/cardLogic';
import { RotateCcw, ZoomIn, ZoomOut, Camera, Image as ImageIcon } from 'lucide-react';

interface CardCanvasProps {
  cardState: CardState;
  template: CardTemplateConfig;
  photoImage: HTMLImageElement | null;
  videoElement: HTMLVideoElement | HTMLCanvasElement | null;
  onUpdateTransform: (partial: Partial<CardState['photoTransform']>) => void;
  onResetCrop: () => void;
  renderCanvasRef: React.RefObject<HTMLCanvasElement | null>;
}

export const CardCanvas: React.FC<CardCanvasProps> = ({
  cardState,
  template,
  photoImage,
  videoElement,
  onUpdateTransform,
  onResetCrop,
  renderCanvasRef
}) => {
  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef<{ x: number; y: number; startPanX: number; startPanY: number } | null>(null);
  const animFrameIdRef = useRef<number | null>(null);
  const [templateAssetCounter, setTemplateAssetCounter] = useState<number>(0);

  // Preload any overlay or background images and re-render when ready
  useEffect(() => {
    let active = true;
    const onLoaded = () => {
      if (active) setTemplateAssetCounter((c) => c + 1);
    };

    const preload = (url?: string) => {
      if (!url) return;
      const img = getCachedTemplateImage(url, onLoaded);
      if (img && img.complete) setTemplateAssetCounter((c) => c + 1);
    };

    const overlayUrl = getTemplateOverlayUrl(template);
    preload(overlayUrl);
    preload(template.backgroundImageUrl);
    // Default card art shown until a photo is taken
    preload(CARD_PLACEHOLDER_URL);

    // Preload dynamic frame & official energy / GX assets so the main screen updates immediately
    if (template.id === 'basic_sv') {
      const energy = cardState.pokemonEnergyType && cardState.pokemonEnergyType in BASIC_SV_ENERGY_PROFILES
        ? cardState.pokemonEnergyType
        : 'grass';
      const profile = BASIC_SV_ENERGY_PROFILES[energy];
      preload(profile.frameUrl);
      preload(`/templates/energies/${energy}.png?v=1`);
      preload(`/templates/energies/${profile.weakness}.png?v=1`);
      preload('/templates/energies/colorless.png?v=1');
    } else if (template.id === 'tag_team_gx') {
      preload('/templates/gx_logo_blue.png?v=1');
      preload('/templates/gx_logo_white.png?v=1');
      preload('/templates/energies/water.png?v=1');
      preload('/templates/energies/psychic.png?v=1');
      preload('/templates/energies/colorless.png?v=1');
    }

    return () => {
      active = false;
    };
  }, [template.id, template.overlayImageUrl, template.backgroundImageUrl, cardState.pokemonEnergyType]);

  // Redraw once the event logo image has loaded
  useEffect(() => {
    if (!cardState.eventLogoUrl) return;
    let active = true;
    const img = getCachedTemplateImage(cardState.eventLogoUrl, () => {
      if (active) setTemplateAssetCounter((c) => c + 1);
    });
    if (img && img.complete) setTemplateAssetCounter((c) => c + 1);
    return () => {
      active = false;
    };
  }, [cardState.eventLogoUrl]);

  // Redraw 300 DPI canvas whenever state changes or continuously during live view
  useEffect(() => {
    const canvas = renderCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (cardState.isLiveViewActive) {
      let isMounted = true;
      const renderLoop = () => {
        if (!isMounted) return;
        renderCardToCanvas(ctx, cardState, template, photoImage, videoElement);
        animFrameIdRef.current = requestAnimationFrame(renderLoop);
      };
      animFrameIdRef.current = requestAnimationFrame(renderLoop);

      return () => {
        isMounted = false;
        if (animFrameIdRef.current !== null) {
          cancelAnimationFrame(animFrameIdRef.current);
          animFrameIdRef.current = null;
        }
      };
    } else {
      renderCardToCanvas(ctx, cardState, template, photoImage, null);
    }
  }, [cardState, template, photoImage, videoElement, renderCanvasRef, templateAssetCounter]);

  // Mouse pan handlers directly on the card
  const handleMouseDown = useCallback(
    (e: React.MouseEvent<HTMLCanvasElement>) => {
      if (!photoImage && !cardState.isLiveViewActive) return;
      setIsDragging(true);
      dragStartRef.current = {
        x: e.clientX,
        y: e.clientY,
        startPanX: cardState.photoTransform.panX,
        startPanY: cardState.photoTransform.panY
      };
    },
    [photoImage, cardState.isLiveViewActive, cardState.photoTransform]
  );

  const handleMouseMove = useCallback(
    (e: React.MouseEvent<HTMLCanvasElement>) => {
      if (!isDragging || !dragStartRef.current) return;
      const dx = e.clientX - dragStartRef.current.x;
      const dy = e.clientY - dragStartRef.current.y;

      const canvas = renderCanvasRef.current;
      const displayWidth = canvas?.clientWidth || 380;
      const scaleFactor = CARD_WIDTH_PX / displayWidth;

      onUpdateTransform({
        panX: Math.round(dragStartRef.current.startPanX + dx * scaleFactor),
        panY: Math.round(dragStartRef.current.startPanY + dy * scaleFactor)
      });
    },
    [isDragging, onUpdateTransform, renderCanvasRef]
  );

  const handleMouseUp = useCallback(() => {
    setIsDragging(false);
    dragStartRef.current = null;
  }, []);

  // Wheel zoom handler
  const handleWheel = useCallback(
    (e: React.WheelEvent<HTMLCanvasElement>) => {
      e.preventDefault();
      if (!photoImage && !cardState.isLiveViewActive) return;
      const delta = e.deltaY * -0.0015;
      const newZoom = Math.min(3.0, Math.max(0.5, cardState.photoTransform.zoom + delta));
      onUpdateTransform({ zoom: parseFloat(newZoom.toFixed(2)) });
    },
    [photoImage, cardState.isLiveViewActive, cardState.photoTransform.zoom, onUpdateTransform]
  );

  return (
    <div className="flex flex-col items-center justify-center w-full select-none">
      <div className="w-full max-w-[560px] overflow-hidden rounded-2xl border border-white/10 bg-[#10131b] shadow-[0_24px_70px_rgba(0,0,0,0.35)]">
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-white/10 bg-[#151923]">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-zinc-500">Operator Preview</p>
            <p className="text-sm font-semibold text-zinc-100 truncate">{template.name}</p>
          </div>
          <span className={`shrink-0 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide ${cardState.isLiveViewActive ? 'bg-rose-500/15 text-rose-300 border border-rose-400/25' : 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/25'}`}>
            {cardState.isLiveViewActive ? <Camera className="w-3 h-3" /> : <ImageIcon className="w-3 h-3" />}
            {cardState.isLiveViewActive ? 'Live camera' : photoImage ? 'Photo loaded' : 'Ready'}
          </span>
        </div>
        <div className="relative flex items-center justify-center overflow-hidden px-4 py-5 sm:px-8 sm:py-7 bg-[radial-gradient(ellipse_at_center,_rgba(71,85,105,0.34),_rgba(9,11,16,0.96)_72%)]">
          <div className="absolute inset-0 opacity-[0.13] pointer-events-none" style={{ backgroundImage: 'linear-gradient(rgba(255,255,255,.08) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.08) 1px, transparent 1px)', backgroundSize: '24px 24px' }} />
          <div className="relative cursor-grab active:cursor-grabbing">
        <canvas
          ref={renderCanvasRef}
          width={CARD_WIDTH_PX}
          height={CARD_HEIGHT_PX}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={handleMouseUp}
          onWheel={handleWheel}
          style={{ borderRadius: CARD_CORNER_RADIUS_CSS }}
          className="w-[min(68vw,330px)] sm:w-[min(42vw,375px)] md:w-[min(31vw,400px)] aspect-[744/1040] shadow-[0_18px_50px_rgba(0,0,0,0.72)] border border-white/15 bg-zinc-950 block"
        />

        {/* Animated Countdown Overlay (Pulses & scales sharply on 1 and 0) */}
        {cardState.countdownSeconds !== null && cardState.countdownSeconds >= 0 && (() => {
          const sec = cardState.countdownSeconds;
          const isZero = sec === 0;
          const isOne = sec === 1;
          const animClass = isZero
            ? 'animate-countdown-zero'
            : isOne
            ? 'animate-countdown-one'
            : 'animate-countdown-tick';

          return (
            <div style={{ borderRadius: CARD_CORNER_RADIUS_CSS }} className="absolute inset-0 bg-black/55 backdrop-blur-[2px] flex flex-col items-center justify-center pointer-events-none overflow-hidden">
              <div className="relative flex items-center justify-center">
                {(isOne || isZero) && (
                  <div
                    key={`main-wave-${sec}`}
                    className={`absolute w-32 h-32 rounded-full border-4 animate-countdown-shockwave ${
                      isZero
                        ? 'border-white shadow-[0_0_32px_rgba(255,255,255,0.9)]'
                        : 'border-amber-400 shadow-[0_0_28px_rgba(251,191,36,0.8)]'
                    }`}
                  />
                )}
                <div
                  key={`main-core-${sec}`}
                  className={`w-28 h-28 rounded-full border-4 flex items-center justify-center ${animClass} ${
                    isZero
                      ? 'bg-amber-400 border-white shadow-[0_0_45px_rgba(255,255,255,0.85)]'
                      : isOne
                      ? 'bg-zinc-950/95 border-amber-300 shadow-[0_0_36px_rgba(245,158,11,0.85)]'
                      : 'bg-zinc-950/90 border-amber-400 shadow-[0_0_24px_rgba(245,158,11,0.5)]'
                  }`}
                >
                  <span
                    className={`text-5xl font-black font-mono tabular-nums ${
                      isZero ? 'text-zinc-950' : 'text-white'
                    }`}
                  >
                    {sec}
                  </span>
                </div>
              </div>
              <span
                key={`main-caption-${sec}`}
                className={`mt-5 text-xs font-bold uppercase tracking-widest px-3.5 py-1.5 rounded-lg ${
                  isZero
                    ? 'bg-amber-400 text-zinc-950 animate-countdown-zero'
                    : isOne
                    ? 'bg-orange-500 text-white animate-countdown-one'
                    : 'bg-zinc-950/85 text-amber-200 border border-amber-400/40'
                }`}
              >
                {isZero ? 'Cheese!' : isOne ? 'Smile!' : 'Strike a pose'}
              </span>
            </div>
          );
        })()}
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 px-4 py-2.5 border-t border-white/10 bg-[#151923]">
          <p className="text-[10px] text-zinc-500">300 DPI · Drag to pan · Scroll to zoom</p>
          <div className="flex items-center gap-1.5">
            <button type="button" title="Zoom out" onClick={() => onUpdateTransform({ zoom: Math.max(0.5, Number((cardState.photoTransform.zoom - 0.1).toFixed(2))) })} className="p-1.5 rounded-md border border-white/10 bg-white/5 text-zinc-300 hover:bg-white/10"><ZoomOut className="w-3.5 h-3.5" /></button>
            <span className="w-10 text-center text-[10px] font-mono text-zinc-400">{Math.round(cardState.photoTransform.zoom * 100)}%</span>
            <button type="button" title="Zoom in" onClick={() => onUpdateTransform({ zoom: Math.min(3, Number((cardState.photoTransform.zoom + 0.1).toFixed(2))) })} className="p-1.5 rounded-md border border-white/10 bg-white/5 text-zinc-300 hover:bg-white/10"><ZoomIn className="w-3.5 h-3.5" /></button>
            <button type="button" title="Reset crop and zoom" onClick={onResetCrop} className="ml-1 p-1.5 rounded-md border border-white/10 bg-white/5 text-zinc-300 hover:bg-white/10"><RotateCcw className="w-3.5 h-3.5" /></button>
          </div>
        </div>
      </div>
    </div>
  );
};

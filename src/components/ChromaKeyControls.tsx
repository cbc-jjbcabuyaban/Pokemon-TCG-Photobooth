/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect } from 'react';
import {
  Sparkles,
  Sliders,
  Pipette,
  Camera,
  Upload,
  RefreshCw,
  Check,
  ChevronDown,
  ChevronUp,
  Image as ImageIcon,
  Wand2,
  Bot,
  Sun,
  ShieldCheck,
  Layers
} from 'lucide-react';
import { ChromaKeyConfig, BackgroundRemovalMode, CutoutQuality } from '../types/card';
import {
  VIRTUAL_BACKGROUNDS,
  DEFAULT_CHROMA_KEY_CONFIG
} from '../config/virtualBackgrounds';
import {
  captureCleanPlate,
  clearCleanPlate,
  hasCleanPlate,
  subscribeAiStatus,
  initAiSegmenter
} from '../utils/chromaKeyEngine';

interface ChromaKeyControlsProps {
  config?: ChromaKeyConfig;
  onChange: (config: ChromaKeyConfig) => void;
  videoElement: HTMLVideoElement | HTMLCanvasElement | null;
  isMirrorMode?: boolean;
  hasPhoto?: boolean;
  onApplyPhotoBackgroundRemoval?: () => void;
  isProcessingPhotoBg?: boolean;
}

export const ChromaKeyControls: React.FC<ChromaKeyControlsProps> = ({
  config = DEFAULT_CHROMA_KEY_CONFIG,
  onChange,
  videoElement,
  isMirrorMode = false,
  hasPhoto = false,
  onApplyPhotoBackgroundRemoval,
  isProcessingPhotoBg = false
}) => {
  const [isExpanded, setIsExpanded] = useState<boolean>(false);
  const [showTuning, setShowTuning] = useState<boolean>(false);
  const [cleanPlateCaptured, setCleanPlateCaptured] = useState<boolean>(hasCleanPlate());
  const [aiStatus, setAiStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const activeConfig = config || DEFAULT_CHROMA_KEY_CONFIG;

  useEffect(() => {
    const unsub = subscribeAiStatus((status) => {
      setAiStatus(status);
    });
    return unsub;
  }, []);

  const updateConfig = (partial: Partial<ChromaKeyConfig>) => {
    onChange({
      ...activeConfig,
      ...partial
    });
  };

  const handleToggleEnabled = () => {
    const nextEnabled = !activeConfig.enabled;
    updateConfig({ enabled: nextEnabled });
    if (nextEnabled && activeConfig.mode === 'ai' && aiStatus === 'idle') {
      initAiSegmenter().catch(() => {});
    }
  };

  const handleModeChange = (mode: BackgroundRemovalMode, defaultColor?: string) => {
    updateConfig({
      mode,
      enabled: true,
      ...(defaultColor ? { keyColor: defaultColor } : {})
    });
    if (mode === 'ai' && aiStatus === 'idle') {
      initAiSegmenter().catch(() => {});
    }
  };

  // Capture clean room without subject for difference keying
  const handleCaptureCleanPlate = () => {
    if (!videoElement) return;
    const vWidth = (videoElement as HTMLVideoElement).videoWidth || (videoElement as HTMLCanvasElement).width || 1280;
    const vHeight = (videoElement as HTMLVideoElement).videoHeight || (videoElement as HTMLCanvasElement).height || 720;
    const success = captureCleanPlate(videoElement, vWidth, vHeight, isMirrorMode);
    if (success) {
      setCleanPlateCaptured(true);
      updateConfig({ enabled: true, mode: 'difference', hasCleanPlate: true });
    }
  };

  const handleClearCleanPlate = () => {
    clearCleanPlate();
    setCleanPlateCaptured(false);
    updateConfig({ hasCleanPlate: false });
  };

  // Custom background image upload
  const handleCustomUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const result = event.target?.result as string;
      if (result) {
        updateConfig({
          enabled: true,
          backgroundId: 'custom',
          customBackgroundUrl: result
        });
      }
    };
    reader.readAsDataURL(file);
  };

  // Sample color via native browser EyeDropper API (Chromium / Edge)
  const handleSampleColor = async () => {
    if ('EyeDropper' in window) {
      try {
        const eyeDropper = new (window as any).EyeDropper();
        const res = await eyeDropper.open();
        if (res?.sRGBHex) {
          updateConfig({
            enabled: true,
            mode: 'chroma',
            keyColor: res.sRGBHex
          });
        }
      } catch {
        // User canceled eyedropper
      }
    }
  };

  return (
    <div className="w-full bg-zinc-950 border border-zinc-800 rounded-xl overflow-hidden transition-colors">
      {/* 1. COMPACT MASTER BAR */}
      <div className="p-3 flex items-center justify-between gap-3 bg-zinc-950">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={handleToggleEnabled}
            className={`w-9 h-5 rounded-full transition-colors relative cursor-pointer ${
              activeConfig.enabled ? 'bg-indigo-500' : 'bg-zinc-700'
            }`}
            title="Toggle Background Removal & Virtual Backgrounds"
          >
            <span
              className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-transform ${
                activeConfig.enabled ? 'left-4.5' : 'left-0.5'
              }`}
            />
          </button>

          <div className="flex flex-col">
            <div className="flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-amber-400" />
              <span className="font-semibold text-xs text-white">Background Removal & Arenas</span>
            </div>
            <span className="text-[10px] text-zinc-400 font-mono">
              {activeConfig.enabled
                ? activeConfig.mode === 'ai'
                  ? aiStatus === 'loading'
                    ? 'Active · Initializing AI Segmenter...'
                    : 'Active · AI Auto-Cutout (No Screen Needed)'
                  : activeConfig.mode === 'difference'
                  ? 'Active · Clean Room Subtraction'
                  : `Active · Color Key (${activeConfig.keyColor})`
                : 'Off · Real Camera Feed'}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {activeConfig.enabled && (
            <span className="hidden sm:inline-block font-mono text-[10px] px-2 py-0.5 rounded bg-indigo-950 text-indigo-300 border border-indigo-800/60">
              {VIRTUAL_BACKGROUNDS.find((b) => b.id === activeConfig.backgroundId)?.name || 'Custom'}
            </span>
          )}

          <button
            type="button"
            onClick={() => setIsExpanded((prev) => !prev)}
            className="p-1.5 rounded-lg bg-[#1f222d] hover:bg-[#282c3a] border border-[#2e3243] text-zinc-300 hover:text-white cursor-pointer transition-colors"
            title={isExpanded ? 'Collapse Backgrounds' : 'Expand Backgrounds'}
          >
            {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* 2. EXPANDED PANEL: BACKGROUND SELECTION & SEGMENTATION TUNING */}
      {isExpanded && (
        <div className="p-3.5 space-y-3.5 border-t border-[#232634]">
          {/* A. BACKGROUND REMOVAL METHOD / SOURCE */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] font-semibold text-zinc-300 uppercase tracking-wider font-mono">
              <span>Removal Method:</span>
              {activeConfig.mode === 'ai' && (
                <span
                  className={`text-[9px] px-1.5 py-0.5 rounded border ${
                    aiStatus === 'ready'
                      ? 'bg-emerald-950 border-emerald-700 text-emerald-300'
                      : aiStatus === 'loading'
                      ? 'bg-amber-950 border-amber-700 text-amber-300 animate-pulse'
                      : 'bg-zinc-800 border-zinc-700 text-zinc-400'
                  }`}
                >
                  {aiStatus === 'ready'
                    ? '✨ AI Ready'
                    : aiStatus === 'loading'
                    ? '⏳ Loading Model...'
                    : 'AI Ready'}
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 text-xs font-medium">
              {/* 1. True AI Person Cutout (Default, No Screen Needed) */}
              <button
                type="button"
                onClick={() => handleModeChange('ai')}
                className={`col-span-2 sm:col-span-1 py-1.5 px-2 rounded-lg border flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                  activeConfig.enabled && activeConfig.mode === 'ai'
                    ? 'bg-indigo-950 border-indigo-400 text-indigo-100 shadow-[0_0_10px_rgba(99,102,241,0.35)] ring-1 ring-indigo-400'
                    : 'bg-[#1b1d26] border-[#292c3a] text-zinc-400 hover:text-zinc-200'
                }`}
                title="AI Person Cutout: Uses machine learning to detect and isolate people from any complex background"
              >
                <Bot className="w-3.5 h-3.5 text-indigo-400" />
                <span className="font-semibold text-white">AI Auto</span>
              </button>

              {/* 2. Green Screen Preset */}
              <button
                type="button"
                onClick={() => handleModeChange('chroma', '#00ff00')}
                className={`py-1.5 px-2 rounded-lg border flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                  activeConfig.enabled && activeConfig.mode === 'chroma' && activeConfig.keyColor === '#00ff00'
                    ? 'bg-emerald-950 border-emerald-500 text-emerald-200'
                    : 'bg-[#1b1d26] border-[#292c3a] text-zinc-400 hover:text-zinc-200'
                }`}
                title="Green Screen: Traditional chroma key backdrop"
              >
                <span className="w-2.5 h-2.5 rounded-full bg-[#00ff00] shadow-[0_0_6px_#00ff00]" />
                <span>Green</span>
              </button>

              {/* 3. Blue Screen Preset */}
              <button
                type="button"
                onClick={() => handleModeChange('chroma', '#0044ff')}
                className={`py-1.5 px-2 rounded-lg border flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                  activeConfig.enabled && activeConfig.mode === 'chroma' && activeConfig.keyColor === '#0044ff'
                    ? 'bg-blue-950 border-blue-500 text-blue-200'
                    : 'bg-[#1b1d26] border-[#292c3a] text-zinc-400 hover:text-zinc-200'
                }`}
                title="Blue Screen: Traditional blue backdrop"
              >
                <span className="w-2.5 h-2.5 rounded-full bg-[#0044ff] shadow-[0_0_6px_#0044ff]" />
                <span>Blue</span>
              </button>

              {/* 4. Custom Color Eyedropper */}
              <div
                className={`py-1.5 px-2 rounded-lg border flex items-center justify-center gap-1.5 transition-all ${
                  activeConfig.enabled && activeConfig.mode === 'chroma' && activeConfig.keyColor !== '#00ff00' && activeConfig.keyColor !== '#0044ff'
                    ? 'bg-amber-950 border-amber-500 text-amber-200'
                    : 'bg-[#1b1d26] border-[#292c3a] text-zinc-400'
                }`}
                title="Custom color key"
              >
                <input
                  type="color"
                  value={activeConfig.keyColor}
                  onChange={(e) => handleModeChange('chroma', e.target.value)}
                  className="w-4 h-4 rounded cursor-pointer border-0 bg-transparent"
                  title="Pick custom key color"
                />
                <span className="text-[11px] font-mono">Custom</span>
                {'EyeDropper' in window && (
                  <button
                    type="button"
                    onClick={handleSampleColor}
                    className="p-0.5 hover:text-amber-300 text-zinc-400 cursor-pointer"
                    title="Eyedropper: Sample color directly from screen"
                  >
                    <Pipette className="w-3 h-3" />
                  </button>
                )}
              </div>

              {/* 5. Difference Keying / Clean Room Plate */}
              <button
                type="button"
                onClick={handleCaptureCleanPlate}
                className={`py-1.5 px-2 rounded-lg border flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                  activeConfig.enabled && activeConfig.mode === 'difference'
                    ? 'bg-purple-950 border-purple-500 text-purple-200'
                    : 'bg-[#1b1d26] border-[#292c3a] text-zinc-400 hover:text-zinc-200'
                }`}
                title="Capture empty booth background to key without green screen"
              >
                <Camera className="w-3 h-3 text-purple-400" />
                <span className="truncate">Clean Room</span>
              </button>
            </div>

            {/* Clean Plate Status Notification */}
            {activeConfig.mode === 'difference' && (
              <div className="flex items-center justify-between text-[11px] bg-[#1a1726] border border-purple-900/60 p-2 rounded-lg font-mono text-purple-300">
                <span>{cleanPlateCaptured ? '✓ Clean room reference active' : '⚠️ Click "Clean Room" with empty booth'}</span>
                {cleanPlateCaptured && (
                  <button
                    type="button"
                    onClick={handleClearCleanPlate}
                    className="text-xs text-rose-400 hover:text-rose-300 underline cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>
            )}
          </div>

          {/* B. VIRTUAL BACKGROUND SELECTION GRID */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-zinc-300 uppercase tracking-wider block font-mono">
                Select Virtual Background:
              </span>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="text-[11px] text-amber-400 hover:text-amber-300 flex items-center gap-1 font-mono cursor-pointer"
              >
                <Upload className="w-3 h-3" />
                <span>Upload Custom...</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleCustomUpload}
                className="hidden"
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {VIRTUAL_BACKGROUNDS.map((bg) => {
                const isSelected = activeConfig.backgroundId === bg.id && activeConfig.enabled;
                return (
                  <button
                    key={bg.id}
                    type="button"
                    onClick={() => updateConfig({ enabled: true, backgroundId: bg.id })}
                    className={`relative p-2 rounded-xl text-left border flex flex-col justify-between h-20 transition-all cursor-pointer overflow-hidden ${
                      isSelected
                        ? 'border-[#ffcb05] shadow-[0_0_12px_rgba(255,203,5,0.35)] ring-1 ring-[#ffcb05]'
                        : 'border-[#292c3a] hover:border-[#3d4256] bg-[#1a1c25]'
                    }`}
                  >
                    {/* Background Preview Fill */}
                    <div
                      className="absolute inset-0 opacity-40 transition-opacity hover:opacity-50"
                      style={{ background: bg.previewGradient }}
                    />

                    {/* Gradient Overlay for text readability */}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/40 to-transparent pointer-events-none" />

                    {/* Top Row: Icon + Selection Check */}
                    <div className="relative z-10 flex items-center justify-between">
                      <span className="text-base select-none">{bg.icon}</span>
                      {isSelected && (
                        <span className="w-4 h-4 rounded-full bg-[#ffcb05] text-black flex items-center justify-center font-bold text-[9px] shadow">
                          <Check className="w-3 h-3 stroke-[3]" />
                        </span>
                      )}
                    </div>

                    {/* Bottom Row: Name */}
                    <div className="relative z-10">
                      <div className="text-[11px] font-bold text-white tracking-wide truncate">
                        {bg.name}
                      </div>
                      <div className="text-[9px] text-zinc-300 truncate font-mono">
                        {bg.category.toUpperCase()}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* C. ONE-CLICK STATIC PHOTO BACKGROUND REMOVAL */}
          {hasPhoto && onApplyPhotoBackgroundRemoval && (
            <div className="pt-2 border-t border-[#232634]">
              <button
                type="button"
                onClick={onApplyPhotoBackgroundRemoval}
                disabled={isProcessingPhotoBg}
                className="w-full py-2.5 px-3 bg-gradient-to-r from-indigo-900 via-purple-900 to-indigo-950 hover:from-indigo-800 hover:to-purple-800 text-white rounded-lg border border-indigo-500/60 font-semibold text-xs flex items-center justify-center gap-2 shadow-md cursor-pointer disabled:opacity-50 transition-all"
              >
                <Wand2 className="w-4 h-4 text-amber-300" />
                <span>
                  {isProcessingPhotoBg
                    ? 'AI Segmenting Subject from Photo...'
                    : '✨ Apply Background Removal to Loaded Photo'}
                </span>
              </button>
            </div>
          )}

          {/* D. STUDIO FINE-TUNING SLIDERS (COLLAPSIBLE) */}
          <div className="pt-1 border-t border-[#232634]">
            <button
              type="button"
              onClick={() => setShowTuning((prev) => !prev)}
              className="w-full flex items-center justify-between text-xs text-zinc-400 hover:text-zinc-200 py-1 cursor-pointer font-mono"
            >
              <div className="flex items-center gap-1.5">
                <Sliders className="w-3 h-3 text-amber-400" />
                <span>
                  {activeConfig.mode === 'ai'
                    ? 'AI Cutout Sensitivity & Feathering'
                    : 'Studio Chroma Key Fine-Tuning'}
                </span>
              </div>
              <span>{showTuning ? 'Hide Sliders ▲' : 'Show Sliders ▼'}</span>
            </button>

            {showTuning && (
              <div className="pt-2.5 space-y-3 bg-[#12141a] p-3 rounded-lg border border-[#222532] text-xs font-mono">
                {/* 0. Quality Preset Selector */}
                <div className="space-y-1.5 pb-2 border-b border-[#222532]">
                  <div className="flex justify-between text-zinc-300 text-[11px] items-center">
                    <span className="flex items-center gap-1.5 font-semibold text-indigo-300">
                      <ShieldCheck className="w-3.5 h-3.5 text-indigo-400" />
                      Cutout Matting Engine:
                    </span>
                    <span className="text-amber-400 uppercase text-[10px] font-bold">
                      {activeConfig.quality || 'ultra'}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(['ultra', 'balanced', 'fast'] as CutoutQuality[]).map((q) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => updateConfig({ quality: q })}
                        className={`py-1 px-1.5 rounded text-[10px] font-semibold uppercase tracking-wider transition-all cursor-pointer border ${
                          (activeConfig.quality || 'ultra') === q
                            ? 'bg-indigo-900/80 border-indigo-400 text-white shadow-sm'
                            : 'bg-[#181a24] border-[#2a2d3c] text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        {q === 'ultra' ? '★ Studio Ultra' : q === 'balanced' ? 'Balanced' : 'Fast'}
                      </button>
                    ))}
                  </div>
                  <div className="text-[9px] text-zinc-500">
                    {activeConfig.quality === 'fast'
                      ? '⚡ Minimum latency, basic edge thresholding'
                      : activeConfig.quality === 'balanced'
                      ? '⚖ Smooth step roll-off with low frame overhead'
                      : '✨ Anti-jitter temporal smoothing, Hermite roll-off & sub-pixel AA'}
                  </div>
                </div>

                {/* 1. Similarity / Detection Confidence */}
                <div className="space-y-1">
                  <div className="flex justify-between text-zinc-300 text-[11px]">
                    <span>
                      {activeConfig.mode === 'ai'
                        ? 'Subject Detection Sensitivity:'
                        : 'Similarity (Tolerance):'}
                    </span>
                    <span className="text-amber-400">{Math.round(activeConfig.similarity * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min="0.05"
                    max="0.80"
                    step="0.01"
                    value={activeConfig.similarity}
                    onChange={(e) => updateConfig({ similarity: parseFloat(e.target.value) })}
                    className="w-full accent-amber-400 cursor-pointer"
                  />
                  <div className="flex justify-between text-[9px] text-zinc-500">
                    <span>{activeConfig.mode === 'ai' ? 'Loose Cutout' : 'Keep More'}</span>
                    <span>{activeConfig.mode === 'ai' ? 'Strict Subject Only' : 'Aggressive Cut'}</span>
                  </div>
                </div>

                {/* 2. Edge Smoothness / Feather */}
                <div className="space-y-1">
                  <div className="flex justify-between text-zinc-300 text-[11px]">
                    <span>Edge Feathering (Smoothness):</span>
                    <span className="text-amber-400">{Math.round(activeConfig.smoothness * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min="0.01"
                    max="0.35"
                    step="0.01"
                    value={activeConfig.smoothness}
                    onChange={(e) => updateConfig({ smoothness: parseFloat(e.target.value) })}
                    className="w-full accent-amber-400 cursor-pointer"
                  />
                  <div className="flex justify-between text-[9px] text-zinc-500">
                    <span>Sharp Edge</span>
                    <span>Soft Blend</span>
                  </div>
                </div>

                {/* 3. Edge Defringing (Backdrop Halo Clean) */}
                <div className="space-y-1">
                  <div className="flex justify-between text-zinc-300 text-[11px]">
                    <span className="flex items-center gap-1">
                      <Sparkles className="w-3 h-3 text-cyan-400" />
                      Edge Defringing (Decontaminate):
                    </span>
                    <span className="text-cyan-400">
                      {Math.round((activeConfig.edgeDefringe ?? 0.45) * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min="0.0"
                    max="1.0"
                    step="0.05"
                    value={activeConfig.edgeDefringe ?? 0.45}
                    onChange={(e) => updateConfig({ edgeDefringe: parseFloat(e.target.value) })}
                    className="w-full accent-cyan-400 cursor-pointer"
                  />
                  <div className="flex justify-between text-[9px] text-zinc-500">
                    <span>Raw Edges</span>
                    <span>Removes Wall/Background Casts</span>
                  </div>
                </div>

                {/* 4. Arena Light Wrap */}
                <div className="space-y-1">
                  <div className="flex justify-between text-zinc-300 text-[11px]">
                    <span className="flex items-center gap-1">
                      <Sun className="w-3 h-3 text-amber-300" />
                      Arena Ambient Light Wrap:
                    </span>
                    <span className="text-amber-300">
                      {Math.round((activeConfig.lightWrap ?? 0.35) * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min="0.0"
                    max="0.80"
                    step="0.05"
                    value={activeConfig.lightWrap ?? 0.35}
                    onChange={(e) => updateConfig({ lightWrap: parseFloat(e.target.value) })}
                    className="w-full accent-amber-400 cursor-pointer"
                  />
                  <div className="flex justify-between text-[9px] text-zinc-500">
                    <span>None (Flat Cutout)</span>
                    <span>Volumetric Arena Glow</span>
                  </div>
                </div>

                {/* 5. Contact Ground Shadow & Spill */}
                <div className="pt-1 flex items-center justify-between text-[11px] text-zinc-300">
                  <label className="flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={activeConfig.dropShadow !== false}
                      onChange={(e) => updateConfig({ dropShadow: e.target.checked })}
                      className="rounded accent-indigo-500 w-3.5 h-3.5 cursor-pointer"
                    />
                    <span>Arena Contact Shadow (3D Depth)</span>
                  </label>
                </div>

                {/* 6. Spill Suppression (For Chroma modes) */}
                {activeConfig.mode === 'chroma' && (
                  <div className="space-y-1 pt-1 border-t border-[#222532]">
                    <div className="flex justify-between text-zinc-300 text-[11px]">
                      <span>Color Spill Suppression:</span>
                      <span className="text-amber-400">{Math.round(activeConfig.spillSuppression * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min="0.0"
                      max="1.0"
                      step="0.05"
                      value={activeConfig.spillSuppression}
                      onChange={(e) => updateConfig({ spillSuppression: parseFloat(e.target.value) })}
                      className="w-full accent-amber-400 cursor-pointer"
                    />
                    <div className="flex justify-between text-[9px] text-zinc-500">
                      <span>Off</span>
                      <span>Full Despill (Hair & Clothes)</span>
                    </div>
                  </div>
                )}

                {/* Reset to Defaults Button */}
                <div className="pt-1 flex justify-end">
                  <button
                    type="button"
                    onClick={() =>
                      updateConfig({
                        quality: DEFAULT_CHROMA_KEY_CONFIG.quality,
                        similarity: DEFAULT_CHROMA_KEY_CONFIG.similarity,
                        smoothness: DEFAULT_CHROMA_KEY_CONFIG.smoothness,
                        spillSuppression: DEFAULT_CHROMA_KEY_CONFIG.spillSuppression,
                        edgeDefringe: DEFAULT_CHROMA_KEY_CONFIG.edgeDefringe,
                        lightWrap: DEFAULT_CHROMA_KEY_CONFIG.lightWrap,
                        dropShadow: DEFAULT_CHROMA_KEY_CONFIG.dropShadow
                      })
                    }
                    className="text-[10px] text-zinc-400 hover:text-white flex items-center gap-1 cursor-pointer"
                  >
                    <RefreshCw className="w-2.5 h-2.5" />
                    <span>Reset Tuning</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

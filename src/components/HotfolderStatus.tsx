/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useRef, useState } from 'react';
import { Monitor, ExternalLink, LayoutGrid, Activity, Trash2, X } from 'lucide-react';
import { openSeparateGuestWindow } from '../utils/windowUtils';

interface HotfolderStatusProps {
  totalPhotosCount: number;
  autoLoad: boolean;
  onToggleAutoLoad: (val: boolean) => void;
  onSimulateCapture: () => void;
  onUploadFile: (file: File) => void;
  onOpenGuide: () => void;
  onOpenTemplateStudio?: () => void;
  onOpenPrintLayoutStudio?: () => void;
  printQueueWaitingCount?: number;
  onOpenGuestDisplayModal?: () => void;
  isGuestScreenConnected?: boolean;
  isSimulating: boolean;
  onOpenSessionSummary?: () => void;
  onClearTestPhotos?: () => Promise<number>;
}

export const HotfolderStatus: React.FC<HotfolderStatusProps> = ({
  totalPhotosCount,
  autoLoad,
  onToggleAutoLoad,
  onSimulateCapture,
  onUploadFile,
  onOpenGuide,
  onOpenTemplateStudio,
  onOpenPrintLayoutStudio,
  printQueueWaitingCount = 0,
  onOpenGuestDisplayModal,
  isGuestScreenConnected,
  isSimulating,
  onOpenSessionSummary,
  onClearTestPhotos
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [clearError, setClearError] = useState<string | null>(null);
  const [isClearing, setIsClearing] = useState(false);

  const confirmClear = async () => {
    if (!onClearTestPhotos) return;
    setIsClearing(true); setClearError(null);
    try { await onClearTestPhotos(); setShowClearConfirm(false); }
    catch (err) { setClearError(err instanceof Error ? err.message : 'Could not clear test images.'); }
    finally { setIsClearing(false); }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onUploadFile(file);
      e.target.value = '';
    }
  };

  return (
    <header className="sticky top-0 z-40 w-full bg-[#0c0d11]/95 border-b border-zinc-800/80 backdrop-blur-md">
      <div className="max-w-[1440px] mx-auto px-6 h-15 flex items-center justify-between gap-8">
        {/* Zone 1: Single-line Brand Wordmark */}
        <span className="text-base font-bold tracking-tight text-white whitespace-nowrap shrink-0">
          PokéBooth
        </span>

        {/* Zone 2: Clean Single-Line Workspace Links */}
        <nav className="hidden md:flex items-center gap-6 text-sm text-zinc-400">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Import Photo
          </button>
          <button
            type="button"
            onClick={onSimulateCapture}
            disabled={isSimulating}
            className="hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            {isSimulating ? 'Capturing…' : 'Test DSLR'}
          </button>
          {onOpenTemplateStudio && (
            <button
              type="button"
              onClick={onOpenTemplateStudio}
              className="hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Layouts
            </button>
          )}
          {onOpenSessionSummary && <button type="button" onClick={onOpenSessionSummary} className="hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1.5"><Activity className="w-3.5 h-3.5" />Session Summary</button>}
          {onClearTestPhotos && <button type="button" onClick={() => setShowClearConfirm(true)} className="hover:text-rose-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1.5"><Trash2 className="w-3.5 h-3.5" />Clear test images</button>}
          {onOpenPrintLayoutStudio && (
            <button
              type="button"
              onClick={onOpenPrintLayoutStudio}
              className="hover:text-amber-300 text-amber-400 font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1.5"
            >
              <LayoutGrid className="w-3.5 h-3.5 shrink-0" />
              <span>Print Layout</span>
              {printQueueWaitingCount > 0 && (
                <span className="min-w-5 h-5 px-1.5 rounded-full bg-amber-400 text-black text-[11px] font-extrabold flex items-center justify-center">
                  {printQueueWaitingCount}
                </span>
              )}
            </button>
          )}
          <label className="flex items-center gap-1.5 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={autoLoad}
              onChange={(e) => onToggleAutoLoad(e.target.checked)}
              className="rounded border-zinc-700 bg-zinc-900 accent-amber-400 w-3.5 h-3.5 cursor-pointer"
            />
            <span>Auto-ingest</span>
          </label>
          <button
            type="button"
            onClick={onOpenGuide}
            className="hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Guide
          </button>
        </nav>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          onChange={handleFileChange}
          className="hidden"
        />

        {/* Zone 3: Primary Display Action */}
        <div className="flex items-center gap-2 shrink-0">
          {/* Compact Import & Print Layout buttons on small screens */}
          {onOpenPrintLayoutStudio && (
            <button
              type="button"
              onClick={onOpenPrintLayoutStudio}
              className="md:hidden h-9 px-3 rounded-lg bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/40 text-xs font-semibold text-amber-300 whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1.5"
            >
              <LayoutGrid className="w-3.5 h-3.5 shrink-0" />
              <span>Print</span>
              {printQueueWaitingCount > 0 && (
                <span className="min-w-5 h-5 px-1.5 rounded-full bg-amber-400 text-black text-[11px] font-extrabold flex items-center justify-center">
                  {printQueueWaitingCount}
                </span>
              )}
            </button>
          )}
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="md:hidden h-9 px-3 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs font-medium text-zinc-200 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Import
          </button>

          {onOpenGuestDisplayModal && (
            <div className="flex items-center">
              <button
                type="button"
                onClick={onOpenGuestDisplayModal}
                className={`h-9 px-3.5 rounded-l-lg border text-xs font-medium flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isGuestScreenConnected
                    ? 'bg-emerald-950/70 border-emerald-700/70 text-emerald-200 hover:bg-emerald-950'
                    : 'bg-zinc-900 hover:bg-zinc-800 border-zinc-700/80 text-zinc-100'
                }`}
                title="2nd Screen display options"
              >
                <Monitor className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span>{isGuestScreenConnected ? '2nd Screen · Live' : '2nd Screen'}</span>
              </button>
              <button
                type="button"
                onClick={() => openSeparateGuestWindow()}
                className="h-9 px-2.5 rounded-r-lg bg-zinc-900 hover:bg-zinc-800 text-zinc-400 hover:text-amber-300 border-y border-r border-zinc-700/80 flex items-center justify-center transition-colors shrink-0 cursor-pointer"
                title="Open 2nd screen in separate window"
                aria-label="Open 2nd screen in separate window"
              >
                <ExternalLink className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      </div>
      {showClearConfirm && <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4" onMouseDown={(e) => { if (e.target === e.currentTarget && !isClearing) setShowClearConfirm(false); }}>
        <section role="dialog" aria-modal="true" aria-labelledby="clear-test-images-title" className="w-full max-w-md rounded-2xl border border-white/10 bg-[#11151e] p-5 shadow-2xl space-y-4">
          <div className="flex items-start justify-between gap-4"><div><h2 id="clear-test-images-title" className="text-base font-bold text-white">Clear incoming test images?</h2><p className="mt-1 text-xs text-zinc-400">This removes {totalPhotosCount} image{totalPhotosCount === 1 ? '' : 's'} from the incoming photo folder and clears the current preview.</p></div><button type="button" disabled={isClearing} onClick={() => setShowClearConfirm(false)} className="p-1.5 text-zinc-400 hover:text-white disabled:opacity-40" aria-label="Close"><X className="w-4 h-4" /></button></div>
          <p className="text-[11px] text-emerald-200">Saved cards, templates, and print queue jobs are kept.</p>
          {clearError && <p role="alert" className="text-xs text-rose-300">{clearError}</p>}
          <div className="grid grid-cols-2 gap-2"><button type="button" disabled={isClearing} onClick={() => setShowClearConfirm(false)} className="rounded-lg bg-white/10 px-3 py-2.5 text-xs font-semibold text-zinc-200 disabled:opacity-40">Cancel</button><button type="button" disabled={isClearing} onClick={confirmClear} className="flex items-center justify-center gap-2 rounded-lg bg-rose-600 px-3 py-2.5 text-xs font-bold text-white disabled:opacity-50"><Trash2 className="w-3.5 h-3.5" />{isClearing ? 'Clearing…' : 'Clear images'}</button></div>
        </section>
      </div>}
    </header>
  );
};

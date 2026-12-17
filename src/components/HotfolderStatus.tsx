/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useRef } from 'react';
import { Monitor, ExternalLink, LayoutGrid } from 'lucide-react';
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
}

export const HotfolderStatus: React.FC<HotfolderStatusProps> = ({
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
  isSimulating
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);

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
    </header>
  );
};

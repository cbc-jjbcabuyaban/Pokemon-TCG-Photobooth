/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useRef, useEffect, useState } from 'react';
import { CardState, CardTemplateConfig } from '../types/card';
import {
  renderCardToCanvas,
  renderSingle4x6PrintSheet,
  renderGangSheetToCanvas,
  getCachedTemplateImage,
  getTemplateOverlayUrl,
  CARD_PLACEHOLDER_URL
} from '../utils/canvasRenderer';
import { CARD_WIDTH_PX, CARD_HEIGHT_PX } from '../utils/cardLogic';
import { Printer, Download, X, FileImage } from 'lucide-react';

interface PrintModalProps {
  isOpen: boolean;
  onClose: () => void;
  cardCanvas: HTMLCanvasElement | null;
  cardState: CardState;
  template: CardTemplateConfig;
  photoImage: HTMLImageElement | null;
  videoElement: HTMLVideoElement | HTMLCanvasElement | null;
}

export const PrintModal: React.FC<PrintModalProps> = ({
  isOpen,
  onClose,
  cardCanvas,
  cardState,
  template,
  photoImage,
  videoElement
}) => {
  const sheetCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const masterCardCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [sheetDataUrl, setSheetDataUrl] = useState<string | null>(null);
  const [assetReadyTick, setAssetReadyTick] = useState(0);

  // Ensure template overlay image is loaded before rendering print sheet
  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    const onLoaded = () => {
      if (active) setAssetReadyTick((t) => t + 1);
    };
    const overlayUrl = getTemplateOverlayUrl(template);
    if (overlayUrl) {
      getCachedTemplateImage(overlayUrl, onLoaded);
    }
    if (template.backgroundImageUrl) {
      getCachedTemplateImage(template.backgroundImageUrl, onLoaded);
    }
    getCachedTemplateImage(CARD_PLACEHOLDER_URL, onLoaded);
    if (cardState.eventLogoUrl) getCachedTemplateImage(cardState.eventLogoUrl, onLoaded);
    return () => {
      active = false;
    };
  }, [isOpen, template.id, template.overlayImageUrl, template.backgroundImageUrl, cardState.eventLogoUrl]);

  // Render a guaranteed fresh 300 DPI master card + imposition sheet whenever modal opens or card data/photo updates
  useEffect(() => {
    if (!isOpen) return;

    const sheetCanvas = sheetCanvasRef.current;
    if (!sheetCanvas) return;

    // Build an offscreen 744x1040 (63 x 88 mm) master card directly from the latest photoImage & cardState
    if (!masterCardCanvasRef.current) {
      masterCardCanvasRef.current = document.createElement('canvas');
      masterCardCanvasRef.current.width = CARD_WIDTH_PX;
      masterCardCanvasRef.current.height = CARD_HEIGHT_PX;
    }

    const masterCanvas = masterCardCanvasRef.current;
    const masterCtx = masterCanvas.getContext('2d');

    if (masterCtx) {
      const hasStaticPhoto = Boolean(photoImage && photoImage.complete && photoImage.naturalWidth > 0);
      const printState: CardState = {
        ...cardState,
        // Prefer captured photo when present; only fall back to live video if no photo is loaded
        isLiveViewActive: !hasStaticPhoto && cardState.isLiveViewActive,
        countdownSeconds: null,
        isFlashing: false
      };

      renderCardToCanvas(
        masterCtx,
        printState,
        template,
        photoImage,
        hasStaticPhoto ? null : videoElement,
        { hideLiveHud: true }
      );
    }

    const sourceCardCanvas = masterCtx ? masterCanvas : cardCanvas;
    if (!sourceCardCanvas) return;

    if (cardState.printMode === 'single_4x6') {
      sheetCanvas.width = 1200;
      sheetCanvas.height = 1800;
      const ctx = sheetCanvas.getContext('2d');
      if (ctx) {
        renderSingle4x6PrintSheet(ctx, sourceCardCanvas);
        setSheetDataUrl(sheetCanvas.toDataURL('image/png'));
      }
    } else {
      const mode = cardState.printMode === 'gang_2up' ? 'gang_2up' : 'gang_4up';
      const width = mode === 'gang_2up' ? 1800 : 2400;
      const height = mode === 'gang_2up' ? 1200 : 3300;
      sheetCanvas.width = width;
      sheetCanvas.height = height;
      const ctx = sheetCanvas.getContext('2d');
      if (ctx) {
        renderGangSheetToCanvas(ctx, sourceCardCanvas, mode);
        setSheetDataUrl(sheetCanvas.toDataURL('image/png'));
      }
    }
  }, [isOpen, cardCanvas, cardState, template, photoImage, videoElement, assetReadyTick]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handlePrint = () => {
    const sheetCanvas = sheetCanvasRef.current;
    const dataUrl = sheetCanvas ? sheetCanvas.toDataURL('image/png') : sheetDataUrl;
    if (!dataUrl) return;

    const pageSize =
      cardState.printMode === 'single_4x6'
        ? '4in 6in'
        : cardState.printMode === 'gang_2up'
        ? '6in 4in'
        : '8.5in 11in';

    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.style.visibility = 'hidden';
    document.body.appendChild(iframe);

    const doc = iframe.contentDocument || iframe.contentWindow?.document;
    if (!doc || !iframe.contentWindow) {
      iframe.remove();
      return;
    }

    doc.open();
    doc.write(`<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>PokéBooth Print Sheet</title>
  <style>
    @page { size: ${pageSize}; margin: 0; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body {
      width: 100%;
      height: 100%;
      background: #ffffff;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
      overflow: hidden;
    }
    img { display: block; width: 100%; height: 100%; object-fit: contain; }
  </style>
</head>
<body>
  <img id="sheet" src="${dataUrl}" alt="PokéBooth Print Sheet" />
</body>
</html>`);
    doc.close();

    const cleanup = () => setTimeout(() => iframe.remove(), 1500);
    const triggerPrint = () => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } finally {
        cleanup();
      }
    };

    const img = doc.getElementById('sheet') as HTMLImageElement | null;
    if (img && !img.complete) {
      img.onload = triggerPrint;
      img.onerror = cleanup;
    } else {
      setTimeout(triggerPrint, 60);
    }
  };

  const handleDownloadCardPng = () => {
    const targetCanvas = masterCardCanvasRef.current || cardCanvas;
    if (!targetCanvas) return;
    const link = document.createElement('a');
    link.download = `CARD_${cardState.guestName.replace(/\s+/g, '_') || 'Guest'}_300DPI.png`;
    link.href = targetCanvas.toDataURL('image/png');
    link.click();
  };

  const handleDownloadSheetPng = () => {
    const sheetCanvas = sheetCanvasRef.current;
    if (!sheetCanvas) return;
    const link = document.createElement('a');
    link.download = `PRINTSHEET_4x6_${cardState.guestName.replace(/\s+/g, '_') || 'Guest'}.png`;
    link.href = sheetCanvas.toDataURL('image/png');
    link.click();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-sm print:p-0 print:bg-white print:backdrop-blur-none">
      <div className="bg-[#13151b] border border-[#272a36] rounded-2xl max-w-4xl w-full max-h-[92vh] flex flex-col shadow-2xl overflow-hidden print:hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#232631] bg-[#0f1116]">
          <div className="flex items-baseline gap-3">
            <h2 className="text-base font-bold text-white font-sans">
              Print Proof &amp; Master Sheet
            </h2>
            <div className="text-xs font-mono text-zinc-500 flex items-center gap-2">
              <span>300 DPI</span>
              <span aria-hidden="true">·</span>
              <span>
                {cardState.printMode === 'single_4x6'
                  ? '4×6" Single Sheet with Cut Marks'
                  : 'Gang Imposition Sheet'}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
            aria-label="Close dialog"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content Area */}
        <div className="flex-1 overflow-y-auto p-6 flex flex-col lg:flex-row gap-8 items-center justify-center bg-[#0d0e12]">
          {/* Sheet Preview Container */}
          <div className="relative border border-[#2b2e3d] rounded-xl p-3 bg-[#171922] shadow-2xl max-w-[340px] md:max-w-[400px]">
            <canvas
              ref={sheetCanvasRef}
              className="w-full h-auto rounded shadow-inner border border-zinc-300 bg-white"
            />
          </div>

          {/* Print details & controls */}
          <div className="flex-1 max-w-md space-y-5">
            <div className="bg-[#161821] p-5 rounded-xl border border-[#252836] space-y-3 text-xs text-zinc-300 font-mono">
              <div className="flex justify-between pb-2 border-b border-[#252836] font-sans font-bold text-sm text-white">
                <span>Guest:</span>
                <span className="text-amber-400">{cardState.guestName || 'Guest'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-500">Trimmed Card Size:</span>
                <span className="text-zinc-200">2.50 × 3.50 in (63.5 × 88.9 mm)</span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-500">Paper Standard:</span>
                <span className="text-zinc-200">
                  {cardState.printMode === 'single_4x6' ? '4 × 6 in (102 × 152 mm)' : 'Batch Sheet'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-500">Target Resolution:</span>
                <span className="text-emerald-400 font-bold">300 DPI Lossless</span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-500">Guillotine Ticks:</span>
                <span className="text-zinc-300">Offset hairline registration</span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-500">Corner Radius:</span>
                <span className="text-zinc-300">3mm die-cut curve arc ready</span>
              </div>
            </div>

            {/* Print & Download Action buttons */}
            <div className="space-y-2.5">
              <button
                type="button"
                onClick={handlePrint}
                className="w-full h-12 bg-[#172b1f] hover:bg-[#1e3828] active:bg-[#122319] text-emerald-300 hover:text-emerald-200 border border-emerald-700/60 font-bold text-xs uppercase tracking-wider rounded-xl flex items-center justify-center gap-2.5 shadow-lg shadow-emerald-950/40 transition-all cursor-pointer font-sans"
              >
                <Printer className="w-4 h-4 text-emerald-400" />
                <span>Launch System Print Dialog (Ctrl+P)</span>
              </button>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={handleDownloadCardPng}
                  className="h-10 px-3 bg-[#1b1d26] hover:bg-[#232631] text-zinc-300 hover:text-white rounded-lg text-xs font-mono flex items-center justify-center gap-2 transition-colors border border-[#2b2e3c] cursor-pointer"
                >
                  <FileImage className="w-3.5 h-3.5 text-zinc-400" />
                  <span>Card PNG</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadSheetPng}
                  className="h-10 px-3 bg-[#1b1d26] hover:bg-[#232631] text-zinc-300 hover:text-white rounded-lg text-xs font-mono flex items-center justify-center gap-2 transition-colors border border-[#2b2e3c] cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-zinc-400" />
                  <span>4×6 Sheet PNG</span>
                </button>
              </div>
            </div>

            <p className="text-[11px] font-mono text-zinc-500 text-center">
              Printer Settings: 4×6 in (100×150mm) · Margins: None · Scale: 100%
            </p>
          </div>
        </div>
      </div>

      {/* Hidden printable image injected for exact @media print rendering */}
      {sheetDataUrl && (
        <div className="hidden print:block fixed inset-0 m-0 p-0 bg-white z-[99999]">
          <img
            src={sheetDataUrl}
            alt="Print Sheet"
            className="w-full h-full object-contain"
            style={{ width: '100vw', height: '100vh', margin: 0, padding: 0 }}
          />
        </div>
      )}
    </div>
  );
};

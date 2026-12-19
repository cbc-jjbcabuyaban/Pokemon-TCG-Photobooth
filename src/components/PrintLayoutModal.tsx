/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import {
  Printer,
  Download,
  X,
  LayoutGrid,
  Sparkles,
  Copy,
  Trash2,
  RefreshCw,
  Scissors,
  Search,
  Check,
  Inbox,
  PackageCheck,
  Pause,
  Play,
  ArrowUp,
  ArrowDown,
  CircleAlert
} from 'lucide-react';
import { PrintQueueEntry, RenderedCardRecord } from '../types/card';
import { CARD_WIDTH_PX, CARD_HEIGHT_PX } from '../utils/cardLogic';

interface PrintPreset {
  id: string;
  label: string;
  paperLabel: string;
  pageSizeCss: string;
  widthPx: number;
  heightPx: number;
  cols: number;
  rows: number;
  defaultGapPx: number;
}

const PRINT_PRESETS: PrintPreset[] = [
  {
    id: 'a4_9up',
    label: 'A4 · 9-Up (3×3)',
    paperLabel: 'A4 Portrait (210 × 297 mm)',
    pageSizeCss: '210mm 297mm',
    widthPx: 2480,
    heightPx: 3508,
    cols: 3,
    rows: 3,
    defaultGapPx: 24
  },
  {
    id: 'a4_8up_land',
    label: 'A4 · 8-Up Landscape (4×2)',
    paperLabel: 'A4 Landscape (297 × 210 mm)',
    pageSizeCss: '297mm 210mm',
    widthPx: 3508,
    heightPx: 2480,
    cols: 4,
    rows: 2,
    defaultGapPx: 30
  },
  {
    id: 'letter_9up',
    label: 'Letter · 9-Up (3×3)',
    paperLabel: 'US Letter (8.5 × 11 in)',
    pageSizeCss: '8.5in 11in',
    widthPx: 2550,
    heightPx: 3300,
    cols: 3,
    rows: 3,
    defaultGapPx: 20
  },
  {
    id: 'letter_4up',
    label: 'Letter · 4-Up (2×2)',
    paperLabel: 'US Letter (8.5 × 11 in)',
    pageSizeCss: '8.5in 11in',
    widthPx: 2550,
    heightPx: 3300,
    cols: 2,
    rows: 2,
    defaultGapPx: 60
  },
  {
    id: '4x6_2up',
    label: '4×6" · 2-Up Landscape',
    paperLabel: '4 × 6 in Photo (Landscape)',
    pageSizeCss: '6in 4in',
    widthPx: 1800,
    heightPx: 1200,
    cols: 2,
    rows: 1,
    defaultGapPx: 24
  },
  {
    id: '4x6_1up',
    label: '4×6" · 1-Up Portrait',
    paperLabel: '4 × 6 in Photo (Portrait)',
    pageSizeCss: '4in 6in',
    widthPx: 1200,
    heightPx: 1800,
    cols: 1,
    rows: 1,
    defaultGapPx: 0
  },
  {
    id: '5x7_2up',
    label: '5×7" · 2-Up Landscape',
    paperLabel: '5 × 7 in Photo (Landscape)',
    pageSizeCss: '7in 5in',
    widthPx: 2100,
    heightPx: 1500,
    cols: 2,
    rows: 1,
    defaultGapPx: 48
  }
];

const getCardImageUrl = (card: RenderedCardRecord): string =>
  card.url || card.filepath || `/rendered_cards/${encodeURIComponent(card.filename)}`;

/** Keep the card at its trim size and extend only its outermost pixels into the bleed area. */
const drawCardWithBleed = (ctx: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, width: number, height: number, bleed: number) => {
  ctx.drawImage(img, x, y, width, height);
  if (bleed <= 0 || !img.naturalWidth || !img.naturalHeight) return;
  const sw = img.naturalWidth;
  const sh = img.naturalHeight;
  // Extend each edge from the source edge row/column. Corner pixels fill the four bleed corners.
  ctx.drawImage(img, 0, 0, sw, 1, x, y - bleed, width, bleed);
  ctx.drawImage(img, 0, sh - 1, sw, 1, x, y + height, width, bleed);
  ctx.drawImage(img, 0, 0, 1, sh, x - bleed, y, bleed, height);
  ctx.drawImage(img, sw - 1, 0, 1, sh, x + width, y, bleed, height);
  ctx.drawImage(img, 0, 0, 1, 1, x - bleed, y - bleed, bleed, bleed);
  ctx.drawImage(img, sw - 1, 0, 1, 1, x + width, y - bleed, bleed, bleed);
  ctx.drawImage(img, 0, sh - 1, 1, 1, x - bleed, y + height, bleed, bleed);
  ctx.drawImage(img, sw - 1, sh - 1, 1, 1, x + width, y + height, bleed, bleed);
};

const queueEntryToCard = (e: PrintQueueEntry): RenderedCardRecord => ({
  queueId: e.id,
  filename: e.filename,
  filepath: e.imageUrl,
  url: e.imageUrl,
  guestName: e.guestName,
  templateId: '',
  timestamp: e.createdAt,
  sequenceNumber: e.sequenceNumber
});

/** Plots each waiting entry's remaining copies, oldest first, into the next free sheet slots. */
const buildQueueSlots = (entries: PrintQueueEntry[], count: number): Array<RenderedCardRecord | null> => {
  const out: Array<RenderedCardRecord | null> = Array(count).fill(null);
  let i = 0;
  for (const e of entries) {
    for (let c = 0; c < e.remaining && i < count; c++) {
      out[i++] = queueEntryToCard(e);
    }
  }
  return out;
};

const seqShort = (seq?: string) => (seq ? `#${seq.split('/')[0]}` : '');

interface PrintLayoutModalProps {
  isOpen: boolean;
  onClose: () => void;
  recentCards: RenderedCardRecord[];
  onRefreshCards?: () => void;
  queueEntries?: PrintQueueEntry[];
  printQueuePaused?: boolean;
  onPrintQueuePausedChange?: (paused: boolean) => void;
  cardBackArtworkUrl?: string | null;
  onRefreshQueue?: () => void;
}

export const PrintLayoutModal: React.FC<PrintLayoutModalProps> = ({
  isOpen,
  onClose,
  recentCards,
  onRefreshCards,
  queueEntries = [],
  printQueuePaused = false,
  onPrintQueuePausedChange,
  cardBackArtworkUrl = null,
  onRefreshQueue
}) => {
  const [presetId, setPresetId] = useState<string>('a4_9up');
  const [slots, setSlots] = useState<Array<RenderedCardRecord | null>>(() => Array(9).fill(null));
  const [selectedSlot, setSelectedSlot] = useState<number>(0);
  const [gapPx, setGapPx] = useState<number>(24);
  const [bleedPx, setBleedPx] = useState<number>(12);
  const [frontOffsetX, setFrontOffsetX] = useState(() => Number(localStorage.getItem('pokebooth_front_offset_x') || 0));
  const [frontOffsetY, setFrontOffsetY] = useState(() => Number(localStorage.getItem('pokebooth_front_offset_y') || 0));
  const [backOffsetX, setBackOffsetX] = useState(() => Number(localStorage.getItem('pokebooth_back_offset_x') || 0));
  const [backOffsetY, setBackOffsetY] = useState(() => Number(localStorage.getItem('pokebooth_back_offset_y') || 0));
  const [showCropMarks, setShowCropMarks] = useState<boolean>(true);
  const [showCutBorder, setShowCutBorder] = useState<boolean>(false);
  const [sheetBg, setSheetBg] = useState<'white' | 'black'>('white');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [sheetDataUrl, setSheetDataUrl] = useState<string | null>(null);
  const [backSheetDataUrl, setBackSheetDataUrl] = useState<string | null>(null);
  const [imageTick, setImageTick] = useState<number>(0);
  const [leftTab, setLeftTab] = useState<'queue' | 'ready' | 'failed' | 'all'>('queue');
  const [printPrompt, setPrintPrompt] = useState<boolean>(false);
  const [queuePauseError, setQueuePauseError] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imageCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const backImageRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    backImageRef.current = null;
    if (!cardBackArtworkUrl) { setImageTick((t) => t + 1); return; }
    const image = new Image(); image.crossOrigin = 'anonymous';
    image.onload = () => { backImageRef.current = image; setImageTick((t) => t + 1); };
    image.src = cardBackArtworkUrl;
  }, [cardBackArtworkUrl]);

  const preset = useMemo(
    () => PRINT_PRESETS.find((p) => p.id === presetId) || PRINT_PRESETS[0],
    [presetId]
  );
  const slotCount = preset.cols * preset.rows;

  // Resize slot array cleanly when preset changes, preserving existing assigned cards
  const handleSelectPreset = useCallback((nextId: string) => {
    const nextPreset = PRINT_PRESETS.find((p) => p.id === nextId) || PRINT_PRESETS[0];
    setPresetId(nextPreset.id);
    setGapPx(nextPreset.defaultGapPx);
    const nextCount = nextPreset.cols * nextPreset.rows;
    setSlots((prev) => {
      const next = Array<RenderedCardRecord | null>(nextCount).fill(null);
      for (let i = 0; i < Math.min(prev.length, nextCount); i++) {
        next[i] = prev[i];
      }
      return next;
    });
    setSelectedSlot(0);
  }, []);

  // Auto-fill on open: prefer the guests' print queue, otherwise the latest saved cards
  useEffect(() => {
    if (!isOpen) return;
    onRefreshCards?.();
    onRefreshQueue?.();
    setSlots((prev) => {
      if (prev.some(Boolean)) return prev;
      const waiting = queueEntries
        .filter((e) => e.status === 'waiting' && e.remaining > 0)
        .sort((a, b) => a.createdAt - b.createdAt);
      if (waiting.length > 0) return buildQueueSlots(waiting, slotCount);
      if (recentCards.length === 0) return prev;
      const filled = Array<RenderedCardRecord | null>(slotCount).fill(null);
      for (let i = 0; i < Math.min(slotCount, recentCards.length); i++) {
        filled[i] = recentCards[i];
      }
      return filled;
    });
  }, [isOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  // Close on Escape
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  // Preload images for all assigned slots
  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    const cache = imageCacheRef.current;

    for (const card of slots) {
      if (!card) continue;
      const src = getCardImageUrl(card);
      if (!cache.has(src)) {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => {
          if (active) setImageTick((t) => t + 1);
        };
        img.src = src;
        cache.set(src, img);
      }
    }

    return () => {
      active = false;
    };
  }, [isOpen, slots]);

  // Render exact 300 DPI imposition sheet to canvas
  useEffect(() => {
    if (!isOpen) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const { widthPx, heightPx, cols, rows } = preset;
    canvas.width = widthPx;
    canvas.height = heightPx;

    // Sheet background
    ctx.fillStyle = sheetBg === 'black' ? '#09090b' : '#ffffff';
    ctx.fillRect(0, 0, widthPx, heightPx);

    // Compute exact card draw size: keep true 300 DPI Pokémon card dimensions (744x1040)
    // unless paper is smaller than cols*cardW + gaps, in which case scale proportionally to fit margins.
    const margin = 48;
    const availW = widthPx - margin * 2 - gapPx * Math.max(0, cols - 1);
    const availH = heightPx - margin * 2 - gapPx * Math.max(0, rows - 1);
    const scale = Math.min(1, availW / (cols * CARD_WIDTH_PX), availH / (rows * CARD_HEIGHT_PX));
    const drawW = Math.round(CARD_WIDTH_PX * scale);
    const drawH = Math.round(CARD_HEIGHT_PX * scale);

    const totalGridW = cols * drawW + Math.max(0, cols - 1) * gapPx;
    const totalGridH = rows * drawH + Math.max(0, rows - 1) * gapPx;
    const startX = Math.round((widthPx - totalGridW) / 2);
    const startY = Math.round((heightPx - totalGridH) / 2);

    const markColor = sheetBg === 'black' ? '#a1a1aa' : '#18181b';
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const idx = r * cols + c;
        const x = startX + c * (drawW + gapPx) + frontOffsetX;
        const y = startY + r * (drawH + gapPx) + frontOffsetY;
        const card = slots[idx];

        if (card) {
          const img = imageCacheRef.current.get(getCardImageUrl(card));
          if (img && img.complete && img.naturalWidth > 0) {
            drawCardWithBleed(ctx, img, x, y, drawW, drawH, bleedPx);
          } else {
            ctx.fillStyle = sheetBg === 'black' ? '#18181b' : '#f4f4f5';
            ctx.fillRect(x, y, drawW, drawH);
          }
        }

        // Optional hairline cut border around filled cards
        if (card && showCutBorder) {
          ctx.save();
          ctx.strokeStyle = markColor;
          ctx.lineWidth = 2;
          ctx.setLineDash([10, 8]);
          ctx.strokeRect(x, y, drawW, drawH);
          ctx.restore();
        }

        // Offset guillotine crop marks at all 4 corners of filled cards
        if (card && showCropMarks) {
          const tick = 22;
          const offset = 8;
          ctx.save();
          ctx.strokeStyle = markColor;
          ctx.lineWidth = 2;
          ctx.beginPath();
          // Top-left
          ctx.moveTo(x - offset - tick, y);
          ctx.lineTo(x - offset, y);
          ctx.moveTo(x, y - offset - tick);
          ctx.lineTo(x, y - offset);
          // Top-right
          ctx.moveTo(x + drawW + offset, y);
          ctx.lineTo(x + drawW + offset + tick, y);
          ctx.moveTo(x + drawW, y - offset - tick);
          ctx.lineTo(x + drawW, y - offset);
          // Bottom-left
          ctx.moveTo(x - offset - tick, y + drawH);
          ctx.lineTo(x - offset, y + drawH);
          ctx.moveTo(x, y + drawH + offset);
          ctx.lineTo(x, y + drawH + offset + tick);
          // Bottom-right
          ctx.moveTo(x + drawW + offset, y + drawH);
          ctx.lineTo(x + drawW + offset + tick, y + drawH);
          ctx.moveTo(x + drawW, y + drawH + offset);
          ctx.lineTo(x + drawW, y + drawH + offset + tick);
          ctx.stroke();
          ctx.restore();
        }
      }
    }

    setSheetDataUrl(canvas.toDataURL('image/png'));
    const backImg = backImageRef.current;
    if (backImg?.complete && backImg.naturalWidth) {
      const backCanvas = document.createElement('canvas'); backCanvas.width = widthPx; backCanvas.height = heightPx;
      const backCtx = backCanvas.getContext('2d');
      if (backCtx) {
        backCtx.fillStyle = '#fff'; backCtx.fillRect(0, 0, widthPx, heightPx);
        slots.forEach((card, idx) => {
          if (!card) return;
          // Duplex backs are viewed from the opposite side of the sheet, so reverse
          // the column order to register each back with its front after flipping.
          const backCol = cols - 1 - (idx % cols);
          const x = startX + backCol * (drawW + gapPx) + backOffsetX;
          const y = startY + Math.floor(idx / cols) * (drawH + gapPx) + backOffsetY;
          drawCardWithBleed(backCtx, backImg, x, y, drawW, drawH, bleedPx);
        });
        setBackSheetDataUrl(backCanvas.toDataURL('image/png'));
      }
    } else setBackSheetDataUrl(null);
  }, [isOpen, preset, slots, gapPx, bleedPx, frontOffsetX, frontOffsetY, backOffsetX, backOffsetY, showCropMarks, showCutBorder, sheetBg, imageTick, cardBackArtworkUrl]);

  const handleAssignCard = useCallback(
    (card: RenderedCardRecord) => {
      setSlots((prev) => {
        const next = [...prev];
        const targetIdx = Math.min(selectedSlot, slotCount - 1);
        next[targetIdx] = card;
        // Advance selection to the next empty slot (or next sequential slot) for rapid clicking
        const nextEmpty = next.findIndex((s, i) => i > targetIdx && s === null);
        if (nextEmpty !== -1) {
          setSelectedSlot(nextEmpty);
        } else {
          const firstEmpty = next.findIndex((s) => s === null);
          setSelectedSlot(firstEmpty !== -1 ? firstEmpty : (targetIdx + 1) % slotCount);
        }
        return next;
      });
    },
    [selectedSlot, slotCount]
  );

  const handleFillLatest = useCallback(() => {
    const next = Array<RenderedCardRecord | null>(slotCount).fill(null);
    for (let i = 0; i < Math.min(slotCount, recentCards.length); i++) {
      next[i] = recentCards[i];
    }
    setSlots(next);
    setSelectedSlot(0);
  }, [slotCount, recentCards]);

  const handleFillAllSame = useCallback(() => {
    const source = slots[selectedSlot] || slots.find(Boolean) || recentCards[0] || null;
    if (!source) return;
    setSlots(Array<RenderedCardRecord | null>(slotCount).fill(source));
  }, [slots, selectedSlot, recentCards, slotCount]);

  const handleClearAll = useCallback(() => {
    setSlots(Array<RenderedCardRecord | null>(slotCount).fill(null));
    setSelectedSlot(0);
  }, [slotCount]);

  const handleClearSlot = useCallback((idx: number) => {
    setSlots((prev) => {
      const next = [...prev];
      next[idx] = null;
      return next;
    });
    setSelectedSlot(idx);
  }, []);

  const waitingEntries = useMemo(
    () =>
      queueEntries
        .filter((e) => e.status === 'waiting' && e.remaining > 0)
        .sort((a, b) => a.createdAt - b.createdAt),
    [queueEntries]
  );
  const readyEntries = useMemo(
    () => queueEntries.filter((e) => e.status === 'printed').sort((a, b) => (b.printedAt || 0) - (a.printedAt || 0)),
    [queueEntries]
  );
  const failedEntries = useMemo(
    () => queueEntries.filter((e) => e.status === 'failed').sort((a, b) => (b.failedAt || 0) - (a.failedAt || 0)),
    [queueEntries]
  );
  const waitingCopies = waitingEntries.reduce((sum, e) => sum + e.remaining, 0);
  const sheetQueueCount = slots.filter((s) => s?.queueId).length;

  const handleFillFromQueue = useCallback(() => {
    setSlots(buildQueueSlots(waitingEntries, slotCount));
    setSelectedSlot(0);
    setPrintPrompt(false);
  }, [waitingEntries, slotCount]);

  /** After the sheet printed: take those copies off the queue so the next batch starts fresh. */
  const handleMarkPrinted = useCallback(async () => {
    const counts: Record<string, number> = {};
    for (const s of slots) {
      if (s?.queueId) counts[s.queueId] = (counts[s.queueId] || 0) + 1;
    }
    setPrintPrompt(false);
    if (Object.keys(counts).length > 0) {
      try {
        await fetch('/api/print-queue/consume', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ counts })
        });
      } catch {}
      onRefreshQueue?.();
    }
    setSlots(Array<RenderedCardRecord | null>(slotCount).fill(null));
    setSelectedSlot(0);
  }, [slots, slotCount, onRefreshQueue]);

  const setEntryStatus = useCallback(
    async (id: string, status: 'waiting' | 'printed' | 'claimed') => {
      try {
        await fetch(`/api/print-queue/${encodeURIComponent(id)}/status`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status })
        });
      } catch {}
      onRefreshQueue?.();
    },
    [onRefreshQueue]
  );

  const setQueuePaused = useCallback(async (paused: boolean) => {
    const previous = printQueuePaused;
    setQueuePauseError(null);
    onPrintQueuePausedChange?.(paused);
    try {
      const response = await fetch('/api/print-queue/pause', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paused })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || data.paused !== paused) {
        throw new Error(data.error || `Could not ${paused ? 'pause' : 'resume'} the print queue.`);
      }
    } catch (error) {
      onPrintQueuePausedChange?.(previous);
      setQueuePauseError(error instanceof Error ? error.message : 'Could not update the print queue.');
    }
    onRefreshQueue?.();
  }, [printQueuePaused, onPrintQueuePausedChange, onRefreshQueue]);

  const moveQueueEntry = useCallback(async (id: string, direction: -1 | 1) => {
    const ids = waitingEntries.map((entry) => entry.id);
    const index = ids.indexOf(id);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= ids.length) return;
    [ids[index], ids[target]] = [ids[target], ids[index]];
    try {
      await fetch('/api/print-queue/reorder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids })
      });
    } catch {}
    onRefreshQueue?.();
  }, [waitingEntries, onRefreshQueue]);

  const removeEntry = useCallback(
    async (id: string) => {
      try {
        await fetch(`/api/print-queue/${encodeURIComponent(id)}`, { method: 'DELETE' });
      } catch {}
      setSlots((prev) => prev.map((s) => (s?.queueId === id ? null : s)));
      onRefreshQueue?.();
    },
    [onRefreshQueue]
  );

  const handleDownloadSheet = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const stamp = new Date().toISOString().slice(0, 10);
    const link = document.createElement('a');
    link.download = `POKEBOOTH_PRINT_${preset.id.toUpperCase()}_${stamp}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
  }, [preset.id]);

  const handlePrintSheet = useCallback((side: 'front' | 'back' | 'both' = 'both') => {
    const canvas = canvasRef.current;
    const frontUrl = canvas ? canvas.toDataURL('image/png') : sheetDataUrl;
    const dataUrl = side === 'back' ? backSheetDataUrl : frontUrl;
    if (!dataUrl) return;
    if (side !== 'back') setPrintPrompt(true);

    // Print via an isolated hidden iframe so the main app's `.operator-ui { display: none }`
    // print rule never hides the sheet, and `@page` matches the exact selected paper preset.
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

    const bgHex = sheetBg === 'black' ? '#09090b' : '#ffffff';
    doc.open();
    doc.write(`<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>PokéBooth Print Sheet</title>
  <style>
    @page { size: ${preset.pageSizeCss}; margin: 0; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body {
      width: 100%;
      height: 100%;
      background: ${bgHex};
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
      overflow: hidden;
    }
    img {
      display: block;
      width: 100%;
      height: 100%;
      object-fit: contain;
    }
    .back-page { page-break-before: always; break-before: page; }
  </style>
</head>
<body>
  ${side === 'both' ? `<img src="${frontUrl}" alt="PokéBooth Front Sheet" />` : ''}
  ${side === 'both' && backSheetDataUrl ? `<img class="back-page" src="${backSheetDataUrl}" alt="PokéBooth Back Sheet" />` : ''}
  ${side === 'front' ? `<img src="${frontUrl}" alt="PokéBooth Front Sheet" />` : ''}
  ${side === 'back' ? `<img src="${backSheetDataUrl}" alt="PokéBooth Back Sheet" />` : ''}
</body>
</html>`);
    doc.close();

    const cleanup = () => {
      setTimeout(() => {
        iframe.remove();
      }, 1500);
    };

    const triggerPrint = () => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } finally {
        cleanup();
      }
    };

    const images = Array.from(doc.images);
    Promise.all(images.map((img) => img.complete ? Promise.resolve() : new Promise<void>((resolve) => { img.onload = () => resolve(); img.onerror = () => resolve(); }))).then(triggerPrint);
  }, [sheetDataUrl, backSheetDataUrl, preset.pageSizeCss, sheetBg]);

  const filteredCards = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return recentCards;
    return recentCards.filter(
      (c) =>
        c.guestName.toLowerCase().includes(q) ||
        (c.sequenceNumber || '').toLowerCase().includes(q) ||
        c.filename.toLowerCase().includes(q)
    );
  }, [recentCards, searchQuery]);

  const filledCount = slots.filter(Boolean).length;

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/85 backdrop-blur-sm print:p-0 print:bg-white print:backdrop-blur-none">
      {/* Main Studio Modal (hidden when printing) */}
      <div className="bg-[#12141b] border border-zinc-800 rounded-2xl max-w-6xl w-full h-[92vh] flex flex-col shadow-2xl overflow-hidden print:hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-zinc-800 bg-[#0d0f14] shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-amber-400/15 border border-amber-400/40 flex items-center justify-center shrink-0">
              <LayoutGrid className="w-4 h-4 text-amber-400" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-white truncate">
                Print Sheet Layout Studio
              </h2>
              <p className="text-[11px] text-zinc-400 font-mono truncate">
                {preset.paperLabel} · {preset.widthPx}×{preset.heightPx} px (300 DPI) · {filledCount}/{slotCount} slots filled
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleDownloadSheet}
              disabled={filledCount === 0}
              className="h-9 px-3.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-xs font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-40 transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Download 300 DPI PNG</span>
            </button>
            <button
              type="button"
              onClick={() => handlePrintSheet('front')}
              disabled={filledCount === 0}
              className="h-9 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-2 cursor-pointer disabled:opacity-40 transition-colors shadow"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print Front</span>
            </button>
            {backSheetDataUrl && (
              <button
                type="button"
                onClick={() => handlePrintSheet('back')}
                disabled={filledCount === 0}
                className="h-9 px-3 rounded-lg bg-sky-700 hover:bg-sky-600 text-white text-xs font-bold flex items-center gap-2 cursor-pointer disabled:opacity-40 transition-colors shadow"
                title="Print only the uploaded back artwork"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print Back Only</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 cursor-pointer"
              aria-label="Close Print Layout Studio"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body: 3-column studio (Left: Saved Cards, Center: Live 300 DPI Sheet, Right: Layout Controls & Slots) */}
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
          {/* LEFT: Saved Cards Library */}
          <aside className="lg:col-span-3 border-b lg:border-b-0 lg:border-r border-zinc-800 bg-[#0e1016] flex flex-col min-h-0 max-h-[28vh] lg:max-h-none">
            {/* Tabs: guest print queue / printed & awaiting claim / all saved cards */}
            <div className="grid grid-cols-4 gap-1 p-2 border-b border-zinc-800/80 shrink-0">
              {([
                { id: 'queue', label: `Queue (${waitingCopies})` },
                { id: 'ready', label: `Claim (${readyEntries.length})` },
                { id: 'failed', label: `Failed (${failedEntries.length})` },
                { id: 'all', label: 'All Cards' }
              ] as const).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setLeftTab(t.id)}
                  className={`py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors ${
                    leftTab === t.id
                      ? 'bg-amber-400 text-black'
                      : 'bg-zinc-900 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {/* QUEUE TAB: copies guests confirmed from their phones, oldest first */}
            {leftTab === 'queue' && (
              <div className="flex-1 overflow-y-auto p-2.5 space-y-2">
                <button
                  type="button"
                  onClick={() => setQueuePaused(!printQueuePaused)}
                  className={`w-full flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-bold cursor-pointer ${printQueuePaused ? 'bg-emerald-950 text-emerald-200 border border-emerald-700' : 'bg-amber-950/60 text-amber-200 border border-amber-800'}`}
                >
                  {printQueuePaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                  {printQueuePaused ? 'Resume guest requests' : 'Pause guest requests'}
                </button>
                {queuePauseError && <p role="alert" className="text-[10px] text-rose-300">{queuePauseError}</p>}
                {waitingEntries.length === 0 ? (
                  <div className="text-center py-8 space-y-2">
                    <Inbox className="w-6 h-6 text-zinc-600 mx-auto" />
                    <p className="text-xs text-zinc-500">No prints waiting.</p>
                    <p className="text-[10px] text-zinc-600">Guests appear here after tapping Send to Print on their phone.</p>
                  </div>
                ) : (
                  waitingEntries.map((e) => (
                    <div key={e.id} className="flex items-center gap-2.5 rounded-xl bg-zinc-900/90 border border-zinc-800 p-2">
                      <img
                        src={e.imageUrl}
                        alt={e.guestName}
                        className="w-9 aspect-[5/7] rounded-md object-cover bg-zinc-950 shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-medium text-zinc-100 truncate">{e.guestName}</p>
                        <p className="text-[10px] font-mono text-zinc-500">{seqShort(e.sequenceNumber)}</p>
                      </div>
                      <span className="px-2 py-1 rounded-lg bg-amber-400/15 border border-amber-400/40 text-amber-300 text-[11px] font-bold shrink-0">
                        ×{e.remaining}
                      </span>
                      <div className="flex flex-col gap-0.5 shrink-0">
                        <button type="button" onClick={() => moveQueueEntry(e.id, -1)} disabled={waitingEntries[0]?.id === e.id} className="p-0.5 rounded text-zinc-400 hover:text-white disabled:opacity-20 cursor-pointer disabled:cursor-default" title="Move earlier"><ArrowUp className="w-3 h-3" /></button>
                        <button type="button" onClick={() => moveQueueEntry(e.id, 1)} disabled={waitingEntries[waitingEntries.length - 1]?.id === e.id} className="p-0.5 rounded text-zinc-400 hover:text-white disabled:opacity-20 cursor-pointer disabled:cursor-default" title="Move later"><ArrowDown className="w-3 h-3" /></button>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeEntry(e.id)}
                        className="p-1 rounded text-zinc-500 hover:text-rose-300 hover:bg-zinc-800 cursor-pointer shrink-0"
                        title="Remove from queue"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            )}

            {/* CLAIM TAB: printed cards waiting at the claim table */}
            {leftTab === 'ready' && (
              <div className="flex-1 overflow-y-auto p-2.5 space-y-2">
                {readyEntries.length === 0 ? (
                  <div className="text-center py-8 space-y-2">
                    <PackageCheck className="w-6 h-6 text-zinc-600 mx-auto" />
                    <p className="text-xs text-zinc-500">Nothing waiting to be claimed.</p>
                  </div>
                ) : (
                  readyEntries.map((e) => (
                    <div key={e.id} className="flex items-center gap-2.5 rounded-xl bg-zinc-900/90 border border-zinc-800 p-2">
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-medium text-zinc-100 truncate">
                          <span className="font-mono text-amber-300 mr-1.5">{seqShort(e.sequenceNumber)}</span>
                          {e.guestName}
                        </p>
                        <p className="text-[10px] text-zinc-500">{e.copies} {e.copies === 1 ? 'copy' : 'copies'} printed</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setEntryStatus(e.id, 'waiting')}
                        className="px-2 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-[10px] cursor-pointer shrink-0"
                        title="Put back in the print queue"
                      >
                        Reprint
                      </button>
                      <button
                        type="button"
                        onClick={() => setEntryStatus(e.id, 'claimed')}
                        className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer shrink-0"
                      >
                        <Check className="w-3 h-3" />
                        Claimed
                      </button>
                    </div>
                  ))
                )}
              </div>
            )}

            {leftTab === 'failed' && (
              <div className="flex-1 overflow-y-auto p-2.5 space-y-2">
                {failedEntries.length === 0 ? (
                  <div className="text-center py-8 space-y-2"><Check className="w-6 h-6 text-zinc-600 mx-auto" /><p className="text-xs text-zinc-500">No failed prints.</p></div>
                ) : failedEntries.map((e) => (
                  <div key={e.id} className="rounded-xl bg-rose-950/20 border border-rose-900/70 p-2.5 space-y-2">
                    <div className="flex items-center gap-2">
                      <CircleAlert className="w-4 h-4 text-rose-300 shrink-0" />
                      <div className="min-w-0 flex-1"><p className="text-xs text-zinc-100 truncate">{e.guestName} <span className="font-mono text-amber-300">{seqShort(e.sequenceNumber)}</span></p><p className="text-[10px] text-rose-200/80">{e.failureReason || 'Printing failed'}</p></div>
                      <span className="text-[10px] text-zinc-400">×{e.remaining || e.copies}</span>
                    </div>
                    <div className="flex gap-2"><button type="button" onClick={() => setEntryStatus(e.id, 'waiting')} className="flex-1 rounded-lg bg-amber-400 px-2 py-1.5 text-[11px] font-bold text-black cursor-pointer">Retry</button><button type="button" onClick={() => removeEntry(e.id)} className="rounded-lg bg-zinc-800 px-2 py-1.5 text-[11px] text-zinc-300 cursor-pointer">Dismiss</button></div>
                  </div>
                ))}
              </div>
            )}

            <div className={`p-3 border-b border-zinc-800/80 space-y-2 shrink-0 ${leftTab === 'all' ? '' : 'hidden'}`}>
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-zinc-200">
                  Saved Cards ({recentCards.length})
                </span>
                {onRefreshCards && (
                  <button
                    type="button"
                    onClick={onRefreshCards}
                    className="p-1 rounded hover:bg-zinc-800 text-zinc-400 hover:text-white cursor-pointer"
                    title="Refresh saved cards"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search guest name or #..."
                  className="w-full pl-8 pr-2.5 py-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-amber-400"
                />
              </div>
              <p className="text-[10px] text-zinc-500">
                Click any card to place it into <strong className="text-amber-300">Slot {selectedSlot + 1}</strong>.
              </p>
            </div>

            <div
              className={
                leftTab === 'all'
                  ? 'flex-1 overflow-y-auto p-2.5 grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-2 gap-2 content-start'
                  : 'hidden'
              }
            >
              {filteredCards.length === 0 ? (
                <p className="col-span-full text-xs text-zinc-500 text-center py-8">
                  No saved cards found yet.
                </p>
              ) : (
                filteredCards.map((card) => {
                  const countOnSheet = slots.filter((s) => s?.filename === card.filename).length;
                  return (
                    <button
                      key={card.filename}
                      type="button"
                      onClick={() => handleAssignCard(card)}
                      className="group relative rounded-xl bg-zinc-900/90 hover:bg-zinc-800 border border-zinc-800 hover:border-amber-400/70 p-1.5 text-left transition-all cursor-pointer flex flex-col gap-1"
                    >
                      <div className="relative w-full aspect-[5/7] rounded-lg overflow-hidden bg-zinc-950">
                        <img
                          src={getCardImageUrl(card)}
                          alt={card.guestName}
                          loading="lazy"
                          className="w-full h-full object-cover"
                        />
                        {countOnSheet > 0 && (
                          <span className="absolute top-1 right-1 px-1.5 py-0.5 rounded-md bg-emerald-500 text-black text-[10px] font-extrabold shadow flex items-center gap-0.5">
                            <Check className="w-2.5 h-2.5" />
                            {countOnSheet}
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] font-medium text-zinc-200 truncate w-full">
                        {card.guestName}
                      </span>
                      {card.sequenceNumber && (
                        <span className="text-[9px] font-mono text-zinc-500 -mt-1">
                          #{card.sequenceNumber}
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </aside>

          {/* CENTER: Live 300 DPI Sheet Preview */}
          <section className="lg:col-span-6 bg-[#090a0e] p-4 sm:p-6 flex flex-col items-center justify-center min-h-0 overflow-auto">
            <div className="max-w-full max-h-full flex items-center justify-center">
              <canvas
                ref={canvasRef}
                className="max-w-full max-h-[68vh] w-auto h-auto rounded-lg shadow-2xl border border-zinc-700 bg-white"
              />
            </div>
          </section>

          {/* RIGHT: Paper Size, Slot Manager & Cut Settings */}
          <aside className="lg:col-span-3 border-t lg:border-t-0 lg:border-l border-zinc-800 bg-[#0e1016] p-4 overflow-y-auto space-y-5">
            {/* Guest print queue -> sheet */}
            <div className="space-y-2 rounded-2xl bg-amber-400/5 border border-amber-400/30 p-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-amber-200">Guest Print Queue</span>
                <span className="text-[11px] font-mono text-amber-300">{waitingCopies} {waitingCopies === 1 ? 'copy' : 'copies'}</span>
              </div>
              <button
                type="button"
                onClick={handleFillFromQueue}
                disabled={waitingCopies === 0}
                className="w-full py-2.5 px-3 rounded-xl bg-amber-400 hover:bg-amber-300 text-black text-xs font-extrabold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Inbox className="w-3.5 h-3.5" />
                <span>Plot next {Math.min(slotCount, waitingCopies) || slotCount} into the grid</span>
              </button>
              {sheetQueueCount > 0 && (
                <button
                  type="button"
                  onClick={handleMarkPrinted}
                  className={`w-full py-2.5 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors ${
                    printPrompt
                      ? 'bg-emerald-500 hover:bg-emerald-400 text-black animate-pulse'
                      : 'bg-emerald-950/70 hover:bg-emerald-900 border border-emerald-700/60 text-emerald-200'
                  }`}
                >
                  <PackageCheck className="w-3.5 h-3.5" />
                  <span>{printPrompt ? 'Printed OK? ' : ''}Mark {sheetQueueCount} on sheet as printed</span>
                </button>
              )}
              <p className="text-[10px] text-zinc-500 leading-relaxed">
                Copies fill the grid oldest first. After printing, mark them printed so the next batch starts fresh.
              </p>
              {cardBackArtworkUrl && <p className="text-[10px] text-sky-200 leading-relaxed">Front and back print as separate jobs. Use Print Back Only to print just the uploaded backs.</p>}
            </div>

            {/* Paper Preset */}
            <div className="space-y-2">
              <label htmlFor="print-preset-select" className="block text-xs font-semibold text-zinc-200">
                Paper &amp; Grid Preset
              </label>
              <select
                id="print-preset-select"
                value={preset.id}
                onChange={(e) => handleSelectPreset(e.target.value)}
                className="w-full rounded-xl bg-zinc-900 border border-zinc-700 px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-400"
              >
                {PRINT_PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Quick Fill Actions */}
            <div className="space-y-2">
              <span className="block text-xs font-semibold text-zinc-200">Quick Fill</span>
              <div className="grid grid-cols-1 gap-2">
                <button
                  type="button"
                  onClick={handleFillLatest}
                  disabled={recentCards.length === 0}
                  className="py-2 px-3 rounded-xl bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/40 text-amber-200 text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-40"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Fill with Latest {slotCount} Cards</span>
                </button>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={handleFillAllSame}
                    disabled={recentCards.length === 0}
                    className="py-2 px-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 text-[11px] font-medium flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>Repeat 1 Card</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleClearAll}
                    disabled={filledCount === 0}
                    className="py-2 px-2.5 rounded-xl bg-zinc-900 hover:bg-rose-950/60 border border-zinc-800 hover:border-rose-700/60 text-zinc-300 hover:text-rose-200 text-[11px] font-medium flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Clear Sheet</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Slot Selector Grid */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-zinc-200">Sheet Slots</span>
                <span className="text-[10px] font-mono text-zinc-400">
                  Target: Slot {selectedSlot + 1}
                </span>
              </div>
              <div
                className="grid gap-1.5"
                style={{ gridTemplateColumns: `repeat(${preset.cols}, minmax(0, 1fr))` }}
              >
                {slots.map((card, idx) => {
                  const isSelected = idx === selectedSlot;
                  return (
                    <div
                      key={idx}
                      onClick={() => setSelectedSlot(idx)}
                      className={`relative rounded-lg border p-1.5 text-center cursor-pointer transition-all ${
                        isSelected
                          ? 'bg-amber-400/20 border-amber-400 text-amber-200'
                          : card
                          ? 'bg-zinc-900 border-zinc-700 text-zinc-200 hover:border-zinc-500'
                          : 'bg-zinc-950 border-zinc-800 text-zinc-500 hover:border-zinc-700'
                      }`}
                    >
                      <span className="block text-[10px] font-mono font-bold">{idx + 1}</span>
                      <span className="block text-[9px] truncate mt-0.5">
                        {card ? card.guestName : 'Empty'}
                      </span>
                      {card && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleClearSlot(idx);
                          }}
                          className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-zinc-800 hover:bg-rose-600 text-zinc-300 hover:text-white flex items-center justify-center text-[10px] leading-none cursor-pointer border border-zinc-600"
                          title={`Clear Slot ${idx + 1}`}
                        >
                          ×
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Spacing & Cut Guides */}
            <div className="space-y-3 pt-2 border-t border-zinc-800">
              <div className="space-y-2 rounded-xl border border-sky-800/70 bg-sky-950/20 p-2.5">
                <p className="text-[11px] font-bold text-sky-200">Printer alignment calibration</p>
                <p className="text-[10px] text-zinc-500">Adjust card placement on the printed sheet. Front and back offsets are saved on this booth.</p>
                {([
                  ['Front X', frontOffsetX, setFrontOffsetX, 'pokebooth_front_offset_x'],
                  ['Front Y', frontOffsetY, setFrontOffsetY, 'pokebooth_front_offset_y'],
                  ...(cardBackArtworkUrl ? [['Back X', backOffsetX, setBackOffsetX, 'pokebooth_back_offset_x'], ['Back Y', backOffsetY, setBackOffsetY, 'pokebooth_back_offset_y']] as const : [])
                ] as const).map(([label, value, setter, key]) => (
                  <label key={label} className="grid grid-cols-[50px_1fr_42px] items-center gap-2 text-[10px] text-zinc-300">
                    <span>{label}</span>
                    <input type="range" min={-60} max={60} step={1} value={value} onChange={(e) => { const next = Number(e.target.value); setter(next); localStorage.setItem(key, String(next)); }} className="w-full accent-sky-400" />
                    <span className="text-right font-mono">{value}px</span>
                  </label>
                ))}
                <button type="button" onClick={() => { setFrontOffsetX(0); setFrontOffsetY(0); setBackOffsetX(0); setBackOffsetY(0); ['pokebooth_front_offset_x','pokebooth_front_offset_y','pokebooth_back_offset_x','pokebooth_back_offset_y'].forEach((key) => localStorage.removeItem(key)); }} className="text-[10px] text-sky-300 hover:text-sky-100">Reset alignment</button>
              </div>
              <div className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-zinc-300 font-medium">Card Spacing (Gap)</span>
                  <span className="font-mono text-amber-300 text-[11px]">{gapPx} px</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={80}
                  step={4}
                  value={gapPx}
                  onChange={(e) => setGapPx(parseInt(e.target.value, 10))}
                  className="w-full accent-amber-400"
                />
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-zinc-300 font-medium">Bleed beyond cut line</span>
                  <span className="font-mono text-amber-300 text-[11px]">{bleedPx}px</span>
                </div>
                <input type="range" min={0} max={36} step={2} value={bleedPx} onChange={(e) => setBleedPx(parseInt(e.target.value, 10))} className="w-full accent-amber-400" />
                <p className="text-[10px] text-zinc-500">Keeps the card at trim size and extends only its edge pixels beyond the crop marks.</p>
              </div>

              <label className="flex items-center justify-between text-xs text-zinc-300 cursor-pointer select-none">
                <span className="flex items-center gap-1.5">
                  <Scissors className="w-3.5 h-3.5 text-zinc-400" />
                  Corner Crop Marks
                </span>
                <input
                  type="checkbox"
                  checked={showCropMarks}
                  onChange={(e) => setShowCropMarks(e.target.checked)}
                  className="accent-amber-400 w-4 h-4 cursor-pointer"
                />
              </label>

              <label className="flex items-center justify-between text-xs text-zinc-300 cursor-pointer select-none">
                <span>Dashed Cut Border</span>
                <input
                  type="checkbox"
                  checked={showCutBorder}
                  onChange={(e) => setShowCutBorder(e.target.checked)}
                  className="accent-amber-400 w-4 h-4 cursor-pointer"
                />
              </label>

              <div className="flex items-center justify-between text-xs text-zinc-300">
                <span>Sheet Background</span>
                <div className="flex rounded-lg overflow-hidden border border-zinc-700">
                  <button
                    type="button"
                    onClick={() => setSheetBg('white')}
                    className={`px-2.5 py-1 text-[11px] cursor-pointer ${
                      sheetBg === 'white' ? 'bg-white text-black font-bold' : 'bg-zinc-900 text-zinc-400'
                    }`}
                  >
                    White
                  </button>
                  <button
                    type="button"
                    onClick={() => setSheetBg('black')}
                    className={`px-2.5 py-1 text-[11px] cursor-pointer ${
                      sheetBg === 'black' ? 'bg-zinc-100 text-black font-bold' : 'bg-zinc-900 text-zinc-400'
                    }`}
                  >
                    Black
                  </button>
                </div>
              </div>
            </div>
          </aside>
        </div>
      </div>

      {/* Print-Only Full-Page 300 DPI Sheet Output */}
      {sheetDataUrl && (
        <div className="hidden print:flex print:fixed print:inset-0 print:items-center print:justify-center print:bg-white print:m-0 print:p-0">
          <img
            src={sheetDataUrl}
            alt="Print Sheet"
            className="w-full h-full object-contain"
          />
        </div>
      )}
    </div>
  );
};

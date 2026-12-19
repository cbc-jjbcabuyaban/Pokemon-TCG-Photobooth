/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Camera,
  Type,
  Lock,
  Download,
  Check,
  RotateCcw,
  FlipHorizontal2,
  ZoomIn,
  ZoomOut,
  RotateCw,
  Loader2,
  Sparkles,
  AlertCircle,
  Printer,
  Minus,
  Plus,
  Move
} from 'lucide-react';
import templateConfigData from '../config/templates.json';
import { CardState, CardTemplateConfig, PrintQueueEntry } from '../types/card';
import { CardCanvas } from './CardCanvas';
import { countFacesInImage } from '../utils/faceCountEngine';

const builtInTemplates = templateConfigData.templates as CardTemplateConfig[];

interface GuestCardEditorScreenProps {
  filename: string;
}

interface EditCardPayload {
  filename: string;
  imageUrl: string;
  downloadUrl: string;
  guestName: string;
  templateId: string;
  sequenceNumber: string;
  quote: string;
  coupleNames: string;
  weddingDate: string;
  cardState: CardState | null;
  template: CardTemplateConfig | null;
  printQueueEntry?: PrintQueueEntry | null;
}

export const GuestCardEditorScreen: React.FC<GuestCardEditorScreenProps> = ({ filename }) => {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [payload, setPayload] = useState<EditCardPayload | null>(null);
  const [cardState, setCardState] = useState<CardState | null>(null);
  const [lockedTemplate, setLockedTemplate] = useState<CardTemplateConfig | null>(null);
  const [photoImage, setPhotoImage] = useState<HTMLImageElement | null>(null);
  const [activeTab, setActiveTab] = useState<'photo' | 'logo' | 'text'>('photo');
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [savedImageUrl, setSavedImageUrl] = useState<string | null>(null);
  const [showCopiesDialog, setShowCopiesDialog] = useState(false);
  const [copies, setCopies] = useState(1);
  const [isQueuing, setIsQueuing] = useState(false);
  const [queueError, setQueueError] = useState<string | null>(null);
  const [queuedInfo, setQueuedInfo] = useState<{ copies: number; waitingAhead: number } | null>(null);
  const [alreadyQueuedEntry, setAlreadyQueuedEntry] = useState<PrintQueueEntry | null>(null);
  const [detectedPeople, setDetectedPeople] = useState<number | null>(null);
  const [isCheckingPeople, setIsCheckingPeople] = useState(false);

  const renderCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const pinchRef = useRef<{ dist: number; startZoom: number } | null>(null);
  const initialTransformRef = useRef<CardState['photoTransform']>({
    zoom: 1,
    panX: 0,
    panY: 0,
    rotation: 0
  });
  const initialLogoRef = useRef<{ offsetX: number; offsetY: number; scale: number }>({
    offsetX: 0,
    offsetY: 0,
    scale: 1
  });

  // Load editable card metadata & locked frame config from server
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    fetch(`/api/cards/edit/${encodeURIComponent(filename)}`)
      .then(async (res) => {
        if (!res.ok) {
          throw new Error(res.status === 404 ? 'Card not found. Please scan the QR code again.' : 'Could not load your card.');
        }
        return res.json();
      })
      .then((data: EditCardPayload) => {
        if (cancelled) return;
        setPayload(data);
        setSavedImageUrl(`${data.imageUrl}?t=${Date.now()}`);
        setAlreadyQueuedEntry(data.printQueueEntry || null);

        const resolvedTemplate =
          data.template ||
          builtInTemplates.find((t) => t.id === data.templateId) ||
          builtInTemplates[0];
        setLockedTemplate(resolvedTemplate);

        if (data.cardState) {
          const normalizedState: CardState = {
            ...data.cardState,
            templateId: resolvedTemplate.id,
            isLiveViewActive: false,
            countdownSeconds: null,
            isFlashing: false,
            showCornerGuides: false,
            photoTransform: {
              zoom: data.cardState.photoTransform?.zoom ?? 1,
              panX: data.cardState.photoTransform?.panX ?? 0,
              panY: data.cardState.photoTransform?.panY ?? 0,
              rotation: data.cardState.photoTransform?.rotation ?? 0
            }
          };
          initialTransformRef.current = { ...normalizedState.photoTransform };
          initialLogoRef.current = {
            offsetX: normalizedState.eventLogoOffsetX ?? 0,
            offsetY: normalizedState.eventLogoOffsetY ?? 0,
            scale: normalizedState.eventLogoScale ?? 1
          };
          setCardState(normalizedState);
        } else {
          setCardState(null);
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err?.message || 'Could not load card.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [filename]);

  // Load the guest's source photo image for live canvas editing
  useEffect(() => {
    const url = cardState?.photoUrl;
    if (!url) {
      setPhotoImage(null);
      return;
    }
    let active = true;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (!active) return;
      setPhotoImage(img);
      setIsCheckingPeople(true);
      countFacesInImage(img)
        .then((count) => {
          if (!active) return;
          setDetectedPeople(count);
          const maxForPhoto = count !== null && count >= 2 ? Math.min(9, count) : 1;
          setCopies((prev) => Math.max(1, Math.min(maxForPhoto, prev)));
        })
        .finally(() => {
          if (active) setIsCheckingPeople(false);
        });
    };
    img.onerror = () => {
      if (active) setPhotoImage(null);
    };
    img.src = url;
    return () => {
      active = false;
    };
  }, [cardState?.photoUrl]);

  const handleUpdateTransform = useCallback((partial: Partial<CardState['photoTransform']>) => {
    setCardState((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        photoTransform: {
          ...prev.photoTransform,
          ...partial
        }
      };
    });
    setHasUnsavedChanges(true);
    setSaveNotice(null);
  }, []);

  const handleUpdateText = useCallback((patch: Partial<CardState>) => {
    // Strictly ignore any attempt to alter templateId
    const { templateId: _ignored, ...safePatch } = patch;
    setCardState((prev) => (prev ? { ...prev, ...safePatch } : prev));
    setHasUnsavedChanges(true);
    setSaveNotice(null);
  }, []);

  const handleResetPhoto = useCallback(() => {
    handleUpdateTransform({ ...initialTransformRef.current });
  }, [handleUpdateTransform]);

  const handleResetLogo = useCallback(() => {
    handleUpdateText({
      eventLogoOffsetX: initialLogoRef.current.offsetX,
      eventLogoOffsetY: initialLogoRef.current.offsetY,
      eventLogoScale: initialLogoRef.current.scale
    });
  }, [handleUpdateText]);

  // When on the "Move Logo" tab, dragging directly on the card moves the event logo instead of the photo
  const handleCanvasDragTransform = useCallback(
    (partial: Partial<CardState['photoTransform']>) => {
      if (activeTab === 'logo' && cardState?.eventLogoUrl) {
        const dx = (partial.panX ?? cardState.photoTransform.panX) - cardState.photoTransform.panX;
        const dy = (partial.panY ?? cardState.photoTransform.panY) - cardState.photoTransform.panY;
        handleUpdateText({
          eventLogoOffsetX: Math.max(-500, Math.min(500, Math.round((cardState.eventLogoOffsetX ?? 0) + dx))),
          eventLogoOffsetY: Math.max(-500, Math.min(500, Math.round((cardState.eventLogoOffsetY ?? 0) + dy)))
        });
        return;
      }
      handleUpdateTransform(partial);
    },
    [activeTab, cardState, handleUpdateText, handleUpdateTransform]
  );

  // Two-finger pinch-to-zoom on mobile touch screens
  const handleTouchStart = useCallback(
    (e: React.TouchEvent) => {
      if (e.touches.length === 2 && cardState) {
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        pinchRef.current = {
          dist: Math.hypot(dx, dy) || 1,
          startZoom: cardState.photoTransform.zoom
        };
      }
    },
    [cardState]
  );

  const handleTouchMove = useCallback(
    (e: React.TouchEvent) => {
      if (e.touches.length === 2 && pinchRef.current) {
        e.preventDefault();
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        const dist = Math.hypot(dx, dy);
        const nextZoom = Math.max(0.5, Math.min(3.0, pinchRef.current.startZoom * (dist / pinchRef.current.dist)));
        handleUpdateTransform({ zoom: Number(nextZoom.toFixed(3)) });
      }
    },
    [handleUpdateTransform]
  );

  const handleTouchEnd = useCallback(() => {
    pinchRef.current = null;
  }, []);

  // Persist updated 300 DPI PNG + allowed text/transform fields to server
  const saveChanges = useCallback(async (): Promise<boolean> => {
    if (!cardState || !renderCanvasRef.current || isSaving) return false;
    setIsSaving(true);
    setSaveNotice(null);

    try {
      const dataUrl = renderCanvasRef.current.toDataURL('image/png');
      const res = await fetch(`/api/cards/update/${encodeURIComponent(filename)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          dataUrl,
          cardPatch: {
            guestName: cardState.guestName,
            hp: cardState.hp,
            stage: cardState.stage,
            selectedAttackIndex: cardState.selectedAttackIndex,
            customAttackDamage: cardState.customAttackDamage,
            customAttackDescription: cardState.customAttackDescription,
            flavorText: cardState.flavorText,
            isMirrorMode: cardState.isMirrorMode,
            photoTransform: cardState.photoTransform,
            eventLogoOffsetX: cardState.eventLogoOffsetX,
            eventLogoOffsetY: cardState.eventLogoOffsetY,
            eventLogoScale: cardState.eventLogoScale
          }
        })
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Failed to save changes.');
      }

      const result = await res.json();
      setHasUnsavedChanges(false);
      setSaveNotice('Changes saved to your 300 DPI card!');
      if (result.url) setSavedImageUrl(result.url);
      return true;
    } catch (err: any) {
      setSaveNotice(err?.message || 'Could not save changes.');
      return false;
    } finally {
      setIsSaving(false);
    }
  }, [cardState, filename, isSaving]);

  const handleSaveAndDownload = useCallback(async () => {
    if (hasUnsavedChanges) {
      const ok = await saveChanges();
      if (!ok) return;
    }
    const dlUrl = `/api/cards/download/${encodeURIComponent(filename)}?t=${Date.now()}`;
    const a = document.createElement('a');
    a.href = dlUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }, [hasUnsavedChanges, saveChanges, filename]);

  const maxAllowedCopies = detectedPeople !== null && detectedPeople >= 2 ? Math.min(9, detectedPeople) : 1;
  const isMultipleCopiesAllowed = maxAllowedCopies >= 2;

  // Confirm copies -> save any edits -> add to the master screen's print queue
  const handleConfirmPrint = useCallback(async () => {
    if (alreadyQueuedEntry) return;
    setIsQueuing(true);
    setQueueError(null);
    try {
      if (hasUnsavedChanges) {
        const ok = await saveChanges();
        if (!ok) {
          setQueueError('Could not save your edits. Please try again.');
          return;
        }
      }
      const allowedCopies = Math.max(1, Math.min(maxAllowedCopies, copies));
      const res = await fetch('/api/print-queue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filename,
          copies: allowedCopies,
          peopleCount: detectedPeople ?? 1
        })
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        if (res.status === 423) {
          setQueueError(errData.error || 'The print queue is paused. Please ask the booth attendant for help.');
          return;
        }
        if (res.status === 409 && errData.entry) {
          setAlreadyQueuedEntry(errData.entry);
        }
        throw new Error(errData.error || 'Could not send to print.');
      }
      const data = await res.json();
      if (data.entry) setAlreadyQueuedEntry(data.entry);
      setQueuedInfo({ copies: data.entry?.copies ?? allowedCopies, waitingAhead: data.waitingAhead ?? 0 });
      setShowCopiesDialog(false);
    } catch (err: any) {
      setQueueError(err?.message || 'Could not send to print.');
    } finally {
      setIsQueuing(false);
    }
  }, [alreadyQueuedEntry, hasUnsavedChanges, saveChanges, maxAllowedCopies, copies, filename, detectedPeople]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#0b0e17] text-white flex flex-col items-center justify-center p-6 gap-3">
        <Loader2 className="w-8 h-8 text-[#ffcb05] animate-spin" />
        <p className="text-sm text-zinc-300">Loading your PokéBooth card…</p>
      </div>
    );
  }

  if (error || !payload) {
    return (
      <div className="min-h-screen bg-[#0b0e17] text-white flex flex-col items-center justify-center p-6 text-center gap-3">
        <AlertCircle className="w-10 h-10 text-rose-400" />
        <h1 className="text-lg font-bold text-[#ffcb05]">Card Unavailable</h1>
        <p className="text-sm text-zinc-400 max-w-xs">{error || 'Could not find this card.'}</p>
      </div>
    );
  }

  // Fallback for legacy cards saved without editable state
  if (!cardState || !lockedTemplate) {
    return (
      <div className="min-h-screen bg-[#0b0e17] text-white flex flex-col items-center justify-center p-5 gap-5">
        <h1 className="text-base font-bold tracking-wide text-[#ffcb05] uppercase">
          ★ Your PokéBooth Card ★
        </h1>
        <img
          src={savedImageUrl || payload.imageUrl}
          alt={payload.guestName}
          className="w-full max-w-[360px] rounded-2xl border-2 border-white/15 shadow-2xl"
        />
        <a
          href={payload.downloadUrl}
          download={payload.filename}
          className="w-full max-w-[360px] py-3.5 px-5 rounded-xl bg-[#ffcb05] text-slate-950 font-extrabold text-center flex items-center justify-center gap-2 shadow-lg"
        >
          <Download className="w-5 h-5" />
          Download Full 300 DPI Card
        </a>
      </div>
    );
  }

  const showHpField = Boolean(
    lockedTemplate.defaultHp ||
      cardState.hp ||
      lockedTemplate.id === 'classic' ||
      lockedTemplate.id === 'gx_rare' ||
      lockedTemplate.id === 'tag_team_gx' ||
      lockedTemplate.id === 'basic_sv'
  );
  const showStageField = Boolean(lockedTemplate.defaultStage || cardState.stage);
  const hasPresetAttacks = Array.isArray(lockedTemplate.presetAttacks) && lockedTemplate.presetAttacks.length > 0;
  const hasEventLogo = Boolean(cardState.eventLogoUrl && cardState.showEventLogo !== false);

  return (
    <div className="min-h-screen bg-[#0b0e17] text-white flex flex-col pb-28">
      {/* Top Header */}
      <header className="sticky top-0 z-30 bg-[#0b0e17]/95 backdrop-blur-md border-b border-white/10 px-4 py-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles className="w-4 h-4 text-[#ffcb05] shrink-0" />
          <h1 className="text-sm sm:text-base font-bold text-[#ffcb05] truncate">
            Adjust Your Card
          </h1>
        </div>
        <div
          className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/5 border border-white/15 text-[11px] text-zinc-300 shrink-0"
          title="Card frame is locked"
        >
          <Lock className="w-3 h-3 text-amber-300 shrink-0" />
          <span className="max-w-[140px] truncate">{lockedTemplate.name}</span>
        </div>
      </header>

      {/* Main Content */}
      <main className="w-full max-w-lg mx-auto px-4 pt-4 flex flex-col items-center gap-4">
        {/* Interactive Card Preview (Drag to pan, pinch to zoom) */}
        <div
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          className="w-full max-w-[300px] sm:max-w-[340px] aspect-[5/7] touch-none select-none flex items-center justify-center"
        >
          <CardCanvas
            cardState={cardState}
            template={lockedTemplate}
            photoImage={photoImage}
            videoElement={null}
            onUpdateTransform={handleCanvasDragTransform}
            onResetCrop={handleResetPhoto}
            renderCanvasRef={renderCanvasRef}
          />
        </div>

        <p className="text-[11px] text-zinc-400 text-center -mt-2">
          {activeTab === 'logo'
            ? 'Drag on card or use sliders to move the event logo · Frame is locked'
            : 'Drag photo to reposition · Pinch or use sliders to zoom · Frame is locked'}
        </p>

        {/* Mode Tabs: Photo · Logo (when event logo exists) · Card Text */}
        <div
          className={`w-full grid ${hasEventLogo ? 'grid-cols-3' : 'grid-cols-2'} gap-1.5 p-1 rounded-2xl bg-white/5 border border-white/10`}
        >
          <button
            type="button"
            onClick={() => setActiveTab('photo')}
            className={`py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
              activeTab === 'photo'
                ? 'bg-[#ffcb05] text-slate-950 shadow'
                : 'text-zinc-300 hover:text-white'
            }`}
          >
            <Camera className="w-4 h-4 shrink-0" />
            <span>Photo</span>
          </button>
          {hasEventLogo && (
            <button
              type="button"
              onClick={() => setActiveTab('logo')}
              className={`py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                activeTab === 'logo'
                  ? 'bg-[#ffcb05] text-slate-950 shadow'
                  : 'text-zinc-300 hover:text-white'
              }`}
            >
              <Move className="w-4 h-4 shrink-0" />
              <span>Logo</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setActiveTab('text')}
            className={`py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
              activeTab === 'text'
                ? 'bg-[#ffcb05] text-slate-950 shadow'
                : 'text-zinc-300 hover:text-white'
            }`}
          >
            <Type className="w-4 h-4 shrink-0" />
            <span>Text</span>
          </button>
        </div>

        {/* Tab 1: Photo Adjustments */}
        {activeTab === 'photo' && (
          <section className="w-full rounded-2xl bg-[#121827] border border-white/10 p-4 space-y-4">
            {/* Zoom */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-zinc-300 font-semibold">Zoom</span>
                <span className="text-amber-300 font-mono">
                  {Math.round(cardState.photoTransform.zoom * 100)}%
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    handleUpdateTransform({
                      zoom: Math.max(0.5, Number((cardState.photoTransform.zoom - 0.1).toFixed(2)))
                    })
                  }
                  className="p-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-200 cursor-pointer"
                  aria-label="Zoom out"
                >
                  <ZoomOut className="w-4 h-4" />
                </button>
                <input
                  type="range"
                  min={0.5}
                  max={3.0}
                  step={0.02}
                  value={cardState.photoTransform.zoom}
                  onChange={(e) => handleUpdateTransform({ zoom: parseFloat(e.target.value) })}
                  className="flex-1 accent-[#ffcb05]"
                />
                <button
                  type="button"
                  onClick={() =>
                    handleUpdateTransform({
                      zoom: Math.min(3.0, Number((cardState.photoTransform.zoom + 0.1).toFixed(2)))
                    })
                  }
                  className="p-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-200 cursor-pointer"
                  aria-label="Zoom in"
                >
                  <ZoomIn className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Rotation */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-zinc-300 font-semibold">Tilt / Rotate</span>
                <span className="text-amber-300 font-mono">
                  {Math.round(cardState.photoTransform.rotation)}°
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    handleUpdateTransform({
                      rotation: Math.max(-180, Math.round(cardState.photoTransform.rotation - 5))
                    })
                  }
                  className="p-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-200 cursor-pointer"
                  aria-label="Rotate left"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
                <input
                  type="range"
                  min={-45}
                  max={45}
                  step={1}
                  value={Math.max(-45, Math.min(45, cardState.photoTransform.rotation))}
                  onChange={(e) => handleUpdateTransform({ rotation: parseFloat(e.target.value) })}
                  className="flex-1 accent-[#ffcb05]"
                />
                <button
                  type="button"
                  onClick={() =>
                    handleUpdateTransform({
                      rotation: Math.min(180, Math.round(cardState.photoTransform.rotation + 5))
                    })
                  }
                  className="p-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-200 cursor-pointer"
                  aria-label="Rotate right"
                >
                  <RotateCw className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Quick actions: Flip & Reset */}
            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => handleUpdateText({ isMirrorMode: !cardState.isMirrorMode })}
                className={`py-2.5 px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors ${
                  cardState.isMirrorMode
                    ? 'bg-sky-500/20 border-sky-400/60 text-sky-200'
                    : 'bg-white/5 border-white/15 text-zinc-200 hover:bg-white/10'
                }`}
              >
                <FlipHorizontal2 className="w-4 h-4" />
                <span>Flip Photo</span>
              </button>
              <button
                type="button"
                onClick={handleResetPhoto}
                className="py-2.5 px-3 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 text-xs font-semibold text-zinc-200 flex items-center justify-center gap-2 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Reset Photo</span>
              </button>
            </div>
          </section>
        )}

        {/* Tab 2: Event Logo Position & Size */}
        {activeTab === 'logo' && hasEventLogo && (
          <section className="w-full rounded-2xl bg-[#121827] border border-white/10 p-4 space-y-4">
            {/* Horizontal Position (X) */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-zinc-300 font-semibold">Left / Right</span>
                <span className="text-amber-300 font-mono">
                  {(cardState.eventLogoOffsetX ?? 0) > 0 ? '+' : ''}
                  {cardState.eventLogoOffsetX ?? 0} px
                </span>
              </div>
              <input
                type="range"
                min={-500}
                max={500}
                step={2}
                value={cardState.eventLogoOffsetX ?? 0}
                onChange={(e) => handleUpdateText({ eventLogoOffsetX: parseInt(e.target.value, 10) })}
                className="w-full accent-[#ffcb05]"
              />
            </div>

            {/* Vertical Position (Y) */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-zinc-300 font-semibold">Up / Down</span>
                <span className="text-amber-300 font-mono">
                  {(cardState.eventLogoOffsetY ?? 0) > 0 ? '+' : ''}
                  {cardState.eventLogoOffsetY ?? 0} px
                </span>
              </div>
              <input
                type="range"
                min={-500}
                max={500}
                step={2}
                value={cardState.eventLogoOffsetY ?? 0}
                onChange={(e) => handleUpdateText({ eventLogoOffsetY: parseInt(e.target.value, 10) })}
                className="w-full accent-[#ffcb05]"
              />
            </div>

            {/* Logo Scale */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-zinc-300 font-semibold">Logo Size</span>
                <span className="text-amber-300 font-mono">
                  {Math.round((cardState.eventLogoScale ?? 1) * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.5}
                max={1.5}
                step={0.05}
                value={cardState.eventLogoScale ?? 1}
                onChange={(e) => handleUpdateText({ eventLogoScale: parseFloat(e.target.value) })}
                className="w-full accent-[#ffcb05]"
              />
            </div>

            <button
              type="button"
              onClick={handleResetLogo}
              className="w-full py-2.5 px-3 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 text-xs font-semibold text-zinc-200 flex items-center justify-center gap-2 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Reset Logo Position</span>
            </button>
          </section>
        )}

        {/* Tab 3: Card Text Adjustments (Frame Locked) */}
        {activeTab === 'text' && (
          <section className="w-full rounded-2xl bg-[#121827] border border-white/10 p-4 space-y-4">
            {lockedTemplate.hideTextOverlay ? (
              <p className="text-xs text-zinc-400 text-center py-4">
                This card frame uses fixed artwork text. You can still adjust your photo framing in the <strong>Adjust Photo</strong> tab!
              </p>
            ) : (
              <>
                {/* Guest / Card Name */}
                <div className="space-y-1.5">
                  <label htmlFor="edit-guest-name" className="block text-xs font-semibold text-zinc-300">
                    Card Name / Guest Name
                  </label>
                  <input
                    id="edit-guest-name"
                    type="text"
                    maxLength={36}
                    value={cardState.guestName}
                    onChange={(e) => handleUpdateText({ guestName: e.target.value })}
                    placeholder="Your Name"
                    className="w-full rounded-xl bg-[#090d16] border border-white/15 focus:border-[#ffcb05] focus:outline-none px-3.5 py-2.5 text-sm text-white"
                  />
                </div>

                {/* Optional Stage & HP row */}
                {(showStageField || showHpField) && (
                  <div className="grid grid-cols-2 gap-3">
                    {showStageField && (
                      <div className="space-y-1.5">
                        <label htmlFor="edit-stage" className="block text-xs font-semibold text-zinc-300">
                          Role / Stage
                        </label>
                        <input
                          id="edit-stage"
                          type="text"
                          maxLength={22}
                          value={cardState.stage}
                          onChange={(e) => handleUpdateText({ stage: e.target.value })}
                          placeholder="SUPPORTER"
                          className="w-full rounded-xl bg-[#090d16] border border-white/15 focus:border-[#ffcb05] focus:outline-none px-3 py-2 text-sm text-white"
                        />
                      </div>
                    )}
                    {showHpField && (
                      <div className="space-y-1.5">
                        <label htmlFor="edit-hp" className="block text-xs font-semibold text-zinc-300">
                          HP
                        </label>
                        <input
                          id="edit-hp"
                          type="text"
                          maxLength={6}
                          value={cardState.hp}
                          onChange={(e) => handleUpdateText({ hp: e.target.value.replace(/[^0-9+]/g, '') })}
                          placeholder="120"
                          className="w-full rounded-xl bg-[#090d16] border border-white/15 focus:border-[#ffcb05] focus:outline-none px-3 py-2 text-sm text-white"
                        />
                      </div>
                    )}
                  </div>
                )}

                {/* Card Message / Effect */}
                <div className="space-y-1.5">
                  <label htmlFor="edit-message" className="block text-xs font-semibold text-zinc-300">
                    Card Message / Effect
                  </label>
                  <textarea
                    id="edit-message"
                    rows={3}
                    maxLength={180}
                    value={
                      cardState.customAttackDescription !== undefined
                        ? cardState.customAttackDescription
                        : lockedTemplate.presetAttacks[cardState.selectedAttackIndex]?.description || ''
                    }
                    onChange={(e) => handleUpdateText({ customAttackDescription: e.target.value })}
                    placeholder="Write a sweet message or card effect..."
                    className="w-full rounded-xl bg-[#090d16] border border-white/15 focus:border-[#ffcb05] focus:outline-none px-3.5 py-2.5 text-sm text-white resize-none"
                  />
                  {hasPresetAttacks && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {lockedTemplate.presetAttacks.map((atk, idx) => (
                        <button
                          key={`${atk.name}-${idx}`}
                          type="button"
                          onClick={() =>
                            handleUpdateText({
                              selectedAttackIndex: idx,
                              customAttackDescription: atk.description,
                              customAttackDamage: atk.damage
                            })
                          }
                          className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] text-zinc-300 cursor-pointer"
                        >
                          {atk.name}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Flavor Text */}
                <div className="space-y-1.5">
                  <label htmlFor="edit-flavor" className="block text-xs font-semibold text-zinc-300">
                    Flavor Text / Footer Note
                  </label>
                  <input
                    id="edit-flavor"
                    type="text"
                    maxLength={110}
                    value={cardState.flavorText}
                    onChange={(e) => handleUpdateText({ flavorText: e.target.value })}
                    placeholder="A special wedding keepsake!"
                    className="w-full rounded-xl bg-[#090d16] border border-white/15 focus:border-[#ffcb05] focus:outline-none px-3.5 py-2.5 text-sm text-white"
                  />
                </div>
              </>
            )}
          </section>
        )}

        {/* Save confirmation banner */}
        {saveNotice && (
          <div className="w-full rounded-xl bg-emerald-500/15 border border-emerald-400/40 px-3.5 py-2.5 text-xs text-emerald-200 flex items-center justify-center gap-2">
            <Check className="w-4 h-4 shrink-0" />
            <span>{saveNotice}</span>
          </div>
        )}

        <p className="text-[11px] text-zinc-500 text-center max-w-xs leading-relaxed">
          Tap <strong>Send to Print</strong> when you are happy with your card. You can also tap <strong>Download</strong> for a digital copy.
        </p>
      </main>

      {/* Sticky Bottom Bar: Download (digital) + Save & Send to Print */}
      <footer className="fixed bottom-0 inset-x-0 z-30 bg-[#0b0e17]/95 backdrop-blur-md border-t border-white/10 px-4 py-3">
        <div className="w-full max-w-lg mx-auto grid grid-cols-[auto_1fr] gap-2.5">
          <button
            type="button"
            disabled={isSaving || isQueuing}
            onClick={handleSaveAndDownload}
            className="py-3 px-4 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-zinc-100 text-xs sm:text-sm font-bold flex items-center justify-center gap-2 cursor-pointer transition-all disabled:opacity-50"
          >
            <Download className="w-4 h-4" />
            <span>Download</span>
          </button>

          <button
            type="button"
            disabled={isSaving || isQueuing || Boolean(alreadyQueuedEntry)}
            onClick={() => {
              setQueueError(null);
              setCopies((prev) => Math.max(1, Math.min(maxAllowedCopies, prev)));
              setShowCopiesDialog(true);
            }}
            className={`py-3 px-4 rounded-xl text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 shadow-lg transition-all ${
              alreadyQueuedEntry
                ? 'bg-emerald-900/50 border border-emerald-500/40 text-emerald-200 cursor-not-allowed'
                : 'bg-[#ffcb05] hover:bg-amber-300 text-slate-950 cursor-pointer disabled:opacity-50'
            }`}
          >
            {alreadyQueuedEntry ? (
              <Check className="w-4 h-4" />
            ) : isSaving ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Printer className="w-4 h-4" />
            )}
            <span>
              {alreadyQueuedEntry
                ? `Already Sent (${alreadyQueuedEntry.copies} ${alreadyQueuedEntry.copies === 1 ? 'copy' : 'copies'})`
                : hasUnsavedChanges
                ? 'Save & Send to Print'
                : 'Send to Print'}
            </span>
          </button>
        </div>
      </footer>

      {/* How many copies? */}
      {showCopiesDialog && !queuedInfo && (
        <div className="fixed inset-0 z-40 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-3xl bg-[#121827] border border-white/15 p-5 space-y-4 shadow-2xl">
            <div className="text-center space-y-1">
              <p className="text-[10px] uppercase tracking-widest text-amber-300">Step 2 of 2 · Review &amp; confirm</p>
              <h2 className="text-base font-bold text-[#ffcb05]">
                {isMultipleCopiesAllowed ? 'Review and choose copies' : 'Review your print'}
              </h2>
              <p className="text-xs text-zinc-400">
                {isCheckingPeople
                  ? 'Checking people in photo…'
                  : isMultipleCopiesAllowed
                  ? `Group photo (${detectedPeople} people detected) — up to ${maxAllowedCopies} copies allowed.`
                  : 'Solo photo (1 person) — limited to 1 printed copy. Multiple copies are for groups of 2+.'}
              </p>
            </div>

            <div className="flex items-center gap-3 rounded-xl bg-black/25 border border-white/10 p-2.5">
              <img src={savedImageUrl || payload?.imageUrl} alt="Preview of your card" className="w-14 h-20 rounded-lg object-cover bg-slate-900 border border-white/15" />
              <div className="min-w-0 text-left">
                <p className="text-xs font-bold text-white truncate">{cardState.guestName || 'Your card'}</p>
                <p className="text-[10px] text-zinc-400">Check your card, then confirm the number of copies.</p>
                {hasUnsavedChanges && <p className="text-[10px] text-amber-300 mt-1">Your latest edits will be saved before printing.</p>}
              </div>
            </div>

            <div className="flex items-center justify-center gap-5">
              <button
                type="button"
                onClick={() => setCopies((c) => Math.max(1, c - 1))}
                disabled={!isMultipleCopiesAllowed || copies <= 1 || isQueuing}
                className="w-12 h-12 rounded-full bg-white/10 hover:bg-white/15 border border-white/15 flex items-center justify-center disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                aria-label="Fewer copies"
              >
                <Minus className="w-5 h-5" />
              </button>
              <span className="w-16 text-center text-5xl font-extrabold text-white tabular-nums">
                {Math.min(copies, maxAllowedCopies)}
              </span>
              <button
                type="button"
                onClick={() => setCopies((c) => Math.min(maxAllowedCopies, c + 1))}
                disabled={!isMultipleCopiesAllowed || copies >= maxAllowedCopies || isQueuing}
                className="w-12 h-12 rounded-full bg-white/10 hover:bg-white/15 border border-white/15 flex items-center justify-center disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                aria-label="More copies"
              >
                <Plus className="w-5 h-5" />
              </button>
            </div>

            {queueError && (
              <p className="text-xs text-rose-300 text-center flex items-center justify-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                {queueError}
              </p>
            )}

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setShowCopiesDialog(false)}
                disabled={isQueuing}
                className="py-3 rounded-xl bg-white/10 hover:bg-white/15 text-zinc-200 text-sm font-semibold cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmPrint}
                disabled={isQueuing}
                className="py-3 rounded-xl bg-[#ffcb05] hover:bg-amber-300 text-slate-950 text-sm font-extrabold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {isQueuing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                <span>{isQueuing ? 'Sending…' : `Confirm ${Math.min(copies, maxAllowedCopies)} ${Math.min(copies, maxAllowedCopies) === 1 ? 'copy' : 'copies'}`}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Queued confirmation + claim number */}
      {queuedInfo && (
        <div className="fixed inset-0 z-50 bg-[#0b0e17] flex flex-col items-center justify-center p-6 text-center gap-4">
          <div className="w-16 h-16 rounded-full bg-emerald-500/20 border-2 border-emerald-400 flex items-center justify-center">
            <Check className="w-8 h-8 text-emerald-300" />
          </div>
          <h1 className="text-xl font-extrabold text-[#ffcb05]">Sent to print!</h1>
          <p className="text-sm text-zinc-300 max-w-xs">
            {queuedInfo.copies} {queuedInfo.copies === 1 ? 'copy' : 'copies'} of <strong>{cardState.guestName}</strong> {queuedInfo.copies === 1 ? 'is' : 'are'} in the queue.
          </p>
          <div className="rounded-2xl bg-white/5 border border-white/15 px-6 py-4">
            <p className="text-[11px] uppercase tracking-wider text-zinc-400">Your claim number</p>
            <p className="text-3xl font-extrabold text-white font-mono mt-1">
              {payload.sequenceNumber ? `#${payload.sequenceNumber.split('/')[0]}` : payload.guestName}
            </p>
          </div>
          <p className="text-xs text-zinc-400 max-w-xs leading-relaxed">
            Prints are done in batches. Show this number at the <strong>Claim Table</strong> to pick up your card.
            {queuedInfo.waitingAhead > 0 ? ` About ${queuedInfo.waitingAhead} request${queuedInfo.waitingAhead === 1 ? '' : 's'} ahead of you.` : ''}
          </p>
          <div className="flex flex-col gap-2 w-full max-w-xs pt-2">
            <button
              type="button"
              onClick={handleSaveAndDownload}
              className="py-3 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-zinc-100 text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>Also download a digital copy</span>
            </button>
            <button
              type="button"
              onClick={() => setQueuedInfo(null)}
              className="py-2 text-xs text-zinc-400 hover:text-zinc-200 cursor-pointer"
            >
              Back to editor
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

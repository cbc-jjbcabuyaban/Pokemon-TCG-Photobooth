/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import templateConfigData from './config/templates.json';
import { CardState, CardTemplateConfig, PrintQueueEntry, RenderedCardRecord, TemplateId } from './types/card';
import { generateCardFilename, nextCardNumber, CARD_WIDTH_PX, CARD_HEIGHT_PX } from './utils/cardLogic';
import { renderCardToCanvas } from './utils/canvasRenderer';
import { CardCanvas } from './components/CardCanvas';
import { OperatorPanel } from './components/OperatorPanel';
import { PrintModal } from './components/PrintModal';
import { PrintLayoutModal } from './components/PrintLayoutModal';
import { SessionSummaryModal } from './components/SessionSummaryModal';
import { RecentGallery } from './components/RecentGallery';
import { HotfolderStatus } from './components/HotfolderStatus';
import { SetupGuideModal } from './components/SetupGuideModal';
import { LiveViewControls } from './components/LiveViewControls';
import { TemplateUploadModal } from './components/TemplateUploadModal';
import { GuestDisplayScreen } from './components/GuestDisplayScreen';
import { WeddingGalleryScreen } from './components/WeddingGalleryScreen';
import { GuestCardEditorScreen } from './components/GuestCardEditorScreen';
import { GuestDisplayModal } from './components/GuestDisplayModal';
import { ChromaKeyControls } from './components/ChromaKeyControls';
import { DEFAULT_CHROMA_KEY_CONFIG } from './config/virtualBackgrounds';
import { createCompositedSnapshot, removeBackgroundFromStaticImage } from './utils/chromaKeyEngine';
import { useGestureCapture } from './utils/gestureCaptureEngine';
import { broadcastDisplayMessage, subscribeDisplaySync } from './utils/displaySync';
import { CameraMirror } from './utils/cameraMirror';
import { openSeparateGuestWindow } from './utils/windowUtils';

const builtInTemplates = templateConfigData.templates as CardTemplateConfig[];

// Auto-load only photos taken since the operator screen opened; older files in
// ./incoming_photos (previous sessions, demo files) leave the default card art showing.
const SESSION_STARTED_AT = Date.now();

const EVENT_LOGO_STORAGE_KEY = 'pokebooth_event_logo';

/** Reads an uploaded logo and scales it down (max 900 px wide) to a PNG data URL. */
function logoFileToDataUrl(file: File): Promise<string | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 900 / (img.naturalWidth || 900));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round((img.naturalWidth || 900) * scale));
      c.height = Math.max(1, Math.round((img.naturalHeight || 300) * scale));
      c.getContext('2d')?.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/png'));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    img.src = url;
  });
}
const isFromThisSession = (photo: { timestamp?: number }) =>
  typeof photo.timestamp === 'number' && photo.timestamp >= SESSION_STARTED_AT - 2000;

// Synthesized audio feedback for live countdown and camera shutter
function playBeep(freq = 880, duration = 0.12) {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, ctx.currentTime);
    gain.gain.setValueAtTime(0.3, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + duration);
  } catch {}
}

function playShutterSound() {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();

    // White noise click + pitch sweep
    const bufferSize = ctx.sampleRate * 0.08;
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.02));
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.6, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.08);

    noise.connect(gain);
    gain.connect(ctx.destination);
    noise.start();
  } catch {}
}

export default function App() {
  // Check if opened as mobile guest card editor (scanned via QR after "LOOKS GOOD")
  const editParams = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
  const editMatch = typeof window !== 'undefined'
    ? window.location.pathname.match(/^\/edit\/(.+)$/)
    : null;
  const editFilename =
    editParams?.get('card') ||
    editParams?.get('edit') ||
    (editMatch ? decodeURIComponent(editMatch[1]) : null);

  if (editFilename) {
    return <GuestCardEditorScreen filename={editFilename} />;
  }

  // Check if opened as dedicated secondary guest display screen or live wedding gallery
  const isGalleryScreen = typeof window !== 'undefined' && (
    window.location.pathname.startsWith('/gallery') ||
    window.location.search.includes('gallery=true')
  );

  if (isGalleryScreen) {
    return <WeddingGalleryScreen />;
  }

  const isDisplayScreen = typeof window !== 'undefined' && (
    window.location.pathname.startsWith('/display') ||
    window.location.search.includes('display=true') ||
    window.location.hash.includes('display')
  );

  if (isDisplayScreen) {
    return <GuestDisplayScreen />;
  }

  const [cardState, setCardState] = useState<CardState>({
    guestName: 'Wedding Celebration',
    templateId: 'supporter',
    stage: 'SUPPORTER',
    hp: '',
    selectedAttackIndex: 0,
    customAttackDamage: '',
    customAttackDescription: 'Raise your champagne glass. Flip a coin. If heads, this attack does 40 more damage for each guest cheering at the table.',
    flavorText: 'You may play only 1 Supporter card during your turn.',
    sequenceNumber: '001/150',
    weddingDate: (typeof window !== 'undefined' && localStorage.getItem('pokebooth_wedding_date')) || `${new Date().getFullYear()}.${String(new Date().getMonth() + 1).padStart(2, '0')}.${String(new Date().getDate()).padStart(2, '0')}`,
    coupleNames: (typeof window !== 'undefined' && localStorage.getItem('pokebooth_couple_names')) || 'Sarah & David Wedding',
    illusLine: (typeof window !== 'undefined' ? localStorage.getItem('pokebooth_illus_line') : null) ?? 'Illus. PokéBooth',
    footerDate: '',
    eventLogoUrl: null,
    showEventLogo: (typeof window !== 'undefined' ? localStorage.getItem('pokebooth_event_logo_show') : null) !== 'false',
    eventLogoScale: Number((typeof window !== 'undefined' ? localStorage.getItem('pokebooth_event_logo_scale') : null) || 1),
    eventLogoOffsetX: Number((typeof window !== 'undefined' ? localStorage.getItem('pokebooth_event_logo_x') : null) || 0),
    eventLogoOffsetY: Number((typeof window !== 'undefined' ? localStorage.getItem('pokebooth_event_logo_y') : null) || 0),
    photoUrl: null,
    photoFilename: null,
    photoTransform: {
      zoom: 1.0,
      panX: 0,
      panY: 0,
      rotation: 0
    },
    showCornerGuides: false,
    printMode: 'single_4x6',
    isLiveViewActive: false,
    isMirrorMode: true,
    countdownSeconds: null,
    isFlashing: false,
    cameraDeviceId: null,
    chromaKey: DEFAULT_CHROMA_KEY_CONFIG,
    enablePackOpening: (typeof window !== 'undefined' ? localStorage.getItem('pokebooth_enable_pack_opening') : null) !== 'false',
    boosterPackArtworkUrl: (typeof window !== 'undefined' && localStorage.getItem('pokebooth_booster_pack_artwork')) || null,
    cardBackArtworkUrl: (typeof window !== 'undefined' && localStorage.getItem('pokebooth_card_back_artwork')) || null
  });

  const [photoImage, setPhotoImage] = useState<HTMLImageElement | null>(null);
  const [totalPhotosCount, setTotalPhotosCount] = useState<number>(0);
  const [autoLoad, setAutoLoad] = useState<boolean>(true);
  const [recentCards, setRecentCards] = useState<RenderedCardRecord[]>([]);
  const [availableTemplates, setAvailableTemplates] = useState<CardTemplateConfig[]>(builtInTemplates);
  const [isTemplateModalOpen, setIsTemplateModalOpen] = useState<boolean>(false);
  const [isGuestDisplayModalOpen, setIsGuestDisplayModalOpen] = useState<boolean>(false);
  const [isGuestScreenConnected, setIsGuestScreenConnected] = useState<boolean>(false);
  const [isPrintModalOpen, setIsPrintModalOpen] = useState<boolean>(false);
  const [isPrintLayoutModalOpen, setIsPrintLayoutModalOpen] = useState<boolean>(false);
  const [isSessionSummaryOpen, setIsSessionSummaryOpen] = useState(false);
  const [printQueue, setPrintQueue] = useState<PrintQueueEntry[]>([]);
  const [printQueuePaused, setPrintQueuePaused] = useState(false);

  const fetchPrintQueue = useCallback(async () => {
    try {
      const res = await fetch('/api/print-queue');
      const contentType = res.headers.get('content-type');
      if (res.ok && contentType && contentType.includes('application/json')) {
        const data = await res.json();
        setPrintQueue(Array.isArray(data.entries) ? data.entries : []);
        setPrintQueuePaused(data.paused === true);
      }
    } catch {
      // Ignore transient network glitches
    }
  }, []);

  // Keep the master screen's print queue fresh as guests confirm prints from their phones
  useEffect(() => {
    fetchPrintQueue();
    const id = window.setInterval(fetchPrintQueue, 4000);
    return () => window.clearInterval(id);
  }, [fetchPrintQueue]);

  const waitingPrintCopies = printQueue
    .filter((e) => e.status === 'waiting')
    .reduce((sum, e) => sum + e.remaining, 0);
  const sessionSummary = {
    startedAt: SESSION_STARTED_AT,
    cardsSaved: recentCards.filter((card) => card.timestamp >= SESSION_STARTED_AT).length,
    printRequests: printQueue.filter((entry) => entry.createdAt >= SESSION_STARTED_AT).length,
    copiesPrinted: printQueue.filter((entry) => entry.printedAt && entry.printedAt >= SESSION_STARTED_AT).reduce((sum, entry) => sum + entry.copies, 0),
    copiesWaiting: waitingPrintCopies,
    failedJobs: printQueue.filter((entry) => entry.status === 'failed').length
  };
  const [isGuideModalOpen, setIsGuideModalOpen] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [isSimulating, setIsSimulating] = useState<boolean>(false);
  const [saveSuccessMsg, setSaveSuccessMsg] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState<boolean>(false);
  const [isRemovingPhotoBg, setIsRemovingPhotoBg] = useState<boolean>(false);

  // Live View state & refs
  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [isUsingSimulatedStream, setIsUsingSimulatedStream] = useState<boolean>(false);
  const [gestureCaptureEnabled, setGestureCaptureEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem('pokebooth_operator_gesture_capture') === '1';
    } catch {
      return false;
    }
  });

  const handleToggleGestureCapture = useCallback(() => {
    setGestureCaptureEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('pokebooth_operator_gesture_capture', next ? '1' : '0');
      } catch {}
      return next;
    });
  }, []);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const simCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const operatorMirrorRef = useRef<CameraMirror | null>(null);
  const renderCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const countdownTimerRef = useRef<any>(null);
  const countdownZeroTimeoutRef = useRef<any>(null);
  // Filenames the guest explicitly discarded via Retake so hotfolder polling never reloads them
  const dismissedPhotoFilenamesRef = useRef<Set<string>>(new Set());

  const currentTemplate = availableTemplates.find((t) => t.id === cardState.templateId) || availableTemplates[0];

  // Helper to load an image URL into HTMLImageElement
  const loadImage = useCallback((url: string, filename?: string) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      setPhotoImage(img);
      setCardState((prev) => ({
        ...prev,
        photoUrl: url,
        photoFilename: filename || prev.photoFilename,
        photoTransform: { zoom: 1.0, panX: 0, panY: 0, rotation: 0 },
        isLiveViewActive: false // Freeze on imported photo
      }));
    };
    img.onerror = () => {
      // If URL had encoded characters, try decoded URL fallback
      try {
        const decoded = decodeURI(url);
        if (decoded !== url) {
          const fallbackImg = new Image();
          fallbackImg.crossOrigin = 'anonymous';
          fallbackImg.onload = () => {
            setPhotoImage(fallbackImg);
            setCardState((prev) => ({
              ...prev,
              photoUrl: decoded,
              photoFilename: filename || prev.photoFilename,
              photoTransform: { zoom: 1.0, panX: 0, panY: 0, rotation: 0 },
              isLiveViewActive: false
            }));
          };
          fallbackImg.src = decoded;
          return;
        }
      } catch {}
      console.warn('Image could not be loaded into card:', url);
    };
    img.src = url;
  }, []);

  // Fetch latest photo from server
  const fetchLatestPhoto = useCallback(async () => {
    try {
      const res = await fetch('/api/photos/latest');
      const contentType = res.headers.get('content-type');
      if (res.ok && contentType && contentType.includes('application/json')) {
        const data = await res.json();
        setTotalPhotosCount(data.totalCount || 0);
        if (data.latest && data.latest.url && isFromThisSession(data.latest) && autoLoad && !cardState.isLiveViewActive) {
          if (
            data.latest.filename !== cardState.photoFilename &&
            !dismissedPhotoFilenamesRef.current.has(data.latest.filename)
          ) {
            loadImage(data.latest.url, data.latest.filename);
          }
        }
      }
    } catch {
      // Quietly ignore transient network/startup glitches
    }
  }, [autoLoad, cardState.isLiveViewActive, cardState.photoFilename, loadImage]);

  // Fetch recent saved cards
  const fetchRecentCards = useCallback(async () => {
    try {
      const res = await fetch('/api/cards/recent');
      const contentType = res.headers.get('content-type');
      if (res.ok && contentType && contentType.includes('application/json')) {
        const data = await res.json();
        setRecentCards(data.cards || []);
      }
    } catch {
      // Quietly ignore transient network/startup glitches
    }
  }, []);

  // Initial load & background SSE / polling for hotfolder watch
  useEffect(() => {
    fetchLatestPhoto();
    fetchRecentCards();

    let eventSource: EventSource | null = null;
    try {
      eventSource = new EventSource('/api/photos/stream');
      eventSource.onmessage = (event) => {
        try {
          const photo = JSON.parse(event.data);
          if (
            photo &&
            photo.url &&
            isFromThisSession(photo) &&
            autoLoad &&
            !cardState.isLiveViewActive &&
            !dismissedPhotoFilenamesRef.current.has(photo.filename)
          ) {
            loadImage(photo.url, photo.filename);
            fetchRecentCards();
          }
        } catch {}
      };
    } catch {}

    const interval = setInterval(fetchLatestPhoto, 3000);

    return () => {
      clearInterval(interval);
      if (eventSource) eventSource.close();
    };
  }, [autoLoad, cardState.isLiveViewActive, fetchLatestPhoto, fetchRecentCards, loadImage]);

  // Load custom templates from server (with localStorage offline fallback)
  const fetchCustomTemplates = useCallback(async () => {
    let customList: CardTemplateConfig[] = [];
    try {
      const res = await fetch('/api/templates');
      const contentType = res.headers.get('content-type');
      if (res.ok && contentType && contentType.includes('application/json')) {
        const data = await res.json();
        if (Array.isArray(data.templates) && data.templates.length > 0) {
          customList = data.templates as CardTemplateConfig[];
        }
      }
    } catch {
      // Fallback to localStorage below
    }

    if (customList.length === 0) {
      try {
        const saved = localStorage.getItem('pokebooth_custom_templates');
        if (saved) {
          customList = JSON.parse(saved) as CardTemplateConfig[];
        }
      } catch {}
    }

    // Check for any user-deleted templates
    let deletedIds: string[] = [];
    try {
      const deletedStr = localStorage.getItem('pokebooth_deleted_template_ids');
      if (deletedStr) deletedIds = JSON.parse(deletedStr);
    } catch {}

    setAvailableTemplates(() => {
      const combined = [...builtInTemplates];
      for (const ct of customList) {
        if (!combined.some((t) => t.id === ct.id)) {
          combined.push(ct);
        }
      }
      // Built-in layouts always stay; only uploaded (custom) layouts can be deleted
      const filtered = combined.filter((t) => !t.isCustom || !deletedIds.includes(t.id));
      return filtered.length > 0 ? filtered : builtInTemplates;
    });
  }, []);

  // Ensure cardState switches cleanly if the active template was removed
  useEffect(() => {
    if (availableTemplates.length > 0 && !availableTemplates.some((t) => t.id === cardState.templateId)) {
      const fallback = availableTemplates[0];
      setCardState((prev) => ({
        ...prev,
        templateId: fallback.id,
        stage: fallback.defaultStage,
        hp: fallback.defaultHp,
        flavorText: fallback.flavorText || '',
        selectedAttackIndex: 0,
        customAttackDescription: undefined
      }));
    }
  }, [availableTemplates, cardState.templateId]);

  const handleSaveTemplate = useCallback(async (newTemplate: CardTemplateConfig) => {
    try {
      await fetch('/api/templates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ template: newTemplate })
      });
    } catch (err) {
      console.warn('Could not save template to server, falling back to local storage', err);
    }

    try {
      const currentSaved = localStorage.getItem('pokebooth_custom_templates');
      let list: CardTemplateConfig[] = currentSaved ? JSON.parse(currentSaved) : [];
      list = list.filter((t) => t.id !== newTemplate.id);
      list.push(newTemplate);
      localStorage.setItem('pokebooth_custom_templates', JSON.stringify(list));

      // Remove from deleted list if previously deleted
      const deletedStr = localStorage.getItem('pokebooth_deleted_template_ids');
      if (deletedStr) {
        const deletedList: string[] = JSON.parse(deletedStr).filter((id: string) => id !== newTemplate.id);
        localStorage.setItem('pokebooth_deleted_template_ids', JSON.stringify(deletedList));
      }
    } catch {}

    setAvailableTemplates((prev) => {
      const filtered = prev.filter((t) => t.id !== newTemplate.id);
      return [...filtered, newTemplate];
    });

    // Automatically activate new template
    setCardState((prev) => ({
      ...prev,
      templateId: newTemplate.id,
      stage: newTemplate.defaultStage,
      hp: newTemplate.defaultHp,
      selectedAttackIndex: 0
    }));
  }, []);

  const handleDeleteTemplate = useCallback(async (id: string) => {
    if (builtInTemplates.some((t) => t.id === id)) return; // built-in layouts can't be deleted
    try {
      await fetch(`/api/templates/${encodeURIComponent(id)}`, { method: 'DELETE' });
    } catch {}

    try {
      const currentSaved = localStorage.getItem('pokebooth_custom_templates');
      if (currentSaved) {
        const list = (JSON.parse(currentSaved) as CardTemplateConfig[]).filter((t) => t.id !== id);
        localStorage.setItem('pokebooth_custom_templates', JSON.stringify(list));
      }
      // Record in deleted list
      const deletedStr = localStorage.getItem('pokebooth_deleted_template_ids');
      const deletedList: string[] = deletedStr ? JSON.parse(deletedStr) : [];
      if (!deletedList.includes(id)) {
        deletedList.push(id);
        localStorage.setItem('pokebooth_deleted_template_ids', JSON.stringify(deletedList));
      }
    } catch {}

    setAvailableTemplates((prev) => {
      const filtered = prev.filter((t) => t.id !== id);
      return filtered.length > 0 ? filtered : builtInTemplates;
    });

    setCardState((prev) => {
      if (prev.templateId === id) {
        const remaining = availableTemplates.filter((t) => t.id !== id);
        const fallback = remaining[0] || builtInTemplates[0];
        return {
          ...prev,
          templateId: fallback.id,
          stage: fallback.defaultStage,
          hp: fallback.defaultHp,
          selectedAttackIndex: 0
        };
      }
      return prev;
    });
  }, [availableTemplates]);

  const handleRestoreTemplates = useCallback(() => {
    try {
      localStorage.removeItem('pokebooth_deleted_template_ids');
    } catch {}

    let customList: CardTemplateConfig[] = [];
    try {
      const saved = localStorage.getItem('pokebooth_custom_templates');
      if (saved) customList = JSON.parse(saved);
    } catch {}

    setAvailableTemplates(() => {
      const combined = [...builtInTemplates];
      for (const ct of customList) {
        if (!combined.some((t) => t.id === ct.id)) {
          combined.push(ct);
        }
      }
      return combined;
    });

    setCardState((prev) => ({
      ...prev,
      templateId: builtInTemplates[0].id,
      stage: builtInTemplates[0].defaultStage,
      hp: builtInTemplates[0].defaultHp,
      selectedAttackIndex: 0
    }));
  }, []);

  useEffect(() => {
    fetchCustomTemplates();
  }, [fetchCustomTemplates]);

  // Switch the card to another layout (from the Layouts window)
  const handleSelectTemplate = useCallback((id: string) => {
    const tpl = availableTemplates.find((t) => t.id === id);
    if (!tpl) return;
    setCardState((prev) => ({
      ...prev,
      templateId: tpl.id,
      stage: tpl.defaultStage,
      hp: tpl.defaultHp,
      selectedAttackIndex: 0
    }));
  }, [availableTemplates]);

  // Hydrate persisted collector number (and Secret Rare counter) from the server on mount
  useEffect(() => {
    fetch('/api/keepsake/counter')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.formatted) {
          setCardState((prev) => ({ ...prev, sequenceNumber: data.formatted }));
        }
      })
      .catch(() => {});
  }, []);

  // Update card state helper
  const handleUpdateState = useCallback((partial: Partial<CardState>) => {
    try {
      if (partial.coupleNames !== undefined) {
        localStorage.setItem('pokebooth_couple_names', partial.coupleNames);
      }
      if (partial.weddingDate !== undefined) {
        localStorage.setItem('pokebooth_wedding_date', partial.weddingDate);
      }
      if (partial.illusLine !== undefined) {
        localStorage.setItem('pokebooth_illus_line', partial.illusLine);
      }
      if (partial.showEventLogo !== undefined) {
        localStorage.setItem('pokebooth_event_logo_show', String(partial.showEventLogo));
      }
      if (partial.eventLogoScale !== undefined) {
        localStorage.setItem('pokebooth_event_logo_scale', String(partial.eventLogoScale));
      }
      if (partial.eventLogoOffsetX !== undefined) {
        localStorage.setItem('pokebooth_event_logo_x', String(partial.eventLogoOffsetX));
      }
      if (partial.eventLogoOffsetY !== undefined) {
        localStorage.setItem('pokebooth_event_logo_y', String(partial.eventLogoOffsetY));
      }
      if (partial.enablePackOpening !== undefined) {
        localStorage.setItem('pokebooth_enable_pack_opening', String(partial.enablePackOpening));
      }
      if (partial.boosterPackArtworkUrl !== undefined) {
        if (partial.boosterPackArtworkUrl) localStorage.setItem('pokebooth_booster_pack_artwork', partial.boosterPackArtworkUrl);
        else localStorage.removeItem('pokebooth_booster_pack_artwork');
      }
      if (partial.cardBackArtworkUrl !== undefined) {
        if (partial.cardBackArtworkUrl) localStorage.setItem('pokebooth_card_back_artwork', partial.cardBackArtworkUrl);
        else localStorage.removeItem('pokebooth_card_back_artwork');
      }
    } catch {}
    setCardState((prev) => ({ ...prev, ...partial }));
  }, []);

  // Update photo transform helper
  const handleUpdateTransform = useCallback(
    (partial: Partial<CardState['photoTransform']>) => {
      setCardState((prev) => ({
        ...prev,
        photoTransform: { ...prev.photoTransform, ...partial }
      }));
    },
    []
  );

  // Reset crop
  const handleResetCrop = useCallback(() => {
    setCardState((prev) => ({
      ...prev,
      photoTransform: { zoom: 1.0, panX: 0, panY: 0, rotation: 0 }
    }));
  }, []);

  // -------------------------------------------------------------
  // LIVE VIEW CAMERA STREAM MANAGEMENT
  // -------------------------------------------------------------

  // Enumerate camera devices
  const updateDeviceList = useCallback(async () => {
    try {
      if (navigator.mediaDevices && navigator.mediaDevices.enumerateDevices) {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const videoInputs = devices.filter((d) => d.kind === 'videoinput');
        setVideoDevices(videoInputs);
        if (videoInputs.length > 0 && !cardState.cameraDeviceId) {
          handleUpdateState({ cameraDeviceId: videoInputs[0].deviceId });
        }
      }
    } catch {}
  }, [cardState.cameraDeviceId, handleUpdateState]);

  // Start Simulated Live Feed on canvas (fallback when no webcam or permission denied in sandbox)
  const startSimulatedFeed = useCallback(() => {
    setIsUsingSimulatedStream(true);
    setCameraError('Using High-Fidelity Simulated Live View (Webcam unavailable or denied)');
    const canvas = simCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let frame = 0;
    let animId: number;

    const drawSim = () => {
      frame++;
      const w = canvas.width;
      const h = canvas.height;

      // Dark studio backdrop with animated studio spotlight
      const spotX = w / 2 + Math.sin(frame * 0.03) * 60;
      const spotY = h / 2 + Math.cos(frame * 0.02) * 40;
      const grad = ctx.createRadialGradient(spotX, spotY, 50, w / 2, h / 2, 700);
      grad.addColorStop(0, '#312e81');
      grad.addColorStop(0.5, '#1e1b4b');
      grad.addColorStop(1, '#090d16');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      // Studio grid lines
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
      ctx.lineWidth = 1;
      for (let x = 0; x < w; x += 60) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
      }
      for (let y = 0; y < h; y += 60) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }

      // Live animated guest character
      const headX = w / 2 + Math.sin(frame * 0.04) * 20;
      const headY = h / 2 - 20 + Math.cos(frame * 0.05) * 10;

      // Body / Shoulders
      ctx.fillStyle = '#f59e0b';
      ctx.beginPath();
      ctx.ellipse(headX, headY + 220, 220, 140, 0, 0, Math.PI * 2);
      ctx.fill();

      // Head
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.arc(headX, headY, 130, 0, Math.PI * 2);
      ctx.fill();

      // Cheeks (red circles)
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.arc(headX - 85, headY + 30, 26, 0, Math.PI * 2);
      ctx.arc(headX + 85, headY + 30, 26, 0, Math.PI * 2);
      ctx.fill();

      // Eyes (blinking every ~120 frames)
      const isBlinking = frame % 120 > 112;
      ctx.fillStyle = '#0f172a';
      if (isBlinking) {
        ctx.fillRect(headX - 60, headY - 15, 30, 6);
        ctx.fillRect(headX + 30, headY - 15, 30, 6);
      } else {
        ctx.beginPath();
        ctx.arc(headX - 45, headY - 15, 18, 0, Math.PI * 2);
        ctx.arc(headX + 45, headY - 15, 18, 0, Math.PI * 2);
        ctx.fill();
        // Eye shine
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(headX - 40, headY - 20, 6, 0, Math.PI * 2);
        ctx.arc(headX + 50, headY - 20, 6, 0, Math.PI * 2);
        ctx.fill();
      }

      // Smile
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 7;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(headX, headY + 25, 40, 0.2 * Math.PI, 0.8 * Math.PI);
      ctx.stroke();

      // Ears
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.moveTo(headX - 90, headY - 80);
      ctx.lineTo(headX - 160, headY - 220);
      ctx.lineTo(headX - 40, headY - 120);
      ctx.closePath();
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(headX + 90, headY - 80);
      ctx.lineTo(headX + 160, headY - 220);
      ctx.lineTo(headX + 40, headY - 120);
      ctx.closePath();
      ctx.fill();

      // Live Viewfinder HUD text
      ctx.fillStyle = '#38bdf8';
      ctx.font = 'bold 22px monospace';
      ctx.fillText(`LIVE 60FPS • ISO 400 • F/2.8 • 1/200s • 4K STREAM`, 40, 50);
      ctx.fillStyle = '#a855f7';
      ctx.fillText(`${new Date().toLocaleTimeString()} • REAL-TIME FEED`, 40, 85);

      animId = requestAnimationFrame(drawSim);
    };

    animId = requestAnimationFrame(drawSim);
    return () => cancelAnimationFrame(animId);
  }, []);

  // Stop camera stream
  const stopLiveView = useCallback(() => {
    operatorMirrorRef.current?.setCamera(null, 'front');
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    handleUpdateState({ isLiveViewActive: false, countdownSeconds: null });
    setCameraError(null);
  }, [handleUpdateState]);

  // Start real webcam stream
  const startLiveView = useCallback(async () => {
    setCameraError(null);
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        startSimulatedFeed();
        handleUpdateState({ isLiveViewActive: true });
        return;
      }

      const constraints: MediaStreamConstraints = {
        video: cardState.cameraDeviceId
          ? { deviceId: { exact: cardState.cameraDeviceId }, width: { ideal: 1920 }, height: { ideal: 1080 } }
          : { width: { ideal: 1920 }, height: { ideal: 1080 }, facingMode: 'user' },
        audio: false
      };

      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      mediaStreamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      operatorMirrorRef.current?.setCamera(stream, 'front');
      setIsUsingSimulatedStream(false);
      handleUpdateState({ isLiveViewActive: true });
      updateDeviceList();
    } catch (err: any) {
      console.warn('Real camera not available or permission denied, using simulated stream:', err);
      startSimulatedFeed();
      handleUpdateState({ isLiveViewActive: true });
    }
  }, [cardState.cameraDeviceId, handleUpdateState, startSimulatedFeed, updateDeviceList]);

  // Toggle Live View on/off
  const handleToggleLiveView = () => {
    if (cardState.isLiveViewActive) {
      stopLiveView();
    } else {
      startLiveView();
    }
  };

  // Toggle Mirror Mode
  const handleToggleMirror = () => {
    handleUpdateState({ isMirrorMode: !cardState.isMirrorMode });
  };

  // Switch camera device
  const handleSelectDevice = (deviceId: string) => {
    handleUpdateState({ cameraDeviceId: deviceId });
    if (cardState.isLiveViewActive) {
      stopLiveView();
      setTimeout(startLiveView, 200);
    }
  };

  // Capture current live frame immediately
  const captureLiveFrame = useCallback(async () => {
    const hasReadyRealVideo = Boolean(
      !isUsingSimulatedStream &&
        videoRef.current &&
        videoRef.current.readyState >= 2 &&
        videoRef.current.videoWidth > 0 &&
        videoRef.current.videoHeight > 0
    );
    const hasReadySimCanvas = Boolean(isUsingSimulatedStream && simCanvasRef.current);
    const video = hasReadyRealVideo
      ? videoRef.current
      : hasReadySimCanvas
      ? simCanvasRef.current
      : null;

    // Trigger flash animation & audio
    playShutterSound();
    handleUpdateState({ isFlashing: true, countdownSeconds: null });
    broadcastDisplayMessage('FLASH');
    setTimeout(() => handleUpdateState({ isFlashing: false }), 250);

    // If the main screen camera isn't active (e.g. guest triggered snap from 2nd screen),
    // delegate frame capture to the 2nd screen's active camera instead of writing a blank frame!
    if (!video) {
      broadcastDisplayMessage('CAPTURE_FROM_GUEST');
      return;
    }

    const vWidth = hasReadyRealVideo
      ? (video as HTMLVideoElement).videoWidth
      : (video as HTMLCanvasElement).width || 1280;
    const vHeight = hasReadyRealVideo
      ? (video as HTMLVideoElement).videoHeight
      : (video as HTMLCanvasElement).height || 720;

    // Capture high-res frame (with virtual background composite if active)
    let dataUrl = '';
    const chroma = cardState.chromaKey;
    if (chroma?.enabled && chroma.mode !== 'off') {
      const customImg =
        chroma.backgroundId === 'custom' && chroma.customBackgroundUrl
          ? (() => {
              const im = new Image();
              im.src = chroma.customBackgroundUrl!;
              return im;
            })()
          : null;
      dataUrl = createCompositedSnapshot(video, chroma, vWidth, vHeight, cardState.isMirrorMode, customImg);
    } else {
      const snapCanvas = document.createElement('canvas');
      snapCanvas.width = vWidth;
      snapCanvas.height = vHeight;
      const sCtx = snapCanvas.getContext('2d');
      if (!sCtx) return;

      if (cardState.isMirrorMode) {
        sCtx.translate(vWidth, 0);
        sCtx.scale(-1, 1);
      }
      sCtx.drawImage(video, 0, 0, vWidth, vHeight);
      dataUrl = snapCanvas.toDataURL('image/png');
    }

    if (!dataUrl) return;

    const filename = `LIVE_${Date.now()}_${cardState.guestName.replace(/[^a-zA-Z0-9]/g, '_') || 'Guest'}.png`;
    const nextSequence = nextCardNumber(cardState.sequenceNumber);

    // 1. Display the captured frame immediately in memory before switching out of live view
    //    (prevents any blank flash or race with network upload/print!)
    await new Promise<void>((resolve) => {
      const img = new Image();
      img.onload = () => {
        setPhotoImage(img);
        setCardState((prev) => ({
          ...prev,
          photoUrl: dataUrl,
          photoFilename: filename,
          photoTransform: { zoom: 1.0, panX: 0, panY: 0, rotation: 0 },
          sequenceNumber: nextSequence,
          isLiveViewActive: false
        }));
        resolve();
      };
      img.onerror = () => resolve();
      img.src = dataUrl;
    });

    // 2. Persist captured photo to ./incoming_photos and update photoUrl to server URL for 2nd-screen sync
    try {
      const res = await fetch('/api/photos/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename, dataUrl })
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.photo?.url) {
          setCardState((prev) => ({
            ...prev,
            photoUrl: data.photo.url,
            photoFilename: data.photo.filename
          }));
        }
      }
    } catch {
      // Local in-memory dataUrl is already loaded and displayed cleanly
    }
  }, [cardState.guestName, cardState.isMirrorMode, cardState.sequenceNumber, cardState.chromaKey, handleUpdateState, isUsingSimulatedStream]);

  // Start Countdown (3, 2, 1, 0 -> FLASH!)
  const handleStartCountdown = useCallback((seconds = 3) => {
    if (countdownTimerRef.current) clearInterval(countdownTimerRef.current);
    if (countdownZeroTimeoutRef.current) clearTimeout(countdownZeroTimeoutRef.current);

    let currentSec = seconds;
    handleUpdateState({ countdownSeconds: currentSec });
    broadcastDisplayMessage('START_COUNTDOWN', { countdownSeconds: currentSec });
    playBeep(currentSec === 1 ? 1046.5 : 880, 0.15);

    countdownTimerRef.current = setInterval(() => {
      currentSec -= 1;
      if (currentSec > 0) {
        handleUpdateState({ countdownSeconds: currentSec });
        broadcastDisplayMessage('START_COUNTDOWN', { countdownSeconds: currentSec });
        playBeep(currentSec === 1 ? 1046.5 : 880, 0.16);
      } else {
        clearInterval(countdownTimerRef.current);
        countdownTimerRef.current = null;

        // Show impactful '0' burst briefly before shutter flash & capture
        handleUpdateState({ countdownSeconds: 0 });
        broadcastDisplayMessage('START_COUNTDOWN', { countdownSeconds: 0 });
        playBeep(1318.5, 0.24);

        countdownZeroTimeoutRef.current = setTimeout(() => {
          countdownZeroTimeoutRef.current = null;
          captureLiveFrame();
        }, 420);
      }
    }, 1000);
  }, [captureLiveFrame, handleUpdateState]);

  const operatorGestureState = useGestureCapture({
    enabled: gestureCaptureEnabled && cardState.isLiveViewActive,
    active:
      gestureCaptureEnabled &&
      cardState.isLiveViewActive &&
      cardState.countdownSeconds === null &&
      !cardState.isFlashing &&
      !isUsingSimulatedStream,
    getVideoElement: () => videoRef.current,
    onTrigger: () => {
      playBeep(988, 0.14);
      handleStartCountdown(3);
    }
  });

  // Apply AI background removal to currently loaded or imported photo
  const handleApplyPhotoBackgroundRemoval = useCallback(async () => {
    if (!photoImage || !cardState.photoUrl) return;
    setIsRemovingPhotoBg(true);
    try {
      const chroma = cardState.chromaKey || DEFAULT_CHROMA_KEY_CONFIG;
      const customImg = chroma.backgroundId === 'custom' && chroma.customBackgroundUrl
        ? (() => {
            const im = new Image();
            im.src = chroma.customBackgroundUrl!;
            return im;
          })()
        : null;

      const newPhotoDataUrl = await removeBackgroundFromStaticImage(
        photoImage,
        { ...chroma, enabled: true },
        customImg
      );

      if (newPhotoDataUrl) {
        const filename = `AI_BG_${Date.now()}_${cardState.guestName.replace(/[^a-zA-Z0-9]/g, '_') || 'Guest'}.png`;
        try {
          const res = await fetch('/api/photos/upload', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ filename, dataUrl: newPhotoDataUrl })
          });
          if (res.ok) {
            const data = await res.json();
            if (data.photo) {
              loadImage(data.photo.url, data.photo.filename);
            }
          }
        } catch {
          loadImage(newPhotoDataUrl, filename);
        }
      }
    } catch (err) {
      console.warn('Background removal error:', err);
    } finally {
      setIsRemovingPhotoBg(false);
    }
  }, [photoImage, cardState.photoUrl, cardState.chromaKey, cardState.guestName, loadImage]);

  // Trigger Save to ./rendered_cards/
  const handleSaveCard = useCallback(async () => {
    setIsSaving(true);
    try {
      // Render a fresh, clean 300 DPI master canvas directly from latest photoImage & cardState
      const exportCanvas = document.createElement('canvas');
      exportCanvas.width = CARD_WIDTH_PX;
      exportCanvas.height = CARD_HEIGHT_PX;
      const exportCtx = exportCanvas.getContext('2d');
      let dataUrl: string;

      const hasStaticPhoto = Boolean(photoImage && photoImage.complete && photoImage.naturalWidth > 0);
      const videoEl = isUsingSimulatedStream ? simCanvasRef.current : videoRef.current;

      if (exportCtx) {
        renderCardToCanvas(
          exportCtx,
          {
            ...cardState,
            isLiveViewActive: !hasStaticPhoto && cardState.isLiveViewActive,
            countdownSeconds: null,
            isFlashing: false
          },
          currentTemplate,
          photoImage,
          hasStaticPhoto ? null : videoEl,
          { hideLiveHud: true }
        );
        dataUrl = exportCanvas.toDataURL('image/png');
      } else if (renderCanvasRef.current) {
        dataUrl = renderCanvasRef.current.toDataURL('image/png');
      } else {
        return;
      }

      const filename = generateCardFilename(cardState.guestName);
      const activeQuote =
        cardState.customAttackDescription !== undefined
          ? cardState.customAttackDescription
          : currentTemplate.presetAttacks[cardState.selectedAttackIndex]?.description || '';

      // Capture unframed source photo if photoUrl is a data URL or live video/canvas frame
      let sourcePhotoDataUrl: string | undefined;
      if (typeof cardState.photoUrl === 'string' && cardState.photoUrl.startsWith('data:image/')) {
        sourcePhotoDataUrl = cardState.photoUrl;
      } else if (!hasStaticPhoto && videoEl) {
        const vw = videoEl instanceof HTMLVideoElement ? videoEl.videoWidth : videoEl.width;
        const vh = videoEl instanceof HTMLVideoElement ? videoEl.videoHeight : videoEl.height;
        if (vw > 0 && vh > 0) {
          const snapCanvas = document.createElement('canvas');
          snapCanvas.width = vw;
          snapCanvas.height = vh;
          snapCanvas.getContext('2d')?.drawImage(videoEl, 0, 0);
          sourcePhotoDataUrl = snapCanvas.toDataURL('image/jpeg', 0.92);
        }
      }

      const editableCardSnapshot: CardState = {
        ...cardState,
        isLiveViewActive: false,
        countdownSeconds: null,
        isFlashing: false
      };

      const res = await fetch('/api/cards/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filename,
          dataUrl,
          guestName: cardState.guestName,
          templateId: cardState.templateId,
          sequenceNumber: cardState.sequenceNumber,
          quote: activeQuote,
          coupleNames: cardState.coupleNames,
          weddingDate: cardState.weddingDate,
          cardState: editableCardSnapshot,
          template: currentTemplate,
          sourcePhotoDataUrl
        })
      });

      if (res.ok) {
        const saveResult = await res.json().catch(() => null);
        if (saveResult?.nextSequenceNumber) {
          setCardState((prev) => ({ ...prev, sequenceNumber: saveResult.nextSequenceNumber }));
        }
        setSaveSuccessMsg(`Archived: ${filename}`);
        setTimeout(() => setSaveSuccessMsg(null), 4000);
        fetchRecentCards();

        // Broadcast card completion and phone QR code to secondary guest display
        fetch(`/api/qr/${encodeURIComponent(filename)}`)
          .then((r) => r.json())
          .then((qrData) => {
            broadcastDisplayMessage('CARD_COMPLETED', {
              renderedCard: {
                filename,
                filepath: `/rendered_cards/${encodeURIComponent(filename)}`,
                guestName: cardState.guestName,
                templateId: cardState.templateId,
                timestamp: Date.now()
              },
              qrDataUrl: qrData.qrDataUrl,
              downloadUrl: qrData.downloadUrl
            });
          })
          .catch(() => {
            broadcastDisplayMessage('CARD_COMPLETED', {
              renderedCard: {
                filename,
                filepath: `/rendered_cards/${encodeURIComponent(filename)}`,
                guestName: cardState.guestName,
                templateId: cardState.templateId,
                timestamp: Date.now()
              }
            });
          });
      }
    } catch (err) {
      console.error('Failed to save card:', err);
    } finally {
      setIsSaving(false);
    }
  }, [cardState, currentTemplate, photoImage, isUsingSimulatedStream, fetchRecentCards]);

  // Trigger Print (saves and opens print modal)
  const handleTriggerPrint = useCallback(() => {
    handleSaveCard();
    setIsPrintModalOpen(true);
  }, [handleSaveCard]);

  // Simulate DSLR Capture
  const handleSimulateCapture = async () => {
    setIsSimulating(true);
    try {
      const res = await fetch('/api/photos/simulate', { method: 'POST' });
      if (res.ok) {
        const data = await res.json();
        if (data.photo) {
          loadImage(data.photo.url, data.photo.filename);
          setCardState((prev) => ({ ...prev, sequenceNumber: nextCardNumber(prev.sequenceNumber) }));
        }
      }
    } catch (err) {
      console.error('Simulation error:', err);
    } finally {
      setIsSimulating(false);
    }
  };

  // Upload Photo File fallback
  const handleUploadFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = reader.result as string;
      try {
        const res = await fetch('/api/photos/upload', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ filename: file.name, dataUrl })
        });
        if (res.ok) {
          const data = await res.json();
          if (data.photo) {
            loadImage(data.photo.url, data.photo.filename);
          }
        }
      } catch (err) {
        console.error('Upload failed:', err);
      }
    };
    reader.readAsDataURL(file);
  };

  // Drag and Drop across entire window
  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(true);
  };

  const handleDragLeave = () => {
    setIsDragOver(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file && file.type.startsWith('image/')) {
      handleUploadFile(file);
    }
  };

  // Global Keyboard Shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const isInput =
        document.activeElement?.tagName === 'INPUT' ||
        document.activeElement?.tagName === 'SELECT' ||
        document.activeElement?.tagName === 'TEXTAREA';

      // Space to trigger countdown when live view is active
      if (e.code === 'Space' && !isInput && cardState.isLiveViewActive) {
        e.preventDefault();
        handleStartCountdown(3);
        return;
      }

      // 1-9 to switch templates (if not typing in text field)
      if (!isInput) {
        const digit = parseInt(e.key, 10);
        if (!isNaN(digit) && digit >= 1 && digit <= availableTemplates.length) {
          e.preventDefault();
          const targetTpl = availableTemplates[digit - 1];
          handleUpdateState({
            templateId: targetTpl.id,
            stage: targetTpl.defaultStage,
            hp: targetTpl.defaultHp,
            selectedAttackIndex: 0
          });
        } else if (e.key === 'r' || e.key === 'R') {
          e.preventDefault();
          handleResetCrop();
        } else if (e.key === 'v' || e.key === 'V') {
          e.preventDefault();
          handleToggleLiveView();
        } else if (e.key === 'm' || e.key === 'M') {
          e.preventDefault();
          handleToggleMirror();
        } else if (e.key === 'd' || e.key === 'D') {
          e.preventDefault();
          openSeparateGuestWindow();
        }
      }

      // Ctrl+P / Cmd+P print trigger
      if ((e.ctrlKey || e.metaKey) && (e.key === 'p' || e.key === 'P')) {
        e.preventDefault();
        handleTriggerPrint();
      }

      // Ctrl+S / Cmd+S save trigger
      if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'S')) {
        e.preventDefault();
        handleSaveCard();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [availableTemplates, cardState.isLiveViewActive, handleResetCrop, handleSaveCard, handleStartCountdown, handleToggleLiveView, handleToggleMirror, handleTriggerPrint, handleUpdateState]);

  // Clean up video stream & timers on unmount
  useEffect(() => {
    return () => {
      if (countdownTimerRef.current) clearInterval(countdownTimerRef.current);
      if (countdownZeroTimeoutRef.current) clearTimeout(countdownZeroTimeoutRef.current);
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  // Broadcast state changes to secondary guest display
  useEffect(() => {
    broadcastDisplayMessage('SYNC_STATE', {
      cardState,
      template: currentTemplate,
      templates: availableTemplates,
      photoUrl: cardState.photoUrl
    });
  }, [cardState, currentTemplate, availableTemplates]);

  // ---- Event logo -------------------------------------------------------------
  // The logo image is kept in this browser (localStorage) and re-uploaded to the server
  // each time the operator screen opens, so it survives server restarts (e.g. Render's
  // free plan, which forgets uploaded files). The card state only carries its URL.
  const uploadEventLogo = useCallback(async (dataUrl: string) => {
    try {
      const res = await fetch('/api/templates/upload-overlay', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dataUrl, filename: 'event_logo.png' })
      });
      const data = res.ok ? await res.json() : null;
      if (data?.url) {
        handleUpdateState({ eventLogoUrl: data.url });
        return;
      }
    } catch {}
    // Server unreachable: show it on this screen only
    handleUpdateState({ eventLogoUrl: dataUrl });
  }, [handleUpdateState]);

  useEffect(() => {
    let stored: string | null = null;
    try {
      stored = localStorage.getItem(EVENT_LOGO_STORAGE_KEY);
    } catch {}
    if (stored) uploadEventLogo(stored);
  }, [uploadEventLogo]);

  const handleEventLogoFile = useCallback(async (file: File) => {
    const dataUrl = await logoFileToDataUrl(file);
    if (!dataUrl) return;
    try {
      localStorage.setItem(EVENT_LOGO_STORAGE_KEY, dataUrl);
    } catch {}
    handleUpdateState({ showEventLogo: true });
    await uploadEventLogo(dataUrl);
  }, [handleUpdateState, uploadEventLogo]);

  const handleRemoveEventLogo = useCallback(() => {
    try {
      localStorage.removeItem(EVENT_LOGO_STORAGE_KEY);
    } catch {}
    handleUpdateState({ eventLogoUrl: null });
  }, [handleUpdateState]);

  const handleBoosterArtworkFile = useCallback(async (file: File) => {
    if (!file.type.startsWith('image/')) return;
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = reject; reader.readAsDataURL(file);
    });
    const image = new Image();
    image.onload = async () => {
      const scale = Math.min(1, 1200 / Math.max(image.width, image.height));
      const canvas = document.createElement('canvas'); canvas.width = Math.round(image.width * scale); canvas.height = Math.round(image.height * scale);
      canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height);
      const compact = canvas.toDataURL('image/jpeg', 0.88);
      try {
        const res = await fetch('/api/templates/upload-overlay', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dataUrl: compact, filename: 'booster_pack.jpg' }) });
        const data = res.ok ? await res.json() : null;
        handleUpdateState({ boosterPackArtworkUrl: data?.url || compact });
      } catch {
        handleUpdateState({ boosterPackArtworkUrl: compact });
      }
    };
    image.src = dataUrl;
  }, [handleUpdateState]);

  const handleCardBackFile = useCallback(async (file: File) => {
    if (!file.type.startsWith('image/')) return;
    const dataUrl = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = reject; reader.readAsDataURL(file); });
    const image = new Image();
    image.onload = async () => {
      const scale = Math.min(1, 1800 / Math.max(image.width, image.height));
      const canvas = document.createElement('canvas'); canvas.width = Math.round(image.width * scale); canvas.height = Math.round(image.height * scale);
      canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height);
      try {
        const res = await fetch('/api/templates/upload-overlay', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dataUrl: canvas.toDataURL('image/jpeg', 0.92), filename: 'card_back.jpg' }) });
        const data = res.ok ? await res.json() : null;
        if (data?.url) handleUpdateState({ cardBackArtworkUrl: data.url });
      } catch {}
    };
    image.src = dataUrl;
  }, [handleUpdateState]);

  const handleClearPhoto = useCallback(() => {
    setPhotoImage(null);
    setCardState((prev) => {
      if (prev.photoFilename) {
        dismissedPhotoFilenamesRef.current.add(prev.photoFilename);
      }
      return {
        ...prev,
        photoUrl: null,
        photoFilename: null,
        photoTransform: { zoom: 1.0, panX: 0, panY: 0, rotation: 0 }
      };
    });
  }, []);

  const handleClearTestPhotos = useCallback(async () => {
    const response = await fetch('/api/photos/testing', { method: 'DELETE' });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || 'Could not clear incoming test images.');
    setTotalPhotosCount(0);
    handleClearPhoto();
    return Number(result.cleared) || 0;
  }, [handleClearPhoto]);

  // Latest values for the sync listener below, so it can stay subscribed once
  // instead of reconnecting on every state change.
  const syncRefs = useRef({
    cardState,
    currentTemplate,
    availableTemplates,
    handleStartCountdown,
    captureLiveFrame,
    handleSelectTemplate,
    handleUpdateState,
    handleClearPhoto,
    handleSaveCard,
    loadImage
  });
  syncRefs.current = {
    cardState,
    currentTemplate,
    availableTemplates,
    handleStartCountdown,
    captureLiveFrame,
    handleSelectTemplate,
    handleUpdateState,
    handleClearPhoto,
    handleSaveCard,
    loadImage
  };

  // Stream operator Live View camera (Mac webcam / DSLR) to any mirror 2nd screen (?camera=off)
  useEffect(() => {
    const mirror = new CameraMirror({
      onRemoteStream: () => {},
      onBackupFrame: () => {},
      onStatus: () => {},
      getLocalVideo: () => videoRef.current
    });
    operatorMirrorRef.current = mirror;
    return () => {
      mirror.dispose();
      operatorMirrorRef.current = null;
    };
  }, []);

  // Subscribe once to messages from the guest screen
  useEffect(() => {
    const unsubscribe = subscribeDisplaySync((msg) => {
      if (operatorMirrorRef.current?.handleMessage(msg)) return;
      const r = syncRefs.current;
      if (msg.type === 'PING') {
        // A guest screen just opened: answer and send the current card straight away
        setIsGuestScreenConnected(true);
        broadcastDisplayMessage('PONG');
        broadcastDisplayMessage('SYNC_STATE', {
          cardState: r.cardState,
          template: r.currentTemplate,
          templates: r.availableTemplates,
          photoUrl: r.cardState.photoUrl
        });
      } else if (msg.type === 'PONG') {
        setIsGuestScreenConnected(true);
      } else if (msg.type === 'GUEST_TRIGGER_SNAP') {
        const secs = msg.payload?.countdownSeconds;
        if (secs === 0) {
          r.captureLiveFrame();
        } else {
          r.handleStartCountdown(typeof secs === 'number' && secs > 0 ? secs : 3);
        }
      } else if (msg.type === 'GUEST_SELECT_TEMPLATE') {
        const targetId = msg.payload?.templateId || msg.payload?.template?.id;
        if (targetId) r.handleSelectTemplate(targetId);
      } else if (msg.type === 'GUEST_UPDATE_CARD' && msg.payload?.cardPatch) {
        r.handleUpdateState(msg.payload.cardPatch);
      } else if (msg.type === 'GUEST_RETAKE_PHOTO') {
        r.handleClearPhoto();
      } else if (msg.type === 'GUEST_KEEP_PHOTO') {
        r.handleSaveCard();
      } else if (msg.type === 'GUEST_PHOTO_CAPTURED' && msg.payload?.photoUrl) {
        r.loadImage(msg.payload.photoUrl, msg.payload.filename || undefined);
      }
    });

    // Check if a guest screen is already open
    broadcastDisplayMessage('PING');

    return () => unsubscribe();
  }, []);

  const handleTriggerPiP = useCallback(async () => {
    try {
      if (videoRef.current && (videoRef.current as any).requestPictureInPicture) {
        if (document.pictureInPictureElement) {
          await document.exitPictureInPicture();
        } else {
          await (videoRef.current as any).requestPictureInPicture();
        }
      }
    } catch (err) {
      console.warn('PiP could not be opened:', err);
    }
  }, []);

  return (
    <div
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className="min-h-screen bg-zinc-950 text-zinc-100 flex flex-col font-sans selection:bg-amber-500 selection:text-black operator-ui"
    >
      {/* Live view video (kept in-viewport at tiny opacity so Safari decodes frames) */}
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        className="fixed left-0 top-0 w-[2px] h-[2px] opacity-[0.001] pointer-events-none"
      />
      <canvas
        ref={simCanvasRef}
        width={1280}
        height={720}
        className="hidden"
      />

      {/* Top Navigation Bar */}
      <HotfolderStatus
        totalPhotosCount={totalPhotosCount}
        autoLoad={autoLoad}
        onToggleAutoLoad={setAutoLoad}
        onSimulateCapture={handleSimulateCapture}
        onUploadFile={handleUploadFile}
        onOpenGuide={() => setIsGuideModalOpen(true)}
        onOpenTemplateStudio={() => setIsTemplateModalOpen(true)}
        onOpenPrintLayoutStudio={() => setIsPrintLayoutModalOpen(true)}
        printQueueWaitingCount={waitingPrintCopies}
        onOpenGuestDisplayModal={() => setIsGuestDisplayModalOpen(true)}
        isGuestScreenConnected={isGuestScreenConnected}
        isSimulating={isSimulating}
        onOpenSessionSummary={() => setIsSessionSummaryOpen(true)}
        onClearTestPhotos={handleClearTestPhotos}
      />

      {/* Main Studio Workspace */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-6 py-6 md:py-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left Stage: 300 DPI Card Preview + Camera Capture */}
        <section className="lg:col-span-7 flex flex-col items-center justify-center gap-5">
          <CardCanvas
            cardState={cardState}
            template={currentTemplate}
            photoImage={photoImage}
            videoElement={isUsingSimulatedStream ? simCanvasRef.current : videoRef.current}
            onUpdateTransform={handleUpdateTransform}
            onResetCrop={handleResetCrop}
            renderCanvasRef={renderCanvasRef}
          />

          <LiveViewControls
            isLiveViewActive={cardState.isLiveViewActive}
            isMirrorMode={cardState.isMirrorMode}
            countdownSeconds={cardState.countdownSeconds}
            videoDevices={videoDevices}
            selectedDeviceId={cardState.cameraDeviceId}
            onToggleLiveView={handleToggleLiveView}
            onToggleMirror={handleToggleMirror}
            onSelectDevice={handleSelectDevice}
            onStartCountdown={handleStartCountdown}
            onInstantCapture={captureLiveFrame}
            cameraError={cameraError}
            gestureCaptureEnabled={gestureCaptureEnabled}
            onToggleGestureCapture={handleToggleGestureCapture}
            gestureState={operatorGestureState}
          />
        </section>

        {/* Right Inspector: Card Details, 2nd Screen Banner & Photo Framing */}
        <section className="lg:col-span-5">
          <OperatorPanel
            cardState={cardState}
            templates={availableTemplates}
            currentTemplate={currentTemplate}
            onUpdateState={handleUpdateState}
            onUpdateTransform={handleUpdateTransform}
            onResetCrop={handleResetCrop}
            onTriggerPrint={handleTriggerPrint}
            onTriggerSave={handleSaveCard}
            isSaving={isSaving}
            saveSuccessMsg={saveSuccessMsg}
            onOpenTemplateStudio={() => setIsTemplateModalOpen(true)}
            onDeleteTemplate={handleDeleteTemplate}
            onRestoreTemplates={handleRestoreTemplates}
            onRemovePhotoBackground={handleApplyPhotoBackgroundRemoval}
            onUploadEventLogo={handleEventLogoFile}
            onUploadBoosterArtwork={handleBoosterArtworkFile}
            onUploadCardBack={handleCardBackFile}
            onRemoveEventLogo={handleRemoveEventLogo}
            isRemovingPhotoBg={isRemovingPhotoBg}
            backdropSlot={
              <ChromaKeyControls
                config={cardState.chromaKey}
                onChange={(newConfig) => handleUpdateState({ chromaKey: newConfig })}
                videoElement={isUsingSimulatedStream ? simCanvasRef.current : videoRef.current}
                isMirrorMode={cardState.isMirrorMode}
                hasPhoto={Boolean(photoImage && cardState.photoUrl)}
                onApplyPhotoBackgroundRemoval={handleApplyPhotoBackgroundRemoval}
                isProcessingPhotoBg={isRemovingPhotoBg}
              />
            }
          />
        </section>
      </main>

      {/* Bottom Strip: Recent Prints */}
      <footer className="w-full max-w-[1440px] mx-auto px-6 pb-8">
        <RecentGallery
          cards={recentCards}
          onSelectCard={(card) => {
            loadImage(card.dataUrl || `/rendered_cards/${encodeURIComponent(card.filename)}`, card.filename);
            handleUpdateState({
              guestName: card.guestName,
              templateId: (card.templateId as any) || 'supporter'
            });
          }}
          onShowQrOnDisplay={(card, qrDataUrl, downloadUrl) => {
            broadcastDisplayMessage('SHOW_QR_ON_DISPLAY', {
              renderedCard: card,
              qrDataUrl,
              downloadUrl
            });
          }}
          onRefresh={fetchRecentCards}
        />
      </footer>

      {/* Modals */}
      <PrintModal
        isOpen={isPrintModalOpen}
        onClose={() => setIsPrintModalOpen(false)}
        cardCanvas={renderCanvasRef.current}
        cardState={cardState}
        template={currentTemplate}
        photoImage={photoImage}
        videoElement={isUsingSimulatedStream ? simCanvasRef.current : videoRef.current}
      />

      <PrintLayoutModal
        isOpen={isPrintLayoutModalOpen}
        onClose={() => setIsPrintLayoutModalOpen(false)}
        recentCards={recentCards}
        onRefreshCards={fetchRecentCards}
        queueEntries={printQueue}
        cardBackArtworkUrl={cardState.cardBackArtworkUrl}
        printQueuePaused={printQueuePaused}
        onPrintQueuePausedChange={setPrintQueuePaused}
        onRefreshQueue={fetchPrintQueue}
      />

      <SessionSummaryModal isOpen={isSessionSummaryOpen} onClose={() => setIsSessionSummaryOpen(false)} summary={sessionSummary} />

      <SetupGuideModal
        isOpen={isGuideModalOpen}
        onClose={() => setIsGuideModalOpen(false)}
      />

      <TemplateUploadModal
        isOpen={isTemplateModalOpen}
        onClose={() => setIsTemplateModalOpen(false)}
        onSaveTemplate={handleSaveTemplate}
        existingTemplates={availableTemplates}
        onDeleteTemplate={handleDeleteTemplate}
        onRestoreTemplates={handleRestoreTemplates}
        currentTemplateId={cardState.templateId}
        onSelectTemplate={(id) => {
          handleSelectTemplate(id);
          setIsTemplateModalOpen(false);
        }}
      />

      <GuestDisplayModal
        isOpen={isGuestDisplayModalOpen}
        onClose={() => setIsGuestDisplayModalOpen(false)}
        isGuestScreenConnected={isGuestScreenConnected}
        onTriggerPiP={handleTriggerPiP}
        hasPiPSupport={typeof document !== 'undefined' && 'pictureInPictureEnabled' in document}
      />

      {/* Global Drag & Drop Overlay */}
      {isDragOver && (
        <div className="fixed inset-0 z-50 bg-amber-500/20 backdrop-blur-sm border-4 border-dashed border-amber-400 flex items-center justify-center pointer-events-none">
          <div className="bg-zinc-900 border border-amber-400 px-8 py-5 rounded-2xl shadow-2xl text-center space-y-2">
            <span className="text-3xl">📸</span>
            <p className="text-lg font-black text-amber-400">
              DROP PHOTO TO LOAD INTO TCG CARD
            </p>
            <p className="text-xs text-zinc-400 font-mono">
              Auto-saves to ./incoming_photos
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import templateConfigData from '../config/templates.json';
import { CardState, CardTemplateConfig, PokemonEnergyType, RenderedCardRecord } from '../types/card';
import { renderCardToCanvas, BASIC_SV_ENERGY_PROFILES } from '../utils/canvasRenderer';
import { CARD_WIDTH_PX, CARD_HEIGHT_PX, CARD_CORNER_RADIUS_CSS } from '../utils/cardLogic';
import { subscribeDisplaySync, broadcastDisplayMessage } from '../utils/displaySync';
import { CameraMirror, MirrorStatus } from '../utils/cameraMirror';
import { PokemonEnvironmentBackground } from './PokemonEnvironment';
import { PokemonArenaBackground } from './PokemonArenaBackground';
import { SkyMeadowBackground } from './SkyMeadowBackground';
import { DynamicWeatherSystem, WeatherMode } from './DynamicWeatherSystem';
import { BoosterPackModal } from './BoosterPackModal';
import { VIRTUAL_BACKGROUNDS } from '../config/virtualBackgrounds';
import { createCompositedSnapshot } from '../utils/chromaKeyEngine';
import {
  Camera,
  Maximize2,
  Minimize2,
  Volume2,
  VolumeX,
  Radio,
  Image as ImageIcon,
  Palette,
  CloudSun,
  SwitchCamera,
  CameraOff,
  Layers,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  Check,
  Lock,
  Unlock,
  Pencil,
  RotateCcw,
  Timer,
  X,
  ArrowRight,
  ArrowLeft,
  Sparkles,
  BookOpen,
  Shuffle
} from 'lucide-react';

type BgTheme = 'sky_meadow' | '8bit_overworld' | 'arena';

/** Which camera this screen uses. "off" = mirror only: no camera, never takes photos. */
type CameraMode = 'front' | 'back' | 'off';
const CAMERA_MODES: CameraMode[] = ['front', 'back', 'off'];
const CAMERA_MODE_LABELS: Record<CameraMode, string> = { front: 'FRONT', back: 'BACK', off: 'CAM OFF' };
type WizardStep = 'welcome' | 'layout' | 'customize' | 'capture' | 'done' | 'off';

function initialWizardStep(): WizardStep {
  if (typeof window === 'undefined') return 'welcome';
  const fromUrl = new URLSearchParams(window.location.search).get('guide');
  if (fromUrl === 'false' || fromUrl === '0' || fromUrl === 'off') return 'off';
  return 'welcome';
}

const CAMERA_MODE_KEY = 'pokebooth_display_camera';
const CAMERA_DEVICE_KEY = 'pokebooth_display_camera_device_id';

const WEDDING_QUICK_QUOTES: Array<{ label: string; text: string }> = [
  { label: 'Team Bride', text: 'Team Bride! Ready to celebrate love all night long.' },
  { label: 'Team Groom', text: 'Team Groom! Here for the vows, the vibes, and the open bar.' },
  { label: 'Best Night!', text: 'Best wedding ever! Wishing the newlyweds a lifetime of adventures.' },
  { label: 'Happy Tears', text: 'Certified happy cryer. Tissue count: super effective!' },
  { label: 'Dance Floor', text: 'Catch me on the dance floor until the very last song!' },
  { label: 'Open Bar', text: 'Open Bar Champion. Raise a glass to the happy couple!' },
  { label: 'Forever Love', text: 'May your love story evolve stronger every single day.' },
  { label: 'VIP Guest', text: 'Official Wedding VIP — witnessing the ultimate critical hit of love!' }
];

const IDLE_WARN_MS = 50_000;
const IDLE_RESET_COUNTDOWN_S = 10;
const KIOSK_MODE_KEY = 'pokebooth_display_kiosk';
const TIMER_KEY = 'pokebooth_display_timer';
const TIMER_OPTIONS = [3, 5, 0] as const;
type TimerOption = (typeof TIMER_OPTIONS)[number];

function initialCameraMode(): CameraMode {
  if (typeof window === 'undefined') return 'front';
  const fromUrl = new URLSearchParams(window.location.search).get('camera');
  if (fromUrl === 'front' || fromUrl === 'back' || fromUrl === 'off') return fromUrl;
  // Remote plain-HTTP displays (e.g. http://192.168.x.x:3000/display on an iPad) cannot
  // open a local camera, so default straight to Mirror Mode ('off') with no error banner.
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    return 'off';
  }
  try {
    const saved = localStorage.getItem(CAMERA_MODE_KEY);
    if (saved === 'front' || saved === 'back' || saved === 'off') return saved;
  } catch {}
  return 'front';
}

function initialKioskMode(): boolean {
  if (typeof window === 'undefined') return false;
  const fromUrl = new URLSearchParams(window.location.search).get('kiosk');
  if (fromUrl === 'true' || fromUrl === '1') return true;
  if (fromUrl === 'false' || fromUrl === '0') return false;
  try {
    return localStorage.getItem(KIOSK_MODE_KEY) === 'true';
  } catch {}
  return false;
}

function initialTimerSeconds(): TimerOption {
  if (typeof window === 'undefined') return 3;
  try {
    const raw = localStorage.getItem(TIMER_KEY);
    if (raw === null) return 3;
    const saved = Number(raw);
    if (saved === 0 || saved === 3 || saved === 5) return saved;
  } catch {}
  return 3;
}
const BG_THEMES: BgTheme[] = ['sky_meadow', '8bit_overworld', 'arena'];
const BG_THEME_LABELS: Record<BgTheme, string> = { sky_meadow: 'SKY', '8bit_overworld': '8-BIT', arena: 'ARENA' };

const defaultTemplates = templateConfigData.templates as CardTemplateConfig[];

/* Audio feedback synthesizers */
function playTone(freq = 880, duration = 0.12) {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, ctx.currentTime);
    gain.gain.setValueAtTime(0.25, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + duration);
  } catch {}
}

function playShutter() {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const bufferSize = Math.floor(ctx.sampleRate * 0.08);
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

function playVictoryFanfare() {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const notes = [
      { f: 523.25, d: 0.12, t: 0 },
      { f: 659.25, d: 0.12, t: 0.12 },
      { f: 783.99, d: 0.12, t: 0.24 },
      { f: 1046.50, d: 0.45, t: 0.36 }
    ];
    notes.forEach(({ f, d, t }) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, ctx.currentTime + t);
      gain.gain.setValueAtTime(0.25, ctx.currentTime + t);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + t + d);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + t);
      osc.stop(ctx.currentTime + t + d);
    });
  } catch {}
}

/* Scalable Vector Pokéball Emblem */
const PokeballEmblem: React.FC<{ className?: string }> = ({ className = 'w-7 h-7 sm:w-9 sm:h-9' }) => (
  <svg
    viewBox="0 0 32 32"
    className={`shrink-0 ${className}`}
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
  >
    {/* Outer boundary */}
    <circle cx="16" cy="16" r="14.5" stroke="#ffcb05" strokeWidth="2" fill="#0f172a" />
    {/* Top red hemisphere */}
    <path d="M 2 16 A 14 14 0 0 1 30 16 Z" fill="#ef4444" />
    {/* Bottom white hemisphere */}
    <path d="M 2 16 A 14 14 0 0 0 30 16 Z" fill="#f8fafc" />
    {/* Equator dividing strip */}
    <rect x="1.5" y="14.5" width="29" height="3" fill="#0f172a" />
    {/* Center button */}
    <circle cx="16" cy="16" r="5" fill="#0f172a" stroke="#ffcb05" strokeWidth="1.5" />
    <circle cx="16" cy="16" r="2.5" fill="#ffffff" />
  </svg>
);

export const GuestDisplayScreen: React.FC = () => {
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
    weddingDate: (typeof window !== 'undefined' && localStorage.getItem('pokebooth_wedding_date')) || '11.05.2026',
    coupleNames: (typeof window !== 'undefined' && localStorage.getItem('pokebooth_couple_names')) || 'Sarah & David Wedding',
    illusLine: (typeof window !== 'undefined' ? localStorage.getItem('pokebooth_illus_line') : null) ?? 'Illus. PokéBooth',
    footerDate: '',
    photoUrl: null,
    photoFilename: null,
    photoTransform: { zoom: 1.0, panX: 0, panY: 0, rotation: 0 },
    showCornerGuides: false,
    printMode: 'single_4x6',
    isLiveViewActive: true,
    isMirrorMode: true,
    countdownSeconds: null,
    isFlashing: false,
    cameraDeviceId: null
  });

  const [availableTemplates, setAvailableTemplates] = useState<CardTemplateConfig[]>(defaultTemplates);
  const availableTemplatesRef = useRef<CardTemplateConfig[]>(defaultTemplates);
  availableTemplatesRef.current = availableTemplates;
  const [currentTemplate, setCurrentTemplate] = useState<CardTemplateConfig>(defaultTemplates[0]);
  const [isLayoutPickerOpen, setIsLayoutPickerOpen] = useState<boolean>(false);
  const [isCustomizeOpen, setIsCustomizeOpen] = useState<boolean>(false);
  const [isPackModalOpen, setIsPackModalOpen] = useState<boolean>(false);
  const [isLayoutLockedByPack, setIsLayoutLockedByPack] = useState<boolean>(false);
  const [wizardStep, setWizardStep] = useState<WizardStep>(initialWizardStep);
  const wizardStepRef = useRef<WizardStep>(wizardStep);
  wizardStepRef.current = wizardStep;
  const [isKioskMode, setIsKioskMode] = useState<boolean>(initialKioskMode);
  const [timerSeconds, setTimerSeconds] = useState<TimerOption>(initialTimerSeconds);
  const timerSecondsRef = useRef<TimerOption>(timerSeconds);
  timerSecondsRef.current = timerSeconds;
  const [isSavingCard, setIsSavingCard] = useState<boolean>(false);
  const [savedPhotoUrl, setSavedPhotoUrl] = useState<string | null>(null);
  const [idleSecondsLeft, setIdleSecondsLeft] = useState<number | null>(null);
  const lastInteractionAtRef = useRef<number>(Date.now());
  const layoutPickerRef = useRef<HTMLDivElement | null>(null);
  const unlockTapCountRef = useRef<number>(0);
  const unlockTapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saveCardTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const captureGenRef = useRef<number>(0);
  const dismissedPhotoUrlRef = useRef<string | null>(null);
  const touchStartXRef = useRef<number | null>(null);
  const [photoImage, setPhotoImage] = useState<HTMLImageElement | null>(null);
  const [completedCard, setCompletedCard] = useState<{
    record: RenderedCardRecord;
    qrDataUrl?: string;
    downloadUrl?: string;
  } | null>(null);
  const [wifiQrInfo, setWifiQrInfo] = useState<{ ssid: string; wifiQrDataUrl: string } | null>(null);

  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [isSynced, setIsSynced] = useState<boolean>(false);
  const [showControls, setShowControls] = useState<boolean>(true);
  // Guest camera: why it isn't running (shown on screen), and a counter to retry it
  const [cameraStatus, setCameraStatus] = useState<{ state: 'starting' | 'ready' | 'error' | 'off'; message?: string }>({ state: 'starting' });
  const [cameraMode, setCameraMode] = useState<CameraMode>(initialCameraMode);
  const cameraModeRef = useRef<CameraMode>(cameraMode);
  cameraModeRef.current = cameraMode;
  const [selectedCameraDeviceId, setSelectedCameraDeviceId] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      return localStorage.getItem(CAMERA_DEVICE_KEY) || null;
    } catch {
      return null;
    }
  });
  const [availableVideoDevices, setAvailableVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [isCameraMenuOpen, setIsCameraMenuOpen] = useState<boolean>(false);
  const cameraMenuRef = useRef<HTMLDivElement | null>(null);
  const [cameraAttempt, setCameraAttempt] = useState(0);
  const [captureNotice, setCaptureNotice] = useState<string | null>(null);
  const [bgTheme, setBgTheme] = useState<BgTheme>('sky_meadow');
  const [weatherMode, setWeatherMode] = useState<WeatherMode>('petals');
  const [isPortrait, setIsPortrait] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      return window.innerHeight > window.innerWidth;
    }
    return false;
  });

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const celebrationTimeoutRef = useRef<any>(null);
  // Clears a countdown that stops getting ticks (e.g. a late message from a second operator screen)
  const countdownWatchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [cardDisplaySize, setCardDisplaySize] = useState<{ width: number; height: number }>({
    width: 520,
    height: 728
  });

  // Dynamically compute exact card dimensions scaled proportionately for portrait or landscape displays
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const updateDimensions = () => {
      const rect = container.getBoundingClientRect();
      if (!rect.width || !rect.height) return;

      const isPortraitNow = rect.height > rect.width;
      setIsPortrait(isPortraitNow);

      const isExtraLarge = rect.width >= 1800 || rect.height >= 1100;
      const isLarge = rect.width >= 1280 || rect.height >= 800;

      // In portrait orientation (totem, vertical TV, rotated monitor), reserve
      // top headroom for the GBA scenic panorama (Dojo, Snorlax, Pond) and
      // bottom headroom for the training area and shutter button.
      const padX = isPortraitNow
        ? (isExtraLarge ? 56 : (isLarge ? 40 : 28))
        : (isExtraLarge ? 120 : (isLarge ? 80 : 40));

      const padY = isPortraitNow
        ? (isExtraLarge ? 80 : (isLarge ? 60 : 40))
        : (isExtraLarge ? 60 : (isLarge ? 44 : 24));

      const availW = Math.max(240, rect.width - padX);
      const availH = Math.max(300, rect.height - padY);

      const targetRatio = CARD_WIDTH_PX / CARD_HEIGHT_PX; // real 63 x 88 mm card aspect ratio
      let w = availW;
      let h = w / targetRatio;

      if (h > availH) {
        h = availH;
        w = h * targetRatio;
      }

      setCardDisplaySize({
        width: Math.floor(w),
        height: Math.floor(h)
      });
    };

    updateDimensions();
    const ro = new ResizeObserver(updateDimensions);
    ro.observe(container);
    window.addEventListener('resize', updateDimensions);

    return () => {
      ro.disconnect();
      window.removeEventListener('resize', updateDimensions);
    };
  }, []);

  // Controls stay visible at all times (no auto-hide when the cursor is idle)
  const handleMouseMove = useCallback(() => {
    setShowControls(true);
  }, []);

  // Fullscreen toggle
  const toggleFullscreen = useCallback(() => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
      setIsFullscreen(true);
    } else {
      document.exitFullscreen().catch(() => {});
      setIsFullscreen(false);
    }
  }, []);

  // Fullscreen change listener
  useEffect(() => {
    const handleFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, []);

  const toggleKioskMode = useCallback((next?: boolean) => {
    setIsKioskMode((prev) => {
      const value = typeof next === 'boolean' ? next : !prev;
      try {
        localStorage.setItem(KIOSK_MODE_KEY, String(value));
      } catch {}
      return value;
    });
  }, []);

  const cycleTimerSeconds = useCallback(() => {
    setTimerSeconds((prev) => {
      const next = TIMER_OPTIONS[(TIMER_OPTIONS.indexOf(prev) + 1) % TIMER_OPTIONS.length];
      timerSecondsRef.current = next;
      try {
        localStorage.setItem(TIMER_KEY, String(next));
      } catch {}
      return next;
    });
  }, []);

  const triggerSnap = useCallback(() => {
    setIsLayoutPickerOpen(false);
    setIsCustomizeOpen(false);
    broadcastDisplayMessage('GUEST_TRIGGER_SNAP', {
      countdownSeconds: timerSecondsRef.current
    });
  }, []);

  // Triple-tap the Pokéball emblem to unlock Kiosk Mode
  const handlePokeballTap = useCallback(() => {
    if (!isKioskMode) return;
    unlockTapCountRef.current += 1;
    if (unlockTapTimerRef.current) clearTimeout(unlockTapTimerRef.current);
    if (unlockTapCountRef.current >= 3) {
      unlockTapCountRef.current = 0;
      toggleKioskMode(false);
      if (soundEnabled) playTone(880, 0.1);
    } else {
      unlockTapTimerRef.current = setTimeout(() => {
        unlockTapCountRef.current = 0;
      }, 1200);
    }
  }, [isKioskMode, soundEnabled, toggleKioskMode]);

  // Keyboard shortcut listener for F (fullscreen), Space (trigger snapshot), Shift+K (kiosk lock) & Escape
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsLayoutPickerOpen(false);
        setIsCustomizeOpen(false);
        setIsCameraMenuOpen(false);
        return;
      }

      const activeTag = document.activeElement?.tagName;
      if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT') {
        return;
      }

      if (e.shiftKey && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault();
        toggleKioskMode();
      } else if (wizardStepRef.current === 'layout' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        e.preventDefault();
        const list = availableTemplatesRef.current;
        if (list.length > 1) {
          const curIdx = Math.max(0, list.findIndex((t) => t.id === currentTemplateRef.current.id));
          const delta = e.key === 'ArrowLeft' ? -1 : 1;
          const nextTpl = list[(curIdx + delta + list.length) % list.length];
          if (nextTpl) {
            setCurrentTemplate(nextTpl);
            currentTemplateRef.current = nextTpl;
            setCardState((prev) => {
              const next: CardState = {
                ...prev,
                templateId: nextTpl.id,
                stage: nextTpl.defaultStage,
                hp: nextTpl.defaultHp,
                selectedAttackIndex: 0
              };
              cardStateRef.current = next;
              return next;
            });
            cardDirtyRef.current = true;
            broadcastDisplayMessage('GUEST_SELECT_TEMPLATE', { templateId: nextTpl.id, template: nextTpl });
          }
        }
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        toggleFullscreen();
      } else if (e.code === 'Space') {
        e.preventDefault();
        if (wizardStepRef.current === 'welcome') {
          setWizardStep('layout');
        } else if (wizardStepRef.current === 'capture' || wizardStepRef.current === 'off') {
          triggerSnap();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [toggleFullscreen, toggleKioskMode, triggerSnap]);

  // Fetch optional local Booth Wi-Fi QR whenever the screen loads or a card is completed
  useEffect(() => {
    let cancelled = false;
    fetch('/api/network/wifi')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled) return;
        if (data?.ssid && data?.wifiQrDataUrl) {
          setWifiQrInfo({ ssid: data.ssid, wifiQrDataUrl: data.wifiQrDataUrl });
        } else {
          setWifiQrInfo(null);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [completedCard]);

  // Close pack modal automatically if operator disables pack opening mode
  useEffect(() => {
    if (cardState.enablePackOpening === false && isPackModalOpen) {
      setIsPackModalOpen(false);
    }
  }, [cardState.enablePackOpening, isPackModalOpen]);

  // Close camera picker when clicking/tapping outside it
  useEffect(() => {
    if (!isCameraMenuOpen) return;
    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (cameraMenuRef.current && target && !cameraMenuRef.current.contains(target)) {
        setIsCameraMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
    };
  }, [isCameraMenuOpen]);

  // Close layout picker when clicking/tapping outside it
  useEffect(() => {
    if (!isLayoutPickerOpen) return;
    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (layoutPickerRef.current && target && !layoutPickerRef.current.contains(target)) {
        setIsLayoutPickerOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
    };
  }, [isLayoutPickerOpen]);

  // Load custom templates from server (with localStorage fallback) so the 2nd screen
  // always knows all available layouts even before syncing with the operator screen.
  useEffect(() => {
    let cancelled = false;
    async function loadTemplates() {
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
      } catch {}

      if (customList.length === 0) {
        try {
          const saved = localStorage.getItem('pokebooth_custom_templates');
          if (saved) customList = JSON.parse(saved) as CardTemplateConfig[];
        } catch {}
      }

      let deletedIds: string[] = [];
      try {
        const deletedStr = localStorage.getItem('pokebooth_deleted_template_ids');
        if (deletedStr) deletedIds = JSON.parse(deletedStr);
      } catch {}

      if (cancelled) return;
      const combined = [...defaultTemplates];
      for (const ct of customList) {
        if (!combined.some((t) => t.id === ct.id)) {
          combined.push(ct);
        }
      }
      const filtered = combined.filter((t) => !t.isCustom || !deletedIds.includes(t.id));
      const next = filtered.length > 0 ? filtered : defaultTemplates;
      availableTemplatesRef.current = next;
      setAvailableTemplates(next);
    }
    loadTemplates();
    return () => {
      cancelled = true;
    };
  }, []);

  const currentPhotoUrlRef = useRef<string | null>(null);
  // Photo of the card the operator just saved: once saved, the guest screen goes back
  // to capture mode (live camera) instead of staying on that photo.
  const savedPhotoUrlRef = useRef<string | null>(null);
  const photoImageRef = useRef<HTMLImageElement | null>(null);
  const cardStateRef = useRef<CardState>(cardState);
  const currentTemplateRef = useRef<CardTemplateConfig>(currentTemplate);

  // Synchronize incoming photos
  const syncPhoto = useCallback((url: string | null | undefined) => {
    if (!url) {
      currentPhotoUrlRef.current = null;
      photoImageRef.current = null;
      setPhotoImage(null);
      return;
    }

    if (url === currentPhotoUrlRef.current && photoImageRef.current) {
      return;
    }

    currentPhotoUrlRef.current = url;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (currentPhotoUrlRef.current === url) {
        photoImageRef.current = img;
        setPhotoImage(img);
      }
    };
    img.onerror = () => {
      try {
        const decoded = decodeURI(url);
        if (decoded !== url) {
          const fallback = new Image();
          fallback.crossOrigin = 'anonymous';
          fallback.onload = () => {
            if (currentPhotoUrlRef.current === url) {
              photoImageRef.current = fallback;
              setPhotoImage(fallback);
            }
          };
          fallback.src = decoded;
          return;
        }
      } catch {}
      console.warn('Guest display could not load photo:', url);
    };
    img.src = url;
  }, []);

  // ---- Live camera mirror -----------------------------------------------------------
  // A screen with its camera on streams it to screens set to "camera off", which show it
  // live (direct WebRTC) or, if the Wi-Fi blocks that, as backup frames via the server.
  const mirrorRef = useRef<CameraMirror | null>(null);
  const mirrorVideoRef = useRef<HTMLVideoElement | null>(null);
  const backupCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const backupFrameAtRef = useRef(0);
  const mirrorFacingRef = useRef<'front' | 'back'>('front');
  const [mirrorStatus, setMirrorStatus] = useState<MirrorStatus>('off');

  useEffect(() => {
    const mirror = new CameraMirror({
      onRemoteStream: (stream, facing) => {
        mirrorFacingRef.current = facing;
        const v = mirrorVideoRef.current;
        if (v) {
          v.srcObject = stream;
          if (stream) v.play().catch(() => {});
        }
      },
      onBackupFrame: (img, facing) => {
        mirrorFacingRef.current = facing;
        const c = backupCanvasRef.current ?? (backupCanvasRef.current = document.createElement('canvas'));
        c.width = img.naturalWidth;
        c.height = img.naturalHeight;
        c.getContext('2d')?.drawImage(img, 0, 0);
        backupFrameAtRef.current = Date.now();
      },
      onStatus: setMirrorStatus,
      getLocalVideo: () => videoRef.current
    });
    mirrorRef.current = mirror;
    return () => {
      mirror.dispose();
      mirrorRef.current = null;
    };
  }, []);

  // Camera stream for the guest screen. Tries the preferred 1080p front camera, then
  // any camera; on failure shows the reason on screen instead of a fake feed.
  useEffect(() => {
    let stream: MediaStream | null = null;
    let cancelled = false;

    const explain = (err: unknown): string => {
      const name = (err as { name?: string })?.name || '';
      if (name === 'NotAllowedError' || name === 'SecurityError')
        return 'Camera access is blocked. Click the camera icon in the address bar, allow the camera, then press Retry.';
      if (name === 'NotReadableError' || name === 'AbortError' || name === 'TrackStartError')
        return 'The camera is busy in another app or window (for example Teams, Zoom or another PokéBooth tab). Close it, then press Retry.';
      if (name === 'NotFoundError' || name === 'DevicesNotFoundError')
        return 'No camera found. Plug in a camera, then press Retry.';
      return `The camera could not start${name ? ` (${name})` : ''}. Press Retry.`;
    };

    async function initCamera() {
      if (cameraMode === 'off') {
        // Mirror-only screen: no camera
        if (videoRef.current) videoRef.current.srcObject = null;
        setCameraStatus({ state: 'off' });
        mirrorRef.current?.startViewer();
        return;
      }
      setCameraStatus({ state: 'starting' });
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraStatus({
          state: 'error',
          message: 'This browser only allows the camera on https:// or http://localhost addresses.'
        });
        return;
      }
      try {
        const videoConstraints: MediaTrackConstraints = selectedCameraDeviceId
          ? {
              deviceId: { exact: selectedCameraDeviceId },
              width: { ideal: 1920 },
              height: { ideal: 1080 }
            }
          : {
              width: { ideal: 1920 },
              height: { ideal: 1080 },
              // phones/tablets: front = selfie camera, back = main camera
              facingMode: { ideal: cameraMode === 'back' ? 'environment' : 'user' }
            };
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: videoConstraints,
            audio: false
          });
        } catch (err) {
          const name = (err as { name?: string })?.name;
          if (name === 'NotAllowedError' || name === 'SecurityError') throw err;
          // Some cameras reject the preferred resolution or stale deviceId: fall back cleanly
          stream = await navigator.mediaDevices.getUserMedia({
            video: selectedCameraDeviceId
              ? { deviceId: { ideal: selectedCameraDeviceId } }
              : { facingMode: { ideal: cameraMode === 'back' ? 'environment' : 'user' } },
            audio: false
          });
        }
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const track = stream.getVideoTracks()[0];
        track?.addEventListener('ended', () => {
          setCameraStatus({ state: 'error', message: 'The camera was disconnected. Reconnect it, then press Retry.' });
        });
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        setCameraStatus({ state: 'ready' });

        // Infer actual facing so back lenses are not mirrored while front lenses are
        const settings = track?.getSettings?.();
        const label = track?.label || '';
        const isBackLens =
          settings?.facingMode === 'environment' ||
          (settings?.facingMode !== 'user' &&
            (cameraMode === 'back' || /back|rear|environment|ultra wide|telephoto/i.test(label)));
        mirrorRef.current?.setCamera(stream, isBackLens ? 'back' : 'front');

        // Refresh list of all available cameras/lenses now that permission is granted
        if (navigator.mediaDevices?.enumerateDevices) {
          navigator.mediaDevices
            .enumerateDevices()
            .then((devices) => {
              if (!cancelled) {
                setAvailableVideoDevices(devices.filter((d) => d.kind === 'videoinput'));
              }
            })
            .catch(() => {});
        }
      } catch (err) {
        if (!cancelled) setCameraStatus({ state: 'error', message: explain(err) });
      }
    }

    initCamera();

    const handleDeviceChange = () => {
      navigator.mediaDevices
        ?.enumerateDevices?.()
        .then((devices) => {
          if (!cancelled) {
            setAvailableVideoDevices(devices.filter((d) => d.kind === 'videoinput'));
          }
        })
        .catch(() => {});
    };
    navigator.mediaDevices?.addEventListener?.('devicechange', handleDeviceChange);

    return () => {
      cancelled = true;
      navigator.mediaDevices?.removeEventListener?.('devicechange', handleDeviceChange);
      mirrorRef.current?.stopViewer();
      mirrorRef.current?.setCamera(null, 'front');
      if (stream) stream.getTracks().forEach((t) => t.stop());
    };
  }, [cameraAttempt, cameraMode, selectedCameraDeviceId]);

  const selectCameraMode = useCallback((mode: CameraMode, deviceId: string | null = null) => {
    setCameraMode(mode);
    setSelectedCameraDeviceId(mode === 'off' ? null : deviceId);
    try {
      localStorage.setItem(CAMERA_MODE_KEY, mode);
      if (mode !== 'off' && deviceId) {
        localStorage.setItem(CAMERA_DEVICE_KEY, deviceId);
      } else {
        localStorage.removeItem(CAMERA_DEVICE_KEY);
      }
    } catch {}
    setIsCameraMenuOpen(false);
  }, []);

  // Listen to sync messages from the operator window
  useEffect(() => {
    broadcastDisplayMessage('PING');

    const unsubscribe = subscribeDisplaySync((msg) => {
      setIsSynced(true);
      if (mirrorRef.current?.handleMessage(msg)) return;

      if (msg.type === 'SYNC_STATE' && msg.payload) {
        if (msg.payload.cardState) {
          // Countdown and flash are driven only by START_COUNTDOWN / CANCEL_COUNTDOWN / FLASH,
          // so a state snapshot replayed to a freshly opened screen can't leave a stale
          // countdown stuck on top of the card.
          // Merged inside the state updater so a countdown that arrived a moment earlier
          // (and hasn't rendered yet) is kept, not overwritten.
          const incoming = msg.payload.cardState;
          setCardState((prev) => {
            const next = { ...incoming, countdownSeconds: prev.countdownSeconds, isFlashing: prev.isFlashing };
            cardStateRef.current = next;
            return next;
          });
          setCompletedCard(null);
        }
        if (Array.isArray(msg.payload.templates) && msg.payload.templates.length > 0) {
          availableTemplatesRef.current = msg.payload.templates;
          setAvailableTemplates(msg.payload.templates);
        }
        if (msg.payload.template) {
          const incomingTpl = msg.payload.template;
          setCurrentTemplate(incomingTpl);
          currentTemplateRef.current = incomingTpl;
          setAvailableTemplates((prev) =>
            prev.some((t) => t.id === incomingTpl.id) ? prev : [...prev, incomingTpl]
          );
        } else if (msg.payload.cardState?.templateId) {
          const tId = msg.payload.cardState.templateId;
          const matched = availableTemplatesRef.current.find((t) => t.id === tId);
          if (matched) {
            setCurrentTemplate(matched);
            currentTemplateRef.current = matched;
          }
        }
        const targetPhotoUrl = msg.payload.photoUrl !== undefined
          ? msg.payload.photoUrl
          : msg.payload.cardState?.photoUrl;
        // undefined = photo unchanged (e.g. a capture still uploading); null = no photo
        if (targetPhotoUrl === null) {
          dismissedPhotoUrlRef.current = null;
          syncPhoto(null);
        } else if (targetPhotoUrl !== undefined && targetPhotoUrl !== dismissedPhotoUrlRef.current) {
          syncPhoto(targetPhotoUrl);
        }
      } else if (msg.type === 'START_COUNTDOWN' && msg.payload) {
        if (
          wizardStepRef.current === 'welcome' ||
          wizardStepRef.current === 'layout' ||
          wizardStepRef.current === 'customize'
        ) {
          setWizardStep('capture');
        }
        const secs = msg.payload.countdownSeconds ?? 3;
        setCardState((prev) => ({ ...prev, countdownSeconds: secs }));
        // Ticks come every second and the flash follows 0 within half a second;
        // if nothing arrives for 2.5 s the countdown is over, so never leave it stuck.
        if (countdownWatchdogRef.current) clearTimeout(countdownWatchdogRef.current);
        countdownWatchdogRef.current = setTimeout(() => {
          setCardState((prev) => ({ ...prev, countdownSeconds: null }));
        }, 2500);
        if (soundEnabled) {
          const toneFreq = secs === 0 ? 1318.5 : secs === 1 ? 1046.5 : 587.33;
          playTone(toneFreq, secs === 0 ? 0.22 : 0.16);
        }
      } else if (msg.type === 'CANCEL_COUNTDOWN') {
        setCardState((prev) => ({ ...prev, countdownSeconds: null }));
      } else if (msg.type === 'FLASH') {
        setCardState((prev) => ({ ...prev, isFlashing: true, countdownSeconds: null }));
        if (soundEnabled) playShutter();
        setTimeout(() => {
          setCardState((prev) => ({ ...prev, isFlashing: false }));
        }, 150);
      } else if (msg.type === 'CARD_COMPLETED' && msg.payload?.renderedCard) {
        savedPhotoUrlRef.current = currentPhotoUrlRef.current;
        setSavedPhotoUrl(currentPhotoUrlRef.current);
        setIsSavingCard(false);
        if (saveCardTimeoutRef.current) {
          clearTimeout(saveCardTimeoutRef.current);
          saveCardTimeoutRef.current = null;
        }
        cardDirtyRef.current = true;
        setCompletedCard({
          record: msg.payload.renderedCard,
          qrDataUrl: msg.payload.qrDataUrl,
          downloadUrl: msg.payload.downloadUrl
        });

        if (wizardStepRef.current !== 'off') {
          setWizardStep('done');
        }

        if (soundEnabled) playVictoryFanfare();

        if (celebrationTimeoutRef.current) clearTimeout(celebrationTimeoutRef.current);
        celebrationTimeoutRef.current = setTimeout(() => {
          setCompletedCard(null);
          if (wizardStepRef.current === 'done') {
            setIsLayoutLockedByPack(false);
            setWizardStep('welcome');
          }
        }, 18000);
      } else if (msg.type === 'SHOW_QR_ON_DISPLAY' && msg.payload?.renderedCard) {
        setCompletedCard({
          record: msg.payload.renderedCard,
          qrDataUrl: msg.payload.qrDataUrl,
          downloadUrl: msg.payload.downloadUrl
        });
        setIdleSecondsLeft(null);
        if (wizardStepRef.current !== 'off') {
          setWizardStep('done');
        }
        if (soundEnabled) playTone(880, 0.1);
        if (celebrationTimeoutRef.current) clearTimeout(celebrationTimeoutRef.current);
        celebrationTimeoutRef.current = setTimeout(() => {
          setCompletedCard(null);
          if (wizardStepRef.current === 'done') {
            setIsLayoutLockedByPack(false);
            setWizardStep('welcome');
          }
        }, 30000);
      } else if (msg.type === 'CAPTURE_FROM_GUEST') {
        // Mirror-only screens never take photos; the camera screen does
        if (cameraModeRef.current === 'off') return;
        const videoEl =
          videoRef.current && videoRef.current.readyState >= 2 && videoRef.current.videoWidth > 0
            ? videoRef.current
            : null;

        if (!videoEl) {
          // No working camera: never upload a fake frame
          setCardState((prev) => ({ ...prev, countdownSeconds: null }));
          setCaptureNotice('No photo taken: the camera is not available on this screen.');
          setTimeout(() => setCaptureNotice(null), 5000);
        } else {
          // Only the front (selfie) camera is mirrored; the back camera shows the scene as-is
          const state = { ...cardStateRef.current, isMirrorMode: cameraModeRef.current === 'front' && cardStateRef.current.isMirrorMode };
          const vWidth = videoEl.videoWidth || 1280;
          const vHeight = videoEl.videoHeight || 720;

          let dataUrl = '';
          const chroma = state.chromaKey;
          if (chroma?.enabled && chroma.mode !== 'off') {
            const customImg =
              chroma.backgroundId === 'custom' && chroma.customBackgroundUrl
                ? (() => {
                    const im = new Image();
                    im.src = chroma.customBackgroundUrl!;
                    return im;
                  })()
                : null;
            dataUrl = createCompositedSnapshot(videoEl, chroma, vWidth, vHeight, state.isMirrorMode, customImg);
          } else {
            const snapCanvas = document.createElement('canvas');
            snapCanvas.width = vWidth;
            snapCanvas.height = vHeight;
            const sCtx = snapCanvas.getContext('2d');
            if (sCtx) {
              if (state.isMirrorMode) {
                sCtx.translate(vWidth, 0);
                sCtx.scale(-1, 1);
              }
              sCtx.drawImage(videoEl, 0, 0, vWidth, vHeight);
              dataUrl = snapCanvas.toDataURL('image/png');
            }
          }

          if (dataUrl) {
            const gen = ++captureGenRef.current;
            dismissedPhotoUrlRef.current = null;
            // Immediately show captured frame on guest display
            syncPhoto(dataUrl);
            setCardState((prev) => ({ ...prev, isLiveViewActive: false, countdownSeconds: null }));

            const safeGuest = (state.guestName || 'Guest').replace(/[^a-zA-Z0-9]/g, '_') || 'Guest';
            const filename = `GUEST_${Date.now()}_${safeGuest}.png`;

            fetch('/api/photos/upload', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ filename, dataUrl })
            })
              .then((r) => (r.ok ? r.json() : null))
              .then((data) => {
                // If the guest tapped Retake while uploading, ignore this stale upload
                if (captureGenRef.current !== gen) return;
                if (data?.photo?.url) {
                  syncPhoto(data.photo.url);
                  broadcastDisplayMessage('GUEST_PHOTO_CAPTURED', {
                    photoUrl: data.photo.url,
                    filename: data.photo.filename
                  });
                } else {
                  broadcastDisplayMessage('GUEST_PHOTO_CAPTURED', {
                    photoUrl: dataUrl,
                    filename
                  });
                }
              })
              .catch(() => {
                if (captureGenRef.current !== gen) return;
                broadcastDisplayMessage('GUEST_PHOTO_CAPTURED', {
                  photoUrl: dataUrl,
                  filename
                });
              });
          }
        }
      } else if (msg.type === 'GUEST_SELECT_TEMPLATE') {
        const targetId = msg.payload?.templateId || msg.payload?.template?.id;
        const matched =
          msg.payload?.template ||
          (targetId ? availableTemplatesRef.current.find((t) => t.id === targetId) : undefined);
        if (matched) {
          setCurrentTemplate(matched);
          currentTemplateRef.current = matched;
          setCardState((prev) => {
            const next: CardState = {
              ...prev,
              templateId: matched.id,
              stage: matched.defaultStage,
              hp: matched.defaultHp,
              selectedAttackIndex: 0
            };
            cardStateRef.current = next;
            return next;
          });
          cardDirtyRef.current = true;
        }
      } else if (msg.type === 'GUEST_UPDATE_CARD' && msg.payload?.cardPatch) {
        setCardState((prev) => {
          const next = { ...prev, ...msg.payload!.cardPatch };
          cardStateRef.current = next;
          return next;
        });
        cardDirtyRef.current = true;
      } else if (msg.type === 'GUEST_RETAKE_PHOTO') {
        captureGenRef.current += 1;
        dismissedPhotoUrlRef.current = currentPhotoUrlRef.current;
        savedPhotoUrlRef.current = null;
        setSavedPhotoUrl(null);
        setCompletedCard(null);
        setIsSavingCard(false);
        syncPhoto(null);
        setCardState((prev) => {
          const next = { ...prev, photoUrl: null, photoFilename: null, isLiveViewActive: true };
          cardStateRef.current = next;
          return next;
        });
        cardDirtyRef.current = true;
      } else if (msg.type === 'PING') {
        broadcastDisplayMessage('PONG');
      }
    });

    return () => {
      unsubscribe();
      if (celebrationTimeoutRef.current) clearTimeout(celebrationTimeoutRef.current);
    };
  }, [syncPhoto, soundEnabled]);

  const handleSelectLayout = useCallback(
    (tpl: CardTemplateConfig) => {
      setCurrentTemplate(tpl);
      currentTemplateRef.current = tpl;
      setCardState((prev) => {
        const next: CardState = {
          ...prev,
          templateId: tpl.id,
          stage: tpl.defaultStage,
          hp: tpl.defaultHp,
          selectedAttackIndex: 0
        };
        cardStateRef.current = next;
        return next;
      });
      cardDirtyRef.current = true;
      broadcastDisplayMessage('GUEST_SELECT_TEMPLATE', {
        templateId: tpl.id,
        template: tpl
      });
      if (soundEnabled) playTone(740, 0.08);
      setIsLayoutPickerOpen(false);
    },
    [soundEnabled]
  );

  const handleStepLayout = useCallback(
    (delta: -1 | 1) => {
      const list = availableTemplatesRef.current;
      if (list.length <= 1) return;
      const curIdx = Math.max(0, list.findIndex((t) => t.id === currentTemplateRef.current.id));
      const nextTpl = list[(curIdx + delta + list.length) % list.length];
      if (nextTpl) handleSelectLayout(nextTpl);
    },
    [handleSelectLayout]
  );

  const handleGuestUpdateCard = useCallback(
    (
      patch: Partial<
        Pick<CardState, 'guestName' | 'selectedAttackIndex' | 'customAttackDescription' | 'pokemonEnergyType'>
      >
    ) => {
      setCardState((prev) => {
        const next = { ...prev, ...patch };
        cardStateRef.current = next;
        return next;
      });
      cardDirtyRef.current = true;
      broadcastDisplayMessage('GUEST_UPDATE_CARD', { cardPatch: patch });
    },
    []
  );

  const handleRetakePhoto = useCallback(() => {
    captureGenRef.current += 1;
    dismissedPhotoUrlRef.current = currentPhotoUrlRef.current;
    savedPhotoUrlRef.current = null;
    setSavedPhotoUrl(null);
    setCompletedCard(null);
    setIsSavingCard(false);
    syncPhoto(null);
    setCardState((prev) => {
      const next = { ...prev, photoUrl: null, photoFilename: null, isLiveViewActive: true };
      cardStateRef.current = next;
      return next;
    });
    cardDirtyRef.current = true;
    broadcastDisplayMessage('GUEST_RETAKE_PHOTO');
    if (soundEnabled) playTone(520, 0.08);
  }, [soundEnabled, syncPhoto]);

  const handleKeepPhoto = useCallback(() => {
    setIsSavingCard(true);
    broadcastDisplayMessage('GUEST_KEEP_PHOTO');
    if (soundEnabled) playTone(880, 0.1);
    if (saveCardTimeoutRef.current) clearTimeout(saveCardTimeoutRef.current);
    saveCardTimeoutRef.current = setTimeout(() => {
      setIsSavingCard(false);
    }, 5000);
  }, [soundEnabled]);

  const handleEnterCaptureStep = useCallback(() => {
    const hadUnsavedPhoto = Boolean(
      photoImageRef.current &&
        (!currentPhotoUrlRef.current || currentPhotoUrlRef.current !== savedPhotoUrlRef.current)
    );
    captureGenRef.current += 1;
    if (hadUnsavedPhoto) {
      dismissedPhotoUrlRef.current = currentPhotoUrlRef.current;
      broadcastDisplayMessage('GUEST_RETAKE_PHOTO');
    }
    savedPhotoUrlRef.current = null;
    setSavedPhotoUrl(null);
    setCompletedCard(null);
    setIsSavingCard(false);
    syncPhoto(null);
    setCardState((prev) => {
      const next = { ...prev, photoUrl: null, photoFilename: null, isLiveViewActive: true };
      cardStateRef.current = next;
      return next;
    });
    cardDirtyRef.current = true;
    // Ensure video decoding is active on iOS/iPadOS inside a user tap gesture
    videoRef.current?.play().catch(() => {});
    mirrorVideoRef.current?.play().catch(() => {});
    setWizardStep('capture');
  }, [syncPhoto]);

  const handleStartNewGuest = useCallback(() => {
    if (celebrationTimeoutRef.current) {
      clearTimeout(celebrationTimeoutRef.current);
      celebrationTimeoutRef.current = null;
    }
    setCompletedCard(null);
    setIsSavingCard(false);
    setIsLayoutLockedByPack(false);
    setIsCustomizeOpen(false);
    setIsPackModalOpen(false);
    setIsLayoutPickerOpen(false);
    setIdleSecondsLeft(null);
    syncPhoto(null);
    cardDirtyRef.current = true;
    setWizardStep('welcome');
    if (soundEnabled) playTone(740, 0.08);
  }, [soundEnabled, syncPhoto]);

  // Auto-reset idle timer (Attract Mode): if a guest walks away mid-flow, warn for 10s then return to Welcome
  useEffect(() => {
    const isActiveGuestFlow =
      wizardStep === 'layout' || wizardStep === 'customize' || wizardStep === 'capture';
    if (!isActiveGuestFlow) {
      setIdleSecondsLeft(null);
      return;
    }

    lastInteractionAtRef.current = Date.now();
    setIdleSecondsLeft(null);

    const markActive = () => {
      lastInteractionAtRef.current = Date.now();
      setIdleSecondsLeft((prev) => (prev !== null ? null : prev));
    };

    window.addEventListener('pointerdown', markActive, { passive: true });
    window.addEventListener('keydown', markActive);
    window.addEventListener('input', markActive, true);

    const interval = setInterval(() => {
      // Pause idle countdown while actively counting down, flashing, or saving
      if (cardStateRef.current.countdownSeconds !== null || cardStateRef.current.isFlashing || isSavingCard) {
        lastInteractionAtRef.current = Date.now();
        setIdleSecondsLeft(null);
        return;
      }
      const elapsed = Date.now() - lastInteractionAtRef.current;
      if (elapsed >= IDLE_WARN_MS) {
        const remaining = IDLE_RESET_COUNTDOWN_S - Math.floor((elapsed - IDLE_WARN_MS) / 1000);
        if (remaining <= 0) {
          handleStartNewGuest();
        } else {
          setIdleSecondsLeft(remaining);
        }
      }
    }, 1000);

    return () => {
      clearInterval(interval);
      window.removeEventListener('pointerdown', markActive);
      window.removeEventListener('keydown', markActive);
      window.removeEventListener('input', markActive, true);
    };
  }, [wizardStep, isSavingCard, handleStartNewGuest]);

  const handleAdvanceFromLayout = useCallback(() => {
    if (soundEnabled) playTone(740, 0.08);
    if (currentTemplateRef.current.hideTextOverlay) {
      handleEnterCaptureStep();
    } else {
      setWizardStep('customize');
    }
  }, [handleEnterCaptureStep, soundEnabled]);

  const isReviewingPhoto = Boolean(
    photoImage &&
      (!currentPhotoUrlRef.current || currentPhotoUrlRef.current !== savedPhotoUrl) &&
      cardState.countdownSeconds === null &&
      !cardState.isFlashing &&
      !completedCard
  );

  // Set when anything shown on the card changes, so the render loop redraws once
  const cardDirtyRef = useRef(true);

  useEffect(() => {
    cardStateRef.current = cardState;
    currentTemplateRef.current = currentTemplate;
    photoImageRef.current = photoImage;
    cardDirtyRef.current = true;
  }, [cardState, currentTemplate, photoImage, wizardStep]);

  // Card render loop: every frame while the live camera preview runs; otherwise only
  // when something changed, plus a slow 4 fps refresh so images that finish loading appear.
  useEffect(() => {
    let animId: number;
    let lastDraw = 0;

    const renderLoop = (now: number) => {
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        // Live camera preview when a real camera is running; otherwise the card shows
        // the photo (or the default card art) instead of the simulated demo feed
        let videoEl: HTMLVideoElement | HTMLCanvasElement | null = null;
        let facing: 'front' | 'back' = cameraModeRef.current === 'back' ? 'back' : 'front';
        if (cameraModeRef.current === 'off') {
          // Mirror screen: live stream from the camera screen, or recent backup frame
          const mv = mirrorVideoRef.current;
          if (mv && mv.readyState >= 2 && mv.videoWidth > 0) videoEl = mv;
          else if (backupCanvasRef.current && Date.now() - backupFrameAtRef.current < 3000) videoEl = backupCanvasRef.current;
          facing = mirrorFacingRef.current;
        } else if (videoRef.current && videoRef.current.readyState >= 2) {
          videoEl = videoRef.current;
        }
        // During the guided selection steps (welcome / layout / customize), show the clean
        // card preview; once the guest finishes selection and enters capture (or free mode),
        // switch straight to the live camera view.
        const cs = cardStateRef.current;
        const inSelectionStep =
          wizardStepRef.current === 'welcome' ||
          wizardStepRef.current === 'layout' ||
          wizardStepRef.current === 'customize';
        const photoSaved = Boolean(currentPhotoUrlRef.current && currentPhotoUrlRef.current === savedPhotoUrlRef.current);
        const counting = cs.countdownSeconds !== null && cs.countdownSeconds !== undefined;
        const live = Boolean(!inSelectionStep && videoEl && (!photoImageRef.current || photoSaved || counting));
        if (ctx && (live || cardDirtyRef.current || now - lastDraw > 250)) {
          cardDirtyRef.current = false;
          lastDraw = now;
          renderCardToCanvas(
            ctx,
            { ...cs, isLiveViewActive: live, isMirrorMode: facing === 'front' && cs.isMirrorMode },
            currentTemplateRef.current,
            inSelectionStep || photoSaved ? null : photoImageRef.current,
            live ? videoEl : null
          );
        }
      }
      animId = requestAnimationFrame(renderLoop);
    };

    animId = requestAnimationFrame(renderLoop);
    return () => cancelAnimationFrame(animId);
  }, []);

  return (
    <div
      onMouseMove={handleMouseMove}
      className="relative w-screen h-screen bg-[#06080f] text-white overflow-hidden flex flex-col items-center justify-between font-pixel select-none cursor-default"
    >
      {/* Live camera feeds (kept in-viewport at tiny opacity so iOS Safari decodes frames) */}
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        className="fixed left-0 top-0 w-[2px] h-[2px] opacity-[0.001] pointer-events-none"
      />
      {/* Live picture received from the camera screen (mirror screens) */}
      <video
        ref={mirrorVideoRef}
        autoPlay
        playsInline
        muted
        className="fixed left-0 top-0 w-[2px] h-[2px] opacity-[0.001] pointer-events-none"
      />

      {/* Shutter Camera Flash Overlay */}
      {cardState.isFlashing && (
        <div className="fixed inset-0 z-50 bg-white pointer-events-none transition-opacity duration-150 opacity-100" />
      )}

      {/* Background: animated pixel sky (default), 8-bit forest overworld, or arena */}
      {bgTheme === 'sky_meadow' ? (
        <SkyMeadowBackground />
      ) : bgTheme === '8bit_overworld' ? (
        <>
          <PokemonEnvironmentBackground soundEnabled={soundEnabled} isPortrait={isPortrait} />
          <DynamicWeatherSystem mode={weatherMode} showSelector={false} />
        </>
      ) : (
        <PokemonArenaBackground themeColor={currentTemplate.themeColor || '#ffcb05'} />
      )}

      {/* TOP FLOATING BROADCAST HUD BAR */}
      <header
        className={`w-full shrink-0 z-40 px-3 sm:px-6 py-2.5 sm:py-4 flex items-center justify-between transition-all duration-300 ${
          showControls ? 'opacity-100 translate-y-0' : 'opacity-0 -translate-y-4 pointer-events-none'
        }`}
      >
        {/* Left: Event Brand & Guest Inscription (triple-tap Pokéball to unlock Kiosk Mode) */}
        <div
          onClick={handlePokeballTap}
          title={isKioskMode ? 'Kiosk Mode active (triple-tap to unlock)' : undefined}
          className="flex items-center gap-2.5 sm:gap-4 bg-[#0d121d]/90 backdrop-blur-md px-3 sm:px-5 py-2 sm:py-2.5 rounded-2xl border-2 sm:border-3 border-[#ffcb05] shadow-[0_4px_12px_rgba(0,0,0,0.6)]"
        >
          <PokeballEmblem className="w-6 h-6 sm:w-8 sm:h-8" />
          <div className="flex flex-col">
            <div className="flex items-center gap-2">
              <span className="text-[10px] sm:text-xs text-amber-300 tracking-wider uppercase">
                POKÉMON TCG
              </span>
              <span className="hidden sm:inline-block text-[9px] sm:text-[10px] bg-blue-600 text-white px-2 py-0.5 rounded border border-blue-400">
                LV.100 GUEST
              </span>
            </div>
            <span className="text-[10px] sm:text-xs md:text-sm text-white truncate max-w-[180px] sm:max-w-[340px] mt-1">
              {cardState.guestName || 'Wedding Celebration'}
            </span>
          </div>
        </div>

        {/* Right: Broadcast Link Status & System Controls (compact Unlock button when locked in Kiosk Mode) */}
        {isKioskMode ? (
          <button
            type="button"
            onClick={() => toggleKioskMode(false)}
            className="h-9 sm:h-10 px-3 rounded-2xl bg-[#0d121d]/80 hover:bg-[#161e30] backdrop-blur-md border-2 border-white/20 hover:border-amber-400/70 flex items-center gap-1.5 transition-colors cursor-pointer text-zinc-300 hover:text-amber-300 shadow-[0_4px_12px_rgba(0,0,0,0.5)]"
            title="Unlock Kiosk Mode (or press Shift+K / triple-tap Pokéball)"
          >
            <Unlock className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-amber-300" />
            <span className="text-[9px] sm:text-[10px]">UNLOCK</span>
          </button>
        ) : (
        <div className="flex items-center gap-2 sm:gap-2.5 bg-[#0d121d]/90 backdrop-blur-md px-2.5 sm:px-4 py-2 sm:py-2.5 rounded-2xl border-2 border-white/20 shadow-[0_4px_12px_rgba(0,0,0,0.6)]">
          {/* Wireless Link Indicator */}
          <div
            className="flex items-center gap-1.5 sm:gap-2 px-2 py-1 rounded-lg bg-black/50 text-[10px] sm:text-xs"
            title={isSynced ? 'Synced with Booth Console' : 'Searching for Booth Signal'}
          >
            <Radio className={`w-3.5 h-3.5 ${isSynced ? 'text-emerald-400 animate-pulse' : 'text-amber-400'}`} />
            <span className="hidden sm:inline text-zinc-300 text-[9px] sm:text-[10px]">
              {isSynced ? 'SYNCED' : 'SEARCH'}
            </span>
            <span className={`w-2 h-2 rounded-full ${isSynced ? 'bg-emerald-400 shadow-[0_0_8px_#34d399]' : 'bg-amber-400'}`} />
          </div>

          {/* Weather Effect Toggle (Petals -> Leaves -> Rain -> Clouds), only for the 8-bit forest */}
          {bgTheme === '8bit_overworld' && (
          <button
            type="button"
            onClick={() => {
              const modes: WeatherMode[] = ['petals', 'leaves', 'clouds', 'rain'];
              const nextIdx = (modes.indexOf(weatherMode) + 1) % modes.length;
              setWeatherMode(modes[nextIdx]);
            }}
            className="h-8 sm:h-9 px-2 sm:px-2.5 rounded-xl bg-emerald-900/80 hover:bg-emerald-800 border-2 border-emerald-400/80 flex items-center gap-1.5 transition-colors cursor-pointer text-emerald-200 shadow"
            title={`Weather Effect: ${weatherMode.toUpperCase()} (Click to toggle)`}
          >
            <CloudSun className="w-3.5 h-3.5 text-emerald-300" />
            <span className="hidden xl:inline text-[9px] uppercase">
              {weatherMode}
            </span>
          </button>
          )}

          {/* Camera & Lens Picker for this screen (Front / Back / Off + all detected phone lenses) */}
          <div ref={cameraMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setIsCameraMenuOpen((prev) => !prev)}
              aria-haspopup="menu"
              aria-expanded={isCameraMenuOpen}
              className={`h-8 sm:h-9 px-2 sm:px-3 rounded-xl border-2 flex items-center gap-1.5 transition-colors cursor-pointer shadow ${
                cameraMode === 'off'
                  ? 'bg-zinc-800/90 hover:bg-zinc-700 border-zinc-500 text-zinc-300'
                  : 'bg-sky-900/80 hover:bg-sky-800 border-sky-400 text-sky-100'
              }`}
              title="Choose camera lens or Mirror Mode"
            >
              {cameraMode === 'off' ? <CameraOff className="w-3.5 h-3.5" /> : <SwitchCamera className="w-3.5 h-3.5" />}
              <span className="text-[9px] sm:text-[10px] max-w-[90px] truncate">
                {selectedCameraDeviceId
                  ? (availableVideoDevices.find((d) => d.deviceId === selectedCameraDeviceId)?.label || CAMERA_MODE_LABELS[cameraMode])
                  : CAMERA_MODE_LABELS[cameraMode]}
              </span>
            </button>

            {isCameraMenuOpen && (
              <div
                role="menu"
                aria-label="Select camera"
                className="absolute right-0 top-full mt-2 w-64 sm:w-72 max-w-[90vw] bg-[#0d121d]/96 backdrop-blur-md border-2 border-[#ffcb05] rounded-2xl shadow-[0_12px_30px_rgba(0,0,0,0.8)] p-2.5 z-50 space-y-2"
              >
                <span className="block text-[9px] text-amber-300 uppercase px-1.5">
                  Camera Mode
                </span>
                <div className="grid grid-cols-3 gap-1.5">
                  {CAMERA_MODES.map((m) => {
                    const active = cameraMode === m && !selectedCameraDeviceId;
                    return (
                      <button
                        key={m}
                        type="button"
                        onClick={() => selectCameraMode(m, null)}
                        className={`py-2 px-1.5 rounded-xl border-2 text-[8px] sm:text-[9px] uppercase cursor-pointer transition-colors ${
                          active
                            ? 'bg-sky-600 border-sky-300 text-white'
                            : 'bg-white/5 hover:bg-white/10 border-white/15 text-zinc-300'
                        }`}
                      >
                        {CAMERA_MODE_LABELS[m]}
                      </button>
                    );
                  })}
                </div>

                {availableVideoDevices.length > 0 && (
                  <div className="pt-2 border-t border-white/15 space-y-1.5">
                    <span className="block text-[9px] text-sky-300 uppercase px-1.5">
                      Available Cameras ({availableVideoDevices.length})
                    </span>
                    <div className="flex flex-col gap-1 max-h-52 overflow-y-auto pr-0.5">
                      {availableVideoDevices.map((dev, idx) => {
                        const isSelected = cameraMode !== 'off' && selectedCameraDeviceId === dev.deviceId;
                        const label = dev.label || `Camera ${idx + 1}`;
                        const inferredMode: CameraMode = /back|rear|environment|ultra wide|telephoto/i.test(label)
                          ? 'back'
                          : 'front';
                        return (
                          <button
                            key={dev.deviceId || idx}
                            type="button"
                            onClick={() => selectCameraMode(inferredMode, dev.deviceId)}
                            className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl border text-left text-[8px] sm:text-[9px] leading-relaxed cursor-pointer transition-colors ${
                              isSelected
                                ? 'bg-amber-400/20 border-[#ffcb05] text-white'
                                : 'bg-white/5 hover:bg-white/10 border-white/10 text-zinc-200'
                            }`}
                          >
                            <span className="truncate">{label}</span>
                            {isSelected && <Check className="w-3.5 h-3.5 text-amber-300 shrink-0" />}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Theme Mode Toggle (8-Bit Overworld vs Dark Stadium Arena) */}
          <button
            type="button"
            onClick={() => setBgTheme((prev) => BG_THEMES[(BG_THEMES.indexOf(prev) + 1) % BG_THEMES.length])}
            className="h-8 sm:h-9 px-2 sm:px-3 rounded-xl bg-purple-900/80 hover:bg-purple-800 border-2 border-purple-400 flex items-center gap-1.5 transition-colors cursor-pointer text-purple-200 shadow"
            title="Change background (Sky / 8-Bit / Arena)"
          >
            <Palette className="w-3.5 h-3.5 text-purple-300" />
            <span className="hidden lg:inline text-[9px] sm:text-[10px]">
              {BG_THEME_LABELS[bgTheme]}
            </span>
          </button>

          {/* Virtual Background Selector (When Chroma Key is Active) */}
          {cardState.chromaKey?.enabled && (
            <button
              type="button"
              onClick={() => {
                const bgs = VIRTUAL_BACKGROUNDS.map((b) => b.id);
                const currentBg = cardState.chromaKey?.backgroundId || 'viridian_forest';
                const nextIdx = (bgs.indexOf(currentBg) + 1) % bgs.length;
                const nextBg = bgs[nextIdx];
                const updatedChroma = {
                  ...cardState.chromaKey!,
                  backgroundId: nextBg
                };
                setCardState((prev) => ({ ...prev, chromaKey: updatedChroma }));
                cardStateRef.current = { ...cardStateRef.current, chromaKey: updatedChroma };
                broadcastDisplayMessage('SYNC_STATE', {
                  cardState: { ...cardStateRef.current, chromaKey: updatedChroma }
                });
                playTone(740, 0.08);
              }}
              className="h-8 sm:h-9 px-2 sm:px-2.5 bg-zinc-800 hover:bg-zinc-700 rounded-xl border border-white/20 flex items-center gap-1.5 cursor-pointer transition-colors text-xs"
              title="Cycle Virtual Backdrop"
            >
              <ImageIcon className="w-3.5 h-3.5 text-sky-400" />
              <span className="hidden xl:inline text-[9px] text-zinc-200">
                {VIRTUAL_BACKGROUNDS.find((b) => b.id === cardState.chromaKey?.backgroundId)?.name || 'Backdrop'}
              </span>
            </button>
          )}

          {/* Sound Toggle */}
          <button
            type="button"
            onClick={() => setSoundEnabled((prev) => !prev)}
            className="h-8 w-8 sm:h-9 sm:w-9 rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-white/20 flex items-center justify-center transition-colors cursor-pointer text-zinc-300 hover:text-white"
            title={soundEnabled ? 'Mute Sounds' : 'Unmute Sounds'}
            aria-label="Sound Toggle"
          >
            {soundEnabled ? <Volume2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-400" /> : <VolumeX className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-zinc-500" />}
          </button>

          {/* Guided Mode Toggle (restart welcome wizard) */}
          <button
            type="button"
            onClick={() => setWizardStep((prev) => (prev === 'off' ? 'welcome' : 'off'))}
            className={`h-8 sm:h-9 px-2 sm:px-2.5 rounded-xl border flex items-center gap-1.5 transition-colors cursor-pointer ${
              wizardStep !== 'off'
                ? 'bg-emerald-900/80 hover:bg-emerald-800 border-emerald-400/80 text-emerald-200'
                : 'bg-zinc-800 hover:bg-zinc-700 border-white/20 text-zinc-200 hover:text-white'
            }`}
            title={wizardStep !== 'off' ? 'Exit Guest Guide (Free Mode)' : 'Start Self-Service Guest Guide'}
          >
            <BookOpen className="w-3.5 h-3.5 text-emerald-300" />
            <span className="hidden xl:inline text-[9px]">
              GUIDE
            </span>
          </button>

          {/* Kiosk Lock Button (hides operator controls; triple-tap Pokéball or Shift+K to unlock) */}
          <button
            type="button"
            onClick={() => toggleKioskMode(true)}
            className="h-8 sm:h-9 px-2 sm:px-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-white/20 flex items-center gap-1.5 transition-colors cursor-pointer text-zinc-200 hover:text-white"
            title="Lock Kiosk Mode (hides top controls; triple-tap Pokéball or press Shift+K to unlock)"
          >
            <Lock className="w-3.5 h-3.5 text-amber-300" />
            <span className="hidden xl:inline text-[9px]">
              KIOSK
            </span>
          </button>

          {/* Fullscreen Button */}
          <button
            type="button"
            onClick={toggleFullscreen}
            className="h-8 sm:h-9 px-2.5 sm:px-3 rounded-xl bg-amber-400 hover:bg-amber-300 text-black text-xs flex items-center gap-1.5 transition-colors cursor-pointer shadow-md"
            title="Toggle Fullscreen (F)"
          >
            {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline text-[9px]">
              {isFullscreen ? 'EXIT' : 'FULL'}
            </span>
          </button>
        </div>
        )}
      </header>

      {/* CENTER STAGE: PERSISTENT BRIDE & GROOM BANNER + SCALED 300 DPI CARD VIEW */}
      <main className="relative z-10 flex-1 min-h-0 min-w-0 w-full h-full flex flex-col items-center justify-center px-3 sm:px-6 gap-2.5 sm:gap-4 overflow-hidden">
        {/* Always-Visible Bride & Groom Event Title (Updates Live from Main Screen) */}
        {(cardState.coupleNames?.trim() || cardState.weddingDate?.trim()) && (
          <div className="shrink-0 z-20 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 bg-[#0d121d]/92 backdrop-blur-md border-2 border-[#ffcb05] px-4 sm:px-7 py-2 sm:py-2.5 rounded-2xl shadow-[0_8px_24px_rgba(0,0,0,0.65)] max-w-[92vw]">
            {cardState.coupleNames?.trim() && (
              <span className="text-xs sm:text-sm md:text-lg text-white tracking-wide text-center leading-relaxed">
                {cardState.coupleNames}
              </span>
            )}
            {cardState.coupleNames?.trim() && cardState.weddingDate?.trim() && (
              <span className="text-amber-400/70" aria-hidden="true">·</span>
            )}
            {cardState.weddingDate?.trim() && (
              <span className="text-[10px] sm:text-xs md:text-sm text-amber-300 tracking-wider">
                {cardState.weddingDate}
              </span>
            )}
          </div>
        )}

        {/* STEP-BY-STEP SELF-SERVICE PROGRESS BAR (shown during active guided steps) */}
        {(wizardStep === 'layout' || wizardStep === 'customize' || wizardStep === 'capture') && (() => {
          const activeIdx =
            wizardStep === 'layout'
              ? 0
              : wizardStep === 'customize'
              ? 1
              : isReviewingPhoto
              ? 3
              : 2;
          const steps = [
            { id: 'layout' as const, label: '1.CARD', canClick: !isLayoutLockedByPack },
            { id: 'customize' as const, label: '2.NAME', canClick: !currentTemplate.hideTextOverlay },
            { id: 'capture' as const, label: '3.PHOTO', canClick: true },
            { id: 'review' as const, label: '4.SAVE', canClick: false }
          ];
          return (
            <div className="shrink-0 z-20 flex items-center gap-1.5 sm:gap-2 bg-[#0d121d]/90 backdrop-blur-md border-2 border-white/20 px-2.5 sm:px-4 py-1.5 rounded-2xl shadow-[0_6px_18px_rgba(0,0,0,0.55)] max-w-[94vw]">
              {steps.map((s, idx) => {
                const isCurrent = idx === activeIdx;
                const isDone = idx < activeIdx;
                return (
                  <button
                    key={s.id}
                    type="button"
                    disabled={!s.canClick || s.id === 'review'}
                    onClick={() => {
                      if (s.id === 'capture') {
                        handleEnterCaptureStep();
                      } else if (s.id === 'layout' || s.id === 'customize') {
                        setWizardStep(s.id);
                      }
                    }}
                    className={`px-2 sm:px-3 py-1 rounded-xl text-[8px] sm:text-[10px] tracking-wide transition-colors ${
                      isCurrent
                        ? 'bg-[#ffcb05] text-black shadow-[2px_2px_0_#000]'
                        : isDone
                        ? 'bg-emerald-600/80 text-white cursor-pointer hover:bg-emerald-500'
                        : 'bg-white/5 text-zinc-400'
                    } ${s.canClick && s.id !== 'review' ? 'cursor-pointer' : 'cursor-default'}`}
                  >
                    {s.label}
                  </button>
                );
              })}
            </div>
          );
        })()}

        {/* Card Stage Container (Measures exact remaining height below Bride & Groom Banner) */}
        <div
          ref={containerRef}
          onTouchStart={(e) => {
            if (wizardStep === 'layout' && e.touches.length === 1) {
              touchStartXRef.current = e.touches[0].clientX;
            }
          }}
          onTouchEnd={(e) => {
            if (wizardStep === 'layout' && touchStartXRef.current !== null && e.changedTouches.length === 1) {
              const dx = e.changedTouches[0].clientX - touchStartXRef.current;
              touchStartXRef.current = null;
              if (Math.abs(dx) > 40) {
                handleStepLayout(dx < 0 ? 1 : -1);
              }
            }
          }}
          className="relative flex-1 min-h-0 min-w-0 w-full flex items-center justify-center gap-3 sm:gap-5 overflow-hidden"
        >
        {/* CAROUSEL LEFT: Previous Card Peek + Arrow (Step 1 Layout Selection) */}
        {wizardStep === 'layout' && availableTemplates.length > 1 && (() => {
          const curIdx = Math.max(0, availableTemplates.findIndex((t) => t.id === currentTemplate.id));
          const prevTpl = availableTemplates[(curIdx - 1 + availableTemplates.length) % availableTemplates.length];
          const sideW = Math.round(cardDisplaySize.width * 0.56);
          const sideH = Math.round(cardDisplaySize.height * 0.56);
          return (
            <div className="flex items-center gap-2 sm:gap-4 shrink-0 z-20">
              <button
                type="button"
                onClick={() => handleSelectLayout(prevTpl)}
                title={`Previous: ${prevTpl.name}`}
                style={{ width: `${sideW}px`, height: `${sideH}px`, borderRadius: CARD_CORNER_RADIUS_CSS }}
                className="hidden md:flex relative overflow-hidden border-2 border-white/25 hover:border-[#ffcb05] bg-slate-950 shadow-[0_10px_24px_rgba(0,0,0,0.6)] opacity-60 hover:opacity-95 scale-95 hover:scale-100 -rotate-3 hover:rotate-0 transition-all duration-200 cursor-pointer shrink-0 items-center justify-center"
              >
                <img
                  src="/templates/card_placeholder.jpg?v=1"
                  alt=""
                  className="absolute inset-0 w-full h-full object-cover opacity-80"
                />
                {prevTpl.overlayImageUrl && (
                  <img
                    src={prevTpl.overlayImageUrl}
                    alt={prevTpl.name}
                    className="relative z-10 w-full h-full object-cover"
                  />
                )}
              </button>
              <button
                type="button"
                onClick={() => handleStepLayout(-1)}
                aria-label="Previous layout"
                className="w-11 h-11 sm:w-14 sm:h-14 rounded-2xl bg-[#0d121d]/95 hover:bg-[#1a2234] active:translate-y-0.5 text-[#ffcb05] border-4 border-black outline-2 outline-[#ffcb05] shadow-[4px_4px_0_#000] flex items-center justify-center cursor-pointer transition-all shrink-0"
              >
                <ChevronLeft className="w-6 h-6 sm:w-7 sm:h-7" />
              </button>
            </div>
          );
        })()}

        {/* Card Stage Wrapper (Sized to EXACT computed dimensions that NEVER overflow or crop) */}
        <div
          style={{
            width: `${cardDisplaySize.width}px`,
            height: `${cardDisplaySize.height}px`
          }}
          className="relative transition-all duration-150 shrink-0 flex items-center justify-center"
        >
          {/* Card Presentation Container with Stadium Pedestal Glow */}
          <div style={{ borderRadius: CARD_CORNER_RADIUS_CSS }} className="relative w-full h-full shadow-[0_12px_26px_rgba(0,0,0,0.45)] border border-white/20 bg-black flex items-center justify-center overflow-hidden">
            <canvas
              ref={canvasRef}
              width={CARD_WIDTH_PX}
              height={CARD_HEIGHT_PX}
              style={{
                width: '100%',
                height: '100%',
                display: 'block'
              }}
              className="block"
            />

            {/* Subtle Holographic Foil Prism Sweep Overlay */}
            <div className="absolute inset-0 pointer-events-none overflow-hidden z-10">
              <div
                className="w-[220%] h-[220%] absolute -top-[60%] -left-[60%] animate-holo-sheen pointer-events-none opacity-25 mix-blend-screen"
                style={{
                  background:
                    'linear-gradient(115deg, transparent 32%, rgba(255,255,255,0.12) 45%, rgba(255,203,5,0.2) 50%, rgba(56,189,248,0.2) 55%, rgba(236,72,153,0.16) 60%, transparent 72%)'
                }}
              />
            </div>
          </div>

          {/* Camera problem / missed capture: only shown during the photo step (never covers card selection) */}
          {(wizardStep === 'capture' || wizardStep === 'off') && (cameraStatus.state === 'error' || captureNotice) && (
            <div className="absolute left-3 right-3 bottom-3 z-40 rounded-xl border-2 border-amber-400 bg-[#0d121d]/95 px-3 py-2.5 shadow-lg text-left">
              {captureNotice && <p className="text-[10px] sm:text-xs text-amber-300 leading-relaxed">{captureNotice}</p>}
              {cameraStatus.state === 'error' && (
                <div className="flex flex-col sm:flex-row sm:items-start gap-2.5">
                  <p className="flex-1 text-[9px] sm:text-[10px] text-white leading-relaxed">{cameraStatus.message}</p>
                  <div className="flex items-center gap-2 shrink-0">
                    {cameraMode !== 'off' && (
                      <button
                        type="button"
                        onClick={() => {
                          setCameraMode('off');
                          try { localStorage.setItem(CAMERA_MODE_KEY, 'off'); } catch {}
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-slate-700 hover:bg-slate-600 text-white text-[9px] cursor-pointer"
                      >
                        Mirror Only
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setCameraAttempt((n) => n + 1)}
                      className="px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-black text-[10px] cursor-pointer"
                    >
                      Retry
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* SMALL COUNTDOWN BADGE: the live camera stays fully visible while it counts */}
          {cardState.countdownSeconds !== null && cardState.countdownSeconds >= 0 && (() => {
            const sec = cardState.countdownSeconds;
            const isZero = sec === 0;
            return (
              <div className="absolute top-3 right-3 z-30 flex flex-col items-center gap-1 pointer-events-none">
                <div
                  key={`count-${sec}`}
                  className={`w-14 h-14 sm:w-16 sm:h-16 md:w-20 md:h-20 rounded-full border-4 flex items-center justify-center shadow-[0_4px_14px_rgba(0,0,0,0.55)] ${
                    isZero
                      ? 'bg-amber-400 border-white animate-countdown-zero'
                      : sec === 1
                      ? 'bg-slate-950/85 border-amber-300 animate-countdown-one'
                      : 'bg-slate-950/85 border-white animate-countdown-tick'
                  }`}
                >
                  {isZero ? (
                    <Camera className="w-6 h-6 sm:w-8 sm:h-8 text-slate-950" />
                  ) : (
                    <span className="text-2xl sm:text-3xl md:text-4xl text-amber-300 drop-shadow-[0_2px_0_#000]">
                      {sec}
                    </span>
                  )}
                </div>
                <span className="px-2 py-0.5 rounded-md bg-slate-950/80 text-[9px] sm:text-[10px] text-white tracking-wider uppercase">
                  {isZero ? 'Cheese!' : 'Smile!'}
                </span>
              </div>
            );
          })()}
        </div>

        {/* CAROUSEL RIGHT: Next Arrow + Next Card Peek (Step 1 Layout Selection) */}
        {wizardStep === 'layout' && availableTemplates.length > 1 && (() => {
          const curIdx = Math.max(0, availableTemplates.findIndex((t) => t.id === currentTemplate.id));
          const nextTpl = availableTemplates[(curIdx + 1) % availableTemplates.length];
          const sideW = Math.round(cardDisplaySize.width * 0.56);
          const sideH = Math.round(cardDisplaySize.height * 0.56);
          return (
            <div className="flex items-center gap-2 sm:gap-4 shrink-0 z-20">
              <button
                type="button"
                onClick={() => handleStepLayout(1)}
                aria-label="Next layout"
                className="w-11 h-11 sm:w-14 sm:h-14 rounded-2xl bg-[#0d121d]/95 hover:bg-[#1a2234] active:translate-y-0.5 text-[#ffcb05] border-4 border-black outline-2 outline-[#ffcb05] shadow-[4px_4px_0_#000] flex items-center justify-center cursor-pointer transition-all shrink-0"
              >
                <ChevronRight className="w-6 h-6 sm:w-7 sm:h-7" />
              </button>
              <button
                type="button"
                onClick={() => handleSelectLayout(nextTpl)}
                title={`Next: ${nextTpl.name}`}
                style={{ width: `${sideW}px`, height: `${sideH}px`, borderRadius: CARD_CORNER_RADIUS_CSS }}
                className="hidden md:flex relative overflow-hidden border-2 border-white/25 hover:border-[#ffcb05] bg-slate-950 shadow-[0_10px_24px_rgba(0,0,0,0.6)] opacity-60 hover:opacity-95 scale-95 hover:scale-100 rotate-3 hover:rotate-0 transition-all duration-200 cursor-pointer shrink-0 items-center justify-center"
              >
                <img
                  src="/templates/card_placeholder.jpg?v=1"
                  alt=""
                  className="absolute inset-0 w-full h-full object-cover opacity-80"
                />
                {nextTpl.overlayImageUrl && (
                  <img
                    src={nextTpl.overlayImageUrl}
                    alt={nextTpl.name}
                    className="relative z-10 w-full h-full object-cover"
                  />
                )}
              </button>
            </div>
          );
        })()}
        </div>
      </main>

      {/* STEP 1 CAROUSEL CAPTION & DOTS (clean indicator below the carousel) */}
      {wizardStep === 'layout' && availableTemplates.length > 0 && (
        <div className="w-full shrink-0 z-40 px-3 sm:px-6 pb-1 flex flex-col items-center gap-2">
          <div className="bg-[#0d121d]/92 backdrop-blur-md border-2 border-[#ffcb05] rounded-2xl px-4 py-1.5 shadow-[0_6px_18px_rgba(0,0,0,0.6)] flex items-center gap-3">
            <span className="text-[10px] sm:text-xs text-[#ffcb05] uppercase">
              {currentTemplate.name}
            </span>
            <span className="text-[9px] text-zinc-400">
              {Math.max(1, availableTemplates.findIndex((t) => t.id === currentTemplate.id) + 1)}/{availableTemplates.length}
            </span>
          </div>
          {availableTemplates.length > 1 && (
            <div className="flex items-center gap-2">
              {availableTemplates.map((tpl) => {
                const isSelected = tpl.id === currentTemplate.id;
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    aria-label={`Select ${tpl.name}`}
                    onClick={() => handleSelectLayout(tpl)}
                    className={`h-2.5 rounded-full transition-all cursor-pointer border border-black ${
                      isSelected ? 'w-7 bg-[#ffcb05]' : 'w-2.5 bg-white/40 hover:bg-white/75'
                    }`}
                  />
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* BOTTOM ACTION & RETRO 8-BIT SHUTTER BAR */}
      <footer
        className={`w-full shrink-0 z-40 px-3 sm:px-6 py-2.5 sm:py-4 flex items-center justify-between gap-2 sm:gap-4 transition-all duration-300 ${
          showControls ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-4 pointer-events-none'
        }`}
      >
        {wizardStep === 'layout' ? (
          <div className="w-full max-w-2xl mx-auto flex items-center justify-between gap-2 sm:gap-3">
            <button
              type="button"
              onClick={() => setWizardStep('welcome')}
              className="h-12 sm:h-14 px-3 sm:px-5 bg-slate-800 hover:bg-slate-700 text-white text-[9px] sm:text-xs uppercase rounded-2xl border-4 border-black shadow-[4px_4px_0_#000] flex items-center gap-1.5 sm:gap-2 cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">BACK</span>
            </button>
            {cardState.enablePackOpening !== false && availableTemplates.length > 1 && (
              <button
                type="button"
                onClick={() => {
                  if (soundEnabled) playTone(880, 0.08);
                  setIsPackModalOpen(true);
                }}
                className="flex-1 h-12 sm:h-14 px-3 sm:px-5 bg-purple-600 hover:bg-purple-500 text-white text-[9px] sm:text-xs uppercase rounded-2xl border-4 border-black shadow-[4px_4px_0_#000] flex items-center justify-center gap-1.5 sm:gap-2 cursor-pointer"
              >
                <Sparkles className="w-4 h-4 text-[#ffcb05] shrink-0" />
                <span className="truncate">MYSTERY PACK</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleAdvanceFromLayout}
              className="flex-1 h-12 sm:h-14 px-3 sm:px-6 bg-[#ffcb05] hover:bg-amber-300 text-black text-[9px] sm:text-xs md:text-sm uppercase rounded-2xl border-4 border-black shadow-[4px_4px_0_#000] flex items-center justify-center gap-1.5 sm:gap-2 cursor-pointer"
            >
              <span className="truncate">{currentTemplate.hideTextOverlay ? 'NEXT: PHOTO' : 'NEXT: NAME'}</span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </button>
          </div>
        ) : (
        <>
        {/* Left: Back button (in guided capture) OR Layout Picker + Text button (in free mode) */}
        <div className="flex items-center gap-2 shrink-0">
        {wizardStep === 'capture' && !isReviewingPhoto && (!currentTemplate.hideTextOverlay || !isLayoutLockedByPack) && (
          <button
            type="button"
            onClick={() => setWizardStep(currentTemplate.hideTextOverlay ? 'layout' : 'customize')}
            className="h-11 sm:h-12 px-3 sm:px-4 bg-slate-800 hover:bg-slate-700 text-white text-[9px] sm:text-[10px] uppercase rounded-2xl border-2 border-white/25 flex items-center gap-1.5 cursor-pointer shadow-[0_4px_10px_rgba(0,0,0,0.5)] shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">BACK</span>
          </button>
        )}
        <div ref={layoutPickerRef} className="relative shrink-0">
          {isLayoutPickerOpen && availableTemplates.length > 0 && (
            <div
              role="menu"
              aria-label="Choose card layout"
              className="absolute bottom-full left-0 mb-3 w-72 sm:w-80 max-w-[calc(100vw-24px)] bg-[#0d121d]/95 backdrop-blur-md rounded-2xl border-2 border-[#ffcb05] shadow-[0_12px_32px_rgba(0,0,0,0.75)] p-2.5 sm:p-3 z-50"
            >
              <div className="flex items-center justify-between px-1.5 pb-2 mb-2 border-b border-white/15">
                <span className="text-[10px] sm:text-xs text-amber-300 uppercase tracking-wider">
                  Choose Layout
                </span>
                <span className="text-[10px] text-zinc-400">
                  {availableTemplates.length}
                </span>
              </div>
              <div className="flex flex-col gap-1.5 max-h-[55vh] overflow-y-auto pr-0.5">
                {availableTemplates.map((tpl) => {
                  const isSelected = tpl.id === currentTemplate.id;
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={isSelected}
                      onClick={() => handleSelectLayout(tpl)}
                      className={`w-full flex items-center gap-3 p-2 rounded-xl border-2 text-left transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-amber-400/20 border-[#ffcb05] text-white'
                          : 'bg-white/5 hover:bg-white/10 border-white/10 text-zinc-200'
                      }`}
                    >
                      <div
                        className="w-9 h-12 rounded-md border border-white/20 shrink-0 overflow-hidden flex items-center justify-center bg-slate-900"
                        style={{
                          backgroundColor: tpl.overlayImageUrl ? '#0f172a' : tpl.themeColor || '#1e293b'
                        }}
                      >
                        {tpl.overlayImageUrl ? (
                          <img
                            src={tpl.overlayImageUrl}
                            alt=""
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <Layers className="w-4 h-4 text-white/80" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-[10px] sm:text-xs truncate leading-relaxed">
                          {tpl.name}
                        </div>
                        {tpl.subtitle && (
                          <div className="text-[8px] sm:text-[9px] text-zinc-400 truncate mt-0.5">
                            {tpl.subtitle}
                          </div>
                        )}
                      </div>
                      {isSelected && (
                        <Check className="w-4 h-4 text-amber-300 shrink-0" />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <button
            type="button"
            disabled={isLayoutLockedByPack}
            onClick={() => {
              if (!isLayoutLockedByPack) setIsLayoutPickerOpen((prev) => !prev);
            }}
            aria-haspopup="menu"
            aria-expanded={isLayoutPickerOpen}
            title={isLayoutLockedByPack ? 'Locked to your Mystery Pack pull' : 'Change card layout'}
            className={`flex items-center gap-2 sm:gap-2.5 bg-[#0d121d]/90 backdrop-blur-md px-3 sm:px-4 py-2 rounded-2xl border-2 transition-colors shadow-[0_4px_10px_rgba(0,0,0,0.5)] ${
              isLayoutLockedByPack
                ? 'border-purple-400/80 cursor-default opacity-90'
                : isLayoutPickerOpen
                ? 'border-white hover:bg-[#161e30]/95 cursor-pointer'
                : 'border-[#ffcb05] hover:bg-[#161e30]/95 cursor-pointer'
            }`}
          >
            <Layers className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-amber-300 shrink-0" />
            <span className="text-[10px] sm:text-xs text-amber-300 truncate max-w-[110px] sm:max-w-[200px]">
              {currentTemplate.name.toUpperCase()}
            </span>
            {isLayoutLockedByPack ? (
              <Lock className="w-3.5 h-3.5 text-purple-300 shrink-0" />
            ) : (
              <ChevronUp
                className={`w-3.5 h-3.5 sm:w-4 sm:h-4 text-amber-300/90 shrink-0 transition-transform duration-200 ${
                  isLayoutPickerOpen ? 'rotate-180' : ''
                }`}
              />
            )}
          </button>
        </div>

        {/* Customize Card Text (Guest Name & Quote) */}
        {!currentTemplate.hideTextOverlay && (
          <button
            type="button"
            onClick={() => {
              setIsLayoutPickerOpen(false);
              setIsCustomizeOpen(true);
            }}
            title="Edit your card name & message"
            className="flex items-center gap-1.5 sm:gap-2 bg-[#0d121d]/90 hover:bg-[#161e30]/95 backdrop-blur-md px-2.5 sm:px-3.5 py-2 rounded-2xl border-2 border-sky-400/80 hover:border-sky-300 text-sky-200 transition-colors cursor-pointer shadow-[0_4px_10px_rgba(0,0,0,0.5)] shrink-0"
          >
            <Pencil className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-sky-300 shrink-0" />
            <span className="hidden sm:inline text-[10px] sm:text-xs text-sky-200">
              TEXT
            </span>
          </button>
        )}
        </div>

        {/* Center: Retake / Looks Good Review Bar OR Large High-Contrast 8-Bit Shutter + Timer */}
        <div className="flex items-center justify-center gap-2 flex-1 max-w-md sm:max-w-lg px-1">
          {isReviewingPhoto ? (
            <>
              <button
                type="button"
                onClick={handleRetakePhoto}
                disabled={isSavingCard}
                className="flex-1 h-12 sm:h-16 px-3 sm:px-6 bg-slate-800 hover:bg-slate-700 active:translate-x-0.5 active:translate-y-0.5 text-white text-[10px] sm:text-xs md:text-sm tracking-wider uppercase rounded-2xl border-4 border-black shadow-[4px_4px_0_#000] flex items-center justify-center gap-2 cursor-pointer transition-all disabled:opacity-50"
              >
                <RotateCcw className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
                <span>RETAKE</span>
              </button>
              <button
                type="button"
                onClick={handleKeepPhoto}
                disabled={isSavingCard}
                className="flex-[1.3] h-12 sm:h-16 px-3 sm:px-6 bg-emerald-600 hover:bg-emerald-500 active:translate-x-0.5 active:translate-y-0.5 text-white text-[10px] sm:text-xs md:text-sm tracking-wider uppercase rounded-2xl border-4 border-black shadow-[4px_4px_0_#000] flex items-center justify-center gap-2 cursor-pointer transition-all disabled:opacity-50"
              >
                <Check className="w-5 h-5 sm:w-6 sm:h-6 shrink-0" />
                <span className="truncate">{isSavingCard ? 'SAVING...' : 'LOOKS GOOD'}</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={triggerSnap}
                disabled={cardState.countdownSeconds !== null}
                className="flex-1 h-12 sm:h-16 px-4 sm:px-8 bg-red-600 hover:bg-red-500 active:bg-red-700 active:translate-x-1 active:translate-y-1 active:shadow-none text-white text-xs sm:text-sm md:text-base tracking-wider uppercase rounded-2xl border-4 border-black shadow-[4px_4px_0_#000] flex items-center justify-center gap-2 sm:gap-3 cursor-pointer transition-all disabled:opacity-50"
              >
                <Camera className="w-5 h-5 sm:w-6 sm:h-6 shrink-0" />
                <span className="truncate">
                  {cardState.countdownSeconds !== null
                    ? cardState.countdownSeconds === 0
                      ? 'CHEESE!'
                      : `READY IN ${cardState.countdownSeconds}S...`
                    : '▶ SNAP PHOTO'}
                </span>
                <span className="hidden md:inline-block text-[10px] opacity-90 bg-black/40 px-2 py-0.5 rounded border border-white/40 shrink-0">
                  SPACE
                </span>
              </button>
              <button
                type="button"
                onClick={cycleTimerSeconds}
                disabled={cardState.countdownSeconds !== null}
                title={`Countdown timer: ${timerSeconds === 0 ? 'Instant' : `${timerSeconds} seconds`} (click to change)`}
                className="h-12 sm:h-16 px-2.5 sm:px-3.5 bg-[#0d121d]/95 hover:bg-[#1a2234] text-amber-300 text-[10px] sm:text-xs rounded-2xl border-4 border-black outline-2 outline-amber-400/70 shadow-[4px_4px_0_#000] flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-colors shrink-0 disabled:opacity-50"
              >
                <Timer className="w-4 h-4 sm:w-5 sm:h-5" />
                <span>{timerSeconds === 0 ? 'NOW' : `${timerSeconds}S`}</span>
              </button>
            </>
          )}
        </div>

        {/* Right: Print Specification Badge */}
        <div className="hidden sm:flex items-center gap-2 bg-[#0d121d]/90 backdrop-blur-md px-3 sm:px-4 py-2 rounded-2xl border-2 border-white/20 shadow-[0_4px_10px_rgba(0,0,0,0.5)] shrink-0">
          <span className="text-[10px] sm:text-xs text-zinc-300">
            300 DPI
          </span>
          <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 shadow-[0_0_6px_#34d399]" />
        </div>
        </>
        )}
      </footer>

      {/* MYSTERY BOOSTER PACK OPENING MODAL (can be disabled from Main Operator Screen) */}
      <BoosterPackModal
        isOpen={isPackModalOpen && cardState.enablePackOpening !== false}
        cardState={cardState}
        templates={availableTemplates}
        currentTemplateId={currentTemplate.id}
        coupleNames={cardState.coupleNames}
        soundEnabled={soundEnabled}
        onSelectLayout={(tpl) => {
          setIsLayoutLockedByPack(true);
          handleSelectLayout(tpl);
        }}
        onConfirmAndContinue={() => {
          setIsPackModalOpen(false);
          handleAdvanceFromLayout();
        }}
        onClose={() => setIsPackModalOpen(false)}
      />

      {/* STEP 0: SELF-SERVICE WELCOME / HOW-IT-WORKS OVERLAY */}
      {wizardStep === 'welcome' && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-xl bg-[#0d121d]/96 border-4 border-black outline-2 outline-[#ffcb05] rounded-3xl shadow-[10px_10px_0_#000] p-5 sm:p-8 text-center space-y-5">
            <div className="flex flex-col items-center gap-2">
              <div className="flex items-center gap-2.5">
                <PokeballEmblem className="w-8 h-8 sm:w-10 sm:h-10" />
                <span className="text-xs sm:text-base text-[#ffcb05] tracking-wider uppercase">
                  POKÉBOOTH
                </span>
              </div>
              {cardState.coupleNames?.trim() && (
                <p className="text-[11px] sm:text-sm text-white leading-relaxed">
                  {cardState.coupleNames}
                </p>
              )}
              <p className="text-[9px] sm:text-[10px] text-sky-300 uppercase tracking-wider">
                Make Your Own Pokémon Card in 4 Easy Steps!
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2.5 sm:gap-3 text-left">
              {[
                { num: '1', title: 'PICK CARD', desc: 'Choose your favorite TCG style', color: 'border-amber-400/70 text-amber-300' },
                { num: '2', title: 'ADD NAME', desc: 'Type your name & card quote', color: 'border-sky-400/70 text-sky-300' },
                { num: '3', title: 'SNAP PHOTO', desc: 'Smile for the countdown!', color: 'border-rose-400/70 text-rose-300' },
                { num: '4', title: 'SAVE & SCAN', desc: 'Approve & grab your QR code', color: 'border-emerald-400/70 text-emerald-300' }
              ].map((step) => (
                <div
                  key={step.num}
                  className={`bg-white/5 rounded-2xl border-2 ${step.color.split(' ')[0]} p-3 space-y-1.5`}
                >
                  <div className={`text-[10px] sm:text-xs ${step.color.split(' ')[1]}`}>
                    {step.num}. {step.title}
                  </div>
                  <p className="text-[8px] sm:text-[9px] text-zinc-300 leading-relaxed">
                    {step.desc}
                  </p>
                </div>
              ))}
            </div>

            <div className="space-y-2.5 pt-1">
              <button
                type="button"
                onClick={() => {
                  if (soundEnabled) playTone(880, 0.1);
                  setWizardStep('layout');
                }}
                className="w-full h-14 sm:h-16 bg-red-600 hover:bg-red-500 active:translate-x-0.5 active:translate-y-0.5 text-white text-xs sm:text-base tracking-wider uppercase rounded-2xl border-4 border-black shadow-[5px_5px_0_#000] flex items-center justify-center gap-3 cursor-pointer transition-all"
              >
                <Sparkles className="w-5 h-5 text-amber-300 shrink-0" />
                <span>▶ TAP TO START</span>
              </button>

              {!isKioskMode && (
                <button
                  type="button"
                  onClick={() => setWizardStep('off')}
                  className="text-[9px] text-zinc-400 hover:text-zinc-200 underline underline-offset-4 cursor-pointer"
                >
                  Skip Guide (Operator Free Mode)
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* GUEST CARD CUSTOMIZER MODAL (Step 2 of Guide OR opened via TEXT button) */}
      {(isCustomizeOpen || wizardStep === 'customize') && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => {
            if (wizardStep === 'customize') handleEnterCaptureStep();
            else setIsCustomizeOpen(false);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg bg-[#0d121d] border-4 border-black outline-2 outline-[#ffcb05] rounded-2xl shadow-[8px_8px_0_#000] p-4 sm:p-6 space-y-4 select-text"
          >
            <div className="flex items-center justify-between border-b border-white/15 pb-3">
              <div className="flex items-center gap-2">
                <Pencil className="w-4 h-4 text-amber-300" />
                <h2 className="text-xs sm:text-sm text-amber-300 uppercase tracking-wider">
                  {wizardStep === 'customize' ? 'Step 2: Customize Card' : 'Customize Your Card'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (wizardStep === 'customize') setWizardStep('capture');
                  else setIsCustomizeOpen(false);
                }}
                aria-label="Close customizer"
                className="w-8 h-8 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center text-zinc-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Guest / Card Name */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[10px]">
                <label htmlFor="kiosk-guest-name" className="text-zinc-300">
                  Your Name / Card Title
                </label>
                <span className="text-[10px] text-zinc-400">
                  {cardState.guestName.length}/40
                </span>
              </div>
              <div className="relative">
                <input
                  id="kiosk-guest-name"
                  type="text"
                  value={cardState.guestName}
                  onChange={(e) => handleGuestUpdateCard({ guestName: e.target.value })}
                  placeholder="Enter your name..."
                  maxLength={40}
                  autoFocus
                  className="w-full px-3.5 py-3 pr-20 bg-slate-950 border-2 border-white/20 focus:border-[#ffcb05] rounded-xl text-xs sm:text-sm text-white placeholder-zinc-500 focus:outline-none"
                />
                {cardState.guestName && (
                  <button
                    type="button"
                    onClick={() => handleGuestUpdateCard({ guestName: '' })}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[9px] text-zinc-400 hover:text-white px-2 py-1 rounded-md bg-white/5 cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>

            {/* Energy Type & Card Color Picker (only shown for Basic Pokémon layout) */}
            {currentTemplate.id === 'basic_sv' && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-[10px]">
                  <span className="text-zinc-300">Pick Energy &amp; Card Color</span>
                  <span className="text-amber-300 uppercase">
                    {BASIC_SV_ENERGY_PROFILES[cardState.pokemonEnergyType || 'grass'].label}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {(Object.keys(BASIC_SV_ENERGY_PROFILES) as PokemonEnergyType[]).map((eKey) => {
                    const info = BASIC_SV_ENERGY_PROFILES[eKey];
                    const active = (cardState.pokemonEnergyType || 'grass') === eKey;
                    return (
                      <button
                        key={eKey}
                        type="button"
                        onClick={() => {
                          handleGuestUpdateCard({ pokemonEnergyType: eKey });
                          if (soundEnabled) playTone(740, 0.06);
                        }}
                        title={info.label}
                        className={`flex items-center justify-center gap-2 py-2 px-2.5 rounded-xl border-2 transition-colors cursor-pointer ${
                          active
                            ? 'bg-amber-400/20 border-[#ffcb05] text-white'
                            : 'bg-white/5 hover:bg-white/10 border-white/10 text-zinc-300'
                        }`}
                      >
                        <img
                          src={`/templates/energies/${eKey}.png?v=1`}
                          alt={info.label}
                          className="w-6 h-6 object-contain shrink-0"
                        />
                        <span className="text-[9px] uppercase">{info.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Preset Card Quotes */}
            {currentTemplate.presetAttacks.length > 0 && (
              <div className="space-y-2">
                <span className="text-[10px] text-zinc-300 block">
                  Pick a Card Quote
                </span>
                <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto pr-1">
                  {currentTemplate.presetAttacks.map((att, idx) => {
                    const isSelected =
                      cardState.selectedAttackIndex === idx &&
                      (!cardState.customAttackDescription ||
                        cardState.customAttackDescription === att.description);
                    return (
                      <button
                        key={att.name}
                        type="button"
                        onClick={() =>
                          handleGuestUpdateCard({
                            selectedAttackIndex: idx,
                            customAttackDescription: att.description
                          })
                        }
                        className={`px-2.5 py-1.5 rounded-xl text-[9px] sm:text-[10px] border-2 transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-amber-400/20 border-[#ffcb05] text-amber-200'
                            : 'bg-white/5 hover:bg-white/10 border-white/10 text-zinc-300'
                        }`}
                      >
                        {att.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* 1-Tap Wedding Quote Presets + Randomize */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] text-zinc-300">
                  Quick Wedding Quotes
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const currentText = cardState.customAttackDescription || '';
                    const pool = WEDDING_QUICK_QUOTES.filter((q) => q.text !== currentText);
                    const pick = pool[Math.floor(Math.random() * pool.length)] || WEDDING_QUICK_QUOTES[0];
                    handleGuestUpdateCard({ customAttackDescription: pick.text });
                    if (soundEnabled) playTone(880, 0.06);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-amber-400/20 hover:bg-amber-400/30 border border-[#ffcb05]/70 text-[9px] text-amber-200 uppercase flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Shuffle className="w-3 h-3 shrink-0" />
                  <span>Randomize</span>
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {WEDDING_QUICK_QUOTES.map((q) => {
                  const active = cardState.customAttackDescription === q.text;
                  return (
                    <button
                      key={q.label}
                      type="button"
                      onClick={() => {
                        handleGuestUpdateCard({ customAttackDescription: q.text });
                        if (soundEnabled) playTone(740, 0.05);
                      }}
                      className={`px-2.5 py-1.5 rounded-xl text-[9px] sm:text-[10px] border-2 transition-colors cursor-pointer ${
                        active
                          ? 'bg-emerald-500/25 border-emerald-400 text-emerald-200'
                          : 'bg-white/5 hover:bg-white/10 border-white/10 text-zinc-300'
                      }`}
                    >
                      {q.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Custom Quote Textarea */}
            <div className="space-y-1.5">
              <label htmlFor="kiosk-card-quote" className="text-[10px] text-zinc-300 block">
                Card Message
              </label>
              <textarea
                id="kiosk-card-quote"
                rows={3}
                value={
                  cardState.customAttackDescription !== undefined
                    ? cardState.customAttackDescription
                    : currentTemplate.presetAttacks[cardState.selectedAttackIndex]?.description || ''
                }
                onChange={(e) => handleGuestUpdateCard({ customAttackDescription: e.target.value })}
                placeholder="Write a custom message for your card..."
                className="w-full px-3.5 py-2.5 bg-slate-950 border-2 border-white/20 focus:border-[#ffcb05] rounded-xl text-[10px] sm:text-xs text-white placeholder-zinc-500 focus:outline-none resize-none leading-relaxed"
              />
            </div>

            {wizardStep === 'customize' ? (
              <div className="flex items-center gap-2.5">
                {!isLayoutLockedByPack && (
                  <button
                    type="button"
                    onClick={() => setWizardStep('layout')}
                    className="h-12 px-4 bg-slate-800 hover:bg-slate-700 text-white text-[10px] sm:text-xs uppercase rounded-xl border-2 border-black shadow-[3px_3px_0_#000] flex items-center gap-1.5 cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4 shrink-0" />
                    <span>BACK</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (soundEnabled) playTone(740, 0.08);
                    handleEnterCaptureStep();
                  }}
                  className="flex-1 h-12 bg-[#ffcb05] hover:bg-amber-300 text-black text-[10px] sm:text-xs tracking-wider uppercase rounded-xl border-2 border-black shadow-[3px_3px_0_#000] flex items-center justify-center gap-2 cursor-pointer transition-colors"
                >
                  <span>NEXT: TAKE PHOTO</span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setIsCustomizeOpen(false)}
                className="w-full h-12 bg-[#ffcb05] hover:bg-amber-300 text-black text-xs sm:text-sm tracking-wider uppercase rounded-xl border-2 border-black shadow-[3px_3px_0_#000] cursor-pointer transition-colors"
              >
                Done
              </button>
            )}
          </div>
        </div>
      )}

      {/* AUTO-RESET IDLE WARNING BANNER */}
      {idleSecondsLeft !== null && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 z-[60] px-4 w-full max-w-md pointer-events-auto">
          <div className="bg-[#101626]/95 border-4 border-black outline-2 outline-[#ffcb05] rounded-2xl px-4 py-3 shadow-[6px_6px_0_#000] flex items-center justify-between gap-3">
            <div className="text-left min-w-0">
              <span className="block text-[9px] sm:text-[10px] text-[#ffcb05] uppercase">
                Still there?
              </span>
              <span className="block text-[9px] sm:text-[10px] text-white mt-0.5">
                Resetting in {idleSecondsLeft}s...
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                lastInteractionAtRef.current = Date.now();
                setIdleSecondsLeft(null);
                if (soundEnabled) playTone(880, 0.06);
              }}
              className="shrink-0 px-3 py-2 bg-emerald-600 hover:bg-emerald-500 text-white text-[9px] sm:text-[10px] uppercase rounded-xl border-2 border-black shadow-[2px_2px_0_#000] cursor-pointer"
            >
              I&apos;m Here!
            </button>
          </div>
        </div>
      )}

      {/* STEP 5: CELEBRATORY QR DOWNLOAD MODAL (Guided Mode) OR Corner Toast (Free Mode) */}
      {completedCard && (wizardStep === 'done' ? (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className={`w-full ${wifiQrInfo ? 'max-w-2xl' : 'max-w-md'} bg-[#101626] border-4 border-black outline-2 outline-[#ffcb05] rounded-3xl p-5 sm:p-6 text-center shadow-[10px_10px_0_#000] space-y-4`}>
            <span className="block text-xs sm:text-sm text-[#ffcb05] uppercase tracking-wider">
              ★ Card Saved! ★
            </span>
            <span className="block text-xs sm:text-sm text-white truncate">
              {completedCard.record.guestName}
            </span>

            {wifiQrInfo ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                <div className="bg-white/5 border-2 border-amber-400/70 rounded-2xl p-3.5 flex flex-col items-center gap-2.5">
                  <span className="text-[10px] sm:text-xs text-amber-300 uppercase">
                    1. Join Booth Wi-Fi
                  </span>
                  <img
                    src={wifiQrInfo.wifiQrDataUrl}
                    alt={`Join Wi-Fi ${wifiQrInfo.ssid}`}
                    className="w-44 h-44 sm:w-48 sm:h-48 bg-white rounded-xl p-2 object-contain"
                  />
                  <span className="text-[9px] text-zinc-200 truncate max-w-full">
                    {wifiQrInfo.ssid}
                  </span>
                </div>
                <div className="bg-white/5 border-2 border-sky-400/70 rounded-2xl p-3.5 flex flex-col items-center gap-2.5">
                  <span className="text-[10px] sm:text-xs text-sky-300 uppercase">
                    2. Get Your Card
                  </span>
                  {completedCard.qrDataUrl && (
                    <img
                      src={completedCard.qrDataUrl}
                      alt="Scan to download your card"
                      className="w-44 h-44 sm:w-48 sm:h-48 bg-white rounded-xl p-2 object-contain"
                    />
                  )}
                  <span className="text-[9px] text-zinc-200">
                    Full 300 DPI Copy
                  </span>
                </div>
              </div>
            ) : (
              <>
                {completedCard.qrDataUrl && (
                  <img
                    src={completedCard.qrDataUrl}
                    alt="Scan to download your card"
                    className="mx-auto w-56 h-56 sm:w-64 sm:h-64 bg-white rounded-2xl p-2.5 object-contain"
                  />
                )}
                <span className="block text-[10px] sm:text-xs text-sky-300 uppercase leading-relaxed">
                  Scan QR with your phone to download your card!
                </span>
              </>
            )}

            <button
              type="button"
              onClick={handleStartNewGuest}
              className="w-full h-12 sm:h-14 bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm uppercase rounded-2xl border-4 border-black shadow-[4px_4px_0_#000] flex items-center justify-center gap-2 cursor-pointer"
            >
              <span>NEXT GUEST</span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setCompletedCard(null)}
          className="fixed z-50 right-3 sm:right-6 bottom-24 sm:bottom-28 w-44 sm:w-56 bg-[#101626]/95 border-4 border-black outline-2 outline-[#ffcb05] rounded-2xl p-3 sm:p-4 text-center shadow-[6px_6px_0_#000] cursor-pointer animate-in fade-in slide-in-from-right-4 duration-200"
          title="Close"
        >
          <span className="block text-[9px] sm:text-[10px] text-amber-300 uppercase tracking-wider">
            ★ Card saved ★
          </span>
          <span className="block mt-1.5 text-[10px] sm:text-xs text-white truncate">
            {completedCard.record.guestName}
          </span>
          {completedCard.qrDataUrl && (
            <img
              src={completedCard.qrDataUrl}
              alt="Scan to download your card"
              className="mt-2 w-full aspect-square bg-white rounded-lg p-1.5 object-contain"
            />
          )}
          <span className="block mt-2 text-[9px] sm:text-[10px] text-sky-300 uppercase">
            Scan to download
          </span>
        </button>
      ))}
    </div>
  );
};

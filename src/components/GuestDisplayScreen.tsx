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
import { useGestureCapture } from '../utils/gestureCaptureEngine';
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
  LayoutGrid,
  BookOpen,
  Shuffle,
  Settings,
  Hand
} from 'lucide-react';

type BgTheme = 'sky_meadow' | '8bit_overworld' | 'arena';

/** Which camera this screen uses. "off" = mirror only: no camera, never takes photos. */
type CameraMode = 'front' | 'back' | 'off';
const CAMERA_MODES: CameraMode[] = ['front', 'back', 'off'];
const CAMERA_MODE_LABELS: Record<CameraMode, string> = { front: 'FRONT', back: 'BACK', off: 'CAM OFF' };
type WizardStep = 'welcome' | 'mode' | 'layout' | 'customize' | 'capture' | 'done' | 'off';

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
const BURST_MODE_KEY = 'pokebooth_display_burst_mode';
const BURST_SHOT_COUNT = 3;
const TIMER_OPTIONS = [3, 5, 0] as const;
type TimerOption = (typeof TIMER_OPTIONS)[number];

interface BurstShot {
  dataUrl: string;
  uploadedUrl?: string;
  uploadedFilename?: string;
}

function initialBurstMode(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const saved = localStorage.getItem(BURST_MODE_KEY);
    if (saved === 'false') return false;
    if (saved === 'true') return true;
  } catch {}
  return true;
}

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
  if (typeof window === 'undefined') return 5;
  try {
    const raw = localStorage.getItem(TIMER_KEY);
    if (raw === null) return 5;
    const saved = Number(raw);
    if (saved === 0 || saved === 3 || saved === 5) return saved;
  } catch {}
  return 5;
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
    weddingDate: (typeof window !== 'undefined' && localStorage.getItem('pokebooth_wedding_date')) || `${new Date().getFullYear()}.${String(new Date().getMonth() + 1).padStart(2, '0')}.${String(new Date().getDate()).padStart(2, '0')}`,
    coupleNames: (typeof window !== 'undefined' && localStorage.getItem('pokebooth_couple_names')) || 'Sarah & David Wedding',
    illusLine: (typeof window !== 'undefined' ? localStorage.getItem('pokebooth_illus_line') : null) ?? 'Illus. PokéBooth',
    footerDate: '',
    eventLogoUrl: (typeof window !== 'undefined' && localStorage.getItem('pokebooth_event_logo')) || null,
    boosterPackArtworkUrl: (typeof window !== 'undefined' && localStorage.getItem('pokebooth_booster_pack_artwork')) || null,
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
  const [burstMode, setBurstMode] = useState<boolean>(initialBurstMode);
  const burstModeRef = useRef<boolean>(burstMode);
  burstModeRef.current = burstMode;
  const [burstShots, setBurstShots] = useState<BurstShot[]>([]);
  const burstShotsRef = useRef<BurstShot[]>([]);
  burstShotsRef.current = burstShots;
  const [selectedBurstIndex, setSelectedBurstIndex] = useState<number>(0);
  const [burstProgress, setBurstProgress] = useState<{ current: number; total: number } | null>(null);
  const burstCancelRef = useRef<number>(0);
  // Holds in-progress shots when Auto-Burst is disabled and guests trigger each of the 3 shots via hand gesture
  const [gestureManualShots, setGestureManualShots] = useState<BurstShot[]>([]);
  const gestureManualShotsRef = useRef<BurstShot[]>([]);
  const syncPhotoRef = useRef<(url: string | null | undefined) => void>(() => {});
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
  const [isSettingsMenuOpen, setIsSettingsMenuOpen] = useState<boolean>(false);
  const settingsMenuRef = useRef<HTMLDivElement | null>(null);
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
  }, [wizardStep]);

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

  const toggleBurstMode = useCallback(() => {
    gestureManualShotsRef.current = [];
    setGestureManualShots([]);
    setBurstMode((prev) => {
      const next = !prev;
      burstModeRef.current = next;
      try {
        localStorage.setItem(BURST_MODE_KEY, String(next));
      } catch {}
      return next;
    });
  }, []);

  // Hands-free gesture capture (hold Open Hand / Peace Sign / Thumbs Up to auto-trigger snap)
  const [gestureCaptureEnabled, setGestureCaptureEnabled] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('pokebooth_gesture_capture');
      return saved === null ? true : saved === '1';
    } catch {
      return true;
    }
  });

  const toggleGestureCapture = useCallback(() => {
    setGestureCaptureEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('pokebooth_gesture_capture', next ? '1' : '0');
      } catch {}
      return next;
    });
  }, []);

  /** Captures one snapshot frame from the active local camera or mirrored video stream. */
  const captureActiveVideoFrame = useCallback((): string | null => {
    const localVideo =
      cameraModeRef.current !== 'off' &&
      videoRef.current &&
      videoRef.current.readyState >= 2 &&
      videoRef.current.videoWidth > 0
        ? videoRef.current
        : null;
    const mirrorVideo =
      cameraModeRef.current === 'off' &&
      mirrorVideoRef.current &&
      mirrorVideoRef.current.readyState >= 2 &&
      mirrorVideoRef.current.videoWidth > 0
        ? mirrorVideoRef.current
        : null;
    const videoEl = localVideo || mirrorVideo;
    if (!videoEl) return null;

    const facing = localVideo
      ? cameraModeRef.current === 'back'
        ? 'back'
        : 'front'
      : mirrorFacingRef.current;
    const shouldMirror = facing === 'front' && cardStateRef.current.isMirrorMode;
    const vWidth = videoEl.videoWidth || 1280;
    const vHeight = videoEl.videoHeight || 720;
    const chroma = cardStateRef.current.chromaKey;

    if (chroma?.enabled && chroma.mode !== 'off') {
      const customImg =
        chroma.backgroundId === 'custom' && chroma.customBackgroundUrl
          ? (() => {
              const im = new Image();
              im.src = chroma.customBackgroundUrl!;
              return im;
            })()
          : null;
      return createCompositedSnapshot(videoEl, chroma, vWidth, vHeight, shouldMirror, customImg);
    }

    const snapCanvas = document.createElement('canvas');
    snapCanvas.width = vWidth;
    snapCanvas.height = vHeight;
    const sCtx = snapCanvas.getContext('2d');
    if (!sCtx) return null;
    if (shouldMirror) {
      sCtx.translate(vWidth, 0);
      sCtx.scale(-1, 1);
    }
    sCtx.drawImage(videoEl, 0, 0, vWidth, vHeight);
    return snapCanvas.toDataURL('image/png');
  }, []);

  const uploadAndSelectBurstShot = useCallback(
    (index: number, shotsOverride?: BurstShot[]) => {
      const shots = shotsOverride || burstShotsRef.current;
      const shot = shots[index];
      if (!shot) return;

      const gen = ++captureGenRef.current;
      dismissedPhotoUrlRef.current = null;
      setSelectedBurstIndex(index);
      syncPhotoRef.current(shot.uploadedUrl || shot.dataUrl);
      setCardState((prev) => ({ ...prev, isLiveViewActive: false, countdownSeconds: null }));
      cardDirtyRef.current = true;

      if (shot.uploadedUrl && shot.uploadedFilename) {
        broadcastDisplayMessage('GUEST_PHOTO_CAPTURED', {
          photoUrl: shot.uploadedUrl,
          filename: shot.uploadedFilename
        });
        return;
      }

      const safeGuest = (cardStateRef.current.guestName || 'Guest').replace(/[^a-zA-Z0-9]/g, '_') || 'Guest';
      const filename = `GUEST_${Date.now()}_POSE${index + 1}_${safeGuest}.png`;

      fetch('/api/photos/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename, dataUrl: shot.dataUrl })
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (captureGenRef.current !== gen) return;
          const uploadedUrl = data?.photo?.url || shot.dataUrl;
          const uploadedFilename = data?.photo?.filename || filename;
          setBurstShots((prev) =>
            prev.map((item, idx) =>
              idx === index ? { ...item, uploadedUrl, uploadedFilename } : item
            )
          );
          if (data?.photo?.url) {
            syncPhotoRef.current(data.photo.url);
          }
          broadcastDisplayMessage('GUEST_PHOTO_CAPTURED', {
            photoUrl: uploadedUrl,
            filename: uploadedFilename
          });
        })
        .catch(() => {
          if (captureGenRef.current !== gen) return;
          broadcastDisplayMessage('GUEST_PHOTO_CAPTURED', {
            photoUrl: shot.dataUrl,
            filename
          });
        });
    },
    []
  );

  const runBurstCapture = useCallback(async () => {
    const token = ++burstCancelRef.current;
    const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
    const captured: BurstShot[] = [];

    setBurstShots([]);
    setSelectedBurstIndex(0);
    setCompletedCard(null);
    savedPhotoUrlRef.current = null;
    setSavedPhotoUrl(null);
    syncPhotoRef.current(null);
    setCardState((prev) => ({ ...prev, isLiveViewActive: true }));

    for (let shotIdx = 0; shotIdx < BURST_SHOT_COUNT; shotIdx++) {
      if (burstCancelRef.current !== token) return;
      setBurstProgress({ current: shotIdx + 1, total: BURST_SHOT_COUNT });

      // Give guests the full chosen countdown (5s by default) on EVERY shot so they can properly pose for each one
      const startSecs: number = timerSecondsRef.current;
      for (let s = startSecs; s >= 1; s--) {
        if (burstCancelRef.current !== token) return;
        setCardState((prev) => ({ ...prev, countdownSeconds: s }));
        if (soundEnabled) playTone(s === 1 ? 880 : 620, 0.11);
        await wait(1000);
      }
      if (burstCancelRef.current !== token) return;

      // Show "CHEESE!" briefly, flash, shutter SFX, and snap the frame
      setCardState((prev) => ({ ...prev, countdownSeconds: 0, isFlashing: true }));
      if (soundEnabled) playShutter();
      const frame = captureActiveVideoFrame();
      if (frame) {
        captured.push({ dataUrl: frame });
      }
      await wait(160);
      if (burstCancelRef.current !== token) return;
      setCardState((prev) => ({ ...prev, isFlashing: false }));

      if (shotIdx < BURST_SHOT_COUNT - 1) {
        // Brief breather before the next pose countdown
        await wait(480);
      }
    }

    if (burstCancelRef.current !== token) return;
    setBurstProgress(null);
    setCardState((prev) => ({ ...prev, countdownSeconds: null }));

    if (captured.length > 0) {
      setBurstShots(captured);
      burstShotsRef.current = captured;
      uploadAndSelectBurstShot(0, captured);
    } else {
      setCaptureNotice('No photo taken: the camera is not available on this screen.');
      setTimeout(() => setCaptureNotice(null), 5000);
    }
  }, [captureActiveVideoFrame, soundEnabled, uploadAndSelectBurstShot]);

  /** When Auto-Burst is disabled, captures 1 shot per hand gesture (or tap) until 3 shots are collected, then opens the 3-pose picker. */
  const runSingleGestureShot = useCallback(async () => {
    const token = ++burstCancelRef.current;
    const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
    const currentShots = [...gestureManualShotsRef.current];
    const shotNum = currentShots.length + 1;

    setBurstProgress({ current: shotNum, total: BURST_SHOT_COUNT });
    setCompletedCard(null);
    savedPhotoUrlRef.current = null;
    setSavedPhotoUrl(null);
    syncPhotoRef.current(null);
    setCardState((prev) => ({ ...prev, isLiveViewActive: true }));

    const startSecs: number = timerSecondsRef.current;
    for (let s = startSecs; s >= 1; s--) {
      if (burstCancelRef.current !== token) return;
      setCardState((prev) => ({ ...prev, countdownSeconds: s }));
      if (soundEnabled) playTone(s === 1 ? 880 : 620, 0.11);
      await wait(1000);
    }
    if (burstCancelRef.current !== token) return;

    setCardState((prev) => ({ ...prev, countdownSeconds: 0, isFlashing: true }));
    if (soundEnabled) playShutter();
    const frame = captureActiveVideoFrame();
    await wait(160);
    if (burstCancelRef.current !== token) return;
    setCardState((prev) => ({ ...prev, isFlashing: false, countdownSeconds: null }));
    setBurstProgress(null);

    if (!frame) {
      setCaptureNotice('No photo taken: the camera is not available on this screen.');
      setTimeout(() => setCaptureNotice(null), 5000);
      return;
    }

    const updated = [...currentShots, { dataUrl: frame }];
    if (updated.length >= BURST_SHOT_COUNT) {
      gestureManualShotsRef.current = [];
      setGestureManualShots([]);
      setBurstShots(updated);
      burstShotsRef.current = updated;
      uploadAndSelectBurstShot(0, updated);
    } else {
      gestureManualShotsRef.current = updated;
      setGestureManualShots(updated);
    }
  }, [captureActiveVideoFrame, soundEnabled, uploadAndSelectBurstShot]);

  const finishGestureShotsEarly = useCallback(() => {
    const collected = [...gestureManualShotsRef.current];
    if (collected.length === 0) return;
    gestureManualShotsRef.current = [];
    setGestureManualShots([]);
    setBurstShots(collected);
    burstShotsRef.current = collected;
    uploadAndSelectBurstShot(0, collected);
  }, [uploadAndSelectBurstShot]);

  const triggerSnap = useCallback(() => {
    setIsLayoutPickerOpen(false);
    setIsCustomizeOpen(false);

    const hasLiveVideo = Boolean(
      (cameraModeRef.current !== 'off' && videoRef.current && videoRef.current.readyState >= 2 && videoRef.current.videoWidth > 0) ||
        (cameraModeRef.current === 'off' && mirrorVideoRef.current && mirrorVideoRef.current.readyState >= 2 && mirrorVideoRef.current.videoWidth > 0)
    );

    if (hasLiveVideo) {
      if (burstModeRef.current) {
        runBurstCapture();
      } else {
        runSingleGestureShot();
      }
      return;
    }

    broadcastDisplayMessage('GUEST_TRIGGER_SNAP', {
      countdownSeconds: timerSecondsRef.current
    });
  }, [runBurstCapture, runSingleGestureShot]);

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

  // Close camera or settings popover when clicking/tapping outside it
  useEffect(() => {
    if (!isCameraMenuOpen && !isSettingsMenuOpen) return;
    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (isCameraMenuOpen && cameraMenuRef.current && target && !cameraMenuRef.current.contains(target)) {
        setIsCameraMenuOpen(false);
      }
      if (isSettingsMenuOpen && settingsMenuRef.current && target && !settingsMenuRef.current.contains(target)) {
        setIsSettingsMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
    };
  }, [isCameraMenuOpen, isSettingsMenuOpen]);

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
  syncPhotoRef.current = syncPhoto;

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
    burstCancelRef.current += 1;
    setBurstProgress(null);
    setBurstShots([]);
    gestureManualShotsRef.current = [];
    setGestureManualShots([]);
    setSelectedBurstIndex(0);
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
    burstCancelRef.current += 1;
    setBurstProgress(null);
    setBurstShots([]);
    gestureManualShotsRef.current = [];
    setGestureManualShots([]);
    setSelectedBurstIndex(0);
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
    burstCancelRef.current += 1;
    setBurstProgress(null);
    setBurstShots([]);
    gestureManualShotsRef.current = [];
    setGestureManualShots([]);
    setSelectedBurstIndex(0);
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
      burstProgress === null &&
      !cardState.isFlashing &&
      !completedCard
  );

  const isGestureCaptureActive = Boolean(
    gestureCaptureEnabled &&
      (wizardStep === 'capture' || wizardStep === 'off') &&
      !isReviewingPhoto &&
      cardState.countdownSeconds === null &&
      burstProgress === null &&
      !cardState.isFlashing &&
      !completedCard &&
      !isPackModalOpen &&
      !isCustomizeOpen &&
      !isLayoutPickerOpen
  );

  const gestureState = useGestureCapture({
    enabled: gestureCaptureEnabled,
    active: isGestureCaptureActive,
    getVideoElement: () => (cameraModeRef.current === 'off' ? mirrorVideoRef.current : videoRef.current),
    onTrigger: () => {
      if (soundEnabled) playTone(988, 0.14);
      triggerSnap();
    }
  });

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
        <SkyMeadowBackground allowCenterVisitors={wizardStep === 'welcome'} />
      ) : bgTheme === '8bit_overworld' ? (
        <>
          <PokemonEnvironmentBackground soundEnabled={soundEnabled} isPortrait={isPortrait} />
          <DynamicWeatherSystem mode={weatherMode} showSelector={false} />
        </>
      ) : (
        <PokemonArenaBackground themeColor={currentTemplate.themeColor || '#ffcb05'} />
      )}

      {/* TOP HEADER: Minimalist Pokéball Left · Centered Event Title & Step Pills · Compact Settings/Fullscreen Right */}
      <header
        className={`w-full shrink-0 z-40 px-3 sm:px-6 pt-2.5 sm:pt-3.5 pb-1 grid grid-cols-[1fr_auto_1fr] items-start gap-2 transition-all duration-300 ${
          showControls ? 'opacity-100 translate-y-0' : 'opacity-0 -translate-y-4 pointer-events-none'
        }`}
      >
        {/* Left: Compact Pokéball Emblem (triple-tap unlocks Kiosk Mode) */}
        <button
          type="button"
          onClick={handlePokeballTap}
          title={isKioskMode ? 'Kiosk Mode active (triple-tap to unlock)' : 'PokéBooth Display'}
          className={`justify-self-start shrink-0 rounded-2xl bg-[#0d121d]/85 backdrop-blur-md border-2 border-[#ffcb05]/85 shadow-[0_4px_12px_rgba(0,0,0,0.5)] flex items-center justify-center cursor-default transition-all ${
            isFullscreen ? 'h-12 w-12 xl:h-14 xl:w-14' : 'h-9 w-9 sm:h-10 sm:w-10'
          }`}
        >
          <PokeballEmblem className={isFullscreen ? 'w-7 h-7 xl:w-8 xl:h-8' : 'w-5 h-5 sm:w-6 sm:h-6'} />
        </button>

        {/* Center: Compact Wedding Logo / Banner + Step Progress Pills (Welcome hero renders centered in <main>) */}
        <div className="justify-self-center flex flex-col items-center gap-2 sm:gap-2.5 min-w-0 max-w-[78vw]">
          {wizardStep !== 'welcome' && wizardStep !== 'mode' && (
            cardState.eventLogoUrl ? (
              <div className="flex flex-col items-center gap-1.5 sm:gap-2">
                <img
                  src={cardState.eventLogoUrl}
                  alt={cardState.coupleNames || 'Wedding Logo'}
                  draggable={false}
                  className={`w-auto object-contain transition-all duration-300 drop-shadow-[0_6px_18px_rgba(0,0,0,0.45)] ${
                    isFullscreen
                      ? 'h-[clamp(56px,10.5vh,120px)] max-w-[68vw]'
                      : 'h-[clamp(48px,9vh,92px)] max-w-[65vw]'
                  }`}
                />
              </div>
            ) : (cardState.coupleNames?.trim() || cardState.weddingDate?.trim()) && (
              <div className="flex flex-col sm:flex-row flex-wrap items-center justify-center gap-x-3.5 gap-y-1 bg-[#0d121d]/94 backdrop-blur-md border-[3px] border-[#ffcb05] px-5 sm:px-9 py-2.5 sm:py-3.5 rounded-2xl shadow-[0_0_26px_rgba(255,203,5,0.28),0_8px_24px_rgba(0,0,0,0.65)]">
                <div className="flex items-center gap-2.5 sm:gap-3">
                  <span className="text-[#ffcb05] text-xs sm:text-base md:text-lg" aria-hidden="true">★</span>
                  {cardState.coupleNames?.trim() && (
                    <span className="text-sm sm:text-lg md:text-2xl lg:text-[26px] xl:text-3xl text-white tracking-wider text-center leading-tight drop-shadow-[0_2px_0_#000]">
                      {cardState.coupleNames}
                    </span>
                  )}
                  <span className="text-[#ffcb05] text-xs sm:text-base md:text-lg" aria-hidden="true">★</span>
                </div>
                {cardState.coupleNames?.trim() && cardState.weddingDate?.trim() && (
                  <span className="hidden sm:inline text-amber-400/70 text-lg" aria-hidden="true">·</span>
                )}
                {cardState.weddingDate?.trim() && (
                  <span className="text-[10px] sm:text-xs md:text-sm lg:text-base xl:text-lg text-amber-300 tracking-widest">
                    {cardState.weddingDate}
                  </span>
                )}
              </div>
            )
          )}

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
              <div
                className={`flex items-center bg-[#0d121d]/85 backdrop-blur-md border border-white/20 rounded-xl shadow-[0_4px_14px_rgba(0,0,0,0.45)] ${
                  isFullscreen ? 'gap-2 px-3.5 py-1.5' : 'gap-1 sm:gap-1.5 px-2 sm:px-3 py-1'
                }`}
              >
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
                      className={`rounded-lg tracking-wide transition-colors ${
                        isFullscreen
                          ? 'px-3 py-1 text-[10px] sm:text-xs xl:text-sm'
                          : 'px-2 sm:px-2.5 py-0.5 text-[8px] sm:text-[9px]'
                      } ${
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
        </div>

        {/* Right: Minimalist Settings Gear Popover + Fullscreen Icon (or compact Unlock in Kiosk Mode) */}
        {isKioskMode ? (
          <button
            type="button"
            onClick={() => toggleKioskMode(false)}
            className="justify-self-end h-9 sm:h-10 px-2.5 rounded-2xl bg-[#0d121d]/75 hover:bg-[#161e30] backdrop-blur-md border-2 border-white/20 hover:border-amber-400/70 flex items-center gap-1.5 transition-colors cursor-pointer text-zinc-300 hover:text-amber-300 shadow-[0_4px_12px_rgba(0,0,0,0.45)] shrink-0"
            title="Unlock Kiosk Mode (or press Shift+K / triple-tap Pokéball)"
          >
            <Unlock className="w-3.5 h-3.5 text-amber-300" />
            <span className="hidden sm:inline text-[8px]">UNLOCK</span>
          </button>
        ) : (
          <div ref={settingsMenuRef} className="justify-self-end relative flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setIsSettingsMenuOpen((prev) => !prev)}
              aria-haspopup="menu"
              aria-expanded={isSettingsMenuOpen}
              className={`relative rounded-2xl bg-[#0d121d]/85 hover:bg-[#161e30] backdrop-blur-md border-2 border-white/20 hover:border-[#ffcb05] flex items-center justify-center text-zinc-200 hover:text-amber-300 transition-all cursor-pointer shadow-[0_4px_12px_rgba(0,0,0,0.5)] ${
                isFullscreen ? 'h-12 w-12 xl:h-14 xl:w-14' : 'h-9 w-9 sm:h-10 sm:w-10'
              }`}
              title="Booth Display Settings (Camera, Theme, Sound, Guide, Kiosk)"
            >
              <Settings className={isFullscreen ? 'w-5 h-5 xl:w-6 xl:h-6' : 'w-4 h-4'} />
              <span
                className={`absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border border-black ${
                  isSynced ? 'bg-emerald-400 shadow-[0_0_6px_#34d399]' : 'bg-amber-400'
                }`}
              />
            </button>

            <button
              type="button"
              onClick={toggleFullscreen}
              className={`rounded-2xl bg-[#0d121d]/85 hover:bg-amber-400 backdrop-blur-md border-2 border-amber-400/70 text-amber-300 hover:text-black flex items-center justify-center transition-all cursor-pointer shadow-[0_4px_12px_rgba(0,0,0,0.5)] ${
                isFullscreen ? 'h-12 w-12 xl:h-14 xl:w-14' : 'h-9 w-9 sm:h-10 sm:w-10'
              }`}
              title={isFullscreen ? 'Exit Fullscreen (F)' : 'Enter Fullscreen (F)'}
              aria-label="Toggle Fullscreen"
            >
              {isFullscreen ? (
                <Minimize2 className={isFullscreen ? 'w-5 h-5 xl:w-6 xl:h-6' : 'w-4 h-4'} />
              ) : (
                <Maximize2 className="w-4 h-4" />
              )}
            </button>

            {isSettingsMenuOpen && (
              <div
                role="menu"
                aria-label="Display settings"
                className="absolute right-0 top-full mt-2 w-72 max-w-[90vw] bg-[#0d121d]/96 backdrop-blur-md border-2 border-[#ffcb05] rounded-2xl shadow-[0_14px_34px_rgba(0,0,0,0.85)] p-3 z-50 space-y-3"
              >
                {/* Sync Status Row */}
                <div className="flex items-center justify-between px-1 pb-2 border-b border-white/15">
                  <span className="text-[9px] text-amber-300 uppercase">Booth Settings</span>
                  <span className="flex items-center gap-1.5 text-[8px] text-zinc-300">
                    <Radio className={`w-3 h-3 ${isSynced ? 'text-emerald-400' : 'text-amber-400'}`} />
                    {isSynced ? 'SYNCED' : 'SEARCHING'}
                  </span>
                </div>

                {/* Camera Mode */}
                <div className="space-y-1.5">
                  <span className="block text-[8px] text-sky-300 uppercase px-1">Camera Mode</span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {CAMERA_MODES.map((m) => {
                      const active = cameraMode === m && !selectedCameraDeviceId;
                      return (
                        <button
                          key={m}
                          type="button"
                          onClick={() => selectCameraMode(m, null)}
                          className={`py-2 px-1.5 rounded-xl border-2 text-[8px] uppercase cursor-pointer transition-colors ${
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
                </div>

                {/* Specific Camera Lenses */}
                {availableVideoDevices.length > 0 && (
                  <div className="space-y-1">
                    <span className="block text-[8px] text-zinc-400 uppercase px-1">
                      Cameras ({availableVideoDevices.length})
                    </span>
                    <div className="flex flex-col gap-1 max-h-36 overflow-y-auto pr-0.5">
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
                            className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl border text-left text-[8px] leading-relaxed cursor-pointer transition-colors ${
                              isSelected
                                ? 'bg-amber-400/20 border-[#ffcb05] text-white'
                                : 'bg-white/5 hover:bg-white/10 border-white/10 text-zinc-200'
                            }`}
                          >
                            <span className="truncate">{label}</span>
                            {isSelected && <Check className="w-3 h-3 text-amber-300 shrink-0" />}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Quick Toggles Grid */}
                <div className="grid grid-cols-2 gap-1.5 pt-2 border-t border-white/15">
                  <button
                    type="button"
                    onClick={() => setBgTheme((prev) => BG_THEMES[(BG_THEMES.indexOf(prev) + 1) % BG_THEMES.length])}
                    className="py-2 px-2.5 rounded-xl bg-purple-900/70 hover:bg-purple-800 border border-purple-400/70 flex items-center justify-center gap-1.5 text-[8px] text-purple-100 cursor-pointer"
                  >
                    <Palette className="w-3.5 h-3.5 shrink-0" />
                    <span>BG: {BG_THEME_LABELS[bgTheme]}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSoundEnabled((prev) => !prev)}
                    className="py-2 px-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 flex items-center justify-center gap-1.5 text-[8px] text-zinc-200 cursor-pointer"
                  >
                    {soundEnabled ? <Volume2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" /> : <VolumeX className="w-3.5 h-3.5 text-zinc-500 shrink-0" />}
                    <span>{soundEnabled ? 'SFX ON' : 'SFX OFF'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={toggleGestureCapture}
                    className={`col-span-2 py-2 px-2.5 rounded-xl border flex items-center justify-center gap-1.5 text-[8px] cursor-pointer ${
                      gestureCaptureEnabled
                        ? 'bg-cyan-900/70 border-cyan-400/70 text-cyan-100'
                        : 'bg-white/5 hover:bg-white/10 border-white/15 text-zinc-300'
                    }`}
                  >
                    <Hand className="w-3.5 h-3.5 shrink-0" />
                    <span>{gestureCaptureEnabled ? 'HANDS-FREE GESTURE: ON' : 'HANDS-FREE GESTURE: OFF'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setWizardStep((prev) => (prev === 'off' ? 'welcome' : 'off'));
                      setIsSettingsMenuOpen(false);
                    }}
                    className={`py-2 px-2.5 rounded-xl border flex items-center justify-center gap-1.5 text-[8px] cursor-pointer ${
                      wizardStep !== 'off'
                        ? 'bg-emerald-900/70 border-emerald-400/70 text-emerald-200'
                        : 'bg-white/5 hover:bg-white/10 border-white/15 text-zinc-200'
                    }`}
                  >
                    <BookOpen className="w-3.5 h-3.5 shrink-0" />
                    <span>{wizardStep !== 'off' ? 'GUIDE ON' : 'FREE MODE'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setIsSettingsMenuOpen(false);
                      toggleKioskMode(true);
                    }}
                    className="py-2 px-2.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/60 flex items-center justify-center gap-1.5 text-[8px] text-amber-200 cursor-pointer"
                  >
                    <Lock className="w-3.5 h-3.5 shrink-0" />
                    <span>KIOSK LOCK</span>
                  </button>

                  {bgTheme === '8bit_overworld' && (
                    <button
                      type="button"
                      onClick={() => {
                        const modes: WeatherMode[] = ['petals', 'leaves', 'clouds', 'rain'];
                        setWeatherMode(modes[(modes.indexOf(weatherMode) + 1) % modes.length]);
                      }}
                      className="col-span-2 py-2 px-2.5 rounded-xl bg-emerald-900/60 hover:bg-emerald-800 border border-emerald-400/60 flex items-center justify-center gap-1.5 text-[8px] text-emerald-200 cursor-pointer uppercase"
                    >
                      <CloudSun className="w-3.5 h-3.5 shrink-0" />
                      <span>Weather: {weatherMode}</span>
                    </button>
                  )}

                  {cardState.chromaKey?.enabled && (
                    <button
                      type="button"
                      onClick={() => {
                        const bgs = VIRTUAL_BACKGROUNDS.map((b) => b.id);
                        const currentBg = cardState.chromaKey?.backgroundId || 'viridian_forest';
                        const nextBg = bgs[(bgs.indexOf(currentBg) + 1) % bgs.length];
                        const updatedChroma = { ...cardState.chromaKey!, backgroundId: nextBg };
                        setCardState((prev) => ({ ...prev, chromaKey: updatedChroma }));
                        cardStateRef.current = { ...cardStateRef.current, chromaKey: updatedChroma };
                        broadcastDisplayMessage('SYNC_STATE', {
                          cardState: { ...cardStateRef.current, chromaKey: updatedChroma }
                        });
                        playTone(740, 0.08);
                      }}
                      className="col-span-2 py-2 px-2.5 rounded-xl bg-sky-900/60 hover:bg-sky-800 border border-sky-400/60 flex items-center justify-center gap-1.5 text-[8px] text-sky-200 cursor-pointer"
                    >
                      <ImageIcon className="w-3.5 h-3.5 shrink-0" />
                      <span>Backdrop: {VIRTUAL_BACKGROUNDS.find((b) => b.id === cardState.chromaKey?.backgroundId)?.name || 'Next'}</span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </header>

      {/* CENTER STAGE: SCALED 300 DPI CARD VIEW (hidden on Welcome so the animated meadow background shines!) */}
      <main className="relative z-10 flex-1 min-h-0 min-w-0 w-full h-full flex flex-col items-center justify-center px-3 sm:px-6 overflow-hidden">
        {wizardStep === 'welcome' || wizardStep === 'mode' ? (
          <div
            className={`w-full flex flex-col items-center justify-center z-20 ${
              isFullscreen
                ? 'gap-5 sm:gap-7 pb-[16vh]'
                : 'gap-4 sm:gap-5 pb-[14vh]'
            }`}
          >
            {cardState.eventLogoUrl ? (
              <div className="flex flex-col items-center justify-center gap-3 sm:gap-4">
                <img
                  src={cardState.eventLogoUrl}
                  alt={cardState.coupleNames || 'Wedding Logo'}
                  draggable={false}
                  className={`block mx-auto w-auto object-contain transition-all duration-300 drop-shadow-[0_6px_18px_rgba(0,0,0,0.45)] ${
                    isFullscreen
                      ? 'h-[clamp(140px,24vh,300px)] max-w-[76vw]'
                      : 'h-[clamp(104px,21vh,220px)] max-w-[78vw]'
                  }`}
                />
                {cardState.weddingDate?.trim() && (
                  <span
                    className={`rounded-full bg-[#0d121d]/88 backdrop-blur-md border-2 border-[#ffcb05] text-amber-300 tracking-widest text-center shadow-[0_4px_14px_rgba(0,0,0,0.5)] ${
                      isFullscreen
                        ? 'px-5 py-1.5 text-xs sm:text-sm md:text-base xl:text-lg'
                        : 'px-3.5 py-1 text-[10px] sm:text-xs md:text-sm'
                    }`}
                  >
                    {cardState.weddingDate}
                  </span>
                )}
              </div>
            ) : (cardState.coupleNames?.trim() || cardState.weddingDate?.trim()) && (
              <div className="flex flex-col sm:flex-row flex-wrap items-center justify-center gap-x-3.5 gap-y-1 bg-[#0d121d]/94 backdrop-blur-md border-[3px] border-[#ffcb05] px-5 sm:px-9 py-2.5 sm:py-3.5 rounded-2xl shadow-[0_0_26px_rgba(255,203,5,0.28),0_8px_24px_rgba(0,0,0,0.65)]">
                <div className="flex items-center gap-2.5 sm:gap-3">
                  <span className="text-[#ffcb05] text-xs sm:text-base md:text-lg" aria-hidden="true">★</span>
                  {cardState.coupleNames?.trim() && (
                    <span className="text-sm sm:text-lg md:text-2xl lg:text-[26px] xl:text-3xl text-white tracking-wider text-center leading-tight drop-shadow-[0_2px_0_#000]">
                      {cardState.coupleNames}
                    </span>
                  )}
                  <span className="text-[#ffcb05] text-xs sm:text-base md:text-lg" aria-hidden="true">★</span>
                </div>
                {cardState.coupleNames?.trim() && cardState.weddingDate?.trim() && (
                  <span className="hidden sm:inline text-amber-400/70 text-lg" aria-hidden="true">·</span>
                )}
                {cardState.weddingDate?.trim() && (
                  <span className="text-[10px] sm:text-xs md:text-sm lg:text-base xl:text-lg text-amber-300 tracking-widest">
                    {cardState.weddingDate}
                  </span>
                )}
              </div>
            )}

            {wizardStep === 'welcome' ? <button
              type="button"
              onClick={() => {
                if (soundEnabled) playTone(880, 0.1);
                setWizardStep('mode');
              }}
              className={`mt-2 sm:mt-4 bg-red-600 hover:bg-red-500 active:translate-x-1 active:translate-y-1 active:shadow-none text-white tracking-wider uppercase rounded-3xl border-4 border-black outline-2 outline-[#ffcb05] shadow-[6px_6px_0_#000] flex items-center justify-center gap-3.5 cursor-pointer transition-all leading-none ${
                isFullscreen
                  ? 'h-[clamp(68px,10vh,104px)] px-[clamp(40px,5.5vw,84px)] text-[clamp(16px,2vw,26px)]'
                  : 'h-16 sm:h-20 px-8 sm:px-14 text-sm sm:text-lg md:text-xl'
              }`}
            >
              <Sparkles className={`${isFullscreen ? 'w-7 h-7 xl:w-8 xl:h-8' : 'w-5 h-5 sm:w-6 sm:h-6'} text-[#ffcb05] shrink-0`} />
              <span>▶ TAP TO START</span>
            </button> : (
              <div className="w-full max-w-2xl grid grid-cols-1 sm:grid-cols-2 gap-4 mt-3">
                <button type="button" onClick={() => { if (soundEnabled) playTone(740, 0.08); setWizardStep('layout'); }} className="min-h-28 sm:min-h-36 rounded-3xl border-4 border-black outline-2 outline-[#ffcb05] bg-sky-700/95 hover:bg-sky-600 text-white shadow-[6px_6px_0_#000] flex flex-col items-center justify-center gap-2 cursor-pointer">
                  <LayoutGrid className="w-8 h-8 text-[#ffcb05]" />
                  <span className="text-sm sm:text-base font-black uppercase tracking-wider">Choose a Style</span>
                  <span className="text-[10px] sm:text-xs text-sky-100">Browse the card designs</span>
                </button>
                {cardState.enablePackOpening !== false && availableTemplates.length > 1 && <button type="button" onClick={() => { if (soundEnabled) playTone(880, 0.08); setWizardStep('layout'); setIsPackModalOpen(true); }} className="min-h-28 sm:min-h-36 rounded-3xl border-4 border-black outline-2 outline-[#ffcb05] bg-purple-700/95 hover:bg-purple-600 text-white shadow-[6px_6px_0_#000] flex flex-col items-center justify-center gap-2 cursor-pointer">
                  <Sparkles className="w-8 h-8 text-[#ffcb05]" />
                  <span className="text-sm sm:text-base font-black uppercase tracking-wider">Mystery Pack</span>
                  <span className="text-[10px] sm:text-xs text-purple-100">Rip a pack for a surprise style</span>
                </button>}
              </div>
            )}
          </div>
        ) : (
        /* Card Stage Container (Measures exact remaining height below Header) */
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

          {/* HANDS-FREE GESTURE CAPTURE HUD: shows gesture prompt & hold-to-snap progress bar */}
          {isGestureCaptureActive && (
            <div className="absolute top-3 left-1/2 -translate-x-1/2 z-30 pointer-events-none max-w-[92%]">
              <div
                className={`px-3 py-1.5 rounded-full backdrop-blur-md border-2 shadow-[0_4px_14px_rgba(0,0,0,0.55)] flex flex-col items-center gap-1 transition-all ${
                  gestureState.activeGesture
                    ? 'bg-emerald-950/90 border-[#ffcb05] text-amber-200 scale-105'
                    : gestureState.status === 'error'
                    ? 'bg-rose-950/85 border-rose-400/60 text-rose-200'
                    : 'bg-[#0d121d]/85 border-cyan-400/70 text-cyan-100'
                }`}
              >
                <span className="text-[8px] sm:text-[9px] tracking-wide whitespace-nowrap">
                  {gestureState.activeGesture
                    ? `${gestureState.label} · HOLD STILL!`
                    : gestureState.status === 'loading'
                    ? '✋ STARTING GESTURE SENSOR...'
                    : gestureState.status === 'error'
                    ? '✋ GESTURE SENSOR OFFLINE'
                    : !burstMode && gestureManualShots.length > 0
                    ? `SHOT ${gestureManualShots.length}/${BURST_SHOT_COUNT} DONE · ✋ GESTURE FOR SHOT ${gestureManualShots.length + 1}/${BURST_SHOT_COUNT}`
                    : '✋ WAVE / ✌️ PEACE / 👍 THUMBS UP'}
                </span>
                {gestureState.activeGesture && (
                  <div className="w-32 sm:w-40 h-1.5 rounded-full bg-black/60 overflow-hidden">
                    <div
                      className="h-full bg-[#ffcb05] transition-[width] duration-100"
                      style={{ width: `${Math.round(gestureState.progress * 100)}%` }}
                    />
                  </div>
                )}
              </div>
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
                  {isZero ? 'Cheese!' : burstProgress ? `Pose ${burstProgress.current}/${burstProgress.total}` : 'Smile!'}
                </span>
                {burstProgress && (
                  <span className="px-2 py-0.5 rounded-md bg-amber-400 text-black border-2 border-black text-[8px] sm:text-[9px] tracking-wider uppercase shadow-[2px_2px_0_#000]">
                    SHOT {burstProgress.current} OF {burstProgress.total}
                  </span>
                )}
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
        {/* SIDE-BY-SIDE 3-POSE PICKER + ACTIONS (Landscape Fullscreen Review — keeps the card huge!) */}
        {isReviewingPhoto && !isPortrait && burstShots.length > 1 && (
          <div
            className={`shrink-0 z-20 bg-[#0d121d]/94 backdrop-blur-md border-4 border-black outline-2 outline-[#ffcb05] rounded-3xl p-3.5 sm:p-4 shadow-[8px_8px_0_#000] flex flex-col gap-3 ${
              isFullscreen ? 'w-64 sm:w-72 lg:w-80 xl:w-96' : 'w-56 sm:w-64 lg:w-72'
            }`}
          >
            <span className="block text-center text-[9px] sm:text-[10px] text-[#ffcb05] uppercase tracking-wider">
              ★ Pick Best Pose ★
            </span>

            <div className="flex flex-col gap-2">
              {burstShots.map((shot, idx) => {
                const isSelected = selectedBurstIndex === idx;
                return (
                  <button
                    key={`side-burst-pose-${idx}`}
                    type="button"
                    disabled={isSavingCard}
                    onClick={() => {
                      uploadAndSelectBurstShot(idx);
                      if (soundEnabled) playTone(780, 0.06);
                    }}
                    className={`relative w-full aspect-[16/10] rounded-xl overflow-hidden border-2 transition-all cursor-pointer disabled:opacity-60 ${
                      isSelected
                        ? 'border-[#ffcb05] ring-2 ring-[#ffcb05]/70 scale-[1.02]'
                        : 'border-white/20 hover:border-white/60 opacity-75 hover:opacity-100'
                    }`}
                  >
                    <img
                      src={shot.uploadedUrl || shot.dataUrl}
                      alt={`Pose ${idx + 1}`}
                      className="w-full h-full object-cover"
                    />
                    <span
                      className={`absolute top-1.5 left-1.5 px-2 py-0.5 rounded text-[8px] uppercase border border-black ${
                        isSelected ? 'bg-[#ffcb05] text-black' : 'bg-black/75 text-white'
                      }`}
                    >
                      POSE #{idx + 1}
                    </span>
                    {isSelected && (
                      <span className="absolute bottom-1.5 right-1.5 w-6 h-6 rounded-full bg-emerald-500 border-2 border-black flex items-center justify-center text-white shadow">
                        <Check className="w-3.5 h-3.5 stroke-[3]" />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-col gap-2 pt-1">
              <button
                type="button"
                onClick={handleKeepPhoto}
                disabled={isSavingCard}
                className="w-full h-12 sm:h-14 px-4 bg-emerald-600 hover:bg-emerald-500 active:translate-y-0.5 text-white text-[10px] sm:text-xs tracking-wider uppercase rounded-2xl border-4 border-black shadow-[4px_4px_0_#000] flex items-center justify-center gap-2 cursor-pointer transition-all disabled:opacity-50"
              >
                <Check className="w-5 h-5 shrink-0" />
                <span className="truncate">{isSavingCard ? 'SAVING...' : 'LOOKS GOOD'}</span>
              </button>
              <button
                type="button"
                onClick={handleRetakePhoto}
                disabled={isSavingCard}
                className="w-full h-10 sm:h-11 px-4 bg-slate-800 hover:bg-slate-700 active:translate-y-0.5 text-zinc-200 hover:text-white text-[9px] sm:text-[10px] tracking-wider uppercase rounded-2xl border-2 border-white/25 flex items-center justify-center gap-2 cursor-pointer transition-all disabled:opacity-50"
              >
                <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                <span>RETAKE ALL 3</span>
              </button>
            </div>
          </div>
        )}
        </div>
        )}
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

      {/* BOTTOM ACTION & RETRO 8-BIT SHUTTER BAR (hidden on Welcome & in landscape 3-pose review) */}
      {wizardStep !== 'welcome' && wizardStep !== 'mode' && !(isReviewingPhoto && !isPortrait && burstShots.length > 1) && (
      <footer
        className={`w-full shrink-0 z-40 px-3 sm:px-6 pb-3 sm:pb-4 pt-1 flex items-center justify-center transition-all duration-300 ${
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
        <div className="w-full max-w-4xl mx-auto flex flex-col items-center justify-center gap-2">
          {/* Portrait / Narrow 3-Pose Picker above RETAKE / LOOKS GOOD */}
          {isReviewingPhoto && burstShots.length > 1 && (
            <div className="w-full max-w-lg bg-[#0d121d]/95 border-4 border-black outline-2 outline-[#ffcb05] rounded-2xl px-2.5 py-2 shadow-[6px_6px_0_#000] space-y-1.5">
              <span className="block text-center text-[8px] sm:text-[9px] text-[#ffcb05] uppercase tracking-wider">
                ★ Pick Your Best Pose ★
              </span>
              <div className="grid grid-cols-3 gap-2">
                {burstShots.map((shot, idx) => {
                  const isSelected = selectedBurstIndex === idx;
                  return (
                    <button
                      key={`burst-pose-${idx}`}
                      type="button"
                      disabled={isSavingCard}
                      onClick={() => {
                        uploadAndSelectBurstShot(idx);
                        if (soundEnabled) playTone(780, 0.06);
                      }}
                      className={`relative aspect-[4/3] rounded-xl overflow-hidden border-2 transition-all cursor-pointer disabled:opacity-60 ${
                        isSelected
                          ? 'border-[#ffcb05] ring-2 ring-[#ffcb05]/70 scale-[1.03]'
                          : 'border-white/25 hover:border-white/60 opacity-75 hover:opacity-100'
                      }`}
                    >
                      <img
                        src={shot.uploadedUrl || shot.dataUrl}
                        alt={`Pose ${idx + 1}`}
                        className="w-full h-full object-cover"
                      />
                      <span
                        className={`absolute top-1 left-1 px-1.5 py-0.5 rounded text-[8px] uppercase border border-black ${
                          isSelected ? 'bg-[#ffcb05] text-black' : 'bg-black/75 text-white'
                        }`}
                      >
                        #{idx + 1}
                      </span>
                      {isSelected && (
                        <span className="absolute bottom-1 right-1 w-5 h-5 rounded-full bg-emerald-500 border border-black flex items-center justify-center text-white">
                          <Check className="w-3 h-3 stroke-[3]" />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Single Non-Overlapping Action Row */}
          <div className="w-full flex flex-wrap items-center justify-center gap-2.5 sm:gap-3">
          {/* Left: Back button (in guided capture) OR Layout Picker + Text button (only in Free Mode) */}
          {wizardStep === 'capture' && !isReviewingPhoto && (!currentTemplate.hideTextOverlay || !isLayoutLockedByPack) && (
            <button
              type="button"
              onClick={() => setWizardStep(currentTemplate.hideTextOverlay ? 'layout' : 'customize')}
              className="h-12 sm:h-16 px-3.5 sm:px-5 bg-slate-800 hover:bg-slate-700 text-white text-[9px] sm:text-xs uppercase rounded-2xl border-4 border-black shadow-[4px_4px_0_#000] flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">BACK</span>
            </button>
          )}
          {wizardStep === 'off' && (
          <div className="flex items-center gap-2 shrink-0">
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
              className={`h-12 sm:h-16 flex items-center gap-2 bg-[#0d121d]/90 backdrop-blur-md px-3 sm:px-4 rounded-2xl border-2 transition-colors shadow-[0_4px_10px_rgba(0,0,0,0.5)] ${
                isLayoutLockedByPack
                  ? 'border-purple-400/80 cursor-default opacity-90'
                  : isLayoutPickerOpen
                  ? 'border-white hover:bg-[#161e30]/95 cursor-pointer'
                  : 'border-[#ffcb05] hover:bg-[#161e30]/95 cursor-pointer'
              }`}
            >
              <Layers className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-amber-300 shrink-0" />
              <span className="text-[10px] sm:text-xs text-amber-300 truncate max-w-[110px] sm:max-w-[160px]">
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

          {!currentTemplate.hideTextOverlay && (
            <button
              type="button"
              onClick={() => {
                setIsLayoutPickerOpen(false);
                setIsCustomizeOpen(true);
              }}
              title="Edit your card name & message"
              className="h-12 sm:h-16 flex items-center gap-1.5 sm:gap-2 bg-[#0d121d]/90 hover:bg-[#161e30]/95 backdrop-blur-md px-3 sm:px-4 rounded-2xl border-2 border-sky-400/80 hover:border-sky-300 text-sky-200 transition-colors cursor-pointer shadow-[0_4px_10px_rgba(0,0,0,0.5)] shrink-0"
            >
              <Pencil className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-sky-300 shrink-0" />
              <span className="hidden sm:inline text-[10px] sm:text-xs text-sky-200">
                TEXT
              </span>
            </button>
          )}
          </div>
          )}

          {isReviewingPhoto ? (
            <>
              <button
                type="button"
                onClick={handleRetakePhoto}
                disabled={isSavingCard}
                className="h-12 sm:h-16 px-4 sm:px-7 bg-slate-800 hover:bg-slate-700 active:translate-x-0.5 active:translate-y-0.5 text-white text-[10px] sm:text-xs md:text-sm tracking-wider uppercase rounded-2xl border-4 border-black shadow-[4px_4px_0_#000] flex items-center justify-center gap-2 cursor-pointer transition-all disabled:opacity-50 shrink-0"
              >
                <RotateCcw className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
                <span>RETAKE</span>
              </button>
              <button
                type="button"
                onClick={handleKeepPhoto}
                disabled={isSavingCard}
                className="h-12 sm:h-16 px-5 sm:px-8 bg-emerald-600 hover:bg-emerald-500 active:translate-x-0.5 active:translate-y-0.5 text-white text-[10px] sm:text-xs md:text-sm tracking-wider uppercase rounded-2xl border-4 border-black shadow-[4px_4px_0_#000] flex items-center justify-center gap-2 cursor-pointer transition-all disabled:opacity-50 shrink-0"
              >
                <Check className="w-5 h-5 sm:w-6 sm:h-6 shrink-0" />
                <span>{isSavingCard ? 'SAVING...' : 'LOOKS GOOD'}</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={triggerSnap}
                disabled={cardState.countdownSeconds !== null || burstProgress !== null}
                className="h-12 sm:h-16 px-4 sm:px-7 bg-red-600 hover:bg-red-500 active:bg-red-700 active:translate-x-1 active:translate-y-1 active:shadow-none text-white text-xs sm:text-sm md:text-base tracking-wider uppercase rounded-2xl border-4 border-black shadow-[4px_4px_0_#000] flex items-center justify-center gap-2 sm:gap-3 cursor-pointer transition-all disabled:opacity-50 shrink-0 max-w-full"
              >
                <Camera className="w-5 h-5 sm:w-6 sm:h-6 shrink-0" />
                <span className="truncate">
                  {burstProgress
                    ? cardState.countdownSeconds === 0
                      ? `SHOT ${burstProgress.current}/${burstProgress.total}!`
                      : `SHOT ${burstProgress.current}/${burstProgress.total} · ${cardState.countdownSeconds ?? 0}S`
                    : cardState.countdownSeconds !== null
                    ? cardState.countdownSeconds === 0
                      ? 'CHEESE!'
                      : `READY IN ${cardState.countdownSeconds}S...`
                    : burstMode
                    ? `▶ 3-SHOT BURST (${timerSeconds}S)`
                    : gestureManualShots.length > 0
                    ? `▶ SHOT ${gestureManualShots.length + 1}/${BURST_SHOT_COUNT}`
                    : '▶ SNAP SHOT 1/3'}
                </span>
                <span className="hidden lg:inline-block text-[10px] opacity-90 bg-black/40 px-2 py-0.5 rounded border border-white/40 shrink-0">
                  SPACE
                </span>
              </button>
              {!burstMode && gestureManualShots.length > 0 && (
                <button
                  type="button"
                  onClick={finishGestureShotsEarly}
                  disabled={cardState.countdownSeconds !== null || burstProgress !== null}
                  title="Stop taking more shots and pick from the photos already taken"
                  className="h-12 sm:h-16 px-3 sm:px-4 bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] sm:text-xs uppercase rounded-2xl border-4 border-black shadow-[4px_4px_0_#000] flex items-center justify-center gap-1.5 cursor-pointer shrink-0 disabled:opacity-50"
                >
                  <Check className="w-4 h-4 shrink-0" />
                  <span>DONE ({gestureManualShots.length})</span>
                </button>
              )}
              <button
                type="button"
                onClick={toggleBurstMode}
                disabled={cardState.countdownSeconds !== null || burstProgress !== null}
                title={
                  burstMode
                    ? 'Auto 3-Shot Burst ON (5s per shot). Click to disable and trigger each of the 3 shots with hand gestures.'
                    : 'Auto Burst OFF — trigger each of the 3 shots with a hand gesture (click to turn Auto Burst back on).'
                }
                className={`h-12 sm:h-16 px-3 sm:px-3.5 text-[10px] sm:text-xs rounded-2xl border-4 border-black shadow-[4px_4px_0_#000] flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-colors shrink-0 disabled:opacity-50 ${
                  burstMode
                    ? 'bg-emerald-700 hover:bg-emerald-600 text-white outline-2 outline-emerald-300/80'
                    : 'bg-[#0d121d]/95 hover:bg-[#1a2234] text-cyan-200 outline-2 outline-cyan-400/60'
                }`}
              >
                <span className="text-xs sm:text-sm font-bold">{burstMode ? '3×' : '✋3×'}</span>
                <span className="text-[7px] sm:text-[8px] uppercase">{burstMode ? 'BURST' : 'PER SHOT'}</span>
              </button>
              <button
                type="button"
                onClick={cycleTimerSeconds}
                disabled={cardState.countdownSeconds !== null || burstProgress !== null}
                title={`Countdown timer: ${timerSeconds === 0 ? 'Instant' : `${timerSeconds} seconds`} (click to change)`}
                className="h-12 sm:h-16 px-3 sm:px-3.5 bg-[#0d121d]/95 hover:bg-[#1a2234] text-amber-300 text-[10px] sm:text-xs rounded-2xl border-4 border-black outline-2 outline-amber-400/70 shadow-[4px_4px_0_#000] flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-colors shrink-0 disabled:opacity-50"
              >
                <Timer className="w-4 h-4 sm:w-5 sm:h-5" />
                <span>{timerSeconds === 0 ? 'NOW' : `${timerSeconds}S`}</span>
              </button>
              <button
                type="button"
                onClick={toggleGestureCapture}
                disabled={cardState.countdownSeconds !== null || burstProgress !== null}
                title={
                  gestureCaptureEnabled
                    ? 'Hands-Free Gesture Capture ON: hold Open Hand, Peace Sign, or Thumbs Up to snap'
                    : 'Hands-Free Gesture Capture OFF (click to enable)'
                }
                className={`h-12 sm:h-16 px-3 sm:px-3.5 text-[10px] sm:text-xs rounded-2xl border-4 border-black shadow-[4px_4px_0_#000] flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-colors shrink-0 disabled:opacity-50 ${
                  gestureCaptureEnabled
                    ? 'bg-cyan-700 hover:bg-cyan-600 text-white outline-2 outline-cyan-300/80'
                    : 'bg-[#0d121d]/95 hover:bg-[#1a2234] text-zinc-300 outline-2 outline-white/25'
                }`}
              >
                <Hand className="w-4 h-4 sm:w-5 sm:h-5" />
                <span className="text-[7px] sm:text-[8px] uppercase">{gestureCaptureEnabled ? 'AUTO' : 'HAND'}</span>
              </button>
            </>
          )}
          </div>
        </div>
        </>
        )}
      </footer>
      )}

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

      {/* STEP 0: Welcome is rendered cleanly inline in <main> so the animated meadow background is 100% visible */}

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
                    2. Edit &amp; Get Card
                  </span>
                  {completedCard.qrDataUrl && (
                    <img
                      src={completedCard.qrDataUrl}
                      alt="Scan to adjust photo, edit text, and download your card"
                      className="w-44 h-44 sm:w-48 sm:h-48 bg-white rounded-xl p-2 object-contain"
                    />
                  )}
                  <span className="text-[9px] text-zinc-200">
                    Adjust Photo, Text &amp; Save
                  </span>
                </div>
              </div>
            ) : (
              <>
                {completedCard.qrDataUrl && (
                  <img
                    src={completedCard.qrDataUrl}
                    alt="Scan to adjust photo, edit text, and download your card"
                    className="mx-auto w-56 h-56 sm:w-64 sm:h-64 bg-white rounded-2xl p-2.5 object-contain"
                  />
                )}
                <span className="block text-[10px] sm:text-xs text-sky-300 uppercase leading-relaxed">
                  Scan QR with your phone to adjust your photo, edit card text &amp; download!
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
            Scan to edit &amp; download
          </span>
        </button>
      ))}
    </div>
  );
};

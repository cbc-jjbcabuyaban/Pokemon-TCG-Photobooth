/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import templateConfigData from '../config/templates.json';
import { CardState, CardTemplateConfig, RenderedCardRecord } from '../types/card';
import { renderCardToCanvas } from '../utils/canvasRenderer';
import { CARD_WIDTH_PX, CARD_HEIGHT_PX, CARD_CORNER_RADIUS_CSS } from '../utils/cardLogic';
import { subscribeDisplaySync, broadcastDisplayMessage } from '../utils/displaySync';
import { CameraMirror, MirrorStatus } from '../utils/cameraMirror';
import { PokemonEnvironmentBackground } from './PokemonEnvironment';
import { PokemonArenaBackground } from './PokemonArenaBackground';
import { SkyMeadowBackground } from './SkyMeadowBackground';
import { DynamicWeatherSystem, WeatherMode } from './DynamicWeatherSystem';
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
  CameraOff
} from 'lucide-react';

type BgTheme = 'sky_meadow' | '8bit_overworld' | 'arena';

/** Which camera this screen uses. "off" = mirror only: no camera, never takes photos. */
type CameraMode = 'front' | 'back' | 'off';
const CAMERA_MODES: CameraMode[] = ['front', 'back', 'off'];
const CAMERA_MODE_LABELS: Record<CameraMode, string> = { front: 'FRONT', back: 'BACK', off: 'CAM OFF' };
const CAMERA_MODE_KEY = 'pokebooth_display_camera';

function initialCameraMode(): CameraMode {
  if (typeof window === 'undefined') return 'front';
  const fromUrl = new URLSearchParams(window.location.search).get('camera');
  if (fromUrl === 'front' || fromUrl === 'back' || fromUrl === 'off') return fromUrl;
  try {
    const saved = localStorage.getItem(CAMERA_MODE_KEY);
    if (saved === 'front' || saved === 'back' || saved === 'off') return saved;
  } catch {}
  return 'front';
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

  const [currentTemplate, setCurrentTemplate] = useState<CardTemplateConfig>(defaultTemplates[0]);
  const [photoImage, setPhotoImage] = useState<HTMLImageElement | null>(null);
  const [completedCard, setCompletedCard] = useState<{
    record: RenderedCardRecord;
    qrDataUrl?: string;
    downloadUrl?: string;
  } | null>(null);

  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [isSynced, setIsSynced] = useState<boolean>(false);
  const [showControls, setShowControls] = useState<boolean>(true);
  // Guest camera: why it isn't running (shown on screen), and a counter to retry it
  const [cameraStatus, setCameraStatus] = useState<{ state: 'starting' | 'ready' | 'error' | 'off'; message?: string }>({ state: 'starting' });
  const [cameraMode, setCameraMode] = useState<CameraMode>(initialCameraMode);
  const cameraModeRef = useRef<CameraMode>(cameraMode);
  cameraModeRef.current = cameraMode;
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

  // Keyboard shortcut listener for F (fullscreen) & Space (trigger snapshot)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        toggleFullscreen();
      } else if (e.code === 'Space') {
        e.preventDefault();
        broadcastDisplayMessage('GUEST_TRIGGER_SNAP');
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [toggleFullscreen]);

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
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              width: { ideal: 1920 },
              height: { ideal: 1080 },
              // phones/tablets: front = selfie camera, back = main camera
              facingMode: { ideal: cameraMode === 'back' ? 'environment' : 'user' }
            },
            audio: false
          });
        } catch (err) {
          const name = (err as { name?: string })?.name;
          if (name === 'NotAllowedError' || name === 'SecurityError') throw err;
          // Some cameras reject the preferred resolution: keep the chosen side, any size
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: cameraMode === 'back' ? 'environment' : 'user' } },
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
        mirrorRef.current?.setCamera(stream, cameraMode === 'back' ? 'back' : 'front');
      } catch (err) {
        if (!cancelled) setCameraStatus({ state: 'error', message: explain(err) });
      }
    }

    initCamera();

    return () => {
      cancelled = true;
      mirrorRef.current?.stopViewer();
      mirrorRef.current?.setCamera(null, 'front');
      if (stream) stream.getTracks().forEach((t) => t.stop());
    };
  }, [cameraAttempt, cameraMode]);

  const cycleCameraMode = useCallback(() => {
    setCameraMode((prev) => {
      const next = CAMERA_MODES[(CAMERA_MODES.indexOf(prev) + 1) % CAMERA_MODES.length];
      try {
        localStorage.setItem(CAMERA_MODE_KEY, next);
      } catch {}
      return next;
    });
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
        if (msg.payload.template) {
          setCurrentTemplate(msg.payload.template);
          currentTemplateRef.current = msg.payload.template;
        } else if (msg.payload.cardState?.templateId) {
          const tId = msg.payload.cardState.templateId;
          const matched = defaultTemplates.find((t) => t.id === tId);
          if (matched) {
            setCurrentTemplate(matched);
            currentTemplateRef.current = matched;
          }
        }
        const targetPhotoUrl = msg.payload.photoUrl !== undefined
          ? msg.payload.photoUrl
          : msg.payload.cardState?.photoUrl;
        // undefined = photo unchanged (e.g. a capture still uploading); null = no photo
        if (targetPhotoUrl !== undefined) syncPhoto(targetPhotoUrl);
      } else if (msg.type === 'START_COUNTDOWN' && msg.payload) {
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
        cardDirtyRef.current = true;
        setCompletedCard({
          record: msg.payload.renderedCard,
          qrDataUrl: msg.payload.qrDataUrl,
          downloadUrl: msg.payload.downloadUrl
        });

        if (soundEnabled) playVictoryFanfare();

        if (celebrationTimeoutRef.current) clearTimeout(celebrationTimeoutRef.current);
        celebrationTimeoutRef.current = setTimeout(() => {
          setCompletedCard(null);
        }, 12000);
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
                broadcastDisplayMessage('GUEST_PHOTO_CAPTURED', {
                  photoUrl: dataUrl,
                  filename
                });
              });
          }
        }
      } else if (msg.type === 'PING') {
        broadcastDisplayMessage('PONG');
      }
    });

    return () => {
      unsubscribe();
      if (celebrationTimeoutRef.current) clearTimeout(celebrationTimeoutRef.current);
    };
  }, [syncPhoto, soundEnabled]);

  // Set when anything shown on the card changes, so the render loop redraws once
  const cardDirtyRef = useRef(true);

  useEffect(() => {
    cardStateRef.current = cardState;
    currentTemplateRef.current = currentTemplate;
    photoImageRef.current = photoImage;
    cardDirtyRef.current = true;
  }, [cardState, currentTemplate, photoImage]);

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
        // The guest screen decides live view itself: the camera shows while guests pose
        // (no photo yet, or during the countdown); otherwise the photo or default art shows.
        const cs = cardStateRef.current;
        const photoSaved = Boolean(currentPhotoUrlRef.current && currentPhotoUrlRef.current === savedPhotoUrlRef.current);
        const counting = cs.countdownSeconds !== null && cs.countdownSeconds !== undefined;
        const live = Boolean(videoEl && (!photoImageRef.current || photoSaved || counting));
        if (ctx && (live || cardDirtyRef.current || now - lastDraw > 250)) {
          cardDirtyRef.current = false;
          lastDraw = now;
          renderCardToCanvas(
            ctx,
            { ...cs, isLiveViewActive: live, isMirrorMode: facing === 'front' && cs.isMirrorMode },
            currentTemplateRef.current,
            photoSaved ? null : photoImageRef.current,
            videoEl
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
      className="relative w-screen h-screen bg-[#06080f] text-white overflow-hidden flex flex-col items-center justify-between font-sans select-none cursor-default"
    >
      {/* Offscreen camera feeds (not display:none so hardware video decoding stays active) */}
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        className="fixed -left-[9999px] top-0 w-px h-px opacity-0 pointer-events-none"
      />
      {/* Live picture received from the camera screen (mirror screens) */}
      <video
        ref={mirrorVideoRef}
        autoPlay
        playsInline
        muted
        className="fixed -left-[9999px] top-0 w-px h-px opacity-0 pointer-events-none"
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
        {/* Left: Event Brand & Guest Inscription */}
        <div className="flex items-center gap-2.5 sm:gap-4 bg-[#0d121d]/90 backdrop-blur-md px-3 sm:px-5 py-2 sm:py-2.5 rounded-2xl border-2 sm:border-3 border-[#ffcb05] shadow-[0_4px_12px_rgba(0,0,0,0.6)]">
          <PokeballEmblem className="w-6 h-6 sm:w-8 sm:h-8" />
          <div className="flex flex-col">
            <div className="flex items-center gap-2">
              <span className="text-[10px] sm:text-xs font-pixel text-amber-300 tracking-wider uppercase">
                POKÉMON TCG
              </span>
              <span className="hidden sm:inline-block text-[9px] sm:text-[10px] font-pixel bg-blue-600 text-white px-2 py-0.5 rounded border border-blue-400">
                LV.100 GUEST
              </span>
            </div>
            <span className="text-xs sm:text-sm md:text-base font-bold text-white truncate max-w-[180px] sm:max-w-[340px]">
              {cardState.guestName || 'Wedding Celebration'}
            </span>
          </div>
        </div>

        {/* Right: Broadcast Link Status & System Controls */}
        <div className="flex items-center gap-2 sm:gap-2.5 bg-[#0d121d]/90 backdrop-blur-md px-2.5 sm:px-4 py-2 sm:py-2.5 rounded-2xl border-2 border-white/20 shadow-[0_4px_12px_rgba(0,0,0,0.6)]">
          {/* Wireless Link Indicator */}
          <div
            className="flex items-center gap-1.5 sm:gap-2 px-2 py-1 rounded-lg bg-black/50 text-[10px] sm:text-xs font-pixel"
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
            <span className="hidden xl:inline text-[9px] font-pixel uppercase">
              {weatherMode}
            </span>
          </button>
          )}

          {/* Camera selection for this screen: Front / Back / Off (mirror only) */}
          <button
            type="button"
            onClick={cycleCameraMode}
            className={`h-8 sm:h-9 px-2 sm:px-3 rounded-xl border-2 flex items-center gap-1.5 transition-colors cursor-pointer shadow ${
              cameraMode === 'off'
                ? 'bg-zinc-800/90 hover:bg-zinc-700 border-zinc-500 text-zinc-300'
                : 'bg-sky-900/80 hover:bg-sky-800 border-sky-400 text-sky-100'
            }`}
            title="Camera on this screen: Front, Back, or Off (mirror only, never takes photos)"
          >
            {cameraMode === 'off' ? <CameraOff className="w-3.5 h-3.5" /> : <SwitchCamera className="w-3.5 h-3.5" />}
            <span className="text-[9px] sm:text-[10px] font-pixel">{CAMERA_MODE_LABELS[cameraMode]}</span>
          </button>

          {/* Theme Mode Toggle (8-Bit Overworld vs Dark Stadium Arena) */}
          <button
            type="button"
            onClick={() => setBgTheme((prev) => BG_THEMES[(BG_THEMES.indexOf(prev) + 1) % BG_THEMES.length])}
            className="h-8 sm:h-9 px-2 sm:px-3 rounded-xl bg-purple-900/80 hover:bg-purple-800 border-2 border-purple-400 flex items-center gap-1.5 transition-colors cursor-pointer text-purple-200 shadow"
            title="Change background (Sky / 8-Bit / Arena)"
          >
            <Palette className="w-3.5 h-3.5 text-purple-300" />
            <span className="hidden lg:inline text-[9px] sm:text-[10px] font-pixel">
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
              <span className="hidden xl:inline text-[10px] font-medium text-zinc-200">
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

          {/* Fullscreen Button */}
          <button
            type="button"
            onClick={toggleFullscreen}
            className="h-8 sm:h-9 px-2.5 sm:px-3 rounded-xl bg-amber-400 hover:bg-amber-300 text-black font-extrabold text-xs flex items-center gap-1.5 transition-colors cursor-pointer shadow-md"
            title="Toggle Fullscreen (F)"
          >
            {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline font-pixel text-[9px]">
              {isFullscreen ? 'EXIT' : 'FULL'}
            </span>
          </button>
        </div>
      </header>

      {/* CENTER STAGE: PERSISTENT BRIDE & GROOM BANNER + SCALED 300 DPI CARD VIEW */}
      <main className="relative z-10 flex-1 min-h-0 min-w-0 w-full h-full flex flex-col items-center justify-center px-3 sm:px-6 gap-2.5 sm:gap-4 overflow-hidden">
        {/* Always-Visible Bride & Groom Event Title (Updates Live from Main Screen) */}
        {(cardState.coupleNames?.trim() || cardState.weddingDate?.trim()) && (
          <div className="shrink-0 z-20 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 bg-[#0d121d]/92 backdrop-blur-md border-2 border-[#ffcb05] px-4 sm:px-7 py-2 sm:py-2.5 rounded-2xl shadow-[0_8px_24px_rgba(0,0,0,0.65)] max-w-[92vw]">
            {cardState.coupleNames?.trim() && (
              <span className="text-sm sm:text-lg md:text-2xl font-bold text-white tracking-wide text-center">
                {cardState.coupleNames}
              </span>
            )}
            {cardState.coupleNames?.trim() && cardState.weddingDate?.trim() && (
              <span className="text-amber-400/70" aria-hidden="true">·</span>
            )}
            {cardState.weddingDate?.trim() && (
              <span className="text-[11px] sm:text-xs md:text-sm font-pixel text-amber-300 tracking-wider">
                {cardState.weddingDate}
              </span>
            )}
          </div>
        )}

        {/* Card Stage Container (Measures exact remaining height below Bride & Groom Banner) */}
        <div
          ref={containerRef}
          className="relative flex-1 min-h-0 min-w-0 w-full flex items-center justify-center overflow-hidden"
        >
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

          {/* Mirror screen: connection state to the camera screen */}
          {cameraMode === 'off' && mirrorStatus !== 'live' && (
            <div className="absolute top-3 left-3 z-30 max-w-[75%] px-2.5 py-1.5 rounded-lg bg-slate-950/85 border border-white/20 text-[10px] sm:text-xs text-white leading-snug pointer-events-none">
              {mirrorStatus === 'backup'
                ? 'Backup preview via the server (slower). This Wi-Fi blocks a direct link to the camera screen.'
                : 'Looking for the camera screen… open /display with its camera on.'}
            </div>
          )}

          {/* Camera problem / missed capture: shown over the card so the operator sees why */}
          {(cameraStatus.state === 'error' || captureNotice) && (
            <div className="absolute left-3 right-3 bottom-3 z-40 rounded-xl border-2 border-amber-400 bg-[#0d121d]/95 px-3 py-2.5 shadow-lg text-left">
              {captureNotice && <p className="text-xs sm:text-sm font-semibold text-amber-300">{captureNotice}</p>}
              {cameraStatus.state === 'error' && (
                <div className="flex items-start gap-3">
                  <p className="flex-1 text-xs sm:text-sm text-white leading-snug">{cameraStatus.message}</p>
                  <button
                    type="button"
                    onClick={() => setCameraAttempt((n) => n + 1)}
                    className="shrink-0 px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-black text-xs font-bold cursor-pointer"
                  >
                    Retry
                  </button>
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
                    <span className="text-2xl sm:text-3xl md:text-4xl font-pixel text-amber-300 drop-shadow-[0_2px_0_#000]">
                      {sec}
                    </span>
                  )}
                </div>
                <span className="px-2 py-0.5 rounded-md bg-slate-950/80 text-[9px] sm:text-[10px] font-pixel text-white tracking-wider uppercase">
                  {isZero ? 'Cheese!' : 'Smile!'}
                </span>
              </div>
            );
          })()}
        </div>
        </div>
      </main>

      {/* BOTTOM ACTION & RETRO 8-BIT SHUTTER BAR */}
      <footer
        className={`w-full shrink-0 z-40 px-3 sm:px-6 py-2.5 sm:py-4 flex items-center justify-between gap-2 sm:gap-4 transition-all duration-300 ${
          showControls ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-4 pointer-events-none'
        }`}
      >
        {/* Left: Card Template & Specs */}
        <div className="flex items-center gap-2 sm:gap-3 bg-[#0d121d]/90 backdrop-blur-md px-3 sm:px-4 py-2 rounded-2xl border-2 border-[#ffcb05] shadow-[0_4px_10px_rgba(0,0,0,0.5)] shrink-0">
          <span className="text-[10px] sm:text-xs font-pixel text-amber-300">
            {currentTemplate.name.toUpperCase()}
          </span>
          <span className="text-zinc-600 hidden sm:inline">·</span>
          <span className="text-xs text-zinc-300 font-bold hidden sm:inline">
            {cardState.hp || 'Bride & Groom'}
          </span>
        </div>

        {/* Center: Large High-Contrast 8-Bit Interactive Shutter Button */}
        <div className="flex items-center justify-center flex-1 max-w-sm sm:max-w-md px-1">
          <button
            type="button"
            onClick={() => broadcastDisplayMessage('GUEST_TRIGGER_SNAP')}
            disabled={cardState.countdownSeconds !== null}
            className="w-full h-12 sm:h-16 px-4 sm:px-8 bg-red-600 hover:bg-red-500 active:bg-red-700 active:translate-x-1 active:translate-y-1 active:shadow-none text-white font-pixel text-xs sm:text-sm md:text-base tracking-wider uppercase rounded-2xl border-4 border-black shadow-[4px_4px_0_#000] flex items-center justify-center gap-2 sm:gap-3 cursor-pointer transition-all disabled:opacity-50"
          >
            <Camera className="w-5 h-5 sm:w-6 sm:h-6 shrink-0" />
            <span className="truncate">
              {cardState.countdownSeconds !== null
                ? cardState.countdownSeconds === 0
                  ? 'CHEESE!'
                  : `READY IN ${cardState.countdownSeconds}S...`
                : '▶ SNAP PHOTO'}
            </span>
            <span className="hidden md:inline-block text-[10px] font-pixel opacity-90 bg-black/40 px-2 py-0.5 rounded border border-white/40 shrink-0">
              SPACE
            </span>
          </button>
        </div>

        {/* Right: Print Specification Badge */}
        <div className="flex items-center gap-2 bg-[#0d121d]/90 backdrop-blur-md px-3 sm:px-4 py-2 rounded-2xl border-2 border-white/20 shadow-[0_4px_10px_rgba(0,0,0,0.5)] shrink-0">
          <span className="text-[10px] sm:text-xs text-zinc-300 font-pixel">
            300 DPI
          </span>
          <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 shadow-[0_0_6px_#34d399]" />
        </div>
      </footer>

      {/* SAVED NOTICE: small corner card with the download QR. Not blocking: the guest
          screen is already back in capture mode behind it. Tap to close. */}
      {completedCard && (
        <button
          type="button"
          onClick={() => setCompletedCard(null)}
          className="fixed z-50 right-3 sm:right-6 bottom-24 sm:bottom-28 w-44 sm:w-56 bg-[#101626]/95 border-4 border-black outline-2 outline-[#ffcb05] rounded-2xl p-3 sm:p-4 text-center shadow-[6px_6px_0_#000] cursor-pointer animate-in fade-in slide-in-from-right-4 duration-200"
          title="Close"
        >
          <span className="block text-[9px] sm:text-[10px] font-pixel text-amber-300 uppercase tracking-wider">
            ★ Card saved ★
          </span>
          <span className="block mt-1 text-xs sm:text-sm font-bold text-white truncate">
            {completedCard.record.guestName}
          </span>
          {completedCard.qrDataUrl && (
            <img
              src={completedCard.qrDataUrl}
              alt="Scan to download your card"
              className="mt-2 w-full aspect-square bg-white rounded-lg p-1.5 object-contain"
            />
          )}
          <span className="block mt-2 text-[9px] sm:text-[10px] font-pixel text-sky-300 uppercase">
            Scan to download
          </span>
        </button>
      )}
    </div>
  );
};

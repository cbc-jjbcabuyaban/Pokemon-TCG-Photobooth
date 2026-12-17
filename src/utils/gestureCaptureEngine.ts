/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useRef, useState } from 'react';
import { FilesetResolver, GestureRecognizer } from '@mediapipe/tasks-vision';

export type GestureSensorStatus = 'idle' | 'loading' | 'ready' | 'error';

export type SupportedCaptureGesture = 'Open_Palm' | 'Victory' | 'Thumb_Up';

export interface GestureDetectionState {
  status: GestureSensorStatus;
  activeGesture: SupportedCaptureGesture | null;
  label: string | null;
  /** 0..1 hold progress before triggering capture */
  progress: number;
  errorMessage: string | null;
}

const SUPPORTED_GESTURES: Record<SupportedCaptureGesture, string> = {
  Open_Palm: '✋ Open Hand',
  Victory: '✌️ Peace Sign',
  Thumb_Up: '👍 Thumbs Up'
};

const MIN_CONFIDENCE = 0.62;
const HOLD_DURATION_MS = 900; // hold steady for 0.9s to prevent accidental triggers
const FLICKER_GRACE_MS = 240; // allow brief 1-2 frame dropout without resetting hold
const DETECT_INTERVAL_MS = 110; // ~9 FPS detection keeps CPU/GPU light
const TRIGGER_COOLDOWN_MS = 3800; // cooldown after firing a snap

let recognizerInstance: GestureRecognizer | null = null;
let recognizerPromise: Promise<GestureRecognizer | null> | null = null;
let lastVideoTimestamp = -1;

/** Lazily initializes a singleton MediaPipe GestureRecognizer (GPU with CPU fallback). */
export async function initGestureRecognizer(): Promise<GestureRecognizer | null> {
  if (recognizerInstance) return recognizerInstance;
  if (recognizerPromise) return recognizerPromise;

  recognizerPromise = (async () => {
    try {
      const vision = await FilesetResolver.forVisionTasks(
        'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/wasm'
      );
      const modelAssetPath =
        'https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task';

      try {
        recognizerInstance = await GestureRecognizer.createFromOptions(vision, {
          baseOptions: { modelAssetPath, delegate: 'GPU' },
          runningMode: 'VIDEO',
          numHands: 2
        });
      } catch {
        recognizerInstance = await GestureRecognizer.createFromOptions(vision, {
          baseOptions: { modelAssetPath, delegate: 'CPU' },
          runningMode: 'VIDEO',
          numHands: 2
        });
      }
      return recognizerInstance;
    } catch (err) {
      console.warn('[GestureCapture] Could not initialize MediaPipe GestureRecognizer:', err);
      recognizerPromise = null;
      return null;
    }
  })();

  return recognizerPromise;
}

interface UseGestureCaptureOptions {
  /** Whether the user turned on hands-free gesture capture. */
  enabled: boolean;
  /** Whether the screen is currently ready to accept a capture trigger (e.g. live camera, not counting down or reviewing). */
  active: boolean;
  /** Returns the currently active live HTMLVideoElement to analyze. */
  getVideoElement: () => HTMLVideoElement | null;
  /** Called once a supported gesture has been held steadily for HOLD_DURATION_MS. */
  onTrigger: (gesture: SupportedCaptureGesture) => void;
}

/**
 * Watches the live video feed at ~9 FPS for a held Open Hand (✋), Peace Sign (✌️),
 * or Thumbs Up (👍) gesture and fires `onTrigger` hands-free.
 */
export function useGestureCapture({
  enabled,
  active,
  getVideoElement,
  onTrigger
}: UseGestureCaptureOptions): GestureDetectionState {
  const [state, setState] = useState<GestureDetectionState>({
    status: 'idle',
    activeGesture: null,
    label: null,
    progress: 0,
    errorMessage: null
  });

  const getVideoRef = useRef(getVideoElement);
  getVideoRef.current = getVideoElement;
  const onTriggerRef = useRef(onTrigger);
  onTriggerRef.current = onTrigger;

  useEffect(() => {
    if (!enabled) {
      setState({
        status: 'idle',
        activeGesture: null,
        label: null,
        progress: 0,
        errorMessage: null
      });
      return;
    }

    let cancelled = false;
    let timerId: number | null = null;
    let holdStartAt: number | null = null;
    let heldGesture: SupportedCaptureGesture | null = null;
    let lastSeenAt = 0;
    let cooldownUntil = 0;

    setState((prev) => ({
      ...prev,
      status: recognizerInstance ? 'ready' : 'loading',
      activeGesture: null,
      label: null,
      progress: 0,
      errorMessage: null
    }));

    const resetHold = () => {
      holdStartAt = null;
      heldGesture = null;
      setState((prev) =>
        prev.activeGesture || prev.progress > 0
          ? { ...prev, activeGesture: null, label: null, progress: 0 }
          : prev
      );
    };

    initGestureRecognizer().then((recognizer) => {
      if (cancelled) return;
      if (!recognizer) {
        setState({
          status: 'error',
          activeGesture: null,
          label: null,
          progress: 0,
          errorMessage: 'Gesture model unavailable offline'
        });
        return;
      }

      setState({
        status: 'ready',
        activeGesture: null,
        label: null,
        progress: 0,
        errorMessage: null
      });

      const tick = () => {
        if (cancelled) return;
        const now = performance.now();

        if (!active || now < cooldownUntil) {
          resetHold();
          return;
        }

        const video = getVideoRef.current();
        if (!video || video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
          resetHold();
          return;
        }

        try {
          // MediaPipe requires strictly increasing timestamps in VIDEO mode
          const ts = Math.max(Math.floor(now), lastVideoTimestamp + 1);
          lastVideoTimestamp = ts;
          const result = recognizer.recognizeForVideo(video, ts);

          let matched: SupportedCaptureGesture | null = null;
          let bestScore = 0;

          if (result?.gestures) {
            for (const handGestures of result.gestures) {
              for (const g of handGestures) {
                const name = g.categoryName as SupportedCaptureGesture;
                if (name in SUPPORTED_GESTURES && g.score >= MIN_CONFIDENCE && g.score > bestScore) {
                  matched = name;
                  bestScore = g.score;
                }
              }
            }
          }

          if (matched) {
            lastSeenAt = now;
            if (!holdStartAt) {
              holdStartAt = now;
              heldGesture = matched;
            } else {
              heldGesture = matched;
            }
            const elapsed = now - holdStartAt;
            const progress = Math.min(1, elapsed / HOLD_DURATION_MS);

            if (progress >= 1) {
              const firedGesture = heldGesture;
              cooldownUntil = now + TRIGGER_COOLDOWN_MS;
              holdStartAt = null;
              heldGesture = null;
              setState({
                status: 'ready',
                activeGesture: null,
                label: null,
                progress: 0,
                errorMessage: null
              });
              onTriggerRef.current(firedGesture);
            } else {
              setState({
                status: 'ready',
                activeGesture: heldGesture,
                label: SUPPORTED_GESTURES[heldGesture],
                progress,
                errorMessage: null
              });
            }
          } else if (holdStartAt && now - lastSeenAt > FLICKER_GRACE_MS) {
            resetHold();
          }
        } catch {
          // Ignore transient frame decode hiccups
        }
      };

      timerId = window.setInterval(tick, DETECT_INTERVAL_MS);
    });

    return () => {
      cancelled = true;
      if (timerId !== null) window.clearInterval(timerId);
    };
  }, [enabled, active]);

  return state;
}

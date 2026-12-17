/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { Camera, FlipHorizontal, Hand, SlidersHorizontal, Video, VideoOff } from 'lucide-react';
import { GestureDetectionState } from '../utils/gestureCaptureEngine';

interface LiveViewControlsProps {
  isLiveViewActive: boolean;
  isMirrorMode: boolean;
  countdownSeconds: number | null;
  videoDevices: MediaDeviceInfo[];
  selectedDeviceId: string | null;
  onToggleLiveView: () => void;
  onToggleMirror: () => void;
  onSelectDevice: (deviceId: string) => void;
  onStartCountdown: (seconds?: number) => void;
  onInstantCapture: () => void;
  cameraError: string | null;
  gestureCaptureEnabled?: boolean;
  onToggleGestureCapture?: () => void;
  gestureState?: GestureDetectionState;
}

export const LiveViewControls: React.FC<LiveViewControlsProps> = ({
  isLiveViewActive,
  isMirrorMode,
  countdownSeconds,
  videoDevices,
  selectedDeviceId,
  onToggleLiveView,
  onToggleMirror,
  onSelectDevice,
  onStartCountdown,
  onInstantCapture,
  cameraError,
  gestureCaptureEnabled = false,
  onToggleGestureCapture,
  gestureState
}) => {
  return (
    <div className="w-full max-w-[400px] space-y-2.5">
      {/* Primary Camera Controls */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onToggleLiveView}
          className={`flex-1 h-10 px-4 rounded-xl font-medium text-xs flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer border ${
            isLiveViewActive
              ? 'bg-rose-950/60 border-rose-800/70 text-rose-200 hover:bg-rose-950/90'
              : 'bg-zinc-900 hover:bg-zinc-800 border-zinc-800 text-zinc-100'
          }`}
        >
          {isLiveViewActive ? (
            <VideoOff className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <Video className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          )}
          <span>{isLiveViewActive ? 'Stop Camera' : 'Start Live Camera'}</span>
        </button>

        <button
          type="button"
          onClick={onToggleMirror}
          className={`h-10 px-3.5 rounded-xl border text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            isMirrorMode
              ? 'bg-amber-500/10 border-amber-500/40 text-amber-300'
              : 'bg-zinc-900 hover:bg-zinc-800 border-zinc-800 text-zinc-400 hover:text-zinc-200'
          }`}
          title="Mirror camera preview horizontally"
        >
          <FlipHorizontal className="w-3.5 h-3.5" />
          <span>Mirror</span>
        </button>
      </div>

      {/* Active Camera Capture Controls */}
      {isLiveViewActive && (
        <div className="space-y-2 pt-1">
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={countdownSeconds !== null}
              onClick={() => onStartCountdown(3)}
              className="flex-1 h-11 px-4 bg-amber-400 hover:bg-amber-300 active:bg-amber-500 text-zinc-950 rounded-xl font-semibold text-xs flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              <Camera className="w-4 h-4 shrink-0" />
              <span>
                {countdownSeconds !== null
                  ? countdownSeconds === 0
                    ? 'Cheese!'
                    : `Capturing in ${countdownSeconds}s…`
                  : 'Take Photo (3s)'}
              </span>
            </button>

            <button
              type="button"
              disabled={countdownSeconds !== null}
              onClick={onInstantCapture}
              className="h-11 px-3 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 hover:text-white font-mono text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              title="Instant capture without countdown"
            >
              0s
            </button>

            <button
              type="button"
              disabled={countdownSeconds !== null}
              onClick={() => onStartCountdown(5)}
              className="h-11 px-3 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 hover:text-white font-mono text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              title="5 second group countdown"
            >
              5s
            </button>

            {onToggleGestureCapture && (
              <button
                type="button"
                disabled={countdownSeconds !== null}
                onClick={onToggleGestureCapture}
                className={`h-11 px-3 rounded-xl border text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 ${
                  gestureCaptureEnabled
                    ? 'bg-cyan-500/15 border-cyan-400/60 text-cyan-200 hover:bg-cyan-500/25'
                    : 'bg-zinc-900 hover:bg-zinc-800 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                }`}
                title="Hands-free gesture capture: hold Open Hand, Peace Sign, or Thumbs Up to start 3s countdown"
              >
                <Hand className="w-3.5 h-3.5 shrink-0" />
                <span>{gestureCaptureEnabled ? 'Auto' : 'Hand'}</span>
              </button>
            )}
          </div>

          {gestureCaptureEnabled && gestureState && (
            <div className="rounded-xl bg-zinc-900/90 border border-cyan-500/30 px-3 py-2 flex flex-col gap-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className={gestureState.activeGesture ? 'text-amber-300 font-semibold' : 'text-cyan-200'}>
                  {gestureState.activeGesture
                    ? `${gestureState.label} — Hold still to snap!`
                    : gestureState.status === 'loading'
                    ? '✋ Loading gesture sensor…'
                    : gestureState.status === 'error'
                    ? '✋ Gesture sensor offline'
                    : '✋ Hands-Free ON: hold Open Hand, Peace, or Thumbs Up'}
                </span>
                {gestureState.activeGesture && (
                  <span className="font-mono text-amber-300">
                    {Math.round(gestureState.progress * 100)}%
                  </span>
                )}
              </div>
              {gestureState.activeGesture && (
                <div className="w-full h-1.5 rounded-full bg-zinc-800 overflow-hidden">
                  <div
                    className="h-full bg-amber-400 transition-[width] duration-100"
                    style={{ width: `${Math.round(gestureState.progress * 100)}%` }}
                  />
                </div>
              )}
            </div>
          )}

          {videoDevices.length > 1 && (
            <div className="flex items-center gap-2 text-xs text-zinc-400">
              <SlidersHorizontal className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
              <select
                value={selectedDeviceId || ''}
                onChange={(e) => onSelectDevice(e.target.value)}
                className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs text-zinc-200 focus:outline-none focus:border-amber-400"
              >
                {videoDevices.map((dev, idx) => (
                  <option key={dev.deviceId || idx} value={dev.deviceId}>
                    {dev.label || `Camera ${idx + 1}`}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      )}

      {cameraError && (
        <p className="text-xs text-rose-400 bg-rose-950/30 border border-rose-900/50 px-3 py-2 rounded-lg">
          {cameraError}
        </p>
      )}
    </div>
  );
};

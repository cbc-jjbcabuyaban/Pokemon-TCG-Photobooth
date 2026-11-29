/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { Camera, FlipHorizontal, SlidersHorizontal, Video, VideoOff } from 'lucide-react';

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
  cameraError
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
          </div>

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

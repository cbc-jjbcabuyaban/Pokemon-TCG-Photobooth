/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import {
  X,
  ExternalLink,
  Copy,
  Check,
  Monitor,
  Wifi,
  Maximize2
} from 'lucide-react';
import { openSeparateGuestWindow } from '../utils/windowUtils';

interface GuestDisplayModalProps {
  isOpen: boolean;
  onClose: () => void;
  isGuestScreenConnected: boolean;
  onTriggerPiP?: () => void;
  hasPiPSupport?: boolean;
}

export const GuestDisplayModal: React.FC<GuestDisplayModalProps> = ({
  isOpen,
  onClose,
  isGuestScreenConnected,
  onTriggerPiP,
  hasPiPSupport
}) => {
  const [copied, setCopied] = useState<boolean>(false);
  const [wifiSsid, setWifiSsid] = useState<string>('');
  const [wifiPassword, setWifiPassword] = useState<string>('');
  const [wifiQrDataUrl, setWifiQrDataUrl] = useState<string | null>(null);
  const [lanBaseUrl, setLanBaseUrl] = useState<string | null>(null);
  const [httpsDisplayUrl, setHttpsDisplayUrl] = useState<string | null>(null);
  const [wifiSaving, setWifiSaving] = useState<boolean>(false);
  const [wifiSavedMsg, setWifiSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    fetch('/api/network/wifi')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!data) return;
        setWifiSsid(data.ssid || '');
        setWifiPassword(data.password || '');
        setWifiQrDataUrl(data.wifiQrDataUrl || null);
        setLanBaseUrl(data.baseUrl || null);
        setHttpsDisplayUrl(data.httpsDisplayUrl || null);
      })
      .catch(() => {});
  }, [isOpen]);

  if (!isOpen) return null;

  const displayUrl = httpsDisplayUrl
    ? httpsDisplayUrl
    : lanBaseUrl
    ? `${lanBaseUrl}/display`
    : typeof window !== 'undefined'
    ? `${window.location.origin}/display`
    : '/display';

  const handleSaveWifi = async () => {
    setWifiSaving(true);
    setWifiSavedMsg(null);
    try {
      const res = await fetch('/api/network/wifi', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ssid: wifiSsid.trim(), password: wifiPassword })
      });
      if (res.ok) {
        const data = await res.json();
        setWifiQrDataUrl(data.wifiQrDataUrl || null);
        setLanBaseUrl(data.baseUrl || null);
        setHttpsDisplayUrl(data.httpsDisplayUrl || null);
        setWifiSavedMsg(data.ssid ? 'Wi-Fi QR saved & synced to 2nd screen!' : 'Wi-Fi QR cleared.');
        setTimeout(() => setWifiSavedMsg(null), 3500);
      }
    } catch {}
    setWifiSaving(false);
  };

  const handleCopy = () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(displayUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
      <div className="relative w-full max-w-lg bg-[#111317] border border-[#232630] rounded-2xl shadow-2xl flex flex-col overflow-hidden text-zinc-100 font-sans">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#232630] bg-[#14161d]">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400">
              <Monitor className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold tracking-tight text-white flex items-center gap-2">
                Secondary Screen &amp; Guest Display
              </h2>
              <p className="text-xs text-zinc-400">
                Put the live camera view on a separate screen or TV facing the guests
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 text-zinc-400 hover:text-white hover:bg-zinc-800/60 rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 space-y-5 text-xs text-zinc-300 max-h-[75vh] overflow-y-auto">
          {/* Status Indicator */}
          <div className="p-3.5 bg-[#171922] border border-[#262936] rounded-xl flex items-center justify-between font-mono">
            <div className="flex items-center gap-2.5">
              <span
                className={`w-2.5 h-2.5 rounded-full ${
                  isGuestScreenConnected
                    ? 'bg-emerald-400 shadow-[0_0_8px_#34d399]'
                    : 'bg-amber-400/80 animate-pulse'
                }`}
              />
              <span className="text-white font-medium">
                {isGuestScreenConnected
                  ? 'Secondary Display Connected &amp; Synced'
                  : 'Ready to connect secondary screen'}
              </span>
            </div>
            <span className="text-zinc-500 text-[11px]">0ms Broadcast Bus</span>
          </div>

          {/* Primary Action: Open Separate Window */}
          <div className="space-y-3">
            <span className="text-xs font-mono text-zinc-400 uppercase tracking-wider block">
              Option 1: Open Dedicated Guest Window
            </span>
            <button
              type="button"
              onClick={() => {
                openSeparateGuestWindow(displayUrl);
                onClose();
              }}
              className="w-full py-3.5 px-4 bg-amber-400 hover:bg-amber-300 active:bg-amber-500 text-black font-extrabold text-xs rounded-xl shadow-lg flex items-center justify-center gap-2.5 transition-all cursor-pointer"
            >
              <ExternalLink className="w-4 h-4" />
              <span>Launch in Separate Window</span>
            </button>
            <p className="text-[11px] text-zinc-400 leading-relaxed">
              Opens in a separate window (not a new tab) so you can easily move it to your second monitor, TV, or projector. Press <kbd className="px-1.5 py-0.5 bg-zinc-800 rounded text-zinc-200 border border-zinc-700">F</kbd> for clean borderless fullscreen!
            </p>
          </div>

          {/* Secondary Action: PiP Floating Window */}
          {hasPiPSupport && onTriggerPiP && (
            <div className="space-y-2 pt-2 border-t border-[#232630]">
              <span className="text-xs font-mono text-zinc-400 uppercase tracking-wider block">
                Option 2: Floating Picture-in-Picture
              </span>
              <button
                type="button"
                onClick={() => {
                  onTriggerPiP();
                  onClose();
                }}
                className="w-full py-2.5 px-4 bg-[#1b1e28] hover:bg-[#232735] text-zinc-200 hover:text-white border border-[#2d3142] font-semibold text-xs rounded-xl flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Maximize2 className="w-4 h-4 text-amber-400" />
                <span>Pop Out Floating Camera View (PiP)</span>
              </button>
            </div>
          )}

          {/* URL Sharing */}
          <div className="space-y-2 pt-2 border-t border-[#232630]">
            <span className="text-xs font-mono text-zinc-400 uppercase tracking-wider block">
              Option 3: Open on iPad / Tablet / Phone
            </span>
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={displayUrl}
                className="flex-1 px-3 py-2 bg-[#0c0d12] border border-[#242733] rounded-lg text-xs font-mono text-zinc-300 select-all"
              />
              <button
                type="button"
                onClick={handleCopy}
                className="px-3 py-2 bg-[#1c1e28] hover:bg-[#252836] border border-[#2b2f3e] rounded-lg text-xs font-mono text-zinc-200 hover:text-white flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <p className="text-[11px] text-zinc-500 font-mono leading-relaxed">
              {httpsDisplayUrl
                ? 'HTTPS enables the phone/tablet camera on local Wi-Fi. Tap Advanced → Proceed once to trust the local certificate.'
                : 'Guests see the live feed, real-time name inscription, 3-2-1 timer, and phone download QR code.'}
            </p>
          </div>

          {/* Offline Booth Wi-Fi Join QR */}
          <div className="space-y-3 pt-3 border-t border-[#232630]">
            <div className="flex items-center justify-between">
              <span className="text-xs font-mono text-amber-400 uppercase tracking-wider flex items-center gap-1.5">
                <Wifi className="w-3.5 h-3.5" />
                Offline Booth Wi-Fi QR (No Internet Needed)
              </span>
            </div>
            <p className="text-[11px] text-zinc-400 leading-relaxed">
              Enter your travel router or hotspot Wi-Fi details. The 2nd screen will show a <strong className="text-zinc-200">1. Join Wi-Fi</strong> QR next to the <strong className="text-zinc-200">2. Get Card</strong> QR so guests can download full 300 DPI cards completely offline.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                value={wifiSsid}
                onChange={(e) => setWifiSsid(e.target.value)}
                placeholder="Wi-Fi Name (SSID)"
                className="px-3 py-2 bg-[#0c0d12] border border-[#242733] focus:border-amber-400/70 rounded-lg text-xs text-white placeholder-zinc-500 focus:outline-none"
              />
              <input
                type="text"
                value={wifiPassword}
                onChange={(e) => setWifiPassword(e.target.value)}
                placeholder="Password (blank if open)"
                className="px-3 py-2 bg-[#0c0d12] border border-[#242733] focus:border-amber-400/70 rounded-lg text-xs text-white placeholder-zinc-500 focus:outline-none"
              />
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={handleSaveWifi}
                disabled={wifiSaving}
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-lg transition-colors cursor-pointer disabled:opacity-50"
              >
                {wifiSaving ? 'Saving...' : 'Save Wi-Fi QR'}
              </button>
              {wifiSavedMsg && (
                <span className="text-[11px] text-emerald-400 font-medium">{wifiSavedMsg}</span>
              )}
            </div>
            {wifiQrDataUrl && (
              <div className="flex items-center gap-3 p-3 bg-[#171922] border border-[#262936] rounded-xl">
                <img
                  src={wifiQrDataUrl}
                  alt="Join Booth Wi-Fi QR"
                  className="w-20 h-20 bg-white rounded-lg p-1 shrink-0 object-contain"
                />
                <div className="text-[11px] space-y-1 min-w-0">
                  <div className="font-bold text-white truncate">Network: {wifiSsid}</div>
                  <div className="text-zinc-400">Scan with iPhone or Android camera to auto-join.</div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end px-6 py-3 border-t border-[#232630] bg-[#14161d]">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs font-mono text-zinc-400 hover:text-white hover:bg-zinc-800/40 transition-colors cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};

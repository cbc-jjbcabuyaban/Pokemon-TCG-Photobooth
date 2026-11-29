/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { X, Camera, Printer, Layers, Clock, CheckCircle } from 'lucide-react';

interface SetupGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const SetupGuideModal: React.FC<SetupGuideModalProps> = ({
  isOpen,
  onClose
}) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-in fade-in">
      <div className="bg-zinc-900 border border-zinc-800 rounded-2xl max-w-3xl w-full max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-800 bg-zinc-950/80">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-amber-500/10 border border-amber-500/30 rounded-xl text-amber-400">
              <Camera className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">
                Live Event Operator &amp; Tethering Setup Guide
              </h2>
              <p className="text-xs text-zinc-400">
                Turn DSLR photo captures into 300 DPI Pokémon TCG prints in under 10 seconds
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6 text-sm text-zinc-300">
          {/* Section 1: 10-Second Operator Workflow */}
          <div className="space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-amber-400 flex items-center gap-2">
              <Clock className="w-4 h-4" />
              <span>1. The 10-Second Live Booth Workflow</span>
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="bg-zinc-950 p-3.5 rounded-xl border border-zinc-800 space-y-1.5">
                <div className="flex items-center gap-2 text-white font-bold text-xs">
                  <span className="w-5 h-5 rounded-full bg-amber-500 text-black flex items-center justify-center text-[11px] font-black">1</span>
                  <span>Shutter Click</span>
                </div>
                <p className="text-xs text-zinc-400">
                  Photographer fires DSLR. Tether software immediately drops JPG into <code className="text-amber-400">./incoming_photos</code>. App auto-loads it in under 0.5s.
                </p>
              </div>

              <div className="bg-zinc-950 p-3.5 rounded-xl border border-zinc-800 space-y-1.5">
                <div className="flex items-center gap-2 text-white font-bold text-xs">
                  <span className="w-5 h-5 rounded-full bg-amber-500 text-black flex items-center justify-center text-[11px] font-black">2</span>
                  <span>Guest Name &amp; Crop</span>
                </div>
                <p className="text-xs text-zinc-400">
                  Operator asks guest's name, types it into the autofocused box. Quick drag/zoom to center faces. Template auto-scales text.
                </p>
              </div>

              <div className="bg-zinc-950 p-3.5 rounded-xl border border-zinc-800 space-y-1.5">
                <div className="flex items-center gap-2 text-white font-bold text-xs">
                  <span className="w-5 h-5 rounded-full bg-emerald-500 text-black flex items-center justify-center text-[11px] font-black">3</span>
                  <span>Enter to Print</span>
                </div>
                <p className="text-xs text-zinc-400">
                  Hit <kbd className="bg-zinc-800 px-1.5 py-0.5 rounded text-white font-mono text-[11px]">Enter</kbd>. High-res 300 DPI composite sent to photo printer with cut marks &amp; QR saved.
                </p>
              </div>
            </div>
          </div>

          {/* Section 2: DSLR Tethering & Live View Setup */}
          <div className="space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-sky-400 flex items-center gap-2">
              <Camera className="w-4 h-4" />
              <span>2. Camera Tether Software &amp; Live View Setup</span>
            </h3>
            <div className="bg-zinc-950 p-4 rounded-xl border border-zinc-800 space-y-2 text-xs">
              <p>Configure your tethering software save destination to this application&apos;s watch folder:</p>
              <div className="p-2.5 bg-zinc-900 rounded-lg font-mono text-emerald-400 text-xs flex items-center justify-between">
                <span>Watch Folder Path: ./incoming_photos</span>
                <span className="text-zinc-500">Chokidar File Watcher</span>
              </div>
              <ul className="space-y-1.5 pt-1 text-zinc-400">
                <li className="flex items-center gap-2">
                  <CheckCircle className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span><strong>Live View Feed (Cam Link / EOS Webcam Utility):</strong> Plug your DSLR via HDMI capture card (Elgato Cam Link) or install Canon EOS Webcam Utility / Sony Imaging Edge Webcam. Select the device in the Live View Source dropdown.</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span><strong>Canon EOS Utility:</strong> Set Destination Folder &gt; Browse &gt; select <code className="text-zinc-300">incoming_photos</code>. Enable &quot;Save only to computer&quot; for fastest transfer.</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span><strong>Nikon / Sony / digiCamControl:</strong> Select Auto-Export/Download Directory to <code className="text-zinc-300">incoming_photos</code>.</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span><strong>Adobe Lightroom:</strong> File &gt; Tethered Capture &gt; Start &gt; set Destination to <code className="text-zinc-300">incoming_photos</code>.</span>
                </li>
              </ul>
            </div>
          </div>

          {/* Section 3: Canvas Layering & Coordinate Logic */}
          <div className="space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-purple-400 flex items-center gap-2">
              <Layers className="w-4 h-4" />
              <span>3. Canvas Layering &amp; Coordinate Stacking Order</span>
            </h3>
            <div className="bg-zinc-950 p-4 rounded-xl border border-zinc-800 space-y-2 text-xs">
              <p className="text-zinc-300">
                The 300 DPI card renderer uses an exact <strong>744 × 1040 px</strong> canvas (63 × 88 mm, real card size). Layers are drawn in this strict bottom-to-top order:
              </p>
              <ol className="list-decimal list-inside space-y-1.5 text-zinc-400 font-mono text-[11px]">
                <li><strong className="text-zinc-200">Layer 1 (Base Frame):</strong> Outer card body with 3 mm (35px) rounded corners (Yellow Classic, Supporter Silver, or GX Holo).</li>
                <li><strong className="text-zinc-200">Layer 2 (User Photo):</strong> Clipped to <code className="text-purple-300">template.artWindow</code> bounding box. User pan/zoom/rotation applied.</li>
                <li><strong className="text-zinc-200">Layer 3 (Art Window Bevel):</strong> Inner drop shadow &amp; outer bevel border enclosing the photograph.</li>
                <li><strong className="text-zinc-200">Layer 4 (Header &amp; Guest Name):</strong> Auto-fit font scaling via <code className="text-purple-300">ctx.measureText</code>, Stage badge, HP number, and Energy badge.</li>
                <li><strong className="text-zinc-200">Layer 5 (Attacks &amp; Rules):</strong> Energy cost symbols, attack names, damage values, and wedding flavor text.</li>
                <li><strong className="text-zinc-200">Layer 6 (Stats Bar):</strong> Weakness, resistance, retreat cost symbols.</li>
                <li><strong className="text-zinc-200">Layer 7 (Footer Details):</strong> Wedding date, couple monogram, sequence number (042/150), rarity star.</li>
                <li><strong className="text-zinc-200">Layer 8 (Holo Foil Sheen):</strong> Semi-transparent prismatic linear gradient overlay.</li>
                <li><strong className="text-zinc-200">Layer 9 (Punch Guides):</strong> 3mm corner radius arc guidelines for manual corner cutter punch.</li>
              </ol>
            </div>
          </div>

          {/* Section 4: Physical 4x6 Photo Printer Setup */}
          <div className="space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-400 flex items-center gap-2">
              <Printer className="w-4 h-4" />
              <span>4. Physical 4×6 Photo Printer Alignment</span>
            </h3>
            <div className="bg-zinc-950 p-4 rounded-xl border border-zinc-800 space-y-2 text-xs text-zinc-400">
              <p>
                When printing on standard dye-sublimation or inkjet 4×6&quot; photo paper (DNP, Citizen, Canon Selphy, Epson):
              </p>
              <ul className="space-y-1 list-disc list-inside">
                <li>Paper Size: <strong>4 × 6 inches (100 × 150 mm)</strong></li>
                <li>Margins: <strong>None / Minimum (0 mm)</strong></li>
                <li>Scale: <strong>100% (Do not fit to printable area)</strong></li>
                <li>Orientation: <strong>Portrait</strong></li>
                <li>Trimming: Use a rotary paper cutter or guillotine trimmer along the printed black hairline cut marks. Use a 3mm corner punch for authentic TCG rounded corners.</li>
              </ul>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-3 border-t border-zinc-800 bg-zinc-950/80 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-zinc-800 hover:bg-zinc-700 text-white rounded-xl text-xs font-bold"
          >
            Got it, ready to operate
          </button>
        </div>
      </div>
    </div>
  );
};

/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { RenderedCardRecord } from '../types/card';
import { QrCode, Download, X } from 'lucide-react';

interface RecentGalleryProps {
  cards: RenderedCardRecord[];
  onSelectCard?: (card: RenderedCardRecord) => void;
  onRefresh: () => void;
}

export const RecentGallery: React.FC<RecentGalleryProps> = ({
  cards,
  onSelectCard,
  onRefresh
}) => {
  const [selectedQrCard, setSelectedQrCard] = useState<RenderedCardRecord | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [isLoadingQr, setIsLoadingQr] = useState(false);

  const handleOpenQr = async (card: RenderedCardRecord) => {
    setSelectedQrCard(card);
    setIsLoadingQr(true);
    try {
      const res = await fetch(`/api/qr/${encodeURIComponent(card.filename)}`);
      if (res.ok) {
        const data = await res.json();
        setQrDataUrl(data.qrDataUrl);
      }
    } catch (err) {
      console.error('Failed to load QR code:', err);
    } finally {
      setIsLoadingQr(false);
    }
  };

  return (
    <section className="border-t border-zinc-800/80 pt-5 space-y-3.5">
      <div className="flex items-center justify-between">
        <div className="flex items-baseline gap-2.5">
          <h2 className="text-sm font-semibold text-zinc-100">
            Recent Prints
          </h2>
          <span className="text-xs font-mono tabular-nums text-zinc-500">
            {cards.length} {cards.length === 1 ? 'card' : 'cards'}
          </span>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          className="text-xs text-zinc-400 hover:text-white transition-colors cursor-pointer"
        >
          Refresh
        </button>
      </div>

      {cards.length === 0 ? (
        <p className="text-xs text-zinc-500 py-3">
          No saved cards yet. Print or save a card to see it here with a guest QR code.
        </p>
      ) : (
        <div className="flex gap-3.5 overflow-x-auto pb-2 scrollbar-thin scrollbar-thumb-zinc-800">
          {cards.slice(0, 15).map((card) => (
            <div
              key={card.filename}
              className="flex-shrink-0 w-36 bg-[#111318] rounded-xl border border-zinc-800/90 hover:border-zinc-700 p-2 flex flex-col transition-colors group"
            >
              <div
                onClick={() => onSelectCard?.(card)}
                className={`w-full aspect-[744/1040] bg-zinc-950 rounded-lg overflow-hidden relative mb-2 ${
                  onSelectCard ? 'cursor-pointer' : ''
                }`}
                title={onSelectCard ? 'Load into editor & 2nd screen' : card.guestName}
              >
                <img
                  src={card.dataUrl || `/rendered_cards/${encodeURIComponent(card.filename)}`}
                  alt={card.guestName}
                  className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
                  loading="lazy"
                />
              </div>

              <p className="text-xs font-medium text-zinc-200 truncate" title={card.guestName}>
                {card.guestName}
              </p>
              <p className="text-[11px] text-zinc-500 font-mono tabular-nums">
                {new Date(card.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </p>

              <div className="flex items-center gap-1.5 w-full mt-2 pt-2 border-t border-zinc-800/80">
                <button
                  type="button"
                  onClick={() => handleOpenQr(card)}
                  className="flex-1 py-1 px-2 bg-zinc-900 hover:bg-zinc-800 text-zinc-300 hover:text-white rounded-md text-[11px] font-medium flex items-center justify-center gap-1 transition-colors cursor-pointer"
                  title="Show guest QR code"
                >
                  <QrCode className="w-3 h-3 text-amber-400" />
                  <span>QR</span>
                </button>
                <a
                  href={`/api/cards/download/${encodeURIComponent(card.filename)}`}
                  download={card.filename}
                  className="p-1.5 bg-zinc-900 hover:bg-zinc-800 text-zinc-400 hover:text-white rounded-md transition-colors"
                  title="Download PNG"
                >
                  <Download className="w-3 h-3" />
                </a>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Guest QR Modal */}
      {selectedQrCard && (
        <div
          onClick={() => setSelectedQrCard(null)}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-[#12141a] border border-zinc-800 rounded-2xl max-w-sm w-full p-6 text-center space-y-4 shadow-2xl relative"
          >
            <button
              type="button"
              onClick={() => setSelectedQrCard(null)}
              className="absolute top-4 right-4 text-zinc-400 hover:text-white cursor-pointer"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="space-y-1">
              <h3 className="text-base font-semibold text-white">
                {selectedQrCard.guestName}
              </h3>
              <p className="text-xs text-zinc-400">
                Scan with a phone camera to download the 300 DPI card.
              </p>
            </div>

            <div className="p-4 bg-white rounded-xl inline-block mx-auto">
              {isLoadingQr ? (
                <div className="w-52 h-52 flex items-center justify-center text-xs text-zinc-500">
                  Generating QR…
                </div>
              ) : qrDataUrl ? (
                <img src={qrDataUrl} alt="Guest QR Code" className="w-52 h-52 mx-auto" />
              ) : (
                <div className="w-52 h-52 flex items-center justify-center text-xs text-rose-500">
                  Could not load QR code
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};

/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo } from 'react';
import { RenderedCardRecord } from '../types/card';
import { QrCode, Download, X, Search, Monitor, Check } from 'lucide-react';

interface RecentGalleryProps {
  cards: RenderedCardRecord[];
  onSelectCard?: (card: RenderedCardRecord) => void;
  onShowQrOnDisplay?: (card: RenderedCardRecord, qrDataUrl: string, downloadUrl?: string) => void;
  onRefresh: () => void;
}

export const RecentGallery: React.FC<RecentGalleryProps> = ({
  cards,
  onSelectCard,
  onShowQrOnDisplay,
  onRefresh
}) => {
  const [selectedQrCard, setSelectedQrCard] = useState<RenderedCardRecord | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [qrDownloadUrl, setQrDownloadUrl] = useState<string | undefined>(undefined);
  const [isLoadingQr, setIsLoadingQr] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [sentToDisplayFile, setSentToDisplayFile] = useState<string | null>(null);

  const filteredCards = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return cards.slice(0, 20);
    return cards.filter(
      (c) =>
        (c.guestName || '').toLowerCase().includes(q) ||
        (c.filename || '').toLowerCase().includes(q)
    );
  }, [cards, searchQuery]);

  const handleOpenQr = async (card: RenderedCardRecord) => {
    setSelectedQrCard(card);
    setQrDataUrl(null);
    setQrDownloadUrl(undefined);
    setIsLoadingQr(true);
    try {
      const res = await fetch(`/api/qr/${encodeURIComponent(card.filename)}`);
      if (res.ok) {
        const data = await res.json();
        setQrDataUrl(data.qrDataUrl);
        setQrDownloadUrl(data.downloadUrl);
      }
    } catch (err) {
      console.error('Failed to load QR code:', err);
    } finally {
      setIsLoadingQr(false);
    }
  };

  const handlePushQrToDisplay = async (card: RenderedCardRecord, existingQr?: string | null, existingUrl?: string) => {
    if (!onShowQrOnDisplay) return;
    try {
      let dataUrl = existingQr || null;
      let downloadUrl = existingUrl;
      if (!dataUrl) {
        const res = await fetch(`/api/qr/${encodeURIComponent(card.filename)}`);
        if (res.ok) {
          const data = await res.json();
          dataUrl = data.qrDataUrl;
          downloadUrl = data.downloadUrl;
        }
      }
      if (dataUrl) {
        onShowQrOnDisplay(card, dataUrl, downloadUrl);
        setSentToDisplayFile(card.filename);
        setTimeout(() => {
          setSentToDisplayFile((prev) => (prev === card.filename ? null : prev));
        }, 2500);
      }
    } catch (err) {
      console.error('Failed to send QR to guest display:', err);
    }
  };

  return (
    <section className="border-t border-zinc-800/80 pt-5 space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-baseline gap-2.5">
          <h2 className="text-sm font-semibold text-zinc-100">
            Recent Prints
          </h2>
          <span className="text-xs font-mono tabular-nums text-zinc-500">
            {searchQuery.trim()
              ? `${filteredCards.length} of ${cards.length}`
              : `${cards.length} ${cards.length === 1 ? 'card' : 'cards'}`}
          </span>
        </div>
        <div className="flex items-center gap-2.5">
          {cards.length > 0 && (
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search guest..."
                className="w-40 sm:w-52 pl-8 pr-7 py-1 bg-[#111318] border border-zinc-800 focus:border-amber-400/70 rounded-lg text-xs text-zinc-200 placeholder-zinc-500 focus:outline-none transition-colors"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-200 cursor-pointer"
                  aria-label="Clear search"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          )}
          <button
            type="button"
            onClick={onRefresh}
            className="text-xs text-zinc-400 hover:text-white transition-colors cursor-pointer"
          >
            Refresh
          </button>
        </div>
      </div>

      {cards.length === 0 ? (
        <p className="text-xs text-zinc-500 py-3">
          No saved cards yet. Print or save a card to see it here with a guest QR code.
        </p>
      ) : filteredCards.length === 0 ? (
        <p className="text-xs text-zinc-500 py-3">
          No saved cards matching &ldquo;{searchQuery}&rdquo;.
        </p>
      ) : (
        <div className="flex gap-3.5 overflow-x-auto pb-2 scrollbar-thin scrollbar-thumb-zinc-800">
          {filteredCards.map((card) => {
            const wasSent = sentToDisplayFile === card.filename;
            return (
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

              <div className="flex items-center gap-1 w-full mt-2 pt-2 border-t border-zinc-800/80">
                <button
                  type="button"
                  onClick={() => handleOpenQr(card)}
                  className="flex-1 py-1 px-1.5 bg-zinc-900 hover:bg-zinc-800 text-zinc-300 hover:text-white rounded-md text-[11px] font-medium flex items-center justify-center gap-1 transition-colors cursor-pointer"
                  title="Show guest QR code"
                >
                  <QrCode className="w-3 h-3 text-amber-400" />
                  <span>QR</span>
                </button>
                {onShowQrOnDisplay && (
                  <button
                    type="button"
                    onClick={() => handlePushQrToDisplay(card)}
                    className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                      wasSent
                        ? 'bg-emerald-600/30 text-emerald-300'
                        : 'bg-zinc-900 hover:bg-zinc-800 text-sky-400 hover:text-sky-300'
                    }`}
                    title="Re-show QR on 2nd guest screen"
                  >
                    {wasSent ? <Check className="w-3 h-3" /> : <Monitor className="w-3 h-3" />}
                  </button>
                )}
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
            );
          })}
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

            {onShowQrOnDisplay && qrDataUrl && (
              <button
                type="button"
                onClick={() => handlePushQrToDisplay(selectedQrCard, qrDataUrl, qrDownloadUrl)}
                className={`w-full py-2.5 px-4 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                  sentToDisplayFile === selectedQrCard.filename
                    ? 'bg-emerald-600 text-white'
                    : 'bg-sky-600 hover:bg-sky-500 text-white'
                }`}
              >
                {sentToDisplayFile === selectedQrCard.filename ? (
                  <>
                    <Check className="w-4 h-4" />
                    <span>Shown on Guest Screen!</span>
                  </>
                ) : (
                  <>
                    <Monitor className="w-4 h-4" />
                    <span>Show QR on Guest Screen</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
};

/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { RenderedCardRecord } from '../types/card';
import { subscribeDisplaySync } from '../utils/displaySync';
import { isSecretRareNumber } from '../utils/cardLogic';
import {
  Sparkles,
  Grid,
  Play,
  Pause,
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  Search,
  X,
  Maximize2,
  Minimize2,
  QrCode,
  ArrowLeft
} from 'lucide-react';

interface GalleryCard extends RenderedCardRecord {
  url?: string;
}

export const WeddingGalleryScreen: React.FC = () => {
  const [cards, setCards] = useState<GalleryCard[]>([]);
  const [setTotal, setSetTotal] = useState<number>(150);
  const [mode, setMode] = useState<'grid' | 'slideshow'>('grid');
  const [searchQuery, setSearchQuery] = useState('');
  const [onlySecretRare, setOnlySecretRare] = useState(false);
  const [selectedCard, setSelectedCard] = useState<GalleryCard | null>(null);
  const [selectedQrUrl, setSelectedQrUrl] = useState<string | null>(null);
  const [slideIndex, setSlideIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const fetchCards = useCallback(async () => {
    try {
      const [cardsRes, counterRes] = await Promise.all([
        fetch('/api/cards/recent'),
        fetch('/api/keepsake/counter')
      ]);
      if (cardsRes.ok) {
        const data = await cardsRes.json();
        const mapped: GalleryCard[] = (data.cards || []).map((c: any) => ({
          filename: c.filename,
          filepath: c.url || `/rendered_cards/${encodeURIComponent(c.filename)}`,
          url: c.url || `/rendered_cards/${encodeURIComponent(c.filename)}`,
          guestName: c.guestName || 'Guest',
          templateId: c.templateId || 'classic',
          timestamp: c.timestamp || Date.now(),
          sequenceNumber: c.sequenceNumber,
          isSecretRare: Boolean(c.isSecretRare || isSecretRareNumber(c.sequenceNumber)),
          quote: c.quote || ''
        }));
        setCards(mapped);
      }
      if (counterRes.ok) {
        const cData = await counterRes.json();
        if (typeof cData.setTotal === 'number') setSetTotal(cData.setTotal);
      }
    } catch (err) {
      console.warn('Gallery refresh failed:', err);
    }
  }, []);

  useEffect(() => {
    fetchCards();
    const interval = setInterval(fetchCards, 6000);
    const unsub = subscribeDisplaySync((msg) => {
      if (msg.type === 'CARD_COMPLETED') {
        fetchCards();
        setSlideIndex(0);
      }
    });
    return () => {
      clearInterval(interval);
      unsub();
    };
  }, [fetchCards]);

  // Auto-advance TV slideshow
  useEffect(() => {
    if (mode !== 'slideshow' || !isPlaying || cards.length <= 1) return;
    const t = setInterval(() => {
      setSlideIndex((prev) => (prev + 1) % cards.length);
    }, 5500);
    return () => clearInterval(t);
  }, [mode, isPlaying, cards.length]);

  // Keep slideIndex in bounds when cards update
  useEffect(() => {
    if (cards.length > 0 && slideIndex >= cards.length) {
      setSlideIndex(0);
    }
  }, [cards.length, slideIndex]);

  // Load QR when inspecting a card
  useEffect(() => {
    if (!selectedCard) {
      setSelectedQrUrl(null);
      return;
    }
    let active = true;
    fetch(`/api/qr/${encodeURIComponent(selectedCard.filename)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (active && data?.qrDataUrl) setSelectedQrUrl(data.qrDataUrl);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [selectedCard]);

  const secretRareCount = useMemo(
    () => cards.filter((c) => c.isSecretRare).length,
    [cards]
  );

  const filteredCards = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return cards.filter((c) => {
      if (onlySecretRare && !c.isSecretRare) return false;
      if (!q) return true;
      return (
        c.guestName.toLowerCase().includes(q) ||
        (c.quote || '').toLowerCase().includes(q) ||
        (c.sequenceNumber || '').toLowerCase().includes(q)
      );
    });
  }, [cards, searchQuery, onlySecretRare]);

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
        setIsFullscreen(true);
      } else {
        await document.exitFullscreen();
        setIsFullscreen(false);
      }
    } catch {}
  };

  const activeSlide = cards[slideIndex] || null;

  return (
    <div className="min-h-screen bg-[#0a0c12] text-zinc-100 flex flex-col">
      {/* Header Bar */}
      <header className="sticky top-0 z-30 bg-[#0d1018]/90 backdrop-blur-md border-b border-zinc-800/80 px-4 sm:px-6 py-3">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <a
              href="/"
              className="p-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-400 hover:text-white transition-colors"
              title="Back to Operator Studio"
            >
              <ArrowLeft className="w-4 h-4" />
            </a>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base sm:text-lg font-bold tracking-tight text-white">
                  Wedding Pokédex Gallery
                </h1>
                <span className="px-2 py-0.5 rounded-full bg-zinc-800 border border-zinc-700 text-[11px] font-mono text-zinc-300 tabular-nums">
                  {cards.length} / {setTotal}
                </span>
                {secretRareCount > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/50 text-[11px] font-semibold text-amber-300 flex items-center gap-1">
                    <Sparkles className="w-3 h-3" />
                    {secretRareCount} Secret Rare
                  </span>
                )}
              </div>
              <p className="text-xs text-zinc-400">
                Live guest card wall · updates automatically as photos are taken
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Grid / TV Slideshow Switch */}
            <div className="flex items-center bg-zinc-900 border border-zinc-800 rounded-lg p-0.5">
              <button
                type="button"
                onClick={() => setMode('grid')}
                className={`px-2.5 py-1.5 rounded-md text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer ${
                  mode === 'grid' ? 'bg-amber-400 text-black' : 'text-zinc-400 hover:text-white'
                }`}
              >
                <Grid className="w-3.5 h-3.5" />
                <span>Grid</span>
              </button>
              <button
                type="button"
                onClick={() => setMode('slideshow')}
                className={`px-2.5 py-1.5 rounded-md text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer ${
                  mode === 'slideshow' ? 'bg-amber-400 text-black' : 'text-zinc-400 hover:text-white'
                }`}
              >
                <Play className="w-3.5 h-3.5" />
                <span>TV Slideshow</span>
              </button>
            </div>

            {/* Bulk Exports */}
            <a
              href="/api/keepsake/export-zip"
              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download All (.zip)</span>
            </a>
            <a
              href="/api/keepsake/guestbook?format=csv"
              className="px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-xs font-medium flex items-center gap-1.5 transition-colors"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-sky-400" />
              <span>Guestbook (.csv)</span>
            </a>
            <button
              type="button"
              onClick={toggleFullscreen}
              className="p-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 hover:text-white transition-colors cursor-pointer"
              title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen TV Mode'}
            >
              {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      {cards.length === 0 ? (
        <main className="flex-1 flex flex-col items-center justify-center p-8 text-center">
          <div className="w-16 h-16 rounded-2xl bg-zinc-900 border border-zinc-800 flex items-center justify-center mb-4">
            <Sparkles className="w-8 h-8 text-amber-400" />
          </div>
          <h2 className="text-lg font-semibold text-white">Waiting for the first wedding card...</h2>
          <p className="text-sm text-zinc-400 mt-1 max-w-md">
            As soon as guests snap and save their cards at the booth, they will appear here live!
          </p>
        </main>
      ) : mode === 'slideshow' && activeSlide ? (
        <main className="flex-1 flex flex-col items-center justify-center p-4 sm:p-8 relative overflow-hidden">
          <div className="max-w-5xl w-full grid grid-cols-1 md:grid-cols-[minmax(280px,420px)_1fr] gap-8 items-center">
            <div className="relative mx-auto w-full max-w-[400px]">
              <img
                key={activeSlide.filename}
                src={activeSlide.url}
                alt={activeSlide.guestName}
                className={`w-full aspect-[744/1040] object-cover rounded-[22px] shadow-2xl border-2 transition-all duration-500 ${
                  activeSlide.isSecretRare
                    ? 'border-amber-400 shadow-amber-500/20'
                    : 'border-zinc-700/80 shadow-black/60'
                }`}
              />
              {activeSlide.isSecretRare && (
                <div className="absolute -top-3 -right-3 px-3 py-1 rounded-full bg-gradient-to-r from-amber-500 to-yellow-300 text-black text-xs font-extrabold shadow-lg flex items-center gap-1">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>SECRET RARE ★</span>
                </div>
              )}
            </div>

            <div className="space-y-4 text-center md:text-left">
              {activeSlide.sequenceNumber && (
                <span
                  className={`inline-block px-3 py-1 rounded-full text-xs font-mono font-bold ${
                    activeSlide.isSecretRare
                      ? 'bg-amber-400/20 text-amber-300 border border-amber-400/50'
                      : 'bg-zinc-900 text-zinc-300 border border-zinc-800'
                  }`}
                >
                  #{activeSlide.sequenceNumber} {activeSlide.isSecretRare ? '★' : ''}
                </span>
              )}
              <h2 className="text-3xl sm:text-4xl font-extrabold text-white tracking-tight">
                {activeSlide.guestName}
              </h2>
              {activeSlide.quote && (
                <blockquote className="text-lg sm:text-xl text-zinc-300 italic leading-relaxed border-l-4 border-amber-400/60 pl-4">
                  &ldquo;{activeSlide.quote}&rdquo;
                </blockquote>
              )}
              <p className="text-xs text-zinc-500 font-mono">
                Card {slideIndex + 1} of {cards.length} ·{' '}
                {new Date(activeSlide.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </p>

              <div className="flex items-center justify-center md:justify-start gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSlideIndex((prev) => (prev - 1 + cards.length) % cards.length)}
                  className="p-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-white cursor-pointer"
                  aria-label="Previous card"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={() => setIsPlaying((p) => !p)}
                  className="px-4 py-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-white text-xs font-semibold flex items-center gap-2 cursor-pointer"
                >
                  {isPlaying ? <Pause className="w-4 h-4 text-amber-400" /> : <Play className="w-4 h-4 text-emerald-400" />}
                  <span>{isPlaying ? 'Pause' : 'Play'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSlideIndex((prev) => (prev + 1) % cards.length)}
                  className="p-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-white cursor-pointer"
                  aria-label="Next card"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              </div>
            </div>
          </div>
        </main>
      ) : (
        <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 space-y-5">
          {/* Filter Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 max-w-sm">
              <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search guest name, quote, or #..."
                className="w-full pl-9 pr-8 py-2 bg-[#11141d] border border-zinc-800 focus:border-amber-400/70 rounded-xl text-sm text-zinc-100 placeholder-zinc-500 focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {secretRareCount > 0 && (
              <button
                type="button"
                onClick={() => setOnlySecretRare((v) => !v)}
                className={`px-3.5 py-2 rounded-xl text-xs font-semibold border flex items-center gap-1.5 transition-colors cursor-pointer ${
                  onlySecretRare
                    ? 'bg-amber-400 text-black border-amber-300'
                    : 'bg-[#11141d] text-amber-300 border-amber-400/40 hover:bg-amber-400/10'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Secret Rares Only ({secretRareCount})</span>
              </button>
            )}
          </div>

          {/* Pokédex Card Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
            {filteredCards.map((card) => (
              <button
                key={card.filename}
                type="button"
                onClick={() => setSelectedCard(card)}
                className={`group text-left bg-[#11141d] rounded-2xl p-2.5 border transition-all hover:-translate-y-1 cursor-pointer ${
                  card.isSecretRare
                    ? 'border-amber-400/60 hover:border-amber-300 shadow-lg shadow-amber-500/10'
                    : 'border-zinc-800/90 hover:border-zinc-600'
                }`}
              >
                <div className="relative w-full aspect-[744/1040] rounded-xl overflow-hidden bg-zinc-950 mb-2.5">
                  <img
                    src={card.url}
                    alt={card.guestName}
                    className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
                    loading="lazy"
                  />
                  {card.isSecretRare && (
                    <span className="absolute top-2 right-2 px-1.5 py-0.5 rounded-md bg-amber-400 text-black text-[10px] font-extrabold shadow">
                      ★ SR
                    </span>
                  )}
                </div>
                <div className="flex items-center justify-between gap-1">
                  <p className="text-xs font-semibold text-zinc-100 truncate">{card.guestName}</p>
                  {card.sequenceNumber && (
                    <span
                      className={`text-[10px] font-mono shrink-0 ${
                        card.isSecretRare ? 'text-amber-300 font-bold' : 'text-zinc-500'
                      }`}
                    >
                      #{card.sequenceNumber}
                    </span>
                  )}
                </div>
                {card.quote && (
                  <p className="text-[11px] text-zinc-400 truncate mt-0.5">{card.quote}</p>
                )}
              </button>
            ))}
          </div>
        </main>
      )}

      {/* Card Lightbox Modal */}
      {selectedCard && (
        <div
          onClick={() => setSelectedCard(null)}
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-[#11141d] border border-zinc-800 rounded-3xl max-w-3xl w-full p-5 sm:p-6 grid grid-cols-1 sm:grid-cols-[minmax(220px,320px)_1fr] gap-6 relative shadow-2xl"
          >
            <button
              type="button"
              onClick={() => setSelectedCard(null)}
              className="absolute top-4 right-4 text-zinc-400 hover:text-white cursor-pointer"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>

            <img
              src={selectedCard.url}
              alt={selectedCard.guestName}
              className="w-full aspect-[744/1040] object-cover rounded-2xl border border-zinc-700"
            />

            <div className="flex flex-col justify-between gap-4">
              <div className="space-y-2.5 pr-6">
                <div className="flex flex-wrap items-center gap-2">
                  {selectedCard.sequenceNumber && (
                    <span className="px-2.5 py-0.5 rounded-full bg-zinc-900 border border-zinc-700 text-xs font-mono text-zinc-300">
                      #{selectedCard.sequenceNumber}
                    </span>
                  )}
                  {selectedCard.isSecretRare && (
                    <span className="px-2.5 py-0.5 rounded-full bg-amber-400 text-black text-xs font-extrabold">
                      ★ SECRET RARE
                    </span>
                  )}
                </div>
                <h3 className="text-2xl font-bold text-white">{selectedCard.guestName}</h3>
                {selectedCard.quote && (
                  <p className="text-sm text-zinc-300 italic leading-relaxed">
                    &ldquo;{selectedCard.quote}&rdquo;
                  </p>
                )}
              </div>

              <div className="space-y-3">
                {selectedQrUrl && (
                  <div className="flex items-center gap-3 p-3 rounded-2xl bg-zinc-950 border border-zinc-800">
                    <img
                      src={selectedQrUrl}
                      alt="Scan to download"
                      className="w-24 h-24 bg-white rounded-xl p-1.5 shrink-0"
                    />
                    <div className="text-xs text-zinc-400 space-y-1">
                      <div className="flex items-center gap-1.5 text-zinc-200 font-semibold">
                        <QrCode className="w-3.5 h-3.5 text-amber-400" />
                        <span>Scan to Save</span>
                      </div>
                      <p>Point a phone camera here to download this 300 DPI keepsake card.</p>
                    </div>
                  </div>
                )}

                <a
                  href={`/api/cards/download/${encodeURIComponent(selectedCard.filename)}`}
                  download={selectedCard.filename}
                  className="w-full py-2.5 px-4 rounded-xl bg-amber-400 hover:bg-amber-300 text-black text-xs font-bold flex items-center justify-center gap-2 transition-colors"
                >
                  <Download className="w-4 h-4" />
                  <span>Download 300 DPI PNG</span>
                </a>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

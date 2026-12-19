/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useRef, useEffect, useState } from 'react';
import { CardState, CardTemplateConfig, PokemonEnergyType, TemplateId } from '../types/card';
import { BASIC_SV_ENERGY_PROFILES } from '../utils/canvasRenderer';
import { isSecretRareNumber } from '../utils/cardLogic';
import { Printer, Download, RotateCcw, Plus, Trash2, Wand2, Sparkles, ExternalLink, FileSpreadsheet, Archive } from 'lucide-react';

interface OperatorPanelProps {
  cardState: CardState;
  templates: CardTemplateConfig[];
  currentTemplate: CardTemplateConfig;
  onUpdateState: (partial: Partial<CardState>) => void;
  onUpdateTransform: (partial: Partial<CardState['photoTransform']>) => void;
  onResetCrop: () => void;
  onTriggerPrint: () => void;
  onTriggerSave: () => void;
  isSaving: boolean;
  saveSuccessMsg: string | null;
  onOpenTemplateStudio?: () => void;
  onDeleteTemplate?: (id: string) => void;
  onRestoreTemplates?: () => void;
  onRemovePhotoBackground?: () => void;
  isRemovingPhotoBg?: boolean;
  backdropSlot?: React.ReactNode;
  onUploadEventLogo?: (file: File) => void;
  onRemoveEventLogo?: () => void;
  onUploadBoosterArtwork?: (file: File) => void;
  onUploadCardBack?: (file: File) => void;
}

export const OperatorPanel: React.FC<OperatorPanelProps> = ({
  cardState,
  templates,
  currentTemplate,
  onUpdateState,
  onUpdateTransform,
  onResetCrop,
  onTriggerPrint,
  onTriggerSave,
  isSaving,
  saveSuccessMsg,
  onOpenTemplateStudio,
  onDeleteTemplate,
  onRestoreTemplates,
  onRemovePhotoBackground,
  isRemovingPhotoBg = false,
  backdropSlot,
  onUploadEventLogo,
  onRemoveEventLogo,
  onUploadBoosterArtwork,
  onUploadCardBack
}) => {
  const [activeTab, setActiveTab] = useState<'card' | 'photo'>('card');
  const nameInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    nameInputRef.current?.focus();
  }, []);

  return (
    <div className="flex flex-col bg-[#111318] rounded-2xl border border-zinc-800/90 text-zinc-100 overflow-hidden">
      {/* Segmented Mode Switcher */}
      <div className="px-5 pt-4 pb-3 border-b border-zinc-800/80 flex items-center justify-between gap-3">
        <div className="inline-flex items-center p-1 bg-zinc-950 rounded-lg border border-zinc-800/80 w-full">
          <button
            type="button"
            onClick={() => setActiveTab('card')}
            className={`flex-1 py-1.5 px-3 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'card'
                ? 'bg-zinc-800 text-white'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Card &amp; 2nd Screen
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('photo')}
            className={`flex-1 py-1.5 px-3 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'photo'
                ? 'bg-zinc-800 text-white'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Photo &amp; Backdrop
          </button>
        </div>
      </div>

      {/* Scrollable Inspector Body */}
      <div className="p-5 space-y-5 overflow-y-auto max-h-[calc(100vh-260px)]">
        {activeTab === 'card' ? (
          <>
            {/* 1. 2ND SCREEN EVENT BANNER (BRIDE & GROOM) */}
            <div className="space-y-3">
              <div className="flex items-baseline justify-between">
                <h2 className="text-xs font-semibold text-zinc-200">
                  2nd Screen Event Display
                </h2>
                <span className="text-[11px] text-zinc-500">
                  Syncs live to guest screen
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="sm:col-span-2 space-y-1">
                  <label htmlFor="couple-names-input" className="text-xs text-zinc-400 block">
                    Bride &amp; Groom Name
                  </label>
                  <input
                    id="couple-names-input"
                    type="text"
                    value={cardState.coupleNames}
                    onChange={(e) => onUpdateState({ coupleNames: e.target.value })}
                    placeholder="e.g. Sarah & David Wedding"
                    maxLength={60}
                    className="w-full px-3 py-2 bg-zinc-950 border border-zinc-800 focus:border-amber-400/80 rounded-lg text-sm font-medium text-white placeholder-zinc-600 focus:outline-none transition-colors"
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor="wedding-date-input" className="text-xs text-zinc-400 block">
                    Event Date
                  </label>
                  <input
                    id="wedding-date-input"
                    type="text"
                    value={cardState.weddingDate}
                    onChange={(e) => onUpdateState({ weddingDate: e.target.value })}
                    placeholder="YYYY.MM.DD"
                    maxLength={24}
                    className="w-full px-3 py-2 bg-zinc-950 border border-zinc-800 focus:border-amber-400/80 rounded-lg text-sm font-mono tabular-nums text-white placeholder-zinc-600 focus:outline-none transition-colors"
                  />
                </div>
              </div>
            </div>

            <div className="border-t border-zinc-800/80" />

            {/* 2. CARD TEXT FIELDS */}
            {currentTemplate.hideTextOverlay ? (
              <p className="text-xs text-zinc-400 leading-relaxed">
                This layout uses fixed card artwork. Switch to the <strong className="text-zinc-200">Photo &amp; Backdrop</strong> tab to frame your photo.
              </p>
            ) : (
              <div className="space-y-4">
                <h2 className="text-xs font-semibold text-zinc-200">
                  Card Text
                </h2>

                {/* Card Title */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <label htmlFor="guest-name-input" className="text-zinc-400">
                      Card Title
                    </label>
                    <span className="text-[11px] font-mono tabular-nums text-zinc-500">
                      {cardState.guestName.length}/40
                    </span>
                  </div>
                  <div className="relative">
                    <input
                      id="guest-name-input"
                      ref={nameInputRef}
                      type="text"
                      value={cardState.guestName}
                      onChange={(e) => onUpdateState({ guestName: e.target.value })}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          onTriggerPrint();
                        }
                      }}
                      placeholder="e.g. Wedding Celebration"
                      maxLength={40}
                      className="w-full px-3 py-2.5 pr-14 bg-zinc-950 border border-zinc-800 focus:border-amber-400/80 rounded-lg text-sm font-semibold text-white placeholder-zinc-600 focus:outline-none transition-colors"
                    />
                    {cardState.guestName && (
                      <button
                        type="button"
                        onClick={() => {
                          onUpdateState({ guestName: '' });
                          nameInputRef.current?.focus();
                        }}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-zinc-500 hover:text-zinc-200 px-1.5 py-0.5 transition-colors cursor-pointer"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>

                {/* Card Subtitle */}
                <div className="space-y-1">
                  <label htmlFor="hp-input" className="text-xs text-zinc-400 block">
                    {currentTemplate.id === 'supporter' ? 'Card Subtitle' : 'Hit Points (HP)'}
                  </label>
                  <input
                    id="hp-input"
                    type="text"
                    value={cardState.hp}
                    onChange={(e) => onUpdateState({ hp: e.target.value })}
                    placeholder={currentTemplate.id === 'supporter' ? 'e.g. Bride & Groom' : 'e.g. HP 60'}
                    className="w-full px-3 py-2 bg-zinc-950 border border-zinc-800 focus:border-amber-400/80 rounded-lg text-sm text-white placeholder-zinc-600 focus:outline-none transition-colors italic"
                  />
                </div>

                {/* Card Detail Text + Quick Presets */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <label htmlFor="wedding-words-textarea" className="text-zinc-400">
                      Card Detail
                    </label>
                    {cardState.customAttackDescription && (
                      <button
                        type="button"
                        onClick={() => onUpdateState({ customAttackDescription: undefined })}
                        className="text-[11px] text-amber-400 hover:text-amber-300 cursor-pointer"
                      >
                        Reset
                      </button>
                    )}
                  </div>

                  {currentTemplate.presetAttacks.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {currentTemplate.presetAttacks.map((att, i) => {
                        const isCurrent =
                          cardState.selectedAttackIndex === i &&
                          (!cardState.customAttackDescription ||
                            cardState.customAttackDescription === att.description);
                        return (
                          <button
                            key={att.name}
                            type="button"
                            onClick={() =>
                              onUpdateState({
                                selectedAttackIndex: i,
                                customAttackDescription: att.description
                              })
                            }
                            className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer border whitespace-nowrap ${
                              isCurrent
                                ? 'bg-amber-400/15 text-amber-300 border-amber-400/40'
                                : 'bg-zinc-950 text-zinc-400 border-zinc-800 hover:text-zinc-200 hover:border-zinc-700'
                            }`}
                          >
                            {att.name}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  <textarea
                    id="wedding-words-textarea"
                    rows={3}
                    value={
                      cardState.customAttackDescription !== undefined
                        ? cardState.customAttackDescription
                        : currentTemplate.presetAttacks[cardState.selectedAttackIndex]?.description || ''
                    }
                    onChange={(e) => onUpdateState({ customAttackDescription: e.target.value })}
                    placeholder="Type custom celebration message or card effect..."
                    className="w-full px-3 py-2 bg-zinc-950 border border-zinc-800 focus:border-amber-400/80 rounded-lg text-xs text-white placeholder-zinc-600 focus:outline-none resize-none leading-relaxed transition-colors"
                  />
                </div>

                {/* Card Footer: Illus. line, date, card number (bottom-left of the card) */}
                <div className="grid grid-cols-1 sm:grid-cols-[1.4fr_1fr_0.8fr] gap-2.5">
                  <div className="space-y-1">
                    <label htmlFor="illus-line-input" className="text-xs text-zinc-400 block">
                      Illus. line
                    </label>
                    <input
                      id="illus-line-input"
                      type="text"
                      value={cardState.illusLine ?? ''}
                      onChange={(e) => onUpdateState({ illusLine: e.target.value })}
                      placeholder="Illus. PokéBooth"
                      maxLength={32}
                      className="w-full px-3 py-2 bg-zinc-950 border border-zinc-800 focus:border-amber-400/80 rounded-lg text-sm text-white placeholder-zinc-600 focus:outline-none transition-colors"
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="footer-date-input" className="text-xs text-zinc-400 block">
                      Date
                    </label>
                    <input
                      id="footer-date-input"
                      type="text"
                      value={cardState.footerDate ?? ''}
                      onChange={(e) => onUpdateState({ footerDate: e.target.value })}
                      placeholder={cardState.weddingDate || 'YYYY.MM.DD'}
                      title="Leave empty to use the Event Date"
                      maxLength={24}
                      className="w-full px-3 py-2 bg-zinc-950 border border-zinc-800 focus:border-amber-400/80 rounded-lg text-sm font-mono tabular-nums text-white placeholder-zinc-600 focus:outline-none transition-colors"
                    />
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-1">
                      <label htmlFor="card-number-input" className="text-xs text-zinc-400 block">
                        Number
                      </label>
                      {isSecretRareNumber(cardState.sequenceNumber) && (
                        <span className="px-1.5 py-0.5 rounded bg-amber-400/20 border border-amber-400/50 text-[10px] font-bold text-amber-300 flex items-center gap-0.5">
                          <Sparkles className="w-2.5 h-2.5" />
                          SR ★
                        </span>
                      )}
                    </div>
                    <input
                      id="card-number-input"
                      type="text"
                      value={cardState.sequenceNumber}
                      onChange={(e) => {
                        const val = e.target.value;
                        onUpdateState({ sequenceNumber: val });
                        const m = /^\s*(\d+)\s*\/\s*(\d+)\s*$/.exec(val);
                        if (m) {
                          fetch('/api/keepsake/counter', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ nextNumber: parseInt(m[1], 10), setTotal: parseInt(m[2], 10) })
                          }).catch(() => {});
                        }
                      }}
                      placeholder="001/150"
                      title="Goes up by one with each saved card; exceeding the set total unlocks gold Secret Rare ★"
                      maxLength={9}
                      className={`w-full px-3 py-2 bg-zinc-950 border rounded-lg text-sm font-mono tabular-nums text-white placeholder-zinc-600 focus:outline-none transition-colors ${
                        isSecretRareNumber(cardState.sequenceNumber)
                          ? 'border-amber-400/80 text-amber-200'
                          : 'border-zinc-800 focus:border-amber-400/80'
                      }`}
                    />
                  </div>
                </div>
                <p className="text-[11px] text-zinc-500 -mt-2">
                  Persists on server. Past set total (e.g. 151/150) unlocks gold ★ Secret Rare mode!
                </p>

                {/* Event logo: optional set-style logo, right-middle on the card */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-zinc-400">Event logo</span>
                    {cardState.eventLogoUrl && onRemoveEventLogo && (
                      <button
                        type="button"
                        onClick={onRemoveEventLogo}
                        className="text-[11px] text-zinc-500 hover:text-rose-400 cursor-pointer"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                  {cardState.eventLogoUrl && (
                    <>
                      <div className="flex items-center gap-3">
                        <img
                          src={cardState.eventLogoUrl}
                          alt="Event logo"
                          className="h-10 max-w-[45%] object-contain bg-zinc-950 border border-zinc-800 rounded-md p-1"
                        />
                        <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={cardState.showEventLogo !== false}
                            onChange={(e) => onUpdateState({ showEventLogo: e.target.checked })}
                            className="accent-amber-400 w-3.5 h-3.5 cursor-pointer"
                          />
                          Show on card
                        </label>
                      </div>
                      <div className="flex items-center gap-3">
                        <label htmlFor="event-logo-size" className="text-xs text-zinc-400 w-8">
                          Size
                        </label>
                        <input
                          id="event-logo-size"
                          type="range"
                          min={0.5}
                          max={1.5}
                          step={0.05}
                          value={cardState.eventLogoScale ?? 1}
                          onChange={(e) => onUpdateState({ eventLogoScale: parseFloat(e.target.value) })}
                          className="flex-1 accent-amber-400 cursor-pointer"
                        />
                        <span className="text-[11px] font-mono tabular-nums text-zinc-500 w-10 text-right">
                          {Math.round((cardState.eventLogoScale ?? 1) * 100)}%
                        </span>
                      </div>
                      {/* Placement: move from the layout's right-middle spot; the card keeps it in bounds */}
                      <div className="flex items-center gap-3">
                        <label htmlFor="event-logo-x" className="text-xs text-zinc-400 w-8" title="Move left or right">
                          ↔
                        </label>
                        <input
                          id="event-logo-x"
                          type="range"
                          min={-500}
                          max={250}
                          step={2}
                          value={cardState.eventLogoOffsetX ?? 0}
                          onChange={(e) => onUpdateState({ eventLogoOffsetX: parseInt(e.target.value, 10) })}
                          aria-label="Move logo left or right"
                          className="flex-1 accent-amber-400 cursor-pointer"
                        />
                        <span className="text-[11px] font-mono tabular-nums text-zinc-500 w-10 text-right">
                          {(cardState.eventLogoOffsetX ?? 0) > 0 ? '+' : ''}
                          {cardState.eventLogoOffsetX ?? 0}
                        </span>
                      </div>
                      <div className="flex items-center gap-3">
                        <label htmlFor="event-logo-y" className="text-xs text-zinc-400 w-8" title="Move up or down">
                          ↕
                        </label>
                        <input
                          id="event-logo-y"
                          type="range"
                          min={-500}
                          max={500}
                          step={2}
                          value={cardState.eventLogoOffsetY ?? 0}
                          onChange={(e) => onUpdateState({ eventLogoOffsetY: parseInt(e.target.value, 10) })}
                          aria-label="Move logo up or down"
                          className="flex-1 accent-amber-400 cursor-pointer"
                        />
                        <span className="text-[11px] font-mono tabular-nums text-zinc-500 w-10 text-right">
                          {(cardState.eventLogoOffsetY ?? 0) > 0 ? '+' : ''}
                          {cardState.eventLogoOffsetY ?? 0}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-zinc-500">
                        <span>↔ left / right · ↕ up / down</span>
                        {((cardState.eventLogoOffsetX ?? 0) !== 0 || (cardState.eventLogoOffsetY ?? 0) !== 0) && (
                          <button
                            type="button"
                            onClick={() => onUpdateState({ eventLogoOffsetX: 0, eventLogoOffsetY: 0 })}
                            className="text-amber-400 hover:text-amber-300 cursor-pointer"
                          >
                            Reset position
                          </button>
                        )}
                      </div>
                    </>
                  )}
                  {onUploadEventLogo && (
                    <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-zinc-800 hover:border-amber-400/60 text-xs text-zinc-300 hover:text-white cursor-pointer transition-colors">
                      <Plus className="w-3.5 h-3.5" />
                      <span>{cardState.eventLogoUrl ? 'Replace logo' : 'Upload logo'}</span>
                      <input
                        type="file"
                        accept="image/png,image/webp,image/svg+xml,image/jpeg"
                        className="sr-only"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) onUploadEventLogo(f);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  )}
                  {!cardState.eventLogoUrl && (
                    <p className="text-[11px] text-zinc-500">
                      Optional. A PNG with a transparent background works best; it sits on the right-middle of the card.
                    </p>
                  )}
                </div>
              </div>
            )}

            {/* 3. CARD LAYOUT (Compact Row or Switcher Grid) */}
            <div className="pt-4 border-t border-zinc-800/80 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-zinc-400">
                  Layout · <strong className="text-zinc-200 font-medium">{currentTemplate.name}</strong>
                </span>
                <div className="flex items-center gap-3">
                  {onRestoreTemplates && templates.length <= 1 && (
                    <button
                      type="button"
                      onClick={onRestoreTemplates}
                      className="text-zinc-400 hover:text-zinc-200 text-xs transition-colors cursor-pointer"
                    >
                      Restore
                    </button>
                  )}
                  {onOpenTemplateStudio && (
                    <button
                      type="button"
                      onClick={onOpenTemplateStudio}
                      className="text-amber-400 hover:text-amber-300 text-xs flex items-center gap-1 transition-colors cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                      <span>Upload Custom</span>
                    </button>
                  )}
                </div>
              </div>

              {templates.length > 1 && (
                <div className="grid grid-cols-2 gap-2">
                  {templates.map((tpl) => {
                    const isSelected = cardState.templateId === tpl.id;
                    return (
                      <div key={tpl.id} className="relative group">
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateState({
                              templateId: tpl.id as TemplateId,
                              stage: tpl.defaultStage,
                              hp: tpl.defaultHp,
                              selectedAttackIndex: 0
                            })
                          }
                          className={`w-full px-3 py-2 rounded-lg border text-left text-xs font-medium truncate transition-colors cursor-pointer ${
                            isSelected
                              ? 'bg-zinc-800 border-amber-400/50 text-white'
                              : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                          }`}
                        >
                          {tpl.name}
                        </button>
                        {onDeleteTemplate && tpl.isCustom && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteTemplate(tpl.id);
                            }}
                            title={`Delete ${tpl.name}`}
                            className="absolute -top-1.5 -right-1.5 w-5 h-5 bg-zinc-900 border border-zinc-700 hover:border-rose-500 text-zinc-400 hover:text-rose-400 rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                          >
                            <Trash2 className="w-2.5 h-2.5" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
              {/* Energy Type & Card Color Picker (only for the Basic Pokémon layout) */}
              {currentTemplate.id === 'basic_sv' && (
                <div className="pt-3 border-t border-zinc-800/70 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-zinc-400">Energy Type &amp; Card Color</span>
                    <span className="text-[11px] font-medium text-amber-300">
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
                          onClick={() => onUpdateState({ pokemonEnergyType: eKey })}
                          title={info.label}
                          className={`flex flex-col items-center gap-1 p-1.5 rounded-lg border transition-colors cursor-pointer ${
                            active
                              ? 'bg-zinc-800 border-amber-400 text-white'
                              : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:border-zinc-600'
                          }`}
                        >
                          <img
                            src={`/templates/energies/${eKey}.png?v=1`}
                            alt={info.label}
                            className="w-6 h-6 object-contain"
                          />
                          <span className="text-[9px] truncate w-full text-center">{info.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {templates.length > 1 && (
                <div className="space-y-2">
                <label className="flex items-center justify-between gap-3 pt-2 border-t border-zinc-800/70 cursor-pointer select-none">
                  <div className="space-y-0.5">
                    <span className="text-xs font-medium text-zinc-200 block">
                      Guest Booster Pack Pull
                    </span>
                    <span className="text-[11px] text-zinc-500 block">
                      Let guests rip a mystery pack on the 2nd screen for a random layout
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={cardState.enablePackOpening !== false}
                    onChange={(e) => onUpdateState({ enablePackOpening: e.target.checked })}
                    className="accent-amber-400 w-4 h-4 shrink-0 cursor-pointer"
                  />
                </label>
                <div className="pt-2 border-t border-zinc-800/70 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <label className="block text-xs font-medium text-zinc-200" htmlFor="booster-pack-artwork">
                      Booster Pack Cover Design
                    </label>
                    {cardState.boosterPackArtworkUrl && (
                      <button
                        type="button"
                        onClick={() => onUpdateState({ boosterPackArtworkUrl: null })}
                        className="text-[10px] text-rose-300 hover:text-rose-200 cursor-pointer"
                      >
                        Reset to default
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-3">
                    {cardState.boosterPackArtworkUrl && (
                      <img
                        src={cardState.boosterPackArtworkUrl}
                        alt="Booster pack cover preview"
                        className="w-11 h-16 object-cover rounded-lg border border-zinc-700 shrink-0 bg-zinc-900"
                      />
                    )}
                    <div className="flex-1 min-w-0 space-y-1.5">
                      <input
                        id="booster-pack-artwork"
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) onUploadBoosterArtwork?.(file);
                          e.currentTarget.value = '';
                        }}
                        className="block w-full text-[11px] text-zinc-400 file:mr-2 file:rounded-md file:border-0 file:bg-amber-400 hover:file:bg-amber-300 file:px-2.5 file:py-1.5 file:text-[11px] file:font-bold file:text-black file:cursor-pointer"
                      />
                      <p className="text-[10px] text-zinc-500">
                        Upload any photo to wrap onto the 3D foil booster pack.
                      </p>
                    </div>
                  </div>
                </div>
                <div className="pt-2 border-t border-zinc-800/70 space-y-2">
                  <label className="block text-xs font-medium text-zinc-200" htmlFor="card-back-artwork">Back of card artwork</label>
                  <input id="card-back-artwork" type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => { const file = e.target.files?.[0]; if (file) onUploadCardBack?.(file); e.currentTarget.value = ''; }} className="block w-full text-[11px] text-zinc-400 file:mr-2 file:rounded-md file:border-0 file:bg-amber-400 file:px-2 file:py-1.5 file:text-[11px] file:font-bold file:text-black" />
                  <p className="text-[10px] text-zinc-500">The uploaded back prints on a second, aligned duplex page.</p>
                  {cardState.cardBackArtworkUrl && <button type="button" onClick={() => onUpdateState({ cardBackArtworkUrl: null })} className="text-[10px] text-rose-300 cursor-pointer">Remove back artwork</button>}
                </div>
                </div>
              )}
            </div>
          </>
        ) : (
          /* TAB 2: PHOTO FRAMING & VIRTUAL BACKDROP */
          <div className="space-y-5">
            <div className="space-y-3.5">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold text-zinc-200">
                  Photo Framing
                </h2>
                <div className="flex items-center gap-2.5">
                  {onRemovePhotoBackground && cardState.photoUrl && (
                    <button
                      type="button"
                      onClick={onRemovePhotoBackground}
                      disabled={isRemovingPhotoBg}
                      className="text-xs text-amber-300 hover:text-amber-200 flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <Wand2 className="w-3.5 h-3.5" />
                      <span>{isRemovingPhotoBg ? 'Removing…' : 'Remove BG'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onResetCrop}
                    className="text-xs text-zinc-400 hover:text-white flex items-center gap-1 transition-colors cursor-pointer"
                    title="Reset framing (Hotkey R)"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Reset</span>
                  </button>
                </div>
              </div>

              {/* Scale */}
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs text-zinc-400">
                  <span>Scale</span>
                  <span className="font-mono tabular-nums text-zinc-200">
                    {cardState.photoTransform.zoom.toFixed(2)}×
                  </span>
                </div>
                <input
                  type="range"
                  min="0.5"
                  max="2.5"
                  step="0.05"
                  value={cardState.photoTransform.zoom}
                  onChange={(e) => onUpdateTransform({ zoom: parseFloat(e.target.value) })}
                  className="w-full accent-amber-400"
                />
              </div>

              {/* Pan X & Pan Y */}
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs text-zinc-400">
                    <span>Offset X</span>
                    <span className="font-mono tabular-nums text-zinc-200">
                      {cardState.photoTransform.panX}px
                    </span>
                  </div>
                  <input
                    type="range"
                    min="-250"
                    max="250"
                    step="5"
                    value={cardState.photoTransform.panX}
                    onChange={(e) => onUpdateTransform({ panX: parseInt(e.target.value, 10) })}
                    className="w-full accent-amber-400"
                  />
                </div>
                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs text-zinc-400">
                    <span>Offset Y</span>
                    <span className="font-mono tabular-nums text-zinc-200">
                      {cardState.photoTransform.panY}px
                    </span>
                  </div>
                  <input
                    type="range"
                    min="-250"
                    max="250"
                    step="5"
                    value={cardState.photoTransform.panY}
                    onChange={(e) => onUpdateTransform({ panY: parseInt(e.target.value, 10) })}
                    className="w-full accent-amber-400"
                  />
                </div>
              </div>

              {/* Rotation & Corner Guides */}
              <div className="flex items-center justify-between pt-1">
                <div className="flex items-center gap-1">
                  {[-90, 0, 90, 180].map((deg) => (
                    <button
                      key={deg}
                      type="button"
                      onClick={() => onUpdateTransform({ rotation: deg })}
                      className={`text-xs px-2.5 py-1 rounded-md font-mono tabular-nums transition-colors cursor-pointer ${
                        cardState.photoTransform.rotation === deg
                          ? 'bg-zinc-200 text-zinc-950 font-semibold'
                          : 'bg-zinc-950 border border-zinc-800 text-zinc-400 hover:text-white'
                      }`}
                    >
                      {deg}°
                    </button>
                  ))}
                </div>

                <label className="flex items-center gap-2 text-xs text-zinc-400 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={cardState.showCornerGuides}
                    onChange={(e) => onUpdateState({ showCornerGuides: e.target.checked })}
                    className="rounded border-zinc-700 bg-zinc-900 accent-amber-400 w-3.5 h-3.5 cursor-pointer"
                  />
                  <span>Corner guides</span>
                </label>
              </div>
            </div>

            {backdropSlot && (
              <div className="pt-4 border-t border-zinc-800/80">
                {backdropSlot}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Pinned Primary Print & Save Actions */}
      <div className="p-5 pt-4 border-t border-zinc-800/80 bg-[#0e1015] space-y-2.5">
        <button
          type="button"
          onClick={onTriggerPrint}
          className="w-full h-11 bg-emerald-500 hover:bg-emerald-400 active:bg-emerald-600 text-zinc-950 rounded-xl font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
        >
          <Printer className="w-4 h-4" />
          <span>Print Card</span>
          <span className="text-[11px] font-mono opacity-75">[Enter]</span>
        </button>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onTriggerSave}
            disabled={isSaving}
            className="h-9 px-3 bg-zinc-900 hover:bg-zinc-800 text-zinc-200 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition-colors border border-zinc-800 disabled:opacity-50 whitespace-nowrap cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-zinc-400" />
            <span>{isSaving ? 'Saving…' : 'Save PNG'}</span>
          </button>

          <button
            type="button"
            onClick={() =>
              onUpdateState({
                printMode:
                  cardState.printMode === 'single_4x6'
                    ? 'gang_2up'
                    : cardState.printMode === 'gang_2up'
                    ? 'gang_4up'
                    : 'single_4x6'
              })
            }
            className="h-9 px-3 bg-zinc-900 hover:bg-zinc-800 text-zinc-300 hover:text-white rounded-lg text-xs font-mono tabular-nums flex items-center justify-center transition-colors border border-zinc-800 whitespace-nowrap cursor-pointer"
          >
            {cardState.printMode === 'single_4x6'
              ? 'Sheet: 1-Up'
              : cardState.printMode === 'gang_2up'
              ? 'Sheet: 2-Up'
              : 'Sheet: 4-Up'}
          </button>
        </div>

        {/* Wedding Keepsakes Quick Bar */}
        <div className="grid grid-cols-3 gap-1.5 pt-1">
          <a
            href="/gallery"
            target="_blank"
            rel="noopener noreferrer"
            className="h-8 px-2 bg-zinc-900/90 hover:bg-zinc-800 text-amber-300 hover:text-amber-200 rounded-lg text-[11px] font-medium flex items-center justify-center gap-1 transition-colors border border-zinc-800 whitespace-nowrap"
            title="Open Live Wedding Pokédex Gallery Wall"
          >
            <ExternalLink className="w-3 h-3 shrink-0" />
            <span>Gallery</span>
          </a>
          <a
            href="/api/keepsake/export-zip"
            className="h-8 px-2 bg-zinc-900/90 hover:bg-zinc-800 text-emerald-300 hover:text-emerald-200 rounded-lg text-[11px] font-medium flex items-center justify-center gap-1 transition-colors border border-zinc-800 whitespace-nowrap"
            title="Download all captured cards + guestbook CSV as a ZIP"
          >
            <Archive className="w-3 h-3 shrink-0" />
            <span>All .zip</span>
          </a>
          <a
            href="/api/keepsake/guestbook?format=csv"
            className="h-8 px-2 bg-zinc-900/90 hover:bg-zinc-800 text-sky-300 hover:text-sky-200 rounded-lg text-[11px] font-medium flex items-center justify-center gap-1 transition-colors border border-zinc-800 whitespace-nowrap"
            title="Export digital wedding guestbook CSV"
          >
            <FileSpreadsheet className="w-3 h-3 shrink-0" />
            <span>Guestbook</span>
          </a>
        </div>

        {saveSuccessMsg && (
          <p className="text-xs font-mono text-emerald-400 truncate text-center pt-0.5">
            {saveSuccessMsg}
          </p>
        )}
      </div>
    </div>
  );
};

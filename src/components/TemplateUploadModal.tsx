/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect, useCallback } from 'react';
import { CardTemplateConfig, TemplateId } from '../types/card';
import {
  validateTemplateConfig,
  createDefaultCustomTemplate,
  exportTemplateAsJson,
  CARD_WIDTH_PX,
  CARD_HEIGHT_PX
} from '../utils/cardLogic';
import {
  X,
  Upload,
  FileCode,
  Sliders,
  Check,
  AlertCircle,
  Eye,
  Download,
  Trash2,
  RefreshCw,
  Sparkles,
  Layers
} from 'lucide-react';

interface TemplateUploadModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaveTemplate: (template: CardTemplateConfig) => Promise<void>;
  existingTemplates: CardTemplateConfig[];
  onDeleteTemplate?: (id: string) => Promise<void>;
  onRestoreTemplates?: () => Promise<void> | void;
  currentTemplateId: TemplateId;
  onSelectTemplate?: (id: string) => void;
}

type TabMode = 'graphic' | 'calibrator' | 'details' | 'json';

export const TemplateUploadModal: React.FC<TemplateUploadModalProps> = ({
  isOpen,
  onClose,
  onSaveTemplate,
  existingTemplates,
  onDeleteTemplate,
  onRestoreTemplates,
  currentTemplateId,
  onSelectTemplate
}) => {
  const [activeTab, setActiveTab] = useState<TabMode>('graphic');
  const [templateDraft, setTemplateDraft] = useState<CardTemplateConfig>(() =>
    createDefaultCustomTemplate('New Custom Template')
  );
  const [uploadedImagePreview, setUploadedImagePreview] = useState<string | null>(null);
  const [jsonText, setJsonText] = useState<string>('');
  const [validationError, setValidationError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [saveSuccess, setSaveSuccess] = useState<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const jsonFileInputRef = useRef<HTMLInputElement>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);

  // Initialize draft when modal opens
  useEffect(() => {
    if (isOpen) {
      const initial = createDefaultCustomTemplate(`Custom Card ${existingTemplates.filter(t => t.isCustom).length + 1}`);
      setTemplateDraft(initial);
      setUploadedImagePreview(null);
      setJsonText(exportTemplateAsJson(initial));
      setValidationError(null);
      setSaveSuccess(false);
      setActiveTab('graphic');
    }
  }, [isOpen, existingTemplates]);

  // Handle ESC key
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  // Quick bounding box presets
  const applyArtPreset = (type: 'classic' | 'wide' | 'full' | 'square') => {
    let artWindow = { ...templateDraft.artWindow };
    if (type === 'classic') {
      artWindow = { x: 65, y: 115, width: 620, height: 435, borderRadius: 12 };
    } else if (type === 'wide') {
      artWindow = { x: 55, y: 140, width: 640, height: 510, borderRadius: 14 };
    } else if (type === 'full') {
      artWindow = { x: 35, y: 105, width: 680, height: 550, borderRadius: 18 };
    } else if (type === 'square') {
      artWindow = { x: 105, y: 115, width: 540, height: 540, borderRadius: 16 };
    }
    setTemplateDraft((prev) => ({ ...prev, artWindow }));
  };

  // Process uploaded image file (PNG / SVG / WebP / JPG)
  const handleImageFile = useCallback((file: File) => {
    if (!file.type.startsWith('image/')) {
      setValidationError('Please upload a valid image file (PNG, SVG, or WebP recommended).');
      return;
    }

    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = reader.result as string;
      setUploadedImagePreview(dataUrl);

      // Attempt server upload for permanent URL; fallback to dataUrl
      let finalUrl = dataUrl;
      try {
        const res = await fetch('/api/templates/upload-overlay', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ dataUrl, filename: file.name })
        });
        if (res.ok) {
          const json = await res.json();
          if (json.url) finalUrl = json.url;
        }
      } catch (err) {
        console.warn('Could not save overlay to server; using local data URL fallback', err);
      }

      setTemplateDraft((prev) => ({
        ...prev,
        overlayImageUrl: finalUrl,
        hideDefaultFrame: true, // Default to true so custom frame is visible
        hideTextOverlay: true // Direct card graphic: do not overlay synthetic card text/abilities
      }));
      setValidationError(null);
    };
    reader.readAsDataURL(file);
  }, []);

  // Process imported JSON file
  const handleJsonFile = useCallback((file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(reader.result as string);
        const validated = validateTemplateConfig(parsed);
        if (validated.valid && validated.template) {
          setTemplateDraft(validated.template);
          setJsonText(JSON.stringify(parsed, null, 2));
          if (validated.template.overlayImageUrl) {
            setUploadedImagePreview(validated.template.overlayImageUrl);
          }
          setValidationError(null);
          setActiveTab('calibrator');
        } else {
          setValidationError(`JSON Error: ${validated.errors.join(', ')}`);
        }
      } catch (err: any) {
        setValidationError(`Failed to parse JSON file: ${err.message}`);
      }
    };
    reader.readAsText(file);
  }, []);

  // Live mini preview rendering in modal calibrator
  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = CARD_WIDTH_PX;
    const h = CARD_HEIGHT_PX;
    ctx.clearRect(0, 0, w, h);

    // Card background
    ctx.fillStyle = templateDraft.themeColor || '#6366f1';
    ctx.fillRect(0, 0, w, h);

    // Inner body
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(28, 28, w - 56, h - 56);

    // Draw uploaded overlay image preview if available
    if (uploadedImagePreview) {
      const img = new Image();
      img.onload = () => {
        ctx.drawImage(img, 0, 0, w, h);
        drawCalibratorGuides();
      };
      img.src = uploadedImagePreview;
      return;
    }

    drawCalibratorGuides();

    function drawCalibratorGuides() {
      if (!ctx) return;
      const art = templateDraft.artWindow;

      // Art window transparent cutout simulation (photo zone)
      ctx.save();
      ctx.fillStyle = 'rgba(56, 189, 248, 0.25)';
      ctx.fillRect(art.x, art.y, art.width, art.height);

      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 4;
      ctx.setLineDash([8, 6]);
      ctx.strokeRect(art.x, art.y, art.width, art.height);
      ctx.setLineDash([]);

      // Label inside art window
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 24px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`ART WINDOW (${art.width} × ${art.height})`, art.x + art.width / 2, art.y + art.height / 2 - 14);
      ctx.font = '18px monospace';
      ctx.fillStyle = '#bae6fd';
      ctx.fillText(`X: ${art.x} · Y: ${art.y}`, art.x + art.width / 2, art.y + art.height / 2 + 18);

      // Header zone guide
      if (!templateDraft.hideTextOverlay) {
        const hb = templateDraft.headerBox;
        ctx.strokeStyle = 'rgba(234, 179, 8, 0.6)';
        ctx.lineWidth = 2;
        ctx.strokeRect(hb.x, hb.y, hb.width, hb.height);
        ctx.fillStyle = '#eab308';
        ctx.font = 'bold 16px monospace';
        ctx.textAlign = 'left';
        ctx.fillText('HEADER / GUEST NAME', hb.x + 8, hb.y + 20);

        // Attacks zone guide
        const ab = templateDraft.attacksBox;
        ctx.strokeStyle = 'rgba(168, 85, 247, 0.6)';
        ctx.strokeRect(ab.x, ab.y, ab.width, ab.height);
        ctx.fillStyle = '#c084fc';
        ctx.fillText('ATTACKS / CEREMONY MOVES', ab.x + 8, ab.y + 24);
      }

      ctx.restore();
    }
  }, [templateDraft, uploadedImagePreview]);

  // Handle Save
  const handleSave = async () => {
    const validated = validateTemplateConfig(templateDraft);
    if (!validated.valid || !validated.template) {
      setValidationError(`Validation Error: ${validated.errors.join(', ')}`);
      return;
    }

    setIsSubmitting(true);
    setValidationError(null);
    try {
      await onSaveTemplate(validated.template);
      setSaveSuccess(true);
      setTimeout(() => {
        onClose();
      }, 700);
    } catch (err: any) {
      setValidationError(`Failed to save template: ${err.message}`);
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  const customTemplates = existingTemplates.filter((t) => t.isCustom);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md">
      <div className="relative w-full max-w-5xl bg-[#111317] border border-[#232630] rounded-2xl shadow-2xl flex flex-col max-h-[92vh] overflow-hidden text-zinc-100 font-sans">
        {/* HEADER */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#232630] bg-[#14161d]">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400">
              <Layers className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold tracking-tight text-white flex items-center gap-2">
                Card Template Studio
                <span className="text-[11px] font-mono text-zinc-400 font-normal">
                  300 DPI · 744 × 1040 px (63 × 88 mm)
                </span>
              </h2>
              <p className="text-xs text-zinc-400">
                Upload custom card graphic frames, calibrate cutouts, or import JSON layout specs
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

        {/* TABS */}
        <div className="flex items-center gap-1 px-6 border-b border-[#232630] bg-[#12141a]">
          <button
            type="button"
            onClick={() => setActiveTab('graphic')}
            className={`px-4 py-3 text-xs font-mono font-medium border-b-2 transition-colors cursor-pointer flex items-center gap-2 ${
              activeTab === 'graphic'
                ? 'border-amber-400 text-amber-300 bg-amber-500/5'
                : 'border-transparent text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Upload className="w-3.5 h-3.5" />
            1. Frame Graphic (PNG/SVG)
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('calibrator')}
            className={`px-4 py-3 text-xs font-mono font-medium border-b-2 transition-colors cursor-pointer flex items-center gap-2 ${
              activeTab === 'calibrator'
                ? 'border-amber-400 text-amber-300 bg-amber-500/5'
                : 'border-transparent text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Sliders className="w-3.5 h-3.5" />
            2. Art Window Calibrator
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('details')}
            className={`px-4 py-3 text-xs font-mono font-medium border-b-2 transition-colors cursor-pointer flex items-center gap-2 ${
              activeTab === 'details'
                ? 'border-amber-400 text-amber-300 bg-amber-500/5'
                : 'border-transparent text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            3. Card Typography & Moves
          </button>

          <button
            type="button"
            onClick={() => {
              setJsonText(exportTemplateAsJson(templateDraft));
              setActiveTab('json');
            }}
            className={`px-4 py-3 text-xs font-mono font-medium border-b-2 transition-colors cursor-pointer flex items-center gap-2 ${
              activeTab === 'json'
                ? 'border-amber-400 text-amber-300 bg-amber-500/5'
                : 'border-transparent text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <FileCode className="w-3.5 h-3.5" />
            4. JSON Specification
          </button>
        </div>

        {/* ERROR / SUCCESS NOTICES */}
        {validationError && (
          <div className="mx-6 mt-4 p-3 bg-red-950/40 border border-red-800/60 rounded-xl text-xs text-red-300 flex items-center gap-2.5">
            <AlertCircle className="w-4 h-4 shrink-0 text-red-400" />
            <span>{validationError}</span>
          </div>
        )}

        {saveSuccess && (
          <div className="mx-6 mt-4 p-3 bg-emerald-950/40 border border-emerald-800/60 rounded-xl text-xs text-emerald-300 flex items-center gap-2.5">
            <Check className="w-4 h-4 shrink-0 text-emerald-400" />
            <span>Template successfully registered and activated!</span>
          </div>
        )}

        {/* MODAL BODY */}
        <div className="p-6 overflow-y-auto flex-1">
          {/* TAB 1: FRAME GRAPHIC UPLOAD */}
          {activeTab === 'graphic' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
                {/* Upload Dropzone */}
                <div className="space-y-4">
                  <h3 className="text-xs font-mono text-zinc-400 uppercase tracking-wider">
                    Upload Card Frame Image
                  </h3>
                  <div
                    onClick={() => fileInputRef.current?.click()}
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      if (e.dataTransfer.files?.[0]) {
                        handleImageFile(e.dataTransfer.files[0]);
                      }
                    }}
                    className="border-2 border-dashed border-[#2d3140] hover:border-amber-400/70 bg-[#161821] rounded-2xl p-8 flex flex-col items-center justify-center text-center cursor-pointer transition-all group"
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/png,image/svg+xml,image/webp,image/jpeg"
                      className="hidden"
                      onChange={(e) => {
                        if (e.target.files?.[0]) {
                          handleImageFile(e.target.files[0]);
                        }
                      }}
                    />
                    <div className="w-14 h-14 rounded-2xl bg-[#1d202c] group-hover:bg-amber-500/10 border border-[#2b2f3d] group-hover:border-amber-500/30 flex items-center justify-center text-zinc-400 group-hover:text-amber-400 mb-4 transition-all">
                      <Upload className="w-6 h-6" />
                    </div>
                    <span className="text-sm font-bold text-white mb-1">
                      Drop Transparent Card Frame Here
                    </span>
                    <span className="text-xs text-zinc-400 mb-3">
                      PNG (with cutout hole), SVG, or WebP
                    </span>
                    <span className="text-[11px] font-mono text-zinc-500 bg-[#1e212b] px-3 py-1 rounded-md border border-[#2b2f3d]">
                      Dimensions: 744 × 1040 px (63 × 88 mm, 300 DPI)
                    </span>
                  </div>

                  {/* Layer Options */}
                  <div className="p-4 bg-[#161821] border border-[#242733] rounded-xl space-y-3">
                    <span className="text-xs font-mono text-zinc-300 block">
                      Overlay Compositing Controls
                    </span>
                    <label className="flex items-center gap-3 cursor-pointer text-xs text-zinc-300">
                      <input
                        type="checkbox"
                        checked={templateDraft.hideDefaultFrame}
                        onChange={(e) =>
                          setTemplateDraft((prev) => ({
                            ...prev,
                            hideDefaultFrame: e.target.checked
                          }))
                        }
                        className="rounded border-[#2d3140] bg-[#1a1c24] text-amber-500 focus:ring-0 cursor-pointer"
                      />
                      <span>Hide default built-in yellow/silver border (recommended if uploaded image has borders)</span>
                    </label>

                    <label className="flex items-center gap-3 cursor-pointer text-xs text-zinc-300">
                      <input
                        type="checkbox"
                        checked={templateDraft.hideTextOverlay}
                        onChange={(e) =>
                          setTemplateDraft((prev) => ({
                            ...prev,
                            hideTextOverlay: e.target.checked
                          }))
                        }
                        className="rounded border-[#2d3140] bg-[#1a1c24] text-amber-500 focus:ring-0 cursor-pointer"
                      />
                      <span>Hide dynamic text & attacks (use if your graphic already includes fixed card text)</span>
                    </label>
                  </div>
                </div>

                {/* Upload Preview & Existing Custom Templates */}
                <div className="space-y-4">
                  <h3 className="text-xs font-mono text-zinc-400 uppercase tracking-wider">
                    Uploaded Graphic Status
                  </h3>
                  {uploadedImagePreview ? (
                    <div className="p-4 bg-[#161821] border border-[#242733] rounded-xl flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <div className="w-16 h-22 rounded-lg border border-[#2c3040] overflow-hidden bg-black flex items-center justify-center">
                          <img
                            src={uploadedImagePreview}
                            alt="Frame Preview"
                            className="w-full h-full object-contain"
                          />
                        </div>
                        <div>
                          <span className="text-xs font-bold text-white block">
                            Frame Graphic Active
                          </span>
                          <span className="text-[11px] font-mono text-emerald-400 block mt-0.5">
                            ✓ Ready for cutout calibration
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setUploadedImagePreview(null);
                          setTemplateDraft((prev) => ({
                            ...prev,
                            overlayImageUrl: undefined,
                            hideDefaultFrame: false
                          }));
                        }}
                        className="p-2 text-zinc-400 hover:text-red-400 hover:bg-zinc-800/40 rounded-lg transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ) : (
                    <div className="p-6 bg-[#161821] border border-[#242733] rounded-xl text-center">
                      <p className="text-xs text-zinc-400">
                        No frame uploaded yet. You can upload a transparent frame PNG or proceed to customize the built-in card engine layout.
                      </p>
                    </div>
                  )}

                  {/* Active Templates List */}
                  {existingTemplates.length > 0 && (
                    <div className="space-y-2 pt-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-mono text-zinc-400 block">
                          Active Layouts ({existingTemplates.length})
                        </span>
                        {onRestoreTemplates && (
                          <button
                            type="button"
                            onClick={onRestoreTemplates}
                            className="text-[11px] font-mono text-amber-400 hover:text-amber-300 flex items-center gap-1 cursor-pointer transition-colors"
                          >
                            <RefreshCw className="w-3 h-3" />
                            <span>Restore Built-Ins</span>
                          </button>
                        )}
                      </div>
                      <div className="space-y-2 max-h-48 overflow-y-auto">
                        {existingTemplates.map((t) => (
                          <div
                            key={t.id}
                            role="button"
                            tabIndex={0}
                            title={currentTemplateId === t.id ? 'Current layout' : `Use ${t.name}`}
                            onClick={() => onSelectTemplate?.(t.id)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                onSelectTemplate?.(t.id);
                              }
                            }}
                            className={`p-3 rounded-xl border flex items-center justify-between text-xs transition-colors cursor-pointer ${
                              currentTemplateId === t.id
                                ? 'bg-[#1e2029] border-amber-500/60 text-white'
                                : 'bg-[#15171e] border-[#242733] text-zinc-300 hover:border-amber-500/40 hover:text-white'
                            }`}
                          >
                            <div>
                              <div className="flex items-center gap-1.5">
                                <span className="font-bold">{t.name}</span>
                                {t.isCustom ? (
                                  <span className="text-[9px] font-mono text-amber-400 bg-amber-500/10 px-1 py-0.2 rounded border border-amber-500/20">
                                    CUSTOM
                                  </span>
                                ) : (
                                  <span className="text-[9px] font-mono text-zinc-400 bg-zinc-800 px-1 py-0.2 rounded border border-zinc-700">
                                    BUILT-IN
                                  </span>
                                )}
                              </div>
                              <span className="text-[10px] font-mono text-zinc-500">
                                Cutout: {t.artWindow.width} × {t.artWindow.height} px
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              {currentTemplateId === t.id && (
                                <span className="text-[10px] font-mono text-amber-400">IN USE</span>
                              )}
                              {onDeleteTemplate && t.isCustom && existingTemplates.length > 1 && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onDeleteTemplate(t.id);
                                  }}
                                  className="text-zinc-500 hover:text-red-400 p-1 cursor-pointer transition-colors"
                                  title={`Delete ${t.name} template`}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: ART WINDOW CALIBRATOR */}
          {activeTab === 'calibrator' && (
            <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
              {/* Miniature Interactive Canvas View */}
              <div className="md:col-span-5 flex flex-col items-center">
                <span className="text-xs font-mono text-zinc-400 self-start mb-2">
                  Live Cutout Visualizer (744 × 1040 px)
                </span>
                <div className="p-3 bg-[#0a0b0e] border border-[#232630] rounded-xl shadow-lg">
                  <canvas
                    ref={previewCanvasRef}
                    width={CARD_WIDTH_PX}
                    height={CARD_HEIGHT_PX}
                    className="w-[240px] h-[336px] rounded-lg border border-[#2a2d3a] bg-black block"
                  />
                </div>
                <span className="text-[11px] font-mono text-zinc-500 mt-2 text-center">
                  Blue dashed box represents live photo placement
                </span>
              </div>

              {/* Cutout Controls & Presets */}
              <div className="md:col-span-7 space-y-5">
                <div className="space-y-2">
                  <span className="text-xs font-mono text-zinc-400 block">
                    Quick Cutout Presets
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => applyArtPreset('classic')}
                      className="px-3 py-2 bg-[#171920] border border-[#2b2f3d] hover:border-amber-400/80 rounded-xl text-xs font-medium text-zinc-200 text-left transition-all cursor-pointer"
                    >
                      <span className="font-bold block">Classic 4:3</span>
                      <span className="text-[10px] font-mono text-zinc-400">620 × 435 px</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => applyArtPreset('wide')}
                      className="px-3 py-2 bg-[#171920] border border-[#2b2f3d] hover:border-amber-400/80 rounded-xl text-xs font-medium text-zinc-200 text-left transition-all cursor-pointer"
                    >
                      <span className="font-bold block">Cinematic Wide</span>
                      <span className="text-[10px] font-mono text-zinc-400">640 × 510 px</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => applyArtPreset('full')}
                      className="px-3 py-2 bg-[#171920] border border-[#2b2f3d] hover:border-amber-400/80 rounded-xl text-xs font-medium text-zinc-200 text-left transition-all cursor-pointer"
                    >
                      <span className="font-bold block">Full Bleed 2.5×3.5"</span>
                      <span className="text-[10px] font-mono text-zinc-400">680 × 550 px</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => applyArtPreset('square')}
                      className="px-3 py-2 bg-[#171920] border border-[#2b2f3d] hover:border-amber-400/80 rounded-xl text-xs font-medium text-zinc-200 text-left transition-all cursor-pointer"
                    >
                      <span className="font-bold block">Polaroid Square 1:1</span>
                      <span className="text-[10px] font-mono text-zinc-400">540 × 540 px</span>
                    </button>
                  </div>
                </div>

                {/* Fine Calibration Sliders */}
                <div className="space-y-4 p-4 bg-[#161821] border border-[#242733] rounded-xl">
                  <span className="text-xs font-mono text-zinc-300 block">
                    Precise Pixel Calibration
                  </span>

                  {/* Width & Height */}
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-1">
                      <div className="flex justify-between text-[11px] font-mono text-zinc-400">
                        <span>Window Width</span>
                        <span className="text-white">{templateDraft.artWindow.width} px</span>
                      </div>
                      <input
                        type="range"
                        min={150}
                        max={CARD_WIDTH_PX}
                        value={templateDraft.artWindow.width}
                        onChange={(e) => {
                          const width = parseInt(e.target.value, 10);
                          setTemplateDraft((prev) => ({
                            ...prev,
                            artWindow: { ...prev.artWindow, width }
                          }));
                        }}
                        className="w-full h-1.5 bg-[#252836] rounded-lg appearance-none cursor-pointer accent-amber-400"
                      />
                    </div>

                    <div className="space-y-1">
                      <div className="flex justify-between text-[11px] font-mono text-zinc-400">
                        <span>Window Height</span>
                        <span className="text-white">{templateDraft.artWindow.height} px</span>
                      </div>
                      <input
                        type="range"
                        min={150}
                        max={900}
                        value={templateDraft.artWindow.height}
                        onChange={(e) => {
                          const height = parseInt(e.target.value, 10);
                          setTemplateDraft((prev) => ({
                            ...prev,
                            artWindow: { ...prev.artWindow, height }
                          }));
                        }}
                        className="w-full h-1.5 bg-[#252836] rounded-lg appearance-none cursor-pointer accent-amber-400"
                      />
                    </div>
                  </div>

                  {/* X and Y offsets */}
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-1">
                      <div className="flex justify-between text-[11px] font-mono text-zinc-400">
                        <span>X Offset (Left)</span>
                        <span className="text-white">{templateDraft.artWindow.x} px</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={300}
                        value={templateDraft.artWindow.x}
                        onChange={(e) => {
                          const x = parseInt(e.target.value, 10);
                          setTemplateDraft((prev) => ({
                            ...prev,
                            artWindow: { ...prev.artWindow, x }
                          }));
                        }}
                        className="w-full h-1.5 bg-[#252836] rounded-lg appearance-none cursor-pointer accent-amber-400"
                      />
                    </div>

                    <div className="space-y-1">
                      <div className="flex justify-between text-[11px] font-mono text-zinc-400">
                        <span>Y Offset (Top)</span>
                        <span className="text-white">{templateDraft.artWindow.y} px</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={500}
                        value={templateDraft.artWindow.y}
                        onChange={(e) => {
                          const y = parseInt(e.target.value, 10);
                          setTemplateDraft((prev) => ({
                            ...prev,
                            artWindow: { ...prev.artWindow, y }
                          }));
                        }}
                        className="w-full h-1.5 bg-[#252836] rounded-lg appearance-none cursor-pointer accent-amber-400"
                      />
                    </div>
                  </div>

                  {/* Corner Radius */}
                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px] font-mono text-zinc-400">
                      <span>Cutout Corner Radius</span>
                      <span className="text-white">{templateDraft.artWindow.borderRadius || 0} px</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={40}
                      value={templateDraft.artWindow.borderRadius || 0}
                      onChange={(e) => {
                        const borderRadius = parseInt(e.target.value, 10);
                        setTemplateDraft((prev) => ({
                          ...prev,
                          artWindow: { ...prev.artWindow, borderRadius }
                        }));
                      }}
                      className="w-full h-1.5 bg-[#252836] rounded-lg appearance-none cursor-pointer accent-amber-400"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: DETAILS & ATTACKS */}
          {activeTab === 'details' && (
            <div className="space-y-6">
              {/* Template Name & Stage */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-mono text-zinc-400 block">
                    Template Display Name
                  </label>
                  <input
                    type="text"
                    value={templateDraft.name}
                    onChange={(e) =>
                      setTemplateDraft((prev) => ({ ...prev, name: e.target.value }))
                    }
                    placeholder="e.g. Gala 2026 Gold VIP"
                    className="w-full px-3 py-2.5 bg-[#171920] border border-[#2c2f3d] rounded-xl text-sm font-bold text-white focus:outline-none focus:border-amber-400/80"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-mono text-zinc-400 block">
                    Default Stage Badge
                  </label>
                  <input
                    type="text"
                    value={templateDraft.defaultStage}
                    onChange={(e) =>
                      setTemplateDraft((prev) => ({ ...prev, defaultStage: e.target.value }))
                    }
                    placeholder="e.g. VIP GUEST or BRIDAL PARTY"
                    className="w-full px-3 py-2.5 bg-[#171920] border border-[#2c2f3d] rounded-xl text-xs font-medium text-white focus:outline-none focus:border-amber-400/80"
                  />
                </div>
              </div>

              {/* HP, Theme Colors, Energy */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-mono text-zinc-400 block">
                    Default HP / Date Stamp
                  </label>
                  <input
                    type="text"
                    value={templateDraft.defaultHp}
                    onChange={(e) =>
                      setTemplateDraft((prev) => ({ ...prev, defaultHp: e.target.value }))
                    }
                    placeholder="150 HP"
                    className="w-full px-3 py-2.5 bg-[#171920] border border-[#2c2f3d] rounded-xl text-xs font-mono font-bold text-white focus:outline-none focus:border-amber-400/80"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-mono text-zinc-400 block">
                    Energy Icon Archetype
                  </label>
                  <select
                    value={templateDraft.energyType}
                    onChange={(e) =>
                      setTemplateDraft((prev) => ({
                        ...prev,
                        energyType: e.target.value as any
                      }))
                    }
                    className="w-full px-3 py-2.5 bg-[#171920] border border-[#2c2f3d] rounded-xl text-xs font-medium text-white focus:outline-none focus:border-amber-400/80 cursor-pointer"
                  >
                    <option value="love">Love (Red Heart)</option>
                    <option value="celebrate">Celebrate (Golden Spark)</option>
                    <option value="fairy">Fairy (Pink Star)</option>
                    <option value="colorless">Colorless (Silver Crystal)</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-mono text-zinc-400 block">
                    Holo Sheen Effect
                  </label>
                  <select
                    value={templateDraft.foilEffect || 'none'}
                    onChange={(e) =>
                      setTemplateDraft((prev) => ({
                        ...prev,
                        foilEffect: e.target.value as any
                      }))
                    }
                    className="w-full px-3 py-2.5 bg-[#171920] border border-[#2c2f3d] rounded-xl text-xs font-medium text-white focus:outline-none focus:border-amber-400/80 cursor-pointer"
                  >
                    <option value="none">Standard Matte (No Sheen)</option>
                    <option value="holofoil">Cosmic Holofoil</option>
                    <option value="gold">Gold Leaf Sheen</option>
                    <option value="rainbow">Prismatic Rainbow</option>
                  </select>
                </div>
              </div>

              {/* Primary Ceremony Move */}
              <div className="p-4 bg-[#161821] border border-[#242733] rounded-xl space-y-3">
                <span className="text-xs font-mono text-zinc-300 block">
                  Primary Wedding / Event Attack Move
                </span>
                <div className="grid grid-cols-2 gap-3">
                  <input
                    type="text"
                    value={templateDraft.presetAttacks[0]?.name || ''}
                    onChange={(e) => {
                      const name = e.target.value;
                      setTemplateDraft((prev) => {
                        const copy = [...prev.presetAttacks];
                        if (copy[0]) copy[0] = { ...copy[0], name };
                        return { ...prev, presetAttacks: copy };
                      });
                    }}
                    placeholder="Attack Name (e.g. Champagne Toast)"
                    className="w-full px-3 py-2 bg-[#1b1e28] border border-[#2b2f3e] rounded-xl text-xs font-bold text-white focus:outline-none"
                  />
                  <input
                    type="text"
                    value={templateDraft.presetAttacks[0]?.damage || ''}
                    onChange={(e) => {
                      const damage = e.target.value;
                      setTemplateDraft((prev) => {
                        const copy = [...prev.presetAttacks];
                        if (copy[0]) copy[0] = { ...copy[0], damage };
                        return { ...prev, presetAttacks: copy };
                      });
                    }}
                    placeholder="Damage (e.g. 120 or EFFECT)"
                    className="w-full px-3 py-2 bg-[#1b1e28] border border-[#2b2f3e] rounded-xl text-xs font-bold text-white focus:outline-none"
                  />
                </div>
                <textarea
                  value={templateDraft.presetAttacks[0]?.description || ''}
                  onChange={(e) => {
                    const description = e.target.value;
                    setTemplateDraft((prev) => {
                      const copy = [...prev.presetAttacks];
                      if (copy[0]) copy[0] = { ...copy[0], description };
                      return { ...prev, presetAttacks: copy };
                    });
                  }}
                  placeholder="Attack rule description..."
                  rows={2}
                  className="w-full px-3 py-2 bg-[#1b1e28] border border-[#2b2f3e] rounded-xl text-xs text-zinc-200 focus:outline-none resize-none"
                />
              </div>
            </div>
          )}

          {/* TAB 4: JSON SPECIFICATION */}
          {activeTab === 'json' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-mono text-zinc-400">
                  Raw Template Configuration JSON
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => jsonFileInputRef.current?.click()}
                    className="px-3 py-1.5 bg-[#171920] border border-[#2c2f3d] hover:border-zinc-500 rounded-lg text-xs font-mono text-zinc-200 flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Upload .json File
                  </button>
                  <input
                    ref={jsonFileInputRef}
                    type="file"
                    accept=".json,application/json"
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files?.[0]) handleJsonFile(e.target.files[0]);
                    }}
                  />

                  <button
                    type="button"
                    onClick={() => {
                      const jsonStr = exportTemplateAsJson(templateDraft);
                      const blob = new Blob([jsonStr], { type: 'application/json' });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = `${templateDraft.name.toLowerCase().replace(/\s+/g, '_')}_template.json`;
                      a.click();
                      URL.revokeObjectURL(url);
                    }}
                    className="px-3 py-1.5 bg-[#171920] border border-[#2c2f3d] hover:border-zinc-500 rounded-lg text-xs font-mono text-zinc-200 flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download JSON
                  </button>
                </div>
              </div>

              <textarea
                value={jsonText}
                onChange={(e) => {
                  setJsonText(e.target.value);
                  try {
                    const parsed = JSON.parse(e.target.value);
                    const validated = validateTemplateConfig(parsed);
                    if (validated.valid && validated.template) {
                      setTemplateDraft(validated.template);
                      setValidationError(null);
                    }
                  } catch (err: any) {
                    setValidationError(`JSON Syntax: ${err.message}`);
                  }
                }}
                rows={14}
                className="w-full p-4 bg-[#0a0b0e] border border-[#252836] rounded-xl text-xs font-mono text-amber-200/90 focus:outline-none focus:border-amber-400/80 leading-relaxed"
                spellCheck={false}
              />
            </div>
          )}
        </div>

        {/* FOOTER ACTIONS */}
        <div className="flex items-center justify-between px-6 py-4 border-t border-[#232630] bg-[#14161d]">
          <div className="text-xs font-mono text-zinc-400">
            Cutout: {templateDraft.artWindow.width} × {templateDraft.artWindow.height} px · Offset: X:{templateDraft.artWindow.x} Y:{templateDraft.artWindow.y}
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-mono text-zinc-400 hover:text-white hover:bg-zinc-800/40 transition-colors cursor-pointer"
            >
              Cancel
            </button>

            <button
              type="button"
              onClick={handleSave}
              disabled={isSubmitting}
              className="px-5 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-black font-bold text-xs transition-all flex items-center gap-2 cursor-pointer shadow-lg disabled:opacity-50"
            >
              {isSubmitting ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  Saving Template...
                </>
              ) : (
                <>
                  <Check className="w-3.5 h-3.5" />
                  Save &amp; Activate Layout
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

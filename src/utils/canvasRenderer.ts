/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { CardState, CardTemplateConfig, AttackConfig, PokemonEnergyType } from '../types/card';
import {
  calculateFitFontSize,
  calculatePhotoDrawTransform,
  calculate4x6PrintDimensions,
  calculateGangSheetLayout,
  CARD_WIDTH_PX,
  CARD_HEIGHT_PX,
  CARD_DPI,
  CARD_CORNER_RADIUS_PX,
  isSecretRareNumber
} from './cardLogic';

/** Real cards are set in Gill Sans. Gill Sans MT ships with Windows/Office; Cabin is a free look-alike. */
export const CARD_FONT_STACK = '"Gill Sans MT", "Gill Sans", "Gill Sans Nova", Cabin, "Segoe UI", sans-serif';
/** Tall condensed numerals & GX logo used on official Sun & Moon / TAG TEAM GX cards (Futura Condensed / Barlow Condensed). */
const CARD_NUM_FONT_STACK = '"Futura Condensed ExtraBold", "Futura-CondensedExtraBold", "Barlow Condensed", "Gill Sans", sans-serif';
/** Body text & card rules on Scarlet & Violet Basic cards: Futura Condensed Medium (Barlow Condensed / Gill Sans fallback). */
const CARD_BODY_CONDENSED_FONT = '"Futura Condensed Medium", "Futura-CondensedMedium", "Barlow Condensed", "Gill Sans", Cabin, sans-serif';
/** HP & attack damage numbers on Scarlet & Violet Basic cards: Futura Heavy (Futura / Jost fallback). */
const CARD_HP_HEAVY_FONT = '"Futura Heavy", "Futura-Bold", Futura, Jost, "Gill Sans", sans-serif';

const SUPPORTER_FRAME_URL = '/templates/trainer_supporter_frame.png?v=7';

/** Default art shown in the photo window until a photo is taken. */
export const CARD_PLACEHOLDER_URL = '/templates/card_placeholder.jpg?v=1';

const isImageReady = (img: HTMLImageElement | null): img is HTMLImageElement =>
  Boolean(img && img.complete && img.naturalWidth > 0);

/** Frame image drawn over the photo for a template (built-in Supporter falls back to the Trainer frame). */
export function getTemplateOverlayUrl(template: CardTemplateConfig): string | undefined {
  return template.overlayImageUrl || (template.id === 'supporter' ? SUPPORTER_FRAME_URL : undefined);
}

const mmToPx = (mm: number) => Math.round((mm / 25.4) * CARD_DPI);
import {
  processChromaKeyFrame,
  renderVirtualBackground,
  compositeKeyedSubjectWithEffects
} from './chromaKeyEngine';

let customBgImageCache: HTMLImageElement | null = null;
let customBgUrlCache: string | null = null;

function getCachedCustomBgImage(url?: string | null): HTMLImageElement | null {
  if (!url) return null;
  if (url === customBgUrlCache && customBgImageCache?.complete) {
    return customBgImageCache;
  }
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.src = url;
  customBgUrlCache = url;
  customBgImageCache = img;
  return img;
}

const templateImageCache = new Map<string, HTMLImageElement>();

/**
 * Retrieves a cached template image or initiates preloading
 */
export function getCachedTemplateImage(
  url?: string,
  onLoaded?: () => void
): HTMLImageElement | null {
  if (!url) return null;
  const cached = templateImageCache.get(url);
  if (cached) {
    if (cached.complete && cached.naturalWidth > 0) return cached;
    if (onLoaded) {
      cached.addEventListener('load', onLoaded, { once: true });
    }
    return null;
  }
  const img = new Image();
  img.crossOrigin = 'anonymous';
  if (onLoaded) {
    img.addEventListener('load', onLoaded, { once: true });
  }
  img.src = url;
  templateImageCache.set(url, img);
  return null;
}

/**
 * Draws rounded rectangle path on canvas context
 */
function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number
) {
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + width - radius, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + radius);
  ctx.lineTo(x + width, y + height - radius);
  ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
  ctx.lineTo(x + radius, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

/**
 * Renders authentic vector energy icons
 */
export function drawEnergyIcon(
  ctx: CanvasRenderingContext2D,
  type: 'love' | 'fairy' | 'colorless' | 'celebrate',
  cx: number,
  cy: number,
  radius = 16
) {
  ctx.save();
  // Circle base with subtle shadow
  ctx.shadowColor = 'rgba(0, 0, 0, 0.3)';
  ctx.shadowBlur = 4;
  ctx.shadowOffsetY = 2;

  let bgGrad = ctx.createRadialGradient(cx - radius * 0.3, cy - radius * 0.3, 2, cx, cy, radius);

  if (type === 'love') {
    bgGrad.addColorStop(0, '#fda4af');
    bgGrad.addColorStop(1, '#e11d48');
  } else if (type === 'fairy') {
    bgGrad.addColorStop(0, '#fbcfe8');
    bgGrad.addColorStop(1, '#db2777');
  } else if (type === 'celebrate') {
    bgGrad.addColorStop(0, '#fef08a');
    bgGrad.addColorStop(1, '#ca8a04');
  } else {
    // colorless
    bgGrad.addColorStop(0, '#f1f5f9');
    bgGrad.addColorStop(1, '#94a3b8');
  }

  ctx.fillStyle = bgGrad;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fill();

  // Subtle inner border
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.6)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Draw symbol
  ctx.fillStyle = '#ffffff';
  ctx.shadowColor = 'rgba(0,0,0,0.4)';
  ctx.shadowBlur = 2;

  const r = radius * 0.6;
  if (type === 'love') {
    // Heart
    ctx.beginPath();
    ctx.moveTo(cx, cy + r * 0.6);
    ctx.bezierCurveTo(cx - r, cy - r * 0.3, cx - r, cy - r, cx, cy - r * 0.4);
    ctx.bezierCurveTo(cx + r, cy - r, cx + r, cy - r * 0.3, cx, cy + r * 0.6);
    ctx.fill();
  } else if (type === 'fairy') {
    // Fairy 4-point star
    ctx.beginPath();
    ctx.moveTo(cx, cy - r);
    ctx.quadraticCurveTo(cx, cy, cx + r, cy);
    ctx.quadraticCurveTo(cx, cy, cx, cy + r);
    ctx.quadraticCurveTo(cx, cy, cx - r, cy);
    ctx.quadraticCurveTo(cx, cy, cx, cy - r);
    ctx.fill();
  } else if (type === 'celebrate') {
    // Champagne flutes or party star
    ctx.beginPath();
    for (let i = 0; i < 5; i++) {
      const angle = (i * 4 * Math.PI) / 5 - Math.PI / 2;
      const x = cx + Math.cos(angle) * r;
      const y = cy + Math.sin(angle) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
  } else {
    // Colorless 6-point gem
    ctx.beginPath();
    ctx.moveTo(cx, cy - r);
    ctx.lineTo(cx + r * 0.8, cy - r * 0.4);
    ctx.lineTo(cx + r * 0.8, cy + r * 0.4);
    ctx.lineTo(cx, cy + r);
    ctx.lineTo(cx - r * 0.8, cy + r * 0.4);
    ctx.lineTo(cx - r * 0.8, cy - r * 0.4);
    ctx.closePath();
    ctx.fill();
  }

  ctx.restore();
}

/**
 * Wraps text into lines that fit within a specified maximum width
 */
function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.split(' ');
  const lines: string[] = [];
  let currentLine = '';

  for (const word of words) {
    const testLine = currentLine ? `${currentLine} ${word}` : word;
    const width = ctx.measureText(testLine).width;
    if (width > maxWidth && currentLine) {
      lines.push(currentLine);
      currentLine = word;
    } else {
      currentLine = testLine;
    }
  }
  if (currentLine) {
    lines.push(currentLine);
  }
  return lines;
}

/**
 * Draws text with an outline behind it so it stays readable over any photo.
 */
function drawOutlinedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  fill: string,
  stroke: string,
  strokeWidth: number
) {
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;
  ctx.strokeStyle = stroke;
  ctx.lineWidth = strokeWidth;
  ctx.strokeText(text, x, y);
  ctx.fillStyle = fill;
  ctx.fillText(text, x, y);
}

/**
 * Optional event logo (e.g. the couple's names as a set-style logo), placed right-middle
 * on the card like a set logo, using the layout's logoAnchor. Drawn above the frame and
 * photo, below the card text.
 */
function drawEventLogo(ctx: CanvasRenderingContext2D, cardState: CardState, template: CardTemplateConfig) {
  if (!cardState.eventLogoUrl || cardState.showEventLogo === false) return;
  const img = getCachedTemplateImage(cardState.eventLogoUrl);
  if (!isImageReady(img)) return;
  const a = template.logoAnchor ?? {
    cx: Math.round(CARD_WIDTH_PX * 0.73),
    cy: Math.round(CARD_HEIGHT_PX * 0.5),
    width: 270,
    maxHeight: 115
  };
  const scale = Math.min(1.5, Math.max(0.5, cardState.eventLogoScale ?? 1));
  let w = a.width * scale;
  let h = (w * img.naturalHeight) / img.naturalWidth;
  if (h > a.maxHeight * scale) {
    h = a.maxHeight * scale;
    w = (h * img.naturalWidth) / img.naturalHeight;
  }
  // centred on the layout's spot, moved by the operator's offsets, always kept on the card
  const margin = 16;
  const x = Math.max(margin, Math.min(CARD_WIDTH_PX - margin - w, a.cx - w / 2 + (cardState.eventLogoOffsetX ?? 0)));
  const y = Math.max(margin, Math.min(CARD_HEIGHT_PX - margin - h, a.cy - h / 2 + (cardState.eventLogoOffsetY ?? 0)));
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 3;
  ctx.drawImage(img, x, y, w, h);
  ctx.restore();
}

/** Templates whose text is drawn by drawTrainerText (the built-in Supporter and frames that declare a textStyle). */
function usesTrainerText(template: CardTemplateConfig): boolean {
  return template.id === 'supporter' || Boolean(template.textStyle);
}

/**
 * Trainer card text in the zones measured from each frame image:
 * - name in the name bar (Gill Sans Bold, 4.4 mm, shrinks to fit; left or centred)
 * - effect text: "full_art" = white with a dark outline over the photo, bottom-aligned;
 *   "panel" = dark text on the frame's printed text panel, top-aligned
 * - footer: Illus. line, date and card number, as 3 lines, 2 lines or one line
 * - optional copyright line on the bottom rim
 * The rule box and the TRAINER/Supporter labels are part of the frame image.
 */
function drawTrainerText(
  ctx: CanvasRenderingContext2D,
  cardState: CardState,
  template: CardTemplateConfig,
  cardWidth: number,
  cardHeight: number
) {
  const style = template.textStyle ?? 'full_art';
  const panel = style === 'panel';

  // --- Name ---
  const hb = template.headerBox;
  const name = cardState.guestName.trim() || 'Wedding Celebration';
  const centred = template.nameAlign === 'center';
  const subtitle = centred ? '' : (cardState.hp || '').trim();
  const padX = 22;
  const midY = hb.y + hb.height / 2 + 2;

  ctx.save();
  ctx.textBaseline = 'middle';
  let subtitleSpace = 0;
  if (subtitle) {
    ctx.font = `italic 26px ${CARD_FONT_STACK}`;
    subtitleSpace = ctx.measureText(subtitle).width + 24;
    ctx.textAlign = 'right';
    ctx.fillStyle = '#3f4652';
    ctx.fillText(subtitle, hb.x + hb.width - padX, midY);
  }
  const nameSize = calculateFitFontSize(name, hb.width - padX * 2 - subtitleSpace, mmToPx(4.4), 26, (size) => {
    ctx.font = `bold ${size}px ${CARD_FONT_STACK}`;
    return ctx.measureText(name).width;
  });
  ctx.font = `bold ${nameSize}px ${CARD_FONT_STACK}`;
  ctx.textAlign = centred ? 'center' : 'left';
  ctx.fillStyle = '#111317';
  ctx.fillText(name, centred ? hb.x + hb.width / 2 : hb.x + padX, midY);
  ctx.restore();

  // --- Effect text ---
  const ab = template.attacksBox;
  const presetIndex = Math.min(Math.max(0, cardState.selectedAttackIndex || 0), template.presetAttacks.length - 1);
  const effect = cardState.customAttackDescription
    ? cardState.customAttackDescription
    : template.presetAttacks[presetIndex]?.description || '';

  if (effect.trim()) {
    ctx.save();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    let size = mmToPx(panel ? 2.75 : 2.55);
    let lines: string[] = [];
    let lineHeight = 0;
    for (; size >= 20; size -= 1) {
      ctx.font = `${size}px ${CARD_FONT_STACK}`;
      lineHeight = Math.round(size * (panel ? 1.24 : 1.18));
      lines = wrapText(ctx, effect.trim(), ab.width);
      if (lines.length * lineHeight <= ab.height) break;
    }
    const shown = lines.slice(0, Math.max(1, Math.floor(ab.height / lineHeight)));
    const startY = panel ? ab.y : ab.y + ab.height - shown.length * lineHeight;
    shown.forEach((line, i) => {
      const y = startY + i * lineHeight;
      if (panel) {
        ctx.fillStyle = '#1d2024';
        ctx.fillText(line, ab.x, y);
      } else {
        drawOutlinedText(ctx, line, ab.x, y, '#ffffff', 'rgba(10, 12, 16, 0.9)', Math.max(4, size * 0.2));
      }
    });
    ctx.restore();
  }

  // --- Footer: Illus. line, date, card number ---
  const fb = template.footerBox;
  const layout = template.footerLayout ?? 'stack3';
  const footSize = mmToPx(layout === 'stack3' ? 1.75 : 1.5);
  const footLine = Math.round(footSize * 1.2);
  const illus = (cardState.illusLine ?? 'Illus. PokéBooth').trim();
  const date = (cardState.footerDate?.trim() || cardState.weddingDate || '').trim();
  const rawNumber = (cardState.sequenceNumber || '001/150').trim();
  const secretRare = isSecretRareNumber(rawNumber);
  const number = secretRare ? `${rawNumber} ★` : rawNumber;
  const bold = `italic bold ${footSize}px ${CARD_FONT_STACK}`;
  const plain = `${footSize}px ${CARD_FONT_STACK}`;
  const colour = template.footerColor ?? (panel ? '#2a2a2a' : '#ffffff');
  const paint = (text: string, x: number, y: number, overrideColor?: string) => {
    const c = overrideColor ?? colour;
    if (panel) {
      ctx.fillStyle = c;
      ctx.fillText(text, x, y);
    } else {
      drawOutlinedText(ctx, text, x, y, c, 'rgba(10, 12, 16, 0.85)', 4);
    }
  };

  ctx.save();
  ctx.textBaseline = 'bottom';
  ctx.textAlign = 'left';
  if (layout === 'line') {
    const midLine = fb.y + fb.height / 2 + footSize / 2;
    // Shrink to fit the strip so it never runs into text printed on the frame
    const text = [illus, date].filter(Boolean).join(' · ');
    let size = footSize;
    ctx.font = bold;
    while (size > 11 && ctx.measureText(text).width > fb.width) {
      size -= 1;
      ctx.font = `italic bold ${size}px ${CARD_FONT_STACK}`;
    }
    paint(text, fb.x, midLine);
    ctx.font = bold;
    if (number) {
      const nb = template.footerNumberBox ?? fb;
      ctx.textAlign = 'right';
      paint(
        number,
        nb.x + nb.width,
        nb.y + nb.height / 2 + footSize / 2,
        secretRare ? (panel ? '#b45309' : '#fde047') : undefined
      );
    }
  } else {
    const lines: Array<{ text: string; font: string; gold?: boolean }> =
      layout === 'stack2'
        ? [
            { text: illus, font: bold },
            { text: [date, number].filter(Boolean).join(' · '), font: bold, gold: secretRare }
          ]
        : [
            { text: illus, font: bold },
            { text: date, font: plain },
            { text: number, font: bold, gold: secretRare }
          ];
    const shown = lines.filter((l) => l.text);
    shown.forEach((line, i) => {
      ctx.font = line.font;
      paint(
        line.text,
        fb.x,
        fb.y + fb.height - (shown.length - 1 - i) * footLine,
        line.gold ? (panel ? '#b45309' : '#fde047') : undefined
      );
    });
  }
  ctx.restore();

  // --- Copyright line on the bottom rim (frames without a printed one) ---
  if (template.showCopyright ?? template.id === 'supporter') {
    const coupleText = cardState.coupleNames || 'Sarah & David Wedding';
    const dateText = cardState.weddingDate || '';
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `13px ${CARD_FONT_STACK}`;
    ctx.fillStyle = '#3a3f47';
    ctx.fillText(`©${new Date().getFullYear()} ${coupleText}${dateText ? ` • ${dateText}` : ''}`, cardWidth / 2, cardHeight - 15);
    ctx.restore();
  }
}

type PokemonTcgEnergyType =
  | 'grass'
  | 'fire'
  | 'water'
  | 'fighting'
  | 'colorless'
  | 'metal'
  | 'lightning'
  | 'psychic'
  | 'darkness'
  | 'dragon'
  | 'fairy';

/**
 * Renders the exact official Pokémon TCG Energy PNG icon from /templates/energies/<type>.png
 * (sliced directly from the user's provided energy icon sheet).
 */
function drawPokemonTcgEnergyIcon(
  ctx: CanvasRenderingContext2D,
  type: PokemonTcgEnergyType,
  cx: number,
  cy: number,
  radius = 15
) {
  const img = getCachedTemplateImage(`/templates/energies/${type}.png?v=1`);
  if (!isImageReady(img)) return;
  ctx.save();
  // Subtle white ring + soft shadow so the official icon stays crisp over any photo
  ctx.shadowColor = 'rgba(0, 0, 0, 0.5)';
  ctx.shadowBlur = 4;
  ctx.shadowOffsetY = 1.5;
  ctx.beginPath();
  ctx.arc(cx, cy, radius + 1.5, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.shadowColor = 'transparent';

  const size = radius * 2;
  ctx.drawImage(img, cx - radius, cy - radius, size, size);
  ctx.restore();
}

/**
 * Draws only the dynamic text & emblems over the real TAG TEAM GX frame PNG
 * (/templates/tag_team_gx_frame.png):
 * - Header: Guest Name + metallic blue GX emblem + HP value (between BASIC pill and Dragon orb)
 * - Primary attack row above the glossy GX bar (with original Water, Psychic, Psychic, Colorless energies)
 * - GX attack title inside the frame's glossy blue GX bar + blue-outlined description below
 * - Bottom-left Illus. / sequence number / copyright footer
 * Only used when template.id === 'tag_team_gx'; existing layouts are untouched.
 */
function drawTagTeamGxOverlay(
  ctx: CanvasRenderingContext2D,
  cardState: CardState,
  template: CardTemplateConfig,
  width: number,
  _height: number
) {
  if (template.hideTextOverlay) return;

  // 1. HEADER: CARD TITLE + GX EMBLEM + HP (between BASIC pill on left and Dragon orb on right)
  ctx.save();
  const headerBaselineY = 74;
  const rawHp = (cardState.hp || template.defaultHp || '250').replace(/[^0-9]/g, '') || '250';
  const hpRightX = width - 102; // sits cleanly to the left of the frame's Dragon energy orb

  ctx.textAlign = 'right';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `800 50px ${CARD_NUM_FONT_STACK}`;
  drawOutlinedText(ctx, rawHp, hpRightX, headerBaselineY, '#111827', '#ffffff', 7);
  const hpWidth = ctx.measureText(rawHp).width;

  ctx.font = `800 20px ${CARD_NUM_FONT_STACK}`;
  drawOutlinedText(ctx, 'HP', hpRightX - hpWidth - 4, headerBaselineY, '#111827', '#ffffff', 5);
  const hpLabelWidth = ctx.measureText('HP').width;

  const guestName = cardState.guestName.trim() || 'Wedding Celebration';
  const nameStartX = 138; // sits cleanly to the right of the frame's BASIC pill
  const gxBadgeWidth = 108;
  const maxNameWidth = Math.max(120, hpRightX - hpWidth - hpLabelWidth - nameStartX - gxBadgeWidth - 14);

  const nameFontSize = calculateFitFontSize(
    guestName,
    maxNameWidth,
    38,
    18,
    (size) => {
      ctx.font = `700 ${size}px ${CARD_FONT_STACK}`;
      return ctx.measureText(guestName).width;
    }
  );
  ctx.font = `700 ${nameFontSize}px ${CARD_FONT_STACK}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  drawOutlinedText(ctx, guestName, nameStartX, headerBaselineY, '#111827', '#ffffff', 7);
  const measuredNameW = Math.min(maxNameWidth, ctx.measureText(guestName).width);

  // Official Metallic Blue-White-Silver GX Logo immediately to the right of the name
  const gxBlueImg = getCachedTemplateImage('/templates/gx_logo_blue.png?v=1');
  const gxX = nameStartX + measuredNameW + 6;
  if (isImageReady(gxBlueImg)) {
    const gxH = 44;
    const gxW = (gxH * gxBlueImg.naturalWidth) / gxBlueImg.naturalHeight;
    ctx.drawImage(gxBlueImg, gxX, headerBaselineY - gxH + 8, gxW, gxH);
  }
  ctx.restore();

  // 2. PRIMARY ATTACK ROW (original Latias & Latios GX energies: Water, Psychic, Psychic, Colorless)
  const attackIndex = Math.min(
    Math.max(0, cardState.selectedAttackIndex || 0),
    Math.max(0, template.presetAttacks.length - 1)
  );
  const primaryAttack = template.presetAttacks[attackIndex];
  const secondaryAttack =
    template.presetAttacks[(attackIndex + 1) % Math.max(1, template.presetAttacks.length)];

  if (primaryAttack) {
    ctx.save();
    const atkY = 636;
    const originalEnergies: Array<'water' | 'psychic' | 'colorless'> = [
      'water',
      'psychic',
      'psychic',
      'colorless'
    ];
    let eX = 58;
    originalEnergies.forEach((eType) => {
      drawPokemonTcgEnergyIcon(ctx, eType, eX, atkY - 10, 15);
      eX += 34;
    });

    const atkNameX = eX + 10;
    const damageText = (cardState.customAttackDamage || primaryAttack.damage || '240').trim();
    ctx.textAlign = 'right';
    ctx.textBaseline = 'alphabetic';
    ctx.font = `800 42px ${CARD_NUM_FONT_STACK}`;
    drawOutlinedText(ctx, damageText, width - 46, atkY, '#ffffff', '#0f172a', 6);
    const dmgW = ctx.measureText(damageText).width;

    const maxAtkNameW = Math.max(120, width - 46 - dmgW - atkNameX - 14);
    const atkNameSize = calculateFitFontSize(primaryAttack.name, maxAtkNameW, 32, 20, (s) => {
      ctx.font = `700 ${s}px ${CARD_FONT_STACK}`;
      return ctx.measureText(primaryAttack.name).width;
    });
    ctx.textAlign = 'left';
    ctx.font = `700 ${atkNameSize}px ${CARD_FONT_STACK}`;
    drawOutlinedText(ctx, primaryAttack.name, atkNameX, atkY, '#ffffff', '#0f172a', 6);

    const desc1 =
      (cardState.customAttackDescription !== undefined
        ? cardState.customAttackDescription
        : primaryAttack.description) || '';
    ctx.font = `600 19px ${CARD_FONT_STACK}`;
    const desc1Lines = wrapText(ctx, desc1, width - 92).slice(0, 2);
    desc1Lines.forEach((line, idx) => {
      drawOutlinedText(ctx, line, 46, atkY + 28 + idx * 22, '#ffffff', '#0f172a', 4.5);
    });
    ctx.restore();
  }

  // 3. GX ATTACK TITLE (inside the frame's real glossy blue bar at y=702..761) & BLUE-OUTLINED DESCRIPTION
  ctx.save();
  const gxBarCenterY = 732;
  const gxAttackBase = secondaryAttack ? secondaryAttack.name : 'Forever Vow';
  const gxWhiteImg = getCachedTemplateImage('/templates/gx_logo_white.png?v=1');
  const gxLogoH = 26;
  const gxLogoW = isImageReady(gxWhiteImg)
    ? (gxLogoH * gxWhiteImg.naturalWidth) / gxWhiteImg.naturalHeight
    : 74;
  const gxLogoGap = 8;

  const gxTitleSize = calculateFitFontSize(gxAttackBase, width - 260 - gxLogoW, 32, 18, (s) => {
    ctx.font = `italic 700 ${s}px ${CARD_FONT_STACK}`;
    return ctx.measureText(gxAttackBase).width;
  });
  ctx.font = `italic 700 ${gxTitleSize}px ${CARD_FONT_STACK}`;
  const baseTextW = ctx.measureText(gxAttackBase).width;
  const totalGxTitleW = baseTextW + gxLogoGap + gxLogoW;
  const gxTitleStartX = width / 2 + 24 - totalGxTitleW / 2;

  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  drawOutlinedText(ctx, gxAttackBase, gxTitleStartX, gxBarCenterY, '#ffffff', '#020617', 4);
  if (isImageReady(gxWhiteImg)) {
    ctx.drawImage(gxWhiteImg, gxTitleStartX + baseTextW + gxLogoGap, gxBarCenterY - gxLogoH / 2 - 1, gxLogoW, gxLogoH);
  }

  const gxDescText = secondaryAttack
    ? `${secondaryAttack.description} (You can't use more than 1 GX attack in a game.)`
    : "Attach 5 joyful memories from today to your TAG TEAM in any way you like. (You can't use more than 1 GX attack in a game.)";
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `600 18px ${CARD_FONT_STACK}`;
  const gxLines = wrapText(ctx, gxDescText, width - 92).slice(0, 4);
  gxLines.forEach((line, idx) => {
    drawOutlinedText(ctx, line, 46, 786 + idx * 22, '#ffffff', '#075985', 4.5);
  });
  ctx.restore();

  // 4. BOTTOM-LEFT FOOTER (below the frame's weakness bar, left of the frame's TAG TEAM rule box)
  ctx.save();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';

  const illusText = (cardState.illusLine ?? 'Illus. PokéBooth').trim() || 'Illus. PokéBooth';
  ctx.font = `italic 600 14.5px ${CARD_FONT_STACK}`;
  drawOutlinedText(ctx, illusText, 44, 948, '#ffffff', '#0f172a', 3.5);

  const rawSeqGx = (cardState.sequenceNumber || '001/150').trim();
  const isSecretGx = isSecretRareNumber(rawSeqGx);
  const numText = isSecretGx ? `${rawSeqGx} ★★` : `${rawSeqGx} ★`;
  ctx.font = `700 16.5px ${CARD_FONT_STACK}`;
  drawOutlinedText(ctx, numText, 44, 974, isSecretGx ? '#fde047' : '#ffffff', '#0f172a', 4);

  const coupleText = cardState.coupleNames?.trim() || 'PokéBooth';
  const dateText = (cardState.footerDate?.trim() || cardState.weddingDate?.trim() || '');
  const copyLine = `©${new Date().getFullYear()} ${coupleText}${dateText ? ` · ${dateText}` : ''}`;
  ctx.font = `600 11.5px ${CARD_FONT_STACK}`;
  drawOutlinedText(ctx, copyLine, 44, 995, '#ffffff', '#0f172a', 3);
  ctx.restore();
}

/** Authentic Scarlet & Violet Basic Pokémon blank frames (all 9 basic energy types). */
export const BASIC_SV_ENERGY_PROFILES: Record<
  PokemonEnergyType,
  {
    label: string;
    frameUrl: string;
    weakness: PokemonTcgEnergyType;
    retreatCount: number;
    isDark?: boolean;
  }
> = {
  grass:     { label: 'Grass',     frameUrl: '/templates/basic_sv_grass.png?v=3',     weakness: 'fire',      retreatCount: 2 },
  fire:      { label: 'Fire',      frameUrl: '/templates/basic_sv_fire.png?v=3',      weakness: 'water',     retreatCount: 1 },
  water:     { label: 'Water',     frameUrl: '/templates/basic_sv_water.png?v=3',     weakness: 'lightning', retreatCount: 1 },
  lightning: { label: 'Lightning', frameUrl: '/templates/basic_sv_lightning.png?v=3', weakness: 'fighting',  retreatCount: 1 },
  psychic:   { label: 'Psychic',   frameUrl: '/templates/basic_sv_psychic.png?v=3',   weakness: 'darkness',  retreatCount: 1 },
  fighting:  { label: 'Fighting',  frameUrl: '/templates/basic_sv_fighting.png?v=3',  weakness: 'psychic',   retreatCount: 2 },
  darkness:  { label: 'Darkness',  frameUrl: '/templates/basic_sv_darkness.png?v=3',  weakness: 'grass',     retreatCount: 1, isDark: true },
  metal:     { label: 'Metal',     frameUrl: '/templates/basic_sv_metal.png?v=3',     weakness: 'fire',      retreatCount: 2 },
  colorless: { label: 'Colorless', frameUrl: '/templates/basic_sv_colorless.png?v=3', weakness: 'fighting',  retreatCount: 1 }
};

/**
 * Renders the Scarlet & Violet Basic Pokémon layout (basic_sv):
 * - Draws the authentic blank energy frame PNG (with baked header orb & weakness/resistance/retreat bar)
 * - Uses Gill Sans / Cabin (CARD_FONT_STACK) across all card text (white ink on Darkness)
 * Only used when template.id === 'basic_sv'; existing layouts are untouched.
 */
function drawBasicSvCard(
  ctx: CanvasRenderingContext2D,
  cardState: CardState,
  template: CardTemplateConfig,
  width: number,
  height: number
) {
  const rawEnergy = cardState.pokemonEnergyType;
  const energy: PokemonEnergyType =
    rawEnergy && rawEnergy in BASIC_SV_ENERGY_PROFILES ? rawEnergy : 'grass';
  const profile = BASIC_SV_ENERGY_PROFILES[energy];
  const ink = profile.isDark ? '#f8fafc' : '#111827';
  const mutedInk = profile.isDark ? '#e2e8f0' : '#1f2937';

  // 1. Authentic card frame PNG (retaining the exact original watercolor texture, silver border, orb & stat rails)
  const frameImg = getCachedTemplateImage(profile.frameUrl);
  if (isImageReady(frameImg)) {
    ctx.drawImage(frameImg, 0, 0, width, height);
  }

  // Optional event logo sits above the frame and below card text
  drawEventLogo(ctx, cardState, template);

  if (template.hideTextOverlay) return;

  // 3. HEADER: Card Name (left), HP + value (right; energy orb is baked into the blank frame)
  ctx.save();
  const headerBaselineY = 76;
  const orbCx = width - 66;

  const rawHp = (cardState.hp || template.defaultHp || '80').replace(/[^0-9]/g, '') || '80';
  const hpRightX = orbCx - 32;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = ink;
  ctx.font = `800 44px ${CARD_HP_HEAVY_FONT}`;
  ctx.fillText(rawHp, hpRightX, headerBaselineY);
  const hpW = ctx.measureText(rawHp).width;

  ctx.font = `800 17px ${CARD_HP_HEAVY_FONT}`;
  ctx.fillText('HP', hpRightX - hpW - 4, headerBaselineY);
  const hpLabelW = ctx.measureText('HP').width;

  const guestName = cardState.guestName.trim() || 'Wedding Celebration';
  const nameStartX = 148;
  const maxNameW = Math.max(140, hpRightX - hpW - hpLabelW - nameStartX - 18);
  const nameSize = calculateFitFontSize(guestName, maxNameW, 42, 20, (s) => {
    ctx.font = `700 ${s}px ${CARD_FONT_STACK}`;
    return ctx.measureText(guestName).width;
  });
  ctx.textAlign = 'left';
  ctx.font = `700 ${nameSize}px ${CARD_FONT_STACK}`;
  ctx.fillStyle = ink;
  ctx.fillText(guestName, nameStartX, headerBaselineY);
  ctx.restore();

  // 4. SILVER CAPTION BAR BELOW PHOTO WINDOW (y: 499..522)
  ctx.save();
  const seqShort = (cardState.sequenceNumber || '001/150').split('/')[0].padStart(4, '0');
  const coupleShort = cardState.coupleNames?.trim() || 'PokéBooth Event';
  const dateShort = cardState.footerDate?.trim() || cardState.weddingDate?.trim() || '';
  const caption = `NO. ${seqShort}   ${coupleShort}${dateShort ? `   ${dateShort}` : ''}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#1f2937';
  const capSize = calculateFitFontSize(caption, 560, 15, 10, (s) => {
    ctx.font = `600 ${s}px ${CARD_BODY_CONDENSED_FONT}`;
    return ctx.measureText(caption).width;
  });
  ctx.font = `600 ${capSize}px ${CARD_BODY_CONDENSED_FONT}`;
  ctx.fillText(caption, width / 2, 511);
  ctx.restore();

  // 5. PRIMARY ATTACK ROW (with selected Energy PNG, Gill Sans font throughout)
  const attackIndex = Math.min(
    Math.max(0, cardState.selectedAttackIndex || 0),
    Math.max(0, template.presetAttacks.length - 1)
  );
  const primaryAttack = template.presetAttacks[attackIndex];
  if (primaryAttack) {
    ctx.save();
    const atkY = 668;
    drawPokemonTcgEnergyIcon(ctx, energy, 74, atkY - 11, 18);

    const dmgText = (cardState.customAttackDamage || primaryAttack.damage || '10').trim();
    ctx.textAlign = 'right';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = ink;
    ctx.font = `800 34px ${CARD_HP_HEAVY_FONT}`;
    ctx.fillText(dmgText, width - 58, atkY);
    const dmgW = ctx.measureText(dmgText).width;

    const atkNameX = 236;
    const maxAtkW = Math.max(140, width - 58 - dmgW - atkNameX - 14);
    const atkSize = calculateFitFontSize(primaryAttack.name, maxAtkW, 34, 20, (s) => {
      ctx.font = `700 ${s}px ${CARD_FONT_STACK}`;
      return ctx.measureText(primaryAttack.name).width;
    });
    ctx.textAlign = 'left';
    ctx.font = `700 ${atkSize}px ${CARD_FONT_STACK}`;
    ctx.fillStyle = ink;
    ctx.fillText(primaryAttack.name, atkNameX, atkY);

    const desc =
      (cardState.customAttackDescription !== undefined
        ? cardState.customAttackDescription
        : primaryAttack.description) || '';
    ctx.font = `500 25px ${CARD_BODY_CONDENSED_FONT}`;
    ctx.fillStyle = mutedInk;
    const lines = wrapText(ctx, desc, width - 116).slice(0, 4);
    lines.forEach((line, idx) => {
      ctx.fillText(line, 58, atkY + 38 + idx * 28);
    });
    ctx.restore();
  }

  // 6. WEAKNESS / RESISTANCE / RETREAT BAR (labels & rails are baked into all 9 blank frames)
  ctx.save();
  const statY = 910;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = ink;
  drawPokemonTcgEnergyIcon(ctx, profile.weakness, 132, statY, 12);
  ctx.font = `800 20px ${CARD_HP_HEAVY_FONT}`;
  ctx.fillText('×2', 149, statY + 1);

  for (let i = 0; i < profile.retreatCount; i++) {
    drawPokemonTcgEnergyIcon(ctx, 'colorless', 548 + i * 28, statY, 12);
  }
  ctx.restore();

  // 7. FOOTER (LEFT: Illus + Regulation badge + Number; RIGHT: Flavor text; RIM: Copyright)
  ctx.save();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = ink;
  const illus = (cardState.illusLine ?? 'Illus. PokéBooth').trim() || 'Illus. PokéBooth';
  ctx.font = `italic 600 14.5px ${CARD_FONT_STACK}`;
  ctx.fillText(illus, 46, 962);

  // Regulation mark "I" + "PB EN" badge + sequence number
  ctx.fillStyle = '#ffffff';
  drawRoundedRect(ctx, 46, 972, 18, 24, 4);
  ctx.fill();
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.fillStyle = '#0f172a';
  ctx.font = `700 15px ${CARD_FONT_STACK}`;
  ctx.textAlign = 'center';
  ctx.fillText('I', 55, 989);

  ctx.fillStyle = '#ffffff';
  drawRoundedRect(ctx, 70, 972, 46, 24, 4);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#0f172a';
  ctx.font = `700 12px ${CARD_FONT_STACK}`;
  ctx.fillText('PB EN', 93, 988);

  ctx.textAlign = 'left';
  const rawSeqSv = (cardState.sequenceNumber || '001/150').trim();
  const isSecretSv = isSecretRareNumber(rawSeqSv);
  ctx.font = `700 16.5px ${CARD_FONT_STACK}`;
  if (isSecretSv) {
    drawOutlinedText(ctx, `${rawSeqSv} ★`, 124, 991, '#fde047', '#78350f', 3.5);
  } else {
    ctx.fillStyle = ink;
    ctx.fillText(`${rawSeqSv} ●`, 124, 991);
  }

  // Bottom-right Pokédex entry (wedding flavor text — ignores the Supporter card's default rule line)
  const rawFlavor = (cardState.flavorText || '').trim();
  const isDefaultSupporterRule = rawFlavor === 'You may play only 1 Supporter card during your turn.';
  const flavor = (!rawFlavor || isDefaultSupporterRule ? template.flavorText || '' : rawFlavor).trim();
  if (flavor) {
    ctx.font = `500 14.5px ${CARD_FONT_STACK}`;
    ctx.fillStyle = mutedInk;
    const fLines = wrapText(ctx, flavor, 396).slice(0, 3);
    const lineH = 18.5;
    const startY = fLines.length <= 2 ? 960 : 951;
    fLines.forEach((line, idx) => {
      ctx.fillText(line, 296, startY + idx * lineH);
    });
  }

  // Bottom silver rim copyright
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `600 12.5px ${CARD_FONT_STACK}`;
  ctx.fillStyle = '#334155';
  ctx.fillText(
    `©${new Date().getFullYear()} ${coupleShort}${dateShort ? ` · ${dateShort}` : ''}`,
    width / 2,
    height - 14
  );
  ctx.restore();
}

/**
 * Main function: Renders the complete 744 x 1040 px (63 x 88 mm @ 300 DPI) card
 */
export function renderCardToCanvas(
  ctx: CanvasRenderingContext2D,
  cardState: CardState,
  template: CardTemplateConfig,
  photoImage: HTMLImageElement | null,
  videoElement: HTMLVideoElement | HTMLCanvasElement | null = null,
  options?: { hideLiveHud?: boolean }
) {
  const width = CARD_WIDTH_PX;
  const height = CARD_HEIGHT_PX;

  ctx.clearRect(0, 0, width, height);
  ctx.save();

  // -------------------------------------------------------------
  // LAYER 1: BASE FRAME & CARD BACKGROUND
  // -------------------------------------------------------------
  const cardBorderRadius = CARD_CORNER_RADIUS_PX; // real card corner: 1/8 in

  // Clip whole card to standard rounded corners
  drawRoundedRect(ctx, 0, 0, width, height, cardBorderRadius);
  ctx.clip();

  const bgImg = template.backgroundImageUrl ? getCachedTemplateImage(template.backgroundImageUrl) : null;
  if (bgImg && bgImg.complete && bgImg.naturalWidth > 0) {
    ctx.drawImage(bgImg, 0, 0, width, height);
  } else if (template.id === 'classic') {
    // Authentic yellow Pokémon TCG border
    const yellowBorderGrad = ctx.createLinearGradient(0, 0, width, height);
    yellowBorderGrad.addColorStop(0, '#fef08a');
    yellowBorderGrad.addColorStop(0.3, '#facc15');
    yellowBorderGrad.addColorStop(0.7, '#eab308');
    yellowBorderGrad.addColorStop(1, '#ca8a04');
    ctx.fillStyle = yellowBorderGrad;
    ctx.fillRect(0, 0, width, height);

    // Inner card body (slightly darker yellow-gold textured fill)
    drawRoundedRect(ctx, 36, 36, width - 72, height - 72, 16);
    const bodyGrad = ctx.createLinearGradient(36, 36, width - 36, height - 36);
    bodyGrad.addColorStop(0, '#fffbeb');
    bodyGrad.addColorStop(0.5, '#fef3c7');
    bodyGrad.addColorStop(1, '#fde68a');
    ctx.fillStyle = bodyGrad;
    ctx.fill();

    // Subtle brushed metallic/dot pattern
    ctx.fillStyle = 'rgba(217, 119, 6, 0.04)';
    for (let py = 40; py < height - 40; py += 12) {
      ctx.fillRect(40, py, width - 80, 2);
    }
  } else if (template.id === 'trainer') {
    // Modern Trainer / Supporter card: Diamond/silver border with cobalt blue top banner
    const silverGrad = ctx.createLinearGradient(0, 0, width, height);
    silverGrad.addColorStop(0, '#e2e8f0');
    silverGrad.addColorStop(0.4, '#cbd5e1');
    silverGrad.addColorStop(0.7, '#94a3b8');
    silverGrad.addColorStop(1, '#64748b');
    ctx.fillStyle = silverGrad;
    ctx.fillRect(0, 0, width, height);

    // Inner body
    drawRoundedRect(ctx, 32, 32, width - 64, height - 64, 18);
    const trainerBody = ctx.createLinearGradient(0, 0, 0, height);
    trainerBody.addColorStop(0, '#1e3a8a'); // deep cobalt header
    trainerBody.addColorStop(0.12, '#2563eb');
    trainerBody.addColorStop(0.13, '#f8fafc'); // crisp white body
    trainerBody.addColorStop(1, '#e2e8f0');
    ctx.fillStyle = trainerBody;
    ctx.fill();
  } else if (template.id === 'gx_rare') {
    // Ultra GX / Special Illustration Rare: Dark holographic cosmos / galaxy gradient
    const gxBorderGrad = ctx.createLinearGradient(0, 0, width, height);
    gxBorderGrad.addColorStop(0, '#7c3aed');
    gxBorderGrad.addColorStop(0.3, '#ec4899');
    gxBorderGrad.addColorStop(0.7, '#3b82f6');
    gxBorderGrad.addColorStop(1, '#10b981');
    ctx.fillStyle = gxBorderGrad;
    ctx.fillRect(0, 0, width, height);

    drawRoundedRect(ctx, 24, 24, width - 48, height - 48, 20);
    const galaxyGrad = ctx.createRadialGradient(width / 2, height / 2, 80, width / 2, height / 2, 600);
    galaxyGrad.addColorStop(0, '#1e1b4b');
    galaxyGrad.addColorStop(0.5, '#0f172a');
    galaxyGrad.addColorStop(1, '#020617');
    ctx.fillStyle = galaxyGrad;
    ctx.fill();
  } else if (template.id === 'supporter') {
    // Modern Supporter / Trainer: Silver metallic frame
    const supporterSilver = ctx.createLinearGradient(0, 0, width, height);
    supporterSilver.addColorStop(0, '#f1f5f9');
    supporterSilver.addColorStop(0.2, '#e2e8f0');
    supporterSilver.addColorStop(0.5, '#cbd5e1');
    supporterSilver.addColorStop(0.8, '#94a3b8');
    supporterSilver.addColorStop(1, '#64748b');
    ctx.fillStyle = supporterSilver;
    ctx.fillRect(0, 0, width, height);

    drawRoundedRect(ctx, 32, 32, width - 64, height - 64, 18);
    const supporterBody = ctx.createLinearGradient(0, 0, 0, height);
    supporterBody.addColorStop(0, '#f8fafc');
    supporterBody.addColorStop(0.12, '#e2e8f0');
    supporterBody.addColorStop(1, '#cbd5e1');
    ctx.fillStyle = supporterBody;
    ctx.fill();
  } else if (template.id === 'tag_team_gx') {
    // Clean dark base behind the full-art photo window; metallic & yellow TAG TEAM border is drawn over the photo
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, width, height);
  } else {
    // Custom Template Layout Background
    if (template.hideDefaultFrame && template.overlayImageUrl) {
      // Clean dark canvas base; full border provided by the uploaded overlay graphic
      ctx.fillStyle = '#090a0f';
      ctx.fillRect(0, 0, width, height);
    } else {
      const theme = template.themeColor || '#6366f1';
      const border = template.borderColor || '#a5b4fc';
      const customBorderGrad = ctx.createLinearGradient(0, 0, width, height);
      customBorderGrad.addColorStop(0, border);
      customBorderGrad.addColorStop(0.5, theme);
      customBorderGrad.addColorStop(1, '#0f172a');
      ctx.fillStyle = customBorderGrad;
      ctx.fillRect(0, 0, width, height);

      drawRoundedRect(ctx, 32, 32, width - 64, height - 64, 18);
      const innerBodyGrad = ctx.createLinearGradient(32, 32, width - 32, height - 32);
      innerBodyGrad.addColorStop(0, '#111317');
      innerBodyGrad.addColorStop(1, '#171922');
      ctx.fillStyle = innerBodyGrad;
      ctx.fill();
    }
  }

  // -------------------------------------------------------------
  // LAYER 2: LIVE VIEW VIDEO OR CAPTURED PHOTO (CLIPPED TO ART WINDOW)
  // -------------------------------------------------------------
  const art = template.artWindow;
  ctx.save();

  // Create clipping path for the art window (borderRadius 0 = square full-art window)
  drawRoundedRect(ctx, art.x, art.y, art.width, art.height, art.borderRadius ?? 12);
  ctx.clip();

  if (cardState.isLiveViewActive && videoElement) {
    // LIVE CAMERA VIEW FEED
    const vWidth = (videoElement as HTMLVideoElement).videoWidth || (videoElement as HTMLCanvasElement).width || 1280;
    const vHeight = (videoElement as HTMLVideoElement).videoHeight || (videoElement as HTMLCanvasElement).height || 720;

    // Cover scale inside art box
    const scale = Math.max(art.width / vWidth, art.height / vHeight);
    const drawW = vWidth * scale;
    const drawH = vHeight * scale;
    const destX = art.x + (art.width - drawW) / 2;
    const destY = art.y + (art.height - drawH) / 2;

    const chroma = cardState.chromaKey;
    const isChromaActive = Boolean(chroma?.enabled && chroma.mode !== 'off');

    if (isChromaActive && chroma) {
      // 1. Render selected virtual background into art window
      const customImg = chroma.backgroundId === 'custom'
        ? getCachedCustomBgImage(chroma.customBackgroundUrl)
        : null;

      ctx.save();
      ctx.translate(art.x, art.y);
      renderVirtualBackground(ctx, chroma.backgroundId, art.width, art.height, customImg);
      ctx.restore();

      // 2. Render chroma keyed / background-removed video frame
      const keyedFrame = processChromaKeyFrame(
        videoElement,
        chroma,
        Math.floor(drawW),
        Math.floor(drawH),
        cardState.isMirrorMode
      );
      if (keyedFrame) {
        compositeKeyedSubjectWithEffects(
          ctx,
          keyedFrame,
          chroma.backgroundId,
          destX,
          destY,
          drawW,
          drawH,
          chroma
        );
      }
    } else {
      // Direct video feed without keying
      ctx.save();
      if (cardState.isMirrorMode) {
        // Mirror horizontally around center of art window
        ctx.translate(art.x + art.width / 2, art.y + art.height / 2);
        ctx.scale(-1, 1);
        ctx.drawImage(videoElement, -drawW / 2, -drawH / 2, drawW, drawH);
      } else {
        ctx.drawImage(videoElement, destX, destY, drawW, drawH);
      }
      ctx.restore();
    }

    // Live View HUD Indicators (omitted when rendering print sheets or exports)
    if (!options?.hideLiveHud) {
      ctx.save();
      // 1. Red pulsing LIVE indicator
      const hudWidth = isChromaActive ? 150 : 110;
      ctx.fillStyle = 'rgba(0, 0, 0, 0.75)';
      drawRoundedRect(ctx, art.x + 16, art.y + 16, hudWidth, 28, 14);
      ctx.fill();

      ctx.fillStyle = isChromaActive ? '#10b981' : '#ef4444';
      ctx.beginPath();
      ctx.arc(art.x + 30, art.y + 30, 6, 0, Math.PI * 2);
      ctx.fill();

      ctx.font = 'bold 12px monospace';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(isChromaActive ? 'LIVE · CHROMA' : 'LIVE VIEW', art.x + 44, art.y + 34);

      // 2. Center Viewfinder Crosshairs / Reticle
      const cx = art.x + art.width / 2;
      const cy = art.y + art.height / 2;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.4)';
      ctx.lineWidth = 1.5;

      // Corner brackets
      const bSize = 24;
      const bDist = 60;
      // Top-left
      ctx.beginPath();
      ctx.moveTo(cx - bDist, cy - bDist + bSize);
      ctx.lineTo(cx - bDist, cy - bDist);
      ctx.lineTo(cx - bDist + bSize, cy - bDist);
      // Top-right
      ctx.moveTo(cx + bDist - bSize, cy - bDist);
      ctx.lineTo(cx + bDist, cy - bDist);
      ctx.lineTo(cx + bDist, cy - bDist + bSize);
      // Bottom-left
      ctx.moveTo(cx - bDist, cy + bDist - bSize);
      ctx.lineTo(cx - bDist, cy + bDist);
      ctx.lineTo(cx - bDist + bSize, cy + bDist);
      // Bottom-right
      ctx.moveTo(cx + bDist - bSize, cy + bDist);
      ctx.lineTo(cx + bDist, cy + bDist);
      ctx.lineTo(cx + bDist, cy + bDist - bSize);
      ctx.stroke();

      ctx.restore();
    }
  } else if (photoImage && photoImage.complete && photoImage.naturalWidth > 0) {
    const t = cardState.photoTransform;
    const transform = calculatePhotoDrawTransform(
      art,
      photoImage.naturalWidth,
      photoImage.naturalHeight,
      t
    );

    ctx.save();
    // Center of art box + user pan
    ctx.translate(transform.centerX, transform.centerY);
    if (t.rotation !== 0) {
      ctx.rotate((t.rotation * Math.PI) / 180);
    }
    ctx.drawImage(
      photoImage,
      -transform.drawWidth / 2,
      -transform.drawHeight / 2,
      transform.drawWidth,
      transform.drawHeight
    );
    ctx.restore();
  } else if (isImageReady(getCachedTemplateImage(CARD_PLACEHOLDER_URL))) {
    // No photo yet: show the default card art, cover-fitted to the photo window
    const ph = getCachedTemplateImage(CARD_PLACEHOLDER_URL)!;
    const scale = Math.max(art.width / ph.naturalWidth, art.height / ph.naturalHeight);
    const dw = ph.naturalWidth * scale;
    const dh = ph.naturalHeight * scale;
    ctx.drawImage(ph, art.x + (art.width - dw) / 2, art.y + (art.height - dh) / 2, dw, dh);
  } else {
    // Default art still loading: plain placeholder
    const phGrad = ctx.createLinearGradient(art.x, art.y, art.x + art.width, art.y + art.height);
    phGrad.addColorStop(0, '#1e293b');
    phGrad.addColorStop(1, '#0f172a');
    ctx.fillStyle = phGrad;
    ctx.fillRect(art.x, art.y, art.width, art.height);

    // Subtle grid
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
    ctx.lineWidth = 1;
    for (let x = art.x; x < art.x + art.width; x += 40) {
      ctx.beginPath();
      ctx.moveTo(x, art.y);
      ctx.lineTo(x, art.y + art.height);
      ctx.stroke();
    }

    ctx.fillStyle = '#94a3b8';
    ctx.textAlign = 'center';
    ctx.font = 'bold 24px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    ctx.fillText('📷 AWAITING LIVE DSLR PHOTO', art.x + art.width / 2, art.y + art.height / 2 - 15);
    ctx.font = '16px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    ctx.fillStyle = '#64748b';
    ctx.fillText('Click "Start Live View" or drop photo into ./incoming_photos', art.x + art.width / 2, art.y + art.height / 2 + 20);
  }

  // Soft inner shadow & highlight within art window (not on full-art frames, where the photo is the card)
  if (!template.hideDefaultFrame) {
  const innerShadow = ctx.createRadialGradient(
    art.x + art.width / 2,
    art.y + art.height / 2,
    art.width * 0.35,
    art.x + art.width / 2,
    art.y + art.height / 2,
    art.width * 0.65
  );
  innerShadow.addColorStop(0, 'rgba(0,0,0,0)');
  innerShadow.addColorStop(1, 'rgba(0,0,0,0.3)');
  ctx.fillStyle = innerShadow;
  ctx.fillRect(art.x, art.y, art.width, art.height);
  }

  ctx.restore(); // End of art window clip


  // -------------------------------------------------------------
  // LAYER 3: ART WINDOW BORDER & INNER BEVEL
  // -------------------------------------------------------------
  // If template has custom overlay image (e.g. transparent PNG / SVG frame), draw it on top of photo
  // (basic_sv draws its hue-shifted body + neutral silver frame inside drawBasicSvCard instead)
  const overlayUrl = template.id === 'basic_sv' ? undefined : getTemplateOverlayUrl(template);
  if (overlayUrl) {
    const overlayImg = getCachedTemplateImage(overlayUrl);
    if (overlayImg && overlayImg.complete && overlayImg.naturalWidth > 0) {
      ctx.drawImage(overlayImg, 0, 0, width, height);
    }
  }

  if (!template.hideDefaultFrame) {
    ctx.save();
    ctx.lineWidth = 5;
    if (template.id === 'classic') {
      ctx.strokeStyle = '#78350f'; // Dark bronze outline
      drawRoundedRect(ctx, art.x, art.y, art.width, art.height, art.borderRadius || 12);
      ctx.stroke();

      ctx.lineWidth = 2.5;
      ctx.strokeStyle = '#fbbf24'; // Inner gold highlight
      drawRoundedRect(ctx, art.x + 2, art.y + 2, art.width - 4, art.height - 4, (art.borderRadius || 12) - 2);
      ctx.stroke();
    } else if (template.id === 'trainer') {
      ctx.strokeStyle = '#334155';
      drawRoundedRect(ctx, art.x, art.y, art.width, art.height, art.borderRadius || 14);
      ctx.stroke();
    } else if (template.id === 'gx_rare') {
      // GX Holographic border
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.7)';
      ctx.shadowColor = '#c084fc';
      ctx.shadowBlur = 10;
      drawRoundedRect(ctx, art.x, art.y, art.width, art.height, art.borderRadius || 18);
      ctx.stroke();
    } else {
      // Custom template window outline
      ctx.strokeStyle = template.borderColor || '#a5b4fc';
      ctx.shadowColor = template.themeColor || '#6366f1';
      ctx.shadowBlur = 6;
      drawRoundedRect(ctx, art.x, art.y, art.width, art.height, art.borderRadius || 12);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Optional event logo, right-middle on the card (above frame and photo, below text)
  // (basic_sv draws the event logo after its tinted body/silver frame inside drawBasicSvCard)
  if (template.id !== 'basic_sv') {
    drawEventLogo(ctx, cardState, template);
  }

  // -------------------------------------------------------------
  // LAYER 4-7: HEADER, STATS, ATTACKS, AND FOOTER (OVERLAYS)
  // -------------------------------------------------------------
  if (template.id === 'basic_sv') {
    drawBasicSvCard(ctx, cardState, template, width, height);
  } else if (template.id === 'tag_team_gx') {
    drawTagTeamGxOverlay(ctx, cardState, template, width, height);
  } else if (!template.hideTextOverlay && usesTrainerText(template)) {
    drawTrainerText(ctx, cardState, template, width, height);
  } else if (!template.hideTextOverlay) {
    const hb = template.headerBox;
    const guestName = cardState.guestName.trim() || 'Wedding Celebration';

  // Sub-badge / Stage Tag
  ctx.save();
  const stage = cardState.stage || template.defaultStage;
  ctx.font = 'bold 13px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  ctx.fillStyle = template.id === 'trainer' ? '#93c5fd' : '#78350f';
  if (template.id === 'gx_rare') ctx.fillStyle = '#f472b6';
  ctx.textAlign = 'left';
  ctx.fillText(stage.toUpperCase(), hb.x, hb.y);

  // Dynamic Guest Name Auto-Fitting
  const maxNameWidth = hb.width - 190; // room for HP and Energy icon on right
  const fittedFontSize = calculateFitFontSize(
    guestName,
    maxNameWidth,
    38,
    18,
    (size) => {
      ctx.font = `900 ${size}px "Gill Sans", "Futura", "Trebuchet MS", "Arial Black", sans-serif`;
      return ctx.measureText(guestName).width;
    }
  );

  ctx.font = `900 ${fittedFontSize}px "Gill Sans", "Futura", "Trebuchet MS", "Arial Black", sans-serif`;
  ctx.textAlign = 'left';

  // Name drop shadow
  {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.4)';
    ctx.fillText(guestName, hb.x + 2, hb.y + 40);

    // Authentic Name Color
    if (template.id === 'gx_rare') {
      const nameGrad = ctx.createLinearGradient(hb.x, hb.y + 10, hb.x, hb.y + 40);
      nameGrad.addColorStop(0, '#ffffff');
      nameGrad.addColorStop(1, '#fbcfe8');
      ctx.fillStyle = nameGrad;
    } else {
      ctx.fillStyle = '#0f172a';
    }
    ctx.fillText(guestName, hb.x, hb.y + 38);
  }

  // HP & Energy Symbol
  const hpText = cardState.hp || template.defaultHp;
  ctx.textAlign = 'right';

  // HP Label & Value / Subtitle
  if (template.id === 'gx_rare') {
    ctx.fillStyle = '#ef4444';
    ctx.font = 'bold 15px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    ctx.fillText('HP', hb.x + hb.width - 44, hb.y + 18);

    ctx.font = '900 36px "Gill Sans", "Futura", "Trebuchet MS", sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(hpText.replace(/[^0-9]/g, '') || '250', hb.x + hb.width - 44, hb.y + 40);
  } else if (template.id === 'trainer') {
    ctx.font = 'bold 16px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(hpText, hb.x + hb.width - 10, hb.y + 36);
  } else {
    ctx.fillStyle = '#dc2626';
    ctx.font = 'bold 15px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    ctx.fillText('HP', hb.x + hb.width - 44, hb.y + 18);

    ctx.font = '900 34px "Gill Sans", "Futura", "Trebuchet MS", sans-serif';
    ctx.fillStyle = '#1e293b';
    ctx.fillText(hpText.replace(/[^0-9]/g, '') || '120', hb.x + hb.width - 44, hb.y + 40);
  }

  // Energy Symbol next to HP
  if (template.id !== 'trainer') {
    drawEnergyIcon(ctx, template.energyType, hb.x + hb.width - 18, hb.y + 26, 18);
  }

  ctx.restore();

  // -------------------------------------------------------------
  // LAYER 5: ATTACKS & ABILITIES SECTION
  // -------------------------------------------------------------
  const ab = template.attacksBox;
  const attackIndex = Math.min(
    Math.max(0, cardState.selectedAttackIndex || 0),
    template.presetAttacks.length - 1
  );
  const primaryAttack: AttackConfig = template.presetAttacks[attackIndex];
  const secondaryAttack: AttackConfig | undefined = template.presetAttacks[(attackIndex + 1) % template.presetAttacks.length];

  ctx.save();

  // Attack box background card
  if (template.id === 'trainer') {
    // Elegant parchment / supporter box
    drawRoundedRect(ctx, ab.x, ab.y, ab.width, ab.height, 12);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.fill();
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  } else if (template.id === 'gx_rare') {
    // Dark translucent glass card
    drawRoundedRect(ctx, ab.x, ab.y, ab.width, ab.height, 14);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(192, 132, 252, 0.5)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  // Draw Primary Attack
  let currentY = ab.y + 36;

  // Energy Cost Badges for Attack 1
  const energyXStart = ab.x + 20;
  primaryAttack.energyCost.forEach((eType, i) => {
    drawEnergyIcon(ctx, eType, energyXStart + i * 32, currentY - 6, 14);
  });

  const attackNameX = energyXStart + primaryAttack.energyCost.length * 32 + 14;
  ctx.textAlign = 'left';
  ctx.font = 'bold 24px "Gill Sans", "Futura", "Trebuchet MS", sans-serif';
  ctx.fillStyle = template.id === 'gx_rare' ? '#f8fafc' : '#0f172a';
  ctx.fillText(primaryAttack.name, attackNameX, currentY);

  // Attack Damage on right
  const damage = cardState.customAttackDamage || primaryAttack.damage;
  if (damage) {
    ctx.textAlign = 'right';
    ctx.font = '900 30px "Gill Sans", "Futura", "Trebuchet MS", sans-serif';
    ctx.fillStyle = template.id === 'gx_rare' ? '#f43f5e' : '#b91c1c';
    ctx.fillText(damage, ab.x + ab.width - 24, currentY + 2);
  }

  // Attack Description / Rules text
  currentY += 28;
  ctx.textAlign = 'left';
  ctx.font = '16px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  ctx.fillStyle = template.id === 'gx_rare' ? '#cbd5e1' : '#334155';

  const descLines = wrapText(ctx, primaryAttack.description, ab.width - 48);
  for (const line of descLines.slice(0, 3)) {
    ctx.fillText(line, ab.x + 24, currentY);
    currentY += 22;
  }

  // Divider line
  currentY += 6;
  ctx.strokeStyle = template.id === 'gx_rare' ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(ab.x + 20, currentY);
  ctx.lineTo(ab.x + ab.width - 20, currentY);
  ctx.stroke();

  // Secondary Attack or Flavor Note
  currentY += 26;
  if (template.id === 'classic' && secondaryAttack) {
    secondaryAttack.energyCost.slice(0, 3).forEach((eType, i) => {
      drawEnergyIcon(ctx, eType, energyXStart + i * 32, currentY - 4, 13);
    });
    const secNameX = energyXStart + Math.min(3, secondaryAttack.energyCost.length) * 32 + 12;
    ctx.font = 'bold 20px "Gill Sans", "Futura", "Trebuchet MS", sans-serif';
    ctx.fillStyle = '#0f172a';
    ctx.fillText(secondaryAttack.name, secNameX, currentY);

    if (secondaryAttack.damage) {
      ctx.textAlign = 'right';
      ctx.font = '900 24px "Gill Sans", "Futura", "Trebuchet MS", sans-serif';
      ctx.fillStyle = '#b91c1c';
      ctx.fillText(secondaryAttack.damage, ab.x + ab.width - 24, currentY);
    }

    currentY += 22;
    ctx.textAlign = 'left';
    ctx.font = '14px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    ctx.fillStyle = '#475569';
    const secLines = wrapText(ctx, secondaryAttack.description, ab.width - 48);
    if (secLines[0]) {
      ctx.fillText(secLines[0], ab.x + 24, currentY);
    }
  } else {
    // Flavor text / Wedding memento note
    const flavor = cardState.flavorText || template.flavorText || '';
    ctx.font = 'italic 14px -apple-system, BlinkMacSystemFont, "Georgia", serif';
    ctx.fillStyle = template.id === 'gx_rare' ? '#94a3b8' : '#64748b';
    const flavorLines = wrapText(ctx, `"${flavor}"`, ab.width - 48);
    for (const line of flavorLines.slice(0, 2)) {
      ctx.fillText(line, ab.x + 24, currentY);
      currentY += 18;
    }
  }

  ctx.restore();

  // -------------------------------------------------------------
  // LAYER 6: WEAKNESS / RESISTANCE / RETREAT BAR (Classic only)
  // -------------------------------------------------------------
  if (template.id === 'classic') {
    const statY = ab.y + ab.height + 18;
    ctx.save();
    ctx.font = '11px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    ctx.fillStyle = '#78350f';

    // Weakness
    ctx.textAlign = 'left';
    ctx.fillText('weakness', ab.x + 20, statY);
    drawEnergyIcon(ctx, 'fairy', ab.x + 75, statY - 4, 9);
    ctx.fillText('×2', ab.x + 90, statY);

    // Resistance
    ctx.textAlign = 'center';
    ctx.fillText('resistance', ab.x + ab.width / 2 - 20, statY);
    drawEnergyIcon(ctx, 'love', ab.x + ab.width / 2 + 25, statY - 4, 9);
    ctx.fillText('-30', ab.x + ab.width / 2 + 45, statY);

    // Retreat Cost
    ctx.textAlign = 'right';
    ctx.fillText('retreat', ab.x + ab.width - 55, statY);
    drawEnergyIcon(ctx, 'colorless', ab.x + ab.width - 32, statY - 4, 9);
    drawEnergyIcon(ctx, 'colorless', ab.x + ab.width - 12, statY - 4, 9);

    ctx.restore();
  }

  // -------------------------------------------------------------
  // LAYER 7: FOOTER & AUTHENTICATION DETAILS
  // -------------------------------------------------------------
  const fb = template.footerBox;
  ctx.save();

  {
    ctx.font = 'bold 12px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    ctx.fillStyle = template.id === 'gx_rare' ? '#94a3b8' : '#475569';

    // Illustrator & Monogram
    ctx.textAlign = 'left';
    ctx.fillText('Illus. PokéBooth Live Event Cam', fb.x, fb.y + 14);

    // Couple & Date
    const coupleText = cardState.coupleNames || 'Sarah & David Wedding';
    const dateText = cardState.weddingDate || '11.05.2026';
    ctx.font = '11px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    ctx.fillText(`© 2026 ${coupleText} • ${dateText}`, fb.x, fb.y + 30);

    // Card sequence number & Rarity icon
    ctx.textAlign = 'right';
    const seq = cardState.sequenceNumber || '042/150';
    const isSecretClassic = isSecretRareNumber(seq);
    ctx.font = 'bold 13px "Courier New", monospace';
    ctx.fillStyle = isSecretClassic ? '#d97706' : '#334155';
    ctx.fillText(seq, fb.x + fb.width - (isSecretClassic ? 32 : 24), fb.y + 22);

    // Star / Holo badge (Gold double-star for Secret Rare cards above set total)
    ctx.font = 'bold 15px sans-serif';
    ctx.fillStyle = '#f59e0b';
    ctx.fillText(isSecretClassic ? '★★' : '★', fb.x + fb.width - 6, fb.y + 22);

    ctx.restore();
  }
}

  // -------------------------------------------------------------
  // LAYER 8: FOIL SHEEN / HOLO EFFECT (When active)
  // -------------------------------------------------------------
  if (template.foilEffect && template.foilEffect !== 'none') {
    ctx.save();
    const foilGrad = ctx.createLinearGradient(0, 0, width, height);
    foilGrad.addColorStop(0, 'rgba(255, 255, 255, 0.08)');
    foilGrad.addColorStop(0.25, 'rgba(236, 72, 153, 0.08)');
    foilGrad.addColorStop(0.5, 'rgba(59, 130, 246, 0.08)');
    foilGrad.addColorStop(0.75, 'rgba(234, 179, 8, 0.08)');
    foilGrad.addColorStop(1, 'rgba(255, 255, 255, 0.08)');
    ctx.fillStyle = foilGrad;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }

  // -------------------------------------------------------------
  // LAYER 9: OPTIONAL CORNER PUNCH GUIDES (On screen preview)
  // -------------------------------------------------------------
  if (cardState.showCornerGuides) {
    ctx.save();
    ctx.strokeStyle = 'rgba(239, 68, 68, 0.6)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 4]);

    const punchR = CARD_CORNER_RADIUS_PX;
    // 4 corners
    ctx.beginPath();
    ctx.arc(punchR, punchR, punchR, Math.PI, 1.5 * Math.PI);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(width - punchR, punchR, punchR, 1.5 * Math.PI, 2 * Math.PI);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(width - punchR, height - punchR, punchR, 0, 0.5 * Math.PI);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(punchR, height - punchR, punchR, 0.5 * Math.PI, Math.PI);
    ctx.stroke();

    ctx.restore();
  }

  // -------------------------------------------------------------
  // LAYER 10: CAMERA SHUTTER FLASH EFFECT
  // -------------------------------------------------------------
  if (cardState.isFlashing) {
    ctx.save();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }

  ctx.restore();
}

/**
 * Renders complete 1200 x 1800 px (4x6 inch @ 300 DPI) print-ready sheet
 * with the 744x1040 px (63 x 88 mm) card centered, registration marks, and trim lines.
 */
export function renderSingle4x6PrintSheet(
  ctx: CanvasRenderingContext2D,
  cardCanvas: HTMLCanvasElement
) {
  const layout = calculate4x6PrintDimensions();
  const width = layout.sheetWidth;
  const height = layout.sheetHeight;

  ctx.clearRect(0, 0, width, height);

  // 1. Crisp clean photo paper background
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);

  // 2. Center the 744 x 1040 card
  ctx.drawImage(cardCanvas, layout.cardX, layout.cardY, layout.cardWidth, layout.cardHeight);

  // 3. Hairline Guillotine Cut Marks
  ctx.save();
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 1.5;

  for (const mark of layout.cutMarks) {
    ctx.beginPath();
    ctx.moveTo(mark.x1, mark.y1);
    ctx.lineTo(mark.x2, mark.y2);
    ctx.stroke();
  }

  // 4. Subtle 3mm corner punch arc guides in margins
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 1;
  ctx.setLineDash([3, 3]);
  for (const guide of layout.cornerPunchGuides) {
    ctx.beginPath();
    ctx.arc(guide.cx, guide.cy, guide.radius, guide.startAngle, guide.endAngle);
    ctx.stroke();
  }

  // 5. Margin Production Metadata for event print operators
  ctx.setLineDash([]);
  ctx.font = 'bold 13px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  ctx.fillStyle = '#64748b';
  ctx.textAlign = 'center';
  ctx.fillText(
    'POKÉBOOTH TCG LIVE EVENT • 2.5 × 3.5" CARD ON 4 × 6" 300 DPI SHEET • TRIM ALONG CUT MARKS',
    width / 2,
    layout.cardY - 45
  );

  ctx.fillText(
    'PREMIUM CARDSTOCK • 3MM CORNER PUNCH READY • ARCHIVE QUALITY',
    width / 2,
    layout.cardY + layout.cardHeight + 55
  );

  ctx.restore();
}

/**
 * Renders Gang-Sheet (2-up or 4-up) for economical batch cutting
 */
export function renderGangSheetToCanvas(
  ctx: CanvasRenderingContext2D,
  cardCanvas: HTMLCanvasElement,
  mode: 'gang_2up' | 'gang_4up'
) {
  const layout = calculateGangSheetLayout(mode);
  ctx.clearRect(0, 0, layout.sheetWidth, layout.sheetHeight);

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, layout.sheetWidth, layout.sheetHeight);

  for (const slot of layout.slots) {
    ctx.drawImage(cardCanvas, slot.x, slot.y, slot.width, slot.height);

    // Subtle slot outline
    ctx.strokeStyle = 'rgba(0,0,0,0.15)';
    ctx.lineWidth = 1;
    ctx.strokeRect(slot.x, slot.y, slot.width, slot.height);
  }

  // Print header
  ctx.fillStyle = '#64748b';
  ctx.font = 'bold 16px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(
    `${layout.name.toUpperCase()} • 300 DPI BATCH GANG-SHEET`,
    layout.sheetWidth / 2,
    45
  );
}

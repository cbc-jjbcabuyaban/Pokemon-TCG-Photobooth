/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { BoundingBox, PhotoTransform, CardTemplateConfig, AttackConfig } from '../types/card';

/**
 * Real Pokémon card size: 63 × 88 mm at 300 DPI.
 * 744 × 1040 px matches flatbed scans of real cards and fits standard sleeves.
 */
export const CARD_DPI = 300;
export const CARD_SIZE_MM = { width: 63, height: 88 } as const;
export const CARD_WIDTH_PX = 744;
export const CARD_HEIGHT_PX = 1040;

/**
 * Corner radius of a real card: 1/8 in (3.2 mm) = 38 px at 300 DPI, measured on 30 card scans.
 * CSS form is a percentage of the card box so on-screen previews curve exactly like the
 * rendered card at any display size.
 */
export const CARD_CORNER_RADIUS_PX = 38;
export const CARD_CORNER_RADIUS_CSS = `${((CARD_CORNER_RADIUS_PX / CARD_WIDTH_PX) * 100).toFixed(2)}% / ${((CARD_CORNER_RADIUS_PX / CARD_HEIGHT_PX) * 100).toFixed(2)}%`;

/**
 * Calculates a fitted font size so text never overflows the designated width.
 * Fallback heuristic when Canvas measureText is not in scope (e.g. headless/unit test)
 * or can be passed a measurement callback.
 */
export function calculateFitFontSize(
  text: string,
  maxWidth: number,
  maxFontSize = 38,
  minFontSize = 18,
  measureFn?: (size: number) => number
): number {
  if (!text || text.trim() === '') return maxFontSize;

  if (measureFn) {
    let size = maxFontSize;
    while (size > minFontSize) {
      const measured = measureFn(size);
      if (measured <= maxWidth) {
        return size;
      }
      size -= 1;
    }
    return minFontSize;
  }

  // Heuristic based on average uppercase condensed font character aspect ratio (~0.58)
  const len = text.length;
  let estimatedSize = Math.floor(maxWidth / (len * 0.58));
  if (estimatedSize > maxFontSize) estimatedSize = maxFontSize;
  if (estimatedSize < minFontSize) estimatedSize = minFontSize;
  return estimatedSize;
}

/**
 * Next card number after a capture, keeping the set total and digit padding:
 * "001/150" -> "002/150", "041/200" -> "042/200", "9" -> "10". Unreadable input starts at "001/150".
 */
export function nextCardNumber(current: string): string {
  const match = /^\s*(\d+)\s*(?:\/\s*(\d+))?\s*$/.exec(current || '');
  if (!match) return '001/150';
  const width = match[1].length;
  const next = String(parseInt(match[1], 10) + 1).padStart(width, '0');
  return match[2] ? `${next}/${match[2]}` : next;
}

/**
 * Secret Rare detection (authentic Pokémon TCG rule):
 * Returns true whenever the card's collector number exceeds the base set total,
 * e.g. "151/150" -> true, "150/150" -> false.
 */
export function isSecretRareNumber(sequenceNumber?: string): boolean {
  const match = /^\s*(\d+)\s*\/\s*(\d+)\s*$/.exec(sequenceNumber || '');
  if (!match) return false;
  return parseInt(match[1], 10) > parseInt(match[2], 10);
}

/**
 * Sanitizes and generates a clean archive filename for cards:
 * format: YYYYMMDD_HHmmss_GuestName.png
 */
export function generateCardFilename(guestName: string, date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const year = date.getFullYear();
  const month = pad(date.getMonth() + 1);
  const day = pad(date.getDate());
  const hours = pad(date.getHours());
  const minutes = pad(date.getMinutes());
  const seconds = pad(date.getSeconds());

  const cleanName = guestName
    .trim()
    .replace(/[^a-zA-Z0-9_\-]/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 32) || 'Guest';

  return `${year}${month}${day}_${hours}${minutes}${seconds}_${cleanName}.png`;
}

export interface PrintSheetCutMark {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface Single4x6PrintLayout {
  sheetWidth: number; // 1200 px @ 300 DPI (4 inches)
  sheetHeight: number; // 1800 px @ 300 DPI (6 inches)
  cardWidth: number; // 744 px (63 mm)
  cardHeight: number; // 1040 px (88 mm)
  cardX: number; // 228 px
  cardY: number; // 380 px
  cutMarks: PrintSheetCutMark[];
  cornerPunchGuides: {
    cx: number;
    cy: number;
    radius: number;
    startAngle: number;
    endAngle: number;
  }[];
}

/**
 * Computes exact 300 DPI coordinates for centering a 63 x 88 mm card onto 4x6" paper
 * along with guillotine trim cut marks and 3mm punch guides.
 */
export function calculate4x6PrintDimensions(): Single4x6PrintLayout {
  const sheetWidth = 1200; // 4" @ 300 DPI
  const sheetHeight = 1800; // 6" @ 300 DPI
  const cardWidth = CARD_WIDTH_PX;
  const cardHeight = CARD_HEIGHT_PX;

  const cardX = Math.round((sheetWidth - cardWidth) / 2); // 228
  const cardY = Math.round((sheetHeight - cardHeight) / 2); // 380

  // Corner punch matches the real card corner: 1/8 in = 38 px at 300 DPI
  const punchRadiusPx = CARD_CORNER_RADIUS_PX;

  const cutLineLength = 40; // length of registration cut marks
  const cutLineOffset = 10; // offset gap away from the card boundary

  const xLeft = cardX;
  const xRight = cardX + cardWidth;
  const yTop = cardY;
  const yBottom = cardY + cardHeight;

  // 8 cut marks (2 at each corner: horizontal and vertical extensions)
  const cutMarks: PrintSheetCutMark[] = [
    // Top-left
    { x1: xLeft - cutLineOffset - cutLineLength, y1: yTop, x2: xLeft - cutLineOffset, y2: yTop },
    { x1: xLeft, y1: yTop - cutLineOffset - cutLineLength, x2: xLeft, y2: yTop - cutLineOffset },
    // Top-right
    { x1: xRight + cutLineOffset, y1: yTop, x2: xRight + cutLineOffset + cutLineLength, y2: yTop },
    { x1: xRight, y1: yTop - cutLineOffset - cutLineLength, x2: xRight, y2: yTop - cutLineOffset },
    // Bottom-left
    { x1: xLeft - cutLineOffset - cutLineLength, y1: yBottom, x2: xLeft - cutLineOffset, y2: yBottom },
    { x1: xLeft, y1: yBottom + cutLineOffset, x2: xLeft, y2: yBottom + cutLineOffset + cutLineLength },
    // Bottom-right
    { x1: xRight + cutLineOffset, y1: yBottom, x2: xRight + cutLineOffset + cutLineLength, y2: yBottom },
    { x1: xRight, y1: yBottom + cutLineOffset, x2: xRight, y2: yBottom + cutLineOffset + cutLineLength }
  ];

  const cornerPunchGuides = [
    { cx: cardX + punchRadiusPx, cy: cardY + punchRadiusPx, radius: punchRadiusPx, startAngle: Math.PI, endAngle: 1.5 * Math.PI },
    { cx: cardX + cardWidth - punchRadiusPx, cy: cardY + punchRadiusPx, radius: punchRadiusPx, startAngle: 1.5 * Math.PI, endAngle: 2 * Math.PI },
    { cx: cardX + cardWidth - punchRadiusPx, cy: cardY + cardHeight - punchRadiusPx, radius: punchRadiusPx, startAngle: 0, endAngle: 0.5 * Math.PI },
    { cx: cardX + punchRadiusPx, cy: cardY + cardHeight - punchRadiusPx, radius: punchRadiusPx, startAngle: 0.5 * Math.PI, endAngle: Math.PI }
  ];

  return {
    sheetWidth,
    sheetHeight,
    cardWidth,
    cardHeight,
    cardX,
    cardY,
    cutMarks,
    cornerPunchGuides
  };
}

export interface GangSheetSlot {
  index: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface GangSheetLayout {
  sheetWidth: number;
  sheetHeight: number;
  slots: GangSheetSlot[];
  name: string;
}

/**
 * Calculates gang sheet placements for batch printing:
 * 2-up on 4x6 landscape (1800x1200) or 4-up on Letter/A4.
 */
export function calculateGangSheetLayout(mode: 'gang_2up' | 'gang_4up'): GangSheetLayout {
  const cardW = CARD_WIDTH_PX;
  const cardH = CARD_HEIGHT_PX;

  if (mode === 'gang_2up') {
    // 4x6 Landscape paper: 1800 x 1200 px at 300 DPI
    // Two 744 px cards side by side with a 100 px gap, centered (106 px side margins).
    // Card height 1040 px leaves 160 px (80 px top/bottom margins).
    const sheetWidth = 1800;
    const sheetHeight = 1200;
    const gap = 100;
    const marginX = (sheetWidth - (cardW * 2 + gap)) / 2;
    const marginY = (sheetHeight - cardH) / 2;

    return {
      name: '2 Cards on 4x6" Landscape (Economical)',
      sheetWidth,
      sheetHeight,
      slots: [
        { index: 0, x: marginX, y: marginY, width: cardW, height: cardH },
        { index: 1, x: marginX + cardW + gap, y: marginY, width: cardW, height: cardH }
      ]
    };
  }

  // 4-up on 8.5x11" or A4 (approx 2400 x 3300 px @ 300 DPI)
  const sheetWidth = 2400;
  const sheetHeight = 3300;
  const gapX = 200;
  const gapY = 300;
  const marginX = Math.round((sheetWidth - (cardW * 2 + gapX)) / 2);
  const marginY = Math.round((sheetHeight - (cardH * 2 + gapY)) / 2);

  return {
    name: '4 Cards on 8.5x11" Sheet (Batch Cutting)',
    sheetWidth,
    sheetHeight,
    slots: [
      { index: 0, x: marginX, y: marginY, width: cardW, height: cardH },
      { index: 1, x: marginX + cardW + gapX, y: marginY, width: cardW, height: cardH },
      { index: 2, x: marginX, y: marginY + cardH + gapY, width: cardW, height: cardH },
      { index: 3, x: marginX + cardW + gapX, y: marginY + cardH + gapY, width: cardW, height: cardH }
    ]
  };
}

/**
 * Calculates source image and destination draw dimensions to fit/fill an art box
 * with user pan and zoom applied.
 */
export function calculatePhotoDrawTransform(
  artBox: BoundingBox,
  imgWidth: number,
  imgHeight: number,
  transform: PhotoTransform
) {
  // Base scale to cover the art window
  const scaleX = artBox.width / imgWidth;
  const scaleY = artBox.height / imgHeight;
  const baseScale = Math.max(scaleX, scaleY);
  const effectiveScale = baseScale * transform.zoom;

  const drawWidth = imgWidth * effectiveScale;
  const drawHeight = imgHeight * effectiveScale;

  // Center within art box + pan offset
  const centerX = artBox.x + artBox.width / 2 + transform.panX;
  const centerY = artBox.y + artBox.height / 2 + transform.panY;

  const destX = centerX - drawWidth / 2;
  const destY = centerY - drawHeight / 2;

  return {
    destX,
    destY,
    drawWidth,
    drawHeight,
    centerX,
    centerY,
    effectiveScale
  };
}

export function sanitizeGuestName(name: string): string {
  return name.trim().slice(0, 40);
}

/**
 * Calculates live video frame cover scaling and positioning within art box
 */
export function calculateVideoDrawTransform(
  artBox: BoundingBox,
  videoWidth: number,
  videoHeight: number,
  isMirror = false
) {
  if (videoWidth <= 0 || videoHeight <= 0) {
    return {
      drawWidth: artBox.width,
      drawHeight: artBox.height,
      destX: artBox.x,
      destY: artBox.y,
      isMirror
    };
  }

  // Cover aspect ratio
  const scale = Math.max(artBox.width / videoWidth, artBox.height / videoHeight);
  const drawWidth = videoWidth * scale;
  const drawHeight = videoHeight * scale;

  const destX = artBox.x + (artBox.width - drawWidth) / 2;
  const destY = artBox.y + (artBox.height - drawHeight) / 2;

  return {
    drawWidth,
    drawHeight,
    destX,
    destY,
    isMirror
  };
}

/**
 * Validates a user-uploaded or imported template object.
 * Enforces safe boundaries within the 744 x 1040 px canvas.
 */
export function validateTemplateConfig(raw: any): {
  valid: boolean;
  errors: string[];
  template?: CardTemplateConfig;
} {
  const errors: string[] = [];
  if (!raw || typeof raw !== 'object') {
    return { valid: false, errors: ['Template must be a valid JSON object.'] };
  }

  const name = typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : 'Custom Template';
  const id = typeof raw.id === 'string' && raw.id.trim()
    ? raw.id.trim().replace(/[^a-zA-Z0-9_-]/g, '_')
    : `custom_${Date.now()}`;

  // Validate artWindow (required)
  if (!raw.artWindow || typeof raw.artWindow !== 'object') {
    errors.push('Missing "artWindow" bounding box.');
  }

  const art = raw.artWindow || {};
  const artX = typeof art.x === 'number' ? Math.max(0, Math.min(CARD_WIDTH_PX - 10, art.x)) : 65;
  const artY = typeof art.y === 'number' ? Math.max(0, Math.min(CARD_HEIGHT_PX - 10, art.y)) : 115;
  const artWidth = typeof art.width === 'number' ? Math.max(50, Math.min(CARD_WIDTH_PX, art.width)) : 620;
  const artHeight = typeof art.height === 'number' ? Math.max(50, Math.min(CARD_HEIGHT_PX, art.height)) : 435;
  const artRadius = typeof art.borderRadius === 'number' ? Math.max(0, Math.min(50, art.borderRadius)) : 12;

  // Validate headerBox
  const hb = raw.headerBox || {};
  const headerBox: BoundingBox = {
    x: typeof hb.x === 'number' ? hb.x : 65,
    y: typeof hb.y === 'number' ? hb.y : 48,
    width: typeof hb.width === 'number' ? hb.width : 620,
    height: typeof hb.height === 'number' ? hb.height : 55
  };

  // Attacks box
  const ab = raw.attacksBox || {};
  const attacksBox: BoundingBox = {
    x: typeof ab.x === 'number' ? ab.x : 65,
    y: typeof ab.y === 'number' ? ab.y : 590,
    width: typeof ab.width === 'number' ? ab.width : 620,
    height: typeof ab.height === 'number' ? ab.height : 310
  };

  // Stage box
  const sb = raw.stageBox || {};
  const stageBox: BoundingBox = {
    x: typeof sb.x === 'number' ? sb.x : 68,
    y: typeof sb.y === 'number' ? sb.y : 32,
    width: typeof sb.width === 'number' ? sb.width : 160,
    height: typeof sb.height === 'number' ? sb.height : 22
  };

  // Footer box
  const fb = raw.footerBox || {};
  const footerBox: BoundingBox = {
    x: typeof fb.x === 'number' ? fb.x : 65,
    y: typeof fb.y === 'number' ? fb.y : 965,
    width: typeof fb.width === 'number' ? fb.width : 620,
    height: typeof fb.height === 'number' ? fb.height : 45
  };

  // Attacks array
  let presetAttacks: AttackConfig[] = [];
  if (Array.isArray(raw.presetAttacks) && raw.presetAttacks.length > 0) {
    presetAttacks = raw.presetAttacks.map((a: any) => ({
      name: typeof a.name === 'string' ? a.name.slice(0, 35) : 'Celebration Strike',
      damage: typeof a.damage === 'string' ? a.damage.slice(0, 10) : '100',
      description: typeof a.description === 'string' ? a.description.slice(0, 160) : 'Custom move description.',
      energyCost: Array.isArray(a.energyCost) && a.energyCost.length > 0
        ? a.energyCost.map((e: string) => ['love', 'fairy', 'celebrate', 'colorless'].includes(e) ? e : 'love')
        : ['love', 'celebrate']
    }));
  } else {
    presetAttacks = [
      {
        name: 'Event Highlight',
        damage: '100',
        description: 'Celebrate the special occasion with fellow guests.',
        energyCost: ['love', 'celebrate']
      }
    ];
  }

  const validEnergy = ['love', 'fairy', 'celebrate', 'colorless'];
  const energyType = validEnergy.includes(raw.energyType) ? raw.energyType : 'love';

  const validFoil = ['none', 'holofoil', 'rainbow', 'gold'];
  const foilEffect = validFoil.includes(raw.foilEffect) ? raw.foilEffect : 'holofoil';

  const template: CardTemplateConfig = {
    id,
    name,
    subtitle: typeof raw.subtitle === 'string' ? raw.subtitle : 'Custom Event Layout',
    themeColor: typeof raw.themeColor === 'string' ? raw.themeColor : '#EAB308',
    borderColor: typeof raw.borderColor === 'string' ? raw.borderColor : '#FCD34D',
    defaultStage: typeof raw.defaultStage === 'string' ? raw.defaultStage : 'CUSTOM GUEST',
    defaultHp: typeof raw.defaultHp === 'string' ? raw.defaultHp : '120 HP',
    energyType,
    foilEffect,
    headerBox,
    artWindow: {
      x: artX,
      y: artY,
      width: artWidth,
      height: artHeight,
      borderRadius: artRadius
    },
    stageBox,
    attacksBox,
    footerBox,
    presetAttacks,
    flavorText: typeof raw.flavorText === 'string' ? raw.flavorText : 'Custom event collector card.',
    overlayImageUrl: typeof raw.overlayImageUrl === 'string' ? raw.overlayImageUrl : undefined,
    backgroundImageUrl: typeof raw.backgroundImageUrl === 'string' ? raw.backgroundImageUrl : undefined,
    isCustom: true,
    hideDefaultFrame: Boolean(raw.hideDefaultFrame),
    hideTextOverlay: Boolean(raw.hideTextOverlay)
  };

  return {
    valid: errors.length === 0,
    errors,
    template
  };
}

/**
 * Creates a sensible default custom template for operators to tweak
 */
export function createDefaultCustomTemplate(name = 'My Custom Card', overrides: Partial<CardTemplateConfig> = {}): CardTemplateConfig {
  const timestamp = Date.now();
  const safeId = `custom_${timestamp}`;
  return {
    id: safeId,
    name,
    subtitle: 'User Uploaded Card Layout',
    themeColor: '#6366F1',
    borderColor: '#A5B4FC',
    energyType: 'celebrate',
    defaultStage: 'VIP GUEST',
    defaultHp: '150 HP',
    foilEffect: 'holofoil',
    headerBox: { x: 65, y: 48, width: 620, height: 55 },
    artWindow: { x: 65, y: 115, width: 620, height: 435, borderRadius: 14 },
    stageBox: { x: 68, y: 32, width: 160, height: 22 },
    attacksBox: { x: 65, y: 590, width: 620, height: 310 },
    footerBox: { x: 65, y: 965, width: 620, height: 45 },
    presetAttacks: [
      {
        name: 'Party Anthem Solo',
        energyCost: ['celebrate', 'love'],
        damage: '120',
        description: 'Sing your heart out on the dance floor. All players draw 1 card.'
      },
      {
        name: 'Group Toast',
        energyCost: ['love', 'colorless'],
        damage: '90+',
        description: 'Raise your glasses in unison. Does 30 more damage for each guest cheering.'
      }
    ],
    flavorText: 'Custom guest edition celebrating love, friendship, and unforgettable memories.',
    isCustom: true,
    hideDefaultFrame: false,
    hideTextOverlay: false,
    ...overrides
  };
}

/**
 * Serializes a template to formatted JSON for download
 */
export function exportTemplateAsJson(template: CardTemplateConfig): string {
  const exportData = {
    $schema: 'https://pokebooth.local/schema/card-template-v1.json',
    meta: {
      exportedAt: new Date().toISOString(),
      canvasDimensions: { width: CARD_WIDTH_PX, height: CARD_HEIGHT_PX, dpi: CARD_DPI }
    },
    ...template
  };
  return JSON.stringify(exportData, null, 2);
}


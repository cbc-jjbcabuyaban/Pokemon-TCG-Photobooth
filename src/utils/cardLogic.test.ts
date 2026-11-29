/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateFitFontSize,
  generateCardFilename,
  calculate4x6PrintDimensions,
  calculateGangSheetLayout,
  calculatePhotoDrawTransform,
  calculateVideoDrawTransform,
  sanitizeGuestName,
  validateTemplateConfig,
  createDefaultCustomTemplate,
  nextCardNumber
} from './cardLogic';

test('nextCardNumber keeps the set total and padding', () => {
  assert.equal(nextCardNumber('001/150'), '002/150');
  assert.equal(nextCardNumber('041/200'), '042/200');
  assert.equal(nextCardNumber('099/120'), '100/120');
  assert.equal(nextCardNumber('9'), '10');
  assert.equal(nextCardNumber(' 07 / 30 '), '08/30');
  assert.equal(nextCardNumber('SV-12'), '001/150');
  assert.equal(nextCardNumber(''), '001/150');
});

test('calculateFitFontSize scales down long names', () => {
  const shortName = 'Ash';
  const longName = 'Maximilian Alexander Bartholomew III';
  const maxWidth = 300;

  const shortSize = calculateFitFontSize(shortName, maxWidth, 38, 18);
  const longSize = calculateFitFontSize(longName, maxWidth, 38, 18);

  assert.equal(shortSize, 38);
  assert.ok(longSize < shortSize, `Expected longSize (${longSize}) to be strictly less than shortSize (${shortSize})`);
  assert.ok(longSize >= 18, `Expected longSize (${longSize}) to be >= minFontSize 18`);
});

test('calculateFitFontSize supports custom measurement function', () => {
  const customMeasure = (size: number) => size * 10; // 38 -> 380, 20 -> 200
  const chosenSize = calculateFitFontSize('Test', 250, 38, 18, customMeasure);
  assert.equal(chosenSize, 25); // 25 * 10 = 250 <= 250
});

test('generateCardFilename formats timestamp and sanitizes guest name', () => {
  const testDate = new Date(2026, 10, 5, 14, 30, 45); // Nov 5, 2026 14:30:45
  const filename = generateCardFilename('Sarah & David (VIP!)', testDate);

  assert.equal(filename, '20261105_143045_Sarah_David_VIP_.png');
  assert.ok(!filename.includes('&'));
  assert.ok(!filename.includes('!'));
  assert.ok(!filename.includes(' '));
});

test('calculate4x6PrintDimensions produces accurate 300 DPI single card centering and cut marks', () => {
  const layout = calculate4x6PrintDimensions();

  assert.equal(layout.sheetWidth, 1200);
  assert.equal(layout.sheetHeight, 1800);
  // Real card size: 63 x 88 mm at 300 DPI
  assert.equal(layout.cardWidth, 744);
  assert.equal(layout.cardHeight, 1040);

  // Check card centering: (1200 - 744)/2 = 228, (1800 - 1040)/2 = 380
  assert.equal(layout.cardX, 228);
  assert.equal(layout.cardY, 380);

  // 8 cut marks (2 at each corner)
  assert.equal(layout.cutMarks.length, 8);
  // 4 corner punch guides
  assert.equal(layout.cornerPunchGuides.length, 4);
});

test('calculateGangSheetLayout produces valid 2-up placement on 4x6 landscape', () => {
  const layout = calculateGangSheetLayout('gang_2up');

  assert.equal(layout.sheetWidth, 1800);
  assert.equal(layout.sheetHeight, 1200);
  assert.equal(layout.slots.length, 2);

  // Both slots must fit within sheet boundaries
  for (const slot of layout.slots) {
    assert.ok(slot.x >= 0);
    assert.ok(slot.y >= 0);
    assert.ok(slot.x + slot.width <= layout.sheetWidth);
    assert.ok(slot.y + slot.height <= layout.sheetHeight);
    assert.equal(slot.width, 744);
    assert.equal(slot.height, 1040);
  }

  // Slot 1 must be to the right of Slot 0
  assert.ok(layout.slots[1].x > layout.slots[0].x + layout.slots[0].width);
});

test('calculatePhotoDrawTransform correctly centers and scales image into art window', () => {
  const artBox = { x: 50, y: 100, width: 600, height: 400 };
  const imgWidth = 1200;
  const imgHeight = 800; // Exact 3:2 aspect ratio
  const transform = { zoom: 1.0, panX: 0, panY: 0, rotation: 0 };

  const result = calculatePhotoDrawTransform(artBox, imgWidth, imgHeight, transform);

  // Base scale covers width (600/1200 = 0.5) and height (400/800 = 0.5)
  assert.equal(result.drawWidth, 600);
  assert.equal(result.drawHeight, 400);
  assert.equal(result.destX, 50);
  assert.equal(result.destY, 100);
});

test('sanitizeGuestName handles whitespace and truncation', () => {
  assert.equal(sanitizeGuestName('   Pikachu Master   '), 'Pikachu Master');
  const longStr = 'A'.repeat(60);
  assert.equal(sanitizeGuestName(longStr).length, 40);
});

test('calculateVideoDrawTransform calculates cover dimensions without black bars', () => {
  const artBox = { x: 65, y: 115, width: 620, height: 435 };
  // 16:9 1080p webcam feed: 1920x1080
  const transform = calculateVideoDrawTransform(artBox, 1920, 1080, true);

  assert.equal(transform.isMirror, true);
  // drawWidth and drawHeight must be >= artBox dimensions
  assert.ok(transform.drawWidth >= artBox.width);
  assert.ok(transform.drawHeight >= artBox.height);
  // Center alignment: destX should be centered relative to artBox
  assert.equal(transform.destX + transform.drawWidth / 2, artBox.x + artBox.width / 2);
  assert.equal(transform.destY + transform.drawHeight / 2, artBox.y + artBox.height / 2);
});

test('validateTemplateConfig sanitizes and validates custom template JSON', () => {
  const rawInput = {
    name: 'Gala Night Gold',
    artWindow: { x: 50, y: 120, width: 650, height: 450, borderRadius: 16 },
    themeColor: '#D97706',
    defaultStage: 'HONORED GUEST',
    presetAttacks: [
      { name: 'Red Carpet Pose', damage: '150', description: 'Smile for paparazzi', energyCost: ['celebrate'] }
    ]
  };

  const result = validateTemplateConfig(rawInput);
  assert.equal(result.valid, true);
  assert.ok(result.template);
  assert.equal(result.template.name, 'Gala Night Gold');
  assert.equal(result.template.isCustom, true);
  assert.equal(result.template.artWindow.width, 650);
  assert.equal(result.template.presetAttacks[0].name, 'Red Carpet Pose');
});

test('createDefaultCustomTemplate generates valid template with custom ID and attacks', () => {
  const custom = createDefaultCustomTemplate('Anniversary Special');
  assert.equal(custom.name, 'Anniversary Special');
  assert.ok(custom.id.startsWith('custom_'));
  assert.equal(custom.isCustom, true);
  assert.ok(custom.artWindow.width > 0);
  assert.ok(custom.presetAttacks.length >= 1);
});

test('virtual backgrounds catalog provides diverse pokemon and studio backgrounds', async () => {
  const { VIRTUAL_BACKGROUNDS, getVirtualBackground, DEFAULT_CHROMA_KEY_CONFIG } = await import('../config/virtualBackgrounds');

  assert.ok(VIRTUAL_BACKGROUNDS.length >= 8);
  const viridian = getVirtualBackground('viridian_forest');
  assert.equal(viridian.name, 'Viridian Forest');
  assert.equal(typeof viridian.render, 'function');

  const indigo = getVirtualBackground('indigo_plateau');
  assert.equal(indigo.name, 'Indigo Stadium');

  const galaxy = getVirtualBackground('celestial_galaxy');
  assert.equal(galaxy.name, 'Celestial Rare');

  // Fallback test
  const fallback = getVirtualBackground('nonexistent_id');
  assert.ok(fallback && fallback.id === 'viridian_forest');

  // Default Chroma Key config test
  assert.equal(DEFAULT_CHROMA_KEY_CONFIG.enabled, false);
  assert.equal(DEFAULT_CHROMA_KEY_CONFIG.mode, 'ai');
  assert.equal(DEFAULT_CHROMA_KEY_CONFIG.keyColor, '#00ff00');
  assert.ok(DEFAULT_CHROMA_KEY_CONFIG.similarity > 0);
  assert.ok(DEFAULT_CHROMA_KEY_CONFIG.smoothness > 0);
});




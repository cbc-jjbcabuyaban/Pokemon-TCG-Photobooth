/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type TemplateId = 'classic' | 'trainer' | 'gx_rare' | 'supporter' | 'vintage' | 'tag_team_gx' | 'basic_sv' | string;

export type PokemonEnergyType =
  | 'grass'
  | 'fire'
  | 'water'
  | 'lightning'
  | 'psychic'
  | 'fighting'
  | 'darkness'
  | 'metal'
  | 'colorless';

export interface BoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
  borderRadius?: number;
}

export interface AttackConfig {
  name: string;
  energyCost: Array<'love' | 'colorless' | 'fairy' | 'celebrate'>;
  damage: string;
  description: string;
}

export interface CardTemplateConfig {
  id: TemplateId;
  name: string;
  subtitle: string;
  themeColor: string;
  borderColor: string;
  headerBox: BoundingBox;
  artWindow: BoundingBox;
  stageBox: BoundingBox;
  attacksBox: BoundingBox;
  footerBox: BoundingBox;
  defaultStage: string;
  defaultHp: string;
  energyType: 'love' | 'colorless' | 'fairy' | 'celebrate';
  presetAttacks: AttackConfig[];
  flavorText?: string;
  foilEffect?: 'none' | 'holofoil' | 'rainbow' | 'gold';
  // Custom uploaded assets & configuration
  overlayImageUrl?: string; // Transparent PNG / SVG overlay drawn on top of the card
  backgroundImageUrl?: string; // Optional custom background card art
  isCustom?: boolean; // Flag to identify user-created templates
  hideDefaultFrame?: boolean; // When custom overlay has full border graphics
  hideTextOverlay?: boolean; // When uploaded graphic already has fixed text
  // Trainer-frame text layout (frames with their own artwork; see drawTrainerText)
  textStyle?: 'full_art' | 'panel'; // full_art: white outlined text over the photo; panel: dark text on a printed text panel
  nameAlign?: 'left' | 'center';
  footerLayout?: 'stack3' | 'stack2' | 'line'; // 3 lines, 2 lines, or one line (+ number in footerNumberBox)
  footerNumberBox?: BoundingBox;
  footerColor?: string;
  showCopyright?: boolean; // draw the couple/date copyright line on the bottom rim
  // Where an optional event logo sits (centre point, max width/height at 100% size), card px
  logoAnchor?: { cx: number; cy: number; width: number; maxHeight: number };
}

export interface PhotoTransform {
  zoom: number; // 0.5 to 3.0
  panX: number; // pixels relative to art window center
  panY: number;
  rotation: number; // in degrees (-180 to 180)
}

export type BackgroundRemovalMode = 'ai' | 'chroma' | 'difference' | 'off';
export type ChromaKeyMode = BackgroundRemovalMode;
export type CutoutQuality = 'ultra' | 'balanced' | 'fast';

export interface ChromaKeyConfig {
  enabled: boolean;
  mode: BackgroundRemovalMode; // 'ai' for true AI background removal, 'chroma' for green/blue key, 'difference' for room subtraction
  keyColor: string; // Hex color code (e.g. #00ff00 for greenscreen, #0044ff for bluescreen)
  similarity: number; // 0.05 to 0.85 (tolerance threshold / confidence threshold for AI)
  smoothness: number; // 0.01 to 0.40 (edge feathering)
  spillSuppression: number; // 0.0 to 1.0 (removes color spill)
  backgroundId: string; // Identifier of virtual background
  customBackgroundUrl?: string | null;
  hasCleanPlate?: boolean;
  aiStatus?: 'loading' | 'ready' | 'error' | 'idle';
  // Studio Quality Enhancements
  quality?: CutoutQuality; // 'ultra' (studio matting + light wrap + shadow), 'balanced', 'fast'
  lightWrap?: number; // 0.0 to 1.0 (ambient arena light wrap on subject edges)
  edgeDefringe?: number; // 0.0 to 1.0 (removes original background color halo from cutout edges)
  dropShadow?: boolean; // Anchors subject into arena with subtle soft drop shadow
}

export interface CardState {
  guestName: string;
  templateId: TemplateId;
  stage: string;
  hp: string;
  selectedAttackIndex: number;
  customAttackDamage: string;
  customAttackDescription?: string;
  flavorText: string;
  sequenceNumber: string; // e.g. "042/150"
  weddingDate: string; // e.g. "11.05.2026"
  coupleNames: string; // e.g. "Sarah & David"
  illusLine?: string; // card footer credit, e.g. "Illus. PokéBooth"
  footerDate?: string; // card footer date; empty = use weddingDate
  eventLogoUrl?: string | null; // optional event/couple logo placed right-middle on the card
  showEventLogo?: boolean; // default true when a logo is set
  eventLogoScale?: number; // 0.5 - 1.5, default 1
  eventLogoOffsetX?: number; // card px from the layout's logo spot; + = right
  eventLogoOffsetY?: number; // card px from the layout's logo spot; + = down
  photoUrl: string | null;
  photoFilename: string | null;
  photoTransform: PhotoTransform;
  showCornerGuides: boolean;
  printMode: 'single_4x6' | 'gang_2up' | 'gang_4up';
  isLiveViewActive: boolean;
  isMirrorMode: boolean;
  countdownSeconds: number | null;
  isFlashing: boolean;
  cameraDeviceId: string | null;
  partnerPokemonId?: number; // Official Pokédex ID for guest's partner Pokémon
  chromaKey?: ChromaKeyConfig;
  enablePackOpening?: boolean; // Allow guests to open a mystery booster pack for a random card layout on the 2nd screen
  boosterPackArtworkUrl?: string | null;
  cardBackArtworkUrl?: string | null;
  pokemonEnergyType?: PokemonEnergyType; // Selectable Energy Type & card hue for the Basic Pokémon (basic_sv) layout
}

export type PrintQueueStatus = 'waiting' | 'printed' | 'claimed' | 'failed';

export interface PrintQueueEntry {
  id: string;
  filename: string;
  guestName: string;
  sequenceNumber: string;
  imageUrl: string;
  copies: number;
  remaining: number;
  status: PrintQueueStatus;
  createdAt: number;
  printedAt?: number;
  claimedAt?: number;
  failedAt?: number;
  failureReason?: string;
}

export interface RenderedCardRecord {
  queueId?: string; // set when a sheet slot came from the print queue
  filename: string;
  filepath: string;
  url?: string;
  guestName: string;
  templateId: TemplateId;
  timestamp: number;
  dataUrl?: string;
  sequenceNumber?: string;
  isSecretRare?: boolean;
  quote?: string;
}

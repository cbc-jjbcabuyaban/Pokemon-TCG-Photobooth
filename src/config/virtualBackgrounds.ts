/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ChromaKeyConfig } from '../types/card';

export interface VirtualBackground {
  id: string;
  name: string;
  icon: string;
  category: 'pokemon' | 'nature' | 'studio' | 'custom';
  description: string;
  previewGradient: string;
  ambientColor?: string; // Rim light / light wrap tint color matching arena atmosphere
  render: (
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    customImg?: HTMLImageElement | null
  ) => void;
}

export const DEFAULT_CHROMA_KEY_CONFIG: ChromaKeyConfig = {
  enabled: false,
  mode: 'ai',
  keyColor: '#00ff00',
  similarity: 0.28,
  smoothness: 0.16,
  spillSuppression: 0.65,
  backgroundId: 'viridian_forest',
  customBackgroundUrl: null,
  hasCleanPlate: false,
  aiStatus: 'idle',
  quality: 'ultra',
  lightWrap: 0.35,
  edgeDefringe: 0.5,
  dropShadow: true
};

export const VIRTUAL_BACKGROUNDS: VirtualBackground[] = [
  {
    id: 'viridian_forest',
    name: 'Viridian Forest',
    icon: '🌿',
    category: 'pokemon',
    description: 'Enchanted woodland with sunbeams and lush canopy',
    previewGradient: 'linear-gradient(135deg, #092212 0%, #16532b 50%, #3a8e48 100%)',
    render: (ctx, width, height) => {
      // Base forest gradient
      const bg = ctx.createLinearGradient(0, 0, 0, height);
      bg.addColorStop(0, '#0a2312');
      bg.addColorStop(0.4, '#134e2a');
      bg.addColorStop(0.8, '#1f6e3c');
      bg.addColorStop(1, '#0e381d');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, width, height);

      // Slanted sunbeam light rays
      ctx.save();
      const beamGrad = ctx.createLinearGradient(width * 0.8, 0, width * 0.2, height);
      beamGrad.addColorStop(0, 'rgba(254, 240, 138, 0.35)');
      beamGrad.addColorStop(0.3, 'rgba(254, 240, 138, 0.18)');
      beamGrad.addColorStop(0.7, 'rgba(254, 240, 138, 0.05)');
      beamGrad.addColorStop(1, 'transparent');
      ctx.fillStyle = beamGrad;

      // Draw 3 volumetric sunbeams
      ctx.beginPath();
      ctx.moveTo(width * 0.55, 0);
      ctx.lineTo(width * 0.85, 0);
      ctx.lineTo(width * 0.45, height);
      ctx.lineTo(width * 0.1, height);
      ctx.closePath();
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(width * 0.25, 0);
      ctx.lineTo(width * 0.45, 0);
      ctx.lineTo(width * 0.15, height);
      ctx.lineTo(0, height);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // Distant misty tree silhouettes
      ctx.fillStyle = 'rgba(10, 35, 18, 0.45)';
      for (let i = 0; i < 7; i++) {
        const tx = (width / 6) * i;
        const tw = width * 0.2;
        ctx.beginPath();
        ctx.arc(tx, height * 0.45, tw, 0, Math.PI * 2);
        ctx.fill();
      }

      // Soft organic forest floor ambient ground
      const groundGrad = ctx.createLinearGradient(0, height - 60, 0, height);
      groundGrad.addColorStop(0, 'rgba(10, 35, 18, 0)');
      groundGrad.addColorStop(1, 'rgba(10, 35, 18, 0.45)');
      ctx.fillStyle = groundGrad;
      ctx.fillRect(0, height - 60, width, 60);

      // Golden spore sparkles
      ctx.fillStyle = 'rgba(254, 240, 138, 0.7)';
      const seedPoints = [
        [0.18, 0.25, 3],
        [0.35, 0.4, 4],
        [0.6, 0.2, 5],
        [0.78, 0.5, 3],
        [0.45, 0.65, 3.5],
        [0.82, 0.75, 4]
      ];
      seedPoints.forEach(([px, py, r]) => {
        ctx.beginPath();
        ctx.arc(width * px, height * py, r, 0, Math.PI * 2);
        ctx.fill();
      });
    }
  },
  {
    id: 'indigo_plateau',
    name: 'Indigo Stadium',
    icon: '⚡',
    category: 'pokemon',
    description: 'Championship Pokémon League battle arena',
    previewGradient: 'linear-gradient(135deg, #090d1e 0%, #1e1b4b 50%, #2563eb 100%)',
    render: (ctx, width, height) => {
      // Midnight arena gradient
      const bg = ctx.createLinearGradient(0, 0, 0, height);
      bg.addColorStop(0, '#060814');
      bg.addColorStop(0.6, '#0f172a');
      bg.addColorStop(1, '#1e293b');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, width, height);

      // Towering stadium spotlights
      ctx.save();
      const leftLight = ctx.createRadialGradient(width * 0.15, height * 0.1, 10, width * 0.4, height * 0.6, width * 0.7);
      leftLight.addColorStop(0, 'rgba(255, 255, 255, 0.6)');
      leftLight.addColorStop(0.2, 'rgba(56, 189, 248, 0.35)');
      leftLight.addColorStop(0.6, 'rgba(56, 189, 248, 0.08)');
      leftLight.addColorStop(1, 'transparent');
      ctx.fillStyle = leftLight;
      ctx.fillRect(0, 0, width, height);

      const rightLight = ctx.createRadialGradient(width * 0.85, height * 0.1, 10, width * 0.6, height * 0.6, width * 0.7);
      rightLight.addColorStop(0, 'rgba(255, 255, 255, 0.6)');
      rightLight.addColorStop(0.2, 'rgba(250, 204, 21, 0.35)');
      rightLight.addColorStop(0.6, 'rgba(250, 204, 21, 0.08)');
      rightLight.addColorStop(1, 'transparent');
      ctx.fillStyle = rightLight;
      ctx.fillRect(0, 0, width, height);
      ctx.restore();

      // Electric spark arcs
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      ctx.shadowColor = '#38bdf8';
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.moveTo(width * 0.05, height * 0.3);
      ctx.lineTo(width * 0.15, height * 0.32);
      ctx.lineTo(width * 0.12, height * 0.36);
      ctx.lineTo(width * 0.22, height * 0.38);
      ctx.stroke();

      ctx.strokeStyle = '#facc15';
      ctx.shadowColor = '#facc15';
      ctx.beginPath();
      ctx.moveTo(width * 0.95, height * 0.35);
      ctx.lineTo(width * 0.85, height * 0.37);
      ctx.lineTo(width * 0.88, height * 0.41);
      ctx.lineTo(width * 0.78, height * 0.43);
      ctx.stroke();
      ctx.shadowBlur = 0;

      // Arena battle floor line
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.4)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(width * 0.5, height * 0.88, width * 0.48, height * 0.2, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
  },
  {
    id: 'cerulean_bay',
    name: 'Cerulean Bay',
    icon: '🌊',
    category: 'pokemon',
    description: 'Sunlit crystal ocean depths with coral reefs',
    previewGradient: 'linear-gradient(135deg, #042f2e 0%, #0369a1 50%, #38bdf8 100%)',
    render: (ctx, width, height) => {
      // Azure ocean gradient
      const bg = ctx.createLinearGradient(0, 0, 0, height);
      bg.addColorStop(0, '#0284c7');
      bg.addColorStop(0.5, '#0369a1');
      bg.addColorStop(1, '#082f49');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, width, height);

      // Surface water caustics
      ctx.save();
      const caustic = ctx.createLinearGradient(0, 0, width, height * 0.4);
      caustic.addColorStop(0, 'rgba(255, 255, 255, 0.25)');
      caustic.addColorStop(0.5, 'rgba(125, 211, 252, 0.15)');
      caustic.addColorStop(1, 'transparent');
      ctx.fillStyle = caustic;
      ctx.fillRect(0, 0, width, height * 0.5);

      // Bubbles
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.6)';
      ctx.lineWidth = 1.5;
      const bubbles = [
        [0.15, 0.65, 8],
        [0.18, 0.58, 5],
        [0.22, 0.72, 11],
        [0.82, 0.45, 9],
        [0.85, 0.38, 6],
        [0.76, 0.6, 12],
        [0.5, 0.8, 7]
      ];
      bubbles.forEach(([bx, by, br]) => {
        ctx.beginPath();
        ctx.arc(width * bx, height * by, br, 0, Math.PI * 2);
        ctx.stroke();
        // Bubble highlight
        ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
        ctx.beginPath();
        ctx.arc(width * bx - br * 0.3, height * by - br * 0.3, br * 0.25, 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.restore();

      // Deep coral reef silhouettes
      ctx.fillStyle = '#041c2c';
      ctx.beginPath();
      ctx.arc(width * 0.08, height, width * 0.18, 0, Math.PI * 2);
      ctx.arc(width * 0.92, height, width * 0.2, 0, Math.PI * 2);
      ctx.fill();
    }
  },
  {
    id: 'cinnabar_magma',
    name: 'Cinnabar Volcano',
    icon: '🌋',
    category: 'pokemon',
    description: 'Molten magma cavern with heat embers',
    previewGradient: 'linear-gradient(135deg, #1c0a00 0%, #7f1d1d 50%, #f97316 100%)',
    render: (ctx, width, height) => {
      // Volcanic dark core
      const bg = ctx.createLinearGradient(0, 0, 0, height);
      bg.addColorStop(0, '#1c0a0a');
      bg.addColorStop(0.5, '#450a0a');
      bg.addColorStop(1, '#7f1d1d');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, width, height);

      // Bottom molten magma glow
      const lavaGlow = ctx.createRadialGradient(width * 0.5, height, 20, width * 0.5, height * 0.9, width * 0.7);
      lavaGlow.addColorStop(0, '#ffedd5');
      lavaGlow.addColorStop(0.2, '#f97316');
      lavaGlow.addColorStop(0.6, '#dc2626');
      lavaGlow.addColorStop(1, 'transparent');
      ctx.fillStyle = lavaGlow;
      ctx.fillRect(0, 0, width, height);

      // Floating heat embers
      ctx.fillStyle = '#fdba74';
      ctx.shadowColor = '#f97316';
      ctx.shadowBlur = 8;
      const embers = [
        [0.2, 0.6, 4],
        [0.35, 0.45, 3],
        [0.55, 0.35, 5],
        [0.75, 0.5, 3.5],
        [0.85, 0.7, 4.5],
        [0.45, 0.75, 5]
      ];
      embers.forEach(([ex, ey, er]) => {
        ctx.beginPath();
        ctx.arc(width * ex, height * ey, er, 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.shadowBlur = 0;

      // Jagged obsidian cavern rocks
      ctx.fillStyle = '#0f0404';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(width * 0.25, 0);
      ctx.lineTo(width * 0.12, height * 0.28);
      ctx.lineTo(0, height * 0.35);
      ctx.closePath();
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(width, 0);
      ctx.lineTo(width * 0.78, 0);
      ctx.lineTo(width * 0.88, height * 0.3);
      ctx.lineTo(width, height * 0.38);
      ctx.closePath();
      ctx.fill();
    }
  },
  {
    id: 'celestial_galaxy',
    name: 'Celestial Rare',
    icon: '✨',
    category: 'pokemon',
    description: 'Secret rare cosmic foil space with nebula starbursts',
    previewGradient: 'linear-gradient(135deg, #0f051d 0%, #3b0764 50%, #ec4899 100%)',
    render: (ctx, width, height) => {
      // Cosmic space gradient
      const bg = ctx.createLinearGradient(0, 0, width, height);
      bg.addColorStop(0, '#0b0416');
      bg.addColorStop(0.4, '#1e0836');
      bg.addColorStop(0.8, '#3b0764');
      bg.addColorStop(1, '#090214');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, width, height);

      // Radiant spiral nebula core
      const nebula = ctx.createRadialGradient(width * 0.5, height * 0.45, 10, width * 0.5, height * 0.45, width * 0.6);
      nebula.addColorStop(0, 'rgba(236, 72, 153, 0.4)');
      nebula.addColorStop(0.4, 'rgba(139, 92, 246, 0.3)');
      nebula.addColorStop(0.7, 'rgba(56, 189, 248, 0.15)');
      nebula.addColorStop(1, 'transparent');
      ctx.fillStyle = nebula;
      ctx.fillRect(0, 0, width, height);

      // Starry field
      ctx.fillStyle = '#ffffff';
      const stars = [
        [0.1, 0.15, 1.5],
        [0.2, 0.35, 2],
        [0.3, 0.1, 1],
        [0.4, 0.25, 2.5],
        [0.6, 0.15, 1.8],
        [0.75, 0.22, 2.2],
        [0.88, 0.12, 1.2],
        [0.15, 0.75, 2],
        [0.25, 0.85, 1.5],
        [0.7, 0.78, 2],
        [0.85, 0.68, 1.8],
        [0.92, 0.85, 2.5]
      ];
      stars.forEach(([sx, sy, sr]) => {
        ctx.beginPath();
        ctx.arc(width * sx, height * sy, sr, 0, Math.PI * 2);
        ctx.fill();
      });

      // Shimmering 4-point diamond sparkles
      const drawSparkle = (cx: number, cy: number, size: number, color: string) => {
        ctx.save();
        ctx.fillStyle = color;
        ctx.shadowColor = color;
        ctx.shadowBlur = 8;
        ctx.beginPath();
        ctx.moveTo(cx, cy - size);
        ctx.quadraticCurveTo(cx, cy, cx + size, cy);
        ctx.quadraticCurveTo(cx, cy, cx, cy + size);
        ctx.quadraticCurveTo(cx, cy, cx - size, cy);
        ctx.quadraticCurveTo(cx, cy, cx, cy - size);
        ctx.fill();
        ctx.restore();
      };

      drawSparkle(width * 0.22, height * 0.28, 12, '#fde047');
      drawSparkle(width * 0.82, height * 0.32, 14, '#38bdf8');
      drawSparkle(width * 0.68, height * 0.65, 10, '#f472b6');
    }
  },
  {
    id: 'ecruteak_sakura',
    name: 'Ecruteak Sunset',
    icon: '🌸',
    category: 'nature',
    description: 'Golden hour sunset with cherry blossom canopy',
    previewGradient: 'linear-gradient(135deg, #4a044e 0%, #be185d 40%, #fb923c 80%, #fef08a 100%)',
    render: (ctx, width, height) => {
      // Golden hour sunset sky
      const sky = ctx.createLinearGradient(0, 0, 0, height);
      sky.addColorStop(0, '#4a044e');
      sky.addColorStop(0.35, '#be185d');
      sky.addColorStop(0.7, '#f97316');
      sky.addColorStop(1, '#fde047');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, width, height);

      // Giant sunset sun
      ctx.save();
      const sun = ctx.createRadialGradient(width * 0.5, height * 0.65, 20, width * 0.5, height * 0.65, width * 0.4);
      sun.addColorStop(0, 'rgba(255, 255, 255, 0.9)');
      sun.addColorStop(0.3, 'rgba(254, 240, 138, 0.6)');
      sun.addColorStop(0.7, 'rgba(249, 115, 22, 0.2)');
      sun.addColorStop(1, 'transparent');
      ctx.fillStyle = sun;
      ctx.beginPath();
      ctx.arc(width * 0.5, height * 0.65, width * 0.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Mountain ridge silhouettes
      ctx.fillStyle = 'rgba(74, 4, 78, 0.85)';
      ctx.beginPath();
      ctx.moveTo(0, height);
      ctx.lineTo(0, height * 0.72);
      ctx.lineTo(width * 0.28, height * 0.58);
      ctx.lineTo(width * 0.5, height * 0.68);
      ctx.lineTo(width * 0.78, height * 0.54);
      ctx.lineTo(width, height * 0.66);
      ctx.lineTo(width, height);
      ctx.closePath();
      ctx.fill();

      // Pagoda silhouette on hill
      ctx.fillStyle = '#240227';
      const px = width * 0.82;
      const py = height * 0.54;
      ctx.fillRect(px - 14, py - 30, 28, 30);
      ctx.fillRect(px - 22, py - 24, 44, 4);
      ctx.fillRect(px - 18, py - 34, 36, 4);
      ctx.fillRect(px - 2, py - 46, 4, 12);

      // Cherry blossom tree branch silhouette framing top left
      ctx.strokeStyle = '#240227';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(0, height * 0.05);
      ctx.quadraticCurveTo(width * 0.15, height * 0.15, width * 0.35, height * 0.1);
      ctx.stroke();

      // Pink sakura petal clusters
      ctx.fillStyle = '#f472b6';
      const petals = [
        [0.12, 0.12, 6],
        [0.18, 0.16, 7],
        [0.25, 0.11, 8],
        [0.32, 0.14, 6],
        [0.38, 0.09, 7],
        [0.15, 0.28, 5],
        [0.24, 0.32, 6],
        [0.35, 0.24, 5]
      ];
      petals.forEach(([kx, ky, kr]) => {
        ctx.beginPath();
        ctx.arc(width * kx, height * ky, kr, 0, Math.PI * 2);
        ctx.fill();
      });
    }
  },
  {
    id: 'saffron_neon',
    name: 'Saffron Cyber Gym',
    icon: '🏙️',
    category: 'pokemon',
    description: 'Retro 80s synthwave cyber gym with neon grid',
    previewGradient: 'linear-gradient(135deg, #090314 0%, #1e0933 50%, #06b6d4 100%)',
    render: (ctx, width, height) => {
      // Twilight sky
      const sky = ctx.createLinearGradient(0, 0, 0, height * 0.6);
      sky.addColorStop(0, '#090314');
      sky.addColorStop(0.6, '#1e0933');
      sky.addColorStop(1, '#4c0519');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, width, height * 0.6);

      // Giant neon horizon sun with horizontal stripes
      ctx.save();
      const sunY = height * 0.52;
      const sunR = width * 0.25;
      const sunGrad = ctx.createLinearGradient(0, sunY - sunR, 0, sunY + sunR);
      sunGrad.addColorStop(0, '#fbbf24');
      sunGrad.addColorStop(0.6, '#f43f5e');
      sunGrad.addColorStop(1, '#9333ea');
      ctx.fillStyle = sunGrad;
      ctx.beginPath();
      ctx.arc(width * 0.5, sunY, sunR, Math.PI, 0, false);
      ctx.fill();

      // Sun stripes
      ctx.fillStyle = '#1e0933';
      for (let y = sunY - sunR * 0.4; y < sunY; y += 8) {
        ctx.fillRect(width * 0.5 - sunR, y, sunR * 2, 3);
      }
      ctx.restore();

      // 3D Perspective Cyber Grid Floor
      const floorGrad = ctx.createLinearGradient(0, height * 0.6, 0, height);
      floorGrad.addColorStop(0, '#05030a');
      floorGrad.addColorStop(1, '#0e051c');
      ctx.fillStyle = floorGrad;
      ctx.fillRect(0, height * 0.6, width, height * 0.4);

      // Perspective grid lines
      ctx.strokeStyle = '#06b6d4';
      ctx.lineWidth = 1.5;
      ctx.shadowColor = '#06b6d4';
      ctx.shadowBlur = 6;

      const horizon = height * 0.6;
      const vanishX = width * 0.5;

      // Vertical perspective fan lines
      for (let x = -width * 0.5; x <= width * 1.5; x += width * 0.15) {
        ctx.beginPath();
        ctx.moveTo(vanishX, horizon);
        ctx.lineTo(x, height);
        ctx.stroke();
      }

      // Horizontal expanding grid lines
      for (let i = 1; i <= 6; i++) {
        const y = horizon + Math.pow(i / 6, 2) * (height - horizon);
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
      }
      ctx.shadowBlur = 0;
    }
  },
  {
    id: 'pallet_town',
    name: 'Pallet Town Meadow',
    icon: '🏡',
    category: 'nature',
    description: 'Anime style rolling green hills and puffy clouds',
    previewGradient: 'linear-gradient(135deg, #0284c7 0%, #38bdf8 50%, #22c55e 100%)',
    render: (ctx, width, height) => {
      // Sunny anime blue sky
      const sky = ctx.createLinearGradient(0, 0, 0, height * 0.65);
      sky.addColorStop(0, '#0284c7');
      sky.addColorStop(0.7, '#7dd3fc');
      sky.addColorStop(1, '#e0f2fe');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, width, height);

      // Fluffy white clouds
      ctx.fillStyle = '#ffffff';
      const drawCloud = (cx: number, cy: number, scale: number) => {
        ctx.beginPath();
        ctx.arc(cx, cy, 25 * scale, 0, Math.PI * 2);
        ctx.arc(cx + 25 * scale, cy - 8 * scale, 22 * scale, 0, Math.PI * 2);
        ctx.arc(cx + 50 * scale, cy, 24 * scale, 0, Math.PI * 2);
        ctx.arc(cx + 25 * scale, cy + 10 * scale, 20 * scale, 0, Math.PI * 2);
        ctx.fill();
      };
      drawCloud(width * 0.25, height * 0.22, 1.2);
      drawCloud(width * 0.78, height * 0.18, 1.0);

      // Rolling green hills
      ctx.fillStyle = '#16a34a';
      ctx.beginPath();
      ctx.ellipse(width * 0.2, height * 0.75, width * 0.45, height * 0.25, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#22c55e';
      ctx.beginPath();
      ctx.ellipse(width * 0.8, height * 0.8, width * 0.5, height * 0.28, 0, 0, Math.PI * 2);
      ctx.fill();

      // Foreground lush meadow
      ctx.fillStyle = '#15803d';
      ctx.beginPath();
      ctx.ellipse(width * 0.5, height * 0.98, width * 0.6, height * 0.25, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  },
  {
    id: 'studio_green',
    name: 'Studio Green',
    icon: '🟩',
    category: 'studio',
    description: 'Vibrant pure chroma key screen for OBS and test broadcast',
    previewGradient: '#00e600',
    render: (ctx, width, height) => {
      ctx.fillStyle = '#00e600';
      ctx.fillRect(0, 0, width, height);
      // Subtle studio vignette
      const vig = ctx.createRadialGradient(width * 0.5, height * 0.5, width * 0.25, width * 0.5, height * 0.5, width * 0.75);
      vig.addColorStop(0, 'rgba(0, 255, 0, 0.1)');
      vig.addColorStop(1, 'rgba(0, 180, 0, 0.3)');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, width, height);
    }
  },
  {
    id: 'studio_black',
    name: 'Studio Dark',
    icon: '⬛',
    category: 'studio',
    description: 'Clean luxury dark portrait studio backdrop',
    previewGradient: 'radial-gradient(circle, #27272a 0%, #09090b 100%)',
    render: (ctx, width, height) => {
      const grad = ctx.createRadialGradient(width * 0.5, height * 0.4, 30, width * 0.5, height * 0.4, width * 0.65);
      grad.addColorStop(0, '#27272a');
      grad.addColorStop(0.5, '#18181b');
      grad.addColorStop(1, '#09090b');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);
    }
  },
  {
    id: 'custom',
    name: 'Custom Image',
    icon: '🖼️',
    category: 'custom',
    description: 'Upload your own custom image or venue background',
    previewGradient: 'linear-gradient(135deg, #374151 0%, #1f2937 100%)',
    render: (ctx, width, height, customImg) => {
      if (customImg && customImg.complete && customImg.naturalWidth > 0) {
        // Draw image cover-scaled
        const iW = customImg.naturalWidth;
        const iH = customImg.naturalHeight;
        const scale = Math.max(width / iW, height / iH);
        const dW = iW * scale;
        const dH = iH * scale;
        const dX = (width - dW) / 2;
        const dY = (height - dH) / 2;
        ctx.drawImage(customImg, dX, dY, dW, dH);
      } else {
        // Fallback neutral backdrop
        const grad = ctx.createLinearGradient(0, 0, width, height);
        grad.addColorStop(0, '#1e293b');
        grad.addColorStop(1, '#0f172a');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, width, height);

        ctx.fillStyle = '#94a3b8';
        ctx.font = '14px monospace';
        ctx.textAlign = 'center';
        ctx.fillText('📁 Custom background (Upload an image in controls)', width / 2, height / 2);
      }
    }
  }
];

export function getVirtualBackground(id: string): VirtualBackground {
  return (
    VIRTUAL_BACKGROUNDS.find((b) => b.id === id) ||
    VIRTUAL_BACKGROUNDS[0]
  );
}

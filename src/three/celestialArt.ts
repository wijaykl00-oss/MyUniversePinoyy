import * as THREE from 'three';

/**
 * High-detail artistic cosmic illustrations rendered to crisp transparent CanvasTextures.
 * ZERO Unicode box emojis — pure custom glowing vector artwork with interior constellation stars.
 */

function drawStarNode(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  color: string,
): void {
  const g = ctx.createRadialGradient(x, y, 0, x, y, radius * 3.2);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.28, color);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, radius * 3.2, 0, Math.PI * 2);
  ctx.fill();

  // Delicate 4-point starlight cross flare
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = Math.max(1, radius * 0.35);
  ctx.beginPath();
  ctx.moveTo(x - radius * 2.1, y);
  ctx.lineTo(x + radius * 2.1, y);
  ctx.moveTo(x, y - radius * 2.1);
  ctx.lineTo(x, y + radius * 2.1);
  ctx.stroke();
}

/**
 * Artistic Cosmic LEO (Leaping Lion facing right, golden-pink glowing mane, interior constellation + thin vector Leo symbol).
 */
export function createLeoArtTexture(size = 512): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const s = size / 512;

  ctx.clearRect(0, 0, size, size);
  ctx.save();
  ctx.scale(s, s);

  // Soft warm gold-pink aura behind lion
  const aura = ctx.createRadialGradient(275, 250, 20, 275, 250, 210);
  aura.addColorStop(0, 'rgba(255, 190, 128, 0.28)');
  aura.addColorStop(0.55, 'rgba(255, 118, 186, 0.14)');
  aura.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = aura;
  ctx.fillRect(0, 0, 512, 512);

  // Sculpted leaping Lion body silhouette (facing right)
  const bodyGrad = ctx.createLinearGradient(80, 360, 440, 140);
  bodyGrad.addColorStop(0, 'rgba(255, 150, 195, 0.22)');
  bodyGrad.addColorStop(0.5, 'rgba(255, 200, 140, 0.34)');
  bodyGrad.addColorStop(1, 'rgba(255, 232, 188, 0.42)');

  ctx.beginPath();
  // Hind leg & back arch
  ctx.moveTo(118, 396);
  ctx.quadraticCurveTo(136, 330, 165, 286);
  ctx.quadraticCurveTo(192, 238, 252, 212);
  // Flowing mane crest
  ctx.quadraticCurveTo(295, 142, 355, 152);
  // Lion head & snout
  ctx.quadraticCurveTo(394, 158, 412, 186);
  ctx.quadraticCurveTo(426, 204, 414, 222);
  ctx.quadraticCurveTo(395, 235, 372, 232);
  // Front leaping paw (upper)
  ctx.quadraticCurveTo(418, 252, 444, 276);
  ctx.quadraticCurveTo(452, 290, 434, 294);
  ctx.quadraticCurveTo(396, 288, 354, 274);
  // Front lower paw
  ctx.quadraticCurveTo(390, 304, 408, 330);
  ctx.quadraticCurveTo(410, 344, 392, 342);
  ctx.quadraticCurveTo(348, 326, 312, 300);
  // Belly & hind paw
  ctx.quadraticCurveTo(246, 314, 196, 332);
  ctx.quadraticCurveTo(168, 376, 144, 408);
  ctx.quadraticCurveTo(124, 414, 118, 396);
  ctx.closePath();

  ctx.fillStyle = bodyGrad;
  ctx.fill();
  ctx.shadowColor = '#ffb478';
  ctx.shadowBlur = 18;
  ctx.strokeStyle = 'rgba(255, 226, 176, 0.92)';
  ctx.lineWidth = 3.2;
  ctx.stroke();

  // Flowing curved tail with glowing tuft
  ctx.beginPath();
  ctx.moveTo(164, 288);
  ctx.bezierCurveTo(106, 274, 72, 220, 96, 174);
  ctx.strokeStyle = 'rgba(255, 196, 156, 0.85)';
  ctx.lineWidth = 3;
  ctx.stroke();

  // Radiant golden-pink mane flame strokes
  ctx.strokeStyle = 'rgba(255, 214, 154, 0.72)';
  ctx.lineWidth = 2.2;
  for (let i = 0; i < 9; i++) {
    const a = -1.9 + i * 0.34;
    const x0 = 335 + Math.cos(a) * 24;
    const y0 = 205 + Math.sin(a) * 24;
    const x1 = 335 + Math.cos(a - 0.25) * 66;
    const y1 = 205 + Math.sin(a - 0.25) * 66;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo((x0 + x1) * 0.5 - 10, (y0 + y1) * 0.5 - 12, x1, y1);
    ctx.stroke();
  }

  // Interior Leo constellation lines & bright star nodes
  const stars: Array<[number, number]> = [
    [138, 372], [186, 302], [238, 258], [296, 242],
    [338, 206], [374, 192], [356, 168], [322, 172],
    [388, 272], [362, 314], [96, 176],
  ];
  const edges: Array<[number, number]> = [
    [0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7], [7, 4], [3, 8], [3, 9], [1, 10],
  ];
  ctx.shadowBlur = 10;
  ctx.strokeStyle = 'rgba(255, 232, 196, 0.82)';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  for (const [a, b] of edges) {
    ctx.moveTo(stars[a][0], stars[a][1]);
    ctx.lineTo(stars[b][0], stars[b][1]);
  }
  ctx.stroke();
  for (const [x, y] of stars) {
    drawStarNode(ctx, x, y, 4.2, '#ffd08e');
  }

  // Thin glowing neon vector Leo symbol (pure vector bezier, no emoji box!)
  ctx.shadowColor = '#ff9ed2';
  ctx.shadowBlur = 14;
  ctx.strokeStyle = '#ffe8d4';
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.arc(248, 368, 12, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(258, 360);
  ctx.bezierCurveTo(264, 330, 294, 330, 288, 366);
  ctx.bezierCurveTo(284, 386, 300, 394, 308, 382);
  ctx.stroke();

  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Artistic Cosmic PISCES (Two twin cosmic fish swimming in opposite circular flow, cyan-blue & pink-violet glow + interior stars).
 */
export function createPiscesArtTexture(size = 512): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const s = size / 512;

  ctx.clearRect(0, 0, size, size);
  ctx.save();
  ctx.scale(s, s);

  // Soft cyan-pink ambient aura
  const aura = ctx.createRadialGradient(256, 256, 20, 256, 256, 220);
  aura.addColorStop(0, 'rgba(110, 232, 255, 0.24)');
  aura.addColorStop(0.55, 'rgba(220, 120, 240, 0.14)');
  aura.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = aura;
  ctx.fillRect(0, 0, 512, 512);

  const drawCosmicFish = (cx: number, cy: number, rot: number, flipY: number) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rot);
    ctx.scale(1, flipY);

    const fGrad = ctx.createLinearGradient(-130, 0, 130, 0);
    fGrad.addColorStop(0, 'rgba(240, 124, 224, 0.34)');
    fGrad.addColorStop(0.5, 'rgba(112, 226, 255, 0.38)');
    fGrad.addColorStop(1, 'rgba(210, 248, 255, 0.44)');

    // Sleek curved koi/cosmic fish body
    ctx.beginPath();
    ctx.moveTo(118, 0);
    ctx.bezierCurveTo(70, -54, -28, -56, -92, -12);
    // Flowing forked tail fin
    ctx.lineTo(-144, -46);
    ctx.quadraticCurveTo(-124, -6, -112, 0);
    ctx.quadraticCurveTo(-124, 6, -144, 46);
    ctx.lineTo(-92, 12);
    ctx.bezierCurveTo(-28, 56, 70, 54, 118, 0);
    ctx.closePath();

    ctx.fillStyle = fGrad;
    ctx.fill();
    ctx.shadowColor = '#66ecff';
    ctx.shadowBlur = 16;
    ctx.strokeStyle = 'rgba(182, 244, 255, 0.94)';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Flowing side & dorsal fins
    ctx.beginPath();
    ctx.moveTo(28, -32);
    ctx.quadraticCurveTo(-8, -74, -48, -56);
    ctx.quadraticCurveTo(-24, -36, -10, -28);
    ctx.moveTo(22, 28);
    ctx.quadraticCurveTo(-4, 64, -36, 48);
    ctx.strokeStyle = 'rgba(255, 168, 238, 0.85)';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // Interior constellation lines & star nodes
    const fStars: Array<[number, number]> = [
      [82, -2], [32, -12], [-18, -6], [-66, 2], [-116, -24], [-116, 24], [14, 16],
    ];
    ctx.shadowBlur = 8;
    ctx.strokeStyle = 'rgba(218, 250, 255, 0.82)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(fStars[0][0], fStars[0][1]);
    ctx.lineTo(fStars[1][0], fStars[1][1]);
    ctx.lineTo(fStars[2][0], fStars[2][1]);
    ctx.lineTo(fStars[3][0], fStars[3][1]);
    ctx.lineTo(fStars[4][0], fStars[4][1]);
    ctx.moveTo(fStars[3][0], fStars[3][1]);
    ctx.lineTo(fStars[5][0], fStars[5][1]);
    ctx.moveTo(fStars[1][0], fStars[1][1]);
    ctx.lineTo(fStars[6][0], fStars[6][1]);
    ctx.stroke();
    for (const [x, y] of fStars) {
      drawStarNode(ctx, x, y, 3.6, '#7af0ff');
    }

    ctx.restore();
  };

  // Top fish swimming left-upward, bottom fish swimming right-downward (yin-yang cosmic flow)
  drawCosmicFish(228, 168, -0.45, 1);
  drawCosmicFish(284, 344, 2.68, -1);

  // Flowing starlight ribbon linking the two fish
  ctx.strokeStyle = 'rgba(255, 178, 236, 0.55)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(256, 256, 118, 0.3, Math.PI - 0.3);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(256, 256, 118, Math.PI + 0.3, Math.PI * 2 - 0.3);
  ctx.stroke();

  // Thin glowing neon vector Pisces symbol in center (pure bezier lines, zero emoji box!)
  ctx.shadowColor = '#6ef0ff';
  ctx.shadowBlur = 14;
  ctx.strokeStyle = '#d8faff';
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.moveTo(240, 232);
  ctx.quadraticCurveTo(254, 256, 240, 280);
  ctx.moveTo(272, 232);
  ctx.quadraticCurveTo(258, 256, 272, 280);
  ctx.moveTo(234, 256);
  ctx.lineTo(278, 256);
  ctx.stroke();

  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Artistic Cosmic LOVE Heart (Ethereal pink-rose glowing heart with swirling interior stardust filigree).
 */
export function createZodiacHeartArtTexture(size = 512): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const s = size / 512;

  ctx.clearRect(0, 0, size, size);
  ctx.save();
  ctx.scale(s, s);

  const glow = ctx.createRadialGradient(256, 250, 18, 256, 250, 220);
  glow.addColorStop(0, 'rgba(255, 182, 224, 0.45)');
  glow.addColorStop(0.5, 'rgba(255, 76, 168, 0.22)');
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 512, 512);

  const traceHeart = (scale: number) => {
    ctx.beginPath();
    for (let i = 0; i <= 96; i++) {
      const t = (i / 96) * Math.PI * 2;
      const sn = Math.sin(t);
      const x = 256 + 16 * sn * sn * sn * scale;
      const y =
        244 -
        (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) * scale;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
  };

  traceHeart(10.8);
  const hGrad = ctx.createRadialGradient(256, 232, 16, 256, 250, 185);
  hGrad.addColorStop(0, 'rgba(255, 224, 245, 0.55)');
  hGrad.addColorStop(0.55, 'rgba(255, 108, 186, 0.34)');
  hGrad.addColorStop(1, 'rgba(186, 62, 198, 0.14)');
  ctx.fillStyle = hGrad;
  ctx.fill();

  ctx.shadowColor = '#ff54b8';
  ctx.shadowBlur = 22;
  ctx.strokeStyle = 'rgba(255, 214, 240, 0.96)';
  ctx.lineWidth = 4;
  ctx.stroke();

  traceHeart(9.4);
  ctx.strokeStyle = 'rgba(255, 152, 214, 0.65)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Swirling cosmic stardust ribbons inside heart
  ctx.strokeStyle = 'rgba(255, 236, 248, 0.72)';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(132, 218);
  ctx.bezierCurveTo(205, 180, 290, 290, 380, 215);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(156, 278);
  ctx.bezierCurveTo(226, 238, 286, 200, 354, 272);
  ctx.stroke();

  drawStarNode(ctx, 256, 242, 7.5, '#ff98d4');
  drawStarNode(ctx, 198, 206, 4.2, '#ffd4ee');
  drawStarNode(ctx, 314, 210, 4.2, '#ffd4ee');
  drawStarNode(ctx, 256, 336, 3.8, '#ffb0e0');

  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Artistic Cosmic PEGASUS body & head silhouette (graceful rearing winged horse, NO white blob!).
 */
export function createPegasusBodyTexture(size = 512): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const s = size / 512;

  ctx.clearRect(0, 0, size, size);
  ctx.save();
  ctx.scale(s, s);

  const grad = ctx.createLinearGradient(100, 360, 420, 140);
  grad.addColorStop(0, 'rgba(182, 134, 255, 0.25)');
  grad.addColorStop(0.55, 'rgba(244, 196, 255, 0.42)');
  grad.addColorStop(1, 'rgba(255, 242, 255, 0.56)');

  // Graceful horse body, arched neck, head & prancing legs
  ctx.beginPath();
  ctx.moveTo(118, 340);
  ctx.quadraticCurveTo(155, 270, 212, 248);
  ctx.quadraticCurveTo(266, 224, 302, 192);
  // Arched neck & crest
  ctx.quadraticCurveTo(324, 142, 356, 128);
  // Ears & head
  ctx.lineTo(368, 114);
  ctx.lineTo(376, 130);
  ctx.quadraticCurveTo(404, 144, 418, 174);
  ctx.quadraticCurveTo(418, 188, 400, 188);
  ctx.quadraticCurveTo(376, 180, 358, 178);
  // Chest & front prancing legs
  ctx.quadraticCurveTo(354, 228, 376, 272);
  ctx.quadraticCurveTo(398, 304, 422, 318);
  ctx.quadraticCurveTo(414, 330, 398, 322);
  ctx.quadraticCurveTo(362, 302, 332, 266);
  // Second front leg
  ctx.quadraticCurveTo(348, 310, 356, 354);
  ctx.quadraticCurveTo(344, 360, 336, 346);
  ctx.quadraticCurveTo(318, 310, 294, 282);
  // Belly & hind legs
  ctx.quadraticCurveTo(232, 296, 192, 318);
  ctx.quadraticCurveTo(164, 356, 138, 384);
  ctx.quadraticCurveTo(122, 382, 132, 362);
  ctx.quadraticCurveTo(152, 324, 118, 340);
  ctx.closePath();

  ctx.fillStyle = grad;
  ctx.fill();
  ctx.shadowColor = '#d6a4ff';
  ctx.shadowBlur = 16;
  ctx.strokeStyle = 'rgba(255, 242, 255, 0.94)';
  ctx.lineWidth = 3;
  ctx.stroke();

  // Flowing starlight tail & mane streaks
  ctx.strokeStyle = 'rgba(240, 196, 255, 0.82)';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(152, 274);
  ctx.bezierCurveTo(96, 268, 62, 296, 46, 338);
  ctx.moveTo(150, 282);
  ctx.bezierCurveTo(100, 288, 72, 322, 66, 358);
  ctx.stroke();

  // Interior starlight points
  drawStarNode(ctx, 354, 152, 3.6, '#ffffff');
  drawStarNode(ctx, 294, 232, 4.4, '#f5c2ff');
  drawStarNode(ctx, 212, 268, 3.8, '#d4b4ff');

  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Artistic feathered starlight wing texture for articulated 3D flapping Pegasus wings.
 */
export function createPegasusWingTexture(size = 256): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const s = size / 256;

  ctx.clearRect(0, 0, size, size);
  ctx.save();
  ctx.scale(s, s);

  const wGrad = ctx.createLinearGradient(220, 210, 24, 24);
  wGrad.addColorStop(0, 'rgba(255, 224, 250, 0.56)');
  wGrad.addColorStop(0.55, 'rgba(208, 156, 255, 0.36)');
  wGrad.addColorStop(1, 'rgba(255, 242, 255, 0.14)');

  ctx.beginPath();
  ctx.moveTo(222, 206);
  ctx.bezierCurveTo(160, 118, 92, 48, 22, 26);
  ctx.quadraticCurveTo(54, 78, 38, 96);
  ctx.quadraticCurveTo(78, 124, 62, 144);
  ctx.quadraticCurveTo(114, 162, 102, 182);
  ctx.quadraticCurveTo(158, 198, 222, 206);
  ctx.closePath();

  ctx.fillStyle = wGrad;
  ctx.fill();
  ctx.shadowColor = '#e6b4ff';
  ctx.shadowBlur = 12;
  ctx.strokeStyle = 'rgba(255, 240, 255, 0.9)';
  ctx.lineWidth = 2.4;
  ctx.stroke();

  // Delicate feather ribs
  ctx.strokeStyle = 'rgba(255, 232, 255, 0.65)';
  ctx.lineWidth = 1.4;
  const tips: Array<[number, number]> = [[40, 44], [58, 94], [82, 140], [116, 174]];
  for (const [tx, ty] of tips) {
    ctx.beginPath();
    ctx.moveTo(214, 198);
    ctx.quadraticCurveTo((214 + tx) * 0.5, (198 + ty) * 0.5 - 12, tx, ty);
    ctx.stroke();
  }

  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a realistic cratered silver-lavender 3D Moon texture.
 */
export function createMoonTexture(size = 128): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, size, size);
  grad.addColorStop(0, '#f4eeff');
  grad.addColorStop(0.5, '#cfc2e6');
  grad.addColorStop(1, '#8c7ca8');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  let s = 4242;
  const rand = () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
  for (let i = 0; i < 24; i++) {
    const cx = rand() * size;
    const cy = rand() * size;
    const r = 3 + rand() * 11;
    ctx.fillStyle = 'rgba(65, 48, 95, 0.22)';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

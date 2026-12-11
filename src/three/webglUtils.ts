import * as THREE from 'three';

let cachedSoftwareGl: boolean | null = null;
let cachedMobileProfile: MobilePerformanceProfile | null = null;

export interface MobilePerformanceProfile {
  isMobile: boolean;
  isLowEnd: boolean;
  maxPixelRatio: number;
  particleDprScale: number;
  antialias: boolean;
  maxPhotoTextureSize: number;
}

/**
 * Detects mobile / touch / constrained-hardware devices so Three.js engines
 * automatically tune pixelRatio, geometry density, and texture resolution
 * while preserving full neon glow, bloom, and brightness across mobile & desktop.
 */
export function getMobilePerformanceProfile(): MobilePerformanceProfile {
  if (cachedMobileProfile !== null) return cachedMobileProfile;

  const isCoarsePointer =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches;
  const isTouchDevice =
    typeof navigator !== 'undefined' && (navigator.maxTouchPoints > 0 || 'ontouchstart' in window);
  const isMobileUA =
    typeof navigator !== 'undefined' &&
    /Android|iPhone|iPad|iPod|Mobile|webOS|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
  const smallViewport = typeof window !== 'undefined' && Math.min(window.innerWidth, window.innerHeight) < 768;

  const isMobile = isMobileUA || (isCoarsePointer && isTouchDevice) || smallViewport;
  const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4;
  // Note: iOS Safari omits navigator.deviceMemory and many Android browsers cap it at 4 for privacy,
  // so only classify truly constrained <= 2-core / <= 2GB hardware as low-end.
  const rawMem =
    typeof navigator !== 'undefined'
      ? (navigator as Navigator & { deviceMemory?: number }).deviceMemory
      : undefined;
  const isLowEnd = isMobile && (cores <= 2 || (rawMem !== undefined && rawMem <= 2));

  const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  const maxPixelRatio = isLowEnd
    ? Math.min(dpr, 1.25)
    : isMobile
      ? Math.min(dpr, 1.5)
      : Math.min(dpr, 2.0);
  const particleDprScale = Math.min(dpr, 2.0);

  cachedMobileProfile = {
    isMobile,
    isLowEnd,
    maxPixelRatio,
    particleDprScale,
    // On high-DPR mobile screens, disabling MSAA avoids expensive tile-GPU resolve passes while remaining crisp
    antialias: !isMobile,
    maxPhotoTextureSize: isLowEnd ? 384 : isMobile ? 512 : 1024,
  };
  return cachedMobileProfile;
}

/**
 * Performs a real WebGL framebuffer completeness probe for HalfFloat (RGBA16F)
 * render targets required by Three.js EffectComposer + UnrealBloomPass.
 * Prevents mobile GPUs (Mali/Adreno/PowerVR) that lack complete HalfFloat FBO
 * support from silently rendering blank/black screens.
 */
export function supportsHalfFloatBloom(renderer: THREE.WebGLRenderer): boolean {
  try {
    const gl = renderer.getContext();
    if (!gl) return false;
    const isWebGL2 = renderer.capabilities.isWebGL2;

    if (isWebGL2) {
      const gl2 = gl as WebGL2RenderingContext;
      const extFloat = gl2.getExtension('EXT_color_buffer_float');
      const extHalf = gl2.getExtension('EXT_color_buffer_half_float');
      if (!extFloat && !extHalf) return false;

      const tex = gl2.createTexture();
      const fb = gl2.createFramebuffer();
      if (!tex || !fb) return false;

      const prevFb = gl2.getParameter(gl2.FRAMEBUFFER_BINDING);
      const prevTex = gl2.getParameter(gl2.TEXTURE_BINDING_2D);

      gl2.bindTexture(gl2.TEXTURE_2D, tex);
      gl2.texParameteri(gl2.TEXTURE_2D, gl2.TEXTURE_MIN_FILTER, gl2.LINEAR);
      gl2.texParameteri(gl2.TEXTURE_2D, gl2.TEXTURE_MAG_FILTER, gl2.LINEAR);
      gl2.texParameteri(gl2.TEXTURE_2D, gl2.TEXTURE_WRAP_S, gl2.CLAMP_TO_EDGE);
      gl2.texParameteri(gl2.TEXTURE_2D, gl2.TEXTURE_WRAP_T, gl2.CLAMP_TO_EDGE);
      gl2.texImage2D(gl2.TEXTURE_2D, 0, gl2.RGBA16F, 4, 4, 0, gl2.RGBA, gl2.HALF_FLOAT, null);

      gl2.bindFramebuffer(gl2.FRAMEBUFFER, fb);
      gl2.framebufferTexture2D(gl2.FRAMEBUFFER, gl2.COLOR_ATTACHMENT0, gl2.TEXTURE_2D, tex, 0);
      const status = gl2.checkFramebufferStatus(gl2.FRAMEBUFFER);

      gl2.bindFramebuffer(gl2.FRAMEBUFFER, prevFb);
      gl2.bindTexture(gl2.TEXTURE_2D, prevTex);
      gl2.deleteFramebuffer(fb);
      gl2.deleteTexture(tex);

      return status === gl2.FRAMEBUFFER_COMPLETE;
    }

    // WebGL1 fallback check
    const extHalfTex = gl.getExtension('OES_texture_half_float');
    const extHalfLin = gl.getExtension('OES_texture_half_float_linear');
    const extHalfBuf = gl.getExtension('EXT_color_buffer_half_float');
    return Boolean(extHalfTex && extHalfLin && extHalfBuf);
  } catch {
    return false;
  }
}

/**
 * Detects software WebGL renderers (SwiftShader, llvmpipe, etc.) from the GPU renderer string.
 * Used strictly for rendering cost (pixelRatio, antialias, pacing), never scene content or logic.
 */
export function detectSoftwareWebGL(): boolean {
  if (cachedSoftwareGl !== null) return cachedSoftwareGl;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) {
      cachedSoftwareGl = true;
      return true;
    }
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    cachedSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    return cachedSoftwareGl;
  } catch {
    cachedSoftwareGl = false;
    return false;
  }
}

/**
 * Schedules the next frame after software-WebGL commands finish to avoid main-thread starvation.
 */
export function scheduleAfterDraw(
  renderer: THREE.WebGLRenderer,
  cb: () => void,
  setTimer: (id: number) => void,
): void {
  const gl = renderer.getContext();
  if (gl instanceof WebGL2RenderingContext) {
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
      if (state === gl.UNSIGNALED) {
        setTimer(window.setTimeout(poll, 5));
      } else {
        if (sync) gl.deleteSync(sync);
        setTimer(window.setTimeout(cb, 80));
      }
    };
    setTimer(window.setTimeout(poll, 5));
  } else {
    setTimer(window.setTimeout(cb, 80));
  }
}

/**
 * Generates a smooth radial soft bokeh / starlight glow CanvasTexture.
 */
export function createSoftGlowTexture(size = 128): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const half = size / 2;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  grad.addColorStop(0.22, 'rgba(255, 240, 250, 0.82)');
  grad.addColorStop(0.52, 'rgba(220, 180, 255, 0.25)');
  grad.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a crisp glowing mini heart sparkle sprite texture for interactive burst particles.
 */
export function createHeartSparkleTexture(size = 64): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const half = size / 2;

  // Soft pink outer glow
  const glow = ctx.createRadialGradient(half, half, 0, half, half, half);
  glow.addColorStop(0.0, 'rgba(255, 220, 245, 0.9)');
  glow.addColorStop(0.45, 'rgba(255, 92, 184, 0.45)');
  glow.addColorStop(1.0, 'rgba(255, 43, 150, 0.0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, size, size);

  // Crisp glowing heart silhouette in center
  ctx.save();
  ctx.translate(half, half * 1.04);
  const s = size * 0.28;
  ctx.beginPath();
  ctx.moveTo(0, s * 0.85);
  ctx.bezierCurveTo(-s * 1.35, s * 0.05, -s * 1.15, -s * 1.05, 0, -s * 0.32);
  ctx.bezierCurveTo(s * 1.15, -s * 1.05, s * 1.35, s * 0.05, 0, s * 0.85);
  ctx.closePath();
  ctx.fillStyle = '#fff5fb';
  ctx.fill();
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Pre-bakes a rich, organic multi-layered cosmic nebula cloud onto a lightweight CanvasTexture.
 * Eliminates expensive per-pixel multi-octave FBM noise fragment shaders on mobile GPUs
 * while producing velvety, banding-free purple/blue/pink space nebulae.
 */
export function createNebulaCloudTexture(
  colorA: string,
  colorB: string,
  seed: number,
  size = 256,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  let s = Math.floor(seed * 9973) + 17;
  const rand = () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };

  ctx.clearRect(0, 0, size, size);
  ctx.globalCompositeOperation = 'lighter';

  // Layer 14 soft overlapping organic cloud puffs inside a radial envelope
  for (let i = 0; i < 14; i++) {
    const angle = rand() * Math.PI * 2;
    const dist = Math.pow(rand(), 0.75) * size * 0.26;
    const cx = size * 0.5 + Math.cos(angle) * dist;
    const cy = size * 0.5 + Math.sin(angle) * dist;
    const r = size * (0.18 + rand() * 0.26);

    const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    const col = i % 2 === 0 ? colorA : colorB;
    grad.addColorStop(0.0, col);
    grad.addColorStop(0.45, col + '66');
    grad.addColorStop(1.0, col + '00');
    ctx.globalAlpha = 0.22 + rand() * 0.2;
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Smooth circular edge vignette mask so quads never show hard borders
  ctx.globalCompositeOperation = 'destination-in';
  ctx.globalAlpha = 1;
  const mask = ctx.createRadialGradient(size * 0.5, size * 0.5, size * 0.08, size * 0.5, size * 0.5, size * 0.49);
  mask.addColorStop(0.0, 'rgba(255,255,255,1)');
  mask.addColorStop(0.65, 'rgba(255,255,255,0.65)');
  mask.addColorStop(1.0, 'rgba(255,255,255,0)');
  ctx.fillStyle = mask;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Downscales large couple JPEGs before uploading to WebGL on mobile devices.
 * Cuts GPU VRAM usage by 4x-8x and prevents frame drops during photo loading,
 * while keeping full original image resolution in the holographic photo modal.
 */
export function createResizedPhotoTexture(
  img: HTMLImageElement,
  maxDim: number,
  anisotropy: number,
): THREE.Texture {
  const natW = img.naturalWidth || img.width;
  const natH = img.naturalHeight || img.height;

  if (natW <= maxDim && natH <= maxDim) {
    const tex = new THREE.Texture(img);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = anisotropy;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    return tex;
  }

  const scale = maxDim / Math.max(natW, natH);
  const targetW = Math.max(2, Math.round(natW * scale));
  const targetH = Math.max(2, Math.round(natH * scale));
  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, targetW, targetH);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a glowing zodiac / starlight symbol sprite texture (e.g. ♌, ♥, ♓).
 */
export function createZodiacGlyphTexture(
  symbol: string,
  glowColor: string,
  coreColor = '#fff7ff',
  size = 128,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const half = size / 2;

  const grad = ctx.createRadialGradient(half, half, 4, half, half, half * 0.92);
  grad.addColorStop(0.0, glowColor + '66');
  grad.addColorStop(0.5, glowColor + '22');
  grad.addColorStop(1.0, glowColor + '00');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  ctx.save();
  ctx.font = `600 ${Math.round(size * 0.5)}px Georgia, serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = glowColor;
  ctx.shadowBlur = size * 0.16;
  ctx.fillStyle = coreColor;
  ctx.fillText(symbol, half, half + 2);
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a soft atmospheric banded gas-giant planet texture (for distant Saturn / cosmic planets).
 */
export function createBandedPlanetTexture(
  colors: string[],
  size = 128,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, size);
  colors.forEach((c, idx) => {
    grad.addColorStop(idx / Math.max(1, colors.length - 1), c);
  });
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 14; i++) {
    const y = (i / 14) * size;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.08)' : 'rgba(20,10,45,0.12)';
    ctx.fillRect(0, y, size, size / 22);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a rich multi-stop radial pink-white-magenta aura halo texture
 * placed directly behind the 3D Heart Black Hole with AdditiveBlending so the
 * radiant pink-white cosmic aura shines brightly on ALL mobile browsers (Android Chrome & iOS Safari).
 */
export function createHeartAuraTexture(size = 256): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const half = size / 2;

  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0.0, 'rgba(255, 246, 252, 0.96)');
  grad.addColorStop(0.18, 'rgba(255, 178, 224, 0.85)');
  grad.addColorStop(0.36, 'rgba(255, 76, 178, 0.62)');
  grad.addColorStop(0.58, 'rgba(196, 44, 218, 0.30)');
  grad.addColorStop(0.80, 'rgba(122, 34, 196, 0.10)');
  grad.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

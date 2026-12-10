import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { COUPLE_PHOTOS, TIMELINE } from '../data/assets';
import {
  createNebulaCloudTexture,
  createResizedPhotoTexture,
  createSoftGlowTexture,
  detectSoftwareWebGL,
  getMobilePerformanceProfile,
  MobilePerformanceProfile,
  scheduleAfterDraw,
} from './webglUtils';

export interface GalaxyStateSnapshot {
  audioTime: number;
  isPlaying: boolean;
  isEntered: boolean; // true once user clicked "Mulai perjalanan kita"
  portalRequested: boolean;
  isModalOpen?: boolean;
  isPageActive?: boolean; // false when user navigates to PAP / Games / Letters / Album -> pauses WebGL completely
}

interface OrbitLayerConfig {
  rx: number;
  rz: number;
  speed: number;
  tiltX: number;
  tiltZ: number;
  yAmp: number;
  scale: number;
}

const ORBIT_LAYERS: OrbitLayerConfig[] = [
  // Inner orbit: medium crisp photos, faster graceful motion
  { rx: 9.4, rz: 7.3, speed: 0.088, tiltX: 0.24, tiltZ: -0.14, yAmp: 0.36, scale: 1.04 },
  // Middle orbit: largest hero photos, clearly prominent
  { rx: 13.6, rz: 10.6, speed: 0.058, tiltX: 0.18, tiltZ: -0.1, yAmp: 0.48, scale: 1.24 },
  // Outer orbit: slightly smaller for natural 3D depth perspective
  { rx: 18.2, rz: 14.0, speed: 0.038, tiltX: 0.13, tiltZ: -0.07, yAmp: 0.56, scale: 0.92 },
];

interface OrbitPhotoItem {
  id: number;
  layerIndex: number;
  group: THREE.Group;
  photoMesh: THREE.Mesh;
  backMesh: THREE.Mesh;
  frameBars: THREE.Mesh[];
  haloMesh: THREE.Mesh;
  haloMat: THREE.ShaderMaterial;
  photoMat: THREE.ShaderMaterial;
  baseAngle: number;
  rx: number;
  rz: number;
  angularSpeed: number;
  tiltX: number;
  tiltZ: number;
  yAmp: number;
  yPhase: number;
  layerScale: number;
  aspect: number;
  focusAmount: number;
  glideAmount: number;
  worldPos: THREE.Vector3;
}

interface InwardParticle {
  angle: number;
  radius: number;
  y: number;
  speed: number;
  baseRadius: number;
}

interface FireflyParticle {
  layerIndex: number;
  angle: number;
  radiusOffset: number;
  yOffset: number;
  speed: number;
  phase: number;
}

interface MeteorItem {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  startPos: THREE.Vector3;
  dir: THREE.Vector3;
  length: number;
  speed: number;
  cycleOffset: number;
  cyclePeriod: number;
}

// Module-scope reusable math objects (Zero GC inside render loop)
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _v4 = new THREE.Vector3();
const _targetCamPos = new THREE.Vector3();
const _targetLookAt = new THREE.Vector3();
const _currentLookAt = new THREE.Vector3(0, 0, 0);
const _beamStart = new THREE.Vector3(0, 0, 0);
const _beamMid = new THREE.Vector3();
const _beamEnd = new THREE.Vector3();
const _beamTip = new THREE.Vector3();
const _radialOut = new THREE.Vector3();
const _tangentRight = new THREE.Vector3();
const _upVec = new THREE.Vector3(0, 1, 0);
const _dummyQuat = new THREE.Quaternion();
const _dummyMat = new THREE.Matrix4();

function clamp01(x: number): number {
  return Math.max(0, Math.min(1, x));
}

function smoothstep(x: number): number {
  const c = clamp01(x);
  return c * c * (3 - 2 * c);
}

/**
 * Evaluates a point on a tilted 3D elliptical orbit around the origin.
 */
function evalEllipticalOrbit(
  angle: number,
  rx: number,
  rz: number,
  tiltX: number,
  tiltZ: number,
  yBob: number,
  out: THREE.Vector3,
): THREE.Vector3 {
  const x0 = Math.cos(angle) * rx;
  const z0 = Math.sin(angle) * rz;
  const y0 = yBob;

  // Apply X tilt then Z tilt (cheap trig, zero matrix allocation)
  const cosX = Math.cos(tiltX);
  const sinX = Math.sin(tiltX);
  const y1 = y0 * cosX - z0 * sinX;
  const z1 = y0 * sinX + z0 * cosX;

  const cosZ = Math.cos(tiltZ);
  const sinZ = Math.sin(tiltZ);
  const x2 = x0 * cosZ - y1 * sinZ;
  const y2 = x0 * sinZ + y1 * cosZ;

  return out.set(x2, y2, z1);
}

export class GalaxyExperience {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private isSoftwareGl: boolean;
  private profile: MobilePerformanceProfile;
  private warmedUpWhileHidden = false;

  private getState: () => GalaxyStateSnapshot;
  private onBlackHoleClick: () => void;
  private onPhotoClick: (photoIndex: number) => void;

  // Black hole centerpiece
  private blackHoleGroup = new THREE.Group();
  private eventHorizonMat!: THREE.ShaderMaterial;
  private accretionMat!: THREE.ShaderMaterial;
  private lensingMat!: THREE.ShaderMaterial;
  private lensingMesh!: THREE.Mesh;
  private pulseRingMesh!: THREE.Mesh;
  private pulseRingMat!: THREE.ShaderMaterial;
  private gravWaves: Array<{ mesh: THREE.Mesh; mat: THREE.ShaderMaterial; phase: number }> = [];
  private clickProxyMesh!: THREE.Mesh;

  // Deep-space cosmic atmosphere
  private starMat!: THREE.ShaderMaterial;
  private dustMat!: THREE.ShaderMaterial;
  private dustPoints!: THREE.Points;
  private nebulaMeshes: THREE.Mesh[] = [];
  private inwardPoints!: THREE.Points;
  private inwardPositions!: Float32Array;
  private inwardParticles: InwardParticle[] = [];

  // Cosmic fireflies orbiting along the elliptical paths
  private fireflyPoints!: THREE.Points;
  private fireflyPositions!: Float32Array;
  private fireflyMat!: THREE.ShaderMaterial;
  private fireflies: FireflyParticle[] = [];

  // Distant shooting stars / meteors (prominent in 00:50 - 01:15)
  private meteors: MeteorItem[] = [];

  // Abstract cosmic heart stardust constellation (01:15 - 01:43, swirls into climax 01:43 - 01:48)
  private heartPoints!: THREE.Points;
  private heartMat!: THREE.ShaderMaterial;

  // 3-layer elliptical photo orbit system (all 19 original couple photos, undistorted)
  private photoOrbitGroup = new THREE.Group();
  private photoItems: OrbitPhotoItem[] = [];
  private orbitGuideLines: THREE.LineLoop[] = [];
  private orbitGuideMats: THREE.LineBasicMaterial[] = [];
  private tetherLine!: THREE.LineSegments;
  private tetherPositions!: Float32Array;
  private tetherMat!: THREE.LineBasicMaterial;
  private clickablePhotos: THREE.Object3D[] = [];

  // Luminous light beam (Black Hole -> Active Couple Photo in Scene 3 Lyricode)
  private beamLineMesh!: THREE.Mesh;
  private beamOuterMesh!: THREE.Mesh;
  private beamCoreMat!: THREE.ShaderMaterial;
  private beamOuterMat!: THREE.ShaderMaterial;
  private beamHeadSprite!: THREE.Sprite;
  private beamSamplePoints: THREE.Vector3[] = [];
  private beamSegments = 48;

  // Interaction, 360° orbit drag, zoom & pulse state
  private raycaster = new THREE.Raycaster();
  private pointerNDC = new THREE.Vector2(-99, -99);
  private pointerX = 0;
  private pointerY = 0;
  private smoothPointerX = 0;
  private smoothPointerY = 0;
  private isHoveringBlackHole = false;
  private isHoveringPhoto = false;
  private hoverGlow = 0;
  private clickPulse = 0;
  private pulseWaveProgress = 1;
  private clickZoomSurge = 0;

  // Interactive User Orbit & Zoom offsets (blended smoothly with timeline camera)
  private activePointers = new Map<number, { x: number; y: number }>();
  private dragStartX = 0;
  private dragStartY = 0;
  private dragMoved = 0;
  private isDragging = false;
  private wasPinching = false;
  private lastPinchDist = 0;
  private userAzimuthTarget = 0;
  private userAzimuth = 0;
  private userPolarTarget = 0;
  private userPolar = 0;
  private userZoomTarget = 1.0;
  private userZoom = 1.0;
  private lastHoverRaycast = 0;

  // Resource tracking for clean disposal
  private geometries: THREE.BufferGeometry[] = [];
  private materials: THREE.Material[] = [];
  private textures: THREE.Texture[] = [];

  private frameId = 0;
  private lastPerf = performance.now();
  private simTime = 0;
  private disposed = false;
  private lazyLoadTimers: number[] = [];
  private adaptiveDprScale = 1.0;
  private slowFrameCount = 0;

  private boundResize: () => void;
  private boundPointerMove: (e: PointerEvent) => void;
  private boundPointerDown: (e: PointerEvent) => void;
  private boundPointerUp: (e: PointerEvent) => void;
  private boundWheel: (e: WheelEvent) => void;
  private boundContextLost: (e: Event) => void;
  private boundVisibility: () => void;

  constructor(
    container: HTMLElement,
    getState: () => GalaxyStateSnapshot,
    onBlackHoleClick: () => void,
    onPhotoClick: (photoIndex: number) => void,
  ) {
    this.container = container;
    this.getState = getState;
    this.onBlackHoleClick = onBlackHoleClick;
    this.onPhotoClick = onPhotoClick;
    this.isSoftwareGl = detectSoftwareWebGL();
    this.profile = getMobilePerformanceProfile();
    this.beamSegments = this.profile.isMobile ? 24 : 48;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x110928);
    this.scene.fog = new THREE.FogExp2(0x150c32, 0.0014);

    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(w < h ? 54 : 44, w / h, 0.1, 460);
    this.camera.position.set(0, 10, w < h ? 42 : 35);
    this.camera.lookAt(0, 0, 0);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl && this.profile.antialias,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.2;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : this.profile.maxPixelRatio);
    this.renderer.setSize(w, h);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    container.appendChild(this.renderer.domElement);

    // Desktop gets studio PMREM reflections; mobile uses crisp direct cosmic lights (zero IBL cost)
    if (!this.profile.isMobile) {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      this.envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
      this.scene.environment = this.envRT.texture;
      pmrem.dispose();
    }

    // Bright, romantic ambient purple & pearl-white cosmic lighting
    const hemi = new THREE.HemisphereLight(0xeee2ff, 0x261554, this.profile.isMobile ? 1.65 : 1.45);
    this.scene.add(hemi);
    const key = new THREE.DirectionalLight(0xfff2ff, this.profile.isMobile ? 1.6 : 1.45);
    key.position.set(16, 22, 18);
    this.scene.add(key);
    const coreLight = new THREE.PointLight(0xb88cff, 3.2, 54, 1.4);
    coreLight.position.set(0, 0, 0);
    this.scene.add(coreLight);

    const glowTex = createSoftGlowTexture(this.profile.isMobile ? 96 : 128);
    this.textures.push(glowTex);

    this.buildCosmicSkyDome();
    this.buildStarfieldAndDust(glowTex);
    this.buildNebulaClouds();
    this.buildBlackHole();
    this.buildInwardAccretionStream(glowTex);
    this.buildCouplePhotoOrbit();
    this.buildCosmicFireflies(glowTex);
    this.buildMeteors();
    this.buildAbstractCosmicHeart(glowTex);
    this.buildNeonLightBeam(glowTex);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.boundResize = this.handleResize.bind(this);
    this.boundPointerMove = this.handlePointerMove.bind(this);
    this.boundPointerDown = this.handlePointerDown.bind(this);
    this.boundPointerUp = this.handlePointerUp.bind(this);
    this.boundWheel = this.handleWheel.bind(this);
    this.boundContextLost = (e: Event) => {
      e.preventDefault();
    };
    this.boundVisibility = () => {
      if (!document.hidden) {
        this.lastPerf = performance.now();
      }
    };

    window.addEventListener('resize', this.boundResize);
    window.addEventListener('pointermove', this.boundPointerMove, { passive: true });
    window.addEventListener('pointerup', this.boundPointerUp);
    window.addEventListener('pointercancel', this.boundPointerUp);
    document.addEventListener('visibilitychange', this.boundVisibility);
    this.renderer.domElement.addEventListener('pointerdown', this.boundPointerDown);
    this.renderer.domElement.addEventListener('wheel', this.boundWheel, { passive: false });
    this.renderer.domElement.addEventListener('webglcontextlost', this.boundContextLost);

    this.tick();
  }

  /**
   * Bright, dreamy romantic cosmic sky dome (lavender, deep violet, midnight blue, soft rose-pink).
   * Eliminates pitch-black void while costing only 1 lightweight GPU draw call.
   */
  private buildCosmicSkyDome(): void {
    const skyGeo = new THREE.SphereGeometry(280, 28, 20);
    this.geometries.push(skyGeo);
    const skyMat = new THREE.ShaderMaterial({
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        varying vec3 vDir;
        void main() {
          float y = vDir.y;
          float band = exp(-abs(y + vDir.x * 0.25) * 3.2);
          float pinkGlow = smoothstep(-0.35, 0.75, vDir.x * 0.6 - y * 0.55) * 0.55;
          float blueGlow = smoothstep(-0.4, 0.8, -vDir.x * 0.6 + y * 0.6) * 0.5;

          vec3 midnight = vec3(0.08, 0.06, 0.20);
          vec3 deepViolet = vec3(0.22, 0.13, 0.44);
          vec3 lavenderBand = vec3(0.38, 0.24, 0.62);
          vec3 softPink = vec3(0.56, 0.26, 0.52);
          vec3 cosmicBlue = vec3(0.14, 0.24, 0.54);

          vec3 col = mix(midnight, deepViolet, 0.45 + 0.55 * band);
          col = mix(col, lavenderBand, band * 0.58);
          col = mix(col, softPink, pinkGlow * (0.35 + 0.4 * band));
          col = mix(col, cosmicBlue, blueGlow * 0.42);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
      side: THREE.BackSide,
      depthWrite: false,
    });
    this.materials.push(skyMat);
    const skyMesh = new THREE.Mesh(skyGeo, skyMat);
    this.scene.add(skyMesh);
  }

  private buildStarfieldAndDust(glowTex: THREE.CanvasTexture): void {
    // 1. Natural twinkling deep-space stars (77-85% reduction on mobile for smooth 50-60fps)
    const count = this.profile.isLowEnd ? 620 : this.profile.isMobile ? 950 : 4200;
    const positions = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const phases = new Float32Array(count);
    const colors = new Float32Array(count * 3);

    const starPalette = [
      new THREE.Color('#ffffff'),
      new THREE.Color('#dbe8ff'),
      new THREE.Color('#e6d4ff'),
      new THREE.Color('#f7d6e8'),
      new THREE.Color('#c8d8ff'),
    ];

    for (let i = 0; i < count; i++) {
      const u = Math.random();
      const v = Math.random();
      const theta = u * 2 * Math.PI;
      const phi = Math.acos(2 * v - 1);
      const r = 38 + Math.pow(Math.random(), 0.72) * 195;

      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = r * Math.cos(phi) * (0.68 + Math.random() * 0.42);
      positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

      sizes[i] = 1.4 + Math.pow(Math.random(), 3.0) * 10.5;
      phases[i] = Math.random() * Math.PI * 2;

      const c = starPalette[i % starPalette.length];
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    geo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    this.geometries.push(geo);

    this.starMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uMap: { value: glowTex },
        uPixelRatio: { value: this.renderer.getPixelRatio() },
        uOpacity: { value: 1.0 },
      },
      vertexShader: `
        attribute float aSize;
        attribute float aPhase;
        attribute vec3 aColor;
        uniform float uTime;
        uniform float uPixelRatio;
        varying vec3 vColor;
        varying float vTwinkle;
        void main() {
          vColor = aColor;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          float dist = max(14.0, -mv.z);
          gl_PointSize = clamp(aSize * uPixelRatio * (48.0 / dist), 1.1, 22.0);
          float w1 = sin(uTime * (0.9 + fract(aPhase) * 1.3) + aPhase);
          float w2 = cos(uTime * 0.45 + aPhase * 2.1);
          vTwinkle = 0.48 + 0.36 * w1 + 0.16 * w2;
        }
      `,
      fragmentShader: `
        uniform sampler2D uMap;
        uniform float uOpacity;
        varying vec3 vColor;
        varying float vTwinkle;
        void main() {
          vec4 tex = texture2D(uMap, gl_PointCoord);
          gl_FragColor = vec4(vColor * (0.88 + 0.25 * vTwinkle), tex.a * vTwinkle * uOpacity);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.materials.push(this.starMat);

    const stars = new THREE.Points(geo, this.starMat);
    this.scene.add(stars);

    // 2. Volumetric cosmic dust particles with varied sizes & depths (79-87% reduction on mobile)
    const dustCount = this.profile.isLowEnd ? 420 : this.profile.isMobile ? 680 : 3200;
    const dustPos = new Float32Array(dustCount * 3);
    const dustCol = new Float32Array(dustCount * 3);
    const dustSize = new Float32Array(dustCount);
    const dustPhase = new Float32Array(dustCount);

    const dustPalette = [
      new THREE.Color('#9a7dff'),
      new THREE.Color('#5a6ce8'),
      new THREE.Color('#d8b8ff'),
      new THREE.Color('#e08ec4'),
      new THREE.Color('#e8ecff'),
    ];

    for (let i = 0; i < dustCount; i++) {
      const ang = Math.random() * Math.PI * 2;
      const rad = 5.5 + Math.pow(Math.random(), 0.78) * 58;
      // Concentrate softly near the galactic plane while keeping rich vertical parallax depth
      const verticalSpread = (Math.random() - 0.5) * (8 + rad * 0.42);
      dustPos[i * 3] = Math.cos(ang) * rad;
      dustPos[i * 3 + 1] = verticalSpread;
      dustPos[i * 3 + 2] = Math.sin(ang) * rad;

      dustSize[i] = 1.6 + Math.pow(Math.random(), 2.2) * 7.8;
      dustPhase[i] = Math.random() * Math.PI * 2;

      const c = dustPalette[i % dustPalette.length];
      dustCol[i * 3] = c.r;
      dustCol[i * 3 + 1] = c.g;
      dustCol[i * 3 + 2] = c.b;
    }

    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
    dustGeo.setAttribute('aColor', new THREE.BufferAttribute(dustCol, 3));
    dustGeo.setAttribute('aSize', new THREE.BufferAttribute(dustSize, 1));
    dustGeo.setAttribute('aPhase', new THREE.BufferAttribute(dustPhase, 1));
    this.geometries.push(dustGeo);

    this.dustMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uMap: { value: glowTex },
        uPixelRatio: { value: this.renderer.getPixelRatio() },
        uOpacity: { value: 0.55 },
      },
      vertexShader: `
        attribute float aSize;
        attribute float aPhase;
        attribute vec3 aColor;
        uniform float uTime;
        uniform float uPixelRatio;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vColor = aColor;
          vec3 p = position;
          p.y += sin(uTime * 0.25 + aPhase) * 0.35;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          float dist = max(6.0, -mv.z);
          gl_PointSize = clamp(aSize * uPixelRatio * (34.0 / dist), 1.0, 14.0);
          // Subtle depth fade for atmospheric realism
          float depthFade = smoothstep(88.0, 22.0, dist) * smoothstep(3.5, 9.0, dist);
          vAlpha = (0.45 + 0.35 * sin(uTime * 0.7 + aPhase)) * depthFade;
        }
      `,
      fragmentShader: `
        uniform sampler2D uMap;
        uniform float uOpacity;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vec4 tex = texture2D(uMap, gl_PointCoord);
          gl_FragColor = vec4(vColor, tex.a * vAlpha * uOpacity);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.materials.push(this.dustMat);
    this.dustPoints = new THREE.Points(dustGeo, this.dustMat);
    this.scene.add(this.dustPoints);
  }

  private buildNebulaClouds(): void {
    // Bright, luminous romantic cosmic nebulae inspired by reference: lavender, soft pink, violet & cosmic blue
    const allNebulae = [
      { pos: [-34, 16, -64], scale: 148, c1: '#7d44d6', c2: '#e288c8', rot: 0.25, seed: 1.3 },
      { pos: [40, -14, -68], scale: 156, c1: '#2856b8', c2: '#8a52e0', rot: -0.4, seed: 3.7 },
      { pos: [0, 22, -82], scale: 168, c1: '#5a32b8', c2: '#ec96cf', rot: 0.8, seed: 5.1 },
      { pos: [-50, -16, 20], scale: 130, c1: '#2c54b4', c2: '#9b5ce6', rot: 1.2, seed: 7.4 },
      { pos: [48, 16, 24], scale: 135, c1: '#6e3cc8', c2: '#5082e4', rot: -0.9, seed: 9.2 },
    ];
    const nebulaConfigs = this.profile.isMobile ? allNebulae.slice(0, 3) : allNebulae;

    const planeGeo = new THREE.PlaneGeometry(1, 1);
    this.geometries.push(planeGeo);

    const texSize = this.profile.isMobile ? 192 : 256;
    for (const cfg of nebulaConfigs) {
      const tex = createNebulaCloudTexture(cfg.c1, cfg.c2, cfg.seed, texSize);
      this.textures.push(tex);
      const mat = new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        opacity: 0.68,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      });
      this.materials.push(mat);

      const mesh = new THREE.Mesh(planeGeo, mat);
      mesh.position.set(cfg.pos[0], cfg.pos[1], cfg.pos[2]);
      mesh.scale.setScalar(cfg.scale);
      mesh.lookAt(0, 0, 0);
      mesh.rotateZ(cfg.rot);
      this.scene.add(mesh);
      this.nebulaMeshes.push(mesh);
    }
  }

  private buildBlackHole(): void {
    // Grand cinematic Black Hole centerpiece matching reference proportions
    this.blackHoleGroup.scale.setScalar(1.24);

    // 1. Event Horizon Sphere with warm pearl-white & royal-violet photon-ring Fresnel rim
    const sphereSegs = this.profile.isMobile ? 36 : 64;
    const coreGeo = new THREE.SphereGeometry(2.4, sphereSegs, sphereSegs);
    this.geometries.push(coreGeo);

    this.eventHorizonMat = new THREE.ShaderMaterial({
      uniforms: {
        uPulse: { value: 0 },
        uHover: { value: 0 },
        uTransition: { value: 0 },
      },
      vertexShader: `
        varying vec3 vNormal;
        varying vec3 vViewPos;
        void main() {
          vNormal = normalize(normalMatrix * normal);
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vViewPos = -mv.xyz;
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        uniform float uPulse;
        uniform float uHover;
        uniform float uTransition;
        varying vec3 vNormal;
        varying vec3 vViewPos;
        void main() {
          vec3 viewDir = normalize(vViewPos);
          float ndotv = max(0.0, dot(normalize(vNormal), viewDir));
          float fresnel = pow(1.0 - ndotv, 4.8);
          float thinRim = pow(1.0 - ndotv, 10.0);
          vec3 rimColor = mix(vec3(0.48, 0.30, 0.92), vec3(0.76, 0.62, 1.0), uHover * 0.4 + uTransition * 0.55);
          vec3 hotCore = vec3(0.98, 0.90, 0.98);
          vec3 col = rimColor * fresnel * (1.25 + uPulse * 1.6 + uHover * 0.45 + uTransition * 1.2)
                   + hotCore * thinRim * (1.85 + uPulse * 1.8 + uTransition * 1.5);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.materials.push(this.eventHorizonMat);
    const coreMesh = new THREE.Mesh(coreGeo, this.eventHorizonMat);
    coreMesh.renderOrder = 2;
    this.blackHoleGroup.add(coreMesh);

    // 2. Relativistic Swirling Accretion Disk (Deep Space Cinematic: pearl white -> soft rose/violet -> midnight indigo)
    const diskGeo = new THREE.RingGeometry(
      2.52,
      10.6,
      this.profile.isMobile ? 72 : 128,
      this.profile.isMobile ? 16 : 32,
    );
    diskGeo.rotateX(-Math.PI / 2);
    this.geometries.push(diskGeo);

    this.accretionMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uPulse: { value: 0 },
        uHover: { value: 0 },
        uTransition: { value: 0 },
      },
      vertexShader: `
        varying vec3 vPos;
        void main() {
          vPos = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uPulse;
        uniform float uHover;
        uniform float uTransition;
        varying vec3 vPos;

        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
        }
        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
            mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }
        void main() {
          float r = length(vPos.xz);
          float normR = clamp((r - 2.52) / (10.6 - 2.52), 0.0, 1.0);
          float angle = atan(vPos.z, vPos.x);

          // Smooth Keplerian differential orbital swirl
          float speed = 0.45 + 1.45 / (normR + 0.28);
          float swirl = angle + uTime * speed * 0.36 + (1.0 - normR) * 5.0;

          float f1 = noise(vec2(normR * 11.0 - uTime * 0.28, sin(swirl * 2.0) * 1.7 + cos(swirl * 3.0) * 1.3));
          float f2 = noise(vec2(normR * 22.0 + uTime * 0.18, cos(swirl * 5.0) * 2.0));
          float rings = 0.58 + 0.42 * sin(normR * 30.0 - uTime * 1.15 + f1 * 4.0);
          float plasma = clamp((f1 * 0.6 + f2 * 0.4) * rings * 1.32, 0.0, 1.35);

          float innerFade = smoothstep(0.0, 0.06, normR);
          float outerFade = pow(1.0 - normR, 1.85);
          float innerPhotonBoost = exp(-normR * 11.0) * 1.55;
          float doppler = 0.8 + 0.28 * cos(angle + 0.65);

          // Luminous lavender, soft pink, warm pearl-white & cosmic sky-blue accretion disk (Reference 1 & 2)
          vec3 colHot = vec3(1.0, 0.97, 1.0);
          vec3 colMid = mix(vec3(0.98, 0.62, 0.86), vec3(0.68, 0.52, 1.0), 0.48 + 0.36 * sin(swirl + normR * 3.5));
          vec3 colViolet = vec3(0.52, 0.34, 0.96);
          vec3 colOuter = vec3(0.28, 0.56, 0.96);

          vec3 col = mix(colHot, colMid, smoothstep(0.0, 0.30, normR));
          col = mix(col, colViolet, smoothstep(0.26, 0.66, normR));
          col = mix(col, colOuter, smoothstep(0.62, 1.0, normR));

          float energy = (plasma * 0.92 + innerPhotonBoost) * innerFade * outerFade * doppler;
          float boost = 1.0 + uPulse * 0.95 + uHover * 0.25 + uTransition * 0.85;

          gl_FragColor = vec4(col * energy * boost * 1.48, clamp(energy * boost * 0.95, 0.0, 0.98));
        }
      `,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    this.materials.push(this.accretionMat);
    const diskMesh = new THREE.Mesh(diskGeo, this.accretionMat);
    diskMesh.rotation.z = -0.14;
    diskMesh.rotation.x = 0.22;
    diskMesh.renderOrder = 3;
    this.blackHoleGroup.add(diskMesh);

    // 3. Gravitational Lensing Halo (Bent Upper & Lower Einstein Light Arcs facing camera)
    const lensGeo = new THREE.PlaneGeometry(16.2, 16.2);
    this.geometries.push(lensGeo);
    this.lensingMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uPulse: { value: 0 },
        uHover: { value: 0 },
        uTransition: { value: 0 },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uPulse;
        uniform float uHover;
        uniform float uTransition;
        varying vec2 vUv;
        void main() {
          vec2 p = (vUv - 0.5) * 2.0;
          float r = length(p);
          float ang = atan(p.y, p.x);

          float ringR = 0.308;
          float distFromRing = abs(r - ringR);
          float photonRing = exp(-distFromRing * 38.0) * 1.1;

          float verticalWeight = pow(abs(sin(ang)), 1.5);
          float bentArc = exp(-abs(r - (ringR + 0.052 * verticalWeight)) * 14.5) * (0.3 + 0.65 * verticalWeight);
          float outerHalo = exp(-max(0.0, r - ringR) * 4.8) * smoothstep(ringR - 0.03, ringR + 0.03, r) * 0.42;
          float shimmer = 0.88 + 0.12 * sin(ang * 5.0 - uTime * 1.4) * cos(r * 16.0 - uTime * 0.9);

          vec3 colIndigo = vec3(0.32, 0.38, 0.88);
          vec3 colRose = vec3(0.86, 0.52, 0.78);
          vec3 colViolet = vec3(0.54, 0.34, 0.92);

          vec3 col = mix(colViolet, colRose, 0.42 + 0.38 * sin(ang * 2.0 + uTime * 0.35));
          col = mix(col, colIndigo, 0.35 + uHover * 0.2 + uTransition * 0.25);
          col = mix(col, vec3(0.98, 0.95, 1.0), clamp(photonRing * 0.72, 0.0, 1.0));

          float intensity = (photonRing + bentArc * 0.75 + outerHalo) * shimmer;
          intensity *= smoothstep(0.245, 0.298, r);
          intensity *= smoothstep(0.96, 0.65, r);

          float boost = 1.0 + uPulse * 1.0 + uHover * 0.25 + uTransition * 0.9;
          gl_FragColor = vec4(col * intensity * boost * 0.9, clamp(intensity * boost * 0.85, 0.0, 0.9));
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.materials.push(this.lensingMat);
    this.lensingMesh = new THREE.Mesh(lensGeo, this.lensingMat);
    this.lensingMesh.renderOrder = 4;
    this.blackHoleGroup.add(this.lensingMesh);

    // 4. Subtle Periodic Gravitational Energy Waves / Distortion Ripples around Black Hole
    const waveGeo = new THREE.RingGeometry(0.94, 1.0, this.profile.isMobile ? 48 : 96);
    this.geometries.push(waveGeo);
    const waveCount = this.profile.isMobile ? 1 : 3;
    for (let i = 0; i < waveCount; i++) {
      const waveMat = new THREE.ShaderMaterial({
        uniforms: {
          uAlpha: { value: 0 },
        },
        vertexShader: `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform float uAlpha;
          varying vec2 vUv;
          void main() {
            vec3 col = mix(vec3(0.45, 0.34, 0.88), vec3(0.84, 0.68, 0.96), vUv.x);
            gl_FragColor = vec4(col, uAlpha);
          }
        `,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      });
      this.materials.push(waveMat);
      const waveMesh = new THREE.Mesh(waveGeo, waveMat);
      this.blackHoleGroup.add(waveMesh);
      this.gravWaves.push({ mesh: waveMesh, mat: waveMat, phase: i / waveCount });
    }

    // 5. Gravitational Pulse Shockwave Ring (click / 01:48 climax transition)
    const pulseGeo = new THREE.RingGeometry(0.85, 1.0, this.profile.isMobile ? 64 : 96);
    this.geometries.push(pulseGeo);
    this.pulseRingMat = new THREE.ShaderMaterial({
      uniforms: {
        uAlpha: { value: 0 },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uAlpha;
        varying vec2 vUv;
        void main() {
          vec3 col = mix(vec3(0.62, 0.50, 1.0), vec3(0.96, 0.72, 0.92), vUv.x);
          gl_FragColor = vec4(col * 1.25, uAlpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    this.materials.push(this.pulseRingMat);
    this.pulseRingMesh = new THREE.Mesh(pulseGeo, this.pulseRingMat);
    this.pulseRingMesh.visible = false;
    this.blackHoleGroup.add(this.pulseRingMesh);

    // 6. Invisible click proxy sphere for effortless mouse & touch raycasting
    const proxyGeo = new THREE.SphereGeometry(4.4, 16, 16);
    this.geometries.push(proxyGeo);
    const proxyMat = new THREE.MeshBasicMaterial({ visible: false });
    this.materials.push(proxyMat);
    this.clickProxyMesh = new THREE.Mesh(proxyGeo, proxyMat);
    this.blackHoleGroup.add(this.clickProxyMesh);

    this.scene.add(this.blackHoleGroup);
  }

  private buildInwardAccretionStream(glowTex: THREE.CanvasTexture): void {
    const count = this.profile.isLowEnd ? 60 : this.profile.isMobile ? 95 : 380;
    this.inwardPositions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);

    for (let i = 0; i < count; i++) {
      const baseRadius = 4.2 + Math.random() * 15.5;
      const angle = Math.random() * Math.PI * 2;
      const y = (Math.random() - 0.5) * 3.4;
      this.inwardParticles.push({
        angle,
        radius: baseRadius,
        y,
        speed: 0.32 + Math.random() * 0.58,
        baseRadius,
      });

      this.inwardPositions[i * 3] = Math.cos(angle) * baseRadius;
      this.inwardPositions[i * 3 + 1] = y;
      this.inwardPositions[i * 3 + 2] = Math.sin(angle) * baseRadius;

      const c =
        i % 3 === 0
          ? new THREE.Color('#b69cff')
          : i % 3 === 1
            ? new THREE.Color('#e698cf')
            : new THREE.Color('#f4f0ff');
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.inwardPositions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    this.geometries.push(geo);

    const mat = new THREE.PointsMaterial({
      size: 0.3,
      map: glowTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.materials.push(mat);

    this.inwardPoints = new THREE.Points(geo, mat);
    this.scene.add(this.inwardPoints);
  }

  private buildCouplePhotoOrbit(): void {
    const maxAniso = Math.min(this.profile.isMobile ? 2 : 8, this.renderer.capabilities.getMaxAnisotropy());
    const unitPlane = new THREE.PlaneGeometry(1, 1);
    const unitBox = new THREE.BoxGeometry(1, 1, 1);
    this.geometries.push(unitPlane, unitBox);

    // Elegant slim pearl-white & soft-violet glowing frame
    const frameMat = new THREE.MeshStandardMaterial({
      color: 0xf4efff,
      emissive: 0x6f4ac7,
      emissiveIntensity: 0.42,
      metalness: 0.72,
      roughness: 0.28,
    });
    this.materials.push(frameMat);

    // 1. Luminous delicate elliptical orbit guide rings for each of the 3 Saturn-like layers
    const ringSegs = this.profile.isMobile ? 72 : 120;
    const guideColors = [0xe2c8ff, 0xc9a8ff, 0xa892f8];
    ORBIT_LAYERS.forEach((layer, li) => {
      const pts: number[] = [];
      for (let s = 0; s < ringSegs; s++) {
        const ang = (s / ringSegs) * Math.PI * 2;
        evalEllipticalOrbit(ang, layer.rx, layer.rz, layer.tiltX, layer.tiltZ, 0, _v1);
        pts.push(_v1.x, _v1.y, _v1.z);
      }
      const gGeo = new THREE.BufferGeometry();
      gGeo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      this.geometries.push(gGeo);

      const gMat = new THREE.LineBasicMaterial({
        color: guideColors[li % guideColors.length],
        transparent: true,
        opacity: li === 0 ? 0.44 : li === 1 ? 0.36 : 0.28,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      this.materials.push(gMat);
      this.orbitGuideMats.push(gMat);

      const loop = new THREE.LineLoop(gGeo, gMat);
      this.scene.add(loop);
      this.orbitGuideLines.push(loop);
    });

    // 2. Distribute all 19 original couple photos evenly across the 3 elliptical orbit layers
    // Layer 0: 6 photos, Layer 1: 7 photos, Layer 2: 6 photos
    const layerCounts = [6, 7, 6];
    const layerOffsets = [0.15, 0.58, 0.95];

    const photoVertexShader = `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `;
    // Bright, crisp, undistorted rounded-corner photo shader with slim luminous lavender-white border
    // Never darkens or dims original photo colors!
    const photoFragmentShader = `
      uniform sampler2D uMap;
      uniform float uHasMap;
      uniform float uDepthFactor;
      uniform float uFocus;
      uniform float uLyricodeDim;
      varying vec2 vUv;

      float roundedBoxSDF(vec2 p, vec2 b, float r) {
        vec2 q = abs(p) - b + vec2(r);
        return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
      }

      void main() {
        vec2 p = vUv - 0.5;
        float sdf = roundedBoxSDF(p, vec2(0.49, 0.49), 0.055);
        if (sdf > 0.0) discard;

        // Slim luminous white-lavender rounded border
        float borderMask = smoothstep(-0.028, -0.008, sdf);
        vec2 innerUv = clamp((vUv - 0.024) / 0.952, 0.0, 1.0);

        vec3 col = uHasMap > 0.5
          ? texture2D(uMap, innerUv).rgb
          : mix(vec3(0.28, 0.18, 0.50), vec3(0.48, 0.28, 0.66), vUv.y);

        // Preserve vibrant original exposure; subtle lift on focus, gentle balance behind Lyricode text
        float exposure = mix(1.03, 1.10, uFocus) * (1.0 - uLyricodeDim * 0.18);
        col *= exposure;

        vec3 borderCol = mix(vec3(0.94, 0.88, 1.0), vec3(1.0, 0.82, 0.95), uFocus * 0.65 + vUv.x * 0.35);
        col = mix(col, borderCol, borderMask * (0.85 + uFocus * 0.15));

        // Smooth antialiased rounded outer edge
        float edgeAlpha = 1.0 - smoothstep(-0.007, 0.0, sdf);
        gl_FragColor = vec4(col, edgeAlpha);
      }
    `;

    COUPLE_PHOTOS.forEach((asset, index) => {
      let layerIndex = 0;
      let idxInLayer = index;
      if (index < layerCounts[0]) {
        layerIndex = 0;
        idxInLayer = index;
      } else if (index < layerCounts[0] + layerCounts[1]) {
        layerIndex = 1;
        idxInLayer = index - layerCounts[0];
      } else {
        layerIndex = 2;
        idxInLayer = index - layerCounts[0] - layerCounts[1];
      }
      const layer = ORBIT_LAYERS[layerIndex];
      const baseAngle = (idxInLayer / layerCounts[layerIndex]) * Math.PI * 2 + layerOffsets[layerIndex];

      const group = new THREE.Group();

      const photoMat = new THREE.ShaderMaterial({
        uniforms: {
          uMap: { value: null },
          uHasMap: { value: 0 },
          uDepthFactor: { value: 0 },
          uFocus: { value: 0 },
          uLyricodeDim: { value: 0 },
        },
        vertexShader: photoVertexShader,
        fragmentShader: photoFragmentShader,
        transparent: true,
        side: THREE.FrontSide,
      });
      this.materials.push(photoMat);

      const photoMesh = new THREE.Mesh(unitPlane, photoMat);
      photoMesh.position.z = 0.028;
      photoMesh.userData.photoIndex = index;
      group.add(photoMesh);

      const backMesh = new THREE.Mesh(unitPlane, photoMat);
      backMesh.position.z = -0.028;
      backMesh.rotation.y = Math.PI;
      backMesh.userData.photoIndex = index;
      group.add(backMesh);

      this.clickablePhotos.push(photoMesh, backMesh);

      // Hide rectangular box frame bars since rounded luminous border is rendered crisply in shader
      const frameBars: THREE.Mesh[] = [];
      for (let b = 0; b < 4; b++) {
        const bar = new THREE.Mesh(unitBox, frameMat);
        bar.visible = false;
        group.add(bar);
        frameBars.push(bar);
      }

      // Soft, refined violet & pearl-white aura behind each frame (subtle glow, not harsh neon)
      const haloMat = new THREE.ShaderMaterial({
        uniforms: {
          uFocus: { value: 0 },
          uTime: { value: 0 },
          uSeed: { value: index * 0.7 },
          uDepthFactor: { value: 0 },
        },
        vertexShader: `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform float uFocus;
          uniform float uTime;
          uniform float uSeed;
          uniform float uDepthFactor;
          varying vec2 vUv;
          void main() {
            vec2 d = abs(vUv - 0.5) * 2.0;
            float boxDist = length(max(d - vec2(0.56), 0.0));
            float glow = exp(-boxDist * 6.0) * smoothstep(1.0, 0.48, max(d.x, d.y));
            float pulse = 0.88 + 0.12 * sin(uTime * 1.4 + uSeed);
            vec3 violet = vec3(0.62, 0.45, 0.96);
            vec3 pearl = vec3(0.95, 0.90, 1.0);
            vec3 rose = vec3(0.88, 0.62, 0.84);
            vec3 col = mix(violet, mix(pearl, rose, 0.35), 0.35 + uFocus * 0.45);
            float alpha = glow * (0.24 + uFocus * 0.44) * pulse * (1.0 - uDepthFactor * 0.35);
            gl_FragColor = vec4(col * (0.95 + uFocus * 0.45), alpha);
          }
        `,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      });
      this.materials.push(haloMat);
      const haloMesh = new THREE.Mesh(unitPlane, haloMat);
      haloMesh.position.z = -0.045;
      group.add(haloMesh);

      const item: OrbitPhotoItem = {
        id: asset.id,
        layerIndex,
        group,
        photoMesh,
        backMesh,
        frameBars,
        haloMesh,
        haloMat,
        photoMat,
        baseAngle,
        rx: layer.rx,
        rz: layer.rz,
        angularSpeed: layer.speed,
        tiltX: layer.tiltX,
        tiltZ: layer.tiltZ,
        yAmp: layer.yAmp,
        yPhase: index * 0.9,
        layerScale: layer.scale,
        aspect: 0.78,
        focusAmount: 0,
        glideAmount: 0,
        worldPos: new THREE.Vector3(),
      };

      this.applyPhotoAspect(item, item.aspect);
      this.photoOrbitGroup.add(group);
      this.photoItems.push(item);

      // Staggered lazy texture loading: avoids 19 simultaneous network/decode/GPU spikes on mobile
      const loadPhotoTexture = () => {
        if (this.disposed) return;
        const imgEl = new Image();
        imgEl.decoding = 'async';
        imgEl.crossOrigin = 'anonymous';
        imgEl.onload = () => {
          if (this.disposed) return;
          const tex = createResizedPhotoTexture(imgEl, this.profile.maxPhotoTextureSize, maxAniso);
          this.textures.push(tex);

          photoMat.uniforms.uMap.value = tex;
          photoMat.uniforms.uHasMap.value = 1;

          if (imgEl.naturalWidth > 0 && imgEl.naturalHeight > 0) {
            item.aspect = imgEl.naturalWidth / imgEl.naturalHeight;
            this.applyPhotoAspect(item, item.aspect);
          }
        };
        imgEl.src = asset.src;
      };

      const batchDelay = this.profile.isMobile ? Math.floor(index / 3) * 220 : Math.floor(index / 6) * 80;
      if (batchDelay === 0) {
        loadPhotoTexture();
      } else {
        const timerId = window.setTimeout(loadPhotoTexture, batchDelay);
        this.lazyLoadTimers.push(timerId);
      }
    });

    this.scene.add(this.photoOrbitGroup);

    // 3. Thin luminous radial lines connecting the photo orbits to the Black Hole (1 draw call, updated in-place)
    const total = this.photoItems.length;
    this.tetherPositions = new Float32Array(total * 2 * 3);
    const tetherColors = new Float32Array(total * 2 * 3);
    const colNearBh = new THREE.Color('#b69cff');
    const colNearPhoto = new THREE.Color('#f0e6ff');
    for (let i = 0; i < total; i++) {
      // Vertex 0: near black hole rim
      tetherColors[i * 6] = colNearBh.r * 0.45;
      tetherColors[i * 6 + 1] = colNearBh.g * 0.45;
      tetherColors[i * 6 + 2] = colNearBh.b * 0.45;
      // Vertex 1: at photo position
      tetherColors[i * 6 + 3] = colNearPhoto.r * 0.85;
      tetherColors[i * 6 + 4] = colNearPhoto.g * 0.85;
      tetherColors[i * 6 + 5] = colNearPhoto.b * 0.85;
    }
    const tetherGeo = new THREE.BufferGeometry();
    tetherGeo.setAttribute('position', new THREE.BufferAttribute(this.tetherPositions, 3));
    tetherGeo.setAttribute('color', new THREE.BufferAttribute(tetherColors, 3));
    this.geometries.push(tetherGeo);

    this.tetherMat = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.14,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.materials.push(this.tetherMat);
    this.tetherLine = new THREE.LineSegments(tetherGeo, this.tetherMat);
    this.tetherLine.frustumCulled = false;
    this.scene.add(this.tetherLine);
  }

  private buildCosmicFireflies(glowTex: THREE.CanvasTexture): void {
    const count = this.profile.isLowEnd ? 30 : this.profile.isMobile ? 48 : 190;
    this.fireflyPositions = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const phases = new Float32Array(count);
    const colors = new Float32Array(count * 3);

    const palette = [
      new THREE.Color('#fff5ff'),
      new THREE.Color('#c8b0ff'),
      new THREE.Color('#f0a8d8'),
      new THREE.Color('#b6d4ff'),
    ];

    for (let i = 0; i < count; i++) {
      const layerIndex = i % ORBIT_LAYERS.length;
      const layer = ORBIT_LAYERS[layerIndex];
      this.fireflies.push({
        layerIndex,
        angle: Math.random() * Math.PI * 2,
        radiusOffset: (Math.random() - 0.5) * 2.4,
        yOffset: (Math.random() - 0.5) * 1.8,
        speed: layer.speed * (1.2 + Math.random() * 1.4),
        phase: Math.random() * Math.PI * 2,
      });

      sizes[i] = 2.6 + Math.random() * 4.2;
      phases[i] = Math.random() * Math.PI * 2;
      const c = palette[i % palette.length];
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.fireflyPositions, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    geo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    this.geometries.push(geo);

    this.fireflyMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uMap: { value: glowTex },
        uPixelRatio: { value: this.renderer.getPixelRatio() },
        uOpacity: { value: 0.72 },
      },
      vertexShader: `
        attribute float aSize;
        attribute float aPhase;
        attribute vec3 aColor;
        uniform float uTime;
        uniform float uPixelRatio;
        varying vec3 vColor;
        varying float vGlow;
        void main() {
          vColor = aColor;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          float dist = max(6.0, -mv.z);
          gl_PointSize = clamp(aSize * uPixelRatio * (38.0 / dist), 1.5, 16.0);
          vGlow = 0.35 + 0.65 * pow(0.5 + 0.5 * sin(uTime * 2.1 + aPhase), 2.0);
        }
      `,
      fragmentShader: `
        uniform sampler2D uMap;
        uniform float uOpacity;
        varying vec3 vColor;
        varying float vGlow;
        void main() {
          vec4 tex = texture2D(uMap, gl_PointCoord);
          gl_FragColor = vec4(vColor * (1.0 + vGlow * 0.4), tex.a * vGlow * uOpacity);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.materials.push(this.fireflyMat);

    this.fireflyPoints = new THREE.Points(geo, this.fireflyMat);
    this.fireflyPoints.frustumCulled = false;
    this.scene.add(this.fireflyPoints);
  }

  private buildMeteors(): void {
    // Slender glowing shooting star streaks flying across the deep background behind the photo orbits
    const planeGeo = new THREE.PlaneGeometry(1, 0.14);
    this.geometries.push(planeGeo);

    const configs = [
      { start: [-58, 28, -56], dir: [0.88, -0.44, 0.18], len: 13.5, speed: 56, offset: 0.6, period: 5.4 },
      { start: [54, 34, -64], dir: [-0.84, -0.50, 0.20], len: 15.0, speed: 62, offset: 2.1, period: 6.2 },
      { start: [-46, -12, -70], dir: [0.91, -0.34, 0.24], len: 12.0, speed: 52, offset: 3.4, period: 5.8 },
      { start: [62, 18, -52], dir: [-0.90, -0.40, 0.16], len: 14.0, speed: 60, offset: 4.5, period: 6.8 },
      { start: [-36, 42, -78], dir: [0.76, -0.62, 0.19], len: 16.0, speed: 65, offset: 1.2, period: 7.4 },
      { start: [38, 38, -68], dir: [-0.80, -0.56, 0.21], len: 13.0, speed: 58, offset: 5.2, period: 6.5 },
    ];
    const activeConfigs = this.profile.isMobile ? configs.slice(0, 3) : configs;

    for (const cfg of activeConfigs) {
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uOpacity: { value: 0 },
        },
        vertexShader: `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform float uOpacity;
          varying vec2 vUv;
          void main() {
            // Bright pearl-white meteor head at vUv.x = 1.0 tapering into a delicate violet-blue tail at 0.0
            float head = smoothstep(0.75, 1.0, vUv.x);
            float tail = pow(clamp(vUv.x, 0.0, 1.0), 2.4);
            float coreY = exp(-abs(vUv.y - 0.5) * 9.5);
            vec3 col = mix(vec3(0.55, 0.48, 0.98), vec3(1.0, 0.96, 1.0), head);
            float alpha = tail * coreY * uOpacity;
            gl_FragColor = vec4(col * (1.2 + head * 0.9), alpha);
          }
        `,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      });
      this.materials.push(mat);

      const mesh = new THREE.Mesh(planeGeo, mat);
      mesh.scale.set(cfg.len, 1, 1);
      mesh.visible = false;
      this.scene.add(mesh);

      const dir = new THREE.Vector3(cfg.dir[0], cfg.dir[1], cfg.dir[2]).normalize();
      this.meteors.push({
        mesh,
        mat,
        startPos: new THREE.Vector3(cfg.start[0], cfg.start[1], cfg.start[2]),
        dir,
        length: cfg.len,
        speed: cfg.speed,
        cycleOffset: cfg.offset,
        cyclePeriod: cfg.period,
      });
    }
  }

  private buildAbstractCosmicHeart(glowTex: THREE.CanvasTexture): void {
    // Ethereal, abstract volumetric stardust heart silhouette surrounding the black hole (01:15 - 01:43)
    const count = this.profile.isLowEnd ? 90 : this.profile.isMobile ? 130 : 440;
    const scatterPos = new Float32Array(count * 3);
    const heartPos = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const phases = new Float32Array(count);
    const colors = new Float32Array(count * 3);

    const palette = [
      new THREE.Color('#f7ecff'),
      new THREE.Color('#c8a8ff'),
      new THREE.Color('#e694c8'),
      new THREE.Color('#9c7cff'),
    ];

    for (let i = 0; i < count; i++) {
      // Scattered initial stardust shell
      const sa = Math.random() * Math.PI * 2;
      const sr = 12 + Math.random() * 24;
      scatterPos[i * 3] = Math.cos(sa) * sr;
      scatterPos[i * 3 + 1] = (Math.random() - 0.5) * 18;
      scatterPos[i * 3 + 2] = Math.sin(sa) * sr;

      // Parametric heart curve with organic 3D cosmic ribbon dispersion (abstract, never cartoonish)
      const t = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.08;
      const sinT = Math.sin(t);
      const hx = 16 * sinT * sinT * sinT;
      const hy = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);

      // Scale so the abstract heart gracefully frames the black hole (~11-12 units across)
      const scale = 0.58 + (Math.random() - 0.5) * 0.09;
      const spreadX = (Math.random() - 0.5) * 1.15;
      const spreadY = (Math.random() - 0.5) * 1.15;
      const spreadZ = (Math.random() - 0.5) * 3.4 + Math.sin(t * 2.0) * 1.2;

      heartPos[i * 3] = hx * scale + spreadX;
      heartPos[i * 3 + 1] = (hy + 1.8) * scale + spreadY;
      heartPos[i * 3 + 2] = spreadZ;

      sizes[i] = 2.6 + Math.pow(Math.random(), 1.8) * 5.2;
      phases[i] = Math.random() * Math.PI * 2;

      const c = palette[i % palette.length];
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(scatterPos, 3));
    geo.setAttribute('aHeartPos', new THREE.BufferAttribute(heartPos, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    geo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    this.geometries.push(geo);

    this.heartMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uForm: { value: 0 }, // 0 = scattered, 1 = formed abstract heart silhouette
        uPullIn: { value: 0 }, // 0 -> 1 swirling inward into black hole during 01:43-01:48 climax
        uOpacity: { value: 0 },
        uMap: { value: glowTex },
        uPixelRatio: { value: this.renderer.getPixelRatio() },
      },
      vertexShader: `
        attribute vec3 aHeartPos;
        attribute float aSize;
        attribute float aPhase;
        attribute vec3 aColor;
        uniform float uTime;
        uniform float uForm;
        uniform float uPullIn;
        uniform float uPixelRatio;
        varying vec3 vColor;
        varying float vTwinkle;
        void main() {
          vColor = aColor;
          // Smooth organic gather from scattered stardust into abstract heart silhouette
          vec3 p = mix(position, aHeartPos, uForm);

          // Gentle ethereal breathing & drift
          float breath = 1.0 + 0.03 * sin(uTime * 1.1 + aPhase);
          p *= breath;
          p.y += sin(uTime * 0.7 + aPhase) * 0.22;

          // During 01:43-01:48 climax, swirl gracefully inward toward the Black Hole
          if (uPullIn > 0.001) {
            float swirlAng = uPullIn * 3.8 + aPhase * 0.35;
            float cs = cos(swirlAng);
            float sn = sin(swirlAng);
            vec2 xz = vec2(p.x * cs - p.z * sn, p.x * sn + p.z * cs);
            p.x = xz.x;
            p.z = xz.y;
            p *= (1.0 - uPullIn * 0.88);
          }

          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          float dist = max(6.0, -mv.z);
          gl_PointSize = clamp(aSize * uPixelRatio * (40.0 / dist), 1.4, 18.0);
          vTwinkle = 0.52 + 0.48 * sin(uTime * 1.9 + aPhase);
        }
      `,
      fragmentShader: `
        uniform sampler2D uMap;
        uniform float uOpacity;
        varying vec3 vColor;
        varying float vTwinkle;
        void main() {
          vec4 tex = texture2D(uMap, gl_PointCoord);
          gl_FragColor = vec4(vColor * (1.05 + 0.35 * vTwinkle), tex.a * vTwinkle * uOpacity);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.materials.push(this.heartMat);

    this.heartPoints = new THREE.Points(geo, this.heartMat);
    this.heartPoints.visible = false;
    this.heartPoints.frustumCulled = false;
    this.scene.add(this.heartPoints);
  }

  private applyPhotoAspect(item: OrbitPhotoItem, aspect: number): void {
    const maxDim = 2.65 * item.layerScale;
    let w: number;
    let h: number;
    if (aspect >= 1) {
      w = maxDim;
      h = maxDim / aspect;
    } else {
      h = maxDim;
      w = maxDim * aspect;
    }

    item.photoMesh.scale.set(w, h, 1);
    item.backMesh.scale.set(w, h, 1);
    item.haloMesh.scale.set(w * 1.38, h * 1.38, 1);

    // Slim, refined border thickness
    const t = 0.042;
    const d = 0.068;
    const [top, bottom, left, right] = item.frameBars;
    top.scale.set(w + t * 2, t, d);
    top.position.set(0, h / 2 + t / 2, 0);

    bottom.scale.set(w + t * 2, t, d);
    bottom.position.set(0, -(h / 2 + t / 2), 0);

    left.scale.set(t, h, d);
    left.position.set(-(w / 2 + t / 2), 0, 0);

    right.scale.set(t, h, d);
    right.position.set(w / 2 + t / 2, 0, 0);
  }

  private buildNeonLightBeam(glowTex: THREE.CanvasTexture): void {
    for (let i = 0; i <= this.beamSegments; i++) {
      this.beamSamplePoints.push(new THREE.Vector3());
    }

    const initialCurve = new THREE.LineCurve3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, 1));
    const coreGeo = new THREE.TubeGeometry(initialCurve, this.beamSegments, 0.038, 6, false);
    const outerGeo = new THREE.TubeGeometry(initialCurve, this.beamSegments, 0.13, 6, false);
    this.geometries.push(coreGeo, outerGeo);

    const beamVertexShader = `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `;

    // Refined deep-space pearl-white / soft-violet / romantic-rose light beam (less harsh neon)
    this.beamCoreMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uProgress: { value: 0 },
        uOpacity: { value: 0 },
      },
      vertexShader: beamVertexShader,
      fragmentShader: `
        uniform float uTime;
        uniform float uProgress;
        uniform float uOpacity;
        varying vec2 vUv;
        void main() {
          float headMask = smoothstep(uProgress + 0.02, uProgress - 0.06, vUv.x);
          float tailFade = smoothstep(0.0, 0.08, vUv.x);
          float pulse = 0.78 + 0.22 * sin(vUv.x * 20.0 - uTime * 7.5);
          float tipGlow = exp(-abs(vUv.x - uProgress) * 26.0) * 1.15;
          vec3 col = mix(vec3(0.72, 0.60, 1.0), vec3(0.95, 0.70, 0.90), vUv.x);
          col = mix(col, vec3(1.0), 0.52 + tipGlow * 0.4);
          float a = headMask * tailFade * uOpacity;
          if (a < 0.005) discard;
          gl_FragColor = vec4(col * (1.08 + pulse * 0.35 + tipGlow), a);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.beamOuterMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uProgress: { value: 0 },
        uOpacity: { value: 0 },
      },
      vertexShader: beamVertexShader,
      fragmentShader: `
        uniform float uTime;
        uniform float uProgress;
        uniform float uOpacity;
        varying vec2 vUv;
        void main() {
          float headMask = smoothstep(uProgress + 0.03, uProgress - 0.08, vUv.x);
          float tailFade = smoothstep(0.0, 0.1, vUv.x);
          float wave = 0.7 + 0.3 * sin(vUv.x * 14.0 - uTime * 5.5);
          vec3 col = mix(vec3(0.52, 0.40, 0.96), vec3(0.88, 0.52, 0.80), vUv.x);
          float a = headMask * tailFade * uOpacity * 0.36 * wave;
          if (a < 0.004) discard;
          gl_FragColor = vec4(col * 1.15, a);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.materials.push(this.beamCoreMat, this.beamOuterMat);

    this.beamLineMesh = new THREE.Mesh(coreGeo, this.beamCoreMat);
    this.beamOuterMesh = new THREE.Mesh(outerGeo, this.beamOuterMat);
    this.beamLineMesh.frustumCulled = false;
    this.beamOuterMesh.frustumCulled = false;
    this.beamLineMesh.visible = false;
    this.beamOuterMesh.visible = false;
    this.scene.add(this.beamOuterMesh);
    this.scene.add(this.beamLineMesh);

    const spriteMat = new THREE.SpriteMaterial({
      map: glowTex,
      color: 0xf4e8ff,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.materials.push(spriteMat);
    this.beamHeadSprite = new THREE.Sprite(spriteMat);
    this.beamHeadSprite.scale.setScalar(1.2);
    this.beamHeadSprite.visible = false;
    this.scene.add(this.beamHeadSprite);
  }

  private updateBeamGeometry(endPoint: THREE.Vector3, progress: number, opacity: number): void {
    const visible = opacity > 0.01 && progress > 0.01;
    this.beamLineMesh.visible = visible;
    this.beamOuterMesh.visible = visible;
    this.beamHeadSprite.visible = visible;
    if (!visible) return;

    _beamStart.set(0, 0, 0);
    _beamEnd.copy(endPoint);
    _beamMid.copy(_beamStart).add(_beamEnd).multiplyScalar(0.5);
    _beamMid.y += 2.3 + Math.sin(this.simTime * 1.3) * 0.3;

    const segs = this.beamSegments;
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const inv = 1 - t;
      this.beamSamplePoints[i].set(
        inv * inv * _beamStart.x + 2 * inv * t * _beamMid.x + t * t * _beamEnd.x,
        inv * inv * _beamStart.y + 2 * inv * t * _beamMid.y + t * t * _beamEnd.y,
        inv * inv * _beamStart.z + 2 * inv * t * _beamMid.z + t * t * _beamEnd.z,
      );
    }

    this.deformTubeInPlace(this.beamLineMesh.geometry, 0.038);
    this.deformTubeInPlace(this.beamOuterMesh.geometry, 0.13);

    const tp = clamp01(progress);
    const invP = 1 - tp;
    _beamTip.set(
      invP * invP * _beamStart.x + 2 * invP * tp * _beamMid.x + tp * tp * _beamEnd.x,
      invP * invP * _beamStart.y + 2 * invP * tp * _beamMid.y + tp * tp * _beamEnd.y,
      invP * invP * _beamStart.z + 2 * invP * tp * _beamMid.z + tp * tp * _beamEnd.z,
    );
    this.beamHeadSprite.position.copy(_beamTip);
    const headScale = 1.0 + 0.25 * Math.sin(this.simTime * 8.0);
    this.beamHeadSprite.scale.setScalar(headScale);
    (this.beamHeadSprite.material as THREE.SpriteMaterial).opacity = opacity * (tp < 0.99 ? 0.92 : 0.65);

    this.beamCoreMat.uniforms.uTime.value = this.simTime;
    this.beamCoreMat.uniforms.uProgress.value = tp;
    this.beamCoreMat.uniforms.uOpacity.value = opacity;

    this.beamOuterMat.uniforms.uTime.value = this.simTime;
    this.beamOuterMat.uniforms.uProgress.value = tp;
    this.beamOuterMat.uniforms.uOpacity.value = opacity;
  }

  private deformTubeInPlace(geometry: THREE.BufferGeometry, radius: number): void {
    const posAttr = geometry.attributes.position as THREE.BufferAttribute;
    const radialSegs = 6;
    const segs = this.beamSegments;
    let vIdx = 0;

    for (let i = 0; i <= segs; i++) {
      const p = this.beamSamplePoints[i];
      const pNext = this.beamSamplePoints[Math.min(segs, i + 1)];
      const pPrev = this.beamSamplePoints[Math.max(0, i - 1)];

      _v1.subVectors(pNext, pPrev).normalize();
      _v2.crossVectors(_v1, _upVec);
      if (_v2.lengthSq() < 0.0001) _v2.set(1, 0, 0);
      else _v2.normalize();
      _v3.crossVectors(_v1, _v2).normalize();

      const taper = 0.62 + 0.42 * Math.sin((i / segs) * Math.PI);
      const r = radius * taper;

      for (let j = 0; j <= radialSegs; j++) {
        const phi = (j / radialSegs) * Math.PI * 2;
        const cs = Math.cos(phi) * r;
        const sn = Math.sin(phi) * r;
        posAttr.setXYZ(
          vIdx++,
          p.x + _v2.x * cs + _v3.x * sn,
          p.y + _v2.y * cs + _v3.y * sn,
          p.z + _v2.z * cs + _v3.z * sn,
        );
      }
    }
    posAttr.needsUpdate = true;
  }

  public triggerGravitationalPulse(): void {
    this.clickPulse = 1.0;
    this.pulseWaveProgress = 0.0;
    this.clickZoomSurge = 1.0;
  }

  private handlePointerMove(e: PointerEvent): void {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    this.pointerX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerY = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    this.pointerNDC.set(this.pointerX, this.pointerY);

    const state = this.getState();
    if (!state.isEntered || state.isModalOpen) {
      this.isHoveringBlackHole = false;
      this.isHoveringPhoto = false;
      this.renderer.domElement.style.cursor = 'default';
      return;
    }

    if (this.activePointers.has(e.pointerId)) {
      const prev = this.activePointers.get(e.pointerId)!;
      const dx = e.clientX - prev.x;
      const dy = e.clientY - prev.y;
      this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (this.activePointers.size === 1) {
        this.dragMoved = Math.hypot(e.clientX - this.dragStartX, e.clientY - this.dragStartY);
        const moveThresh = e.pointerType === 'touch' ? 6 : 4;
        if (this.dragMoved > moveThresh) {
          this.isDragging = true;
          const azimSens = e.pointerType === 'touch' ? 0.0086 : 0.0068;
          const polarSens = e.pointerType === 'touch' ? 0.0074 : 0.0062;
          this.userAzimuthTarget -= dx * azimSens;
          this.userPolarTarget = THREE.MathUtils.clamp(this.userPolarTarget - dy * polarSens, -1.5, 1.5);
          this.renderer.domElement.style.cursor = 'grabbing';
        }
      } else if (this.activePointers.size === 2) {
        this.wasPinching = true;
        this.isDragging = true;
        const pts = Array.from(this.activePointers.values());
        const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        if (this.lastPinchDist > 0 && dist > 0) {
          const ratio = this.lastPinchDist / dist;
          this.userZoomTarget = THREE.MathUtils.clamp(this.userZoomTarget * ratio, 0.25, 2.2);
        }
        this.lastPinchDist = dist;
      }
      return;
    }

    if (e.pointerType === 'touch' || this.profile.isMobile) return;

    const now = performance.now();
    if (now - this.lastHoverRaycast < 48) return;
    this.lastHoverRaycast = now;

    this.raycaster.setFromCamera(this.pointerNDC, this.camera);
    const photoHits = this.raycaster.intersectObjects(this.clickablePhotos, false);
    this.isHoveringPhoto = photoHits.length > 0;

    if (this.isHoveringPhoto) {
      this.isHoveringBlackHole = false;
      this.renderer.domElement.style.cursor = 'pointer';
    } else {
      const bhHits = this.raycaster.intersectObject(this.clickProxyMesh, false);
      this.isHoveringBlackHole = bhHits.length > 0;
      this.renderer.domElement.style.cursor = this.isHoveringBlackHole ? 'pointer' : 'grab';
    }
  }

  private handlePointerDown(e: PointerEvent): void {
    const state = this.getState();
    if (!state.isEntered || state.isModalOpen) return;

    this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.activePointers.size === 1) {
      this.dragStartX = e.clientX;
      this.dragStartY = e.clientY;
      this.dragMoved = 0;
      this.isDragging = false;
      this.wasPinching = false;
      this.lastPinchDist = 0;
    } else if (this.activePointers.size === 2) {
      this.wasPinching = true;
      const pts = Array.from(this.activePointers.values());
      this.lastPinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    }
  }

  private handlePointerUp(e: PointerEvent): void {
    if (!this.activePointers.has(e.pointerId)) return;
    this.activePointers.delete(e.pointerId);

    const state = this.getState();
    const tapTolerance = e.pointerType === 'touch' ? 14 : 8;
    const wasTap = !this.wasPinching && this.dragMoved < tapTolerance && this.activePointers.size === 0;
    this.isDragging = this.activePointers.size > 0;
    if (this.activePointers.size < 2) {
      this.lastPinchDist = 0;
    }

    if (!wasTap || !state.isEntered || state.isModalOpen) {
      this.renderer.domElement.style.cursor = this.isHoveringPhoto || this.isHoveringBlackHole ? 'pointer' : 'grab';
      return;
    }

    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    this.pointerNDC.set(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1,
    );

    this.raycaster.setFromCamera(this.pointerNDC, this.camera);

    const photoHits = this.raycaster.intersectObjects(this.clickablePhotos, false);
    if (photoHits.length > 0) {
      const idx = photoHits[0].object.userData.photoIndex;
      if (typeof idx === 'number') {
        this.onPhotoClick(idx);
        return;
      }
    }

    const bhHits = this.raycaster.intersectObject(this.clickProxyMesh, false);
    if (bhHits.length > 0) {
      this.triggerGravitationalPulse();
      this.onBlackHoleClick();
    }
  }

  private handleWheel(e: WheelEvent): void {
    const state = this.getState();
    if (!state.isEntered || state.isModalOpen) return;
    e.preventDefault();
    const zoomStep = 1 + Math.sign(e.deltaY) * Math.min(0.18, Math.abs(e.deltaY) * 0.0012);
    this.userZoomTarget = THREE.MathUtils.clamp(this.userZoomTarget * zoomStep, 0.25, 2.2);
  }

  private handleResize(): void {
    if (this.disposed) return;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.fov = w < h ? 55 : 45;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : this.profile.maxPixelRatio);
    const pr = this.renderer.getPixelRatio();
    this.starMat.uniforms.uPixelRatio.value = pr;
    this.dustMat.uniforms.uPixelRatio.value = pr;
    this.fireflyMat.uniforms.uPixelRatio.value = pr;
    this.heartMat.uniforms.uPixelRatio.value = pr;
  }

  private updateScene(dt: number): void {
    const state = this.getState();
    const audioTime = Math.max(0, state.audioTime);

    // Smooth pointer parallax
    this.smoothPointerX = THREE.MathUtils.damp(this.smoothPointerX, this.pointerX, 3.2, dt);
    this.smoothPointerY = THREE.MathUtils.damp(this.smoothPointerY, this.pointerY, 3.2, dt);

    // Decay click pulse & hover
    this.clickPulse = THREE.MathUtils.damp(this.clickPulse, 0, 1.45, dt);
    this.clickZoomSurge = THREE.MathUtils.damp(this.clickZoomSurge, 0, 1.65, dt);
    this.hoverGlow = THREE.MathUtils.damp(this.hoverGlow, this.isHoveringBlackHole ? 1 : 0, 5.0, dt);

    // =========================================================================
    // AUDIO-SYNCED PHASE WEIGHTS (00:00 -> 01:48 -> 04:12 -> Finale)
    // =========================================================================
    const inLyricode = audioTime >= TIMELINE.LYRICODE_START && audioTime < TIMELINE.FINALE_START;
    const inFinale = audioTime >= TIMELINE.FINALE_START;
    const isPortrait = this.camera.aspect < 0.95;

    // 00:00 - 00:20: Cosmic awakening ramp
    const introReveal = smoothstep(audioTime / 6.5);
    // 00:50 - 01:15: Meteor & circular light stream phase weight (with gentle tails)
    const meteorPhase =
      smoothstep((audioTime - (TIMELINE.PHASE_METEOR_START - 2.0)) / 3.5) *
      (1.0 - smoothstep((audioTime - (TIMELINE.PHASE_METEOR_END + 2.0)) / 5.0));
    // 01:15 - 01:43: Abstract cosmic heart formation
    const heartForm =
      audioTime >= TIMELINE.PHASE_HEART_START && audioTime < TIMELINE.LYRICODE_START + 0.8
        ? smoothstep((audioTime - TIMELINE.PHASE_HEART_START) / 14.0)
        : 0;
    // 01:43 - 01:48: Climax gravitational pull into Lyricode
    const climaxP =
      audioTime >= TIMELINE.PHASE_CLIMAX_START && audioTime < TIMELINE.LYRICODE_START + 1.4
        ? smoothstep((audioTime - TIMELINE.PHASE_CLIMAX_START) / (TIMELINE.LYRICODE_START - TIMELINE.PHASE_CLIMAX_START))
        : 0;
    const climaxFadeAfter =
      audioTime >= TIMELINE.LYRICODE_START
        ? 1.0 - smoothstep((audioTime - TIMELINE.LYRICODE_START) / 1.4)
        : 1.0;
    const climaxEnergy = climaxP * climaxFadeAfter;

    const distToTransition = Math.abs(audioTime - TIMELINE.LYRICODE_START);
    const transitionFlare =
      audioTime >= TIMELINE.PHASE_CLIMAX_START && audioTime <= TIMELINE.LYRICODE_START + 2.6
        ? Math.max(climaxEnergy * 0.7, Math.exp(-distToTransition * distToTransition * 0.45))
        : 0;
    const queuedAura = state.portalRequested && audioTime < TIMELINE.LYRICODE_START ? 0.28 : 0;

    // Shockwave ring on click or 01:48 transition
    if (this.pulseWaveProgress < 1) {
      this.pulseWaveProgress = Math.min(1, this.pulseWaveProgress + dt * 0.65);
      const scale = 2.6 + this.pulseWaveProgress * 17.5;
      this.pulseRingMesh.visible = true;
      this.pulseRingMesh.scale.setScalar(scale);
      this.pulseRingMesh.quaternion.copy(this.camera.quaternion);
      this.pulseRingMat.uniforms.uAlpha.value =
        Math.sin(this.pulseWaveProgress * Math.PI) * (1 - this.pulseWaveProgress) * 0.72;
    } else {
      this.pulseRingMesh.visible = false;
    }

    // Subtle continuous gravitational energy ripples around Black Hole
    for (let i = 0; i < this.gravWaves.length; i++) {
      const gw = this.gravWaves[i];
      const cyc = (audioTime * 0.14 + this.simTime * 0.04 + gw.phase) % 1.0;
      const rScale = 2.8 + cyc * 9.2;
      gw.mesh.scale.setScalar(rScale);
      gw.mesh.quaternion.copy(this.camera.quaternion);
      const waveAlpha = Math.sin(cyc * Math.PI) * (1.0 - cyc) * (0.14 + climaxEnergy * 0.2);
      gw.mat.uniforms.uAlpha.value = waveAlpha;
    }

    // Update Black Hole shaders
    const bhTransition = transitionFlare + climaxEnergy * 0.45;
    this.eventHorizonMat.uniforms.uPulse.value = this.clickPulse;
    this.eventHorizonMat.uniforms.uHover.value = this.hoverGlow + queuedAura;
    this.eventHorizonMat.uniforms.uTransition.value = bhTransition;

    this.accretionMat.uniforms.uTime.value = this.simTime + climaxEnergy * 0.4;
    this.accretionMat.uniforms.uPulse.value = this.clickPulse;
    this.accretionMat.uniforms.uHover.value = this.hoverGlow + queuedAura;
    this.accretionMat.uniforms.uTransition.value = bhTransition;

    this.lensingMat.uniforms.uTime.value = this.simTime;
    this.lensingMat.uniforms.uPulse.value = this.clickPulse;
    this.lensingMat.uniforms.uHover.value = this.hoverGlow + queuedAura;
    this.lensingMat.uniforms.uTransition.value = bhTransition;
    this.lensingMesh.quaternion.copy(this.camera.quaternion);

    // Update stars, volumetric dust & slow-drifting nebulae
    this.starMat.uniforms.uTime.value = this.simTime;
    this.starMat.uniforms.uOpacity.value = 0.45 + 0.55 * introReveal;
    this.dustMat.uniforms.uTime.value = this.simTime;
    this.dustMat.uniforms.uOpacity.value = (0.25 + 0.42 * introReveal) * (inLyricode ? 0.65 : 1.0);
    this.dustPoints.rotation.y = audioTime * 0.008 + this.simTime * 0.006;

    for (let i = 0; i < this.nebulaMeshes.length; i++) {
      this.nebulaMeshes[i].rotation.z += dt * (i % 2 === 0 ? 0.005 : -0.004);
    }

    // Update inward accretion particle stream (accelerates softly during climax 01:43-01:48)
    const pullFactor = 0.48 + this.clickPulse * 6.5 + climaxEnergy * 4.8 + transitionFlare * 2.8 + queuedAura * 1.2;
    for (let i = 0; i < this.inwardParticles.length; i++) {
      const p = this.inwardParticles[i];
      p.angle += dt * (p.speed * (1.1 + 7.5 / Math.max(2.6, p.radius)));
      p.radius -= dt * p.speed * pullFactor;
      if (p.radius < 2.5) {
        p.radius = 12.5 + Math.random() * 9.0;
        p.y = (Math.random() - 0.5) * 3.4;
      }
      const flatten = smoothstep((p.radius - 2.4) / 9.0);
      this.inwardPositions[i * 3] = Math.cos(p.angle) * p.radius;
      this.inwardPositions[i * 3 + 1] = p.y * flatten;
      this.inwardPositions[i * 3 + 2] = Math.sin(p.angle) * p.radius;
    }
    (this.inwardPoints.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;

    // Update Cosmic Fireflies orbiting smoothly along the 3 elliptical rings
    this.fireflyMat.uniforms.uTime.value = this.simTime;
    this.fireflyMat.uniforms.uOpacity.value =
      (0.32 + introReveal * 0.35 + meteorPhase * 0.32 + climaxEnergy * 0.25) * (inLyricode ? 0.5 : 1.0);
    const fireflyTighten = 1.0 - climaxEnergy * 0.22;
    for (let i = 0; i < this.fireflies.length; i++) {
      const f = this.fireflies[i];
      const layer = ORBIT_LAYERS[f.layerIndex];
      const ang = f.angle + audioTime * f.speed + this.simTime * 0.04;
      const rx = (layer.rx + f.radiusOffset) * fireflyTighten;
      const rz = (layer.rz + f.radiusOffset * 0.8) * fireflyTighten;
      const yBob = f.yOffset + Math.sin(this.simTime * 1.1 + f.phase) * 0.45;
      evalEllipticalOrbit(ang, rx, rz, layer.tiltX, layer.tiltZ, yBob, _v1);
      this.fireflyPositions[i * 3] = _v1.x;
      this.fireflyPositions[i * 3 + 1] = _v1.y;
      this.fireflyPositions[i * 3 + 2] = _v1.z;
    }
    (this.fireflyPoints.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;

    // Update Distant Shooting Stars / Meteors (active in 00:50-01:15, plus occasional rare streaks)
    const meteorVisibility = Math.max(meteorPhase, inLyricode ? 0 : 0.18 * introReveal);
    for (let i = 0; i < this.meteors.length; i++) {
      const m = this.meteors[i];
      // Outside 00:50-01:15, only show the first 2 meteors rarely
      if (meteorPhase < 0.05 && i >= 2) {
        m.mesh.visible = false;
        continue;
      }
      const tMod = (audioTime + m.cycleOffset) % m.cyclePeriod;
      const activeDur = 1.35;
      if (tMod < activeDur && meteorVisibility > 0.02) {
        const p = tMod / activeDur;
        const travel = p * m.speed * activeDur;
        m.mesh.visible = true;
        m.mesh.position.copy(m.startPos).addScaledVector(m.dir, travel);
        // Align streak along direction of travel while facing camera softly
        _v1.copy(m.mesh.position).add(m.dir);
        _v2.subVectors(this.camera.position, m.mesh.position).normalize();
        _v3.crossVectors(m.dir, _v2).normalize();
        _v4.crossVectors(_v3, m.dir).normalize();
        _dummyMat.makeBasis(m.dir, _v3, _v4);
        m.mesh.quaternion.setFromRotationMatrix(_dummyMat);
        m.mat.uniforms.uOpacity.value = Math.sin(p * Math.PI) * meteorVisibility * 0.85;
      } else {
        m.mesh.visible = false;
      }
    }

    // Update Abstract Cosmic Heart Constellation (01:15 - 01:43 formation, 01:43 - 01:48 climax swirl)
    const showHeart = audioTime >= TIMELINE.PHASE_HEART_START - 0.5 && audioTime < TIMELINE.LYRICODE_START + 1.2;
    this.heartPoints.visible = showHeart;
    if (showHeart) {
      const fadeIn = smoothstep((audioTime - TIMELINE.PHASE_HEART_START) / 4.0);
      const fadeOut =
        audioTime >= TIMELINE.LYRICODE_START - 0.4
          ? 1.0 - smoothstep((audioTime - (TIMELINE.LYRICODE_START - 0.4)) / 1.4)
          : 1.0;
      this.heartMat.uniforms.uTime.value = this.simTime;
      this.heartMat.uniforms.uForm.value = heartForm;
      this.heartMat.uniforms.uPullIn.value = climaxP;
      this.heartMat.uniforms.uOpacity.value = fadeIn * fadeOut * 0.82;
      // Gently face toward the camera's azimuth so the abstract heart silhouette is always legible
      this.heartPoints.rotation.y = Math.atan2(this.camera.position.x, this.camera.position.z);
    }

    // Update elliptical orbit guide rings opacity
    for (let i = 0; i < this.orbitGuideMats.length; i++) {
      const baseOp = i === 0 ? 0.42 : i === 1 ? 0.35 : 0.26;
      this.orbitGuideMats[i].opacity =
        baseOp * introReveal * (inFinale ? 0.25 : inLyricode ? 0.35 : 1.0 + climaxEnergy * 0.9);
      const ringScale = 1.0 - climaxEnergy * 0.16;
      this.orbitGuideLines[i].scale.setScalar(ringScale);
    }

    // =========================================================================
    // SCENE 2 OCCASIONAL PHOTO GLIDE (00:20 - 01:43) & SCENE 3 BEAM PHOTO (01:48 - 04:12)
    // =========================================================================
    let scene2GlideIdx = -1;
    let scene2GlideWeight = 0;
    if (!inLyricode && !inFinale && audioTime >= TIMELINE.PHASE_SHOWCASE_START && audioTime < TIMELINE.PHASE_CLIMAX_START) {
      const elapsed2 = audioTime - TIMELINE.PHASE_SHOWCASE_START;
      const glideCycle = 8.0; // one photo glides forward every 8 seconds
      scene2GlideIdx = Math.floor(elapsed2 / glideCycle) % this.photoItems.length;
      const localT = elapsed2 % glideCycle;
      // Smooth glide forward (0..1.5s), hold near camera (1.5..4.6s), smoothly return to orbit (4.6..6.4s)
      if (localT < 1.5) {
        scene2GlideWeight = smoothstep(localT / 1.5);
      } else if (localT < 4.6) {
        scene2GlideWeight = 1.0;
      } else if (localT < 6.4) {
        scene2GlideWeight = 1.0 - smoothstep((localT - 4.6) / 1.8);
      }
      // Gently wind down glides as climax approaches
      scene2GlideWeight *= 1.0 - smoothstep((audioTime - (TIMELINE.PHASE_CLIMAX_START - 3.0)) / 3.0);
    }

    let activePhotoIdx = -1;
    let beamProgress = 0;
    let beamOpacity = 0;
    let photoFocusWeight = 0;
    let beamFollowWeight = 0;

    if (inLyricode && this.photoItems.length > 0) {
      const elapsed3 = audioTime - TIMELINE.LYRICODE_START;
      const cycleDur = TIMELINE.PHOTO_BEAM_CYCLE_SECONDS;
      activePhotoIdx = Math.floor(elapsed3 / cycleDur) % this.photoItems.length;
      const localT = elapsed3 % cycleDur;
      const preFinaleFade = clamp01((TIMELINE.FINALE_START - audioTime) / 1.2);

      if (localT < 1.6) {
        const p = smoothstep(localT / 1.6);
        beamProgress = p;
        beamOpacity = smoothstep(localT / 0.35) * preFinaleFade;
        beamFollowWeight = p;
        photoFocusWeight = smoothstep((localT - 0.8) / 0.8) * preFinaleFade;
      } else if (localT < 5.3) {
        beamProgress = 1.0;
        beamOpacity = 0.82 * preFinaleFade;
        beamFollowWeight = 1.0;
        photoFocusWeight = 1.0 * preFinaleFade;
      } else {
        const ret = smoothstep((localT - 5.3) / 2.0);
        beamProgress = 1.0;
        beamOpacity = Math.max(0, 1.0 - smoothstep((localT - 5.3) / 1.0)) * preFinaleFade;
        beamFollowWeight = 1.0 - ret;
        photoFocusWeight = (1.0 - ret) * preFinaleFade;
      }
    }

    // Finale swirl & Fibonacci 3D sphere constellation
    const finaleElapsed = inFinale ? audioTime - TIMELINE.FINALE_START : 0;
    const swirlRamp = inFinale ? smoothstep(finaleElapsed / 2.2) : 0;
    const swirlExtraAngle = inFinale
      ? finaleElapsed * 0.42 * swirlRamp + Math.min(finaleElapsed, 6.2) * 0.28
      : 0;

    // Smooth interactive user orbit & zoom damping
    const orbitDamp = 6.5;
    this.userAzimuth = THREE.MathUtils.damp(this.userAzimuth, this.userAzimuthTarget, orbitDamp, dt);
    this.userPolar = THREE.MathUtils.damp(this.userPolar, this.userPolarTarget, orbitDamp, dt);
    this.userZoom = THREE.MathUtils.damp(this.userZoom, this.userZoomTarget, orbitDamp, dt);

    const totalPhotos = this.photoItems.length;
    const goldenAngle = Math.PI * (3 - Math.sqrt(5));
    const sphereRadius = isPortrait ? 11.4 : 12.2;
    const sphereSlowSpin = inFinale ? this.simTime * 0.045 : 0;

    // Orbit tighten factor during 01:43-01:48 climax
    const orbitTighten = 1.0 - climaxEnergy * 0.16;
    const camDistToOrigin = this.camera.position.length();

    // Update all 19 hero couple photos along their 3 elliptical orbit rings
    for (let i = 0; i < totalPhotos; i++) {
      const item = this.photoItems[i];
      // Consistent, smooth elliptical orbital motion synced to audioTime
      const ang = item.baseAngle + audioTime * item.angularSpeed + this.simTime * 0.006 + swirlExtraAngle;
      const yBob = Math.sin(item.baseAngle * 2.0 + item.yPhase + this.simTime * 0.3) * item.yAmp;

      const curRx = THREE.MathUtils.lerp(item.rx * orbitTighten, isPortrait ? 11.2 : 12.2, swirlRamp);
      const curRz = THREE.MathUtils.lerp(item.rz * orbitTighten, isPortrait ? 11.2 : 12.2, swirlRamp);
      const curTiltX = THREE.MathUtils.lerp(item.tiltX, 0.0, swirlRamp);
      const curTiltZ = THREE.MathUtils.lerp(item.tiltZ, 0.0, swirlRamp);

      evalEllipticalOrbit(ang, curRx, curRz, curTiltX, curTiltZ, yBob, _v1);

      // Smoothly glide spotlighted photo closer to camera during Scene 2 (00:20 - 01:43)
      const targetGlide = i === scene2GlideIdx ? scene2GlideWeight : 0;
      item.glideAmount = THREE.MathUtils.damp(item.glideAmount, targetGlide, 3.6, dt);

      if (item.glideAmount > 0.002 && !inLyricode && !inFinale) {
        // Pull photo gently toward camera foreground sweet spot without covering the Black Hole center
        _v2.copy(this.camera.position).normalize();
        _tangentRight.crossVectors(_upVec, _v2).normalize();
        const sideSign = i % 2 === 0 ? 1 : -1;
        const glideDist = Math.max(10.5, camDistToOrigin * 0.56);
        _v3
          .copy(_v2)
          .multiplyScalar(glideDist)
          .addScaledVector(_tangentRight, sideSign * (isPortrait ? 2.2 : 4.2));
        _v3.y += isPortrait ? -1.4 : 0.4;
        _v1.lerp(_v3, item.glideAmount * 0.72);
      }

      // Finale Phase 2 one-by-one gather into 3D Fibonacci sphere
      let gatherP = 0;
      let arrivalGlow = 0;
      if (inFinale && audioTime >= TIMELINE.FINALE_GATHER_START) {
        const stagger = 0.46;
        const flyDur = 1.35;
        const startT = TIMELINE.FINALE_GATHER_START + i * stagger;
        const rawP = clamp01((audioTime - startT) / flyDur);
        gatherP = 1 - Math.pow(1 - rawP, 3);
        if (rawP > 0 && rawP < 1) {
          arrivalGlow = Math.sin(rawP * Math.PI) * 0.85;
        } else if (rawP >= 1) {
          arrivalGlow = 0.25 + 0.1 * Math.sin(this.simTime * 1.5 + i * 0.5);
        }
      }

      if (gatherP > 0.001) {
        const yNorm = 1 - ((i + 0.5) / totalPhotos) * 2;
        const latR = Math.sqrt(Math.max(0, 1 - yNorm * yNorm));
        const theta = i * goldenAngle + sphereSlowSpin;
        const breathe = 1 + Math.sin(this.simTime * 1.0 + i * 0.7) * 0.015;
        const rSph = sphereRadius * breathe;

        const gx = Math.cos(theta) * latR * rSph;
        const gy = yNorm * rSph;
        const gz = Math.sin(theta) * latR * rSph;

        const fx = THREE.MathUtils.lerp(_v1.x, gx, gatherP);
        const fy = THREE.MathUtils.lerp(_v1.y, gy, gatherP);
        const fz = THREE.MathUtils.lerp(_v1.z, gz, gatherP);
        const len = Math.hypot(fx, fy, fz) || 1;
        const targetLen = THREE.MathUtils.lerp(curRx, rSph, gatherP) + Math.sin(gatherP * Math.PI) * 1.8;
        const scaleR = targetLen / len;

        item.worldPos.set(fx * scaleR, fy * scaleR, fz * scaleR);
      } else {
        item.worldPos.copy(_v1);
      }

      item.group.position.copy(item.worldPos);

      // Focus amount (Scene 2 glide, Scene 3 Lyricode beam, or Finale arrival)
      const targetFocus = inFinale
        ? arrivalGlow
        : inLyricode
          ? i === activePhotoIdx
            ? photoFocusWeight
            : 0
          : item.glideAmount;
      item.focusAmount = THREE.MathUtils.damp(item.focusAmount, targetFocus, 4.2, dt);

      // Natural 3D scale (kept moderate in Lyricode so photo never overwhelms or covers lyrics!)
      const sphereScale = isPortrait ? 0.94 : 1.04;
      const baseScale = inFinale
        ? THREE.MathUtils.lerp(1.0, sphereScale, gatherP)
        : inLyricode
          ? 1.0 + item.focusAmount * 0.16
          : 1.0 + item.focusAmount * 0.22;
      item.group.scale.setScalar(baseScale);

      // CAMERA-FACING (Billboard) orientation with elegant subtle tilt so EVERY photo face is ALWAYS clearly visible (never edge-on!)
      _dummyMat.lookAt(this.camera.position, item.worldPos, _upVec);
      _dummyQuat.setFromRotationMatrix(_dummyMat);
      item.group.quaternion.copy(_dummyQuat);
      if (!inFinale && item.focusAmount < 0.8) {
        const gentleRoll = Math.sin(item.baseAngle * 2.0 + this.simTime * 0.35) * 0.055 * (1 - item.focusAmount);
        item.group.rotateZ(gentleRoll);
      }

      // Subtle Depth of Field: compute distance relative to Black Hole focal plane
      const distToCam = this.camera.position.distanceTo(item.worldPos);
      const depthFactor = clamp01((distToCam - (camDistToOrigin - 6.0)) / 28.0);

      item.photoMat.uniforms.uDepthFactor.value = inFinale ? depthFactor * 0.45 : depthFactor;
      item.photoMat.uniforms.uFocus.value = item.focusAmount;
      item.photoMat.uniforms.uLyricodeDim.value = inLyricode ? 1.0 : 0.0;

      item.haloMat.uniforms.uFocus.value = item.focusAmount;
      item.haloMat.uniforms.uTime.value = this.simTime;
      item.haloMat.uniforms.uDepthFactor.value = depthFactor;

      // Update thin radial light tether connecting Black Hole rim -> orbiting photo
      const lenPos = item.worldPos.length() || 1;
      const rimR = 3.1;
      this.tetherPositions[i * 6] = (item.worldPos.x / lenPos) * rimR;
      this.tetherPositions[i * 6 + 1] = (item.worldPos.y / lenPos) * rimR;
      this.tetherPositions[i * 6 + 2] = (item.worldPos.z / lenPos) * rimR;
      this.tetherPositions[i * 6 + 3] = item.worldPos.x;
      this.tetherPositions[i * 6 + 4] = item.worldPos.y;
      this.tetherPositions[i * 6 + 5] = item.worldPos.z;
    }

    (this.tetherLine.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    this.tetherMat.opacity = inFinale
      ? 0.05
      : inLyricode
        ? 0.06
        : (0.11 + introReveal * 0.05 + climaxEnergy * 0.24);

    // Update Luminous Light Beam (only active during Scene 3 Lyricode)
    if (inLyricode && activePhotoIdx >= 0 && beamOpacity > 0.01) {
      const targetItem = this.photoItems[activePhotoIdx];
      this.updateBeamGeometry(targetItem.worldPos, beamProgress, beamOpacity);
    } else {
      this.beamLineMesh.visible = false;
      this.beamOuterMesh.visible = false;
      this.beamHeadSprite.visible = false;
    }

    // =========================================================================
    // PHASED CINEMATIC CAMERA CHOREOGRAPHY (Audio-Synced 00:00 -> Finale)
    // =========================================================================
    if (!inLyricode && !inFinale) {
      const portraitMult = isPortrait ? 1.2 : 1.0;

      // Closer, richer framing from 00:00 so the Black Hole & all 3 photo rings fill the view majestically!
      let baseDist: number;
      let basePolar: number;
      if (audioTime < TIMELINE.PHASE_APPROACH_END) {
        const p = smoothstep(audioTime / TIMELINE.PHASE_APPROACH_END);
        baseDist = THREE.MathUtils.lerp(36.0, 26.5, p);
        basePolar = THREE.MathUtils.lerp(0.36, 0.28, p);
      } else if (audioTime < TIMELINE.PHASE_SHOWCASE_END) {
        const p = smoothstep((audioTime - TIMELINE.PHASE_SHOWCASE_START) / 30.0);
        baseDist = THREE.MathUtils.lerp(26.5, 23.5, p);
        basePolar = THREE.MathUtils.lerp(0.28, 0.24, p);
      } else if (audioTime < TIMELINE.PHASE_HEART_START) {
        const p = smoothstep((audioTime - TIMELINE.PHASE_METEOR_START) / 25.0);
        baseDist = THREE.MathUtils.lerp(23.5, 22.8, p);
        basePolar = THREE.MathUtils.lerp(0.24, 0.20, p);
      } else if (audioTime < TIMELINE.PHASE_CLIMAX_START) {
        const p = smoothstep((audioTime - TIMELINE.PHASE_HEART_START) / 28.0);
        baseDist = THREE.MathUtils.lerp(22.8, 21.5, p);
        basePolar = THREE.MathUtils.lerp(0.20, 0.14, p);
      } else {
        baseDist = THREE.MathUtils.lerp(21.5, 16.5, climaxP);
        basePolar = THREE.MathUtils.lerp(0.14, 0.08, climaxP);
      }

      const clickPull = this.clickZoomSurge * 4.5;
      const dist = THREE.MathUtils.clamp((baseDist * portraitMult - clickPull) * this.userZoom, 8.5, 95.0);

      const azim =
        0.25 +
        audioTime * 0.014 +
        climaxP * 0.28 +
        this.userAzimuth +
        (this.isDragging ? 0 : this.smoothPointerX * 0.09);
      const polar = THREE.MathUtils.clamp(
        basePolar + this.userPolar + (this.isDragging ? 0 : this.smoothPointerY * 0.04),
        -1.52,
        1.52,
      );

      const horizR = Math.cos(polar) * dist;
      const elevY = Math.sin(polar) * dist;
      _targetCamPos.set(Math.sin(azim) * horizR, elevY, Math.cos(azim) * horizR);
      _targetLookAt.set(0, 0, 0);
    } else if (inFinale) {
      const gatherCamBlend = smoothstep((audioTime - TIMELINE.FINALE_GATHER_START + 0.8) / 2.4);
      const baseRadius = THREE.MathUtils.lerp(
        isPortrait ? 31.0 : 25.0,
        isPortrait ? 31.5 : 24.5,
        gatherCamBlend,
      );
      const dist = THREE.MathUtils.clamp(baseRadius * this.userZoom, 6.5, 68.0);

      _targetLookAt.set(0, 0, 0);
      const baseElevAngle = THREE.MathUtils.lerp(0.18, 0.08, gatherCamBlend);
      const azim = this.userAzimuth + (this.isDragging ? 0 : this.smoothPointerX * 0.06);
      const polar = THREE.MathUtils.clamp(
        baseElevAngle + this.userPolar + (this.isDragging ? 0 : this.smoothPointerY * 0.03),
        -1.52,
        1.52,
      );

      const horizR = Math.cos(polar) * dist;
      const camY = Math.sin(polar) * dist;
      _targetCamPos.set(Math.sin(azim) * horizR, camY, Math.cos(azim) * horizR);
    } else if (activePhotoIdx >= 0) {
      // SCENE 3 (01:48 -> 04:12): Follow light beam to photo; frame photo cleanly so it NEVER blocks Lyricode text!
      const targetItem = this.photoItems[activePhotoIdx];

      const bhAzim = 1.45 + (audioTime - TIMELINE.LYRICODE_START) * 0.028 + this.userAzimuth * 0.3;
      const bhDist = THREE.MathUtils.clamp(
        (isPortrait ? 26.0 : 22.5) * THREE.MathUtils.lerp(1, this.userZoom, 0.4),
        12,
        56,
      );
      _v1.set(
        Math.sin(bhAzim) * bhDist + this.smoothPointerX * 0.8,
        5.5 + Math.sin(this.simTime * 0.2) * 1.1 + this.smoothPointerY * 0.6,
        Math.cos(bhAzim) * bhDist,
      );

      // Keep comfortable distance so photo is cinematic & recognizable, never oversized or blocking lyrics
      _radialOut.copy(targetItem.worldPos).setY(0).normalize();
      _tangentRight.crossVectors(_upVec, _radialOut).normalize();
      const closeDist = isPortrait ? 6.8 : 5.65;
      const sideOffset = isPortrait ? 0 : -1.25;

      _v2
        .copy(targetItem.worldPos)
        .addScaledVector(_radialOut, closeDist)
        .addScaledVector(_tangentRight, sideOffset);
      // On mobile portrait, raise camera lookAt slightly so the zoomed photo frames gracefully in the LOWER half below the lyrics!
      _v2.y = targetItem.worldPos.y + (isPortrait ? 0.65 : 0.25);

      _targetCamPos.lerpVectors(_v1, _v2, photoFocusWeight);

      if (beamFollowWeight > 0.01 && photoFocusWeight < 0.98) {
        _v3.lerpVectors(_beamStart, _beamTip, beamFollowWeight);
        _targetLookAt.lerpVectors(_v3, targetItem.worldPos, photoFocusWeight);
      } else {
        _targetLookAt.lerpVectors(_beamStart, targetItem.worldPos, photoFocusWeight);
      }
      if (!isPortrait && photoFocusWeight > 0.05) {
        // Shift lookAt slightly left so the photo sits cleanly on the right side beside the code
        _targetLookAt.addScaledVector(_tangentRight, -0.95 * photoFocusWeight);
      } else if (isPortrait && photoFocusWeight > 0.05) {
        // Shift lookAt slightly upward so the photo sits below the upper-center Lyricode reading zone
        _targetLookAt.y += 1.1 * photoFocusWeight;
      }
    }

    const camDamp = this.isDragging ? 8.5 : inLyricode ? 2.4 : 3.2;
    this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, _targetCamPos.x, camDamp, dt);
    this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, _targetCamPos.y, camDamp, dt);
    this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, _targetCamPos.z, camDamp, dt);

    _currentLookAt.x = THREE.MathUtils.damp(_currentLookAt.x, _targetLookAt.x, 4.6, dt);
    _currentLookAt.y = THREE.MathUtils.damp(_currentLookAt.y, _targetLookAt.y, 4.6, dt);
    _currentLookAt.z = THREE.MathUtils.damp(_currentLookAt.z, _targetLookAt.z, 4.6, dt);
    this.camera.lookAt(_currentLookAt);
  }

  private tick = (): void => {
    if (this.disposed) return;

    const state = this.getState();
    const pageActive = state.isPageActive !== false;
    const shouldRender =
      !document.hidden && pageActive && (state.isEntered || !this.warmedUpWhileHidden);

    if (shouldRender) {
      const now = performance.now();
      const inLyricode =
        state.isEntered &&
        state.audioTime >= TIMELINE.LYRICODE_TRANSITION_START &&
        state.audioTime < TIMELINE.FINALE_START;

      // On mobile during Scene 3 (Lyricode), pace background WebGL to ~30fps so the GPU
      // gives full priority to buttery-smooth 60fps Lyricode typography & camera motion.
      const minFrameMs = this.profile.isMobile && inLyricode ? 32 : 0;
      const elapsedMs = now - this.lastPerf;

      if (elapsedMs >= minFrameMs || !this.warmedUpWhileHidden) {
        const dt = Math.min(0.05, elapsedMs / 1000);
        this.lastPerf = now;
        this.simTime += dt;

        // Adaptive DPR downscaler on mobile if sustained frame time exceeds 42ms
        if (this.profile.isMobile && !inLyricode && this.adaptiveDprScale > 0.78) {
          if (elapsedMs > 42) {
            this.slowFrameCount++;
            if (this.slowFrameCount >= 28) {
              this.slowFrameCount = 0;
              this.adaptiveDprScale = Math.max(0.75, this.adaptiveDprScale - 0.12);
              const nextPr = Math.max(0.85, this.profile.maxPixelRatio * this.adaptiveDprScale);
              this.renderer.setPixelRatio(nextPr);
              this.starMat.uniforms.uPixelRatio.value = nextPr;
              this.dustMat.uniforms.uPixelRatio.value = nextPr;
              this.fireflyMat.uniforms.uPixelRatio.value = nextPr;
              this.heartMat.uniforms.uPixelRatio.value = nextPr;
            }
          } else {
            this.slowFrameCount = Math.max(0, this.slowFrameCount - 1);
          }
        }

        this.updateScene(dt);
        this.renderer.render(this.scene, this.camera);
        if (!state.isEntered) {
          this.warmedUpWhileHidden = true;
        }
      }
    } else {
      this.lastPerf = performance.now();
    }

    if (this.isSoftwareGl) {
      scheduleAfterDraw(this.renderer, this.tick, (id) => {
        this.frameId = id;
      });
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.lazyLoadTimers.forEach((id) => window.clearTimeout(id));
    this.lazyLoadTimers = [];

    window.removeEventListener('resize', this.boundResize);
    window.removeEventListener('pointermove', this.boundPointerMove);
    window.removeEventListener('pointerup', this.boundPointerUp);
    window.removeEventListener('pointercancel', this.boundPointerUp);
    document.removeEventListener('visibilitychange', this.boundVisibility);
    this.renderer.domElement.removeEventListener('pointerdown', this.boundPointerDown);
    this.renderer.domElement.removeEventListener('wheel', this.boundWheel);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.boundContextLost);

    this.geometries.forEach((g) => g.dispose());
    this.materials.forEach((m) => m.dispose());
    this.textures.forEach((t) => t.dispose());
    if (this.envRT) this.envRT.dispose();
    this.renderer.dispose();

    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}

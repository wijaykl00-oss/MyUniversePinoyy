import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { COUPLE_PHOTOS, TIMELINE } from '../data/assets';
import { createMoonTexture } from './celestialArt';
import {
  createBandedPlanetTexture,
  createHeartAuraTexture,
  createHeartSparkleTexture,
  createNebulaCloudTexture,
  createResizedPhotoTexture,
  createSoftGlowTexture,
  detectSoftwareWebGL,
  getMobilePerformanceProfile,
  MobilePerformanceProfile,
  scheduleAfterDraw,
  supportsHalfFloatBloom,
} from './webglUtils';

export type CosmicZone = 'blackhole' | 'zodiac' | 'planets' | 'pegasus';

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
  // Wide sweeping 3-layer Saturn-like ellipses filling the entire viewport (left edge to right edge)
  { rx: 12.8, rz: 8.2, speed: 0.082, tiltX: 0.22, tiltZ: -0.06, yAmp: 0.42, scale: 1.06 },
  { rx: 18.6, rz: 12.0, speed: 0.054, tiltX: 0.16, tiltZ: -0.04, yAmp: 0.54, scale: 1.24 },
  { rx: 24.8, rz: 16.0, speed: 0.036, tiltX: 0.11, tiltZ: -0.02, yAmp: 0.65, scale: 0.96 },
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
  customPinnedPos: THREE.Vector3 | null;
  // Continuous zero-gravity float parameters (4s - 7s randomized cycles per photo)
  floatSpeedX: number;
  floatSpeedY: number;
  floatSpeedRot: number;
  floatPhaseX: number;
  floatPhaseY: number;
  floatPhaseRot: number;
  floatBlend: number;
  // Smooth 0.8s replay formation reset interpolation
  resetStartPos: THREE.Vector3 | null;
  resetProgress: number;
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

function evalHeart2D(t: number, scale: number): { x: number; y: number } {
  const s = Math.sin(t);
  const x = 16 * s * s * s;
  const y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
  return { x: x * scale, y: (y + 2.2) * scale };
}

/**
 * Builds a plump, sculpted 3D Heart singularity mesh centered cleanly at (0,0,0).
 */
function create3DHeartGeometry(scale = 0.145, curveSegs = 28): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const steps = curveSegs * 2;
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * Math.PI * 2;
    const p = evalHeart2D(t, scale);
    if (i === 0) shape.moveTo(p.x, p.y);
    else shape.lineTo(p.x, p.y);
  }
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.42,
    bevelEnabled: true,
    bevelSegments: 8,
    steps: 1,
    bevelSize: 0.46,
    bevelThickness: 0.72,
    curveSegments: curveSegs,
  });
  geo.center();
  return geo;
}

/**
 * Builds a closed heart-shaped ribbon geometry for concentric pink heart shockwaves.
 */
function createHeartRibbonGeometry(
  innerScale = 0.145,
  outerScale = 0.175,
  segments = 72,
): THREE.BufferGeometry {
  const positions = new Float32Array((segments + 1) * 2 * 3);
  const uvs = new Float32Array((segments + 1) * 2 * 2);
  const indices: number[] = [];

  for (let i = 0; i <= segments; i++) {
    const u = i / segments;
    const t = u * Math.PI * 2;
    const pIn = evalHeart2D(t, innerScale);
    const pOut = evalHeart2D(t, outerScale);

    const vi = i * 2;
    positions[vi * 3] = pIn.x;
    positions[vi * 3 + 1] = pIn.y;
    positions[vi * 3 + 2] = 0;
    uvs[vi * 2] = u;
    uvs[vi * 2 + 1] = 0;

    positions[(vi + 1) * 3] = pOut.x;
    positions[(vi + 1) * 3 + 1] = pOut.y;
    positions[(vi + 1) * 3 + 2] = 0;
    uvs[(vi + 1) * 2] = u;
    uvs[(vi + 1) * 2 + 1] = 1;

    if (i < segments) {
      const a = vi;
      const b = vi + 1;
      const c = vi + 2;
      const d = vi + 3;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a curved flared Einstein-Rosen bridge / wormhole funnel along a 3D Bezier curve.
 */
function createWormholeFunnelGeometry(
  curve: THREE.QuadraticBezierCurve3,
  lengthSegs: number,
  radialSegs: number,
  rStart: number,
  rEnd: number,
): THREE.BufferGeometry {
  const vertCount = (lengthSegs + 1) * (radialSegs + 1);
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const indices: number[] = [];

  const tangent = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const binormal = new THREE.Vector3();
  const pt = new THREE.Vector3();
  const refUp = new THREE.Vector3(0, 1, 0);

  let vi = 0;
  for (let i = 0; i <= lengthSegs; i++) {
    const t = i / lengthSegs;
    curve.getPoint(t, pt);
    curve.getTangent(t, tangent).normalize();

    normal.crossVectors(tangent, refUp);
    if (normal.lengthSq() < 0.001) normal.set(1, 0, 0);
    else normal.normalize();
    binormal.crossVectors(tangent, normal).normalize();

    // Trumpet-like spacetime flare widening gracefully into space
    const radius = rStart + (rEnd - rStart) * Math.pow(t, 1.85);

    for (let j = 0; j <= radialSegs; j++) {
      const v = j / radialSegs;
      const phi = v * Math.PI * 2;
      const cs = Math.cos(phi) * radius;
      const sn = Math.sin(phi) * radius;

      positions[vi * 3] = pt.x + normal.x * cs + binormal.x * sn;
      positions[vi * 3 + 1] = pt.y + normal.y * cs + binormal.y * sn;
      positions[vi * 3 + 2] = pt.z + normal.z * cs + binormal.z * sn;

      uvs[vi * 2] = t;
      uvs[vi * 2 + 1] = v;
      vi++;
    }
  }

  const stride = radialSegs + 1;
  for (let i = 0; i < lengthSegs; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * stride + j;
      const b = a + 1;
      const c = (i + 1) * stride + j;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export class GalaxyExperience {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private isSoftwareGl: boolean;
  private profile: MobilePerformanceProfile;
  private particleDpr = 1.0;
  private warmedUpWhileHidden = false;

  private getState: () => GalaxyStateSnapshot;
  private onBlackHoleClick: () => void;
  private onPhotoClick: (photoIndex: number) => void;

  // 3D Heart Black hole centerpiece & interactive heart shockwave/burst
  private blackHoleGroup = new THREE.Group();
  private heartCoreMesh!: THREE.Mesh;
  private eventHorizonMat!: THREE.ShaderMaterial;
  private accretionMat!: THREE.ShaderMaterial;
  private lensingMat!: THREE.ShaderMaterial;
  private lensingMesh!: THREE.Mesh;
  private heartAuraOuter!: THREE.Sprite;
  private heartAuraOuterMat!: THREE.SpriteMaterial;
  private heartAuraInner!: THREE.Sprite;
  private heartAuraInnerMat!: THREE.SpriteMaterial;
  private heartShockwaves: Array<{ mesh: THREE.Mesh; mat: THREE.ShaderMaterial; delay: number }> = [];
  private gravWaves: Array<{ mesh: THREE.Mesh; mat: THREE.ShaderMaterial; phase: number }> = [];
  private clickProxyMesh!: THREE.Mesh;

  // Interactive click heart-sparkle & pink stardust burst pool
  private clickBurstPoints!: THREE.Points;
  private clickBurstPositions!: Float32Array;
  private clickBurstVelocities!: Float32Array;
  private clickBurstMat!: THREE.ShaderMaterial;
  private clickBurstLife = 0;

  // 2-Way Einstein-Rosen Bridge (Spacetime Wormhole Funnels)
  private wormholeGroup = new THREE.Group();
  private wormholeMat!: THREE.ShaderMaterial;
  private wormholeCoreMat!: THREE.ShaderMaterial;
  private backdropMat!: THREE.ShaderMaterial;

  // Deep-space Zodiac Area (Leo ♥ Pisces 3D .glb + 3D Beveled Heart), Crystal Pegasus & Real 3D Planets
  private celestialBackdropGroup = new THREE.Group();
  private leoGroup = new THREE.Group();
  private piscesGroup = new THREE.Group();
  private zodiacHeartGroup = new THREE.Group();
  private zodiacHeartAuraMat!: THREE.SpriteMaterial;
  private leoLogoGroup = new THREE.Group();
  private leoLogoMesh!: THREE.Mesh;
  private leoLogoMat!: THREE.ShaderMaterial;
  private leoLogoHaloMat!: THREE.SpriteMaterial;
  private piscesLogoGroup = new THREE.Group();
  private piscesLogoMesh!: THREE.Mesh;
  private piscesLogoMat!: THREE.ShaderMaterial;
  private piscesLogoHaloMat!: THREE.SpriteMaterial;
  private zodiacLogoHoverTargets: THREE.Object3D[] = [];
  private hoveredZodiacLogo: 'leo' | 'pisces' | null = null;
  private leoLogoHover = 0;
  private piscesLogoHover = 0;
  private pegasusGroup = new THREE.Group();
  private pegasusMat!: THREE.ShaderMaterial;
  private pegasusTrailPoints!: THREE.Points;
  private pegasusTrailPositions!: Float32Array;
  private saturnGroup = new THREE.Group();
  private gasPlanetMesh!: THREE.Mesh;
  private moonMesh!: THREE.Mesh;
  private prevAudioTime = 0;

  // Interactive 3D Exploration: OrbitControls + Click-to-Visit Fly-To + W/A/S/D Free Roam
  private controls!: OrbitControls;
  private visitableProxies: THREE.Object3D[] = [];
  private freeExploreMode = false;
  private isFlyingToTarget = false;
  private flyDestCam = new THREE.Vector3();
  private flyDestLook = new THREE.Vector3();
  private pressedKeys = new Set<string>();
  private boundKeyDown!: (e: KeyboardEvent) => void;
  private boundKeyUp!: (e: KeyboardEvent) => void;

  // Finale (4:33) Free Drag-and-Drop Photo Interaction
  private draggingPhotoIdx: number | null = null;
  private dragPlane = new THREE.Plane();
  private dragOffset = new THREE.Vector3();
  private dragHitPoint = new THREE.Vector3();
  private camForward = new THREE.Vector3();
  private camRight = new THREE.Vector3();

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
  private orbitGuideLines: THREE.Mesh[] = [];
  private orbitGuideMats: THREE.MeshBasicMaterial[] = [];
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
    // Scale particles by Math.min(devicePixelRatio, 2) (+18% lift on mobile retina screens)
    this.particleDpr = this.profile.particleDprScale * (this.profile.isMobile ? 1.18 : 1.0);
    this.beamSegments = this.profile.isMobile ? 28 : 48;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x05020c);
    this.scene.fog = new THREE.FogExp2(0x05020c, 0.0018);

    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(w < h ? 58 : 48, w / h, 0.1, 1400);
    this.camera.position.set(0, 9.5, w < h ? 38 : 30);
    this.camera.lookAt(0, 0, 0);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl && this.profile.antialias,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    // +16% exposure boost on mobile so galaxy & neon glow look as luminous as desktop!
    this.renderer.toneMappingExposure = this.profile.isMobile ? 1.22 : 1.05;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : this.profile.maxPixelRatio);
    this.renderer.setSize(w, h);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    container.appendChild(this.renderer.domElement);

    // Full 360° Free-Roam OrbitControls with smooth damping & locked maxDistance so framing stays ideal!
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.enablePan = true;
    this.controls.screenSpacePanning = true;
    this.controls.minDistance = 8;
    this.controls.maxDistance = w < h ? 115 : 95;
    this.controls.zoomSpeed = 1.15;
    this.controls.target.set(0, 0, 0);
    this.controls.addEventListener('start', () => {
      this.isFlyingToTarget = false;
      this.freeExploreMode = true;
    });

    // Real hardware-probed HalfFloat EffectComposer + UnrealBloomPass:
    // Enables bloom on Desktop & ALL Mobile GPUs whose HalfFloat FBO is FRAMEBUFFER_COMPLETE;
    // safely falls back to direct full-sRGB rendering + additive Heart Aura Halo on GPUs lacking RGBA16F FBOs.
    if (!this.isSoftwareGl && supportsHalfFloatBloom(this.renderer)) {
      try {
        const composerPr = this.profile.isMobile
          ? Math.min(1.35, this.profile.maxPixelRatio)
          : this.profile.maxPixelRatio;
        const composer = new EffectComposer(this.renderer);
        composer.setPixelRatio(composerPr);
        composer.setSize(w, h);
        composer.addPass(new RenderPass(this.scene, this.camera));
        const bloom = new UnrealBloomPass(
          new THREE.Vector2(w, h),
          this.profile.isMobile ? 0.48 : 0.42, // +15% mobile neon bloom so Heart Black Hole shines vividly on phones
          this.profile.isMobile ? 0.48 : 0.42,
          this.profile.isMobile ? 0.82 : 0.86, // keeps couple photos crisp & unbloomed while neon pink-white glows!
        );
        composer.addPass(bloom);
        composer.addPass(new OutputPass());
        this.composer = composer;
        this.bloomPass = bloom;
      } catch {
        this.composer = null;
        this.bloomPass = null;
      }
    }

    // Desktop gets studio PMREM reflections; mobile uses crisp direct cosmic lights (zero IBL cost)
    if (!this.profile.isMobile) {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      this.envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
      this.scene.environment = this.envRT.texture;
      pmrem.dispose();
    }

    // Balanced romantic ambient + directional + point cosmic lighting (illuminates 3D .glb Leo & Pisces vividly!)
    const ambient = new THREE.AmbientLight(0xeadcff, this.profile.isMobile ? 0.95 : 0.8);
    this.scene.add(ambient);
    const hemi = new THREE.HemisphereLight(0xdccaff, 0x1a0e3a, this.profile.isMobile ? 1.55 : 1.3);
    this.scene.add(hemi);
    const key = new THREE.DirectionalLight(0xffeaf8, this.profile.isMobile ? 1.6 : 1.4);
    key.position.set(16, 22, 18);
    this.scene.add(key);
    const coreLight = new THREE.PointLight(0xff66c4, this.profile.isMobile ? 4.0 : 3.4, 56, 1.4);
    coreLight.position.set(0, 0, 0);
    this.scene.add(coreLight);

    const glowTex = createSoftGlowTexture(this.profile.isMobile ? 96 : 128);
    const heartTex = createHeartSparkleTexture(64);
    const heartAuraTex = createHeartAuraTexture(this.profile.isMobile ? 192 : 256);
    this.textures.push(glowTex, heartTex, heartAuraTex);

    this.buildCosmicNebulaBackdrop();
    this.buildStarfieldAndDust(glowTex);
    this.buildNebulaClouds();
    this.buildBlackHole(heartTex, heartAuraTex);
    this.buildWormholeBridge();
    this.buildZodiacAndCelestialBackdrop(glowTex, heartAuraTex);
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

    this.boundKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLButtonElement
      ) {
        return;
      }
      if (e.code === 'KeyW' || e.code === 'KeyA' || e.code === 'KeyS' || e.code === 'KeyD') {
        this.pressedKeys.add(e.code);
        this.freeExploreMode = true;
        this.isFlyingToTarget = false;
      }
    };
    this.boundKeyUp = (e: KeyboardEvent) => {
      this.pressedKeys.delete(e.code);
    };

    window.addEventListener('resize', this.boundResize);
    window.addEventListener('keydown', this.boundKeyDown);
    window.addEventListener('keyup', this.boundKeyUp);
    window.addEventListener('pointermove', this.boundPointerMove, { passive: true });
    window.addEventListener('pointerup', this.boundPointerUp);
    window.addEventListener('pointercancel', this.boundPointerUp);
    document.addEventListener('visibilitychange', this.boundVisibility);
    this.renderer.domElement.addEventListener('pointerdown', this.boundPointerDown);
    this.renderer.domElement.addEventListener('webglcontextlost', this.boundContextLost);

    this.tick();
  }

  /**
   * Procedural deep-space cosmic nebula & sweeping golden-pink stardust arc backdrop.
   * Eliminates plain flat background while costing only 1 GPU draw call.
   */
  private buildCosmicNebulaBackdrop(): void {
    const geo = new THREE.SphereGeometry(680, 32, 24);
    this.geometries.push(geo);

    this.backdropMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uMobileBoost: { value: this.profile.isMobile ? 1.22 : 1.0 },
      },
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uMobileBoost;
        varying vec3 vDir;

        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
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
        float fbm(vec2 p) {
          float v = 0.0;
          float a = 0.5;
          for (int i = 0; i < 4; i++) {
            v += a * noise(p);
            p *= 2.05;
            a *= 0.5;
          }
          return v;
        }

        void main() {
          vec2 uv = vec2(atan(vDir.z, vDir.x + 1e-5) * 0.65, vDir.y * 2.2);
          float n1 = fbm(uv * 2.2 + vec2(uTime * 0.012, -uTime * 0.008));
          float n2 = fbm(uv * 4.4 - vec2(uTime * 0.015, uTime * 0.01));

          // Sweeping diagonal galactic band (matches reference image pink-purple-gold cosmic arcs)
          float bandCoord = vDir.y - vDir.x * 0.32 + sin(vDir.z * 2.5) * 0.14;
          float band = exp(-abs(bandCoord) * 3.6);
          float goldArc = exp(-abs(bandCoord - 0.18 * sin(vDir.x * 3.2)) * 11.0) * smoothstep(0.35, 0.85, n2);

          vec3 voidCol = vec3(0.012, 0.004, 0.032);
          vec3 deepBlue = vec3(0.032, 0.022, 0.095);
          vec3 darkMagenta = vec3(0.14, 0.026, 0.14);
          vec3 neonPink = vec3(0.32, 0.065, 0.22);
          vec3 roseGold = vec3(0.46, 0.26, 0.20);

          vec3 col = mix(voidCol, deepBlue, smoothstep(0.30, 0.85, n1) * 0.55);
          col = mix(col, darkMagenta, smoothstep(0.38, 0.82, n1 * 0.7 + n2 * 0.3) * (0.35 + 0.45 * band));
          float pinkMask = smoothstep(0.48, 0.88, n2);
          col += neonPink * pow(max(0.0001, pinkMask), 1.8) * step(0.001, pinkMask) * band * 0.34;
          col += roseGold * goldArc * 0.30;
          col = clamp(col * uMobileBoost, 0.0, 2.0);

          gl_FragColor = vec4(col, 1.0);
          ${this.composer ? '' : '#include <colorspace_fragment>'}
        }
      `,
      side: THREE.BackSide,
      depthWrite: false,
    });
    this.materials.push(this.backdropMat);

    const mesh = new THREE.Mesh(geo, this.backdropMat);
    this.scene.add(mesh);
  }

  private buildStarfieldAndDust(glowTex: THREE.CanvasTexture): void {
    // 1. Natural twinkling deep-space stars (rich density & DPR-scaled brightness on both mobile & desktop)
    const count = this.profile.isLowEnd ? 1100 : this.profile.isMobile ? 1650 : 4200;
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
        uPixelRatio: { value: this.particleDpr },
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

    // 2. Volumetric cosmic dust particles with varied sizes & depths (DPR-scaled on mobile)
    const dustCount = this.profile.isLowEnd ? 720 : this.profile.isMobile ? 1150 : 3200;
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
        uPixelRatio: { value: this.particleDpr },
        uOpacity: { value: this.profile.isMobile ? 0.68 : 0.55 },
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
    // Vibrant, rich deep-space pink, magenta, royal purple & rose-gold cosmic nebulae
    const allNebulae = [
      { pos: [-34, 16, -64], scale: 146, c1: '#7e1f7e', c2: '#ec4da8', rot: 0.25, seed: 1.3 },
      { pos: [40, -14, -68], scale: 154, c1: '#3a1a8a', c2: '#c83ca8', rot: -0.4, seed: 3.7 },
      { pos: [0, 22, -80], scale: 164, c1: '#4c187c', c2: '#ff6eb4', rot: 0.8, seed: 5.1 },
      { pos: [-50, -16, 20], scale: 128, c1: '#2e1c7a', c2: '#b0349e', rot: 1.2, seed: 7.4 },
      { pos: [48, 16, 24], scale: 134, c1: '#6e1e86', c2: '#f278b8', rot: -0.9, seed: 9.2 },
    ];
    // Keep all 5 pre-baked cosmic nebula layers active on mobile too (5 simple quads = near-zero GPU cost!)
    const nebulaConfigs = allNebulae;

    const planeGeo = new THREE.PlaneGeometry(1, 1);
    this.geometries.push(planeGeo);

    const texSize = this.profile.isMobile ? 192 : 256;
    const nebulaOpacity = this.profile.isMobile ? 0.30 : 0.24;
    for (const cfg of nebulaConfigs) {
      const tex = createNebulaCloudTexture(cfg.c1, cfg.c2, cfg.seed, texSize);
      this.textures.push(tex);
      const mat = new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        opacity: nebulaOpacity,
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

  private buildBlackHole(heartTex: THREE.CanvasTexture, heartAuraTex: THREE.CanvasTexture): void {
    // Dominant, majestic 3D Heart Black Hole centerpiece matching reference scale!
    this.blackHoleGroup.scale.setScalar(1.72);
    const mobileGlowBoost = this.profile.isMobile ? 1.2 : 1.0;

    // 0. Guaranteed Dual-Layer Additive Radial Pink-White-Magenta Glow Halo directly behind the Heart Core
    // Ensures radiant cosmic aura around the 3D Heart Black Hole on 100% of mobile browsers (Android Chrome & iOS Safari)
    // while depthTest against the opaque #000000 heartCoreMesh keeps the interior void-black from every angle!
    this.heartAuraOuterMat = new THREE.SpriteMaterial({
      map: heartAuraTex,
      color: 0xff62c4,
      transparent: true,
      opacity: this.profile.isMobile ? 0.62 : 0.44,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
    });
    this.heartAuraInnerMat = new THREE.SpriteMaterial({
      map: heartAuraTex,
      color: 0xffd2ee,
      transparent: true,
      opacity: this.profile.isMobile ? 0.66 : 0.48,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
    });
    this.materials.push(this.heartAuraOuterMat, this.heartAuraInnerMat);

    this.heartAuraOuter = new THREE.Sprite(this.heartAuraOuterMat);
    this.heartAuraOuter.scale.setScalar(16.2);
    this.heartAuraOuter.renderOrder = 1;
    this.blackHoleGroup.add(this.heartAuraOuter);

    this.heartAuraInner = new THREE.Sprite(this.heartAuraInnerMat);
    this.heartAuraInner.scale.setScalar(9.6);
    this.heartAuraInner.renderOrder = 2;
    this.blackHoleGroup.add(this.heartAuraInner);

    // 1. 3D Sculpted Heart-Shaped Singularity (pitch-black core + blazing neon pink/magenta/rose-gold Fresnel rim)
    const coreGeo = create3DHeartGeometry(0.145, this.profile.isMobile ? 22 : 32);
    this.geometries.push(coreGeo);

    this.eventHorizonMat = new THREE.ShaderMaterial({
      uniforms: {
        uPulse: { value: 0 },
        uHover: { value: 0 },
        uTransition: { value: 0 },
        uMobileBoost: { value: mobileGlowBoost },
      },
      vertexShader: `
        varying vec3 vNormal;
        varying vec3 vViewPos;
        void main() {
          vec3 nRaw = normalMatrix * normal;
          vNormal = length(nRaw) > 0.0001 ? normalize(nRaw) : vec3(0.0, 0.0, 1.0);
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vViewPos = -mv.xyz;
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        uniform float uPulse;
        uniform float uHover;
        uniform float uTransition;
        uniform float uMobileBoost;
        varying vec3 vNormal;
        varying vec3 vViewPos;
        void main() {
          vec3 nDir = length(vNormal) > 0.0001 ? normalize(vNormal) : vec3(0.0, 0.0, 1.0);
          vec3 viewDir = length(vViewPos) > 0.0001 ? normalize(vViewPos) : vec3(0.0, 0.0, 1.0);
          float ndotv = clamp(dot(nDir, viewDir), 0.0, 1.0);
          float edgeAmt = max(0.0001, 1.0 - ndotv);
          // Keep interior 100% pure void black (#000000); glow strictly on the razor-thin outer event horizon edge (NaN-free!)
          float fresnel = pow(edgeAmt, 6.0) * smoothstep(0.01, 0.08, 1.0 - ndotv);
          float thinRim = pow(edgeAmt, 12.5) * smoothstep(0.01, 0.08, 1.0 - ndotv);
          vec3 neonPink = vec3(0.98, 0.24, 0.64);
          vec3 magenta = vec3(0.78, 0.18, 0.88);
          vec3 roseGold = vec3(1.0, 0.78, 0.74);
          vec3 rimColor = mix(neonPink, magenta, 0.35 + uHover * 0.2);
          vec3 col = (rimColor * fresnel * (0.95 + uPulse * 0.9 + uHover * 0.3 + uTransition * 0.6)
                   + roseGold * thinRim * (1.08 + uPulse * 0.8 + uTransition * 0.7)) * uMobileBoost;
          gl_FragColor = vec4(clamp(col, 0.0, 3.5), 1.0);
          ${this.composer ? '' : '#include <colorspace_fragment>'}
        }
      `,
      toneMapped: false,
      depthWrite: true,
    });
    this.materials.push(this.eventHorizonMat);
    this.heartCoreMesh = new THREE.Mesh(coreGeo, this.eventHorizonMat);
    this.heartCoreMesh.renderOrder = 5;
    this.blackHoleGroup.add(this.heartCoreMesh);

    // 2. Wide, Layered 3D Interstellar-style Swirling Accretion Disk slicing across the 3D Heart waist
    const diskGeo = new THREE.RingGeometry(
      1.95,
      8.8,
      this.profile.isMobile ? 64 : 128,
      this.profile.isMobile ? 14 : 28,
    );
    diskGeo.rotateX(-Math.PI / 2);
    this.geometries.push(diskGeo);

    this.accretionMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uPulse: { value: 0 },
        uHover: { value: 0 },
        uTransition: { value: 0 },
        uMobileBoost: { value: mobileGlowBoost },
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
        uniform float uMobileBoost;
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
          float normR = clamp((r - 1.95) / (8.8 - 1.95), 0.0, 1.0);
          float angle = atan(vPos.z, vPos.x);

          float speed = 0.65 + 1.85 / (normR + 0.22);
          float swirl = angle + uTime * speed * 0.45 + (1.0 - normR) * 6.2;

          float f1 = noise(vec2(normR * 13.0 - uTime * 0.38, sin(swirl * 2.0) * 1.9 + cos(swirl * 3.0) * 1.5));
          float f2 = noise(vec2(normR * 26.0 + uTime * 0.25, cos(swirl * 5.0) * 2.2));
          float rings = 0.54 + 0.46 * sin(normR * 38.0 - uTime * 1.7 + f1 * 4.5);
          float plasma = clamp((f1 * 0.58 + f2 * 0.42) * rings * 1.55, 0.0, 1.65);

          float innerFade = smoothstep(0.04, 0.16, normR);
          float outerFade = pow(max(0.0001, 1.0 - normR), 1.65) * smoothstep(1.0, 0.94, normR);
          float innerPhotonBoost = exp(-normR * 9.5) * 1.15;
          float doppler = 0.84 + 0.24 * cos(angle + 0.4);

          // Crisp saturated neon pink, warm rose-gold & magenta accretion disk (no white-out!)
          vec3 colWhiteHot = vec3(1.05, 0.86, 0.84);
          vec3 colRoseGold = vec3(0.98, 0.62, 0.58);
          vec3 colNeonPink = vec3(0.95, 0.22, 0.60);
          vec3 colMagenta = vec3(0.66, 0.12, 0.72);

          vec3 col = mix(colWhiteHot, colRoseGold, smoothstep(0.0, 0.22, normR));
          col = mix(col, colNeonPink, smoothstep(0.20, 0.56, normR));
          col = mix(col, colMagenta, smoothstep(0.56, 1.0, normR));

          float energy = (plasma * 0.68 + innerPhotonBoost) * innerFade * outerFade * doppler;
          float boost = (1.0 + uPulse * 0.75 + uHover * 0.2 + uTransition * 0.55) * uMobileBoost;

          gl_FragColor = vec4(clamp(col * energy * boost * 0.84, 0.0, 3.5), clamp(energy * boost * 0.76, 0.0, 0.84));
          ${this.composer ? '' : '#include <colorspace_fragment>'}
        }
      `,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    this.materials.push(this.accretionMat);

    // Primary horizontal Interstellar accretion disk
    const diskMesh = new THREE.Mesh(diskGeo, this.accretionMat);
    diskMesh.rotation.z = -0.05;
    diskMesh.rotation.x = 0.18;
    diskMesh.renderOrder = 3;
    this.blackHoleGroup.add(diskMesh);

    // Secondary slightly tilted outer swirling plasma layer for rich 3D volumetric thickness
    const diskMesh2 = new THREE.Mesh(diskGeo, this.accretionMat);
    diskMesh2.scale.set(1.16, 1.0, 1.16);
    diskMesh2.rotation.z = 0.09;
    diskMesh2.rotation.x = 0.28;
    diskMesh2.rotation.y = 1.4;
    diskMesh2.renderOrder = 3;
    this.blackHoleGroup.add(diskMesh2);

    // 3. Heart-Contour Blazing Photon Halo + Volumetric Light Rays / Lens Flare fanning behind the Heart
    const lensGeo = new THREE.PlaneGeometry(16.5, 16.5);
    this.geometries.push(lensGeo);
    this.lensingMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uPulse: { value: 0 },
        uHover: { value: 0 },
        uTransition: { value: 0 },
        uMobileBoost: { value: this.profile.isMobile ? 1.24 : 1.0 },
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
        uniform float uMobileBoost;
        varying vec2 vUv;

        float dot2(vec2 v) { return dot(v, v); }

        float sdHeart(vec2 p) {
          p.x = abs(p.x);
          if (p.y + p.x > 1.0) {
            return sqrt(dot2(p - vec2(0.25, 0.75))) - sqrt(2.0) / 4.0;
          }
          return sqrt(min(
            dot2(p - vec2(0.0, 1.0)),
            dot2(p - 0.5 * max(p.x + p.y, 0.0))
          )) * sign(p.x - p.y);
        }

        void main() {
          vec2 p = (vUv - 0.5) * 3.45;
          p.y += 0.56;

          float d = sdHeart(p);
          float ang = atan(p.y - 0.45, p.x + 1e-5);

          // Crisp concentric neon pink & rose-gold photon contours strictly OUTSIDE the pure black heart core
          float ring1 = exp(-abs(d - 0.04) * 32.0) * 1.05;
          float ring2 = exp(-abs(d - 0.14) * 18.0) * 0.58;
          float ring3 = exp(-abs(d - 0.26) * 13.0) * 0.32;
          float outerGlow = exp(-max(0.0, d) * 4.4) * smoothstep(0.0, 0.06, d) * 0.38;

          // Subtle elegant radial light rays shooting from behind the heart (NaN-free pow clamps!)
          float rayA = pow(max(0.0001, 0.5 + 0.5 * sin(ang * 6.0 - uTime * 0.8)), 7.0);
          float rayB = pow(max(0.0001, 0.5 + 0.5 * cos(ang * 10.0 + uTime * 1.1)), 9.0);
          float rays = (rayA * 0.5 + rayB * 0.32) * exp(-max(0.0, d) * 2.4) * smoothstep(0.02, 0.16, d);
          float shimmer = 0.9 + 0.1 * sin(ang * 5.0 + uTime * 2.0);

          vec3 colWhiteRose = vec3(1.12, 0.88, 0.86);
          vec3 colPink = vec3(1.0, 0.24, 0.64);
          vec3 colMagenta = vec3(0.76, 0.14, 0.82);

          vec3 col = mix(colPink, colMagenta, 0.42 + 0.35 * sin(ang * 2.0 + uTime * 0.6));
          col = mix(col, colWhiteRose, clamp(ring1 * 0.5 + rays * 0.35, 0.0, 1.0));

          float intensity = (ring1 + ring2 + ring3 + outerGlow + rays * 0.55) * shimmer;
          // Strictly zero light inside the void-black heart singularity
          intensity *= smoothstep(0.005, 0.045, d);
          intensity *= smoothstep(1.6, 0.82, length(vUv - 0.5) * 2.0);

          float boost = (1.0 + uPulse * 0.85 + uHover * 0.25 + uTransition * 0.6) * uMobileBoost;
          gl_FragColor = vec4(clamp(col * intensity * boost * 0.82, 0.0, 3.5), clamp(intensity * boost * 0.76, 0.0, 0.88));
          ${this.composer ? '' : '#include <colorspace_fragment>'}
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

    // 4. Subtle Periodic Heart-Shaped Gravitational Ripples
    const waveGeo = createHeartRibbonGeometry(0.155, 0.168, this.profile.isMobile ? 48 : 72);
    this.geometries.push(waveGeo);
    const waveCount = this.profile.isMobile ? 1 : 2;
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
            float edge = sin(vUv.y * 3.14159);
            vec3 col = mix(vec3(1.0, 0.36, 0.78), vec3(1.0, 0.84, 0.92), edge);
            gl_FragColor = vec4(col, edge * uAlpha);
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

    // 5. Interactive Concentric Heart-Shaped Pink Shockwaves (on Click / Tap!)
    const shockGeo = createHeartRibbonGeometry(0.15, 0.185, this.profile.isMobile ? 56 : 84);
    this.geometries.push(shockGeo);
    const shockDelays = [0, 0.16];
    for (let i = 0; i < shockDelays.length; i++) {
      const shockMat = new THREE.ShaderMaterial({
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
            float core = pow(max(0.0001, sin(clamp(vUv.y, 0.001, 0.999) * 3.14159)), 1.4);
            vec3 col = mix(vec3(1.0, 0.28, 0.72), vec3(1.0, 0.88, 0.94), core);
            gl_FragColor = vec4(clamp(col * 1.55, 0.0, 3.0), core * uAlpha);
            ${this.composer ? '' : '#include <colorspace_fragment>'}
          }
        `,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      });
      this.materials.push(shockMat);
      const shockMesh = new THREE.Mesh(shockGeo, shockMat);
      shockMesh.visible = false;
      shockMesh.renderOrder = 5;
      this.blackHoleGroup.add(shockMesh);
      this.heartShockwaves.push({ mesh: shockMesh, mat: shockMat, delay: shockDelays[i] });
    }

    // 6. Interactive Click Heart-Sparkle & Pink Stardust Explosion Pool
    const burstCount = this.profile.isLowEnd ? 55 : this.profile.isMobile ? 85 : 165;
    this.clickBurstPositions = new Float32Array(burstCount * 3);
    this.clickBurstVelocities = new Float32Array(burstCount * 3);
    const burstSizes = new Float32Array(burstCount);
    const burstColors = new Float32Array(burstCount * 3);
    const burstPalette = [
      new THREE.Color('#ff48b0'),
      new THREE.Color('#ff9ce0'),
      new THREE.Color('#ffd0b8'),
      new THREE.Color('#e64aff'),
      new THREE.Color('#ffffff'),
    ];
    for (let i = 0; i < burstCount; i++) {
      burstSizes[i] = 3.2 + Math.random() * 5.8;
      const c = burstPalette[i % burstPalette.length];
      burstColors[i * 3] = c.r;
      burstColors[i * 3 + 1] = c.g;
      burstColors[i * 3 + 2] = c.b;
    }
    const burstGeo = new THREE.BufferGeometry();
    burstGeo.setAttribute('position', new THREE.BufferAttribute(this.clickBurstPositions, 3));
    burstGeo.setAttribute('aSize', new THREE.BufferAttribute(burstSizes, 1));
    burstGeo.setAttribute('aColor', new THREE.BufferAttribute(burstColors, 3));
    this.geometries.push(burstGeo);

    this.clickBurstMat = new THREE.ShaderMaterial({
      uniforms: {
        uAlpha: { value: 0 },
        uMap: { value: heartTex },
        uPixelRatio: { value: this.particleDpr },
      },
      vertexShader: `
        attribute float aSize;
        attribute vec3 aColor;
        uniform float uPixelRatio;
        varying vec3 vColor;
        void main() {
          vColor = aColor;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          float dist = max(5.0, -mv.z);
          gl_PointSize = clamp(aSize * uPixelRatio * (44.0 / dist), 3.0, 26.0);
        }
      `,
      fragmentShader: `
        uniform sampler2D uMap;
        uniform float uAlpha;
        varying vec3 vColor;
        void main() {
          vec4 tex = texture2D(uMap, gl_PointCoord);
          gl_FragColor = vec4(vColor * 1.25, tex.a * uAlpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.materials.push(this.clickBurstMat);
    this.clickBurstPoints = new THREE.Points(burstGeo, this.clickBurstMat);
    this.clickBurstPoints.visible = false;
    this.clickBurstPoints.frustumCulled = false;
    this.blackHoleGroup.add(this.clickBurstPoints);

    // 7. Invisible click proxy sphere for effortless mouse & touch raycasting on the 3D Heart Black Hole
    const proxyGeo = new THREE.SphereGeometry(4.4, 16, 16);
    this.geometries.push(proxyGeo);
    const proxyMat = new THREE.MeshBasicMaterial({ visible: false });
    this.materials.push(proxyMat);
    this.clickProxyMesh = new THREE.Mesh(proxyGeo, proxyMat);
    this.blackHoleGroup.add(this.clickProxyMesh);

    this.scene.add(this.blackHoleGroup);
  }

  /**
   * Prominent 2-Way Einstein-Rosen Bridge / Twisted Spacetime Wormhole piercing right through the 3D Heart:
   * - Upper-right funnel curves sweeping into back upper-right
   * - Lower-left funnel curves sweeping into front lower-left
   * Double-layered (outer twisted grid + inner glowing vortex core) & aligned cleanly to camera azimuth!
   */
  private buildWormholeBridge(): void {
    const lengthSegs = this.profile.isMobile ? 32 : 48;
    const radialSegs = this.profile.isMobile ? 24 : 38;

    const upperCurve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(0.5, 0.8, -0.4),
      new THREE.Vector3(5.6, 6.2, -3.2),
      new THREE.Vector3(14.5, 14.2, -8.5),
    );
    const lowerCurve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(-0.5, -0.8, 0.4),
      new THREE.Vector3(-5.6, -6.2, 3.2),
      new THREE.Vector3(-14.2, -13.8, 8.2),
    );

    const upperGeo = createWormholeFunnelGeometry(upperCurve, lengthSegs, radialSegs, 1.05, 7.6);
    const lowerGeo = createWormholeFunnelGeometry(lowerCurve, lengthSegs, radialSegs, 1.05, 7.4);
    const upperCoreGeo = createWormholeFunnelGeometry(upperCurve, lengthSegs, radialSegs, 0.55, 4.4);
    const lowerCoreGeo = createWormholeFunnelGeometry(lowerCurve, lengthSegs, radialSegs, 0.55, 4.2);
    this.geometries.push(upperGeo, lowerGeo, upperCoreGeo, lowerCoreGeo);

    const wormholeBoost = this.profile.isMobile ? 1.2 : 1.0;
    this.wormholeMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uPulse: { value: 0 },
        uMobileBoost: { value: wormholeBoost },
      },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vNormal;
        varying vec3 vViewPos;
        void main() {
          vUv = uv;
          vec3 nRaw = normalMatrix * normal;
          vNormal = length(nRaw) > 0.0001 ? normalize(nRaw) : vec3(0.0, 0.0, 1.0);
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vViewPos = -mv.xyz;
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uPulse;
        uniform float uMobileBoost;
        varying vec2 vUv;
        varying vec3 vNormal;
        varying vec3 vViewPos;

        void main() {
          float t = vUv.x;
          float angle = vUv.y;

          // Deep twisted spacetime vortex coordinates (100% NaN-free for mobile HalfFloat bloom!)
          float twist = angle * 6.28318 + t * 6.8 - uTime * 1.45;
          float longFibers = pow(max(0.0001, abs(sin(twist * 6.0))), 10.0);
          float energyRings = pow(max(0.0001, abs(sin(t * 32.0 - uTime * 2.8))), 7.0);
          float swirlMist = 0.45 + 0.55 * sin(twist * 3.0 + t * 18.0 - uTime * 2.1);

          vec3 nDir = length(vNormal) > 0.0001 ? normalize(vNormal) : vec3(0.0, 0.0, 1.0);
          vec3 vDir = length(vViewPos) > 0.0001 ? normalize(vViewPos) : vec3(0.0, 0.0, 1.0);
          float ndotv = clamp(abs(dot(nDir, vDir)), 0.0, 1.0);
          float rim = pow(max(0.0001, 1.0 - ndotv), 1.25);

          float throatFade = smoothstep(0.10, 0.26, t);
          float mouthFade = 1.0 - smoothstep(0.65, 1.0, t);
          float envelope = throatFade * mouthFade;

          vec3 colViolet = vec3(0.56, 0.22, 0.98);
          vec3 colPink = vec3(0.98, 0.30, 0.74);
          vec3 colWhite = vec3(1.05, 0.88, 1.0);

          vec3 col = mix(colViolet, colPink, 0.45 + 0.35 * sin(t * 6.0 - uTime));
          col = mix(col, colWhite, clamp((longFibers + energyRings) * 0.42, 0.0, 1.0));

          float energy = (0.22 * rim + longFibers * 0.52 + energyRings * 0.54 + swirlMist * 0.12) * envelope;
          float boost = (1.0 + uPulse * 0.65) * uMobileBoost;

          gl_FragColor = vec4(clamp(col * energy * boost * 0.76, 0.0, 3.2), clamp(energy * boost * 0.6, 0.0, 0.68));
          ${this.composer ? '' : '#include <colorspace_fragment>'}
        }
      `,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });

    this.wormholeCoreMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uPulse: { value: 0 },
        uMobileBoost: { value: wormholeBoost },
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
        uniform float uMobileBoost;
        varying vec2 vUv;
        void main() {
          float t = vUv.x;
          float twist = vUv.y * 6.28318 - t * 8.0 + uTime * 2.0;
          float streams = pow(max(0.0001, 0.5 + 0.5 * sin(twist * 4.0)), 4.0);
          float env = smoothstep(0.10, 0.26, t) * (1.0 - smoothstep(0.58, 1.0, t));
          vec3 col = mix(vec3(0.95, 0.32, 0.74), vec3(0.62, 0.30, 0.98), t);
          float e = (0.16 + streams * 0.44) * env * (1.0 + uPulse * 0.55) * uMobileBoost;
          gl_FragColor = vec4(clamp(col * e * 0.74, 0.0, 3.0), clamp(e * 0.46, 0.0, 0.54));
          ${this.composer ? '' : '#include <colorspace_fragment>'}
        }
      `,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    this.materials.push(this.wormholeMat, this.wormholeCoreMat);

    const upperMesh = new THREE.Mesh(upperGeo, this.wormholeMat);
    const lowerMesh = new THREE.Mesh(lowerGeo, this.wormholeMat);
    const upperCore = new THREE.Mesh(upperCoreGeo, this.wormholeCoreMat);
    const lowerCore = new THREE.Mesh(lowerCoreGeo, this.wormholeCoreMat);
    upperMesh.renderOrder = 2;
    lowerMesh.renderOrder = 2;
    upperCore.renderOrder = 2;
    lowerCore.renderOrder = 2;
    this.wormholeGroup.add(upperMesh, lowerMesh, upperCore, lowerCore);
    this.scene.add(this.wormholeGroup);
  }

  /**
   * Artistic Deep-Space Zodiac Sanctuary (Leo ♥ Pisces — ZERO box emojis!),
   * High-Detail Flying 3D Pegasus with articulated feathered wings,
   * and Real 3D Visitable Planets (Ringed Saturn, Gas Planet, Cratered Moon).
   */
  private buildZodiacAndCelestialBackdrop(glowTex: THREE.CanvasTexture, heartAuraTex: THREE.CanvasTexture): void {
    const proxyMat = new THREE.MeshBasicMaterial({ visible: false });
    this.materials.push(proxyMat);

    const registerVisitable = (
      geo: THREE.BufferGeometry,
      pos: THREE.Vector3,
      lookOffset: THREE.Vector3,
      camOffset: THREE.Vector3,
      label: string,
    ) => {
      this.geometries.push(geo);
      const mesh = new THREE.Mesh(geo, proxyMat);
      mesh.position.copy(pos);
      mesh.userData.visitLook = pos.clone().add(lookOffset);
      mesh.userData.visitCam = pos.clone().add(camOffset);
      mesh.userData.visitLabel = label;
      this.celestialBackdropGroup.add(mesh);
      this.visitableProxies.push(mesh);
    };

    // Helper for atmospheric Fresnel rim glow around real 3D planets
    const createAtmoGlowMat = (colorHex: number, power = 3.2, intensity = 0.72) => {
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uColor: { value: new THREE.Color(colorHex) },
          uPower: { value: power },
          uIntensity: { value: intensity },
        },
        vertexShader: `
          varying vec3 vNormal;
          varying vec3 vViewPos;
          void main() {
            vec3 nRaw = normalMatrix * normal;
            vNormal = length(nRaw) > 0.0001 ? normalize(nRaw) : vec3(0.0, 0.0, 1.0);
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            vViewPos = -mv.xyz;
            gl_Position = projectionMatrix * mv;
          }
        `,
        fragmentShader: `
          uniform vec3 uColor;
          uniform float uPower;
          uniform float uIntensity;
          varying vec3 vNormal;
          varying vec3 vViewPos;
          void main() {
            vec3 nDir = length(vNormal) > 0.0001 ? normalize(vNormal) : vec3(0.0, 0.0, 1.0);
            vec3 vDir = length(vViewPos) > 0.0001 ? normalize(vViewPos) : vec3(0.0, 0.0, 1.0);
            float ndotv = clamp(dot(nDir, vDir), 0.0, 1.0);
            float rim = pow(max(0.0001, 1.0 - ndotv), uPower) * smoothstep(0.01, 0.06, 1.0 - ndotv);
            gl_FragColor = vec4(uColor * rim * uIntensity, rim * uIntensity);
            ${this.composer ? '' : '#include <colorspace_fragment>'}
          }
        `,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      this.materials.push(mat);
      return mat;
    };

    // =========================================================================
    // 1. REALISTIC 3D CELESTIAL ZODIAC SANCTUARY: LEO (Left) ♥ LOVE (Center) ♥ PISCES (Right)
    // Uses the user's realistic 3D celestial creature assets with clean black-key alpha & violet glow!
    // =========================================================================
    const zodiacCenter = new THREE.Vector3(0, 14, -56);
    const zodiacGroup = new THREE.Group();
    zodiacGroup.position.copy(zodiacCenter);

    const artPlaneGeo = new THREE.PlaneGeometry(1, 1);
    const pegasusPlaneGeo = new THREE.PlaneGeometry(1, 1, 16, 12);
    this.geometries.push(artPlaneGeo, pegasusPlaneGeo);

    const maxCreatureDim = this.profile.isLowEnd ? 512 : this.profile.isMobile ? 640 : 1024;
    const maxAniso = Math.min(this.profile.isMobile ? 2 : 6, this.renderer.capabilities.getMaxAnisotropy());

    // Helper: creates a seamless black-key transparent ShaderMaterial for realistic 3D celestial PNG/JPG assets
    const createCelestialCreatureMat = (
      src: string,
      glowHex: number,
      enableWingFlutter = false,
    ): THREE.ShaderMaterial => {
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uMap: { value: null },
          uHasMap: { value: 0 },
          uTime: { value: 0 },
          uGlowColor: { value: new THREE.Color(glowHex) },
          uFlutter: { value: enableWingFlutter ? 1.0 : 0.0 },
        },
        vertexShader: `
          uniform float uTime;
          uniform float uFlutter;
          varying vec2 vUv;
          void main() {
            vUv = uv;
            vec3 pos = position;
            // Subtle 3D wing-flutter displacement on Pegasus wings
            if (uFlutter > 0.5) {
              float distX = abs(uv.x - 0.5);
              float wingMask = smoothstep(0.14, 0.44, distX) * smoothstep(0.38, 0.72, uv.y);
              pos.z += sin(uTime * 3.6 + distX * 3.2) * wingMask * 0.14;
              pos.y += cos(uTime * 3.6) * wingMask * 0.025;
            }
            gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
          }
        `,
        fragmentShader: `
          uniform sampler2D uMap;
          uniform float uHasMap;
          uniform vec3 uGlowColor;
          varying vec2 vUv;
          void main() {
            if (uHasMap < 0.5) discard;
            vec3 raw = texture2D(uMap, vUv).rgb;
            // Convert linear sample back to perceptual luminance for crisp black-background removal
            float lum = max(raw.r, max(raw.g, raw.b));
            float keyAlpha = smoothstep(0.008, 0.095, lum);
            // Smooth outer square-edge feather so borders never show
            float edge = max(abs(vUv.x - 0.5), abs(vUv.y - 0.5));
            float edgeFade = 1.0 - smoothstep(0.44, 0.495, edge);
            float alpha = keyAlpha * edgeFade;
            if (alpha < 0.01) discard;

            // Keep realistic 3D anatomy & vivid colors with subtle celestial violet-pink rim aura
            vec3 col = raw * 1.12 + uGlowColor * (1.0 - smoothstep(0.05, 0.35, lum)) * 0.16;
            ${this.composer ? 'col = min(col, vec3(0.92));' : ''}
            gl_FragColor = vec4(col, alpha);
            ${this.composer ? '' : '#include <colorspace_fragment>'}
          }
        `,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
        side: THREE.DoubleSide,
      });
      this.materials.push(mat);

      const img = new Image();
      img.decoding = 'async';
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        if (this.disposed) return;
        const tex = createResizedPhotoTexture(img, maxCreatureDim, maxAniso);
        this.textures.push(tex);
        mat.uniforms.uMap.value = tex;
        mat.uniforms.uHasMap.value = 1;
      };
      img.src = src;
      return mat;
    };

    const addSoftHaloBehind = (parent: THREE.Object3D, pos: [number, number, number], scale: number, hex: number, opacity = 0.28) => {
      const hMat = new THREE.SpriteMaterial({
        map: glowTex,
        color: hex,
        transparent: true,
        opacity,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      this.materials.push(hMat);
      const sp = new THREE.Sprite(hMat);
      sp.position.set(pos[0], pos[1], pos[2]);
      sp.scale.setScalar(scale);
      parent.add(sp);
      return hMat;
    };

    // Helper: creates a luminous 3D zodiac emblem material with contour drop-shadow glow, subtle pulse & hover bloom
    const maxLogoDim = this.profile.isLowEnd ? 256 : this.profile.isMobile ? 384 : 512;
    const createZodiacLogoMat = (src: string, glowHex: number): THREE.ShaderMaterial => {
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uMap: { value: null },
          uHasMap: { value: 0 },
          uGlowColor: { value: new THREE.Color(glowHex) },
          uPulse: { value: 0.5 },
          uHover: { value: 0.0 },
        },
        vertexShader: `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform sampler2D uMap;
          uniform float uHasMap;
          uniform vec3 uGlowColor;
          uniform float uPulse;
          uniform float uHover;
          varying vec2 vUv;

          float sampleKey(vec2 uv) {
            vec3 c = texture2D(uMap, clamp(uv, 0.0, 1.0)).rgb;
            return smoothstep(0.015, 0.13, max(c.r, max(c.g, c.b)));
          }

          void main() {
            if (uHasMap < 0.5) discard;
            vec3 raw = texture2D(uMap, vUv).rgb;
            float lum = max(raw.r, max(raw.g, raw.b));
            float keyAlpha = smoothstep(0.012, 0.11, lum);

            // 8-tap contour drop-shadow matching soft CSS drop-shadow(0 0 12px rgba(..., 0.55))
            float r1 = 0.024;
            float r2 = 0.044;
            float acc = 0.0;
            acc += sampleKey(vUv + vec2( r1, 0.0));
            acc += sampleKey(vUv + vec2(-r1, 0.0));
            acc += sampleKey(vUv + vec2(0.0,  r1));
            acc += sampleKey(vUv + vec2(0.0, -r1));
            acc += sampleKey(vUv + vec2( r2,  r2));
            acc += sampleKey(vUv + vec2(-r2,  r2));
            acc += sampleKey(vUv + vec2( r2, -r2));
            acc += sampleKey(vUv + vec2(-r2, -r2));

            float dropGlow = (acc * 0.125) * (0.55 + uPulse * 0.16 + uHover * 0.24);
            float glowAlpha = dropGlow * (1.0 - keyAlpha);

            float edge = max(abs(vUv.x - 0.5), abs(vUv.y - 0.5));
            float edgeFade = 1.0 - smoothstep(0.45, 0.498, edge);
            float alpha = clamp(keyAlpha + glowAlpha, 0.0, 1.0) * edgeFade;
            if (alpha < 0.01) discard;

            vec3 crystalCol = raw * (1.14 + uPulse * 0.12 + uHover * 0.14) + uGlowColor * (0.06 + uPulse * 0.06 + uHover * 0.09);
            vec3 shadowCol = uGlowColor * (0.95 + uPulse * 0.15 + uHover * 0.2);
            vec3 col = mix(shadowCol, crystalCol, keyAlpha);
            ${this.composer ? 'col = min(col, vec3(0.95));' : ''}
            gl_FragColor = vec4(col, alpha);
            ${this.composer ? '' : '#include <colorspace_fragment>'}
          }
        `,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
        side: THREE.DoubleSide,
      });
      this.materials.push(mat);

      const img = new Image();
      img.decoding = 'async';
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        if (this.disposed) return;
        const tex = createResizedPhotoTexture(img, maxLogoDim, maxAniso);
        this.textures.push(tex);
        mat.uniforms.uMap.value = tex;
        mat.uniforms.uHasMap.value = 1;
      };
      img.src = src;
      return mat;
    };

    // Dedicated Zodiac Sanctuary 3D Lights (Warm Gold for Leo, Cool Sky-Cyan for Pisces, Neon Pink for Heart)
    const leoKeyLight = new THREE.PointLight(0xffcb6b, 56, 48, 1.35);
    leoKeyLight.position.set(-14.5, 5.5, 13.5);
    const piscesKeyLight = new THREE.PointLight(0x4fd1ff, 56, 48, 1.35);
    piscesKeyLight.position.set(14.5, 5.5, 13.5);
    const heartKeyLight = new THREE.PointLight(0xff6ec7, 42, 42, 1.35);
    heartKeyLight.position.set(0, 3.0, 11.5);
    const zodiacDirLight = new THREE.DirectionalLight(0xfff6ff, 1.3);
    zodiacDirLight.position.set(0, 22, 26);
    zodiacDirLight.target.position.set(0, 0, 0);
    zodiacGroup.add(leoKeyLight, piscesKeyLight, heartKeyLight, zodiacDirLight, zodiacDirLight.target);

    // Load Real 3D .glb Models for Leo (public/leo.glb) & Pisces (public/pisces.glb) with Box3 Auto-Scale & Centering
    const gltfLoader = new GLTFLoader();
    const loadZodiacGlb = (
      url: string,
      targetGroup: THREE.Group,
      targetSize: number,
      baseRotY: number,
      subtleEmissiveHex: number,
    ) => {
      gltfLoader.load(
        url,
        (gltf) => {
          if (this.disposed) return;
          const root = gltf.scene;
          root.traverse((obj) => {
            if (obj instanceof THREE.Mesh) {
              if (obj.geometry) this.geometries.push(obj.geometry);
              const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
              for (const m of mats) {
                if (!m) continue;
                this.materials.push(m);
                if (m instanceof THREE.MeshStandardMaterial || m instanceof THREE.MeshPhysicalMaterial) {
                  if (m.map) {
                    m.map.colorSpace = THREE.SRGBColorSpace;
                    m.map.anisotropy = maxAniso;
                    this.textures.push(m.map);
                  }
                  if (m.emissiveMap) {
                    m.emissiveMap.colorSpace = THREE.SRGBColorSpace;
                    this.textures.push(m.emissiveMap);
                  }
                  // Preserve original .glb colors while preventing dark/black metallic surfaces in space
                  m.metalness = Math.min(m.metalness, 0.35);
                  m.roughness = Math.max(m.roughness, 0.4);
                  if (m.emissive && m.emissive.getHex() === 0x000000) {
                    m.emissive.setHex(subtleEmissiveHex);
                    m.emissiveIntensity = 0.16;
                  }
                  m.envMapIntensity = 1.15;
                  m.needsUpdate = true;
                }
              }
            }
          });

          // Normalize bounding box (Box3) so model is perfectly centered and proportional to Heart, Planets & Pegasus
          root.updateMatrixWorld(true);
          const box = new THREE.Box3().setFromObject(root);
          const size = new THREE.Vector3();
          const center = new THREE.Vector3();
          box.getSize(size);
          box.getCenter(center);
          const maxDim = Math.max(size.x, size.y, size.z) || 1;
          const normScale = targetSize / maxDim;

          const pivot = new THREE.Group();
          root.position.sub(center);
          pivot.add(root);
          pivot.scale.setScalar(normScale);
          pivot.rotation.y = baseRotY;
          targetGroup.add(pivot);
        },
        undefined,
        (err) => {
          console.warn(`Failed to load 3D model ${url}:`, err);
        },
      );
    };

    // Real 3D Lion (Leo) on left of central neon heart
    this.leoGroup.position.set(-17.5, -0.5, 2.2);
    loadZodiacGlb('/leo.glb', this.leoGroup, 17.5, 0.32, 0x3b2610);
    addSoftHaloBehind(zodiacGroup, [-17.5, -0.5, -1.8], 24, 0xfbbf24, 0.22);

    // Volumetric 3D Beveled Pink Neon Heart (ExtrudeGeometry + soft bevel + pink Fresnel glow + radial halo)
    const zodiacHeartGeo = create3DHeartGeometry(0.24, this.profile.isMobile ? 22 : 34);
    this.geometries.push(zodiacHeartGeo);
    const zodiacHeartMat = new THREE.MeshStandardMaterial({
      color: 0xff72cc,
      emissive: 0xff2ea6,
      emissiveIntensity: this.profile.isMobile ? 1.35 : 1.18,
      roughness: 0.2,
      metalness: 0.22,
    });
    this.materials.push(zodiacHeartMat);
    const zodiacHeartSolid = new THREE.Mesh(zodiacHeartGeo, zodiacHeartMat);
    const zodiacHeartRimMat = createAtmoGlowMat(0xff9ce0, 2.2, this.profile.isMobile ? 1.15 : 0.95);
    const zodiacHeartRim = new THREE.Mesh(zodiacHeartGeo, zodiacHeartRimMat);
    zodiacHeartRim.scale.setScalar(1.08);
    this.zodiacHeartAuraMat = new THREE.SpriteMaterial({
      map: heartAuraTex,
      color: 0xff62c4,
      transparent: true,
      opacity: this.profile.isMobile ? 0.62 : 0.48,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.materials.push(this.zodiacHeartAuraMat);
    const zodiacHeartAura = new THREE.Sprite(this.zodiacHeartAuraMat);
    zodiacHeartAura.position.set(0, 0, -2.2);
    zodiacHeartAura.scale.setScalar(18.5);
    this.zodiacHeartGroup.add(zodiacHeartAura, zodiacHeartSolid, zodiacHeartRim);
    this.zodiacHeartGroup.position.set(0, 1.2, 0);

    // Real 3D Twin Fish (Pisces) on right of central neon heart
    this.piscesGroup.position.set(17.5, -0.5, 2.2);
    loadZodiacGlb('/pisces.glb', this.piscesGroup, 16.5, -0.32, 0x0f2c4a);
    addSoftHaloBehind(zodiacGroup, [17.5, -0.5, -1.8], 24, 0x38bdf8, 0.22);

    // 3D Crystal Leo Logo (♌ gold-violet) positioned cleanly beneath the 3D Lion (smooth billboarding!)
    this.leoLogoMat = createZodiacLogoMat('/assets/celestial/leo-logo.jpg', 0xfbbf24);
    this.leoLogoMesh = new THREE.Mesh(artPlaneGeo, this.leoLogoMat);
    this.leoLogoMesh.userData = { zodiacLogo: 'leo' };
    this.leoLogoMesh.renderOrder = 3;
    this.leoLogoGroup.add(this.leoLogoMesh);
    this.leoLogoHaloMat = addSoftHaloBehind(this.leoLogoGroup, [0, 0, -0.18], 1.55, 0xfbbf24, 0.36);
    this.leoLogoGroup.position.set(-17.5, -10.8, 3.2);
    this.leoLogoGroup.scale.setScalar(4.85);

    // 3D Crystal Pisces Logo (♓ sky-blue-violet) positioned cleanly beneath the 3D Pisces (smooth billboarding!)
    this.piscesLogoMat = createZodiacLogoMat('/assets/celestial/pisces-logo.jpg', 0x38bdf8);
    this.piscesLogoMesh = new THREE.Mesh(artPlaneGeo, this.piscesLogoMat);
    this.piscesLogoMesh.userData = { zodiacLogo: 'pisces' };
    this.piscesLogoMesh.renderOrder = 3;
    this.piscesLogoGroup.add(this.piscesLogoMesh);
    this.piscesLogoHaloMat = addSoftHaloBehind(this.piscesLogoGroup, [0, 0, -0.18], 1.55, 0x38bdf8, 0.36);
    this.piscesLogoGroup.position.set(17.5, -10.8, 3.2);
    this.piscesLogoGroup.scale.setScalar(4.85);

    this.zodiacLogoHoverTargets = [this.leoLogoMesh, this.piscesLogoMesh];

    // Flowing cosmic stardust stream bridging Leo -> Heart -> Pisces
    const streamCount = this.profile.isMobile ? 48 : 96;
    const streamPos = new Float32Array(streamCount * 3);
    const bridgeCurve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(-14, -0.2, 1.8),
      new THREE.Vector3(0, 2.4, 0.4),
      new THREE.Vector3(14, -0.2, 1.8),
    );
    const tmpP = new THREE.Vector3();
    for (let i = 0; i < streamCount; i++) {
      bridgeCurve.getPoint(i / streamCount, tmpP);
      streamPos[i * 3] = tmpP.x + (Math.random() - 0.5) * 1.4;
      streamPos[i * 3 + 1] = tmpP.y + (Math.random() - 0.5) * 1.4;
      streamPos[i * 3 + 2] = tmpP.z + (Math.random() - 0.5) * 1.0;
    }
    const streamGeo = new THREE.BufferGeometry();
    streamGeo.setAttribute('position', new THREE.BufferAttribute(streamPos, 3));
    this.geometries.push(streamGeo);
    const streamMat = new THREE.PointsMaterial({
      size: 0.72,
      map: glowTex,
      color: 0xffc6ec,
      transparent: true,
      opacity: 0.8,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.materials.push(streamMat);

    zodiacGroup.add(
      this.leoGroup,
      this.zodiacHeartGroup,
      this.piscesGroup,
      this.leoLogoGroup,
      this.piscesLogoGroup,
      new THREE.Points(streamGeo, streamMat),
    );
    this.celestialBackdropGroup.add(zodiacGroup);

    registerVisitable(
      new THREE.BoxGeometry(48, 28, 10),
      zodiacCenter,
      new THREE.Vector3(0, 0.5, 0),
      new THREE.Vector3(0, 2, 34),
      'Ruang Zodiak: Leo ♥ Pisces',
    );

    // =========================================================================
    // 2. REALISTIC 3D CRYSTAL WINGED PEGASUS (with subtle 3D wing flutter & stardust trail)
    // =========================================================================
    this.pegasusMat = createCelestialCreatureMat('/assets/celestial/pegasus.jpg', 0x8b5cf6, true);
    const pegBodyMesh = new THREE.Mesh(pegasusPlaneGeo, this.pegasusMat);
    pegBodyMesh.scale.set(17.5, 17.5, 1);
    this.pegasusGroup.add(pegBodyMesh);
    addSoftHaloBehind(this.pegasusGroup, [0, 0, -0.8], 19, 0x8b5cf6, 0.26);

    this.pegasusGroup.position.set(-28, 22, -32);
    this.celestialBackdropGroup.add(this.pegasusGroup);

    // Shimmering trailing stardust stream behind Pegasus
    const trailCount = this.profile.isMobile ? 34 : 64;
    this.pegasusTrailPositions = new Float32Array(trailCount * 3);
    const trailGeo = new THREE.BufferGeometry();
    trailGeo.setAttribute('position', new THREE.BufferAttribute(this.pegasusTrailPositions, 3));
    this.geometries.push(trailGeo);
    const trailMat = new THREE.PointsMaterial({
      size: 0.78,
      map: glowTex,
      color: 0xf6c6ff,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.materials.push(trailMat);
    this.pegasusTrailPoints = new THREE.Points(trailGeo, trailMat);
    this.celestialBackdropGroup.add(this.pegasusTrailPoints);

    registerVisitable(
      new THREE.SphereGeometry(7.5, 12, 12),
      new THREE.Vector3(-28, 22, -32),
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(4, 2, 18),
      'Pegasus Starlight',
    );

    // =========================================================================
    // 3. REAL 3D PLANETS & MOON (Full 3D Meshes with Atmospheric Fresnel Glow!)
    // =========================================================================
    // A. Ringed Saturn (38, 18, -36)
    const saturnTex = createBandedPlanetTexture(['#5a3b6e', '#c88c96', '#f2c4a2', '#b87fa8', '#462a5e'], 256);
    this.textures.push(saturnTex);
    const saturnSphereGeo = new THREE.SphereGeometry(4.6, 32, 24);
    const saturnAtmoGeo = new THREE.SphereGeometry(5.05, 24, 18);
    const saturnMat = new THREE.MeshStandardMaterial({
      map: saturnTex,
      roughness: 0.72,
      metalness: 0.08,
      emissive: 0x2a1438,
      emissiveIntensity: 0.35,
    });
    const saturnRingGeo = new THREE.RingGeometry(5.8, 10.6, 64);
    saturnRingGeo.rotateX(Math.PI / 2);
    const saturnRingMat = new THREE.MeshBasicMaterial({
      color: 0xf0cce2,
      transparent: true,
      opacity: 0.48,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.geometries.push(saturnSphereGeo, saturnAtmoGeo, saturnRingGeo);
    this.materials.push(saturnMat, saturnRingMat);

    const saturnBody = new THREE.Mesh(saturnSphereGeo, saturnMat);
    const saturnAtmo = new THREE.Mesh(saturnAtmoGeo, createAtmoGlowMat(0xffb8e0, 3.0, 0.75));
    const saturnRing = new THREE.Mesh(saturnRingGeo, saturnRingMat);
    saturnRing.rotation.x = 0.36;
    saturnRing.rotation.z = 0.22;
    this.saturnGroup.add(saturnBody, saturnAtmo, saturnRing);
    this.saturnGroup.position.set(38, 18, -36);
    this.celestialBackdropGroup.add(this.saturnGroup);

    registerVisitable(
      new THREE.SphereGeometry(9.5, 12, 12),
      new THREE.Vector3(38, 18, -36),
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(-4, 5, 20),
      'Planet Saturnus',
    );

    // B. Violet-Blue Gas Giant (18, 24, -46)
    const gasTex = createBandedPlanetTexture(['#2b2272', '#4c54cc', '#7d92ff', '#4b32a8'], 192);
    this.textures.push(gasTex);
    const gasGeo = new THREE.SphereGeometry(2.9, 28, 20);
    const gasAtmoGeo = new THREE.SphereGeometry(3.25, 20, 16);
    const gasMat = new THREE.MeshStandardMaterial({
      map: gasTex,
      roughness: 0.68,
      emissive: 0x1e2068,
      emissiveIntensity: 0.45,
    });
    this.geometries.push(gasGeo, gasAtmoGeo);
    this.materials.push(gasMat);
    this.gasPlanetMesh = new THREE.Mesh(gasGeo, gasMat);
    this.gasPlanetMesh.position.set(18, 24, -46);
    const gasAtmo = new THREE.Mesh(gasAtmoGeo, createAtmoGlowMat(0x78b8ff, 3.0, 0.8));
    this.gasPlanetMesh.add(gasAtmo);
    this.celestialBackdropGroup.add(this.gasPlanetMesh);

    registerVisitable(
      new THREE.SphereGeometry(4.8, 12, 12),
      new THREE.Vector3(18, 24, -46),
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(-2, 2, 13),
      'Planet Gas Biru',
    );

    // C. Real 3D Cratered Silver-Lavender Moon (-36, 24, -44) — NO Unicode emoji!
    const moonTex = createMoonTexture(192);
    this.textures.push(moonTex);
    const moonGeo = new THREE.SphereGeometry(2.5, 24, 18);
    const moonAtmoGeo = new THREE.SphereGeometry(2.85, 18, 14);
    const moonMat = new THREE.MeshStandardMaterial({
      map: moonTex,
      roughness: 0.82,
      emissive: 0x3a2e5c,
      emissiveIntensity: 0.32,
    });
    this.geometries.push(moonGeo, moonAtmoGeo);
    this.materials.push(moonMat);
    this.moonMesh = new THREE.Mesh(moonGeo, moonMat);
    this.moonMesh.position.set(-36, 24, -44);
    this.moonMesh.add(new THREE.Mesh(moonAtmoGeo, createAtmoGlowMat(0xe8dcff, 3.2, 0.65)));
    this.celestialBackdropGroup.add(this.moonMesh);

    registerVisitable(
      new THREE.SphereGeometry(4.2, 12, 12),
      new THREE.Vector3(-36, 24, -44),
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(3, 1.5, 12),
      'Bulan Kosmik',
    );

    // D. Floating 3D Crystal Asteroids
    const crystalGeo = new THREE.IcosahedronGeometry(1.1, 0);
    const crystalMat = new THREE.MeshStandardMaterial({
      color: 0xb69cff,
      emissive: 0x4b2886,
      emissiveIntensity: 0.45,
      roughness: 0.35,
      metalness: 0.4,
    });
    this.geometries.push(crystalGeo);
    this.materials.push(crystalMat);
    const crystalCoords: Array<[number, number, number, number]> = [
      [-34, 9, -36, 1.0],
      [34, 6, -34, 1.2],
      [24, -12, -32, 0.9],
    ];
    for (const [x, y, z, sc] of crystalCoords) {
      const m = new THREE.Mesh(crystalGeo, crystalMat);
      m.position.set(x, y, z);
      m.scale.setScalar(sc);
      this.celestialBackdropGroup.add(m);
    }

    this.scene.add(this.celestialBackdropGroup);
  }

  /**
   * Smoothly resets all user-dragged / displaced photos back to their original orbital formation
   * over 0.8s (cubic-bezier ease-out) whenever the song is replayed from 0:00!
   */
  public resetPhotoFormation(): void {
    if (this.draggingPhotoIdx !== null) {
      this.draggingPhotoIdx = null;
      this.controls.enabled = true;
    }
    this.freeExploreMode = false;
    this.isFlyingToTarget = false;

    for (let i = 0; i < this.photoItems.length; i++) {
      const item = this.photoItems[i];
      item.resetStartPos = item.worldPos.clone();
      item.resetProgress = 0;
      item.customPinnedPos = null;
      item.floatBlend = 0;
    }
  }

  /**
   * Public Quick-Teleport method so UI buttons can smoothly fly the camera to any cosmic landmark!
   */
  public flyToZone(zone: CosmicZone): void {
    const isPortrait = this.camera.aspect < 0.95;
    if (zone === 'blackhole') {
      this.flyDestLook.set(0, 0, 0);
      this.flyDestCam.set(0, 7.5, isPortrait ? 34 : 25);
      this.freeExploreMode = false;
      this.isFlyingToTarget = true;
    } else if (zone === 'zodiac') {
      this.flyDestLook.set(0, 14.5, -56);
      this.flyDestCam.set(0, 16, isPortrait ? -14 : -22);
      this.freeExploreMode = true;
      this.isFlyingToTarget = true;
    } else if (zone === 'planets') {
      this.flyDestLook.set(34, 19, -38);
      this.flyDestCam.set(28, 24, isPortrait ? -10 : -15);
      this.freeExploreMode = true;
      this.isFlyingToTarget = true;
    } else if (zone === 'pegasus') {
      this.flyDestLook.copy(this.pegasusGroup.position);
      this.flyDestCam.copy(this.pegasusGroup.position).add(new THREE.Vector3(4, 2, isPortrait ? 22 : 17));
      this.freeExploreMode = true;
      this.isFlyingToTarget = true;
    }
  }

  private buildInwardAccretionStream(glowTex: THREE.CanvasTexture): void {
    const count = this.profile.isLowEnd ? 110 : this.profile.isMobile ? 165 : 380;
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
      size: this.profile.isMobile ? 0.32 * Math.max(1.15, this.profile.particleDprScale * 0.85) : 0.32,
      map: glowTex,
      vertexColors: true,
      transparent: true,
      opacity: this.profile.isMobile ? 0.8 : 0.64,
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

    // Sleek dark cosmic 3D card body material (thin BoxGeometry edges + dark cosmic obsidian-violet back face)
    const cardBodyMat = new THREE.MeshStandardMaterial({
      color: 0x0b071e,
      emissive: 0x26124d,
      emissiveIntensity: 0.38,
      metalness: 0.45,
      roughness: 0.36,
    });
    this.materials.push(cardBodyMat);

    // 1. Glowing pink-magenta elliptical 3D orbit rings (lightweight closed TubeGeometry scaled by DPR so
    //    orbit lines stay visibly bright & crisp on 2x/3x Retina mobile screens instead of 1px WebGL lines!)
    const ringSegs = this.profile.isMobile ? 68 : 112;
    const guideColors = [0xff72cc, 0xff54be, 0xd868ff];
    const orbitThicknessScale = (0.72 + this.profile.particleDprScale * 0.28) * (this.profile.isMobile ? 1.25 : 1.0);
    ORBIT_LAYERS.forEach((layer, li) => {
      const curvePts: THREE.Vector3[] = [];
      for (let s = 0; s < ringSegs; s++) {
        const ang = (s / ringSegs) * Math.PI * 2;
        const p = new THREE.Vector3();
        evalEllipticalOrbit(ang, layer.rx, layer.rz, layer.tiltX, layer.tiltZ, 0, p);
        curvePts.push(p);
      }
      const curve = new THREE.CatmullRomCurve3(curvePts, true);
      const tubeRadius = (0.04 + li * 0.008) * orbitThicknessScale;
      const gGeo = new THREE.TubeGeometry(curve, ringSegs, tubeRadius, 3, true);
      this.geometries.push(gGeo);

      const gMat = new THREE.MeshBasicMaterial({
        color: guideColors[li % guideColors.length],
        transparent: true,
        opacity: (li === 0 ? 0.72 : li === 1 ? 0.62 : 0.48) * (this.profile.isMobile ? 1.15 : 1.0),
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      this.materials.push(gMat);
      this.orbitGuideMats.push(gMat);

      const ringMesh = new THREE.Mesh(gGeo, gMat);
      this.scene.add(ringMesh);
      this.orbitGuideLines.push(ringMesh);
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
    // True-sRGB bright, crisp, undistorted rounded-corner photo shader with slim luminous lavender-white rim.
    // Includes <colorspace_fragment> so SRGBColorSpace textures decode & re-encode accurately (never dark/linear!).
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

        // Slim luminous white-lavender rounded rim border (never covers photo content)
        float borderMask = smoothstep(-0.024, -0.007, sdf);
        vec2 innerUv = clamp((vUv - 0.02) / 0.96, 0.0, 1.0);

        vec3 col = uHasMap > 0.5
          ? texture2D(uMap, innerUv).rgb
          : mix(vec3(0.08, 0.04, 0.22), vec3(0.18, 0.08, 0.36), vUv.y);

        // Gentle natural photographic lift in linear space so faces & details pop cleanly without overexposing
        float exposure = mix(1.18, 1.28, uFocus) * (1.0 - uLyricodeDim * 0.10);
        col *= exposure;
        // Soft highlight protection (prevents clipping bright areas to flat white)
        col = col / (1.0 + col * 0.06);

        // Crisp bright soft-pink & pearl-white rim light on the frame edge
        vec3 borderCol = mix(vec3(1.0, 0.82, 0.94), vec3(1.0, 0.62, 0.86), uFocus * 0.5 + vUv.x * 0.45);
        col = mix(col, borderCol, borderMask * (0.9 + uFocus * 0.1));

        // Smooth antialiased rounded outer edge (100% opaque photo interior)
        // Soft-clamp below bloom threshold when EffectComposer is active so photos stay crisp & unbloomed!
        float edgeAlpha = 1.0 - smoothstep(-0.007, 0.0, sdf);
        ${this.composer ? 'col = min(col, vec3(0.79));' : ''}
        gl_FragColor = vec4(col, edgeAlpha);
        ${this.composer ? '' : '#include <colorspace_fragment>'}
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
        toneMapped: false,
        side: THREE.FrontSide,
      });
      this.materials.push(photoMat);

      const photoMesh = new THREE.Mesh(unitPlane, photoMat);
      photoMesh.position.z = 0.048;
      photoMesh.renderOrder = 6;
      photoMesh.userData.photoIndex = index;
      group.add(photoMesh);

      // Thin 3D BoxGeometry card body with dark cosmic sides & dark cosmic back face!
      const backMesh = new THREE.Mesh(unitBox, cardBodyMat);
      backMesh.position.z = 0;
      backMesh.renderOrder = 5;
      backMesh.userData.photoIndex = index;
      group.add(backMesh);

      this.clickablePhotos.push(photoMesh, backMesh);

      // Hide legacy frame bars since card thickness & back are now a single crisp 3D BoxGeometry slab
      const frameBars: THREE.Mesh[] = [];
      for (let b = 0; b < 4; b++) {
        const bar = new THREE.Mesh(unitBox, cardBodyMat);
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
      haloMesh.position.z = -0.06;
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
        customPinnedPos: null,
        // Randomized 4s - 7s zero-gravity float periods per photo so they drift organically out of sync
        floatSpeedX: (Math.PI * 2) / (4.1 + ((index * 1.37) % 2.9)),
        floatSpeedY: (Math.PI * 2) / (4.4 + ((index * 1.91) % 2.6)),
        floatSpeedRot: (Math.PI * 2) / (4.6 + ((index * 1.13) % 2.4)),
        floatPhaseX: index * 1.7,
        floatPhaseY: index * 2.3 + 0.8,
        floatPhaseRot: index * 1.1 + 0.4,
        floatBlend: 0,
        resetStartPos: null,
        resetProgress: 1,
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
    const count = this.profile.isLowEnd ? 56 : this.profile.isMobile ? 88 : 190;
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
        uPixelRatio: { value: this.particleDpr },
        uOpacity: { value: this.profile.isMobile ? 0.85 : 0.72 },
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
          vGlow = 0.35 + 0.65 * pow(max(0.0001, 0.5 + 0.5 * sin(uTime * 2.1 + aPhase)), 2.0);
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
            float tail = pow(max(0.0001, clamp(vUv.x, 0.0, 1.0)), 2.4);
            float coreY = exp(-abs(vUv.y - 0.5) * 9.5);
            vec3 col = mix(vec3(0.55, 0.48, 0.98), vec3(1.0, 0.96, 1.0), head);
            float alpha = tail * coreY * uOpacity;
            gl_FragColor = vec4(clamp(col * (1.2 + head * 0.9), 0.0, 3.0), alpha);
            ${this.composer ? '' : '#include <colorspace_fragment>'}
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
    const count = this.profile.isLowEnd ? 150 : this.profile.isMobile ? 220 : 440;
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
        uPixelRatio: { value: this.particleDpr },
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
    // Thin 3D BoxGeometry card slab slightly inset to match rounded corners while showing crisp 3D depth & dark cosmic back
    item.backMesh.scale.set(w * 0.97, h * 0.97, 0.09);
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
    this.clickBurstLife = 1.0;

    // Launch radial burst of pink stardust & tiny heart-shaped sparkles outward from the 3D Heart Black Hole
    const count = this.clickBurstPositions.length / 3;
    for (let i = 0; i < count; i++) {
      const t = (i / count) * Math.PI * 2;
      const hp = evalHeart2D(t, 0.14);
      this.clickBurstPositions[i * 3] = hp.x + (Math.random() - 0.5) * 0.4;
      this.clickBurstPositions[i * 3 + 1] = hp.y + (Math.random() - 0.5) * 0.4;
      this.clickBurstPositions[i * 3 + 2] = (Math.random() - 0.5) * 0.8;

      const speed = 4.5 + Math.random() * 8.5;
      const len = Math.hypot(hp.x, hp.y) || 1;
      const vx = (hp.x / len) * speed + (Math.random() - 0.5) * 2.2;
      const vy = (hp.y / len) * speed + (Math.random() - 0.5) * 2.2;
      const vz = (Math.random() - 0.5) * speed * 0.85;
      this.clickBurstVelocities[i * 3] = vx;
      this.clickBurstVelocities[i * 3 + 1] = vy;
      this.clickBurstVelocities[i * 3 + 2] = vz;
    }
    (this.clickBurstPoints.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    this.clickBurstPoints.visible = true;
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
      this.hoveredZodiacLogo = null;
      this.renderer.domElement.style.cursor = 'default';
      return;
    }

    // Handle Finale (4:33) Free Photo Drag-and-Drop (photo moves freely & stays where dropped!)
    if (this.draggingPhotoIdx !== null && this.activePointers.has(e.pointerId)) {
      this.dragMoved = Math.hypot(e.clientX - this.dragStartX, e.clientY - this.dragStartY);
      const item = this.photoItems[this.draggingPhotoIdx];
      if (item && this.dragMoved > 4) {
        this.raycaster.setFromCamera(this.pointerNDC, this.camera);
        if (this.raycaster.ray.intersectPlane(this.dragPlane, this.dragHitPoint)) {
          const target = this.dragHitPoint.clone().add(this.dragOffset);
          // Clamp within comfortable 3D space so photos never get lost off-infinity
          if (target.length() > 36) target.setLength(36);
          item.customPinnedPos = target;
        }
        this.renderer.domElement.style.cursor = 'grabbing';
      }
      return;
    }

    if (this.activePointers.has(e.pointerId)) {
      this.dragMoved = Math.hypot(e.clientX - this.dragStartX, e.clientY - this.dragStartY);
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
      this.hoveredZodiacLogo = null;
      this.renderer.domElement.style.cursor = 'pointer';
    } else {
      const bhHits = this.raycaster.intersectObject(this.clickProxyMesh, false);
      this.isHoveringBlackHole = bhHits.length > 0;
      if (this.isHoveringBlackHole) {
        this.hoveredZodiacLogo = null;
        this.renderer.domElement.style.cursor = 'pointer';
      } else {
        const logoHits = this.raycaster.intersectObjects(this.zodiacLogoHoverTargets, false);
        if (logoHits.length > 0) {
          const hitTag = logoHits[0].object.userData.zodiacLogo;
          this.hoveredZodiacLogo = hitTag === 'leo' || hitTag === 'pisces' ? hitTag : null;
          this.renderer.domElement.style.cursor = 'pointer';
        } else {
          this.hoveredZodiacLogo = null;
          const visitHits = this.raycaster.intersectObjects(this.visitableProxies, false);
          this.renderer.domElement.style.cursor = visitHits.length > 0 ? 'pointer' : 'grab';
        }
      }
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
      this.draggingPhotoIdx = null;

      // In Finale (including 4:33 / 4:33), allow grabbing & dragging any photo freely to a new permanent spot!
      if (state.audioTime >= TIMELINE.FINALE_START) {
        const rect = this.renderer.domElement.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          this.pointerNDC.set(
            ((e.clientX - rect.left) / rect.width) * 2 - 1,
            -((e.clientY - rect.top) / rect.height) * 2 + 1,
          );
          this.raycaster.setFromCamera(this.pointerNDC, this.camera);
          const photoHits = this.raycaster.intersectObjects(this.clickablePhotos, false);
          if (photoHits.length > 0) {
            const idx = photoHits[0].object.userData.photoIndex;
            if (typeof idx === 'number' && this.photoItems[idx]) {
              const item = this.photoItems[idx];
              this.draggingPhotoIdx = idx;
              // Temporarily pause OrbitControls while dragging a photo card!
              this.controls.enabled = false;
              this.camera.getWorldDirection(this.camForward);
              this.dragPlane.setFromNormalAndCoplanarPoint(this.camForward, item.worldPos);
              if (this.raycaster.ray.intersectPlane(this.dragPlane, this.dragHitPoint)) {
                this.dragOffset.subVectors(item.worldPos, this.dragHitPoint);
              } else {
                this.dragOffset.set(0, 0, 0);
              }
            }
          }
        }
      }
    } else if (this.activePointers.size === 2) {
      this.draggingPhotoIdx = null;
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
    const draggedIdx = this.draggingPhotoIdx;
    const wasPhotoDrag = draggedIdx !== null && this.dragMoved >= tapTolerance;
    if (draggedIdx !== null) {
      this.controls.enabled = true;
    }
    this.draggingPhotoIdx = null;
    if (wasPhotoDrag && draggedIdx !== null) {
      // Resume smooth zero-gravity floating seamlessly from the newly dropped coordinate (zero jump!)
      const item = this.photoItems[draggedIdx];
      if (item) {
        item.floatPhaseX = -this.simTime * item.floatSpeedX;
        item.floatPhaseY = Math.PI * 0.5 - this.simTime * item.floatSpeedY;
        item.floatPhaseRot = -this.simTime * item.floatSpeedRot;
        item.floatBlend = 0;
      }
      this.isDragging = false;
      this.renderer.domElement.style.cursor = 'grab';
      return;
    }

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
      return;
    }

    // Click-to-Visit any 3D Planet, Zodiac Sanctuary, or Pegasus!
    const visitHits = this.raycaster.intersectObjects(this.visitableProxies, false);
    if (visitHits.length > 0) {
      const hitObj = visitHits[0].object;
      if (hitObj.userData.visitCam && hitObj.userData.visitLook) {
        this.flyDestCam.copy(hitObj.userData.visitCam);
        this.flyDestLook.copy(hitObj.userData.visitLook);
        this.freeExploreMode = true;
        this.isFlyingToTarget = true;
      }
    }
  }

  private handleWheel(e: WheelEvent): void {
    const state = this.getState();
    if (!state.isEntered || state.isModalOpen) return;
    e.preventDefault();
    const zoomStep = 1 + Math.sign(e.deltaY) * Math.min(0.18, Math.abs(e.deltaY) * 0.0012);
    this.userZoomTarget = THREE.MathUtils.clamp(this.userZoomTarget * zoomStep, 0.25, 3.6);
  }

  private handleResize(): void {
    if (this.disposed) return;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.fov = w < h ? 55 : 45;
    this.camera.updateProjectionMatrix();
    this.controls.maxDistance = w < h ? 115 : 95;
    const renderPr = this.isSoftwareGl ? 1 : this.profile.maxPixelRatio * this.adaptiveDprScale;
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(renderPr);
    if (this.composer) {
      const composerPr = this.profile.isMobile ? Math.min(1.35, renderPr) : renderPr;
      this.composer.setPixelRatio(composerPr);
      this.composer.setSize(w, h);
    }
    if (this.bloomPass) {
      this.bloomPass.setSize(w, h);
    }
    // Keep particles scaled cleanly by Math.min(window.devicePixelRatio, 2) on Retina screens
    this.particleDpr = Math.min(window.devicePixelRatio || 1, 2.0) * (this.profile.isMobile ? 1.18 : 1.0);
    this.starMat.uniforms.uPixelRatio.value = this.particleDpr;
    this.dustMat.uniforms.uPixelRatio.value = this.particleDpr;
    this.fireflyMat.uniforms.uPixelRatio.value = this.particleDpr;
    this.heartMat.uniforms.uPixelRatio.value = this.particleDpr;
    this.clickBurstMat.uniforms.uPixelRatio.value = this.particleDpr;
  }

  private updateScene(dt: number): void {
    const state = this.getState();
    const audioTime = Math.max(0, state.audioTime);

    // Auto-detect song replay back to 0:00 -> smoothly glide all dragged photos back to orbit formation!
    if (this.prevAudioTime >= TIMELINE.FINALE_START - 1.0 && audioTime < 2.0) {
      this.resetPhotoFormation();
    }
    this.prevAudioTime = audioTime;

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

    // Concentric Heart-Shaped Pink Shockwaves on click/tap or 01:48 transition
    if (this.pulseWaveProgress < 1.2) {
      this.pulseWaveProgress = Math.min(1.2, this.pulseWaveProgress + dt * 0.62);
      for (let i = 0; i < this.heartShockwaves.length; i++) {
        const sw = this.heartShockwaves[i];
        const localP = clamp01((this.pulseWaveProgress - sw.delay) / 0.95);
        if (localP > 0 && localP < 1) {
          sw.mesh.visible = true;
          const sc = 1.05 + Math.pow(localP, 0.78) * 4.8;
          sw.mesh.scale.setScalar(sc);
          sw.mesh.quaternion.copy(this.camera.quaternion);
          sw.mat.uniforms.uAlpha.value = Math.sin(localP * Math.PI) * (1 - localP) * 0.92;
        } else {
          sw.mesh.visible = false;
        }
      }
    } else {
      for (let i = 0; i < this.heartShockwaves.length; i++) {
        this.heartShockwaves[i].mesh.visible = false;
      }
    }

    // Update interactive click burst of pink stardust & tiny heart-shaped sparkles
    if (this.clickBurstLife > 0.005) {
      this.clickBurstLife = Math.max(0, this.clickBurstLife - dt * 0.46);
      const count = this.clickBurstPositions.length / 3;
      const drag = Math.exp(-dt * 1.45);
      for (let i = 0; i < count; i++) {
        this.clickBurstVelocities[i * 3] *= drag;
        this.clickBurstVelocities[i * 3 + 1] *= drag;
        this.clickBurstVelocities[i * 3 + 2] *= drag;
        this.clickBurstPositions[i * 3] += this.clickBurstVelocities[i * 3] * dt;
        this.clickBurstPositions[i * 3 + 1] += this.clickBurstVelocities[i * 3 + 1] * dt;
        this.clickBurstPositions[i * 3 + 2] += this.clickBurstVelocities[i * 3 + 2] * dt;
      }
      (this.clickBurstPoints.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      this.clickBurstPoints.quaternion.copy(this.camera.quaternion);
      this.clickBurstMat.uniforms.uAlpha.value = Math.pow(this.clickBurstLife, 1.35) * 0.95;
      this.clickBurstPoints.visible = true;
    } else {
      this.clickBurstPoints.visible = false;
    }

    // Subtle continuous heart-shaped gravitational energy ripples
    for (let i = 0; i < this.gravWaves.length; i++) {
      const gw = this.gravWaves[i];
      const cyc = (audioTime * 0.14 + this.simTime * 0.04 + gw.phase) % 1.0;
      const rScale = 1.05 + cyc * 3.2;
      gw.mesh.scale.setScalar(rScale);
      gw.mesh.quaternion.copy(this.camera.quaternion);
      const waveAlpha = Math.sin(cyc * Math.PI) * (1.0 - cyc) * (0.2 + climaxEnergy * 0.22);
      gw.mat.uniforms.uAlpha.value = waveAlpha;
    }

    // Update 3D Heart Black Hole & 2-Way Wormhole shaders
    const bhTransition = transitionFlare + climaxEnergy * 0.45;
    this.heartCoreMesh.quaternion.copy(this.camera.quaternion);
    this.heartCoreMesh.rotateY(Math.sin(this.simTime * 0.55) * 0.14);
    this.heartCoreMesh.rotateX(Math.cos(this.simTime * 0.42) * 0.08);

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

    // Position the guaranteed Additive Pink-White-Magenta Glow Aura directly behind the pure #000000 Heart core
    // along the camera view direction so depthTest keeps the heart interior void-black from all 360° angles!
    _v1.copy(this.camera.position).normalize();
    this.heartAuraOuter.position.copy(_v1).multiplyScalar(-1.45);
    this.heartAuraInner.position.copy(_v1).multiplyScalar(-1.12);
    const auraBreath = 1.0 + Math.sin(this.simTime * 1.65) * 0.045 + this.clickPulse * 0.34 + climaxEnergy * 0.22;
    this.heartAuraOuter.scale.setScalar(16.2 * auraBreath);
    this.heartAuraInner.scale.setScalar(9.6 * (1.0 + Math.sin(this.simTime * 2.1 + 0.8) * 0.035 + this.clickPulse * 0.28));
    const auraBaseOuter = this.profile.isMobile ? 0.62 : 0.44;
    const auraBaseInner = this.profile.isMobile ? 0.66 : 0.48;
    const auraSurge = 1.0 + this.clickPulse * 0.45 + (this.hoverGlow + queuedAura) * 0.2 + bhTransition * 0.35;
    this.heartAuraOuterMat.opacity = Math.min(0.95, auraBaseOuter * auraSurge);
    this.heartAuraInnerMat.opacity = Math.min(0.98, auraBaseInner * auraSurge);

    this.wormholeMat.uniforms.uTime.value = this.simTime;
    this.wormholeMat.uniforms.uPulse.value = this.clickPulse + climaxEnergy * 0.7;
    this.wormholeCoreMat.uniforms.uTime.value = this.simTime;
    this.wormholeCoreMat.uniforms.uPulse.value = this.clickPulse + climaxEnergy * 0.7;
    // Keep 2-way wormhole aligned diagonally relative to camera azimuth; Zodiac & Planets live in real 3D space!
    const camAzim = Math.atan2(this.camera.position.x, this.camera.position.z);
    this.wormholeGroup.rotation.y = camAzim;
    this.backdropMat.uniforms.uTime.value = this.simTime;

    // Animate Crystal Pegasus (smooth camera-facing billboarding + wing flutter + graceful glide + shimmering trail)
    this.pegasusMat.uniforms.uTime.value = this.simTime;
    const pegX = -28 + Math.sin(this.simTime * 0.22) * 3.8;
    const pegY = 22 + Math.cos(this.simTime * 0.52) * 1.3;
    this.pegasusGroup.position.set(pegX, pegY, -32);
    this.pegasusGroup.lookAt(this.camera.position);
    this.pegasusGroup.rotateZ(Math.cos(this.simTime * 0.52) * 0.055);
    const trailN = this.pegasusTrailPositions.length / 3;
    for (let i = 0; i < trailN; i++) {
      const frac = i / trailN;
      this.pegasusTrailPositions[i * 3] = pegX - 4.2 - frac * 16.0;
      this.pegasusTrailPositions[i * 3 + 1] =
        pegY - Math.sin(frac * 3.2 - this.simTime * 1.4) * 1.4 - frac * 1.5;
      this.pegasusTrailPositions[i * 3 + 2] = -32;
    }
    (this.pegasusTrailPoints.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;

    // Living 3D Animation on Real .glb Leo, .glb Pisces & Volumetric 3D Beveled Zodiac Heart
    this.leoGroup.position.y = -0.5 + Math.sin(this.simTime * 0.85) * 0.65;
    this.leoGroup.rotation.y = Math.sin(this.simTime * 0.42) * 0.36 + this.smoothPointerX * 0.28;
    this.leoGroup.rotation.z = Math.sin(this.simTime * 0.55) * 0.03;

    this.piscesGroup.position.y = -0.5 + Math.cos(this.simTime * 0.78 + 1.1) * 0.65;
    this.piscesGroup.rotation.y = this.simTime * 0.24 + this.smoothPointerX * 0.22;
    this.piscesGroup.rotation.z = Math.sin(this.simTime * 0.48 + 0.7) * 0.04;

    this.zodiacHeartGroup.position.y = 1.2 + Math.sin(this.simTime * 1.05 + 0.4) * 0.5;
    this.zodiacHeartGroup.rotation.y = Math.sin(this.simTime * 0.55) * 0.42 + this.smoothPointerX * 0.25;
    const hScale = 1 + Math.sin(this.simTime * 1.45) * 0.04;
    this.zodiacHeartGroup.scale.setScalar(hScale);
    this.zodiacHeartAuraMat.opacity = (this.profile.isMobile ? 0.6 : 0.46) + Math.sin(this.simTime * 1.45) * 0.1;

    // 3D Crystal Zodiac Logos (Leo ♌ & Pisces ♓): smooth billboarding toward camera + floating + pulse + 400ms hover scale(1.1)
    const logoBaseScale = isPortrait ? 4.35 : 4.85;
    this.leoLogoHover = THREE.MathUtils.damp(
      this.leoLogoHover,
      this.hoveredZodiacLogo === 'leo' ? 1 : 0,
      7.5,
      dt,
    );
    this.piscesLogoHover = THREE.MathUtils.damp(
      this.piscesLogoHover,
      this.hoveredZodiacLogo === 'pisces' ? 1 : 0,
      7.5,
      dt,
    );

    const leoPulse = 0.5 + 0.5 * Math.sin(this.simTime * 1.9 + 0.3);
    this.leoLogoGroup.position.y = -10.8 + Math.sin(this.simTime * 0.85 - 0.85) * 0.36;
    this.leoLogoGroup.lookAt(this.camera.position);
    this.leoLogoGroup.rotateZ(Math.sin(this.simTime * 0.55 - 0.7) * 0.032);
    this.leoLogoGroup.scale.setScalar(logoBaseScale * (1.0 + this.leoLogoHover * 0.1 + leoPulse * 0.018));
    this.leoLogoMat.uniforms.uPulse.value = leoPulse;
    this.leoLogoMat.uniforms.uHover.value = this.leoLogoHover;
    this.leoLogoHaloMat.opacity = 0.34 + leoPulse * 0.16 + this.leoLogoHover * 0.18;

    const piscesPulse = 0.5 + 0.5 * Math.sin(this.simTime * 1.9 + 2.1);
    this.piscesLogoGroup.position.y = -10.8 + Math.cos(this.simTime * 0.78 + 0.2) * 0.36;
    this.piscesLogoGroup.lookAt(this.camera.position);
    this.piscesLogoGroup.rotateZ(Math.sin(this.simTime * 0.48 + 1.55) * 0.035);
    this.piscesLogoGroup.scale.setScalar(logoBaseScale * (1.0 + this.piscesLogoHover * 0.1 + piscesPulse * 0.018));
    this.piscesLogoMat.uniforms.uPulse.value = piscesPulse;
    this.piscesLogoMat.uniforms.uHover.value = this.piscesLogoHover;
    this.piscesLogoHaloMat.opacity = 0.34 + piscesPulse * 0.16 + this.piscesLogoHover * 0.18;

    // Slow axial rotation of real 3D Saturn, Gas Planet & Cratered Moon
    this.saturnGroup.rotation.y = this.simTime * 0.08;
    this.gasPlanetMesh.rotation.y = -this.simTime * 0.12;
    this.moonMesh.rotation.y = this.simTime * 0.06;

    // Update stars, volumetric dust & slow-drifting nebulae (+18% mobile glow boost)
    const particleBoost = this.profile.isMobile ? 1.18 : 1.0;
    this.starMat.uniforms.uTime.value = this.simTime;
    this.starMat.uniforms.uOpacity.value = Math.min(1.0, (0.5 + 0.5 * introReveal) * particleBoost);
    this.dustMat.uniforms.uTime.value = this.simTime;
    this.dustMat.uniforms.uOpacity.value = Math.min(
      1.0,
      (0.28 + 0.44 * introReveal) * particleBoost * (inLyricode ? 0.65 : 1.0),
    );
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

    // Update Cosmic Fireflies orbiting smoothly along the 3 elliptical rings (+18% mobile glow boost)
    this.fireflyMat.uniforms.uTime.value = this.simTime;
    this.fireflyMat.uniforms.uOpacity.value = Math.min(
      1.0,
      (0.36 + introReveal * 0.36 + meteorPhase * 0.32 + climaxEnergy * 0.25) *
        particleBoost *
        (inLyricode ? 0.55 : 1.0),
    );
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

    // Update glowing pink-magenta elliptical 3D orbit guide rings opacity (+15% mobile visibility boost)
    const orbitMobileBoost = this.profile.isMobile ? 1.15 : 1.0;
    for (let i = 0; i < this.orbitGuideMats.length; i++) {
      const baseOp = i === 0 ? 0.72 : i === 1 ? 0.62 : 0.48;
      this.orbitGuideMats[i].opacity = Math.min(
        0.95,
        baseOp * orbitMobileBoost * introReveal * (inFinale ? 0.28 : inLyricode ? 0.38 : 1.0 + climaxEnergy * 0.8),
      );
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

      // Compute target orbit / finale position first into _v4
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

        _v4.set(fx * scaleR, fy * scaleR, fz * scaleR);
      } else {
        _v4.copy(_v1);
      }

      const isBeingDragged = this.draggingPhotoIdx === i;

      // 1) Smooth 0.8s cubic-bezier ease-out glide back to original orbit on Replay
      if (item.resetStartPos && item.resetProgress < 1) {
        item.resetProgress = Math.min(1, item.resetProgress + dt / 0.82);
        // Smooth cubic-bezier(0.25, 1, 0.5, 1)-like fast-out / gentle-settle curve
        const ease = 1 - Math.pow(1 - item.resetProgress, 3.6);
        item.worldPos.lerpVectors(item.resetStartPos, _v4, ease);
        if (item.resetProgress >= 1) {
          item.resetStartPos = null;
        }
      } else if (item.customPinnedPos) {
        // 2) Permanently pinned at user-dragged spot (paused float during drag; zero-gravity float after drop!)
        if (isBeingDragged) {
          item.floatBlend = 0;
          item.worldPos.lerp(item.customPinnedPos, Math.min(1, dt * 22));
        } else {
          item.floatBlend = THREE.MathUtils.damp(item.floatBlend, 1.0, 2.6, dt);
          const floatX = Math.sin(this.simTime * item.floatSpeedX + item.floatPhaseX) * 0.34 * item.floatBlend;
          const floatY = Math.cos(this.simTime * item.floatSpeedY + item.floatPhaseY) * 0.34 * item.floatBlend;
          _v2.set(
            item.customPinnedPos.x + floatX,
            item.customPinnedPos.y + floatY,
            item.customPinnedPos.z,
          );
          item.worldPos.lerp(_v2, Math.min(1, dt * 12));
        }
      } else if (inFinale) {
        // 3) Finale un-dragged photos also gently float in zero gravity around their sphere anchor
        if (isBeingDragged) {
          item.floatBlend = 0;
          item.worldPos.copy(_v4);
        } else {
          item.floatBlend = THREE.MathUtils.damp(item.floatBlend, 1.0, 2.2, dt);
          const floatX = Math.sin(this.simTime * item.floatSpeedX + item.floatPhaseX) * 0.3 * item.floatBlend;
          const floatY = Math.cos(this.simTime * item.floatSpeedY + item.floatPhaseY) * 0.3 * item.floatBlend;
          item.worldPos.set(_v4.x + floatX, _v4.y + floatY, _v4.z);
        }
      } else {
        item.floatBlend = 0;
        item.worldPos.copy(_v4);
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

      // CAMERA-FACING (Billboard) orientation + continuous zero-gravity micro-rotation (±3deg) when floating!
      _dummyMat.lookAt(this.camera.position, item.worldPos, _upVec);
      _dummyQuat.setFromRotationMatrix(_dummyMat);
      item.group.quaternion.copy(_dummyQuat);
      if (inFinale && this.draggingPhotoIdx !== i && item.floatBlend > 0.01) {
        const floatRot = Math.sin(this.simTime * item.floatSpeedRot + item.floatPhaseRot) * 0.052 * item.floatBlend;
        item.group.rotateZ(floatRot);
      } else if (!inFinale && item.focusAmount < 0.8) {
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

      // Close, dramatic framing so the large Heart Black Hole, 2-way Wormhole & wide photo orbits fill the screen!
      let baseDist: number;
      let basePolar: number;
      if (audioTime < TIMELINE.PHASE_APPROACH_END) {
        const p = smoothstep(audioTime / TIMELINE.PHASE_APPROACH_END);
        baseDist = THREE.MathUtils.lerp(31.0, 25.0, p);
        basePolar = THREE.MathUtils.lerp(0.32, 0.25, p);
      } else if (audioTime < TIMELINE.PHASE_SHOWCASE_END) {
        const p = smoothstep((audioTime - TIMELINE.PHASE_SHOWCASE_START) / 30.0);
        baseDist = THREE.MathUtils.lerp(25.0, 23.0, p);
        basePolar = THREE.MathUtils.lerp(0.25, 0.22, p);
      } else if (audioTime < TIMELINE.PHASE_HEART_START) {
        const p = smoothstep((audioTime - TIMELINE.PHASE_METEOR_START) / 25.0);
        baseDist = THREE.MathUtils.lerp(23.0, 22.0, p);
        basePolar = THREE.MathUtils.lerp(0.22, 0.18, p);
      } else if (audioTime < TIMELINE.PHASE_CLIMAX_START) {
        const p = smoothstep((audioTime - TIMELINE.PHASE_HEART_START) / 28.0);
        baseDist = THREE.MathUtils.lerp(22.0, 20.5, p);
        basePolar = THREE.MathUtils.lerp(0.18, 0.13, p);
      } else {
        baseDist = THREE.MathUtils.lerp(20.5, 16.0, climaxP);
        basePolar = THREE.MathUtils.lerp(0.13, 0.08, climaxP);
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

    // =========================================================================
    // INTERACTIVE CAMERA: FLY-TO + W/A/S/D FREE ROAM + ORBITCONTROLS + TIMELINE
    // =========================================================================
    if (this.pressedKeys.size > 0 && !inLyricode) {
      const moveSpeed = 24.0 * dt;
      this.camera.getWorldDirection(this.camForward);
      this.camRight.crossVectors(this.camForward, _upVec).normalize();
      _v4.set(0, 0, 0);
      if (this.pressedKeys.has('KeyW')) _v4.addScaledVector(this.camForward, moveSpeed);
      if (this.pressedKeys.has('KeyS')) _v4.addScaledVector(this.camForward, -moveSpeed);
      if (this.pressedKeys.has('KeyD')) _v4.addScaledVector(this.camRight, moveSpeed);
      if (this.pressedKeys.has('KeyA')) _v4.addScaledVector(this.camRight, -moveSpeed);
      this.camera.position.add(_v4);
      this.controls.target.add(_v4);
    }

    if (this.isFlyingToTarget) {
      const flyDamp = 3.8;
      this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, this.flyDestCam.x, flyDamp, dt);
      this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, this.flyDestCam.y, flyDamp, dt);
      this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, this.flyDestCam.z, flyDamp, dt);
      this.controls.target.x = THREE.MathUtils.damp(this.controls.target.x, this.flyDestLook.x, flyDamp, dt);
      this.controls.target.y = THREE.MathUtils.damp(this.controls.target.y, this.flyDestLook.y, flyDamp, dt);
      this.controls.target.z = THREE.MathUtils.damp(this.controls.target.z, this.flyDestLook.z, flyDamp, dt);
      if (
        this.camera.position.distanceTo(this.flyDestCam) < 0.25 &&
        this.controls.target.distanceTo(this.flyDestLook) < 0.25
      ) {
        this.isFlyingToTarget = false;
      }
      this.controls.update();
    } else if (this.freeExploreMode && !inLyricode) {
      // Full user-controlled 360° orbit, pan & zoom around any visited planet / Zodiac / Black Hole!
      this.controls.update();
    } else {
      // Timeline-choreographed cinematic camera (also smoothly frames Zodiac in Finale!)
      if (inFinale) {
        _targetCamPos.set(0, 10.5, isPortrait ? 38 : 30);
        _targetLookAt.set(0, 4.5, -14);
      }
      const camDamp = inLyricode ? 2.4 : 3.2;
      this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, _targetCamPos.x, camDamp, dt);
      this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, _targetCamPos.y, camDamp, dt);
      this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, _targetCamPos.z, camDamp, dt);

      _currentLookAt.x = THREE.MathUtils.damp(_currentLookAt.x, _targetLookAt.x, 4.6, dt);
      _currentLookAt.y = THREE.MathUtils.damp(_currentLookAt.y, _targetLookAt.y, 4.6, dt);
      _currentLookAt.z = THREE.MathUtils.damp(_currentLookAt.z, _targetLookAt.z, 4.6, dt);
      this.controls.target.copy(_currentLookAt);
      this.controls.update();
    }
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

        // Adaptive DPR downscaler on mobile if sustained frame time exceeds 42ms (keeps composer synced & particle sizes bright!)
        if (this.profile.isMobile && !inLyricode && this.adaptiveDprScale > 0.78) {
          if (elapsedMs > 42) {
            this.slowFrameCount++;
            if (this.slowFrameCount >= 28) {
              this.slowFrameCount = 0;
              this.adaptiveDprScale = Math.max(0.75, this.adaptiveDprScale - 0.12);
              const nextPr = Math.max(0.95, this.profile.maxPixelRatio * this.adaptiveDprScale);
              this.renderer.setPixelRatio(nextPr);
              if (this.composer) {
                this.composer.setPixelRatio(Math.min(1.25, nextPr));
              }
            }
          } else {
            this.slowFrameCount = Math.max(0, this.slowFrameCount - 1);
          }
        }

        this.updateScene(dt);
        if (this.composer) {
          this.composer.render();
        } else {
          this.renderer.render(this.scene, this.camera);
        }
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
    window.removeEventListener('keydown', this.boundKeyDown);
    window.removeEventListener('keyup', this.boundKeyUp);
    window.removeEventListener('pointermove', this.boundPointerMove);
    window.removeEventListener('pointerup', this.boundPointerUp);
    window.removeEventListener('pointercancel', this.boundPointerUp);
    document.removeEventListener('visibilitychange', this.boundVisibility);
    this.renderer.domElement.removeEventListener('pointerdown', this.boundPointerDown);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.boundContextLost);
    this.controls.dispose();

    this.geometries.forEach((g) => g.dispose());
    this.materials.forEach((m) => m.dispose());
    this.textures.forEach((t) => t.dispose());
    if (this.envRT) this.envRT.dispose();
    if (this.composer) this.composer.dispose();
    this.renderer.dispose();

    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}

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
}

interface OrbitPhotoItem {
  id: number;
  group: THREE.Group;
  photoMesh: THREE.Mesh;
  backMesh: THREE.Mesh;
  frameBars: THREE.Mesh[];
  haloMesh: THREE.Mesh;
  haloMat: THREE.ShaderMaterial;
  photoMat: THREE.MeshBasicMaterial;
  baseAngle: number;
  orbitRadius: number;
  yAmp: number;
  yPhase: number;
  aspect: number;
  focusAmount: number;
  worldPos: THREE.Vector3;
}

interface InwardParticle {
  angle: number;
  radius: number;
  y: number;
  speed: number;
  baseRadius: number;
}

// Module-scope reusable math objects (Zero GC inside render loop)
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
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
const _camFaceQuat = new THREE.Quaternion();
const _dummyMat = new THREE.Matrix4();
const _ringObj = new THREE.Object3D();

function clamp01(x: number): number {
  return Math.max(0, Math.min(1, x));
}

function smoothstep(x: number): number {
  const c = clamp01(x);
  return c * c * (3 - 2 * c);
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

  // Black hole components
  private blackHoleGroup = new THREE.Group();
  private eventHorizonMat!: THREE.ShaderMaterial;
  private accretionMat!: THREE.ShaderMaterial;
  private lensingMat!: THREE.ShaderMaterial;
  private lensingMesh!: THREE.Mesh;
  private pulseRingMesh!: THREE.Mesh;
  private pulseRingMat!: THREE.ShaderMaterial;
  private clickProxyMesh!: THREE.Mesh;

  // Space atmosphere
  private starMat!: THREE.ShaderMaterial;
  private nebulaMeshes: THREE.Mesh[] = [];
  private dustPoints!: THREE.Points;
  private inwardPoints!: THREE.Points;
  private inwardPositions!: Float32Array;
  private inwardParticles: InwardParticle[] = [];

  // Orbiting couple photos (19 hero framed photos + 684 dense Saturn-ring photos = 703 total clickable photos!)
  private photoOrbitGroup = new THREE.Group();
  private photoItems: OrbitPhotoItem[] = [];
  private denseRingGroup = new THREE.Group();
  private denseRingMeshes: THREE.InstancedMesh[] = [];
  private denseRingMats: THREE.ShaderMaterial[] = [];
  private denseRingLayouts: Array<{ x: number; y: number; z: number; rx: number; ry: number; rz: number; scale: number }[]> = [];
  private clickablePhotos: THREE.Object3D[] = [];

  // Neon Light Beam (Black Hole -> Active Couple Photo in Scene 3)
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
  private pulseWaveProgress = 1; // 0 -> 1 expanding shockwave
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
    this.scene.background = new THREE.Color(0x020108);
    this.scene.fog = new THREE.FogExp2(0x020108, 0.0036);

    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(w < h ? 56 : 46, w / h, 0.1, 420);
    this.camera.position.set(0, 22, w < h ? 92 : 78);
    this.camera.lookAt(0, 0, 0);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl && this.profile.antialias,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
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

    // Soft cosmic lighting for 3D photo frames
    const hemi = new THREE.HemisphereLight(0xc4b5fd, 0x0b071c, this.profile.isMobile ? 1.45 : 1.15);
    this.scene.add(hemi);
    const key = new THREE.DirectionalLight(0xffe4f3, this.profile.isMobile ? 1.65 : 1.45);
    key.position.set(16, 22, 18);
    this.scene.add(key);
    const coreLight = new THREE.PointLight(0x9e6cff, 3.2, 48, 1.5);
    coreLight.position.set(0, 0, 0);
    this.scene.add(coreLight);

    const glowTex = createSoftGlowTexture(this.profile.isMobile ? 96 : 128);
    this.textures.push(glowTex);

    this.buildStarfield(glowTex);
    this.buildNebulaClouds();
    this.buildBlackHole();
    this.buildInwardAccretionStream(glowTex);
    this.buildCouplePhotoOrbit();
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

  private buildStarfield(glowTex: THREE.CanvasTexture): void {
    const count = this.profile.isLowEnd ? 1400 : this.profile.isMobile ? 2100 : 4200;
    const positions = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const phases = new Float32Array(count);
    const colors = new Float32Array(count * 3);

    const starPalette = [
      new THREE.Color('#ffffff'),
      new THREE.Color('#cfe4ff'),
      new THREE.Color('#e9d5ff'),
      new THREE.Color('#ffd4ec'),
      new THREE.Color('#9be8ff'),
    ];

    for (let i = 0; i < count; i++) {
      // Distribute stars across deep spherical shell from radius 32 to 230
      const u = Math.random();
      const v = Math.random();
      const theta = u * 2 * Math.PI;
      const phi = Math.acos(2 * v - 1);
      const r = 34 + Math.pow(Math.random(), 0.72) * 195;

      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = r * Math.cos(phi) * (0.65 + Math.random() * 0.45);
      positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

      sizes[i] = 1.6 + Math.pow(Math.random(), 2.8) * 11.5;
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
          float dist = max(12.0, -mv.z);
          gl_PointSize = clamp(aSize * uPixelRatio * (52.0 / dist), 1.2, 26.0);
          vTwinkle = 0.55 + 0.45 * sin(uTime * (1.1 + fract(aPhase) * 1.4) + aPhase);
        }
      `,
      fragmentShader: `
        uniform sampler2D uMap;
        varying vec3 vColor;
        varying float vTwinkle;
        void main() {
          vec4 tex = texture2D(uMap, gl_PointCoord);
          gl_FragColor = vec4(vColor * (0.9 + 0.35 * vTwinkle), tex.a * vTwinkle);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.materials.push(this.starMat);

    const stars = new THREE.Points(geo, this.starMat);
    this.scene.add(stars);

    // Floating close-range cosmic light particles for spatial depth parallax
    const dustCount = this.profile.isLowEnd ? 220 : this.profile.isMobile ? 340 : 720;
    const dustPos = new Float32Array(dustCount * 3);
    const dustCol = new Float32Array(dustCount * 3);
    for (let i = 0; i < dustCount; i++) {
      const ang = Math.random() * Math.PI * 2;
      const rad = 6 + Math.random() * 68;
      dustPos[i * 3] = Math.cos(ang) * rad;
      dustPos[i * 3 + 1] = (Math.random() - 0.5) * 36;
      dustPos[i * 3 + 2] = Math.sin(ang) * rad;
      const c = i % 3 === 0 ? new THREE.Color('#ff8ad8') : i % 3 === 1 ? new THREE.Color('#6fe8ff') : new THREE.Color('#c8a8ff');
      dustCol[i * 3] = c.r;
      dustCol[i * 3 + 1] = c.g;
      dustCol[i * 3 + 2] = c.b;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
    dustGeo.setAttribute('color', new THREE.BufferAttribute(dustCol, 3));
    this.geometries.push(dustGeo);

    const dustMat = new THREE.PointsMaterial({
      size: 0.42,
      map: glowTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.materials.push(dustMat);
    this.dustPoints = new THREE.Points(dustGeo, dustMat);
    this.scene.add(this.dustPoints);
  }

  private buildNebulaClouds(): void {
    const allNebulae = [
      { pos: [-38, 16, -68], scale: 120, c1: '#3c1478', c2: '#9a2978', rot: 0.25, seed: 1.3 },
      { pos: [44, -14, -74], scale: 130, c1: '#0e2466', c2: '#512296', rot: -0.4, seed: 3.7 },
      { pos: [0, 28, -90], scale: 145, c1: '#1a114d', c2: '#b3348c', rot: 0.8, seed: 5.1 },
      { pos: [-55, -18, 22], scale: 110, c1: '#132a6b', c2: '#6b228c', rot: 1.2, seed: 7.4 },
      { pos: [52, 18, 28], scale: 115, c1: '#2a125e', c2: '#1a6b8a', rot: -0.9, seed: 9.2 },
    ];
    const nebulaConfigs = this.profile.isMobile ? allNebulae.slice(0, 3) : allNebulae;

    const planeGeo = new THREE.PlaneGeometry(1, 1);
    this.geometries.push(planeGeo);

    // Pre-baked multi-layered organic nebula CanvasTextures (10x faster on mobile GPUs than per-pixel FBM shaders!)
    const texSize = this.profile.isMobile ? 192 : 256;
    for (const cfg of nebulaConfigs) {
      const tex = createNebulaCloudTexture(cfg.c1, cfg.c2, cfg.seed, texSize);
      this.textures.push(tex);
      const mat = new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        opacity: 0.42,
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
    // 1. Event Horizon Sphere with blazing photon-ring Fresnel rim
    const sphereSegs = this.profile.isMobile ? 36 : 64;
    const coreGeo = new THREE.SphereGeometry(2.35, sphereSegs, sphereSegs);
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
          float fresnel = pow(1.0 - ndotv, 4.6);
          float thinRim = pow(1.0 - ndotv, 9.5);
          vec3 rimColor = mix(vec3(0.55, 0.35, 1.0), vec3(0.35, 0.92, 1.0), uHover * 0.5 + uTransition * 0.6);
          vec3 hotCore = vec3(1.0, 0.85, 0.98);
          vec3 col = rimColor * fresnel * (1.5 + uPulse * 2.2 + uHover * 0.6 + uTransition * 1.4)
                   + hotCore * thinRim * (2.2 + uPulse * 2.5 + uTransition * 1.8);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.materials.push(this.eventHorizonMat);
    const coreMesh = new THREE.Mesh(coreGeo, this.eventHorizonMat);
    coreMesh.renderOrder = 2;
    this.blackHoleGroup.add(coreMesh);

    // 2. Relativistic Swirling Accretion Disk
    const diskGeo = new THREE.RingGeometry(
      2.48,
      10.8,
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
          float normR = clamp((r - 2.48) / (10.8 - 2.48), 0.0, 1.0);
          float angle = atan(vPos.z, vPos.x);

          // Keplerian differential orbital swirl (faster near event horizon)
          float speed = 0.55 + 1.8 / (normR + 0.25);
          float swirl = angle + uTime * speed * 0.42 + (1.0 - normR) * 5.2;

          // Multi-band turbulent plasma filaments
          float f1 = noise(vec2(normR * 12.0 - uTime * 0.35, sin(swirl * 2.0) * 1.8 + cos(swirl * 3.0) * 1.4));
          float f2 = noise(vec2(normR * 24.0 + uTime * 0.22, cos(swirl * 5.0) * 2.2));
          float rings = 0.55 + 0.45 * sin(normR * 34.0 - uTime * 1.4 + f1 * 4.5);
          float plasma = clamp((f1 * 0.58 + f2 * 0.42) * rings * 1.45, 0.0, 1.5);

          // Soft inner & outer radial masks
          float innerFade = smoothstep(0.0, 0.06, normR);
          float outerFade = pow(1.0 - normR, 1.75);
          float innerPhotonBoost = exp(-normR * 10.5) * 1.85;

          // Subtle relativistic Doppler brightening on one side
          float doppler = 0.78 + 0.32 * cos(angle + 0.65);

          // Romantic cosmic palette: white-pink-cyan hot inner -> glowing violet/magenta -> deep midnight blue outer
          vec3 colHot = vec3(1.0, 0.92, 0.98);
          vec3 colPinkCyan = mix(vec3(1.0, 0.42, 0.82), vec3(0.22, 0.86, 1.0), 0.35 + 0.35 * sin(swirl + normR * 4.0) + uTransition * 0.3);
          vec3 colViolet = vec3(0.45, 0.18, 0.88);
          vec3 colOuter = vec3(0.08, 0.16, 0.46);

          vec3 col = mix(colHot, colPinkCyan, smoothstep(0.0, 0.28, normR));
          col = mix(col, colViolet, smoothstep(0.24, 0.65, normR));
          col = mix(col, colOuter, smoothstep(0.62, 1.0, normR));

          float energy = (plasma * 0.95 + innerPhotonBoost) * innerFade * outerFade * doppler;
          float boost = 1.0 + uPulse * 1.35 + uHover * 0.3 + uTransition * 0.95;

          gl_FragColor = vec4(col * energy * boost * 1.55, clamp(energy * boost, 0.0, 1.0));
        }
      `,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    this.materials.push(this.accretionMat);
    const diskMesh = new THREE.Mesh(diskGeo, this.accretionMat);
    diskMesh.rotation.z = 0.14;
    diskMesh.rotation.x = 0.22;
    diskMesh.renderOrder = 3;
    this.blackHoleGroup.add(diskMesh);

    // 3. Gravitational Lensing Halo (Bent Upper & Lower Einstein Light Arcs facing camera)
    const lensGeo = new THREE.PlaneGeometry(16.5, 16.5);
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

          // Einstein ring radius aligned just outside the event horizon sphere
          float ringR = 0.305;
          float distFromRing = abs(r - ringR);
          float photonRing = exp(-distFromRing * 36.0) * 1.25;

          // Upper & lower gravitationally bent accretion arcs
          float verticalWeight = pow(abs(sin(ang)), 1.5);
          float bentArc = exp(-abs(r - (ringR + 0.055 * verticalWeight)) * 13.5) * (0.35 + 0.65 * verticalWeight);

          // Soft outer cosmic halo
          float outerHalo = exp(-max(0.0, r - ringR) * 4.4) * smoothstep(ringR - 0.03, ringR + 0.03, r) * 0.52;

          // Subtle shimmering light wisps
          float shimmer = 0.85 + 0.15 * sin(ang * 6.0 - uTime * 1.8) * cos(r * 18.0 - uTime * 1.1);

          vec3 colCyan = vec3(0.28, 0.88, 1.0);
          vec3 colPink = vec3(1.0, 0.45, 0.84);
          vec3 colViolet = vec3(0.58, 0.32, 1.0);

          vec3 col = mix(colViolet, colPink, 0.5 + 0.5 * sin(ang * 2.0 + uTime * 0.4));
          col = mix(col, colCyan, 0.35 + uHover * 0.25 + uTransition * 0.4);
          col = mix(col, vec3(1.0, 0.96, 1.0), clamp(photonRing * 0.75, 0.0, 1.0));

          float intensity = (photonRing + bentArc * 0.85 + outerHalo) * shimmer;
          // Keep interior of event horizon dark
          intensity *= smoothstep(0.24, 0.295, r);
          // Fade out before quad corners
          intensity *= smoothstep(0.98, 0.65, r);

          float boost = 1.0 + uPulse * 1.45 + uHover * 0.35 + uTransition * 1.15;
          gl_FragColor = vec4(col * intensity * boost, clamp(intensity * boost, 0.0, 0.95));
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

    // 4. Gravitational Pulse Shockwave Ring (expands outward on click or 01:48 transition)
    const pulseGeo = new THREE.RingGeometry(0.82, 1.0, 96);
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
          vec3 col = mix(vec3(0.25, 0.88, 1.0), vec3(1.0, 0.35, 0.85), vUv.x);
          gl_FragColor = vec4(col * 1.6, uAlpha);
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

    // 5. Generous invisible click proxy sphere for effortless mouse & touch raycasting
    const proxyGeo = new THREE.SphereGeometry(4.4, 16, 16);
    this.geometries.push(proxyGeo);
    const proxyMat = new THREE.MeshBasicMaterial({ visible: false });
    this.materials.push(proxyMat);
    this.clickProxyMesh = new THREE.Mesh(proxyGeo, proxyMat);
    this.blackHoleGroup.add(this.clickProxyMesh);

    this.scene.add(this.blackHoleGroup);
  }

  private buildInwardAccretionStream(glowTex: THREE.CanvasTexture): void {
    const count = this.profile.isLowEnd ? 140 : this.profile.isMobile ? 200 : 340;
    this.inwardPositions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);

    for (let i = 0; i < count; i++) {
      const baseRadius = 4.2 + Math.random() * 14.5;
      const angle = Math.random() * Math.PI * 2;
      const y = (Math.random() - 0.5) * 3.8;
      this.inwardParticles.push({
        angle,
        radius: baseRadius,
        y,
        speed: 0.35 + Math.random() * 0.65,
        baseRadius,
      });

      this.inwardPositions[i * 3] = Math.cos(angle) * baseRadius;
      this.inwardPositions[i * 3 + 1] = y;
      this.inwardPositions[i * 3 + 2] = Math.sin(angle) * baseRadius;

      const c = i % 3 === 0 ? new THREE.Color('#4ae8ff') : i % 3 === 1 ? new THREE.Color('#ff79d4') : new THREE.Color('#ffffff');
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.inwardPositions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    this.geometries.push(geo);

    const mat = new THREE.PointsMaterial({
      size: 0.34,
      map: glowTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.materials.push(mat);

    this.inwardPoints = new THREE.Points(geo, mat);
    this.scene.add(this.inwardPoints);
  }

  private buildCouplePhotoOrbit(): void {
    const maxAniso = Math.min(this.profile.isMobile ? 2 : 8, this.renderer.capabilities.getMaxAnisotropy());
    const total = COUPLE_PHOTOS.length;

    const unitPlane = new THREE.PlaneGeometry(1, 1);
    const unitBox = new THREE.BoxGeometry(1, 1, 1);
    this.geometries.push(unitPlane, unitBox);

    const frameMat = new THREE.MeshStandardMaterial({
      color: 0xe9dff7,
      emissive: 0x3b1f5c,
      emissiveIntensity: 0.35,
      metalness: 0.82,
      roughness: 0.24,
    });
    this.materials.push(frameMat);

    // Dense circular Saturn ring of glowing photo dots (adapted for mobile GPU smoothness: 361-475 on mobile, 703 on desktop)
    const INSTANCES_PER_PHOTO = this.profile.isLowEnd ? 18 : this.profile.isMobile ? 24 : 36;
    const ringCardVertexShader = `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 worldPos = modelMatrix * instanceMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `;
    const ringCardFragmentShader = `
      uniform sampler2D uMap;
      uniform float uHasMap;
      uniform float uOpacity;
      varying vec2 vUv;
      void main() {
        vec2 edge = min(vUv, 1.0 - vUv);
        float borderDist = min(edge.x, edge.y);
        float isBorder = 1.0 - smoothstep(0.032, 0.052, borderDist);
        vec2 innerUv = clamp((vUv - 0.04) / 0.92, 0.0, 1.0);
        vec3 photoCol = uHasMap > 0.5
          ? texture2D(uMap, innerUv).rgb
          : mix(vec3(0.18, 0.12, 0.34), vec3(0.32, 0.18, 0.48), vUv.y);
        vec3 borderCol = mix(vec3(0.45, 0.92, 1.0), vec3(1.0, 0.55, 0.88), vUv.x * 0.6 + vUv.y * 0.4);
        vec3 col = mix(photoCol * 1.05, borderCol * 1.4, isBorder);
        gl_FragColor = vec4(col, uOpacity);
      }
    `;

    // Deterministic seeded PRNG for lush, evenly distributed Saturn-like circular photo disc
    let seed = 1337;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };

    COUPLE_PHOTOS.forEach((asset, index) => {
      const group = new THREE.Group();

      // Photo material shown cleanly on both front & back so no photo ever appears as a blank dark rectangle
      const photoMat = new THREE.MeshBasicMaterial({
        color: 0xd8d2e8,
        side: THREE.FrontSide,
      });
      this.materials.push(photoMat);
      const photoMesh = new THREE.Mesh(unitPlane, photoMat);
      photoMesh.position.z = 0.032;
      photoMesh.userData.photoIndex = index;
      group.add(photoMesh);

      // Back face also shows the actual photo cleanly when viewed from behind the orbit
      const backMesh = new THREE.Mesh(unitPlane, photoMat);
      backMesh.position.z = -0.032;
      backMesh.rotation.y = Math.PI;
      backMesh.userData.photoIndex = index;
      group.add(backMesh);

      this.clickablePhotos.push(photoMesh, backMesh);

      // 4 slender metallic 3D frame bars (top, bottom, left, right)
      const frameBars: THREE.Mesh[] = [];
      for (let b = 0; b < 4; b++) {
        const bar = new THREE.Mesh(unitBox, frameMat);
        group.add(bar);
        frameBars.push(bar);
      }

      // Soft luminous glow aura behind frame
      const haloMat = new THREE.ShaderMaterial({
        uniforms: {
          uFocus: { value: 0 },
          uTime: { value: 0 },
          uSeed: { value: index * 0.7 },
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
          varying vec2 vUv;
          void main() {
            vec2 d = abs(vUv - 0.5) * 2.0;
            float boxDist = length(max(d - vec2(0.52), 0.0));
            float glow = exp(-boxDist * 5.2) * smoothstep(1.0, 0.45, max(d.x, d.y));
            float pulse = 0.85 + 0.15 * sin(uTime * 1.8 + uSeed);
            vec3 baseCol = mix(vec3(0.95, 0.55, 0.85), vec3(0.32, 0.88, 1.0), 0.35 + uFocus * 0.35);
            vec3 col = mix(baseCol, vec3(1.0, 0.92, 0.98), uFocus * 0.35);
            float alpha = glow * (0.38 + uFocus * 0.65) * pulse;
            gl_FragColor = vec4(col * (1.0 + uFocus * 0.7), alpha);
          }
        `,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      });
      this.materials.push(haloMat);
      const haloMesh = new THREE.Mesh(unitPlane, haloMat);
      haloMesh.position.z = -0.05;
      group.add(haloMesh);

      const item: OrbitPhotoItem = {
        id: asset.id,
        group,
        photoMesh,
        backMesh,
        frameBars,
        haloMesh,
        haloMat,
        photoMat,
        baseAngle: (index / total) * Math.PI * 2,
        orbitRadius: 14.8 + (index % 3 - 1) * 0.75,
        yAmp: 2.1,
        yPhase: index * 0.82,
        aspect: 0.78,
        focusAmount: 0,
        worldPos: new THREE.Vector3(),
      };

      this.applyPhotoAspect(item, item.aspect);
      this.photoOrbitGroup.add(group);
      this.photoItems.push(item);

      // Build dense circular Saturn-ring InstancedMesh for this photo texture (36 instances)
      const ringMat = new THREE.ShaderMaterial({
        uniforms: {
          uMap: { value: null },
          uHasMap: { value: 0 },
          uOpacity: { value: 0.96 },
        },
        vertexShader: ringCardVertexShader,
        fragmentShader: ringCardFragmentShader,
        transparent: true,
        side: THREE.DoubleSide,
      });
      this.materials.push(ringMat);
      this.denseRingMats.push(ringMat);

      const instMesh = new THREE.InstancedMesh(unitPlane, ringMat, INSTANCES_PER_PHOTO);
      instMesh.frustumCulled = false;
      instMesh.userData.photoIndex = index;

      const layouts: Array<{ x: number; y: number; z: number; rx: number; ry: number; rz: number; scale: number }> = [];
      for (let k = 0; k < INSTANCES_PER_PHOTO; k++) {
        // Golden-ratio spiral + concentric bands from R=10.5 to R=39.5 forming a dense circular dot-ring
        const globalIdx = index * INSTANCES_PER_PHOTO + k;
        const frac = (k + rand() * 0.85) / INSTANCES_PER_PHOTO;
        // Denser packing in the core luminous ring (R=11..28), gracefully tapering to R=40
        const r = 10.6 + Math.pow(frac, 0.88) * 29.2 + (rand() - 0.5) * 1.1;
        const angle = (globalIdx * 2.399963229728653) + (rand() - 0.5) * 0.25;
        const thickness = 0.85 + frac * 3.1;
        const y = (rand() - 0.5) * 2.0 * thickness;
        const x = Math.cos(angle) * r;
        const z = Math.sin(angle) * r;

        // Subtle varied card scales: look like tiny glittering dots from afar, crisp photo frames up close
        const scale = 0.44 + Math.pow(rand(), 1.35) * 0.68;
        // Face tangentially/outward around the black hole with tiny natural cosmic tilt
        const ry = Math.atan2(x, z) + (rand() - 0.5) * 0.45;
        const rx = (rand() - 0.5) * 0.35;
        const rz = (rand() - 0.5) * 0.22;

        layouts.push({ x, y, z, rx, ry, rz, scale });
      }
      this.denseRingLayouts.push(layouts);
      this.updateDenseRingMatrices(instMesh, layouts, item.aspect);
      this.denseRingGroup.add(instMesh);
      this.denseRingMeshes.push(instMesh);
      this.clickablePhotos.push(instMesh);

      // Load real couple photo & downscale to mobile-friendly WebGL texture size (cuts VRAM by 4x-8x on phones!)
      const imgEl = new Image();
      imgEl.decoding = 'async';
      imgEl.crossOrigin = 'anonymous';
      imgEl.onload = () => {
        if (this.disposed) return;
        const tex = createResizedPhotoTexture(imgEl, this.profile.maxPhotoTextureSize, maxAniso);
        this.textures.push(tex);

        photoMat.map = tex;
        photoMat.color.setHex(0xffffff);
        photoMat.needsUpdate = true;

        ringMat.uniforms.uMap.value = tex;
        ringMat.uniforms.uHasMap.value = 1;

        if (imgEl.naturalWidth > 0 && imgEl.naturalHeight > 0) {
          item.aspect = imgEl.naturalWidth / imgEl.naturalHeight;
          this.applyPhotoAspect(item, item.aspect);
          this.updateDenseRingMatrices(instMesh, layouts, item.aspect);
        }
      };
      imgEl.onerror = () => {
        photoMat.color.setHex(0x3a2054);
      };
      imgEl.src = asset.src;
    });

    // Slight iconic Saturn inclination on the dense circular photo ring
    this.denseRingGroup.rotation.x = 0.14;
    this.denseRingGroup.rotation.z = 0.08;
    this.scene.add(this.denseRingGroup);
    this.scene.add(this.photoOrbitGroup);
  }

  private updateDenseRingMatrices(
    instMesh: THREE.InstancedMesh,
    layouts: Array<{ x: number; y: number; z: number; rx: number; ry: number; rz: number; scale: number }>,
    aspect: number,
  ): void {
    const baseMax = 1.18;
    const baseW = aspect >= 1 ? baseMax : baseMax * aspect;
    const baseH = aspect >= 1 ? baseMax / aspect : baseMax;

    for (let i = 0; i < layouts.length; i++) {
      const l = layouts[i];
      _ringObj.position.set(l.x, l.y, l.z);
      _ringObj.rotation.set(l.rx, l.ry, l.rz);
      _ringObj.scale.set(baseW * l.scale, baseH * l.scale, 1);
      _ringObj.updateMatrix();
      instMesh.setMatrixAt(i, _ringObj.matrix);
    }
    instMesh.instanceMatrix.needsUpdate = true;
    instMesh.computeBoundingSphere();
  }

  private applyPhotoAspect(item: OrbitPhotoItem, aspect: number): void {
    // Keep max dimension around ~2.25 units so photos stay well-proportioned and never collide
    const maxDim = 2.28;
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
    item.backMesh.scale.set(w + 0.04, h + 0.04, 1);
    item.haloMesh.scale.set(w * 1.48, h * 1.48, 1);

    const t = 0.052; // slim elegant border thickness
    const d = 0.085; // 3D frame depth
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
    // Pre-allocate curve sample points
    for (let i = 0; i <= this.beamSegments; i++) {
      this.beamSamplePoints.push(new THREE.Vector3());
    }

    // Build reusable tube geometry along unit Z that we deform dynamically in-place (zero GC!)
    const initialCurve = new THREE.LineCurve3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, 1));
    const coreGeo = new THREE.TubeGeometry(initialCurve, this.beamSegments, 0.045, 6, false);
    const outerGeo = new THREE.TubeGeometry(initialCurve, this.beamSegments, 0.16, 6, false);
    this.geometries.push(coreGeo, outerGeo);

    const beamVertexShader = `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `;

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
          float pulse = 0.72 + 0.28 * sin(vUv.x * 24.0 - uTime * 9.0);
          float tipGlow = exp(-abs(vUv.x - uProgress) * 26.0) * 1.4;
          vec3 col = mix(vec3(0.22, 0.9, 1.0), vec3(1.0, 0.45, 0.88), vUv.x);
          col = mix(col, vec3(1.0), 0.55 + tipGlow * 0.45);
          float a = headMask * tailFade * uOpacity;
          if (a < 0.005) discard;
          gl_FragColor = vec4(col * (1.2 + pulse * 0.5 + tipGlow), a);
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
          float wave = 0.65 + 0.35 * sin(vUv.x * 16.0 - uTime * 6.5);
          vec3 col = mix(vec3(0.16, 0.82, 1.0), vec3(1.0, 0.22, 0.82), vUv.x);
          float a = headMask * tailFade * uOpacity * 0.45 * wave;
          if (a < 0.004) discard;
          gl_FragColor = vec4(col * 1.35, a);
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

    // Comet-head star flare riding the tip of the neon light beam
    const spriteMat = new THREE.SpriteMaterial({
      map: glowTex,
      color: 0xffe4ff,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.materials.push(spriteMat);
    this.beamHeadSprite = new THREE.Sprite(spriteMat);
    this.beamHeadSprite.scale.setScalar(1.35);
    this.beamHeadSprite.visible = false;
    this.scene.add(this.beamHeadSprite);
  }

  /**
   * Updates the vertices of the two beam tube meshes in-place along a smooth Quadratic Bezier
   * from the Black Hole center (0,0,0) to the active couple photo's live 3D position.
   */
  private updateBeamGeometry(endPoint: THREE.Vector3, progress: number, opacity: number): void {
    const visible = opacity > 0.01 && progress > 0.01;
    this.beamLineMesh.visible = visible;
    this.beamOuterMesh.visible = visible;
    this.beamHeadSprite.visible = visible;
    if (!visible) return;

    // Graceful luminous arc arching slightly above the accretion plane
    _beamStart.set(0, 0, 0);
    _beamEnd.copy(endPoint);
    _beamMid.copy(_beamStart).add(_beamEnd).multiplyScalar(0.5);
    _beamMid.y += 2.6 + Math.sin(this.simTime * 1.5) * 0.35;

    // Evaluate quadratic Bezier points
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

    // Update core & outer tube vertex buffers in-place (radialSegments = 6)
    this.deformTubeInPlace(this.beamLineMesh.geometry, 0.048);
    this.deformTubeInPlace(this.beamOuterMesh.geometry, 0.17);

    // Position comet-head flare right at the current beam tip (t = progress)
    const tp = clamp01(progress);
    const invP = 1 - tp;
    _beamTip.set(
      invP * invP * _beamStart.x + 2 * invP * tp * _beamMid.x + tp * tp * _beamEnd.x,
      invP * invP * _beamStart.y + 2 * invP * tp * _beamMid.y + tp * tp * _beamEnd.y,
      invP * invP * _beamStart.z + 2 * invP * tp * _beamMid.z + tp * tp * _beamEnd.z,
    );
    this.beamHeadSprite.position.copy(_beamTip);
    const headScale = 1.15 + 0.35 * Math.sin(this.simTime * 10);
    this.beamHeadSprite.scale.setScalar(headScale);
    (this.beamHeadSprite.material as THREE.SpriteMaterial).opacity = opacity * (tp < 0.99 ? 0.98 : 0.72);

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

      // Tangent
      _v1.subVectors(pNext, pPrev).normalize();
      // Normal perpendicular to tangent
      _v2.crossVectors(_v1, _upVec);
      if (_v2.lengthSq() < 0.0001) _v2.set(1, 0, 0);
      else _v2.normalize();
      // Binormal
      _v3.crossVectors(_v1, _v2).normalize();

      // Subtle taper at origin & tip
      const taper = 0.65 + 0.45 * Math.sin((i / segs) * Math.PI);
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

    // Handle active pointer drag (1-finger / mouse orbit) & 2-finger pinch zoom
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
          // Full top-to-bottom polar range (±86°) so user can inspect front, back, left, right, top & bottom freely!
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
          this.userZoomTarget = THREE.MathUtils.clamp(this.userZoomTarget * ratio, 0.16, 2.45);
        }
        this.lastPinchDist = dist;
      }
      return;
    }

    // Never run hover raycasts on touch devices (saves CPU on mobile!)
    if (e.pointerType === 'touch' || this.profile.isMobile) return;

    // Throttled hover raycast (20fps max) for responsive desktop cursor feedback over photos & black hole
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

    // Priority 1: Check all clickable couple photos (19 hero frames + dense circular ring photos)
    const photoHits = this.raycaster.intersectObjects(this.clickablePhotos, false);
    if (photoHits.length > 0) {
      const idx = photoHits[0].object.userData.photoIndex;
      if (typeof idx === 'number') {
        this.onPhotoClick(idx);
        return;
      }
    }

    // Priority 2: Check Black Hole click proxy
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
    this.userZoomTarget = THREE.MathUtils.clamp(this.userZoomTarget * zoomStep, 0.16, 2.45);
  }

  private handleResize(): void {
    if (this.disposed) return;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.fov = w < h ? 56 : 46;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : this.profile.maxPixelRatio);
    this.starMat.uniforms.uPixelRatio.value = this.renderer.getPixelRatio();
  }

  private updateScene(dt: number): void {
    const state = this.getState();
    const audioTime = Math.max(0, state.audioTime);

    // Smooth pointer parallax
    this.smoothPointerX = THREE.MathUtils.damp(this.smoothPointerX, this.pointerX, 3.2, dt);
    this.smoothPointerY = THREE.MathUtils.damp(this.smoothPointerY, this.pointerY, 3.2, dt);

    // Decay black hole click pulse & zoom surge smoothly
    this.clickPulse = THREE.MathUtils.damp(this.clickPulse, 0, 1.45, dt);
    this.clickZoomSurge = THREE.MathUtils.damp(this.clickZoomSurge, 0, 1.65, dt);
    this.hoverGlow = THREE.MathUtils.damp(this.hoverGlow, this.isHoveringBlackHole ? 1 : 0, 5.0, dt);

    // Transition glow peaking around 01:48 (108.0s)
    const distToTransition = Math.abs(audioTime - TIMELINE.LYRICODE_START);
    const transitionFlare =
      audioTime >= TIMELINE.LYRICODE_TRANSITION_START && audioTime <= TIMELINE.LYRICODE_START + 3.2
        ? Math.exp(-distToTransition * distToTransition * 0.45)
        : 0;
    const queuedAura = state.portalRequested && audioTime < TIMELINE.LYRICODE_START ? 0.32 : 0;

    // Fire shockwave ring on click or transition moment
    if (this.pulseWaveProgress < 1) {
      this.pulseWaveProgress = Math.min(1, this.pulseWaveProgress + dt * 0.65);
      const scale = 2.6 + this.pulseWaveProgress * 18.0;
      this.pulseRingMesh.visible = true;
      this.pulseRingMesh.scale.setScalar(scale);
      this.pulseRingMesh.quaternion.copy(this.camera.quaternion);
      this.pulseRingMat.uniforms.uAlpha.value = Math.sin(this.pulseWaveProgress * Math.PI) * (1 - this.pulseWaveProgress) * 0.85;
    } else {
      this.pulseRingMesh.visible = false;
    }

    // Update Black Hole shaders
    this.eventHorizonMat.uniforms.uPulse.value = this.clickPulse;
    this.eventHorizonMat.uniforms.uHover.value = this.hoverGlow + queuedAura;
    this.eventHorizonMat.uniforms.uTransition.value = transitionFlare;

    this.accretionMat.uniforms.uTime.value = this.simTime;
    this.accretionMat.uniforms.uPulse.value = this.clickPulse;
    this.accretionMat.uniforms.uHover.value = this.hoverGlow + queuedAura;
    this.accretionMat.uniforms.uTransition.value = transitionFlare;

    this.lensingMat.uniforms.uTime.value = this.simTime;
    this.lensingMat.uniforms.uPulse.value = this.clickPulse;
    this.lensingMat.uniforms.uHover.value = this.hoverGlow + queuedAura;
    this.lensingMat.uniforms.uTransition.value = transitionFlare;
    this.lensingMesh.quaternion.copy(this.camera.quaternion);

    // Update space backdrop shaders & subtle nebula drift
    this.starMat.uniforms.uTime.value = this.simTime;
    for (let i = 0; i < this.nebulaMeshes.length; i++) {
      this.nebulaMeshes[i].rotation.z += dt * (i % 2 === 0 ? 0.006 : -0.005);
    }
    this.dustPoints.rotation.y = this.simTime * 0.015;

    // Update inward accretion particle stream (accelerates dramatically when black hole is clicked!)
    const pullFactor = 0.55 + this.clickPulse * 7.8 + transitionFlare * 4.5 + queuedAura * 1.4;
    for (let i = 0; i < this.inwardParticles.length; i++) {
      const p = this.inwardParticles[i];
      p.angle += dt * (p.speed * (1.2 + 8.0 / Math.max(2.5, p.radius)));
      p.radius -= dt * p.speed * pullFactor;
      if (p.radius < 2.25) {
        p.radius = 12.5 + Math.random() * 8.5;
        p.y = (Math.random() - 0.5) * 4.0;
      }
      const flatten = smoothstep((p.radius - 2.2) / 9.0);
      this.inwardPositions[i * 3] = Math.cos(p.angle) * p.radius;
      this.inwardPositions[i * 3 + 1] = p.y * flatten;
      this.inwardPositions[i * 3 + 2] = Math.sin(p.angle) * p.radius;
    }
    (this.inwardPoints.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;

    // Determine Scene 3 Active Photo & Neon Light Beam state (108s -> FINALE_START)
    // and Grand Finale state (FINALE_START -> end of song)
    const inLyricode = audioTime >= TIMELINE.LYRICODE_START && audioTime < TIMELINE.FINALE_START;
    const inFinale = audioTime >= TIMELINE.FINALE_START;
    const isPortrait = this.camera.aspect < 0.95;

    let activePhotoIdx = -1;
    let beamProgress = 0;
    let beamOpacity = 0;
    let photoFocusWeight = 0; // 0 = looking at black hole, 1 = zoomed closely on active photo
    let beamFollowWeight = 0; // 0..1 while camera follows the traveling light beam

    if (inLyricode && this.photoItems.length > 0) {
      const elapsed3 = audioTime - TIMELINE.LYRICODE_START;
      const cycleDur = TIMELINE.PHOTO_BEAM_CYCLE_SECONDS;
      activePhotoIdx = Math.floor(elapsed3 / cycleDur) % this.photoItems.length;
      const localT = elapsed3 % cycleDur;

      // Smooth fade-out right before FINALE_START so beam never hangs across screen into finale
      const preFinaleFade = clamp01((TIMELINE.FINALE_START - audioTime) / 1.2);

      // Phase 1 (0.0 -> 1.6s): Light beam launches from black hole -> travels to photo
      // Phase 2 (1.6 -> 5.2s): Camera zoomed in close on glowing photo
      // Phase 3 (5.2 -> 7.5s): Beam fades & camera smoothly returns to black hole
      if (localT < 1.6) {
        const p = smoothstep(localT / 1.6);
        beamProgress = p;
        beamOpacity = smoothstep(localT / 0.35) * preFinaleFade;
        beamFollowWeight = p;
        photoFocusWeight = smoothstep((localT - 0.8) / 0.8) * preFinaleFade;
      } else if (localT < 5.2) {
        beamProgress = 1.0;
        beamOpacity = 0.9 * preFinaleFade;
        beamFollowWeight = 1.0;
        photoFocusWeight = 1.0 * preFinaleFade;
      } else {
        const ret = smoothstep((localT - 5.2) / 2.1);
        beamProgress = 1.0;
        beamOpacity = Math.max(0, 1.0 - smoothstep((localT - 5.2) / 1.05)) * preFinaleFade;
        beamFollowWeight = 1.0 - ret;
        photoFocusWeight = (1.0 - ret) * preFinaleFade;
      }
    }

    // Compute swirling parade boost during Finale Phase 1 & smooth one-by-one gallery gathering in Finale Phase 2
    const finaleElapsed = inFinale ? audioTime - TIMELINE.FINALE_START : 0;
    const swirlRamp = inFinale ? smoothstep(finaleElapsed / 2.2) : 0;
    // Extra angular rotation so all photos gracefully parade in a spinning horizontal ring before gathering
    const swirlExtraAngle = inFinale
      ? finaleElapsed * 0.42 * swirlRamp + Math.min(finaleElapsed, 6.2) * 0.28
      : 0;
    const orbitAngleOffset = audioTime * 0.048 + this.simTime * 0.008 + swirlExtraAngle;

    // Smooth interactive user orbit & zoom damping (works in Scene 2 AND Finale, even after song ends!)
    const orbitDamp = 6.5;
    this.userAzimuth = THREE.MathUtils.damp(this.userAzimuth, this.userAzimuthTarget, orbitDamp, dt);
    this.userPolar = THREE.MathUtils.damp(this.userPolar, this.userPolarTarget, orbitDamp, dt);
    this.userZoom = THREE.MathUtils.damp(this.userZoom, this.userZoomTarget, orbitDamp, dt);

    // Rotate the 684-photo dense Saturn galactic ring smoothly around the black hole
    const denseRingSpeed = inFinale ? 0.14 : 0.036;
    this.denseRingGroup.rotation.y = audioTime * 0.032 + this.simTime * denseRingSpeed;
    // Gently dim dense background ring during Finale Phase 2 so the 3D sphere of 19 hero photos stands out cleanly
    const gatherFade = inFinale && audioTime >= TIMELINE.FINALE_GATHER_START
      ? smoothstep((audioTime - TIMELINE.FINALE_GATHER_START) / 2.2)
      : 0;
    const targetRingOpacity = THREE.MathUtils.lerp(0.95, 0.42, gatherFade);
    for (let i = 0; i < this.denseRingMats.length; i++) {
      this.denseRingMats[i].uniforms.uOpacity.value = targetRingOpacity;
    }

    // True 3D Finale Fibonacci Sphere Constellation surrounding the Black Hole in ALL directions
    // (front, right, left, back, top, bottom — looks authentically 3D from every possible angle!)
    const totalPhotos = this.photoItems.length;
    const goldenAngle = Math.PI * (3 - Math.sqrt(5));
    const sphereRadius = isPortrait ? 11.4 : 12.2;
    const sphereSlowSpin = inFinale ? this.simTime * 0.045 : 0;

    // Update all 19 hero couple photos
    for (let i = 0; i < totalPhotos; i++) {
      const item = this.photoItems[i];
      const ang = item.baseAngle + orbitAngleOffset;

      // Swirling equatorial ring position (tightens into an elegant parade ring during Finale Phase 1)
      const activeRadius = THREE.MathUtils.lerp(item.orbitRadius, isPortrait ? 11.2 : 12.2, swirlRamp);
      const orbitX = Math.cos(ang) * activeRadius;
      const orbitZ = Math.sin(ang) * activeRadius;
      const orbitY =
        Math.sin(item.baseAngle * 2.0 + item.yPhase + this.simTime * 0.25) *
        THREE.MathUtils.lerp(item.yAmp, 1.35, swirlRamp);

      // Compute deterministic one-by-one gather progress for photo i during Finale Phase 2
      let gatherP = 0;
      let arrivalGlow = 0;
      if (inFinale && audioTime >= TIMELINE.FINALE_GATHER_START) {
        const stagger = 0.46; // one photo launches every 0.46s in sequence (0 -> 18) into the 3D sphere
        const flyDur = 1.35;
        const startT = TIMELINE.FINALE_GATHER_START + i * stagger;
        const rawP = clamp01((audioTime - startT) / flyDur);
        gatherP = 1 - Math.pow(1 - rawP, 3);
        if (rawP > 0 && rawP < 1) {
          arrivalGlow = Math.sin(rawP * Math.PI) * 0.95;
        } else if (rawP >= 1) {
          arrivalGlow = 0.3 + 0.12 * Math.sin(this.simTime * 1.6 + i * 0.5);
        }
      }

      if (gatherP > 0.001) {
        // Fibonacci lattice point on full 3D sphere around (0, 0, 0): top, bottom, front, back, left, right
        const yNorm = 1 - ((i + 0.5) / totalPhotos) * 2; // +0.947 (top) down to -0.947 (bottom)
        const latR = Math.sqrt(Math.max(0, 1 - yNorm * yNorm));
        const theta = i * goldenAngle + sphereSlowSpin;
        const breathe = 1 + Math.sin(this.simTime * 1.0 + i * 0.7) * 0.015;
        const rSph = sphereRadius * breathe;

        const gx = Math.cos(theta) * latR * rSph;
        const gy = yNorm * rSph;
        const gz = Math.sin(theta) * latR * rSph;

        // Graceful radial outward flight arc so photos never clip through the black hole core
        const fx = THREE.MathUtils.lerp(orbitX, gx, gatherP);
        const fy = THREE.MathUtils.lerp(orbitY, gy, gatherP);
        const fz = THREE.MathUtils.lerp(orbitZ, gz, gatherP);
        const len = Math.hypot(fx, fy, fz) || 1;
        const targetLen = THREE.MathUtils.lerp(activeRadius, rSph, gatherP) + Math.sin(gatherP * Math.PI) * 1.8;
        const scaleR = targetLen / len;

        item.worldPos.set(fx * scaleR, fy * scaleR, fz * scaleR);
      } else {
        item.worldPos.set(orbitX, orbitY, orbitZ);
      }

      item.group.position.copy(item.worldPos);

      const targetFocus = inFinale ? arrivalGlow : i === activePhotoIdx ? photoFocusWeight : 0;
      item.focusAmount = THREE.MathUtils.damp(item.focusAmount, targetFocus, 4.5, dt);

      const sphereScale = isPortrait ? 0.96 : 1.06;
      const baseScale = inFinale
        ? THREE.MathUtils.lerp(1.02, sphereScale, gatherP)
        : 1.0 + item.focusAmount * 0.26;
      item.group.scale.setScalar(baseScale);

      // True 3D spherical orientation: face radially outward from the Black Hole center (0, 0, 0)
      // (with safe pole-up reference near top/bottom poles so photos never gimbal-twist!)
      _v1.copy(item.worldPos).multiplyScalar(2.0);
      const horizLen = Math.hypot(item.worldPos.x, item.worldPos.z);
      if (horizLen < 1.2) {
        _v2.set(Math.cos(i * goldenAngle + sphereSlowSpin), 0, Math.sin(i * goldenAngle + sphereSlowSpin)).normalize();
        _dummyMat.lookAt(_v1, item.worldPos, _v2);
      } else {
        _dummyMat.lookAt(_v1, item.worldPos, _upVec);
      }
      _dummyQuat.setFromRotationMatrix(_dummyMat);

      if (!inFinale && item.focusAmount > 0.01) {
        _dummyMat.lookAt(this.camera.position, item.worldPos, _upVec);
        _camFaceQuat.setFromRotationMatrix(_dummyMat);
        _dummyQuat.slerp(_camFaceQuat, item.focusAmount);
      }
      item.group.quaternion.copy(_dummyQuat);

      item.haloMat.uniforms.uFocus.value = item.focusAmount;
      item.haloMat.uniforms.uTime.value = this.simTime;
    }

    // Update Neon Light Beam mesh & comet head (only active during Scene 3 Lyricode, cleanly hidden in Finale)
    if (inLyricode && activePhotoIdx >= 0 && beamOpacity > 0.01) {
      const targetItem = this.photoItems[activePhotoIdx];
      this.updateBeamGeometry(targetItem.worldPos, beamProgress, beamOpacity);
    } else {
      this.beamLineMesh.visible = false;
      this.beamOuterMesh.visible = false;
      this.beamHeadSprite.visible = false;
    }

    // =========================================================================
    // CINEMATIC CAMERA CHOREOGRAPHY + FULL ALL-DIRECTION 3D SPHERICAL ORBIT & ZOOM
    // (Front, Right, Left, Back, Top & Bottom freely rotatable!)
    // =========================================================================
    if (!inLyricode && !inFinale) {
      // SCENE 2 (00:00 -> 01:47): Far cosmic approach + full all-direction 3D orbit & zoom!
      const approachLinear = clamp01(audioTime / TIMELINE.LYRICODE_START);
      const approachEase = Math.pow(approachLinear, 0.85);
      const portraitDistMult = isPortrait ? 1.18 : 1.0;
      const baseDist = THREE.MathUtils.lerp(82.0, 22.0, approachEase) * portraitDistMult;
      const clickPull = this.clickZoomSurge * 5.2;
      const dist = THREE.MathUtils.clamp((baseDist - clickPull) * this.userZoom, 7.5, 130.0);

      const azim = 0.28 + approachLinear * 1.15 + this.userAzimuth + (this.isDragging ? 0 : this.smoothPointerX * 0.1);
      const basePolar = THREE.MathUtils.lerp(0.32, 0.22, approachEase);
      const polar = THREE.MathUtils.clamp(basePolar + this.userPolar + (this.isDragging ? 0 : this.smoothPointerY * 0.04), -1.52, 1.52);

      const horizR = Math.cos(polar) * dist;
      const elevY = Math.sin(polar) * dist;
      _targetCamPos.set(Math.sin(azim) * horizR, elevY, Math.cos(azim) * horizR);
      _targetLookAt.set(0, 0, 0);
    } else if (inFinale) {
      // FINALE (04:12 -> end): True 3D spherical orbit around the Black Hole & 3D Photo Sphere (all directions!)
      const gatherCamBlend = smoothstep((audioTime - TIMELINE.FINALE_GATHER_START + 0.8) / 2.4);
      const baseRadius = THREE.MathUtils.lerp(
        isPortrait ? 31.0 : 25.0,
        isPortrait ? 31.5 : 24.5,
        gatherCamBlend,
      );
      const dist = THREE.MathUtils.clamp(baseRadius * this.userZoom, 6.2, 68.0);

      // Keep exact 3D sphere center (Black Hole core) as the orbit pivot so front/back/left/right/top/bottom stay perfectly centered!
      _targetLookAt.set(0, 0, 0);

      const baseElevAngle = THREE.MathUtils.lerp(0.18, 0.08, gatherCamBlend);
      const azim = this.userAzimuth + (this.isDragging ? 0 : this.smoothPointerX * 0.06);
      const polar = THREE.MathUtils.clamp(baseElevAngle + this.userPolar + (this.isDragging ? 0 : this.smoothPointerY * 0.03), -1.52, 1.52);

      const horizR = Math.cos(polar) * dist;
      const camY = Math.sin(polar) * dist;
      _targetCamPos.set(
        Math.sin(azim) * horizR,
        camY,
        Math.cos(azim) * horizR,
      );
    } else if (activePhotoIdx >= 0) {
      // SCENE 3 (01:48 -> 04:12): Follow neon light beam from Black Hole to each Couple Photo and back
      const targetItem = this.photoItems[activePhotoIdx];

      // Black Hole scenic vantage point (respects subtle user zoom/orbit)
      const bhAzim = 1.45 + (audioTime - TIMELINE.LYRICODE_START) * 0.032 + this.userAzimuth * 0.35;
      const bhDist = THREE.MathUtils.clamp((isPortrait ? 25.0 : 22.0) * THREE.MathUtils.lerp(1, this.userZoom, 0.45), 11, 58);
      _v1.set(
        Math.sin(bhAzim) * bhDist + this.smoothPointerX * 0.9,
        5.8 + Math.sin(this.simTime * 0.22) * 1.2 + this.smoothPointerY * 0.7,
        Math.cos(bhAzim) * bhDist,
      );

      // Intimate Photo Showcase vantage point directly in front of the active couple photo
      _radialOut.copy(targetItem.worldPos).setY(0).normalize();
      _tangentRight.crossVectors(_upVec, _radialOut).normalize();
      const closeDist = isPortrait ? 5.6 : 4.75;
      const sideOffset = isPortrait ? 0 : -0.95;

      _v2
        .copy(targetItem.worldPos)
        .addScaledVector(_radialOut, closeDist)
        .addScaledVector(_tangentRight, sideOffset);
      _v2.y = targetItem.worldPos.y + (isPortrait ? 0.15 : 0.25);

      _targetCamPos.lerpVectors(_v1, _v2, photoFocusWeight);

      if (beamFollowWeight > 0.01 && photoFocusWeight < 0.98) {
        _v3.lerpVectors(_beamStart, _beamTip, beamFollowWeight);
        _targetLookAt.lerpVectors(_v3, targetItem.worldPos, photoFocusWeight);
      } else {
        _targetLookAt.lerpVectors(_beamStart, targetItem.worldPos, photoFocusWeight);
      }
      if (!isPortrait && photoFocusWeight > 0.05) {
        _targetLookAt.addScaledVector(_tangentRight, -0.55 * photoFocusWeight);
      }
    }

    // Responsive exponential damping (snappier while user actively drags/zooms)
    const camDamp = this.isDragging ? 9.0 : inLyricode ? 2.6 : 3.6;
    this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, _targetCamPos.x, camDamp, dt);
    this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, _targetCamPos.y, camDamp, dt);
    this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, _targetCamPos.z, camDamp, dt);

    _currentLookAt.x = THREE.MathUtils.damp(_currentLookAt.x, _targetLookAt.x, 5.0, dt);
    _currentLookAt.y = THREE.MathUtils.damp(_currentLookAt.y, _targetLookAt.y, 5.0, dt);
    _currentLookAt.z = THREE.MathUtils.damp(_currentLookAt.z, _targetLookAt.z, 5.0, dt);
    this.camera.lookAt(_currentLookAt);
  }

  private tick = (): void => {
    if (this.disposed) return;

    const state = this.getState();
    // Critical anti-lag optimization: while Scene 1 rose canopy covers 100% of screen (!isEntered),
    // render only 1 warm-up frame instead of running two heavy 3D WebGL pipelines simultaneously!
    const shouldRender = !document.hidden && (state.isEntered || !this.warmedUpWhileHidden);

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

import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  createSoftGlowTexture,
  detectSoftwareWebGL,
  getMobilePerformanceProfile,
  MobilePerformanceProfile,
  scheduleAfterDraw,
} from './webglUtils';

interface RoseDef {
  baseX: number;
  baseY: number;
  baseZ: number;
  radialAngle: number;
  radialDist: number;
  pushX: number;
  pushY: number;
  pushZ: number;
  baseQuat: THREE.Quaternion;
  scale: number;
  spinOffset: number;
  swayPhase: number;
  swaySpeed: number;
  tintPalette: number; // 0 = soft blush pink, 1 = pearl ivory, 2 = deep velvet rose, 3 = dreamy lavender
  layer: number; // 0 = back canopy, 1 = mid canopy, 2 = foreground edge, 3 = 3D surround sphere
}

interface FallingPetal {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  vrx: number;
  vry: number;
  vrz: number;
  scale: number;
  swayPhase: number;
  color: THREE.Color;
}

const _dummy = new THREE.Object3D();
const _petalObj = new THREE.Object3D();
const _roseMatrix = new THREE.Matrix4();
const _finalMatrix = new THREE.Matrix4();
const _lookMat = new THREE.Matrix4();
const _swayQuat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _vPos = new THREE.Vector3();
const _vOut = new THREE.Vector3();
const _upVec = new THREE.Vector3(0, 1, 0);
const _altUp = new THREE.Vector3(1, 0, 0);
const _color = new THREE.Color();

/**
 * Generates a realistic botanical velvet rose petal texture with delicate radial veins,
 * soft subsurface gradient from warm petal base to luminous ruffled outer edge.
 */
function createRosePetalTexture(size = 256): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const bg = ctx.createLinearGradient(0, size, 0, 0);
  bg.addColorStop(0.0, '#6a213d');
  bg.addColorStop(0.24, '#b85378');
  bg.addColorStop(0.62, '#efaac4');
  bg.addColorStop(0.88, '#fde2ec');
  bg.addColorStop(1.0, '#fff7fb');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);

  ctx.save();
  ctx.translate(size / 2, size * 1.06);
  for (let i = -14; i <= 14; i++) {
    const angle = (i / 14) * 0.72;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    const cpX = Math.sin(angle * 0.65) * size * 0.55;
    const cpY = -Math.cos(angle * 0.65) * size * 0.55;
    const endX = Math.sin(angle) * size * 1.05;
    const endY = -Math.cos(angle) * size * 1.05;
    ctx.quadraticCurveTo(cpX, cpY, endX, endY);
    ctx.strokeStyle = i % 2 === 0 ? 'rgba(255, 240, 248, 0.16)' : 'rgba(120, 32, 68, 0.09)';
    ctx.lineWidth = i % 3 === 0 ? 1.6 : 0.9;
    ctx.stroke();
  }
  ctx.restore();

  const microDots = size >= 256 ? 500 : 220;
  for (let i = 0; i < microDots; i++) {
    const px = Math.random() * size;
    const py = Math.random() * size;
    const r = 1 + Math.random() * 2.2;
    ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(90,20,50,0.03)';
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const rim = ctx.createRadialGradient(size / 2, size * 0.35, size * 0.15, size / 2, size * 0.5, size * 0.62);
  rim.addColorStop(0, 'rgba(255,255,255,0)');
  rim.addColorStop(0.85, 'rgba(255,235,245,0.08)');
  rim.addColorStop(1, 'rgba(255,248,252,0.22)');
  ctx.fillStyle = rim;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Builds a sculpted 3D heart-cupped rose petal geometry with organic curled top rim.
 */
function createSculptedPetalGeometry(segU: number, segV: number): THREE.BufferGeometry {
  const geom = new THREE.PlaneGeometry(1, 1, segU, segV);
  const pos = geom.attributes.position;

  for (let i = 0; i < pos.count; i++) {
    const u = pos.getX(i) + 0.5;
    const v = pos.getY(i) + 0.5;

    const centeredU = (u - 0.5) * 2;
    const widthProfile = Math.sin(Math.pow(v, 0.68) * Math.PI * 0.92) * 0.72 + Math.sin(v * Math.PI) * 0.24;
    const heartDip = 1 - 0.06 * Math.exp(-centeredU * centeredU * 18) * Math.pow(v, 3);

    const x = centeredU * widthProfile * 0.62;
    const y = v * 1.08 * heartDip;

    const cupZ = -(1 - centeredU * centeredU) * Math.sin(v * Math.PI * 0.85) * 0.28;
    const tipCurlZ = Math.pow(Math.max(0, v - 0.55) / 0.45, 2.1) * (0.28 + 0.14 * centeredU * centeredU);
    const organicWave = Math.sin(centeredU * 3.1 + v * 2.2) * 0.025 * v;
    const z = cupZ + tipCurlZ + organicWave;

    pos.setXYZ(i, x, y, z);
  }

  geom.computeVertexNormals();
  return geom;
}

function createFoliageLeafGeometry(isMobile: boolean): THREE.BufferGeometry {
  const geom = new THREE.PlaneGeometry(1, 1, isMobile ? 4 : 6, isMobile ? 5 : 8);
  const pos = geom.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const u = (pos.getX(i) + 0.5 - 0.5) * 2;
    const v = pos.getY(i) + 0.5;
    const w = Math.sin(v * Math.PI) * 0.48 * (1 - 0.15 * v);
    const x = u * w;
    const y = v * 1.4;
    const z = -Math.sin(v * Math.PI) * 0.15 + Math.abs(u) * 0.08;
    pos.setXYZ(i, x, y, z);
  }
  geom.computeVertexNormals();
  return geom;
}

export class FlowerGardenEngine {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private isSoftwareGl: boolean;
  private profile: MobilePerformanceProfile;

  private petalsPerRose: number;
  private fallingPetalCount: number;
  private bokehCount: number;

  private petalMesh: THREE.InstancedMesh;
  private foliageMesh: THREE.InstancedMesh;
  private fallingMesh: THREE.InstancedMesh;
  private bokehPoints: THREE.Points;
  private bokehMat: THREE.ShaderMaterial;

  private roses: RoseDef[] = [];
  private fallingPetals: FallingPetal[] = [];
  private geometries: THREE.BufferGeometry[] = [];
  private materials: THREE.Material[] = [];
  private textures: THREE.Texture[] = [];

  private openProgress = 0;
  private isOpening = false;
  private openElapsed = 0;
  private openDuration = 3.85;
  private onOpenComplete?: () => void;
  private completedFired = false;

  // Full 360° all-direction POV orbit & zoom controls (front, back, left, right, top, bottom!)
  private activePointers = new Map<number, { x: number; y: number }>();
  private lastPinchDist = 0;
  private isDragging = false;
  private orbitAzimuthTarget = 0;
  private orbitAzimuth = 0;
  private orbitPolarTarget = 0;
  private orbitPolar = 0;
  private orbitZoomTarget = 1.0;
  private orbitZoom = 1.0;

  private pointerX = 0;
  private pointerY = 0;
  private smoothPointerX = 0;
  private smoothPointerY = 0;

  private frameId = 0;
  private lastTime = performance.now();
  private elapsed = 0;
  private disposed = false;

  private boundResize: () => void;
  private boundPointerDown: (e: PointerEvent) => void;
  private boundPointerMove: (e: PointerEvent) => void;
  private boundPointerUp: (e: PointerEvent) => void;
  private boundWheel: (e: WheelEvent) => void;
  private boundVisibility: () => void;

  constructor(container: HTMLElement, onOpenComplete?: () => void) {
    this.container = container;
    this.onOpenComplete = onOpenComplete;
    this.isSoftwareGl = detectSoftwareWebGL();
    this.profile = getMobilePerformanceProfile();

    this.petalsPerRose = this.profile.isLowEnd ? 13 : this.profile.isMobile ? 15 : 20;
    this.fallingPetalCount = this.profile.isLowEnd ? 44 : this.profile.isMobile ? 64 : 120;
    this.bokehCount = this.profile.isLowEnd ? 52 : this.profile.isMobile ? 76 : 150;

    this.scene = new THREE.Scene();

    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(w < h ? 58 : 46, w / h, 0.1, 110);
    this.camera.position.set(0, 0, 12.2);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl && this.profile.antialias,
      alpha: true,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = this.profile.isMobile ? 1.18 : 1.12;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : this.profile.maxPixelRatio);
    this.renderer.setSize(w, h);
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.cursor = 'grab';
    container.appendChild(this.renderer.domElement);

    if (!this.profile.isMobile) {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      this.envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
      this.scene.environment = this.envRT.texture;
      pmrem.dispose();
    }

    // 360° omnidirectional twilight lighting so roses look luminous from front, back, sides, top & bottom POVs
    const hemi = new THREE.HemisphereLight(0xffe9f4, 0x3b1b52, this.profile.isMobile ? 1.7 : 1.45);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff1e8, this.profile.isMobile ? 2.4 : 2.15);
    keyLight.position.set(-8, 10, 12);
    this.scene.add(keyLight);

    const backRimLight = new THREE.DirectionalLight(0xe5b8ff, this.profile.isMobile ? 1.85 : 1.65);
    backRimLight.position.set(9, -6, -11);
    this.scene.add(backRimLight);

    const centerGlowLight = new THREE.PointLight(0xff9ad0, 2.4, 28, 1.5);
    centerGlowLight.position.set(0, 0, 1.2);
    this.scene.add(centerGlowLight);

    this.buildRoseLayout(w < h);

    const segs = this.profile.isMobile ? 6 : 9;
    const petalGeo = createSculptedPetalGeometry(segs, segs);
    const petalTex = createRosePetalTexture(this.profile.isMobile ? 128 : 256);
    petalTex.anisotropy = Math.min(4, this.renderer.capabilities.getMaxAnisotropy());
    this.geometries.push(petalGeo);
    this.textures.push(petalTex);

    const petalMat = this.profile.isMobile
      ? new THREE.MeshStandardMaterial({
          map: petalTex,
          roughness: 0.52,
          metalness: 0.04,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 1,
        })
      : new THREE.MeshPhysicalMaterial({
          map: petalTex,
          roughness: 0.56,
          metalness: 0.02,
          sheen: 0.85,
          sheenRoughness: 0.42,
          sheenColor: new THREE.Color(0xffe0f0),
          clearcoat: 0.14,
          clearcoatRoughness: 0.55,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 1,
        });
    this.materials.push(petalMat);

    const totalPetals = this.roses.length * this.petalsPerRose;
    this.petalMesh = new THREE.InstancedMesh(petalGeo, petalMat, totalPetals);
    this.petalMesh.frustumCulled = false;
    this.initPetalColors();
    this.scene.add(this.petalMesh);

    const leafGeo = createFoliageLeafGeometry(this.profile.isMobile);
    this.geometries.push(leafGeo);
    const leafMat = new THREE.MeshStandardMaterial({
      color: 0x1d1228,
      roughness: 0.72,
      metalness: 0.05,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.95,
    });
    this.materials.push(leafMat);
    const leavesPerRose = this.profile.isMobile ? 3 : 4;
    this.foliageMesh = new THREE.InstancedMesh(leafGeo, leafMat, this.roses.length * leavesPerRose);
    this.foliageMesh.frustumCulled = false;
    for (let i = 0; i < this.roses.length * leavesPerRose; i++) {
      _color.setHSL(0.84 + (Math.random() - 0.5) * 0.08, 0.34, 0.1 + Math.random() * 0.07);
      this.foliageMesh.setColorAt(i, _color);
    }
    if (this.foliageMesh.instanceColor) this.foliageMesh.instanceColor.needsUpdate = true;
    this.scene.add(this.foliageMesh);

    const fallingMat = this.profile.isMobile
      ? new THREE.MeshStandardMaterial({
          map: petalTex,
          roughness: 0.48,
          metalness: 0.02,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.92,
        })
      : new THREE.MeshPhysicalMaterial({
          map: petalTex,
          roughness: 0.48,
          metalness: 0.0,
          sheen: 0.9,
          sheenColor: new THREE.Color(0xffd6ec),
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.92,
        });
    this.materials.push(fallingMat);
    this.fallingMesh = new THREE.InstancedMesh(petalGeo, fallingMat, this.fallingPetalCount);
    this.fallingMesh.frustumCulled = false;
    this.initFallingPetals();
    this.scene.add(this.fallingMesh);

    // 3D spherical bokeh fireflies distributed all around the floral world
    const bokehGeo = new THREE.BufferGeometry();
    const bPos = new Float32Array(this.bokehCount * 3);
    const bSize = new Float32Array(this.bokehCount);
    const bPhase = new Float32Array(this.bokehCount);
    const bCol = new Float32Array(this.bokehCount * 3);
    const palette = [
      new THREE.Color('#ffd6ea'),
      new THREE.Color('#ffffff'),
      new THREE.Color('#d7b8ff'),
      new THREE.Color('#ff9cc8'),
    ];
    for (let i = 0; i < this.bokehCount; i++) {
      bPos[i * 3] = (Math.random() - 0.5) * 26;
      bPos[i * 3 + 1] = (Math.random() - 0.5) * 22;
      bPos[i * 3 + 2] = (Math.random() - 0.5) * 24;
      bSize[i] = 16 + Math.random() * 42;
      bPhase[i] = Math.random() * Math.PI * 2;
      const c = palette[i % palette.length];
      bCol[i * 3] = c.r;
      bCol[i * 3 + 1] = c.g;
      bCol[i * 3 + 2] = c.b;
    }
    bokehGeo.setAttribute('position', new THREE.BufferAttribute(bPos, 3));
    bokehGeo.setAttribute('aSize', new THREE.BufferAttribute(bSize, 1));
    bokehGeo.setAttribute('aPhase', new THREE.BufferAttribute(bPhase, 1));
    bokehGeo.setAttribute('aColor', new THREE.BufferAttribute(bCol, 3));
    this.geometries.push(bokehGeo);

    const glowTex = createSoftGlowTexture(96);
    this.textures.push(glowTex);

    this.bokehMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 0.72 },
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
        varying float vAlpha;
        void main() {
          vColor = aColor;
          vec3 p = position;
          p.x += sin(uTime * 0.45 + aPhase) * 0.45;
          p.y += cos(uTime * 0.35 + aPhase * 1.3) * 0.38;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = aSize * uPixelRatio * (9.5 / max(1.0, -mv.z));
          vAlpha = 0.45 + 0.55 * sin(uTime * 1.2 + aPhase);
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
    this.materials.push(this.bokehMat);
    this.bokehPoints = new THREE.Points(bokehGeo, this.bokehMat);
    this.scene.add(this.bokehPoints);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.boundResize = this.handleResize.bind(this);
    this.boundPointerDown = this.handlePointerDown.bind(this);
    this.boundPointerMove = this.handlePointerMove.bind(this);
    this.boundPointerUp = this.handlePointerUp.bind(this);
    this.boundWheel = this.handleWheel.bind(this);
    this.boundVisibility = this.handleVisibilityChange.bind(this);

    window.addEventListener('resize', this.boundResize);
    window.addEventListener('pointermove', this.boundPointerMove, { passive: true });
    window.addEventListener('pointerup', this.boundPointerUp);
    window.addEventListener('pointercancel', this.boundPointerUp);
    document.addEventListener('visibilitychange', this.boundVisibility);
    this.renderer.domElement.addEventListener('pointerdown', this.boundPointerDown);
    this.renderer.domElement.addEventListener('wheel', this.boundWheel, { passive: false });

    this.updateInstances(0);
    this.tick();
  }

  private buildRoseLayout(isPortrait: boolean): void {
    let seed = 42;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };

    const pickPalette = () => {
      const pRoll = rand();
      if (pRoll < 0.44) return 0;
      if (pRoll < 0.74) return 1;
      if (pRoll < 0.9) return 2;
      return 3;
    };

    // PART 1: Dense lush front opening canopy (fills 100% of screen on initial load)
    const frontRings =
      this.profile.isMobile && isPortrait
        ? [
            { count: 1, rx: 0.0, ry: 0.0, z: 2.2, scaleMin: 2.55, scaleMax: 2.75, layer: 1 },
            { count: 6, rx: 2.2, ry: 2.45, z: 1.8, scaleMin: 2.35, scaleMax: 2.75, layer: 1 },
            { count: 10, rx: 4.2, ry: 5.1, z: 1.0, scaleMin: 2.45, scaleMax: 2.95, layer: 1 },
            { count: 11, rx: 6.2, ry: 7.4, z: 0.1, scaleMin: 2.65, scaleMax: 3.25, layer: 0 },
          ]
        : this.profile.isMobile
          ? [
              { count: 1, rx: 0.0, ry: 0.0, z: 2.2, scaleMin: 2.45, scaleMax: 2.65, layer: 1 },
              { count: 6, rx: 2.4, ry: 2.0, z: 1.8, scaleMin: 2.25, scaleMax: 2.65, layer: 1 },
              { count: 10, rx: 5.0, ry: 3.8, z: 1.0, scaleMin: 2.4, scaleMax: 2.85, layer: 1 },
              { count: 12, rx: 7.8, ry: 5.6, z: 0.1, scaleMin: 2.65, scaleMax: 3.2, layer: 0 },
            ]
          : [
              { count: 1, rx: 0.0, ry: 0.0, z: 2.2, scaleMin: 2.35, scaleMax: 2.55, layer: 1 },
              { count: 6, rx: 2.35, ry: 1.95, z: 1.85, scaleMin: 2.05, scaleMax: 2.45, layer: 1 },
              { count: 11, rx: 4.75, ry: 3.65, z: 1.1, scaleMin: 2.15, scaleMax: 2.65, layer: 1 },
              { count: 15, rx: 7.4, ry: 5.4, z: 0.3, scaleMin: 2.35, scaleMax: 2.95, layer: 0 },
              { count: 15, rx: 10.2, ry: 7.1, z: -0.5, scaleMin: 2.55, scaleMax: 3.25, layer: 0 },
              { count: 8, rx: 6.2, ry: 4.2, z: 4.6, scaleMin: 1.9, scaleMax: 2.4, layer: 2 },
            ];

    for (const ring of frontRings) {
      for (let i = 0; i < ring.count; i++) {
        const angle = (i / ring.count) * Math.PI * 2 + ring.layer * 0.45 + (rand() - 0.5) * 0.28;
        const jitterR = 0.86 + rand() * 0.28;
        const x = Math.cos(angle) * ring.rx * jitterR;
        const y = Math.sin(angle) * ring.ry * jitterR;
        const z = ring.z + (rand() - 0.5) * 1.0;
        const dist = Math.hypot(x, y);
        const radialAngle = dist > 0.01 ? Math.atan2(y, x) : rand() * Math.PI * 2;
        const scale = ring.scaleMin + rand() * (ring.scaleMax - ring.scaleMin);

        // Gently curve outer front roses slightly outward so rotating to side POVs shows real 3D sculptural bloom depth!
        const baseQuat = new THREE.Quaternion();
        _vPos.set(x, y, z);
        _vOut.set(x * 1.35, y * 1.35, z + 7.5);
        _lookMat.lookAt(_vOut, _vPos, _upVec);
        baseQuat.setFromRotationMatrix(_lookMat);

        this.roses.push({
          baseX: x,
          baseY: y,
          baseZ: z,
          radialAngle,
          radialDist: dist,
          pushX: Math.cos(radialAngle),
          pushY: Math.sin(radialAngle),
          pushZ: 0.48 + ring.layer * 0.14,
          baseQuat,
          scale,
          spinOffset: rand() * Math.PI * 2,
          swayPhase: rand() * Math.PI * 2,
          swaySpeed: 0.45 + rand() * 0.45,
          tintPalette: pickPalette(),
          layer: ring.layer,
        });
      }
    }

    // PART 2: Full 3D Spherical Rose Bouquet Wrap (back, left, right, top & bottom)
    // so dragging the camera to ANY POV reveals a rich, lush 3D floral globe from every angle!
    const surroundCount = this.profile.isLowEnd ? 18 : this.profile.isMobile ? 24 : 36;
    const goldenAngle = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < surroundCount; i++) {
      const yNorm = 1 - ((i + 0.5) / surroundCount) * 2;
      const latR = Math.sqrt(Math.max(0, 1 - yNorm * yNorm));
      const theta = i * goldenAngle + 0.5;
      const dirX = Math.cos(theta) * latR;
      const dirY = yNorm;
      const dirZ = Math.sin(theta) * latR;

      // Skip direct front center cone already densely covered by the opening rose curtain
      if (dirZ > 0.68) continue;

      const rad = 5.4 + rand() * 2.8;
      const x = dirX * rad;
      const y = dirY * rad * 0.92;
      const z = dirZ * rad - 0.8;

      const baseQuat = new THREE.Quaternion();
      _vPos.set(x, y, z);
      _vOut.set(x + dirX * 5, y + dirY * 5, z + dirZ * 5);
      const upRef = Math.abs(dirY) > 0.9 ? _altUp : _upVec;
      _lookMat.lookAt(_vOut, _vPos, upRef);
      baseQuat.setFromRotationMatrix(_lookMat);

      this.roses.push({
        baseX: x,
        baseY: y,
        baseZ: z,
        radialAngle: Math.atan2(y, x),
        radialDist: Math.hypot(x, y, z),
        pushX: dirX,
        pushY: dirY,
        pushZ: dirZ,
        baseQuat,
        scale: 2.3 + rand() * 0.95,
        spinOffset: rand() * Math.PI * 2,
        swayPhase: rand() * Math.PI * 2,
        swaySpeed: 0.4 + rand() * 0.45,
        tintPalette: pickPalette(),
        layer: 3,
      });
    }
  }

  private initPetalColors(): void {
    const palettes = [
      [new THREE.Color('#d95b88'), new THREE.Color('#f6a6c3'), new THREE.Color('#ffe0ec')],
      [new THREE.Color('#ecc6d4'), new THREE.Color('#faf0f5'), new THREE.Color('#ffffff')],
      [new THREE.Color('#9c2c58'), new THREE.Color('#d9608c'), new THREE.Color('#f7b2cc')],
      [new THREE.Color('#8e64b8'), new THREE.Color('#c7a4ec'), new THREE.Color('#efe0ff')],
    ];

    let idx = 0;
    for (let r = 0; r < this.roses.length; r++) {
      const rose = this.roses[r];
      const pal = palettes[rose.tintPalette];
      for (let p = 0; p < this.petalsPerRose; p++) {
        const frac = p / (this.petalsPerRose - 1);
        if (frac < 0.5) {
          _color.copy(pal[0]).lerp(pal[1], frac * 2);
        } else {
          _color.copy(pal[1]).lerp(pal[2], (frac - 0.5) * 2);
        }
        if (rose.layer === 0) _color.multiplyScalar(0.8);
        else if (rose.layer === 2) _color.multiplyScalar(0.9);
        else if (rose.layer === 3) _color.multiplyScalar(0.86);
        this.petalMesh.setColorAt(idx++, _color);
      }
    }
    if (this.petalMesh.instanceColor) this.petalMesh.instanceColor.needsUpdate = true;
  }

  private initFallingPetals(): void {
    const tints = [
      new THREE.Color('#ffb8d2'),
      new THREE.Color('#fff1f7'),
      new THREE.Color('#e3b8ff'),
      new THREE.Color('#f58cb4'),
    ];
    for (let i = 0; i < this.fallingPetalCount; i++) {
      const color = tints[i % tints.length].clone();
      this.fallingPetals.push({
        x: (Math.random() - 0.5) * 24,
        y: (Math.random() - 0.5) * 18,
        z: (Math.random() - 0.5) * 22,
        vx: (Math.random() - 0.5) * 0.45,
        vy: -(0.55 + Math.random() * 0.85),
        vz: (Math.random() - 0.5) * 0.25,
        rx: Math.random() * Math.PI * 2,
        ry: Math.random() * Math.PI * 2,
        rz: Math.random() * Math.PI * 2,
        vrx: (Math.random() - 0.5) * 1.1,
        vry: (Math.random() - 0.5) * 1.3,
        vrz: (Math.random() - 0.5) * 0.8,
        scale: 0.24 + Math.random() * 0.42,
        swayPhase: Math.random() * Math.PI * 2,
        color,
      });
      this.fallingMesh.setColorAt(i, color);
    }
    if (this.fallingMesh.instanceColor) this.fallingMesh.instanceColor.needsUpdate = true;
  }

  public startOpening(): void {
    if (this.isOpening) return;
    this.isOpening = true;
    this.openElapsed = 0;
    this.isDragging = false;
    this.activePointers.clear();
    // Normalize azimuth to nearest multiple of 2*PI so camera unwinds smoothly into the center parting portal
    const twoPi = Math.PI * 2;
    this.orbitAzimuth = ((this.orbitAzimuth % twoPi) + twoPi + Math.PI) % twoPi - Math.PI;
    this.orbitAzimuthTarget = 0;
    this.orbitPolarTarget = 0;
    this.orbitZoomTarget = 1.0;
  }

  private handlePointerDown(e: PointerEvent): void {
    if (this.isOpening) return;
    this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.activePointers.size === 1) {
      this.isDragging = true;
      this.lastPinchDist = 0;
      this.renderer.domElement.style.cursor = 'grabbing';
    } else if (this.activePointers.size === 2) {
      const pts = Array.from(this.activePointers.values());
      this.lastPinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    }
  }

  private handlePointerMove(e: PointerEvent): void {
    if (!this.profile.isMobile) {
      this.pointerX = (e.clientX / window.innerWidth) * 2 - 1;
      this.pointerY = -(e.clientY / window.innerHeight) * 2 + 1;
    }

    if (this.isOpening || !this.activePointers.has(e.pointerId)) return;

    const prev = this.activePointers.get(e.pointerId)!;
    const dx = e.clientX - prev.x;
    const dy = e.clientY - prev.y;
    this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (this.activePointers.size === 1) {
      const azimSens = e.pointerType === 'touch' ? 0.009 : 0.0072;
      const polarSens = e.pointerType === 'touch' ? 0.0078 : 0.0064;
      this.orbitAzimuthTarget -= dx * azimSens;
      // Full top-to-bottom polar range (±85°) so user can look from front, right, left, back, top & bottom!
      this.orbitPolarTarget = THREE.MathUtils.clamp(this.orbitPolarTarget - dy * polarSens, -1.48, 1.48);
    } else if (this.activePointers.size === 2) {
      const pts = Array.from(this.activePointers.values());
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      if (this.lastPinchDist > 0 && dist > 0) {
        const ratio = this.lastPinchDist / dist;
        this.orbitZoomTarget = THREE.MathUtils.clamp(this.orbitZoomTarget * ratio, 0.55, 1.9);
      }
      this.lastPinchDist = dist;
    }
  }

  private handlePointerUp(e: PointerEvent): void {
    if (!this.activePointers.has(e.pointerId)) return;
    this.activePointers.delete(e.pointerId);
    if (this.activePointers.size < 2) {
      this.lastPinchDist = 0;
    }
    if (this.activePointers.size === 0) {
      this.isDragging = false;
      this.renderer.domElement.style.cursor = 'grab';
    }
  }

  private handleWheel(e: WheelEvent): void {
    if (this.isOpening) return;
    e.preventDefault();
    const zoomStep = 1 + Math.sign(e.deltaY) * Math.min(0.18, Math.abs(e.deltaY) * 0.0012);
    this.orbitZoomTarget = THREE.MathUtils.clamp(this.orbitZoomTarget * zoomStep, 0.55, 1.9);
  }

  private handleVisibilityChange(): void {
    if (!document.hidden) {
      this.lastTime = performance.now();
    }
  }

  private handleResize(): void {
    if (this.disposed) return;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.fov = w < h ? 58 : 46;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : this.profile.maxPixelRatio);
    this.bokehMat.uniforms.uPixelRatio.value = this.renderer.getPixelRatio();
  }

  private updateInstances(dt: number): void {
    const t = this.elapsed;

    if (this.isOpening) {
      this.openElapsed += dt;
      const raw = Math.min(1, this.openElapsed / this.openDuration);
      this.openProgress = raw * raw * raw * (raw * (raw * 6 - 15) + 10);
      if (raw >= 1 && !this.completedFired) {
        this.completedFired = true;
        this.onOpenComplete?.();
      }
    }

    const op = this.openProgress;

    const dampK = 1 - Math.exp(-3.5 * dt);
    this.smoothPointerX += (this.pointerX - this.smoothPointerX) * dampK;
    this.smoothPointerY += (this.pointerY - this.smoothPointerY) * dampK;

    // Smooth spherical POV orbit & zoom damping
    const orbitDamp = this.isOpening ? 4.2 : 7.5;
    this.orbitAzimuth = THREE.MathUtils.damp(this.orbitAzimuth, this.orbitAzimuthTarget, orbitDamp, dt);
    this.orbitPolar = THREE.MathUtils.damp(this.orbitPolar, this.orbitPolarTarget, orbitDamp, dt);
    this.orbitZoom = THREE.MathUtils.damp(this.orbitZoom, this.orbitZoomTarget, orbitDamp, dt);

    const azim = this.orbitAzimuth + (this.isDragging || this.isOpening ? 0 : this.smoothPointerX * 0.08);
    const polar = THREE.MathUtils.clamp(
      this.orbitPolar + (this.isDragging || this.isOpening ? 0 : this.smoothPointerY * 0.05),
      -1.5,
      1.5,
    );
    const baseDist = 12.2 * this.orbitZoom;
    const camDist = baseDist * (1 - op * 0.64);

    const horizR = Math.cos(polar) * camDist;
    this.camera.position.set(
      Math.sin(azim) * horizR,
      Math.sin(polar) * camDist,
      Math.cos(azim) * horizR,
    );
    // Look smoothly at center of the 3D floral world (then dive straight through into -Z during opening)
    this.camera.lookAt(0, 0, -op * 4.5);

    const canopyAlpha = op < 0.45 ? 1.0 : Math.max(0, 1 - (op - 0.45) / 0.55);
    (this.petalMesh.material as THREE.MeshStandardMaterial).opacity = canopyAlpha;
    (this.foliageMesh.material as THREE.MeshStandardMaterial).opacity = canopyAlpha * 0.95;
    (this.fallingMesh.material as THREE.MeshStandardMaterial).opacity = Math.max(0, 1 - op * 1.15) * 0.92;
    this.bokehMat.uniforms.uOpacity.value = Math.max(0, 1 - op * 1.1) * 0.72;
    this.bokehMat.uniforms.uTime.value = t;

    const goldenAngle = 2.399963229728653;
    const leavesPerRose = this.profile.isMobile ? 3 : 4;
    let petalIdx = 0;
    let leafIdx = 0;

    for (let r = 0; r < this.roses.length; r++) {
      const rose = this.roses[r];
      const centerDelay = Math.min(0.32, rose.radialDist * 0.022);
      const localOp = Math.max(0, Math.min(1, (op - centerDelay * 0.55) / (1 - centerDelay * 0.55)));
      const partEase = localOp * localOp * (3 - 2 * localOp);

      const breezeX = Math.sin(t * rose.swaySpeed + rose.swayPhase) * 0.14;
      const breezeY = Math.cos(t * rose.swaySpeed * 0.8 + rose.swayPhase) * 0.11;

      const pushMag = partEase * (11.5 + (rose.radialDist < 1.5 ? 6.0 : rose.radialDist * 0.75));
      const rx = rose.baseX + breezeX + rose.pushX * pushMag;
      const ry = rose.baseY + breezeY + rose.pushY * pushMag;
      const rz = rose.baseZ + rose.pushZ * pushMag;

      const tiltX = Math.sin(t * rose.swaySpeed * 0.7 + rose.swayPhase) * 0.09 + Math.sin(rose.radialAngle) * partEase * 0.45;
      const tiltY = Math.cos(t * rose.swaySpeed * 0.6 + rose.swayPhase) * 0.09 - Math.cos(rose.radialAngle) * partEase * 0.45;
      const spinZ = rose.spinOffset + Math.sin(t * 0.25 + rose.swayPhase) * 0.06 + partEase * 0.85;

      const roseScale = rose.scale * (1 + partEase * 0.28);

      _euler.set(tiltX, tiltY, spinZ);
      _swayQuat.setFromEuler(_euler);
      _dummy.position.set(rx, ry, rz);
      _dummy.quaternion.copy(rose.baseQuat).multiply(_swayQuat);
      _dummy.scale.setScalar(roseScale);
      _dummy.updateMatrix();
      _roseMatrix.copy(_dummy.matrix);

      for (let l = 0; l < leavesPerRose; l++) {
        const la = (l / leavesPerRose) * Math.PI * 2 + rose.spinOffset;
        _petalObj.position.set(Math.cos(la) * 0.32, Math.sin(la) * 0.32, -0.35);
        _petalObj.rotation.set(0.32, 0, la - Math.PI / 2);
        _petalObj.scale.set(0.85, 0.95, 0.85);
        _petalObj.updateMatrix();
        _finalMatrix.multiplyMatrices(_roseMatrix, _petalObj.matrix);
        this.foliageMesh.setMatrixAt(leafIdx++, _finalMatrix);
      }

      for (let p = 0; p < this.petalsPerRose; p++) {
        const frac = p / (this.petalsPerRose - 1);
        const theta = p * goldenAngle;

        const bloomBreath = Math.sin(t * 0.85 + rose.swayPhase + frac * 1.4) * 0.03;
        const openAngle = 0.22 + Math.pow(frac, 0.82) * 1.18 + partEase * (0.28 + frac * 0.25) + bloomBreath;
        const radialOffset = 0.04 + Math.pow(frac, 1.08) * 0.34;
        const zOffset = -frac * 0.16;
        const pScale = 0.34 + frac * 0.74;

        _petalObj.position.set(
          Math.cos(theta) * radialOffset,
          Math.sin(theta) * radialOffset,
          zOffset,
        );
        _petalObj.rotation.set(0, 0, theta - Math.PI / 2);
        _petalObj.rotateX(openAngle);
        _petalObj.scale.set(pScale * 0.95, pScale, pScale);
        _petalObj.updateMatrix();

        _finalMatrix.multiplyMatrices(_roseMatrix, _petalObj.matrix);
        this.petalMesh.setMatrixAt(petalIdx++, _finalMatrix);
      }
    }
    this.petalMesh.instanceMatrix.needsUpdate = true;
    this.foliageMesh.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < this.fallingPetalCount; i++) {
      const fp = this.fallingPetals[i];
      const windSwirl = Math.sin(t * 1.1 + fp.swayPhase) * 0.55;
      fp.x += (fp.vx + windSwirl) * dt;
      fp.y += fp.vy * dt;
      fp.z += (fp.vz + op * 4.5) * dt;

      if (op > 0.01) {
        const ang = Math.atan2(fp.y, fp.x);
        fp.x += Math.cos(ang) * op * 3.8 * dt;
        fp.y += Math.sin(ang) * op * 3.8 * dt;
      }

      fp.rx += fp.vrx * dt;
      fp.ry += fp.vry * dt;
      fp.rz += fp.vrz * dt;

      if (!this.isOpening) {
        if (fp.y < -9.5) {
          fp.y = 9.5;
          fp.x = (Math.random() - 0.5) * 24;
          fp.z = (Math.random() - 0.5) * 22;
        }
        if (fp.x > 13) fp.x = -13;
        if (fp.x < -13) fp.x = 13;
      }

      _dummy.position.set(fp.x, fp.y, fp.z);
      _dummy.rotation.set(fp.rx, fp.ry, fp.rz);
      _dummy.scale.setScalar(fp.scale);
      _dummy.updateMatrix();
      this.fallingMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.fallingMesh.instanceMatrix.needsUpdate = true;
  }

  private tick = (): void => {
    if (this.disposed) return;

    if (!document.hidden) {
      const now = performance.now();
      const dt = Math.min(0.05, (now - this.lastTime) / 1000);
      this.lastTime = now;
      this.elapsed += dt;

      this.updateInstances(dt);
      this.renderer.render(this.scene, this.camera);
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

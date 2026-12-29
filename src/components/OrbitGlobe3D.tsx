import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { ArrowCounterClockwise, Compass, Crosshair, Tag, VideoCamera } from '@phosphor-icons/react';
import type {
  ConjunctionEvent,
  ManeuverCandidate,
  OrbitalObject,
  ReferenceFrame,
  Vec3,
} from '../types/orbital';
import { GROUND_STATIONS } from '../data/groundStations';
import { DEG2RAD, EARTH_RADIUS_KM } from '../engine/constants';
import { buildRtnBasis } from '../engine/frameMath';
import {
  eciToGeodeticPoint,
  getGmstRad,
  getSunDirection,
  propagateSgp4,
  sampleOrbitTrack,
  samplePostBurnTrack,
} from '../engine/propagator';
import { riskColorHex } from './ui/format';

interface HoverInfo {
  x: number;
  y: number;
  object: OrbitalObject;
  altKm: number;
  velKmS: number;
  latDeg: number;
  lonDeg: number;
}

interface ProjectedLabel {
  id: 'primary' | 'secondary' | 'tca' | 'burn';
  x: number;
  y: number;
  text: string;
  sub?: string;
  color: string;
}

interface OrbitGlobe3DProps {
  catalog: OrbitalObject[];
  simTimeMs: number;
  simTimeRef: React.MutableRefObject<number>;
  referenceFrame: ReferenceFrame;
  selectedConjunction: ConjunctionEvent | null;
  selectedObjectId: string | null;
  stagedManeuver: ManeuverCandidate | null;
  showAllOrbits: boolean;
  showCovariance: boolean;
  showTerminator: boolean;
  showClouds: boolean;
  showGroundStations: boolean;
  focusTrigger?: number;
  resetTrigger?: number;
  followTrigger?: number;
  ambientMode?: boolean;
  leftPanelOpen?: boolean;
  rightPanelOpen?: boolean;
  onSelectObject: (id: string) => void;
}

function eciToScene(v: Vec3, scale = 1 / EARTH_RADIUS_KM): THREE.Vector3 {
  return new THREE.Vector3(v.x * scale, v.z * scale, -v.y * scale);
}

function applyFrameToVec(v: Vec3, gmst: number, frame: ReferenceFrame): THREE.Vector3 {
  if (frame === 'ECI') return eciToScene(v);
  const c = Math.cos(-gmst);
  const s = Math.sin(-gmst);
  return eciToScene({ x: c * v.x - s * v.y, y: s * v.x + c * v.y, z: v.z });
}

function latLonToScene(latDeg: number, lonDeg: number, radius = 1.003): THREE.Vector3 {
  const phi = (90 - latDeg) * DEG2RAD;
  const theta = (lonDeg + 180) * DEG2RAD;
  return new THREE.Vector3(
    -radius * Math.sin(phi) * Math.cos(theta),
    radius * Math.cos(phi),
    radius * Math.sin(phi) * Math.sin(theta)
  );
}

function buildGradientOrbitLine(points: THREE.Vector3[], hexColor: string, maxOpacity = 0.94): THREE.Line {
  const geo = new THREE.BufferGeometry().setFromPoints(points);
  const base = new THREE.Color(hexColor);
  const colors = new Float32Array(points.length * 3);
  const n = Math.max(1, points.length - 1);
  for (let i = 0; i < points.length; i++) {
    const t = i / n;
    const fade = 0.2 + 0.8 * Math.pow(Math.sin(t * Math.PI), 0.72);
    colors[i * 3] = base.r * fade;
    colors[i * 3 + 1] = base.g * fade;
    colors[i * 3 + 2] = base.b * fade;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return new THREE.Line(
    geo,
    new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: maxOpacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
}

function createSolarGlowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  g.addColorStop(0.0, 'rgba(255, 252, 240, 1.0)');
  g.addColorStop(0.09, 'rgba(255, 240, 204, 0.92)');
  g.addColorStop(0.24, 'rgba(255, 224, 172, 0.26)');
  g.addColorStop(0.55, 'rgba(130, 175, 255, 0.05)');
  g.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createSatelliteModel(accentHex: string): THREE.Group {
  const group = new THREE.Group();
  const busMat = new THREE.MeshStandardMaterial({ color: 0xe2e5ec, metalness: 0.78, roughness: 0.26 });
  const foilMat = new THREE.MeshStandardMaterial({ color: 0xd9af60, metalness: 0.85, roughness: 0.32 });
  const panelMat = new THREE.MeshStandardMaterial({
    color: 0x16335b,
    metalness: 0.52,
    roughness: 0.24,
    emissive: new THREE.Color(accentHex),
    emissiveIntensity: 0.2,
  });

  group.add(new THREE.Mesh(new THREE.BoxGeometry(0.017, 0.014, 0.023), busMat));
  const cap = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.005, 0.015), foilMat);
  cap.position.y = 0.009;
  group.add(cap);

  const wingGeo = new THREE.BoxGeometry(0.048, 0.002, 0.014);
  const lw = new THREE.Mesh(wingGeo, panelMat);
  lw.position.x = -0.034;
  group.add(lw);
  const rw = new THREE.Mesh(wingGeo, panelMat);
  rw.position.x = 0.034;
  group.add(rw);

  const dish = new THREE.Mesh(new THREE.ConeGeometry(0.0065, 0.007, 12), busMat);
  dish.position.set(0, -0.011, 0);
  group.add(dish);

  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= 36; i++) {
    const a = (i / 36) * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.cos(a) * 0.046, Math.sin(a) * 0.046, 0));
  }
  const ring = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(pts),
    new THREE.LineBasicMaterial({ color: accentHex, transparent: true, opacity: 0.85 })
  );
  ring.name = 'billboard-ring';
  group.add(ring);
  return group;
}

function createDebrisModel(accentHex: string): THREE.Group {
  const group = new THREE.Group();
  const shard = new THREE.Mesh(
    new THREE.DodecahedronGeometry(0.013, 0),
    new THREE.MeshStandardMaterial({
      color: 0xb1b5bd,
      metalness: 0.62,
      roughness: 0.5,
      emissive: new THREE.Color(accentHex),
      emissiveIntensity: 0.35,
    })
  );
  shard.scale.set(1.3, 0.78, 0.92);
  group.add(shard);

  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= 28; i++) {
    const a = (i / 28) * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.cos(a) * 0.034, Math.sin(a) * 0.034, 0));
  }
  const ring = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(pts),
    new THREE.LineBasicMaterial({ color: accentHex, transparent: true, opacity: 0.82 })
  );
  ring.name = 'billboard-ring';
  group.add(ring);
  return group;
}

export function OrbitGlobe3D({
  catalog,
  simTimeMs,
  simTimeRef,
  referenceFrame,
  selectedConjunction,
  selectedObjectId,
  stagedManeuver,
  showAllOrbits,
  showCovariance,
  showTerminator,
  showClouds,
  showGroundStations,
  focusTrigger = 0,
  resetTrigger = 0,
  followTrigger = 0,
  ambientMode = false,
  leftPanelOpen = true,
  rightPanelOpen = true,
  onSelectObject,
}: OrbitGlobe3DProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [hoverInfo, setHoverInfo] = useState<HoverInfo | null>(null);
  const [labels, setLabels] = useState<ProjectedLabel[]>([]);
  const [showLabels, setShowLabels] = useState(true);
  const [followMode, setFollowMode] = useState(false);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [texturesReady, setTexturesReady] = useState(false);

  const stateRef = useRef({
    catalog,
    referenceFrame,
    selectedConjunction,
    selectedObjectId,
    stagedManeuver,
    showAllOrbits,
    showCovariance,
    showTerminator,
    showClouds,
    showGroundStations,
    showLabels,
    followMode,
    ambientMode,
    leftPanelOpen,
    rightPanelOpen,
    onSelectObject,
  });
  stateRef.current = {
    catalog,
    referenceFrame,
    selectedConjunction,
    selectedObjectId,
    stagedManeuver,
    showAllOrbits,
    showCovariance,
    showTerminator,
    showClouds,
    showGroundStations,
    showLabels,
    followMode,
    ambientMode,
    leftPanelOpen,
    rightPanelOpen,
    onSelectObject,
  };

  const focusTargetRef = useRef<{ pos: THREE.Vector3; look: THREE.Vector3 } | null>(null);
  const rebuildOverlaysRef = useRef<(() => void) | null>(null);

  const computeHeroCamera = () => {
    const gmst = getGmstRad(simTimeRef.current);
    const sun = getSunDirection(simTimeRef.current);
    const sunVec = applyFrameToVec(sun.eciUnit, gmst, stateRef.current.referenceFrame).normalize();
    const side = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), sunVec).normalize();
    const camDir = sunVec
      .clone()
      .multiplyScalar(0.96)
      .add(side.clone().multiplyScalar(0.56))
      .add(new THREE.Vector3(0, 0.28, 0))
      .normalize();
    const el = containerRef.current;
    const aspect = el && el.clientHeight > 0 ? el.clientWidth / el.clientHeight : 1.6;
    // Pull back slightly further in ambient hero mode so the full circular limb stays clear of nav and hero copy
    const dist = aspect < 1
      ? Math.min(6.6, 3.55 / Math.max(0.5, aspect))
      : stateRef.current.ambientMode
        ? 3.45
        : 2.98;
    return { pos: camDir.multiplyScalar(dist), look: new THREE.Vector3(0, 0, 0) };
  };

  const handleFocusPair = () => {
    setFollowMode(false);
    const conj = stateRef.current.selectedConjunction;
    if (!conj) return;
    const gmst = getGmstRad(simTimeRef.current);
    const p1 = applyFrameToVec(conj.primaryPosEci, gmst, stateRef.current.referenceFrame);
    const dir = p1.clone().normalize();
    const tangent = new THREE.Vector3(0, 1, 0).cross(dir).normalize();
    focusTargetRef.current = {
      pos: p1.clone().add(dir.clone().multiplyScalar(0.62)).add(tangent.clone().multiplyScalar(0.45)),
      look: p1.clone().multiplyScalar(0.84),
    };
  };

  const handleResetView = () => {
    setFollowMode(false);
    focusTargetRef.current = computeHeroCamera();
  };

  const handlePolarView = () => {
    setFollowMode(false);
    focusTargetRef.current = {
      pos: new THREE.Vector3(0.08, 3.35, 0.32),
      look: new THREE.Vector3(0, 0, 0),
    };
  };

  const handleToggleFollow = () => {
    setFollowMode((prev) => {
      const next = !prev;
      if (next) focusTargetRef.current = null;
      return next;
    });
  };

  useEffect(() => {
    if (focusTrigger > 0) handleFocusPair();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusTrigger]);
  useEffect(() => {
    if (resetTrigger > 0) handleResetView();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetTrigger]);
  useEffect(() => {
    if (followTrigger > 0) handleToggleFollow();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [followTrigger]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        powerPreference: 'high-performance',
        alpha: false,
      });
    } catch {
      setWebglError('WebGL is unavailable. Switch to 2D view.');
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(container.clientWidth || 1280, container.clientHeight || 800);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.16;
    renderer.setClearColor(0x000000, 1);
    container.appendChild(renderer.domElement);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglError('WebGL graphics context was interrupted. Switch to 2D view or reload.');
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(
      38,
      (container.clientWidth || 1280) / Math.max(1, container.clientHeight || 800),
      0.03,
      95
    );
    camera.position.copy(computeHeroCamera().pos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.055;
    controls.enablePan = false;
    controls.minDistance = 1.2;
    controls.maxDistance = 7.8;
    controls.rotateSpeed = 0.56;
    controls.zoomSpeed = 0.85;
    controls.addEventListener('start', () => {
      focusTargetRef.current = null;
      if (stateRef.current.followMode) setFollowMode(false);
    });

    const sunLight = new THREE.DirectionalLight(0xfffaf0, 2.8);
    scene.add(sunLight);
    scene.add(new THREE.HemisphereLight(0x6ea0dd, 0x050608, 0.55));

    // Distant solar disc sprite along true solar vector
    const sunTex = createSolarGlowTexture();
    const sunSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: sunTex,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    sunSprite.scale.set(4.6, 4.6, 1);
    scene.add(sunSprite);

    const loader = new THREE.TextureLoader();
    const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    let loaded = 0;
    const onLoad = () => {
      loaded++;
      if (loaded >= 3) setTexturesReady(true);
    };
    const loadTex = (url: string, isColor: boolean) => {
      const t = loader.load(url, onLoad);
      t.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.anisotropy = maxAniso;
      t.wrapS = THREE.RepeatWrapping;
      t.wrapT = THREE.ClampToEdgeWrapping;
      return t;
    };

    const dayTex = loadTex('/textures/earth_day_4k.jpg', true);
    const nightTex = loadTex('/textures/earth_night_4k.jpg', true);
    const specTex = loadTex('/textures/earth_specular_2k.jpg', false);
    const normalTex = loadTex('/textures/earth_normal_2k.jpg', false);
    const cloudTex = loadTex('/textures/earth_clouds_4k.jpg', false);
    const moonTex = loadTex('/textures/moon_1k.jpg', true);

    // Textured lunar sphere with real maria & crater relief (lit by true Sun direction)
    const moonGeo = new THREE.SphereGeometry(0.145, 40, 32);
    const moonMat = new THREE.MeshStandardMaterial({
      map: moonTex,
      bumpMap: moonTex,
      bumpScale: 0.016,
      color: 0xd0d0ce,
      roughness: 0.96,
      metalness: 0.0,
    });
    const moonMesh = new THREE.Mesh(moonGeo, moonMat);
    scene.add(moonMesh);

    // Multi-temperature deep-space starfield with tilted Milky Way band
    const starCount = 3000;
    const starPos = new Float32Array(starCount * 3);
    const starCol = new Float32Array(starCount * 3);
    let seed = 7319;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const palette = [
      new THREE.Color('#bfd7ff'),
      new THREE.Color('#f7f8fc'),
      new THREE.Color('#e6ebf5'),
      new THREE.Color('#ffe5c4'),
    ];
    for (let i = 0; i < starCount; i++) {
      const r = 24 + rand() * 34;
      const inBand = i < starCount * 0.34;
      const u = inBand ? (rand() + rand() - 1) * 0.2 : rand() * 2 - 1;
      const th = rand() * Math.PI * 2;
      const s = Math.sqrt(Math.max(0, 1 - u * u));
      let x = r * s * Math.cos(th);
      let y = r * u;
      let z = r * s * Math.sin(th);
      if (inBand) {
        const tilt = 0.56;
        const ny = y * Math.cos(tilt) - z * Math.sin(tilt);
        const nz = y * Math.sin(tilt) + z * Math.cos(tilt);
        y = ny;
        z = nz;
      }
      starPos[i * 3] = x;
      starPos[i * 3 + 1] = y;
      starPos[i * 3 + 2] = z;
      const c = palette[Math.floor(rand() * palette.length)];
      const mag = inBand ? 0.24 + rand() * 0.42 : 0.26 + rand() * 0.68;
      starCol[i * 3] = c.r * mag;
      starCol[i * 3 + 1] = c.g * mag;
      starCol[i * 3 + 2] = c.b * mag;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    starGeo.setAttribute('color', new THREE.BufferAttribute(starCol, 3));
    const starMat = new THREE.PointsMaterial({
      size: 0.088,
      vertexColors: true,
      transparent: true,
      opacity: 0.88,
      sizeAttenuation: true,
      depthWrite: false,
    });
    scene.add(new THREE.Points(starGeo, starMat));

    const earthGroup = new THREE.Group();
    scene.add(earthGroup);

    // Film-grade photorealistic 4K Earth shader:
    // cloud drop shadows, Schlick Fresnel ocean sun glint, normal-mapped terrain relief,
    // twilight ozone/Rayleigh band, thresholded golden Black Marble lights, Earthshine & airglow
    const earthGeo = new THREE.SphereGeometry(1, 128, 96);
    const earthMat = new THREE.ShaderMaterial({
      uniforms: {
        uDayMap: { value: dayTex },
        uNightMap: { value: nightTex },
        uSpecMap: { value: specTex },
        uNormalMap: { value: normalTex },
        uCloudMap: { value: cloudTex },
        uCloudOffset: { value: 0.0 },
        uShowClouds: { value: 1.0 },
        uSunDir: { value: new THREE.Vector3(1, 0.2, 0.4).normalize() },
        uUseTerminator: { value: 1.0 },
      },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;
        void main() {
          vUv = uv;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vWorldNormal = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform sampler2D uDayMap;
        uniform sampler2D uNightMap;
        uniform sampler2D uSpecMap;
        uniform sampler2D uNormalMap;
        uniform sampler2D uCloudMap;
        uniform float uCloudOffset;
        uniform float uShowClouds;
        uniform vec3 uSunDir;
        uniform float uUseTerminator;
        varying vec2 vUv;
        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;

        void main() {
          vec3 N = normalize(vWorldNormal);
          vec3 L = normalize(uSunDir);
          vec3 V = normalize(cameraPosition - vWorldPos);

          // Surface tangent frame for terrain relief and directional cloud shadows
          vec3 up = abs(N.y) < 0.99 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
          vec3 T = normalize(cross(up, N));
          vec3 B = normalize(cross(N, T));

          vec3 bump = texture2D(uNormalMap, vUv).rgb * 2.0 - 1.0;
          float specMask = smoothstep(0.18, 0.85, texture2D(uSpecMap, vUv).r);
          float reliefScale = mix(0.42, 0.02, specMask);
          vec3 Nb = normalize(N + (T * bump.x + B * bump.y) * reliefScale);

          vec3 dayRaw = texture2D(uDayMap, vUv).rgb;
          vec3 nightRaw = texture2D(uNightMap, vUv).rgb;

          // Subtle natural color grading: deepen sapphire oceans, keep continents lifelike
          float dayLuma = dot(dayRaw, vec3(0.299, 0.587, 0.114));
          vec3 oceanGraded = mix(dayRaw, dayRaw * vec3(0.86, 1.04, 1.24), specMask * 0.52);
          vec3 dayCol = mix(vec3(dayLuma), oceanGraded, 1.12);

          // Projected cloud drop-shadows drifting opposite solar vector
          float shadowShiftU = -dot(T, L) * 0.0038;
          float shadowShiftV = dot(B, L) * 0.0032;
          vec2 shadowUv = vec2(vUv.x - uCloudOffset + shadowShiftU, clamp(vUv.y + shadowShiftV, 0.001, 0.999));
          float cloudCover = texture2D(uCloudMap, shadowUv).r * uShowClouds;
          float cloudShadow = 1.0 - smoothstep(0.20, 0.88, cloudCover) * 0.44 * uUseTerminator;

          float rawNdl = dot(N, L);
          float litNdl = max(0.0, dot(Nb, L));
          // Slightly wrapped diffuse replicates atmospheric sky bounce across continents
          float wrappedDiffuse = pow(clamp((litNdl + 0.08) / 1.08, 0.0, 1.0), 0.92);
          float dayFactor = smoothstep(-0.12, 0.18, rawNdl);
          float dayMix = mix(1.0, dayFactor, uUseTerminator);

          vec3 dayShaded = dayCol * (0.14 + 1.32 * wrappedDiffuse) * cloudShadow;
          // Earthshine / deep slate ambient floor on night continents instead of crushed black
          vec3 earthshine = dayCol * mix(vec3(0.045, 0.058, 0.085), vec3(0.95), 1.0 - uUseTerminator);

          // Dual-lobe Schlick Fresnel oceanic sun glint
          vec3 H = normalize(L + V);
          float ndv = max(0.0, dot(N, V));
          float fresnelW = 0.04 + 0.96 * pow(1.0 - ndv, 5.0);
          float specCore = pow(max(0.0, dot(N, H)), 96.0);
          float specSheen = pow(max(0.0, dot(N, H)), 18.0) * 0.22;
          float oceanMask = specMask * smoothstep(-0.02, 0.25, rawNdl) * cloudShadow * uUseTerminator;
          vec3 glint = mix(vec3(0.76, 0.89, 1.0), vec3(1.0, 0.96, 0.88), specCore) * (specCore * 0.85 + specSheen) * (0.45 + fresnelW * 1.1) * oceanMask;

          // Subtle ISS twilight scattering: warm peach-amber cusp -> cobalt civil dusk
          float amberBand = exp(-pow((rawNdl + 0.005) * 20.0, 2.0)) * uUseTerminator;
          float indigoBand = exp(-pow((rawNdl + 0.075) * 14.0, 2.0)) * uUseTerminator;
          vec3 duskTint = vec3(0.86, 0.36, 0.14) * amberBand * (0.18 + 0.06 * specMask) + vec3(0.08, 0.28, 0.72) * indigoBand * 0.14;

          // Clean thresholded NASA/SSS Black Marble golden city lights (suppresses blue ocean floor haze)
          float nightMask = (1.0 - smoothstep(-0.14, 0.04, rawNdl)) * uUseTerminator;
          float nightLum = max(nightRaw.r, nightRaw.g * 0.88);
          float cityMask = smoothstep(0.08, 0.36, nightLum);
          vec3 cityLights = pow(nightRaw, vec3(0.76)) * vec3(1.42, 0.98, 0.56) * cityMask * nightMask * 2.15;

          // Rayleigh sky scatter hugging sunlit limb + delicate 557.7 nm night airglow whisper
          float rimPow = pow(1.0 - ndv, 3.5);
          vec3 dayLimb = vec3(0.28, 0.64, 1.0) * rimPow * (0.08 + 0.62 * dayMix);
          float nightAirglow = pow(1.0 - ndv, 5.2) * (1.0 - dayMix) * uUseTerminator;
          vec3 airglowCol = vec3(0.18, 0.52, 0.42) * nightAirglow * 0.14;

          // Subtle solar occlusion dimming when looking directly from shadow side
          vec3 finalCol = mix(earthshine, dayShaded, dayMix) + glint + duskTint + cityLights + dayLimb + airglowCol;
          gl_FragColor = vec4(finalCol, 1.0);
        }
      `,
    });
    earthGroup.add(new THREE.Mesh(earthGeo, earthMat));

    // High-resolution 4K cloud deck with terminator forward scatter and city-light bounce
    const cloudGeo = new THREE.SphereGeometry(1.0075, 96, 64);
    const cloudMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uCloudMap: { value: cloudTex },
        uNightMap: { value: nightTex },
        uCloudOffset: { value: 0.0 },
        uSunDir: { value: new THREE.Vector3(1, 0.2, 0.4).normalize() },
        uUseTerminator: { value: 1.0 },
      },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;
        void main() {
          vUv = uv;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vWorldNormal = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform sampler2D uCloudMap;
        uniform sampler2D uNightMap;
        uniform float uCloudOffset;
        uniform vec3 uSunDir;
        uniform float uUseTerminator;
        varying vec2 vUv;
        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;
        void main() {
          vec3 N = normalize(vWorldNormal);
          vec3 L = normalize(uSunDir);
          vec3 V = normalize(cameraPosition - vWorldPos);

          float c = texture2D(uCloudMap, vUv).r;
          float alpha = smoothstep(0.16, 0.86, c) * 0.72;
          if (alpha < 0.005) discard;

          float ndl = dot(N, L);
          float day = smoothstep(-0.14, 0.24, ndl);
          // Slight limb brightening mimics multiple scattering inside cloud tops
          float ndv = max(0.0, dot(N, V));
          float scatter = pow(1.0 - ndv, 2.2) * 0.16 * day;
          float lit = mix(0.95, mix(0.04, 1.08, day) + scatter, uUseTerminator);

          // Warm golden-rose sunset grazing along twilight cloud decks
          float dusk = exp(-pow((ndl + 0.005) * 17.0, 2.0)) * uUseTerminator;
          vec3 baseCol = vec3(lit) + vec3(0.42, 0.19, 0.08) * dusk;

          // Subtle urban sodium glow bouncing into low cloud bases on the night side
          vec2 cityUv = vec2(vUv.x + uCloudOffset, vUv.y);
          vec3 citySample = texture2D(uNightMap, cityUv).rgb;
          float cityGlow = smoothstep(0.14, 0.48, max(citySample.r, citySample.g * 0.85));
          float nightMask = (1.0 - smoothstep(-0.16, 0.04, ndl)) * uUseTerminator;
          baseCol += vec3(0.95, 0.66, 0.34) * cityGlow * nightMask * 0.28;

          gl_FragColor = vec4(baseCol, alpha * mix(0.88, 1.0, day));
        }
      `,
    });
    const cloudMesh = new THREE.Mesh(cloudGeo, cloudMat);
    earthGroup.add(cloudMesh);

    // Dual-layer ISS atmospheric limb:
    // 1) Inner razor-crisp cyan-white Rayleigh horizon band
    const innerAtmoGeo = new THREE.SphereGeometry(1.022, 96, 64);
    const innerAtmoMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.BackSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uSunDir: { value: new THREE.Vector3(1, 0.2, 0.4).normalize() },
        uUseTerminator: { value: 1.0 },
      },
      vertexShader: `
        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vWorldNormal = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 uSunDir;
        uniform float uUseTerminator;
        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;
        void main() {
          vec3 N = normalize(vWorldNormal);
          vec3 V = normalize(cameraPosition - vWorldPos);
          float ndv = dot(N, -V);
          float rim = clamp(0.62 - ndv, 0.0, 1.0);
          float band = pow(rim, 4.8) * smoothstep(0.0, 0.14, rim);
          float sunDot = dot(N, normalize(uSunDir));
          float sunSide = smoothstep(-0.28, 0.38, sunDot);
          float cusp = exp(-pow((sunDot + 0.02) * 8.0, 2.0)) * uUseTerminator;
          float weight = mix(0.85, mix(0.08, 1.25, sunSide), uUseTerminator);
          vec3 baseBlue = mix(vec3(0.14, 0.42, 0.92), vec3(0.62, 0.87, 1.0), sunSide * 0.85);
          vec3 col = mix(baseBlue, vec3(0.95, 0.56, 0.32), cusp * 0.34);
          gl_FragColor = vec4(col, band * weight * 0.92);
        }
      `,
    });
    scene.add(new THREE.Mesh(innerAtmoGeo, innerAtmoMat));

    // 2) Wide soft outer cobalt exosphere melting smoothly to zero
    const atmoGeo = new THREE.SphereGeometry(1.115, 84, 56);
    const atmoMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.BackSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uSunDir: { value: new THREE.Vector3(1, 0.2, 0.4).normalize() },
        uUseTerminator: { value: 1.0 },
      },
      vertexShader: `
        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vWorldNormal = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 uSunDir;
        uniform float uUseTerminator;
        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;
        void main() {
          vec3 N = normalize(vWorldNormal);
          vec3 V = normalize(cameraPosition - vWorldPos);
          float rim = clamp(0.68 - dot(N, -V), 0.0, 1.0);
          float intensity = pow(rim, 4.2) * smoothstep(0.0, 0.22, rim);
          float sunSide = smoothstep(-0.36, 0.45, dot(N, normalize(uSunDir)));
          float weight = mix(0.7, mix(0.06, 0.95, sunSide), uUseTerminator);
          vec3 col = mix(vec3(0.08, 0.26, 0.72), vec3(0.32, 0.66, 1.0), sunSide * 0.75);
          gl_FragColor = vec4(col, intensity * weight * 0.56);
        }
      `,
    });
    scene.add(new THREE.Mesh(atmoGeo, atmoMat));

    // Ground stations
    const stationGroup = new THREE.Group();
    const stDotGeo = new THREE.SphereGeometry(0.0075, 10, 10);
    const stMats = {
      Radar: new THREE.MeshBasicMaterial({ color: 0x6cb4e8 }),
      Optical: new THREE.MeshBasicMaterial({ color: 0x42c5b1 }),
      Telemetry: new THREE.MeshBasicMaterial({ color: 0xdfa13d }),
    };
    for (const gs of GROUND_STATIONS) {
      const p = latLonToScene(gs.latDeg, gs.lonDeg, 1.004);
      const dot = new THREE.Mesh(stDotGeo, stMats[gs.sensorType]);
      dot.position.copy(p);
      stationGroup.add(dot);

      const n = p.clone().normalize();
      const t = new THREE.Vector3(0, 1, 0).cross(n).normalize();
      if (t.lengthSq() < 0.01) t.set(1, 0, 0);
      const b = n.clone().cross(t).normalize();
      const pts: THREE.Vector3[] = [];
      const angR = gs.footprintDeg * DEG2RAD;
      for (let i = 0; i <= 48; i++) {
        const th = (i / 48) * Math.PI * 2;
        pts.push(
          n.clone().multiplyScalar(Math.cos(angR))
            .add(t.clone().multiplyScalar(Math.sin(angR) * Math.cos(th)))
            .add(b.clone().multiplyScalar(Math.sin(angR) * Math.sin(th)))
            .multiplyScalar(1.003)
        );
      }
      stationGroup.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(pts),
          new THREE.LineBasicMaterial({ color: stMats[gs.sensorType].color, transparent: true, opacity: 0.24 })
        )
      );
    }
    earthGroup.add(stationGroup);

    // Instanced catalog objects
    const MAX_OBJECTS = 600;
    const objGeo = new THREE.SphereGeometry(1, 8, 8);
    const objMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const instancedObjects = new THREE.InstancedMesh(objGeo, objMat, MAX_OBJECTS);
    instancedObjects.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    instancedObjects.count = 0;
    scene.add(instancedObjects);

    const primaryModel = createSatelliteModel('#78bce6');
    const secondaryModel = createDebrisModel('#e55358');
    primaryModel.visible = false;
    secondaryModel.visible = false;
    scene.add(primaryModel);
    scene.add(secondaryModel);

    // Nadir drop-line
    const nadirGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
    const nadirLine = new THREE.Line(nadirGeo, new THREE.LineBasicMaterial({ color: 0x78bce6, transparent: true, opacity: 0.45 }));
    nadirLine.visible = false;
    scene.add(nadirLine);
    const nadirDot = new THREE.Mesh(new THREE.SphereGeometry(0.0085, 10, 10), new THREE.MeshBasicMaterial({ color: 0x78bce6 }));
    nadirDot.visible = false;
    scene.add(nadirDot);

    const overlayGroup = new THREE.Group();
    scene.add(overlayGroup);

    const clearOverlayGroup = () => {
      while (overlayGroup.children.length > 0) {
        const child = overlayGroup.children[0];
        overlayGroup.remove(child);
        child.traverse((node) => {
          if (node instanceof THREE.Mesh || node instanceof THREE.Line || node instanceof THREE.LineSegments) {
            node.geometry.dispose();
            (Array.isArray(node.material) ? node.material : [node.material]).forEach((m) => m.dispose());
          }
        });
      }
    };

    const rebuildOverlays = () => {
      clearOverlayGroup();
      const s = stateRef.current;
      const nowMs = simTimeRef.current;
      const gmst = getGmstRad(nowMs);
      const conj = s.selectedConjunction;
      const priObj = conj ? s.catalog.find((o) => o.id === conj.primaryId) : undefined;
      const secObj = conj ? s.catalog.find((o) => o.id === conj.secondaryId) : undefined;

      if (s.showAllOrbits) {
        const bgList = s.catalog.filter((o) => o.objectClass === 'station' || o.objectClass === 'active').slice(0, 20);
        for (const o of bgList) {
          if (o.id === priObj?.id || o.id === secObj?.id) continue;
          const pts = sampleOrbitTrack(o, nowMs, 72, 1.0).map((pt) => applyFrameToVec(pt.position, gmst, s.referenceFrame));
          if (pts.length < 4) continue;
          overlayGroup.add(
            new THREE.Line(
              new THREE.BufferGeometry().setFromPoints(pts),
              new THREE.LineBasicMaterial({ color: o.objectClass === 'station' ? 0x8cc6ec : 0xa0a5b1, transparent: true, opacity: o.objectClass === 'station' ? 0.22 : 0.075, depthWrite: false })
            )
          );
        }
      }

      if (s.selectedObjectId && s.selectedObjectId !== priObj?.id && s.selectedObjectId !== secObj?.id) {
        const sel = s.catalog.find((o) => o.id === s.selectedObjectId);
        if (sel) {
          const pts = sampleOrbitTrack(sel, nowMs, 110, 1.02).map((pt) => applyFrameToVec(pt.position, gmst, s.referenceFrame));
          if (pts.length >= 4) overlayGroup.add(buildGradientOrbitLine(pts, '#8cc6ec', 0.8));
        }
      }

      if (conj && priObj) {
        const priPts = sampleOrbitTrack(priObj, conj.tcaMs, 160, 1.04).map((pt) =>
          applyFrameToVec(pt.position, s.referenceFrame === 'ECEF' ? getGmstRad(pt.timeMs) : 0, s.referenceFrame)
        );
        if (priPts.length >= 4) overlayGroup.add(buildGradientOrbitLine(priPts, '#78bce6', 0.95));
      }
      if (conj && secObj) {
        const threatHex = s.stagedManeuver ? '#949494' : riskColorHex(conj.riskTier);
        const secPts = sampleOrbitTrack(secObj, conj.tcaMs, 160, 1.04).map((pt) =>
          applyFrameToVec(pt.position, s.referenceFrame === 'ECEF' ? getGmstRad(pt.timeMs) : 0, s.referenceFrame)
        );
        if (secPts.length >= 4) overlayGroup.add(buildGradientOrbitLine(secPts, threatHex, s.stagedManeuver ? 0.42 : 0.9));
      }

      if (conj) {
        const tcaGmst = s.referenceFrame === 'ECEF' ? getGmstRad(conj.tcaMs) : 0;
        const p1 = applyFrameToVec(conj.primaryPosEci, tcaGmst, s.referenceFrame);
        const p2 = applyFrameToVec(conj.secondaryPosEci, tcaGmst, s.referenceFrame);
        const mid = p1.clone().add(p2).multiplyScalar(0.5);
        const threatHex = s.stagedManeuver ? '#42c5b1' : riskColorHex(conj.riskTier);
        const threatColor = new THREE.Color(threatHex);

        const beacon = new THREE.Mesh(new THREE.OctahedronGeometry(0.017, 0), new THREE.MeshBasicMaterial({ color: threatColor }));
        beacon.position.copy(mid);
        overlayGroup.add(beacon);

        const haloPts: THREE.Vector3[] = [];
        for (let i = 0; i <= 48; i++) {
          const a = (i / 48) * Math.PI * 2;
          haloPts.push(new THREE.Vector3(Math.cos(a) * 0.044, Math.sin(a) * 0.044, 0));
        }
        const halo = new THREE.Line(new THREE.BufferGeometry().setFromPoints(haloPts), new THREE.LineBasicMaterial({ color: threatColor, transparent: true, opacity: 0.72 }));
        halo.position.copy(mid);
        halo.lookAt(mid.clone().multiplyScalar(2));
        overlayGroup.add(halo);

        if (s.showCovariance) {
          const basis = buildRtnBasis(conj.primaryPosEci, conj.primaryVelEci);
          const vb = 0.022;
          const rx = Math.min(0.095, Math.max(0.016, conj.combinedCovRTN.x * 3 * vb));
          const ry = Math.min(0.22, Math.max(0.026, conj.combinedCovRTN.y * 3 * vb));
          const rz = Math.min(0.095, Math.max(0.016, conj.combinedCovRTN.z * 3 * vb));
          const ellGeo = new THREE.SphereGeometry(1, 24, 16);
          const rVec = applyFrameToVec(basis.rHat, tcaGmst, s.referenceFrame).normalize();
          const tVec = applyFrameToVec(basis.tHat, tcaGmst, s.referenceFrame).normalize();
          const nVec = applyFrameToVec(basis.nHat, tcaGmst, s.referenceFrame).normalize();
          const quat = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(rVec, tVec, nVec));

          const fill = new THREE.Mesh(ellGeo, new THREE.MeshBasicMaterial({ color: threatColor, transparent: true, opacity: 0.14, depthWrite: false }));
          fill.position.copy(mid); fill.quaternion.copy(quat); fill.scale.set(rx, ry, rz);
          overlayGroup.add(fill);

          const wire = new THREE.Mesh(ellGeo.clone(), new THREE.MeshBasicMaterial({ color: threatColor, wireframe: true, transparent: true, opacity: 0.24, depthWrite: false }));
          wire.position.copy(mid); wire.quaternion.copy(quat); wire.scale.set(rx, ry, rz);
          overlayGroup.add(wire);
        }
      }

      // Post-burn dashed teal RK4+J2 orbit + 3D Δv impulse arrow!
      if (s.stagedManeuver && priObj) {
        const m = s.stagedManeuver;
        const durationMs = Math.max(priObj.elements.periodMin * 60_000 * 1.15, m.leadTimeMin * 60_000 + 40 * 60_000);
        const ghostPts = samplePostBurnTrack(m.burnPosEci, m.postBurnVelEci, m.burnTimeMs, durationMs, 130).map((pt) =>
          applyFrameToVec(pt.position, s.referenceFrame === 'ECEF' ? getGmstRad(pt.timeMs) : 0, s.referenceFrame)
        );
        if (ghostPts.length >= 4) {
          const line = new THREE.Line(
            new THREE.BufferGeometry().setFromPoints(ghostPts),
            new THREE.LineDashedMaterial({ color: 0x42c5b1, dashSize: 0.045, gapSize: 0.024, transparent: true, opacity: 0.96 })
          );
          line.computeLineDistances();
          overlayGroup.add(line);

          const burnGmst = s.referenceFrame === 'ECEF' ? getGmstRad(m.burnTimeMs) : 0;
          const bPos = applyFrameToVec(m.burnPosEci, burnGmst, s.referenceFrame);
          const bMarker = new THREE.Mesh(new THREE.OctahedronGeometry(0.02, 0), new THREE.MeshBasicMaterial({ color: 0x42c5b1 }));
          bMarker.position.copy(bPos);
          overlayGroup.add(bMarker);

          // Sculpted 3D Δv direction arrow
          const dvDir = applyFrameToVec(m.dvEciKmS, burnGmst, s.referenceFrame).normalize();
          const arrowEnd = bPos.clone().add(dvDir.clone().multiplyScalar(0.18));
          overlayGroup.add(
            new THREE.Line(
              new THREE.BufferGeometry().setFromPoints([bPos, arrowEnd]),
              new THREE.LineBasicMaterial({ color: 0x42c5b1 })
            )
          );
          const cone = new THREE.Mesh(new THREE.ConeGeometry(0.015, 0.04, 12), new THREE.MeshBasicMaterial({ color: 0x42c5b1 }));
          cone.position.copy(arrowEnd);
          cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dvDir);
          overlayGroup.add(cone);
        }
      }
    };

    rebuildOverlaysRef.current = rebuildOverlays;
    rebuildOverlays();

    // Pointer hover & click raycasting
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downPos = { x: 0, y: 0 };

    const handleMove = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObject(instancedObjects);
      if (hits.length > 0 && hits[0].instanceId !== undefined) {
        const obj = stateRef.current.catalog[hits[0].instanceId];
        if (obj) {
          const sv = propagateSgp4(obj, simTimeRef.current);
          if (sv) {
            const gd = eciToGeodeticPoint(sv.position, simTimeRef.current);
            setHoverInfo({
              x: e.clientX - rect.left,
              y: e.clientY - rect.top,
              object: obj,
              altKm: gd.altKm,
              velKmS: Math.hypot(sv.velocity.x, sv.velocity.y, sv.velocity.z),
              latDeg: gd.latDeg,
              lonDeg: gd.lonDeg,
            });
            renderer.domElement.style.cursor = 'pointer';
            return;
          }
        }
      }
      setHoverInfo(null);
      renderer.domElement.style.cursor = 'grab';
    };
    const handleDown = (e: PointerEvent) => {
      downPos = { x: e.clientX, y: e.clientY };
    };
    const handleUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y) > 5) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObject(instancedObjects);
      if (hits.length > 0 && hits[0].instanceId !== undefined) {
        const obj = stateRef.current.catalog[hits[0].instanceId];
        if (obj) stateRef.current.onSelectObject(obj.id);
      }
    };

    renderer.domElement.addEventListener('pointermove', handleMove);
    renderer.domElement.addEventListener('pointerdown', handleDown);
    renderer.domElement.addEventListener('pointerup', handleUp);
    renderer.domElement.addEventListener('pointerleave', () => setHoverInfo(null));

    const ro = new ResizeObserver(() => {
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w < 10 || h < 10) return;
      const prevAspect = camera.aspect;
      const nextAspect = w / h;
      camera.aspect = nextAspect;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      // Reframe cleanly when switching between landscape and portrait orientations
      if ((prevAspect >= 1 && nextAspect < 1) || (prevAspect < 1 && nextAspect >= 1)) {
        focusTargetRef.current = computeHeroCamera();
      }
    });
    ro.observe(container);

    const dummy = new THREE.Object3D();
    const tmpColor = new THREE.Color();
    const proj = new THREE.Vector3();
    const cStation = new THREE.Color('#80c4ef');
    const cActive = new THREE.Color('#e6e9ef');
    const cRocket = new THREE.Color('#dfa13d');
    const cDebris = new THREE.Color('#8d93a1');
    const cCrit = new THREE.Color('#e55358');

    let rafId = 0;
    const t0 = performance.now();
    let lastLabelSync = 0;
    let hadLabels = false;

    const projectScreen = (world: THREE.Vector3, w: number, h: number): { x: number; y: number; visible: boolean } => {
      proj.copy(world).project(camera);
      if (proj.z > 1 || proj.z < -1) return { x: 0, y: 0, visible: false };
      return {
        x: (proj.x * 0.5 + 0.5) * w,
        y: (-proj.y * 0.5 + 0.5) * h,
        visible: true,
      };
    };

    const animate = () => {
      rafId = requestAnimationFrame(animate);
      const nowPerf = performance.now();
      const elapsedSec = (nowPerf - t0) * 0.001;
      const s = stateRef.current;
      const nowMs = simTimeRef.current;
      const gmst = getGmstRad(nowMs);

      earthGroup.rotation.y = s.referenceFrame === 'ECI' ? gmst : 0;
      cloudMesh.visible = s.showClouds;
      const cloudRot = elapsedSec * 0.0028;
      cloudMesh.rotation.y = cloudRot;
      const cloudUvOffset = cloudRot / (Math.PI * 2);
      stationGroup.visible = s.showGroundStations;

      const sun = getSunDirection(nowMs);
      const sunVec = applyFrameToVec(sun.eciUnit, gmst, s.referenceFrame).normalize();
      sunLight.position.copy(sunVec).multiplyScalar(12);
      sunSprite.position.copy(sunVec).multiplyScalar(32);

      // Moon slowly orbiting (~27.3 day synodic offset from real epoch)
      const moonAngle = (nowMs / (27.32 * 86_400_000)) * Math.PI * 2 + 1.25;
      moonMesh.position.set(Math.cos(moonAngle) * 14, Math.sin(moonAngle * 0.5) * 2.1, Math.sin(moonAngle) * 14);

      earthMat.uniforms.uSunDir.value.copy(sunVec);
      earthMat.uniforms.uUseTerminator.value = s.showTerminator ? 1.0 : 0.0;
      earthMat.uniforms.uCloudOffset.value = cloudUvOffset;
      earthMat.uniforms.uShowClouds.value = s.showClouds ? 1.0 : 0.0;
      cloudMat.uniforms.uSunDir.value.copy(sunVec);
      cloudMat.uniforms.uUseTerminator.value = s.showTerminator ? 1.0 : 0.0;
      cloudMat.uniforms.uCloudOffset.value = cloudUvOffset;
      innerAtmoMat.uniforms.uSunDir.value.copy(sunVec);
      innerAtmoMat.uniforms.uUseTerminator.value = s.showTerminator ? 1.0 : 0.0;
      atmoMat.uniforms.uSunDir.value.copy(sunVec);
      atmoMat.uniforms.uUseTerminator.value = s.showTerminator ? 1.0 : 0.0;

      const count = Math.min(s.catalog.length, MAX_OBJECTS);
      instancedObjects.count = count;
      const conj = s.selectedConjunction;

      let priScenePos: THREE.Vector3 | null = null;
      let priSceneVel: THREE.Vector3 | null = null;
      let secScenePos: THREE.Vector3 | null = null;

      for (let i = 0; i < count; i++) {
        const obj = s.catalog[i];
        const sv = propagateSgp4(obj, nowMs);
        if (!sv) {
          dummy.position.set(100, 100, 100);
          dummy.scale.setScalar(0.0001);
          dummy.updateMatrix();
          instancedObjects.setMatrixAt(i, dummy.matrix);
          continue;
        }
        const pos = applyFrameToVec(sv.position, gmst, s.referenceFrame);
        const isPri = conj?.primaryId === obj.id;
        const isSec = conj?.secondaryId === obj.id;

        if (isPri) {
          priScenePos = pos;
          priSceneVel = applyFrameToVec(sv.velocity, gmst, s.referenceFrame).normalize();
          dummy.position.copy(pos); dummy.scale.setScalar(0.015); tmpColor.set('#78bce6');
        } else if (isSec) {
          secScenePos = pos;
          dummy.position.copy(pos); dummy.scale.setScalar(0.014); tmpColor.set(s.stagedManeuver ? '#42c5b1' : riskColorHex(conj.riskTier));
        } else if (s.selectedObjectId === obj.id) {
          dummy.position.copy(pos); dummy.scale.setScalar(0.015); tmpColor.set('#78bce6');
        } else if (obj.objectClass === 'station') {
          dummy.position.copy(pos); dummy.scale.setScalar(0.011); tmpColor.copy(cStation);
        } else if (obj.objectClass === 'active') {
          dummy.position.copy(pos); dummy.scale.setScalar(0.0078); tmpColor.copy(cActive);
        } else if (obj.objectClass === 'rocket-body') {
          dummy.position.copy(pos); dummy.scale.setScalar(0.0072); tmpColor.copy(cRocket);
        } else {
          dummy.position.copy(pos); dummy.scale.setScalar(obj.isSynthetic ? 0.0095 : 0.0052); tmpColor.copy(obj.isSynthetic ? cCrit : cDebris);
        }
        dummy.updateMatrix();
        instancedObjects.setMatrixAt(i, dummy.matrix);
        instancedObjects.setColorAt(i, tmpColor);
      }
      instancedObjects.instanceMatrix.needsUpdate = true;
      if (instancedObjects.instanceColor) instancedObjects.instanceColor.needsUpdate = true;

      if (priScenePos) {
        primaryModel.visible = true;
        primaryModel.position.copy(priScenePos);
        primaryModel.lookAt(0, 0, 0);
        const r = primaryModel.getObjectByName('billboard-ring');
        if (r) r.lookAt(camera.position);

        const surfacePt = priScenePos.clone().normalize().multiplyScalar(1.003);
        const pa = nadirGeo.getAttribute('position') as THREE.BufferAttribute;
        pa.setXYZ(0, priScenePos.x, priScenePos.y, priScenePos.z);
        pa.setXYZ(1, surfacePt.x, surfacePt.y, surfacePt.z);
        pa.needsUpdate = true;
        nadirLine.visible = true;
        nadirDot.position.copy(surfacePt);
        nadirDot.visible = true;

        // Smooth orbital chase camera mode
        if (s.followMode && priSceneVel) {
          const radial = priScenePos.clone().normalize();
          const chasePos = priScenePos
            .clone()
            .sub(priSceneVel.clone().multiplyScalar(0.42))
            .add(radial.clone().multiplyScalar(0.24));
          const lookAhead = priScenePos.clone().add(priSceneVel.clone().multiplyScalar(0.32));
          camera.position.lerp(chasePos, 0.08);
          controls.target.lerp(lookAhead, 0.1);
        }
      } else {
        primaryModel.visible = false;
        nadirLine.visible = false;
        nadirDot.visible = false;
      }

      if (secScenePos) {
        secondaryModel.visible = true;
        secondaryModel.position.copy(secScenePos);
        secondaryModel.rotation.set(elapsedSec * 0.45, elapsedSec * 0.72, 0);
        const r = secondaryModel.getObjectByName('billboard-ring');
        if (r) r.lookAt(camera.position);
      } else {
        secondaryModel.visible = false;
      }

      if (focusTargetRef.current) {
        camera.position.lerp(focusTargetRef.current.pos, 0.068);
        controls.target.lerp(focusTargetRef.current.look, 0.068);
        if (camera.position.distanceTo(focusTargetRef.current.pos) < 0.012) {
          focusTargetRef.current = null;
        }
      }

      // On the Get Started screen, gently auto-rotate & shift Earth slightly right
      const cw = container.clientWidth || 1280;
      const ch = container.clientHeight || 800;
      if (s.ambientMode) {
        const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        controls.autoRotate = !reduced;
        controls.autoRotateSpeed = 0.3;
        if (cw >= 1024) {
          camera.setViewOffset(cw, ch, -cw * 0.23, -ch * 0.015, cw, ch);
        } else {
          camera.clearViewOffset();
        }
      } else {
        controls.autoRotate = false;
        if (camera.view?.enabled) {
          camera.clearViewOffset();
        }
      }

      controls.update();
      renderer.render(scene, camera);

      // Throttled 2D projected floating label sync (~15fps), hiding labels tucked behind open side panels
      if (!s.ambientMode && s.showLabels && conj && nowPerf - lastLabelSync > 66) {
        lastLabelSync = nowPerf;
        const w = container.clientWidth;
        const h = container.clientHeight;
        const minX = w >= 1024 && s.leftPanelOpen ? 316 : 48;
        const maxX = w >= 1024 && s.rightPanelOpen ? w - 548 : w - 208;
        const inSafeZone = (p: { x: number; y: number; visible: boolean }) =>
          p.visible && p.x > minX && p.x < maxX && p.y > 76 && p.y < h - 78;
        const next: ProjectedLabel[] = [];
        if (priScenePos) {
          const p = projectScreen(priScenePos, w, h);
          if (inSafeZone(p)) {
            next.push({ id: 'primary', x: p.x, y: p.y, text: conj.primaryName, color: '#78bce6' });
          }
        }
        const tcaGmst = s.referenceFrame === 'ECEF' ? getGmstRad(conj.tcaMs) : 0;
        const tcaMid = applyFrameToVec(conj.primaryPosEci, tcaGmst, s.referenceFrame)
          .add(applyFrameToVec(conj.secondaryPosEci, tcaGmst, s.referenceFrame))
          .multiplyScalar(0.5);
        const tp = projectScreen(tcaMid, w, h);
        if (inSafeZone(tp)) {
          const miss = s.stagedManeuver ? s.stagedManeuver.newMissKm : conj.missDistanceKm;
          next.push({
            id: 'tca',
            x: tp.x,
            y: tp.y,
            text: s.stagedManeuver ? 'TCA cleared' : 'TCA',
            sub: `${miss.toFixed(2)} km`,
            color: s.stagedManeuver ? '#42c5b1' : riskColorHex(conj.riskTier),
          });
        }
        if (s.stagedManeuver) {
          const bg = s.referenceFrame === 'ECEF' ? getGmstRad(s.stagedManeuver.burnTimeMs) : 0;
          const bp = projectScreen(applyFrameToVec(s.stagedManeuver.burnPosEci, bg, s.referenceFrame), w, h);
          if (inSafeZone(bp)) {
            next.push({
              id: 'burn',
              x: bp.x,
              y: bp.y,
              text: 'Δv burn',
              sub: `${s.stagedManeuver.dvMagMps.toFixed(3)} m/s`,
              color: '#42c5b1',
            });
          }
        }
        hadLabels = next.length > 0;
        setLabels(next);
      } else if ((!s.showLabels || !conj || s.ambientMode) && hadLabels) {
        hadLabels = false;
        setLabels([]);
      }
    };
    animate();

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      controls.dispose();
      renderer.domElement.removeEventListener('pointermove', handleMove);
      renderer.domElement.removeEventListener('pointerdown', handleDown);
      renderer.domElement.removeEventListener('pointerup', handleUp);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      clearOverlayGroup();
      const disposeGroup = (group: THREE.Object3D) => {
        group.traverse((node) => {
          if (node instanceof THREE.Mesh || node instanceof THREE.Line) {
            node.geometry.dispose();
            (Array.isArray(node.material) ? node.material : [node.material]).forEach((m) => m.dispose());
          }
        });
      };
      disposeGroup(primaryModel);
      disposeGroup(secondaryModel);
      disposeGroup(stationGroup);
      [dayTex, nightTex, specTex, normalTex, cloudTex, moonTex, sunTex].forEach((t) => t.dispose());
      (sunSprite.material as THREE.SpriteMaterial).dispose();
      moonGeo.dispose(); moonMat.dispose();
      starGeo.dispose(); starMat.dispose();
      earthGeo.dispose(); earthMat.dispose();
      cloudGeo.dispose(); cloudMat.dispose();
      innerAtmoGeo.dispose(); innerAtmoMat.dispose();
      atmoGeo.dispose(); atmoMat.dispose();
      stDotGeo.dispose(); Object.values(stMats).forEach((m) => m.dispose());
      objGeo.dispose(); objMat.dispose();
      nadirGeo.dispose(); (nadirLine.material as THREE.Material).dispose();
      nadirDot.geometry.dispose(); (nadirDot.material as THREE.Material).dispose();
      renderer.dispose();
      if (container.contains(renderer.domElement)) container.removeChild(renderer.domElement);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    rebuildOverlaysRef.current?.();
  }, [catalog, referenceFrame, selectedConjunction, selectedObjectId, stagedManeuver, showAllOrbits, showCovariance, simTimeMs]);

  if (webglError) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-[#000000] p-6 body-6 text-[#a3a3a3]">
        {webglError}
      </div>
    );
  }

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#000000]">
      <div
        ref={containerRef}
        className={`h-full w-full transition-opacity duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] ${texturesReady ? 'opacity-100' : 'opacity-80'}`}
        aria-label="Interactive 3D Earth orbital view"
      />

      {/* Projected 3D labels */}
      {!ambientMode &&
        showLabels &&
        labels.map((lb) => (
          <div
            key={lb.id}
            className="pointer-events-none absolute z-10 -translate-y-1/2 pl-3"
            style={{ left: lb.x + 8, top: lb.y }}
          >
            <div className="flex items-center gap-2 whitespace-nowrap rounded-lg border border-white/12 bg-[#181818]/90 px-2 py-1 caption-4 text-[#f5f5f5] backdrop-blur-md">
              <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: lb.color }} aria-hidden="true" />
              <span>{lb.text}</span>
              {lb.sub && <span className="font-mono caption-5 text-[#a3a3a3] tabular-nums">{lb.sub}</span>}
            </div>
          </div>
        ))}

      {/* Refined camera pill bar (subtle liquid-rim highlight) */}
      {!ambientMode && (
      <div className="pointer-events-auto absolute top-[104px] left-1/2 z-10 flex -translate-x-1/2 items-center gap-1 rounded-xl liquid-pill p-1 lg:top-16">
        <button
          type="button"
          onClick={handleFocusPair}
          disabled={!selectedConjunction}
          className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-1.5 button-xsm text-[#f5f5f5] transition-colors duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-white/10 active:scale-[0.98] disabled:opacity-40"
          title="Focus on TCA pair (F)"
        >
          <Crosshair className="h-3.5 w-3.5 text-[#a3a3a3]" weight="regular" aria-hidden="true" />
          Focus
        </button>
        <button
          type="button"
          onClick={handleToggleFollow}
          disabled={!selectedConjunction}
          className={`inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-1.5 button-xsm transition-colors duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.98] disabled:opacity-40 ${
            followMode ? 'bg-[#272727] text-[#f5f5f5]' : 'text-[#a3a3a3] hover:bg-white/10 hover:text-[#f5f5f5]'
          }`}
          title="Orbital chase camera (V)"
        >
          <VideoCamera className="h-3.5 w-3.5" weight="regular" aria-hidden="true" />
          Follow
        </button>
        <button
          type="button"
          onClick={handlePolarView}
          className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-1.5 button-xsm text-[#a3a3a3] transition-colors duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-white/10 hover:text-[#f5f5f5] active:scale-[0.98]"
        >
          <Compass className="h-3.5 w-3.5" weight="regular" aria-hidden="true" />
          Polar
        </button>
        <button
          type="button"
          onClick={() =>
            setShowLabels((v) => {
              if (v) setLabels([]);
              return !v;
            })
          }
          className={`inline-flex cursor-pointer items-center rounded-lg p-1.5 transition-colors duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.98] ${
            showLabels ? 'bg-[#272727] text-[#f5f5f5]' : 'text-[#8a8a8a] hover:text-[#f5f5f5]'
          }`}
          aria-label="Toggle 3D labels"
          aria-pressed={showLabels}
          title="Toggle labels"
        >
          <Tag className="h-3.5 w-3.5" weight="regular" />
        </button>
        <button
          type="button"
          onClick={handleResetView}
          className="inline-flex cursor-pointer items-center rounded-lg p-1.5 text-[#a3a3a3] transition-colors duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-white/10 hover:text-[#f5f5f5] active:scale-[0.98]"
          aria-label="Reset camera"
          title="Reset camera (R)"
        >
          <ArrowCounterClockwise className="h-3.5 w-3.5" weight="regular" />
        </button>
      </div>
      )}

      {/* Hover telemetry card */}
      {!ambientMode && hoverInfo && (
        <div
          className="pointer-events-none absolute z-30 min-w-[208px] rounded-xl floating-panel p-3 caption-2"
          style={{
            left: Math.min(hoverInfo.x + 16, (containerRef.current?.clientWidth ?? 900) - 228),
            top: Math.max(64, hoverInfo.y - 12),
          }}
        >
          <div className="truncate title-5 text-[#f5f5f5]">{hoverInfo.object.name}</div>
          <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 font-mono caption-5 tabular-nums">
            <span className="text-[#8a8a8a]">NORAD</span>
            <span className="text-right text-[#d4d4d4]">{hoverInfo.object.noradId}</span>
            <span className="text-[#8a8a8a]">Altitude</span>
            <span className="text-right text-[#d4d4d4]">{hoverInfo.altKm.toFixed(1)} km</span>
            <span className="text-[#8a8a8a]">Velocity</span>
            <span className="text-right text-[#d4d4d4]">{hoverInfo.velKmS.toFixed(2)} km/s</span>
            <span className="text-[#8a8a8a]">Subpoint</span>
            <span className="text-right text-[#d4d4d4]">
              {hoverInfo.latDeg.toFixed(1)}°, {hoverInfo.lonDeg.toFixed(1)}°
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

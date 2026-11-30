import { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { ControlsModal, PauseModal, ResultsModal, type StageResultSnapshot } from './components/Modals';
import { PreStageScreen } from './components/PreStageScreen';
import { TelemetryHud, type HudLiveRefs, type MinimapData } from './components/TelemetryHud';
import { TitleScreen } from './components/TitleScreen';
import { AudioEngine } from './game/audioEngine';
import { CoDriverSystem } from './game/coDriver';
import {
  ParticleSystem,
  RallyCarVisual,
  buildTrackSceneObjects,
  configureStageAtmosphere,
  createRoadMicroBumpTexture,
  createStageAtmosphere,
  detectSoftwareGl,
  type TrackMeshBundle,
} from './game/rallyScene';
import {
  RALLY_CARS,
  STAGES,
  STARTING_CREDITS,
  SURFACES,
  calculateStageReward,
  formatStageTime,
  getDamageStatus,
  type CarSpec,
  type GameMode,
  type NoteStyle,
  type PlayMode,
  type TransmissionMode,
} from './game/stages';
import { RallyTrackData, type PaceNote } from './game/trackMath';
import { VehiclePhysics, type VehicleDamage, type VehicleInput, type VehicleSetup } from './game/vehiclePhysics';
import { WeatherVisor } from './game/weatherVisor';

// Pre-allocated scratch vectors for zero-GC render/camera loop
const _camFwd = new THREE.Vector3();
const _camUp = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _camTargetInertia = new THREE.Vector3();
const _camDesiredPos = new THREE.Vector3();
const _camLookPt = new THREE.Vector3();
const _camDir = new THREE.Vector3();
const _shakeVec = new THREE.Vector3();
const _wheelWorld = new THREE.Vector3();
const _sunPos = new THREE.Vector3();

const LS_CREDITS = 'ax_gravel_credits';
const LS_OWNED = 'ax_gravel_owned_cars';
const LS_SELECTED = 'ax_gravel_selected_car';

function loadStoredCredits(): number {
  try {
    const raw = window.localStorage.getItem(LS_CREDITS);
    if (raw !== null) {
      const n = Number(raw);
      if (Number.isFinite(n) && n >= 0) return Math.floor(n);
    }
  } catch {
    // ignore storage failures
  }
  return STARTING_CREDITS;
}

function loadStoredOwnedCars(): string[] {
  try {
    const raw = window.localStorage.getItem(LS_OWNED);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.filter((id): id is string => typeof id === 'string');
      }
    }
  } catch {
    // ignore storage failures
  }
  return ['rs200'];
}

function loadStoredSelectedCar(owned: string[]): string {
  try {
    const raw = window.localStorage.getItem(LS_SELECTED);
    if (raw && owned.includes(raw)) return raw;
  } catch {
    // ignore storage failures
  }
  return owned[0] || 'rs200';
}

interface EngineController {
  loadStage: (idx: number, menuPreview?: boolean) => void;
  launchStage: () => void;
  recoverCar: () => void;
  toggleMute: () => void;
  toggleTransmission: () => void;
  cycleQuality: () => void;
  cycleCamera: () => void;
  toggleWipers: () => void;
  setMode: (mode: GameMode) => void;
  setCarSpec: (spec: CarSpec) => void;
  updateSetup: (setup: VehicleSetup) => void;
  updateLeadTime: (val: number) => void;
  updateNoteStyle: (style: NoteStyle) => void;
  repairPart: (part: 'radiator' | 'steering' | 'tires' | 'suspension') => void;
  resetDamage: () => void;
  syncDamageSnapshot: () => VehicleDamage;
}

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const visorCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const sunGlareRef = useRef<HTMLDivElement | null>(null);
  const controllerRef = useRef<EngineController | null>(null);

  const initialOwned = useRef<string[]>(loadStoredOwnedCars());
  const [credits, setCredits] = useState<number>(() => loadStoredCredits());
  const [ownedCarIds, setOwnedCarIds] = useState<string[]>(() => initialOwned.current);
  const [selectedCarId, setSelectedCarId] = useState<string>(() => loadStoredSelectedCar(initialOwned.current));
  const [transmission, setTransmission] = useState<TransmissionMode>('auto');

  // React UI state (updated only on discrete events/transitions)
  const [mode, setMode] = useState<GameMode>('title');
  const [playMode, setPlayMode] = useState<PlayMode>('quick');
  const [selectedStageIdx, setSelectedStageIdx] = useState(0);
  const [champStageIdx, setChampStageIdx] = useState(0);
  const [repairBudgetMin, setRepairBudgetMin] = useState(30);
  const [inputType, setInputType] = useState<'KEYBOARD' | 'GAMEPAD'>('KEYBOARD');
  const [muted, setMuted] = useState(false);
  const [qualityIdx, setQualityIdx] = useState(1);
  const [camMode, setCamMode] = useState(0);
  const [wipersOn, setWipersOn] = useState(false);
  const [showControls, setShowControls] = useState(false);
  const [countdownText, setCountdownText] = useState<string | null>(null);
  const [paceNote, setPaceNote] = useState<{ note: PaceNote; text: string } | null>(null);
  const [minimap, setMinimap] = useState<MinimapData | null>(null);
  const [resultSnapshot, setResultSnapshot] = useState<StageResultSnapshot | null>(null);
  const [contextLost, setContextLost] = useState(false);

  const [setup, setSetup] = useState<VehicleSetup>({
    suspPct: 50,
    gearPct: 50,
    brakeBias: 62,
    compound: 'soft',
  });
  const [damageSnap, setDamageSnap] = useState<VehicleDamage>({
    radiator: 0,
    steering: 0,
    steeringPullDir: 1,
    tires: 0,
    puncturedWheel: -1,
    suspension: 0,
  });
  const [leadTime, setLeadTime] = useState(3.0);
  const [noteStyle, setNoteStyle] = useState<NoteStyle>('numerical');

  // Direct DOM refs for 60Hz telemetry
  const hudRefs: HudLiveRefs = {
    timerRef: useRef<HTMLDivElement | null>(null),
    pctRef: useRef<HTMLSpanElement | null>(null),
    progressFillRef: useRef<HTMLDivElement | null>(null),
    splitRef: useRef<HTMLDivElement | null>(null),
    gearRef: useRef<HTMLDivElement | null>(null),
    speedRef: useRef<HTMLDivElement | null>(null),
    surfaceTagRef: useRef<HTMLSpanElement | null>(null),
    boostRef: useRef<HTMLSpanElement | null>(null),
    tempValRef: useRef<HTMLSpanElement | null>(null),
    tempWarnRef: useRef<HTMLSpanElement | null>(null),
    rpmBarRef: useRef<HTMLDivElement | null>(null),
    throttleBarRef: useRef<HTMLDivElement | null>(null),
    brakeBarRef: useRef<HTMLDivElement | null>(null),
    handbrakeBarRef: useRef<HTMLDivElement | null>(null),
    clutchBarRef: useRef<HTMLDivElement | null>(null),
    steerThumbRef: useRef<HTMLDivElement | null>(null),
    dmgRadRef: useRef<SVGRectElement | null>(null),
    dmgSteerRef: useRef<SVGLineElement | null>(null),
    dmgTire1Ref: useRef<SVGRectElement | null>(null),
    dmgTire2Ref: useRef<SVGRectElement | null>(null),
    dmgSuspRef: useRef<SVGRectElement | null>(null),
    minimapCarRef: useRef<SVGGElement | null>(null),
  };

  // Mutable state ref read by the WebGL loop
  const stateRef = useRef({
    mode: 'title' as GameMode,
    playMode: 'quick' as PlayMode,
    selectedStageIdx: 0,
    champStageIdx: 0,
    camMode: 0,
    showControls: false,
    credits: STARTING_CREDITS,
    selectedCarId: 'rs200',
    transmission: 'auto' as TransmissionMode,
  });
  stateRef.current.mode = mode;
  stateRef.current.playMode = playMode;
  stateRef.current.selectedStageIdx = selectedStageIdx;
  stateRef.current.champStageIdx = champStageIdx;
  stateRef.current.camMode = camMode;
  stateRef.current.showControls = showControls;
  stateRef.current.credits = credits;
  stateRef.current.selectedCarId = selectedCarId;
  stateRef.current.transmission = transmission;

  // Sync document.body.dataset.state for testability & game shell state contract
  useEffect(() => {
    const mapped =
      mode === 'countdown' || mode === 'racing'
        ? 'playing'
        : mode === 'results'
          ? 'gameover'
          : mode;
    document.body.dataset.state = mapped;
    document.body.dataset.phase = mode;
  }, [mode]);

  useEffect(() => {
    const mount = canvasMountRef.current;
    const visorCanvas = visorCanvasRef.current;
    if (!mount || !visorCanvas) return;

    const isSoftwareGl = detectSoftwareGl();
    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.16;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    mount.appendChild(renderer.domElement);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const onContextRestored = () => {
      setContextLost(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(66, window.innerWidth / window.innerHeight, 0.2, 8500);

    const atmosphere = createStageAtmosphere();
    scene.add(atmosphere.group);

    // Mandatory Studio Environment Reflection (RoomEnvironment)
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmremGenerator.dispose();

    const ambientLight = new THREE.HemisphereLight(0xfff0dd, 0x3b4436, 1.15);
    scene.add(ambientLight);
    const fillLight = new THREE.DirectionalLight(0xc2d8f2, 0.92);
    fillLight.position.set(36, 28, 30);
    scene.add(fillLight);
    const sunLight = new THREE.DirectionalLight(0xfff0d4, 2.85);
    sunLight.castShadow = !isSoftwareGl;
    sunLight.shadow.mapSize.set(1024, 1024);
    sunLight.shadow.camera.near = 2;
    sunLight.shadow.camera.far = 160;
    sunLight.shadow.bias = -0.0005;
    sunLight.shadow.normalBias = 0.02;
    const d = 48;
    sunLight.shadow.camera.left = -d;
    sunLight.shadow.camera.right = d;
    sunLight.shadow.camera.top = d;
    sunLight.shadow.camera.bottom = -d;
    scene.add(sunLight);
    scene.add(sunLight.target);

    const maxAnisotropy = renderer.capabilities.getMaxAnisotropy();
    const bumpTex = createRoadMicroBumpTexture(maxAnisotropy);
    const audio = new AudioEngine();
    const coDriver = new CoDriverSystem(audio);
    const visor = new WeatherVisor(visorCanvas);
    visor.resize();

    const initialCarSpec = RALLY_CARS.find((c) => c.id === stateRef.current.selectedCarId) || RALLY_CARS[0];
    const particles = new ParticleSystem(scene);
    const carVisual = new RallyCarVisual(maxAnisotropy, initialCarSpec);
    scene.add(carVisual.root);
    const physics = new VehiclePhysics();
    physics.setCarSpec(initialCarSpec);
    physics.transmission = stateRef.current.transmission;

    let trackData: RallyTrackData | null = null;
    let trackBundle: TrackMeshBundle | null = null;
    let stageTime = 0;
    let countdownTimer = 0;
    let lastBeepStep = 3;
    let sectorSplits: [number | null, number | null] = [null, null];
    let splitHideTimer: number | null = null;
    let currentQuality = 1;

    const headInertia = new THREE.Vector3();
    const camPosSmooth = new THREE.Vector3(4.5, 2.2, 5.5);
    const camLookSmooth = new THREE.Vector3();
    const keys: Record<string, boolean> = {};
    let pendingShiftUp = false;
    let pendingShiftDown = false;
    let minimapTransform = { minX: 0, minZ: 0, scale: 1, padX: 16, padY: 16 };

    const syncCarVisual = () => {
      carVisual.root.position.set(physics.pos.x, physics.pos.y - 0.33, physics.pos.z);
      carVisual.root.quaternion.copy(physics.quat);
      for (let i = 0; i < 4; i++) {
        const wVis = carVisual.wheels[i];
        const ws = physics.wheelState[i];
        wVis.steerPivot.position.y = 0.35 + (ws.comp - 0.16) * 0.65;
        wVis.steerPivot.rotation.y = wVis.front ? physics.steerAngle : 0;
        wVis.spinGroup.rotation.x = -ws.spinAngle;
      }
      const st = STAGES[stateRef.current.selectedStageIdx];
      _sunPos.copy(physics.pos).addScaledVector(st.sunDir, 65);
      sunLight.position.copy(_sunPos);
      sunLight.target.position.copy(physics.pos);
    };

    const loadStage = (stageIdx: number, menuPreview = false) => {
      stateRef.current.selectedStageIdx = stageIdx;
      setSelectedStageIdx(stageIdx);
      const st = STAGES[stageIdx];
      if (trackBundle) {
        scene.remove(trackBundle.group);
        trackBundle.dispose();
        trackBundle = null;
      }
      trackData = new RallyTrackData(st);
      coDriver.generateFromTrack(trackData);
      trackBundle = buildTrackSceneObjects(trackData, coDriver.notes, bumpTex, maxAnisotropy);
      scene.add(trackBundle.group);

      // Build 200x200 SVG GPS minimap path
      let minX = Infinity;
      let maxX = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      for (let i = 0; i < trackData.samples.length; i += 6) {
        const p = trackData.samples[i].pos;
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.z < minZ) minZ = p.z;
        if (p.z > maxZ) maxZ = p.z;
      }
      const spanX = Math.max(10, maxX - minX);
      const spanZ = Math.max(10, maxZ - minZ);
      const pad = 20;
      const boxSize = 200 - pad * 2;
      const scale = boxSize / Math.max(spanX, spanZ);
      const padX = (200 - spanX * scale) * 0.5;
      const padY = (200 - spanZ * scale) * 0.5;
      minimapTransform = { minX, minZ, scale, padX, padY };
      const toMapPt = (wx: number, wz: number) => ({
        x: padX + (wx - minX) * scale,
        y: padY + (wz - minZ) * scale,
      });
      const cmds: string[] = [];
      for (let i = 0; i < trackData.samples.length; i += 8) {
        const pt = toMapPt(trackData.samples[i].pos.x, trackData.samples[i].pos.z);
        cmds.push(`${i === 0 ? 'M' : 'L'}${pt.x.toFixed(1)},${pt.y.toFixed(1)}`);
      }
      const lastSmp = trackData.samples[trackData.samples.length - 1];
      const finPt = toMapPt(lastSmp.pos.x, lastSmp.pos.z);
      cmds.push(`L${finPt.x.toFixed(1)},${finPt.y.toFixed(1)}`);
      const startPt = toMapPt(trackData.samples[2].pos.x, trackData.samples[2].pos.z);
      setMinimap({
        pathD: cmds.join(' '),
        startPt,
        finishPt: finPt,
      });

      configureStageAtmosphere(atmosphere, st);
      scene.background = new THREE.Color(st.fogColor);
      scene.fog = new THREE.FogExp2(st.fogColor, st.fogDensity);
      ambientLight.intensity = st.id === 2 ? 0.88 : st.id === 1 ? 0.96 : 1.15;
      fillLight.intensity = st.id === 2 ? 0.65 : st.id === 1 ? 0.72 : 0.85;
      sunLight.intensity = st.id === 2 ? 1.45 : st.id === 1 ? 1.85 : 2.95;
      carVisual.spot.intensity = st.id === 2 ? 95 : 46;
      carVisual.beamL.visible = st.id !== 0;
      carVisual.beamR.visible = st.id !== 0;

      const startSmp = trackData.samples[2];
      physics.reset(startSmp.pos, startSmp.tangent);
      if (menuPreview) {
        physics.pos.y = startSmp.pos.y + 0.41;
      }
      syncCarVisual();
      atmosphere.update(camera.position, 0);
      visor.clear();
      particles.clear();
      stageTime = 0;
      sectorSplits = [null, null];
      pendingShiftUp = false;
      pendingShiftDown = false;
      setPaceNote(null);

      if (menuPreview) {
        camPosSmooth.copy(physics.pos).add(new THREE.Vector3(4.5, 2.2, 5.5));
      }
    };

    const launchStage = () => {
      audio.init();
      loadStage(stateRef.current.selectedStageIdx);
      stateRef.current.mode = 'countdown';
      setMode('countdown');
      countdownTimer = 3.2;
      lastBeepStep = 3;
      setCountdownText('3');
      audio.triggerBeep(660, 0.12);
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      for (const k of Object.keys(keys)) keys[k] = false;
    };

    const recoverCar = () => {
      if (!trackData) return;
      const q = trackData.queryPoint(physics.pos, physics.hintTrackIdx);
      const smp = trackData.samples[q.idx];
      physics.reset(smp.pos, smp.tangent);
    };

    const toggleMute = () => {
      audio.init();
      audio.setMuted(!audio.muted);
      setMuted(audio.muted);
    };

    const toggleTransmission = () => {
      const next: TransmissionMode = physics.transmission === 'auto' ? 'manual' : 'auto';
      physics.transmission = next;
      stateRef.current.transmission = next;
      setTransmission(next);
      audio.triggerBeep(next === 'manual' ? 920 : 680, 0.08);
    };

    const toggleWipers = () => {
      visor.wipersOn = !visor.wipersOn;
      setWipersOn(visor.wipersOn);
      if (visor.wipersOn) audio.triggerWiper();
    };

    const cycleCamera = () => {
      setCamMode((prev) => {
        const next = (prev + 1) % 3;
        stateRef.current.camMode = next;
        return next;
      });
    };

    const cycleQuality = () => {
      currentQuality = (currentQuality + 1) % 3;
      setQualityIdx(currentQuality);
      if (!isSoftwareGl) {
        renderer.setPixelRatio(
          currentQuality === 0 ? 0.85 : currentQuality === 1 ? 1.2 : Math.min(window.devicePixelRatio, 2)
        );
        renderer.shadowMap.enabled = currentQuality > 0;
        sunLight.castShadow = currentQuality > 0;
      }
    };

    controllerRef.current = {
      loadStage,
      launchStage,
      recoverCar,
      toggleMute,
      toggleTransmission,
      cycleQuality,
      cycleCamera,
      toggleWipers,
      setMode: (nextMode: GameMode) => {
        if (nextMode === 'paused' || nextMode === 'title' || nextMode === 'results') {
          audio.silenceLoops();
          for (const k of Object.keys(keys)) keys[k] = false;
        }
        stateRef.current.mode = nextMode;
        setMode(nextMode);
      },
      setCarSpec: (spec: CarSpec) => {
        physics.setCarSpec(spec);
        carVisual.setCarSpec(spec);
      },
      updateSetup: (s: VehicleSetup) => {
        physics.setup = { ...s };
      },
      updateLeadTime: (val: number) => {
        coDriver.leadTime = val;
      },
      updateNoteStyle: (style: NoteStyle) => {
        coDriver.style = style;
      },
      repairPart: (part) => {
        if (part === 'radiator') {
          physics.damage.radiator = 0;
          physics.engineTemp = 88;
        } else if (part === 'steering') {
          physics.damage.steering = 0;
        } else if (part === 'tires') {
          physics.damage.tires = 0;
          physics.damage.puncturedWheel = -1;
        } else if (part === 'suspension') {
          physics.damage.suspension = 0;
        }
        audio.triggerBeep(1040, 0.08);
        setDamageSnap({ ...physics.damage });
      },
      resetDamage: () => {
        physics.resetDamage();
        setDamageSnap({ ...physics.damage });
      },
      syncDamageSnapshot: () => {
        const snap = { ...physics.damage };
        setDamageSnap(snap);
        return snap;
      },
    };

    loadStage(0, true);
    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Check ?autostart=1
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') {
      launchStage();
    }

    const readInput = (): VehicleInput => {
      let throttle = keys['KeyW'] || keys['ArrowUp'] ? 1 : 0;
      let brake = keys['KeyS'] || keys['ArrowDown'] ? 1 : 0;
      let steer =
        (keys['KeyA'] || keys['ArrowLeft'] ? 1 : 0) - (keys['KeyD'] || keys['ArrowRight'] ? 1 : 0);
      let handbrake = keys['Space'] ? 1 : 0;
      const clutch = keys['ShiftLeft'] || keys['ShiftRight'] ? 1 : 0;
      const shiftUp = pendingShiftUp;
      const shiftDown = pendingShiftDown;
      pendingShiftUp = false;
      pendingShiftDown = false;

      const gps = navigator.getGamepads ? navigator.getGamepads() : [];
      const gp = gps[0];
      if (gp) {
        const dead = (v: number) => (Math.abs(v) < 0.12 ? 0 : v);
        const sx = dead(gp.axes[0] || 0);
        if (sx !== 0 || (gp.buttons[7]?.value || 0) > 0.1 || (gp.buttons[6]?.value || 0) > 0.1) {
          setInputType('GAMEPAD');
        }
        if (Math.abs(sx) > 0) steer = -sx;
        if ((gp.buttons[7]?.value || 0) > 0.05) throttle = gp.buttons[7].value;
        if ((gp.buttons[6]?.value || 0) > 0.05) brake = gp.buttons[6].value;
        if (gp.buttons[0]?.pressed || gp.buttons[2]?.pressed) handbrake = 1;
      }

      return { throttle, brake, steer, handbrake, clutch, shiftUp, shiftDown };
    };

    const updateHudDom = (input: VehicleInput, centerQ: ReturnType<RallyTrackData['queryPoint']>) => {
      if (!trackData) return;
      const speedKmh = Math.round(physics.vel.length() * 3.6);
      const pct = Math.min(100, Math.max(0, (centerQ.s / trackData.totalLength) * 100));

      document.body.dataset.speedKmh = String(speedKmh);
      document.body.dataset.stagePct = String(Math.floor(pct));
      document.body.dataset.gear =
        physics.gear === -1 ? 'R' : physics.gear === 0 ? 'N' : String(physics.gear);
      document.body.dataset.transmission = physics.transmission;

      if (hudRefs.minimapCarRef.current) {
        const mx = minimapTransform.padX + (physics.pos.x - minimapTransform.minX) * minimapTransform.scale;
        const my = minimapTransform.padY + (physics.pos.z - minimapTransform.minZ) * minimapTransform.scale;
        _camFwd.set(0, 0, -1).applyQuaternion(physics.quat);
        const headingDeg = (Math.atan2(_camFwd.x, -_camFwd.z) * 180) / Math.PI;
        hudRefs.minimapCarRef.current.setAttribute(
          'transform',
          `translate(${mx.toFixed(1)}, ${my.toFixed(1)}) rotate(${headingDeg.toFixed(1)})`
        );
      }

      if (hudRefs.timerRef.current) hudRefs.timerRef.current.textContent = formatStageTime(stageTime);
      if (hudRefs.pctRef.current) hudRefs.pctRef.current.textContent = `${Math.floor(pct)}%`;
      if (hudRefs.progressFillRef.current) hudRefs.progressFillRef.current.style.width = `${pct}%`;

      const st = STAGES[stateRef.current.selectedStageIdx];
      [0, 1].forEach((si) => {
        const thresh = (si === 0 ? 0.33 : 0.66) * 100;
        if (pct >= thresh && sectorSplits[si] === null) {
          const delta = stageTime - st.targetTime * (si === 0 ? 0.33 : 0.66);
          sectorSplits[si] = delta;
          const spEl = hudRefs.splitRef.current;
          if (spEl) {
            spEl.textContent = `${delta >= 0 ? '+' : ''}${delta.toFixed(2)}s`;
            spEl.style.opacity = '1';
            spEl.style.backgroundColor = delta <= 0 ? 'rgba(22,199,101,0.2)' : 'rgba(255,46,67,0.22)';
            spEl.style.color = delta <= 0 ? '#16C765' : '#FF2E43';
            if (splitHideTimer) window.clearTimeout(splitHideTimer);
            splitHideTimer = window.setTimeout(() => {
              if (hudRefs.splitRef.current) hudRefs.splitRef.current.style.opacity = '0';
            }, 3500);
          }
        }
      });

      const rpmBar = hudRefs.rpmBarRef.current;
      if (rpmBar) {
        const redline = physics.carSpec.redline;
        const lit = Math.round((physics.rpm / redline) * 16);
        const flash = physics.rpm > redline * 0.92;
        const children = rpmBar.children;
        for (let i = 0; i < children.length; i++) {
          const seg = children[i] as HTMLElement;
          if (i < lit) {
            seg.style.backgroundColor =
              flash && i >= 13 ? '#ffffff' : i < 9 ? '#16C765' : i < 13 ? '#FFB800' : '#FF2E43';
          } else {
            seg.style.backgroundColor = 'rgba(255,255,255,0.12)';
          }
        }
      }

      if (hudRefs.gearRef.current) {
        hudRefs.gearRef.current.textContent =
          physics.gear === -1 ? 'R' : physics.gear === 0 ? 'N' : String(physics.gear);
      }
      if (hudRefs.speedRef.current) hudRefs.speedRef.current.textContent = String(speedKmh);
      if (hudRefs.surfaceTagRef.current) {
        hudRefs.surfaceTagRef.current.textContent = SURFACES[centerQ.surface].name;
      }
      if (hudRefs.boostRef.current) {
        hudRefs.boostRef.current.textContent = `BOOST: ${(physics.boost * 1.6).toFixed(1)} BAR`;
      }

      const temp = Math.round(physics.engineTemp);
      if (hudRefs.tempValRef.current) hudRefs.tempValRef.current.textContent = `${temp}°C`;
      if (hudRefs.tempWarnRef.current) {
        hudRefs.tempWarnRef.current.style.color = temp > 108 ? '#FF2E43' : '#98a2b3';
        hudRefs.tempWarnRef.current.style.fontWeight = temp > 108 ? '800' : '500';
      }

      const dmg = physics.damage;
      const tireCol = getDamageStatus(dmg.puncturedWheel >= 0 ? 100 : dmg.tires).color;
      hudRefs.dmgRadRef.current?.setAttribute('fill', getDamageStatus(dmg.radiator).color);
      hudRefs.dmgSteerRef.current?.setAttribute('stroke', getDamageStatus(dmg.steering).color);
      hudRefs.dmgTire1Ref.current?.setAttribute('fill', tireCol);
      hudRefs.dmgTire2Ref.current?.setAttribute('fill', tireCol);
      hudRefs.dmgSuspRef.current?.setAttribute('fill', getDamageStatus(dmg.suspension).color);

      if (hudRefs.throttleBarRef.current) hudRefs.throttleBarRef.current.style.height = `${input.throttle * 100}%`;
      if (hudRefs.brakeBarRef.current) hudRefs.brakeBarRef.current.style.height = `${input.brake * 100}%`;
      if (hudRefs.handbrakeBarRef.current) hudRefs.handbrakeBarRef.current.style.height = `${input.handbrake * 100}%`;
      if (hudRefs.clutchBarRef.current) hudRefs.clutchBarRef.current.style.height = `${input.clutch * 100}%`;
      if (hudRefs.steerThumbRef.current) hudRefs.steerThumbRef.current.style.left = `${50 - input.steer * 42}%`;
    };

    const updateCamera = (dt: number, now: number) => {
      const m = stateRef.current.mode;
      if (m === 'title' || m === 'prestage') {
        carVisual.setInteriorCamera(false);
        const sway = Math.sin(now * 0.00035) * 0.45;
        _camLookPt.copy(physics.pos);
        _camLookPt.y += 0.48;
        _camLookPt.x -= 1.05;
        camera.position.set(
          physics.pos.x + 4.15 + sway * 1.35,
          physics.pos.y + 1.25,
          physics.pos.z - 4.75 + sway
        );
        camera.lookAt(_camLookPt);
        if (sunGlareRef.current) sunGlareRef.current.style.opacity = '0';
        return;
      }

      _camFwd.set(0, 0, -1).applyQuaternion(physics.quat);
      _camUp.set(0, 1, 0).applyQuaternion(physics.quat);
      _camRight.set(1, 0, 0).applyQuaternion(physics.quat);
      const speed = physics.vel.length();

      _camTargetInertia.set(
        THREE.MathUtils.clamp(-physics.latG * 0.18, -0.25, 0.25),
        THREE.MathUtils.clamp(physics.airborneTime > 0 ? -0.06 : 0, -0.1, 0.1),
        THREE.MathUtils.clamp(physics.longG * 0.14, -0.22, 0.22)
      );
      headInertia.lerp(_camTargetInertia, Math.min(1, dt * 8));

      const surfBump = SURFACES[physics.wheelState[0].surface].bumpAmp;
      const shakeAmp = Math.min(
        0.055,
        speed * surfBump * 0.045 + (physics.damage.puncturedWheel >= 0 ? 0.025 : 0)
      );
      _shakeVec.set((Math.random() - 0.5) * shakeAmp, (Math.random() - 0.5) * shakeAmp * 1.2, 0);

      const cm = stateRef.current.camMode;
      carVisual.setInteriorCamera(cm === 2);
      if (cm === 0) {
        _camDesiredPos
          .copy(physics.pos)
          .addScaledVector(_camFwd, -5.6)
          .addScaledVector(_camUp, 2.35)
          .addScaledVector(_camRight, headInertia.x * 1.4);
        camPosSmooth.lerp(_camDesiredPos, 1 - Math.exp(-10 * dt));
        _camLookPt.copy(physics.pos).addScaledVector(_camFwd, 9.0).addScaledVector(_camUp, 0.9);
        camLookSmooth.lerp(_camLookPt, 1 - Math.exp(-14 * dt));
        camera.position.copy(camPosSmooth).add(_shakeVec);
        camera.lookAt(camLookSmooth);
      } else if (cm === 1) {
        _camDesiredPos
          .copy(physics.pos)
          .addScaledVector(_camFwd, 1.05)
          .addScaledVector(_camUp, 1.04)
          .addScaledVector(_camRight, headInertia.x * 0.4)
          .add(_shakeVec);
        camera.position.copy(_camDesiredPos);
        _camLookPt.copy(_camDesiredPos).addScaledVector(_camFwd, 22).addScaledVector(_camUp, -0.5);
        camera.lookAt(_camLookPt);
      } else {
        _camDesiredPos
          .copy(physics.pos)
          .addScaledVector(_camFwd, 0.36 + headInertia.z * 0.3)
          .addScaledVector(_camUp, 1.06 + headInertia.y)
          .addScaledVector(_camRight, -0.28 + headInertia.x * 0.5)
          .add(_shakeVec);
        camera.position.copy(_camDesiredPos);
        _camLookPt.copy(_camDesiredPos).addScaledVector(_camFwd, 22).addScaledVector(_camUp, -0.35).addScaledVector(_camRight, headInertia.x * 0.8);
        camera.lookAt(_camLookPt);
      }

      camera.getWorldDirection(_camDir);
      const st = STAGES[stateRef.current.selectedStageIdx];
      const sunDot = _camDir.dot(st.sunDir);
      const glare = st.id === 0 ? Math.max(0, (sunDot - 0.68) / 0.32) : 0;
      if (sunGlareRef.current) {
        sunGlareRef.current.style.opacity = (glare * 0.85).toFixed(2);
      }
    };

    // Keyboard & Focus Listeners
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      keys[e.code] = true;
      setInputType('KEYBOARD');

      const curMode = stateRef.current.mode;
      if (curMode === 'countdown' || curMode === 'racing') {
        audio.init();
      }
      if (curMode === 'title' && (e.code === 'Enter' || e.code === 'Space') && !stateRef.current.showControls) {
        e.preventDefault();
        audio.init();
        setPlayMode('quick');
        physics.resetDamage();
        setDamageSnap({ ...physics.damage });
        setRepairBudgetMin(30);
        stateRef.current.mode = 'prestage';
        setMode('prestage');
        return;
      }

      if (curMode === 'prestage' && e.code === 'Enter') {
        e.preventDefault();
        launchStage();
        return;
      }

      if (e.code === 'Escape' || e.code === 'KeyP') {
        if (curMode === 'racing' || curMode === 'countdown') {
          audio.silenceLoops();
          for (const k of Object.keys(keys)) keys[k] = false;
          stateRef.current.mode = 'paused';
          setMode('paused');
        } else if (curMode === 'paused') {
          stateRef.current.mode = 'racing';
          setMode('racing');
        }
      }

      if (e.code === 'KeyC' && (curMode === 'racing' || curMode === 'countdown')) {
        cycleCamera();
      }
      if ((e.code === 'KeyF' || e.code === 'KeyV') && (curMode === 'racing' || curMode === 'countdown')) {
        toggleWipers();
      }
      if (e.code === 'KeyE' && (curMode === 'racing' || curMode === 'countdown')) {
        pendingShiftUp = true;
      }
      if (e.code === 'KeyQ' && (curMode === 'racing' || curMode === 'countdown')) {
        pendingShiftDown = true;
      }
      if (e.code === 'KeyM') {
        toggleTransmission();
      }
      if (e.code === 'KeyN') {
        toggleMute();
      }
      if (e.code === 'KeyR' && curMode === 'racing') {
        recoverCar();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keys[e.code] = false;
    };

    const clearAllKeys = () => {
      for (const k of Object.keys(keys)) keys[k] = false;
    };

    const onGamepadConnected = () => setInputType('GAMEPAD');

    const onResize = () => {
      camera.aspect = window.innerWidth / window.innerHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(window.innerWidth, window.innerHeight);
      visor.resize();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', clearAllKeys);
    document.addEventListener('visibilitychange', clearAllKeys);
    window.addEventListener('gamepadconnected', onGamepadConnected);
    window.addEventListener('resize', onResize);

    let frameId = 0;
    let disposed = false;
    let lastFrame = performance.now();

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const state = sync && gl.getSyncParameter ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync && gl.deleteSync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    const tick = () => {
      if (disposed) return;
      const now = performance.now();
      const elapsedSec = Math.max(0.001, (now - lastFrame) / 1000);
      const simDt = Math.min(0.24, elapsedSec);
      const realCountdownDt = Math.min(0.5, elapsedSec);
      const rawDt = Math.min(0.05, simDt);
      lastFrame = now;

      const curMode = stateRef.current.mode;

      if (curMode === 'countdown' && trackData) {
        countdownTimer -= realCountdownDt;
        const step = Math.ceil(countdownTimer);
        if (step > 0 && step !== lastBeepStep) {
          lastBeepStep = step;
          setCountdownText(String(step));
          audio.triggerBeep(660, 0.12);
        }
        if (countdownTimer <= 0.15) {
          setCountdownText('GO!');
          audio.triggerBeep(1180, 0.25);
          stateRef.current.mode = 'racing';
          setMode('racing');
          window.setTimeout(() => {
            if (!disposed) setCountdownText(null);
          }, 650);
        }
        const inp = readInput();
        if (inp.shiftUp && physics.gear < 6) physics.gear++;
        if (inp.shiftDown && physics.gear > -1) physics.gear--;
        physics.rpm = THREE.MathUtils.lerp(
          physics.rpm,
          1400 + inp.throttle * (physics.carSpec.redline - 1500),
          rawDt * 10
        );
        carVisual.updateVisualEffects(rawDt, inp.brake > 0.1);
        syncCarVisual();
        audio.update({
          rpm: physics.rpm,
          throttle: inp.throttle,
          speedKmh: 0,
          gear: physics.gear,
          boost: inp.throttle * 0.4,
          slip: 0,
          surface: 'gravel',
          airborne: false,
          throttleDrop: false,
        });
        updateHudDom(inp, trackData.queryPoint(physics.pos, 0));
      }

      if (curMode === 'racing' && trackData) {
        stageTime += simDt;
        const input = readInput();
        const subSteps = Math.max(3, Math.ceil(simDt / 0.014));
        const subDt = simDt / subSteps;
        let centerQ = trackData.queryPoint(physics.pos, physics.hintTrackIdx);
        let impactPower = 0;

        for (let s = 0; s < subSteps; s++) {
          const stepInput: VehicleInput =
            s === 0 ? input : { ...input, shiftUp: false, shiftDown: false };
          centerQ = physics.step(subDt, stepInput, trackData, (imp) => {
            impactPower = Math.max(impactPower, imp);
          });
        }
        if (impactPower > 0.15) {
          audio.triggerImpact(impactPower);
        }

        const throttleDrop = physics.prevThrottle > 0.6 && input.throttle < 0.15;
        if (throttleDrop) carVisual.triggerBackfire();
        carVisual.updateVisualEffects(rawDt, input.brake > 0.1);
        syncCarVisual();

        const avgSlip =
          (physics.wheelState[0].slip +
            physics.wheelState[1].slip +
            physics.wheelState[2].slip +
            physics.wheelState[3].slip) *
          0.25;
        const speedKmh = physics.vel.length() * 3.6;

        if (speedKmh > 12) {
          for (let i = 0; i < 4; i++) {
            const ws = physics.wheelState[i];
            if (!ws.grounded) continue;
            const isPunct = physics.damage.puncturedWheel === i;
            if (isPunct && Math.random() < 0.65) {
              _wheelWorld.copy(physics.wheelHardpoints[i]).applyQuaternion(physics.quat).add(physics.pos);
              particles.spawn(
                _wheelWorld,
                (Math.random() - 0.5) * 3,
                2 + Math.random() * 2,
                (Math.random() - 0.5) * 3,
                0xffaa22
              );
            } else if (ws.surface !== 'tarmac' && (ws.slip > 0.2 || speedKmh > 30) && Math.random() < 0.55) {
              _wheelWorld.copy(physics.wheelHardpoints[i]).applyQuaternion(physics.quat).add(physics.pos);
              particles.spawn(
                _wheelWorld,
                (Math.random() - 0.5) * 1.5,
                0.8 + Math.random() * 1.2,
                (Math.random() - 0.5) * 1.5,
                SURFACES[ws.surface].dustColor
              );
            }
          }
        }

        coDriver.update(
          centerQ.s,
          physics.vel.length(),
          physics.airborneTime,
          Math.abs(physics.latG),
          impactPower > 0.45,
          (note, txt) => setPaceNote({ note, text: txt })
        );

        audio.update({
          rpm: physics.rpm,
          throttle: input.throttle,
          speedKmh,
          gear: physics.gear,
          boost: physics.boost,
          slip: avgSlip,
          surface: centerQ.surface,
          airborne: physics.airborneTime > 0.08,
          throttleDrop,
        });

        const st = STAGES[stateRef.current.selectedStageIdx];
        visor.update(rawDt, st.rainLevel, st.mudSpray, speedKmh, avgSlip, stateRef.current.camMode, audio, st.id === 2);
        updateHudDom(input, centerQ);

        if (centerQ.s >= trackData.totalLength - 18) {
          audio.silenceLoops();
          const dmg = physics.damage;
          setDamageSnap({ ...dmg });
          const avgHealth = Math.round(
            100 - (dmg.radiator + dmg.steering + dmg.tires + dmg.suspension) * 0.25
          );
          const reward = calculateStageReward(st.id, stageTime, st.targetTime, avgHealth);
          const nextCredits = stateRef.current.credits + reward.total;
          stateRef.current.credits = nextCredits;
          setCredits(nextCredits);
          try {
            window.localStorage.setItem(LS_CREDITS, String(nextCredits));
          } catch {
            // ignore storage failure
          }
          setResultSnapshot({
            stageName: st.name,
            playMode: stateRef.current.playMode,
            stageTime,
            targetTime: st.targetTime,
            sectorSplits,
            radiatorHealth: Math.round(100 - dmg.radiator),
            steeringHealth: Math.round(100 - dmg.steering),
            tireStatus: dmg.puncturedWheel >= 0 ? 'PUNCTURED' : `${Math.round(100 - dmg.tires)}%`,
            rewardEarned: reward.total,
            rewardBreakdown: reward,
            creditsAfter: nextCredits,
            hasNextChampStage:
              stateRef.current.playMode === 'championship' &&
              stateRef.current.champStageIdx < STAGES.length - 1,
          });
          stateRef.current.mode = 'results';
          setMode('results');
        }
      }

      particles.update(rawDt);
      updateCamera(rawDt, now);
      atmosphere.update(camera.position, rawDt);
      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    if (isSoftwareGl) {
      afterDraw(tick);
    } else {
      frameId = requestAnimationFrame(tick);
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      if (splitHideTimer) window.clearTimeout(splitHideTimer);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', clearAllKeys);
      document.removeEventListener('visibilitychange', clearAllKeys);
      window.removeEventListener('gamepadconnected', onGamepadConnected);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      trackBundle?.dispose();
      atmosphere.dispose();
      carVisual.dispose();
      bumpTex.dispose();
      envTex.dispose();
      audio.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === mount) {
        mount.removeChild(renderer.domElement);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // UI Handlers wired to controllerRef
  const handleQuickStage = useCallback(() => {
    setPlayMode('quick');
    controllerRef.current?.resetDamage();
    setRepairBudgetMin(30);
    controllerRef.current?.setMode('prestage');
  }, []);

  const handleChampionship = useCallback(() => {
    setPlayMode('championship');
    setChampStageIdx(0);
    setRepairBudgetMin(30);
    controllerRef.current?.resetDamage();
    controllerRef.current?.loadStage(0);
    controllerRef.current?.setMode('prestage');
  }, []);

  const handleUpdateSetup = useCallback((patch: Partial<VehicleSetup>) => {
    setSetup((prev) => {
      const next = { ...prev, ...patch };
      controllerRef.current?.updateSetup(next);
      return next;
    });
  }, []);

  const handleRepairPart = useCallback(
    (part: 'radiator' | 'steering' | 'tires' | 'suspension', cost: number) => {
      if (repairBudgetMin < cost) return;
      setRepairBudgetMin((prev) => prev - cost);
      controllerRef.current?.repairPart(part);
    },
    [repairBudgetMin]
  );

  const handleSelectCar = useCallback(
    (id: string) => {
      if (!ownedCarIds.includes(id)) return;
      const spec = RALLY_CARS.find((c) => c.id === id);
      if (!spec) return;
      setSelectedCarId(id);
      stateRef.current.selectedCarId = id;
      controllerRef.current?.setCarSpec(spec);
      try {
        window.localStorage.setItem(LS_SELECTED, id);
      } catch {
        // ignore storage failures
      }
    },
    [ownedCarIds]
  );

  const handleBuyCar = useCallback(
    (id: string) => {
      if (ownedCarIds.includes(id)) return;
      const spec = RALLY_CARS.find((c) => c.id === id);
      if (!spec || credits < spec.price) return;
      const nextCredits = credits - spec.price;
      const nextOwned = [...ownedCarIds, id];
      setCredits(nextCredits);
      stateRef.current.credits = nextCredits;
      setOwnedCarIds(nextOwned);
      setSelectedCarId(id);
      stateRef.current.selectedCarId = id;
      controllerRef.current?.setCarSpec(spec);
      try {
        window.localStorage.setItem(LS_CREDITS, String(nextCredits));
        window.localStorage.setItem(LS_OWNED, JSON.stringify(nextOwned));
        window.localStorage.setItem(LS_SELECTED, id);
      } catch {
        // ignore storage failures
      }
    },
    [credits, ownedCarIds]
  );

  const qualityLabels = ['LOW', 'MED', 'HIGH'];

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#111317]">
      {/* Isolated WebGL Canvas Mount */}
      <div
        ref={canvasMountRef}
        data-testid="webgl-viewport"
        className="fixed inset-0 w-full h-full z-1"
      />

      {/* Weather Visor Canvas (Rain/Mud Splatters + Animated Wipers) */}
      <canvas
        ref={visorCanvasRef}
        className="fixed inset-0 w-full h-full pointer-events-none z-2 opacity-90"
      />

      {/* Sun Glare Overlay */}
      <div
        ref={sunGlareRef}
        className="fixed inset-0 pointer-events-none z-3 opacity-0 transition-opacity duration-75"
        style={{
          background:
            'radial-gradient(circle at 50% 35%, rgba(255, 225, 165, 0.72) 0%, rgba(255, 130, 40, 0.22) 28%, transparent 65%)',
          mixBlendMode: 'screen',
        }}
      />

      {contextLost && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#111317] text-white font-display text-lg">
          3D WebGL context interrupted — restoring rally stage...
        </div>
      )}

      {mode === 'title' && (
        <TitleScreen
          inputType={inputType}
          muted={muted}
          qualityLabel={qualityLabels[qualityIdx]}
          credits={credits}
          onQuickStage={handleQuickStage}
          onChampionship={handleChampionship}
          onControls={() => setShowControls(true)}
          onToggleMute={() => controllerRef.current?.toggleMute()}
          onCycleQuality={() => controllerRef.current?.cycleQuality()}
          onToggleFullscreen={() => {
            if (!document.fullscreenElement) void document.documentElement.requestFullscreen?.();
            else void document.exitFullscreen?.();
          }}
        />
      )}

      {mode === 'prestage' && (
        <PreStageScreen
          playMode={playMode}
          selectedStageIdx={selectedStageIdx}
          champStageIdx={champStageIdx}
          setup={setup}
          damage={damageSnap}
          repairBudgetMin={repairBudgetMin}
          leadTime={leadTime}
          noteStyle={noteStyle}
          credits={credits}
          ownedCarIds={ownedCarIds}
          selectedCarId={selectedCarId}
          transmission={transmission}
          onSelectStage={(idx) => controllerRef.current?.loadStage(idx)}
          onUpdateSetup={handleUpdateSetup}
          onUpdateLeadTime={(v) => {
            setLeadTime(v);
            controllerRef.current?.updateLeadTime(v);
          }}
          onUpdateNoteStyle={(s) => {
            setNoteStyle(s);
            controllerRef.current?.updateNoteStyle(s);
          }}
          onSelectCar={handleSelectCar}
          onBuyCar={handleBuyCar}
          onToggleTransmission={() => controllerRef.current?.toggleTransmission()}
          onRepairPart={handleRepairPart}
          onLaunchStage={() => controllerRef.current?.launchStage()}
          onBackMenu={() => controllerRef.current?.setMode('title')}
        />
      )}

      {(mode === 'countdown' || mode === 'racing') && (
        <TelemetryHud
          stageName={STAGES[selectedStageIdx].name.toUpperCase()}
          countdownText={countdownText}
          paceNote={paceNote}
          minimap={minimap}
          wipersOn={wipersOn}
          muted={muted}
          camMode={camMode}
          transmission={transmission}
          refs={hudRefs}
          onToggleWipers={() => controllerRef.current?.toggleWipers()}
          onToggleMute={() => controllerRef.current?.toggleMute()}
          onToggleTransmission={() => controllerRef.current?.toggleTransmission()}
          onCycleCamera={() => controllerRef.current?.cycleCamera()}
          onRecover={() => controllerRef.current?.recoverCar()}
          onPause={() => controllerRef.current?.setMode('paused')}
        />
      )}

      {mode === 'paused' && (
        <PauseModal
          onResume={() => controllerRef.current?.setMode('racing')}
          onRestart={() => controllerRef.current?.launchStage()}
          onControls={() => setShowControls(true)}
          onQuitMenu={() => controllerRef.current?.setMode('title')}
        />
      )}

      {mode === 'results' && resultSnapshot && (
        <ResultsModal
          result={resultSnapshot}
          onRetry={() => controllerRef.current?.launchStage()}
          onNext={() => {
            if (playMode === 'championship' && champStageIdx < STAGES.length - 1) {
              const nextIdx = champStageIdx + 1;
              setChampStageIdx(nextIdx);
              controllerRef.current?.loadStage(nextIdx);
              controllerRef.current?.setMode('prestage');
            } else {
              controllerRef.current?.setMode('title');
            }
          }}
        />
      )}

      {showControls && (
        <ControlsModal inputType={inputType} onClose={() => setShowControls(false)} />
      )}
    </div>
  );
}

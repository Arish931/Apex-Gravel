import * as THREE from 'three';

export type SurfaceType = 'tarmac' | 'gravel' | 'mud' | 'snow';
export type CompoundType = 'soft' | 'hard' | 'wet' | 'snow';
export type NoteStyle = 'numerical' | 'descriptive';
export type GameMode = 'title' | 'prestage' | 'countdown' | 'racing' | 'paused' | 'results';
export type PlayMode = 'quick' | 'championship';
export type TransmissionMode = 'auto' | 'manual';

export interface CarSpec {
  id: string;
  name: string;
  classLabel: string;
  price: number;
  hp: number;
  mass: number;
  powerMult: number;
  gripMult: number;
  redline: number;
  primaryHex: string;
  accentHex: string;
  rimHex: number;
  numberLabel: string;
}

export const STARTING_CREDITS = 15000;

export const RALLY_CARS: CarSpec[] = [
  {
    id: 'rs200',
    name: 'APEX RS-200',
    classLabel: 'GROUP-R · AWD',
    price: 0,
    hp: 310,
    mass: 1280,
    powerMult: 1.0,
    gripMult: 1.0,
    redline: 7800,
    primaryHex: '#ff4d00',
    accentHex: '#00d1ff',
    rimHex: 0xe6b84c,
    numberLabel: '07',
  },
  {
    id: 'sti4',
    name: 'NORDIC STI-4',
    classLabel: 'WRC2 · BOXER TURBO',
    price: 12000,
    hp: 350,
    mass: 1255,
    powerMult: 1.13,
    gripMult: 1.06,
    redline: 8000,
    primaryHex: '#1d5eff',
    accentHex: '#ffd000',
    rimHex: 0xf4c430,
    numberLabel: '14',
  },
  {
    id: 'stratos',
    name: 'MONZA STRATOS-B',
    classLabel: 'GROUP-B · WIDEBODY',
    price: 24000,
    hp: 395,
    mass: 1175,
    powerMult: 1.26,
    gripMult: 1.09,
    redline: 8300,
    primaryHex: '#d91b2a',
    accentHex: '#ffffff',
    rimHex: 0xf4f6f9,
    numberLabel: '04',
  },
  {
    id: 'evox',
    name: 'KRONOS EVO-X',
    classLabel: 'RALLY1 · HYBRID PRO',
    price: 38000,
    hp: 440,
    mass: 1150,
    powerMult: 1.38,
    gripMult: 1.15,
    redline: 8500,
    primaryHex: '#1b2029',
    accentHex: '#a3ff12',
    rimHex: 0x353b48,
    numberLabel: '01',
  },
];

export function calculateStageReward(
  stageIdx: number,
  stageTime: number,
  targetTime: number,
  avgHealth: number
): { basePay: number; timeBonus: number; cleanBonus: number; total: number } {
  const basePay = 5000 + stageIdx * 2000;
  const delta = targetTime - stageTime;
  const timeBonus = delta >= 0 ? Math.round(2500 + Math.min(4000, delta * 180)) : Math.max(0, Math.round(1500 + delta * 40));
  const cleanBonus = avgHealth >= 85 ? 1200 : avgHealth >= 65 ? 500 : 0;
  return {
    basePay,
    timeBonus,
    cleanBonus,
    total: basePay + timeBonus + cleanBonus,
  };
}

export interface SurfaceConfig {
  name: string;
  color: number;
  peakMuLong: number;
  peakMuLat: number;
  looseDepth: number;
  rollResist: number;
  bumpAmp: number;
  dustColor: number;
}

export interface CompoundConfig {
  label: string;
  tarmac: number;
  gravel: number;
  mud: number;
  snow: number;
  wearRate: number;
}

export interface StageBreakdownItem {
  type: SurfaceType;
  pct: number;
  color: string;
}

export interface StageDefinition {
  id: number;
  name: string;
  shortCode: string;
  lengthKm: number;
  weather: 'golden' | 'rain' | 'snow';
  weatherLabel: string;
  targetTime: number;
  roadWidth: number;
  skyColor: number;
  fogColor: number;
  fogDensity: number;
  sunDir: THREE.Vector3;
  rainLevel: number;
  mudSpray: number;
  breakdown: StageBreakdownItem[];
  surfaceAt: (t: number) => SurfaceType;
  points: [number, number, number][];
}

export const SURFACES: Record<SurfaceType, SurfaceConfig> = {
  tarmac: {
    name: 'TARMAC',
    color: 0x2a2d34,
    peakMuLong: 1.24,
    peakMuLat: 1.28,
    looseDepth: 0.0,
    rollResist: 0.015,
    bumpAmp: 0.004,
    dustColor: 0x888888,
  },
  gravel: {
    name: 'GRAVEL',
    color: 0x9c7b56,
    peakMuLong: 0.86,
    peakMuLat: 0.82,
    looseDepth: 0.55,
    rollResist: 0.042,
    bumpAmp: 0.032,
    dustColor: 0xc29e74,
  },
  mud: {
    name: 'MUD',
    color: 0x4b3624,
    peakMuLong: 0.68,
    peakMuLat: 0.62,
    looseDepth: 0.85,
    rollResist: 0.075,
    bumpAmp: 0.045,
    dustColor: 0x5c4028,
  },
  snow: {
    name: 'SNOW',
    color: 0xd8e4ef,
    peakMuLong: 0.62,
    peakMuLat: 0.56,
    looseDepth: 0.65,
    rollResist: 0.048,
    bumpAmp: 0.022,
    dustColor: 0xeef6ff,
  },
};

export const TIRE_COMPOUNDS: Record<CompoundType, CompoundConfig> = {
  soft: { label: 'SOFT GRAVEL', tarmac: 1.02, gravel: 1.08, mud: 0.96, snow: 0.78, wearRate: 1.25 },
  hard: { label: 'HARD COMPOUND', tarmac: 1.06, gravel: 0.98, mud: 0.86, snow: 0.74, wearRate: 0.75 },
  wet: { label: 'WET / MUD', tarmac: 0.94, gravel: 1.02, mud: 1.18, snow: 0.88, wearRate: 1.0 },
  snow: { label: 'STUDDED SNOW', tarmac: 0.82, gravel: 0.92, mud: 0.9, snow: 1.28, wearRate: 1.1 },
};

export const STAGES: StageDefinition[] = [
  {
    id: 0,
    name: 'SS1: Timberline Ridge',
    shortCode: 'SS1',
    lengthKm: 2.9,
    weather: 'golden',
    weatherLabel: 'GOLDEN HOUR',
    targetTime: 86.0,
    roadWidth: 10.5,
    skyColor: 0xdca56c,
    fogColor: 0xc89362,
    fogDensity: 0.0034,
    sunDir: new THREE.Vector3(0.75, 0.22, -0.62).normalize(),
    rainLevel: 0.0,
    mudSpray: 0.22,
    breakdown: [
      { type: 'gravel', pct: 75, color: '#9c7b56' },
      { type: 'tarmac', pct: 25, color: '#3b404a' },
    ],
    surfaceAt(t: number): SurfaceType {
      return t > 0.34 && t < 0.59 ? 'tarmac' : 'gravel';
    },
    points: [
      [0, 0, 0],
      [0, 0.5, -80],
      [18, 2.5, -165],
      [60, 6.0, -230],
      [115, 9.5, -260],
      [175, 7.0, -310],
      [160, 3.0, -390],
      [95, 1.5, -455],
      [45, 5.5, -530],
      [70, 11.5, -615],
      [140, 14.0, -680],
      [215, 10.0, -720],
      [270, 4.5, -790],
      [235, 1.0, -875],
      [170, 2.0, -940],
      [120, 6.0, -1020],
      [150, 9.0, -1105],
      [220, 5.0, -1175],
      [280, 2.0, -1245],
      [260, 0.0, -1330],
      [195, 0.5, -1405],
    ],
  },
  {
    id: 1,
    name: 'SS2: Mudstone Gorge',
    shortCode: 'SS2',
    lengthKm: 3.3,
    weather: 'rain',
    weatherLabel: 'HEAVY RAIN',
    targetTime: 98.0,
    roadWidth: 10.0,
    skyColor: 0x3b4856,
    fogColor: 0x3b4957,
    fogDensity: 0.0056,
    sunDir: new THREE.Vector3(-0.5, 0.45, -0.7).normalize(),
    rainLevel: 0.92,
    mudSpray: 0.85,
    breakdown: [
      { type: 'mud', pct: 60, color: '#5c4028' },
      { type: 'gravel', pct: 40, color: '#9c7b56' },
    ],
    surfaceAt(t: number): SurfaceType {
      return t > 0.18 && t < 0.78 ? 'mud' : 'gravel';
    },
    points: [
      [0, 0, 0],
      [-10, 0.2, -85],
      [-55, 2.0, -165],
      [-120, 4.5, -220],
      [-150, 2.0, -300],
      [-100, 0.0, -385],
      [-30, 3.5, -450],
      [35, 7.0, -520],
      [15, 4.0, -610],
      [-65, 1.5, -665],
      [-145, 5.0, -725],
      [-195, 8.5, -805],
      [-140, 6.0, -885],
      [-60, 2.5, -945],
      [-10, 0.5, -1030],
      [-45, 4.0, -1115],
      [-125, 6.5, -1180],
      [-190, 3.0, -1255],
      [-160, 1.0, -1340],
      [-95, 0.0, -1425],
    ],
  },
  {
    id: 2,
    name: 'SS3: Alpine Frost Pass',
    shortCode: 'SS3',
    lengthKm: 3.6,
    weather: 'snow',
    weatherLabel: 'DUSK FOG',
    targetTime: 106.0,
    roadWidth: 9.8,
    skyColor: 0x1b2436,
    fogColor: 0x202c42,
    fogDensity: 0.0064,
    sunDir: new THREE.Vector3(0.4, 0.16, -0.9).normalize(),
    rainLevel: 0.35,
    mudSpray: 0.15,
    breakdown: [
      { type: 'snow', pct: 70, color: '#cbd9e8' },
      { type: 'tarmac', pct: 30, color: '#3b404a' },
    ],
    surfaceAt(t: number): SurfaceType {
      return t > 0.3 && t < 0.6 ? 'tarmac' : 'snow';
    },
    points: [
      [0, 0, 0],
      [5, 1.5, -90],
      [45, 5.0, -170],
      [105, 9.0, -230],
      [85, 12.0, -315],
      [15, 14.5, -365],
      [-50, 11.0, -430],
      [-15, 7.5, -515],
      [60, 10.5, -585],
      [135, 14.0, -640],
      [185, 18.0, -720],
      [125, 15.0, -805],
      [50, 11.0, -860],
      [10, 8.0, -945],
      [55, 12.5, -1030],
      [130, 15.0, -1095],
      [185, 10.5, -1175],
      [140, 6.0, -1260],
      [75, 3.0, -1340],
      [20, 1.0, -1430],
    ],
  },
];

export function formatStageTime(sec: number): string {
  const clamped = Math.max(0, sec);
  const m = Math.floor(clamped / 60);
  const s = Math.floor(clamped % 60);
  const cs = Math.floor((clamped * 100) % 100);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

export function getDamageStatus(val: number): { label: 'OK' | 'WORN' | 'BROKEN'; color: string } {
  if (val > 55) return { label: 'BROKEN', color: '#FF2E43' };
  if (val > 15) return { label: 'WORN', color: '#FFB800' };
  return { label: 'OK', color: '#16C765' };
}

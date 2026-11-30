import * as THREE from 'three';
import { SURFACES, type NoteStyle, type StageDefinition, type SurfaceType } from './stages';

export interface TrackSample {
  t: number;
  s: number;
  pos: THREE.Vector3;
  tangent: THREE.Vector3;
  right: THREE.Vector3;
  normal: THREE.Vector3;
  width: number;
  surface: SurfaceType;
  bankRad: number;
}

export interface RutCell {
  depth: number;
  swept: number;
}

export interface TrackQueryResult {
  idx: number;
  s: number;
  lateral: number;
  hw: number;
  onRoad: boolean;
  groundY: number;
  normal: THREE.Vector3;
  right: THREE.Vector3;
  tangent: THREE.Vector3;
  surface: SurfaceType;
  rut: RutCell;
  bin: number;
}

export interface PaceNote {
  s: number;
  dir: 'LEFT' | 'RIGHT' | 'CENTER';
  sev: number;
  tightensTo?: number;
  distancePrefix?: string;
  hazards: string[];
  called: boolean;
}

export interface TreeCollider {
  x: number;
  z: number;
  r: number;
}

export interface BarrierSegment {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  nx: number;
  nz: number;
  minY: number;
  maxY: number;
}

export class RallyTrackData {
  public readonly stage: StageDefinition;
  public readonly samples: TrackSample[] = [];
  public readonly totalLength: number;
  public readonly rutBins = 12;
  public readonly ruts: RutCell[][] = [];
  public readonly treeColliders: TreeCollider[] = [];
  public readonly barrierSegments: BarrierSegment[] = [];
  public onRutDarken?: (sampleIdx: number) => void;

  constructor(stage: StageDefinition, sampleCount = 1200) {
    this.stage = stage;
    const pts = stage.points.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
    const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.45);
    this.totalLength = curve.getLength();
    const up = new THREE.Vector3(0, 1, 0);

    const rawPos: THREE.Vector3[] = [];
    const rawTan: THREE.Vector3[] = [];
    for (let i = 0; i <= sampleCount; i++) {
      const t = i / sampleCount;
      rawPos.push(curve.getPointAt(t));
      rawTan.push(curve.getTangentAt(t).normalize());
    }

    // Compute smooth corner superelevation (banking) along spline curvature
    const rawBank = new Float32Array(sampleCount + 1);
    for (let i = 2; i <= sampleCount - 2; i++) {
      const t1 = rawTan[i - 2];
      const t2 = rawTan[i + 2];
      const crossY = t1.z * t2.x - t1.x * t2.z; // + = left turn, - = right turn
      rawBank[i] = THREE.MathUtils.clamp(crossY * 1.15, -0.09, 0.09);
    }
    // Smooth banking with moving window so camber transitions feel natural
    const smoothBank = new Float32Array(sampleCount + 1);
    for (let i = 0; i <= sampleCount; i++) {
      let sum = 0;
      let cnt = 0;
      for (let k = Math.max(0, i - 6); k <= Math.min(sampleCount, i + 6); k++) {
        sum += rawBank[k];
        cnt++;
      }
      smoothBank[i] = sum / Math.max(1, cnt);
    }

    for (let i = 0; i <= sampleCount; i++) {
      const t = i / sampleCount;
      const pos = rawPos[i];
      const tangent = rawTan[i];
      const flatRight = new THREE.Vector3().crossVectors(tangent, up).normalize();
      const bankRad = smoothBank[i];
      // Positive crossY = left turn -> right side tilts UP (+Y) for realistic inward bank
      const right = flatRight.clone().applyAxisAngle(tangent, bankRad).normalize();
      const normal = new THREE.Vector3().crossVectors(right, tangent).normalize();
      const surface = stage.surfaceAt(t);
      this.samples.push({
        t,
        s: t * this.totalLength,
        pos,
        tangent,
        right,
        normal,
        width: stage.roadWidth,
        surface,
        bankRad,
      });
      this.ruts.push(Array.from({ length: this.rutBins }, () => ({ depth: 0, swept: 0 })));
    }
  }

  public queryPoint(worldPos: THREE.Vector3, hintIdx = 0): TrackQueryResult {
    const N = this.samples.length;
    let bestIdx = Math.max(0, Math.min(N - 1, hintIdx));
    let bestDistSq = Infinity;
    const start = Math.max(0, bestIdx - 34);
    const end = Math.min(N - 1, bestIdx + 34);

    for (let i = start; i <= end; i++) {
      const p = this.samples[i].pos;
      const dx = worldPos.x - p.x;
      const dz = worldPos.z - p.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        bestIdx = i;
      }
    }

    if (bestDistSq > 1600) {
      for (let i = 0; i < N; i += 4) {
        const p = this.samples[i].pos;
        const dx = worldPos.x - p.x;
        const dz = worldPos.z - p.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestDistSq) {
          bestDistSq = d2;
          bestIdx = i;
        }
      }
    }

    const smp = this.samples[bestIdx];
    const relX = worldPos.x - smp.pos.x;
    const relY = worldPos.y - smp.pos.y;
    const relZ = worldPos.z - smp.pos.z;
    const lateral = relX * smp.right.x + relY * smp.right.y + relZ * smp.right.z;
    const hw = smp.width * 0.5;
    const onRoad = Math.abs(lateral) <= hw;

    const normU = Math.max(0, Math.min(0.999, (lateral + hw) / smp.width));
    const bin = Math.floor(normU * this.rutBins);
    const rut = onRoad ? this.ruts[bestIdx][bin] : { depth: 0, swept: 0 };

    // Account for banked road elevation across lateral width
    let groundY = smp.pos.y + lateral * smp.right.y;
    if (!onRoad) {
      const over = Math.abs(lateral) - hw;
      if (over < 4.2) {
        groundY -= (over / 4.2) * 0.32;
      } else {
        const outerRatio = Math.min(1, (over - 4.2) / 36);
        const hill = Math.sin(bestIdx * 0.032 + (lateral >= 0 ? 1.7 : 0.2)) * 1.8 + 1.4;
        groundY += outerRatio * hill - 0.32;
      }
    } else {
      groundY -= rut.depth * 0.12;
    }

    const surfType: SurfaceType = onRoad ? smp.surface : this.stage.id === 2 ? 'snow' : 'mud';
    const surfData = SURFACES[surfType];
    const washboard = Math.sin(smp.s * 1.9 + lateral * 0.7) * surfData.bumpAmp;
    groundY += washboard;

    return {
      idx: bestIdx,
      s: smp.s,
      lateral,
      hw,
      onRoad,
      groundY,
      normal: smp.normal,
      right: smp.right,
      tangent: smp.tangent,
      surface: surfType,
      rut,
      bin,
    };
  }

  public applyWheelWear(idx: number, bin: number, slipAmount: number, load: number): void {
    if (idx < 0 || idx >= this.ruts.length) return;
    const cell = this.ruts[idx][bin];
    if (!cell) return;
    const wear = Math.min(0.08, slipAmount * load * 0.000018);
    cell.swept = Math.min(1, cell.swept + wear * 2.4);
    cell.depth = Math.min(1, cell.depth + wear);
    if (cell.depth > 0.04 && this.onRutDarken) {
      this.onRutDarken(idx);
    }
  }
}

function severityFromDeg(absDeg: number): number {
  if (absDeg > 78) return 1;
  if (absDeg > 52) return 2;
  if (absDeg > 34) return 3;
  if (absDeg > 20) return 4;
  if (absDeg > 10) return 5;
  return 6;
}

export function generatePaceNotesFromTrack(track: RallyTrackData): PaceNote[] {
  const notes: PaceNote[] = [];
  const N = track.samples.length;
  const stepM = track.totalLength / N;
  const windowSamples = Math.max(8, Math.round(28 / stepM));
  let i = Math.max(14, Math.round(22 / stepM));
  let prevNoteS = 0;

  while (i < N - windowSamples - 8) {
    let sumAngle = 0;
    let firstHalfAngle = 0;
    let secondHalfAngle = 0;
    let maxCrest = 0;
    const half = Math.floor(windowSamples / 2);

    for (let k = i; k < Math.min(N - 2, i + windowSamples); k++) {
      const t1 = track.samples[k].tangent;
      const t2 = track.samples[k + 1].tangent;
      const crossY = t1.z * t2.x - t1.x * t2.z;
      const dot = Math.max(-1, Math.min(1, t1.x * t2.x + t1.z * t2.z));
      const dAng = Math.sign(crossY) * Math.acos(dot);
      sumAngle += dAng;
      if (k - i < half) firstHalfAngle += dAng;
      else secondHalfAngle += dAng;

      if (t1.y - t2.y > maxCrest) maxCrest = t1.y - t2.y;
    }

    const absDeg = Math.abs(sumAngle) * (180 / Math.PI);
    const dir: 'LEFT' | 'RIGHT' = sumAngle >= 0 ? 'LEFT' : 'RIGHT';
    const sev = severityFromDeg(absDeg);

    // Check if the corner tightens or stays long into the next window
    const entrySev = severityFromDeg(Math.abs(firstHalfAngle) * 2 * (180 / Math.PI));
    const exitSev = severityFromDeg(Math.abs(secondHalfAngle) * 2 * (180 / Math.PI));
    let tightensTo: number | undefined;
    const hazards: string[] = [];

    if (sev <= 4 && exitSev <= entrySev - 1 && exitSev <= 3) {
      tightensTo = exitSev;
      hazards.push('TIGHTENS');
    }

    // Check extended curve sweep
    if (sev <= 5) {
      let tailAngle = 0;
      for (let k = i + windowSamples; k < Math.min(N - 2, i + windowSamples * 2); k++) {
        const t1 = track.samples[k].tangent;
        const t2 = track.samples[k + 1].tangent;
        const crossY = t1.z * t2.x - t1.x * t2.z;
        const dot = Math.max(-1, Math.min(1, t1.x * t2.x + t1.z * t2.z));
        tailAngle += Math.sign(crossY) * Math.acos(dot);
      }
      if (Math.sign(tailAngle) === Math.sign(sumAngle) && Math.abs(tailAngle) * (180 / Math.PI) > 18) {
        hazards.push('LONG');
      }
    }

    if (maxCrest > 0.03) hazards.push('JUMP');
    else if (maxCrest > 0.014) hazards.push('CREST');

    if (sev <= 2) {
      hazards.push("DON'T CUT");
      hazards.push('CAUTION');
    } else if (sev === 3 && track.samples[i].surface !== 'tarmac') {
      hazards.push('KEEP IN');
    }
    if (track.samples[i].surface === 'mud') hazards.push('SLIPPERY');

    if (sev <= 5 || hazards.length > 0) {
      const noteDir = sev === 6 ? ('CENTER' as const) : dir;
      const prev = notes[notes.length - 1];
      const gap = track.samples[i].s - prevNoteS;

      // Avoid repeating an identical callout on the same sweeping curve
      if (prev && prev.dir === noteDir && Math.abs(prev.sev - sev) <= 1 && gap < 82) {
        if (!prev.hazards.includes('LONG') && prev.sev <= 5) {
          prev.hazards = ['LONG', ...prev.hazards].slice(0, 3);
        }
        i += Math.max(8, Math.round(28 / stepM));
        continue;
      }

      let distancePrefix: string | undefined;
      if (prevNoteS > 0) {
        if (gap < 55) distancePrefix = 'INTO';
        else if (gap < 95) distancePrefix = '60';
        else if (gap < 140) distancePrefix = '100';
        else distancePrefix = '150';
      }
      notes.push({
        s: track.samples[i].s,
        dir: noteDir,
        sev,
        tightensTo,
        distancePrefix,
        hazards: hazards.slice(0, 3),
        called: false,
      });
      prevNoteS = track.samples[i].s;
      i += Math.max(12, Math.round(58 / stepM));
    } else {
      i += Math.max(6, Math.round(12 / stepM));
    }
  }

  notes.push({
    s: track.totalLength - 35,
    dir: 'CENTER',
    sev: 6,
    hazards: ['FINISH'],
    called: false,
  });

  return notes;
}

export function formatPaceNoteText(note: PaceNote, style: NoteStyle): string {
  if (note.hazards.includes('FINISH')) return 'OVER FINISH';
  if (note.dir === 'CENTER') {
    const core = note.hazards.includes('JUMP') ? 'BIG JUMP' : 'CREST FLAT';
    return note.distancePrefix ? `${note.distancePrefix} · ${core}` : core;
  }
  const descMap: Record<number, string> = {
    1: 'HAIRPIN',
    2: 'SHARP',
    3: 'MEDIUM',
    4: 'FAST',
    5: 'FLAT',
    6: 'FLAT',
  };
  let base = style === 'numerical' ? `${note.dir} ${note.sev}` : `${descMap[note.sev] || 'FAST'} ${note.dir}`;
  if (note.tightensTo !== undefined && note.tightensTo < note.sev) {
    base += style === 'numerical' ? ` TIGHTENS ${note.tightensTo}` : ` TIGHTENS ${descMap[note.tightensTo] || note.tightensTo}`;
  } else if (note.hazards.includes('LONG')) {
    base += ' LONG';
  }
  if (note.hazards.includes("DON'T CUT")) {
    base += " · DON'T CUT";
  } else if (note.hazards.includes('KEEP IN')) {
    base += ' · KEEP IN';
  } else if (note.hazards.includes('JUMP')) {
    base += ' · JUMP';
  } else if (note.hazards.includes('CREST')) {
    base += ' · CREST';
  }
  return note.distancePrefix ? `${note.distancePrefix} · ${base}` : base;
}

import * as THREE from 'three';
import {
  RALLY_CARS,
  SURFACES,
  TIRE_COMPOUNDS,
  type CarSpec,
  type CompoundType,
  type SurfaceType,
  type TransmissionMode,
} from './stages';
import type { RallyTrackData, TrackQueryResult } from './trackMath';

export interface VehicleSetup {
  suspPct: number;
  gearPct: number;
  brakeBias: number;
  compound: CompoundType;
}

export interface VehicleDamage {
  radiator: number;
  steering: number;
  steeringPullDir: 1 | -1;
  tires: number;
  puncturedWheel: number; // -1 if none, 0..3 otherwise
  suspension: number;
}

export interface WheelSimState {
  comp: number;
  prevComp: number;
  grounded: boolean;
  spinAngle: number;
  angularVel: number;
  slip: number;
  surface: SurfaceType;
  query: TrackQueryResult | null;
  rutPull: number;
}

export interface VehicleInput {
  throttle: number;
  brake: number;
  steer: number;
  handbrake: number;
  clutch: number;
  shiftUp: boolean;
  shiftDown: boolean;
}

// Pre-allocated math scratch objects for zero-GC simulation steps
const _forward = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _totalForce = new THREE.Vector3();
const _totalTorque = new THREE.Vector3();
const _hpWorld = new THREE.Vector3();
const _fSusp = new THREE.Vector3();
const _rVec = new THREE.Vector3();
const _wFwd = new THREE.Vector3();
const _wRight = new THREE.Vector3();
const _ptVel = new THREE.Vector3();
const _crossTmp = new THREE.Vector3();
const _fTire = new THREE.Vector3();
const _tireAppVec = new THREE.Vector3();
const _localT = new THREE.Vector3();
const _localAngAcc = new THREE.Vector3();
const _worldAngAcc = new THREE.Vector3();
const _invQuat = new THREE.Quaternion();
const _dq = new THREE.Quaternion();
const _axisTmp = new THREE.Vector3();
const _prevVel = new THREE.Vector3();
const _acc = new THREE.Vector3();
const _lookMat = new THREE.Matrix4();
const _origin = new THREE.Vector3(0, 0, 0);
const _worldUp = new THREE.Vector3(0, 1, 0);

export const GEAR_RATIOS = [-3.4, 0, 3.85, 2.65, 1.98, 1.54, 1.24, 1.02] as const;

export function getFinalDrive(gearPct: number): number {
  return THREE.MathUtils.lerp(4.85, 3.85, gearPct / 100);
}

export function estimateGearTopSpeedKmh(gear: number, gearPct: number, redline: number): number {
  const ratio = Math.abs(GEAR_RATIOS[gear + 1] || 0) * getFinalDrive(gearPct);
  if (ratio <= 0.001) return 0;
  const tireRad = 0.35;
  const mps = (redline / 60) * (2 * Math.PI * tireRad) / ratio;
  return mps * 3.6;
}

export class VehiclePhysics {
  public readonly pos = new THREE.Vector3(0, 1.0, -4);
  public readonly vel = new THREE.Vector3();
  public readonly quat = new THREE.Quaternion();
  public readonly angVel = new THREE.Vector3();

  public mass = 1280;
  public invMass = 1 / 1280;
  public readonly invInertia = new THREE.Vector3(1 / 1650, 1 / 2500, 1 / 520);
  public carSpec: CarSpec = RALLY_CARS[0];
  public transmission: TransmissionMode = 'auto';

  public setup: VehicleSetup = {
    suspPct: 50,
    gearPct: 50,
    brakeBias: 62,
    compound: 'soft',
  };

  public gear = 1; // -1=R, 0=N, 1..6
  public rpm = 1250;
  public boost = 0;
  public shiftCooldown = 0;
  public autoShiftLockTimer = 0;
  public prevThrottle = 0;
  public prevClutch = 0;
  private clutchKickTimer = 0;
  private flywheelStored = 0;

  public setCarSpec(spec: CarSpec): void {
    this.carSpec = spec;
    this.mass = spec.mass;
    this.invMass = 1 / spec.mass;
    const massRatio = 1280 / spec.mass;
    this.invInertia.set((1 / 1650) * massRatio, (1 / 2500) * massRatio, (1 / 520) * massRatio);
  }

  public readonly wheelHardpoints: THREE.Vector3[] = [
    new THREE.Vector3(-0.92, 0.35, -1.32),
    new THREE.Vector3(0.92, 0.35, -1.32),
    new THREE.Vector3(-0.92, 0.35, 1.32),
    new THREE.Vector3(0.92, 0.35, 1.32),
  ];

  public readonly wheelState: WheelSimState[] = [0, 1, 2, 3].map(() => ({
    comp: 0.16,
    prevComp: 0.16,
    grounded: true,
    spinAngle: 0,
    angularVel: 0,
    slip: 0,
    surface: 'gravel',
    query: null,
    rutPull: 0,
  }));

  public damage: VehicleDamage = {
    radiator: 0,
    steering: 0,
    steeringPullDir: 1,
    tires: 0,
    puncturedWheel: -1,
    suspension: 0,
  };

  public engineTemp = 88;
  public steerAngle = 0;
  public airborneTime = 0;
  public latG = 0;
  public longG = 0;
  public hintTrackIdx = 0;

  public reset(pos: THREE.Vector3, tangent: THREE.Vector3): void {
    this.pos.copy(pos);
    this.pos.y += 0.72;
    this.vel.set(0, 0, 0);
    this.angVel.set(0, 0, 0);
    _lookMat.lookAt(_origin, tangent, _worldUp);
    this.quat.setFromRotationMatrix(_lookMat);
    this.gear = 1;
    this.rpm = 1300;
    this.boost = 0;
    this.shiftCooldown = 0;
    this.autoShiftLockTimer = 0;
    this.airborneTime = 0;
    this.steerAngle = 0;
    this.latG = 0;
    this.longG = 0;
    this.prevThrottle = 0;
    this.prevClutch = 0;
    this.clutchKickTimer = 0;
    this.flywheelStored = 0;
    for (let i = 0; i < 4; i++) {
      this.wheelState[i].comp = 0.16;
      this.wheelState[i].prevComp = 0.16;
      this.wheelState[i].angularVel = 0;
      this.wheelState[i].slip = 0;
      this.wheelState[i].grounded = true;
    }
  }

  public resetDamage(): void {
    this.damage = {
      radiator: 0,
      steering: 0,
      steeringPullDir: 1,
      tires: 0,
      puncturedWheel: -1,
      suspension: 0,
    };
    this.engineTemp = 88;
  }

  public applyDamage(type: 'radiator' | 'steering' | 'tires' | 'suspension', amt: number, rng = Math.random): void {
    if (type === 'radiator') {
      this.damage.radiator = Math.min(100, this.damage.radiator + amt);
    } else if (type === 'steering') {
      if (this.damage.steering < 5) {
        this.damage.steeringPullDir = rng() < 0.5 ? -1 : 1;
      }
      this.damage.steering = Math.min(100, this.damage.steering + amt);
    } else if (type === 'tires') {
      this.damage.tires = Math.min(100, this.damage.tires + amt);
      if (this.damage.tires > 58 && this.damage.puncturedWheel < 0) {
        this.damage.puncturedWheel = Math.floor(rng() * 4);
      }
    } else if (type === 'suspension') {
      this.damage.suspension = Math.min(100, this.damage.suspension + amt);
    }
  }

  public step(
    dt: number,
    input: VehicleInput,
    track: RallyTrackData,
    onImpact?: (strength: number) => void
  ): TrackQueryResult {
    const { throttle, brake, handbrake, steer, clutch, shiftUp, shiftDown } = input;
    _prevVel.copy(this.vel);

    const speed = this.vel.length();
    const maxSteer = THREE.MathUtils.lerp(0.58, 0.25, Math.min(1, speed / 42));
    const tieRodBias = (this.damage.steering / 100) * 0.11 * this.damage.steeringPullDir;
    const targetSteer = steer * maxSteer + tieRodBias;
    this.steerAngle = THREE.MathUtils.lerp(this.steerAngle, targetSteer, Math.min(1, dt * 12.5));

    this.shiftCooldown = Math.max(0, this.shiftCooldown - dt);
    this.autoShiftLockTimer = Math.max(0, this.autoShiftLockTimer - dt);
    this.clutchKickTimer = Math.max(0, this.clutchKickTimer - dt);
    const finalDrive = getFinalDrive(this.setup.gearPct);

    const redline = this.carSpec.redline;
    const clutchEngagement = THREE.MathUtils.clamp(1 - clutch * 1.18, 0, 1);

    // Charge flywheel kinetic energy while clutch is disengaged at high RPM
    if (clutch > 0.35) {
      const targetStored = Math.max(0, (this.rpm - 2200) / Math.max(1000, redline - 2200));
      this.flywheelStored = Math.max(this.flywheelStored, targetStored);
    } else {
      this.flywheelStored = Math.max(0, this.flywheelStored - dt * 2.2);
    }

    // Detect clutch dump / clutch-kick release while revved
    if (this.prevClutch > 0.35 && clutch <= 0.35 && this.rpm > 2800 && this.gear !== 0) {
      this.clutchKickTimer = 0.28;
    }

    // Explicit edge-triggered shift requests always execute immediately (1 gear per impulse)
    if (shiftUp && this.gear < 6) {
      this.gear++;
      this.shiftCooldown = 0.16;
      if (this.transmission === 'auto') this.autoShiftLockTimer = 1.1;
    } else if (shiftDown && this.gear > -1) {
      this.gear--;
      this.shiftCooldown = 0.16;
      if (this.transmission === 'auto') this.autoShiftLockTimer = 1.1;
    } else if (
      this.transmission === 'auto' &&
      this.shiftCooldown <= 0 &&
      this.autoShiftLockTimer <= 0 &&
      clutchEngagement > 0.7
    ) {
      if (this.gear >= 1) {
        if (this.rpm > redline * 0.90 && this.gear < 6 && throttle > 0.15 && speed > 4) {
          this.gear++;
          this.shiftCooldown = 0.28;
        } else if (this.rpm < (throttle > 0.65 ? 3900 : 3000) && this.gear > 1) {
          this.gear--;
          this.shiftCooldown = 0.26;
        }
      }
      if (this.gear === 1 && speed < 2.0 && brake > 0.55 && throttle < 0.1) {
        this.gear = -1;
        this.shiftCooldown = 0.3;
      } else if (this.gear === -1 && throttle > 0.35 && speed < 2.8) {
        this.gear = 1;
        this.shiftCooldown = 0.3;
      }
    }

    const activeRatio = GEAR_RATIOS[this.gear + 1] * finalDrive;
    const avgWheelSpin =
      (this.wheelState[0].angularVel +
        this.wheelState[1].angularVel +
        this.wheelState[2].angularVel +
        this.wheelState[3].angularVel) *
      0.25;
    const wheelRpm = Math.abs(avgWheelSpin * activeRatio) * (60 / (2 * Math.PI));
    const coupledRpm = Math.max(1050 + throttle * 280, wheelRpm + throttle * 260);
    const freeRevRpm = 1200 + throttle * (redline - 1050);
    const blendedTarget = THREE.MathUtils.lerp(freeRevRpm, coupledRpm, this.gear === 0 ? 0 : clutchEngagement);
    const targetRpm = Math.max(1050, Math.min(redline + 120, blendedTarget));
    this.rpm = THREE.MathUtils.lerp(
      this.rpm,
      targetRpm,
      Math.min(1, dt * (clutchEngagement < 0.45 || this.gear === 0 ? 22 : 18))
    );

    const targetBoost = throttle * Math.min(1, Math.max(0, (this.rpm - 2200) / 3300));
    this.boost = THREE.MathUtils.lerp(this.boost, targetBoost, Math.min(1, dt * (throttle > 0.2 ? 4.2 : 8.5)));

    const heatGen = throttle * 4.5 + (this.damage.radiator / 100) * 9.5;
    const cooling = (1 - this.damage.radiator / 130) * (2.6 + speed * 0.16);
    this.engineTemp = THREE.MathUtils.clamp(this.engineTemp + (heatGen - cooling) * dt * 0.65, 82, 132);
    const overheatMult = this.engineTemp > 110 ? Math.max(0.55, 1 - (this.engineTemp - 110) * 0.02) : 1.0;

    const rpmNorm = this.rpm / redline;
    const lowEndFactor = THREE.MathUtils.lerp(0.26, 1.0, THREE.MathUtils.clamp((this.rpm - 1150) / 1700, 0, 1));
    const kickMult = this.clutchKickTimer > 0 ? 1.48 : 1.0;
    const baseTorque =
      (275 + 235 * Math.sin(Math.min(1, rpmNorm * 1.1) * Math.PI)) *
      lowEndFactor *
      (1 + this.boost * 0.44) *
      this.carSpec.powerMult *
      kickMult;
    const flywheelDumpTorque =
      this.clutchKickTimer > 0 && this.gear !== 0
        ? this.flywheelStored * 650 * this.carSpec.powerMult * clutchEngagement
        : 0;
    const revLimiterMult = this.rpm >= redline * 0.96 ? 0.06 : 1.0;
    const activeDriveTorque =
      this.gear === 0
        ? 0
        : baseTorque * throttle * clutchEngagement * overheatMult * revLimiterMult + flywheelDumpTorque;
    const driveWheelTorque = activeDriveTorque * activeRatio * 0.25;
    const engineBrakeWheelTorque =
      this.gear !== 0 && throttle < 0.08 && clutchEngagement > 0.45
        ? Math.min(540, Math.abs(activeRatio) * 34) * clutchEngagement
        : 0;

    _forward.set(0, 0, -1).applyQuaternion(this.quat).normalize();
    _right.set(1, 0, 0).applyQuaternion(this.quat).normalize();
    _up.set(0, 1, 0).applyQuaternion(this.quat).normalize();

    _totalForce.set(0, -9.81 * this.mass, 0);
    _totalTorque.set(0, 0, 0);

    const speedSq = this.vel.lengthSq();
    _totalForce.addScaledVector(this.vel, -0.44 * speed);
    _totalForce.addScaledVector(_up, -0.32 * speedSq);

    const restLength = 0.5;
    const springK = THREE.MathUtils.lerp(24000, 46000, this.setup.suspPct / 100) * (1 - this.damage.suspension * 0.003);
    const damperC = THREE.MathUtils.lerp(2300, 4100, this.setup.suspPct / 100) * (1 - this.damage.suspension * 0.004);
    const tireRad = 0.35;
    let groundedCount = 0;

    for (let i = 0; i < 4; i++) {
      const ws = this.wheelState[i];
      _hpWorld.copy(this.wheelHardpoints[i]).applyQuaternion(this.quat).add(this.pos);
      const q = track.queryPoint(_hpWorld, this.hintTrackIdx);
      ws.query = q;
      ws.surface = q.surface;
      if (i === 0) this.hintTrackIdx = q.idx;

      const distToGround = _hpWorld.y - tireRad - q.groundY;
      if (distToGround < restLength) {
        groundedCount++;
        ws.grounded = true;
        ws.prevComp = ws.comp;
        ws.comp = Math.max(0, Math.min(restLength, restLength - distToGround));
        const compVel = (ws.comp - ws.prevComp) / dt;

        if (ws.comp > restLength * 0.96 && compVel > 4.5) {
          this.applyDamage('suspension', compVel * 1.4);
          this.applyDamage('tires', compVel * 0.9);
          onImpact?.(0.45);
        }

        let fNormal = Math.max(0, ws.comp * springK + compVel * damperC);
        if (this.damage.puncturedWheel === i) {
          fNormal *= 0.85 + 0.15 * Math.sin(ws.spinAngle * 2.0);
        }

        _fSusp.copy(q.normal).multiplyScalar(fNormal);
        _totalForce.add(_fSusp);

        _rVec.copy(_hpWorld).sub(this.pos);
        _crossTmp.crossVectors(_rVec, _fSusp);
        _totalTorque.add(_crossTmp);

        const isFront = i < 2;
        const wSteer = isFront ? this.steerAngle : 0;
        _wFwd.copy(_forward).applyAxisAngle(_up, wSteer).projectOnPlane(q.normal).normalize();
        _wRight.copy(_right).applyAxisAngle(_up, wSteer).projectOnPlane(q.normal).normalize();

        _crossTmp.crossVectors(this.angVel, _rVec);
        _ptVel.copy(this.vel).add(_crossTmp);
        const vLong = _ptVel.dot(_wFwd);
        const vLat = _ptVel.dot(_wRight);

        const frontBias = this.setup.brakeBias / 100;
        const brakeShare = isFront ? frontBias : 1 - frontBias;
        let brakeT = brake * 3400 * brakeShare;
        if (!isFront && handbrake > 0.2) brakeT += handbrake * 4200;

        const surf = SURFACES[q.surface];
        const comp = TIRE_COMPOUNDS[this.setup.compound];
        const compoundMult = comp[q.surface] || 1.0;

        const wheelSurfaceSpeed = ws.angularVel * tireRad;
        const slipRatio = (wheelSurfaceSpeed - vLong) / Math.max(2.5, Math.abs(vLong));
        const slipAngle = Math.atan2(vLat, Math.max(2.2, Math.abs(vLong)));
        const combinedSlip = Math.hypot(slipRatio, slipAngle);
        ws.slip = Math.min(1.5, combinedSlip);

        const sweptBonus = 1.0 + q.rut.swept * 0.14;
        const looseBite = 1.0 + Math.min(0.24, combinedSlip * surf.looseDepth * 0.35);
        const punctureMult = this.damage.puncturedWheel === i ? 0.42 : 1.0;

        const muLong = surf.peakMuLong * compoundMult * sweptBonus * looseBite * punctureMult * this.carSpec.gripMult;
        const muLat =
          surf.peakMuLat *
          compoundMult *
          sweptBonus *
          punctureMult *
          this.carSpec.gripMult *
          (handbrake > 0.2 && !isFront ? 0.38 : 1.0) *
          (this.clutchKickTimer > 0 && !isFront ? 0.72 : 1.0);

        const fLongRaw = Math.tanh(slipRatio * 3.8) * muLong * fNormal;
        const fLatRaw = -Math.tanh(slipAngle * 4.4) * muLat * fNormal;

        const plowDrag =
          surf.rollResist * (1 + q.rut.depth * 0.65 + (this.damage.puncturedWheel === i ? 0.2 : 0)) * fNormal;
        const fRoll = -Math.sign(vLong) * plowDrag;

        const rutPull = q.onRoad ? q.rut.depth * Math.sin(q.lateral * 2.1) * fNormal * 0.08 : 0;
        ws.rutPull = rutPull;

        _fTire
          .set(0, 0, 0)
          .addScaledVector(_wFwd, fLongRaw + fRoll)
          .addScaledVector(_wRight, fLatRaw + rutPull);

        _totalForce.add(_fTire);
        _tireAppVec.copy(_hpWorld).sub(this.pos).addScaledVector(_up, -0.18);
        _crossTmp.crossVectors(_tireAppVec, _fTire);
        _totalTorque.add(_crossTmp);

        const reactionT = fLongRaw * tireRad;
        const resistSign = Math.sign(ws.angularVel || vLong || 0);
        const netWheelT =
          driveWheelTorque - reactionT - resistSign * (brakeT + engineBrakeWheelTorque);
        ws.angularVel += (netWheelT / 1.45) * dt;
        if (handbrake > 0.3 && !isFront) ws.angularVel *= 0.2;
        if (Math.abs(brake) > 0.7 && Math.abs(vLong) < 1.2) ws.angularVel *= 0.5;
        ws.angularVel = THREE.MathUtils.clamp(ws.angularVel, -110, 175);
        ws.spinAngle += ws.angularVel * dt;

        if (q.onRoad && speed > 4) {
          track.applyWheelWear(q.idx, q.bin, ws.slip + Math.abs(brake), fNormal);
        }
      } else {
        ws.grounded = false;
        ws.comp = THREE.MathUtils.lerp(ws.comp, 0, Math.min(1, dt * 10));
        ws.slip = 0;
        ws.angularVel += driveWheelTorque * 0.15 * dt;
        ws.angularVel *= 0.98;
        ws.spinAngle += ws.angularVel * dt;
      }
    }

    const arb = 6800;
    const fDiff = this.wheelState[0].comp - this.wheelState[1].comp;
    const rDiff = this.wheelState[2].comp - this.wheelState[3].comp;
    _totalTorque.addScaledVector(_forward, (fDiff + rDiff) * arb);

    if (groundedCount === 0) this.airborneTime += dt;
    else this.airborneTime = 0;

    this.vel.addScaledVector(_totalForce, this.invMass * dt);
    this.pos.addScaledVector(this.vel, dt);

    _invQuat.copy(this.quat).invert();
    _localT.copy(_totalTorque).applyQuaternion(_invQuat);
    _localAngAcc.set(
      _localT.x * this.invInertia.x,
      _localT.y * this.invInertia.y,
      _localT.z * this.invInertia.z
    );
    _worldAngAcc.copy(_localAngAcc).applyQuaternion(this.quat);
    this.angVel.addScaledVector(_worldAngAcc, dt);
    this.angVel.multiplyScalar(1 - Math.min(0.4, dt * 1.4));

    const angSpeed = this.angVel.length();
    if (angSpeed > 0.0001) {
      _axisTmp.copy(this.angVel).divideScalar(angSpeed);
      _dq.setFromAxisAngle(_axisTmp, angSpeed * dt);
      this.quat.premultiply(_dq).normalize();
    }

    // Tree & gate pillar collisions
    for (let i = 0; i < track.treeColliders.length; i++) {
      const t = track.treeColliders[i];
      const dx = this.pos.x - t.x;
      const dz = this.pos.z - t.z;
      const minD = t.r + 1.15;
      const d2 = dx * dx + dz * dz;
      if (d2 < minD * minD && d2 > 0.0001) {
        const d = Math.sqrt(d2);
        const nx = dx / d;
        const nz = dz / d;
        this.pos.x = t.x + nx * minD;
        this.pos.z = t.z + nz * minD;
        const vn = this.vel.x * nx + this.vel.z * nz;
        if (vn < 0) {
          const impactMag = Math.abs(vn);
          this.vel.x -= 1.42 * vn * nx;
          this.vel.z -= 1.42 * vn * nz;
          this.vel.multiplyScalar(0.75);
          if (impactMag > 4.5) {
            this.applyDamage('radiator', impactMag * 2.2);
            this.applyDamage('steering', impactMag * 2.5);
            this.applyDamage('tires', impactMag * 1.8);
            onImpact?.(Math.min(1, impactMag / 22));
          }
        }
      }
    }

    // Steel roadside barrier collisions (slide cleanly along guardrail inward normal)
    const carBarrierRadius = 1.18;
    for (let i = 0; i < track.barrierSegments.length; i++) {
      const b = track.barrierSegments[i];
      if (this.pos.y < b.minY - 0.8 || this.pos.y > b.maxY + 1.2) continue;
      const vx = b.x2 - b.x1;
      const vz = b.z2 - b.z1;
      const lenSq = vx * vx + vz * vz;
      if (lenSq < 0.0001) continue;
      const tProj = Math.max(
        0,
        Math.min(1, ((this.pos.x - b.x1) * vx + (this.pos.z - b.z1) * vz) / lenSq)
      );
      const cx = b.x1 + vx * tProj;
      const cz = b.z1 + vz * tProj;
      const dx = this.pos.x - cx;
      const dz = this.pos.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 < carBarrierRadius * carBarrierRadius) {
        const sideDot = dx * b.nx + dz * b.nz;
        // Only resolve if car is contacting from road side or slightly penetrating rail face
        if (sideDot < carBarrierRadius && sideDot > -2.2) {
          this.pos.x = cx + b.nx * carBarrierRadius;
          this.pos.z = cz + b.nz * carBarrierRadius;
          const vn = this.vel.x * b.nx + this.vel.z * b.nz;
          if (vn < 0) {
            const impactMag = Math.abs(vn);
            this.vel.x -= 1.28 * vn * b.nx;
            this.vel.z -= 1.28 * vn * b.nz;
            const scrapeDamp = Math.max(0.76, 1 - impactMag * 0.014);
            this.vel.x *= scrapeDamp;
            this.vel.z *= scrapeDamp;
            if (impactMag > 4.2) {
              this.applyDamage('radiator', impactMag * 1.4);
              this.applyDamage('steering', impactMag * 1.6);
              this.applyDamage('tires', impactMag * 1.1);
              onImpact?.(Math.min(1, impactMag / 18));
            }
          }
        }
      }
    }

    const centerQ = track.queryPoint(this.pos, this.hintTrackIdx);
    if (this.pos.y < centerQ.groundY + 0.35) {
      this.pos.y = centerQ.groundY + 0.35;
      if (this.vel.y < 0) this.vel.y *= -0.2;
    }

    _acc.copy(this.vel).sub(_prevVel).divideScalar(Math.max(0.0001, dt * 9.81));
    this.latG = _acc.dot(_right);
    this.longG = _acc.dot(_forward);

    this.prevThrottle = throttle;
    this.prevClutch = clutch;
    return centerQ;
  }
}

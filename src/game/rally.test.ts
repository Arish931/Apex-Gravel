import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { RALLY_CARS, STAGES, calculateStageReward, formatStageTime, getDamageStatus } from './stages';
import { RallyTrackData, generatePaceNotesFromTrack, formatPaceNoteText } from './trackMath';
import { VehiclePhysics, estimateGearTopSpeedKmh, type VehicleInput } from './vehiclePhysics';

const IDLE_INPUT: VehicleInput = {
  throttle: 0,
  brake: 0,
  steer: 0,
  handbrake: 0,
  clutch: 0,
  shiftUp: false,
  shiftDown: false,
};

test('formatStageTime formats mm:ss.cc with zero padding', () => {
  assert.equal(formatStageTime(0), '00:00.00');
  assert.equal(formatStageTime(86.42), '01:26.42');
  assert.equal(formatStageTime(-5), '00:00.00');
});

test('getDamageStatus maps thresholds to OK, WORN, and BROKEN', () => {
  assert.equal(getDamageStatus(0).label, 'OK');
  assert.equal(getDamageStatus(25).label, 'WORN');
  assert.equal(getDamageStatus(75).label, 'BROKEN');
});

test('RallyTrackData builds 1200-segment banked spline and queries road vs off-road', () => {
  const track = new RallyTrackData(STAGES[0]);
  assert.ok(track.totalLength > 1000, 'Stage length should exceed 1000m');
  assert.equal(track.samples.length, 1201);

  const smp = track.samples[10];
  const onRoadQ = track.queryPoint(smp.pos, 10);
  assert.equal(onRoadQ.onRoad, true);
  assert.equal(onRoadQ.surface, 'gravel');

  const offPos = smp.pos.clone().addScaledVector(smp.right, smp.width * 0.5 + 4.0);
  const offRoadQ = track.queryPoint(offPos, 10);
  assert.equal(offRoadQ.onRoad, false);

  const hasBanking = track.samples.some((s) => Math.abs(s.bankRad) > 0.01);
  assert.ok(hasBanking, 'Track corners should compute non-zero superelevation banking');
});

test('generatePaceNotesFromTrack produces realistic corner notes with Finish at end', () => {
  const track = new RallyTrackData(STAGES[0]);
  const notes = generatePaceNotesFromTrack(track);
  assert.ok(notes.length > 5, 'Should generate multiple pace notes along the winding stage');
  const last = notes[notes.length - 1];
  assert.ok(last.hazards.includes('FINISH'));
  assert.equal(formatPaceNoteText(last, 'numerical'), 'OVER FINISH');

  const sampleTurn = {
    s: 100,
    dir: 'LEFT' as const,
    sev: 2,
    distancePrefix: '60',
    tightensTo: 1,
    hazards: ['TIGHTENS', "DON'T CUT", 'CAUTION'],
    called: false,
  };
  assert.equal(formatPaceNoteText(sampleTurn, 'numerical'), "60 · LEFT 2 TIGHTENS 1 · DON'T CUT");
  assert.equal(
    formatPaceNoteText(sampleTurn, 'descriptive'),
    "60 · SHARP LEFT TIGHTENS HAIRPIN · DON'T CUT"
  );

  // Verify no adjacent duplicate (dir, sev) notes closer than 82m
  for (let i = 1; i < notes.length; i++) {
    const a = notes[i - 1];
    const b = notes[i];
    if (a.dir === b.dir && Math.abs(a.sev - b.sev) <= 1 && a.dir !== 'CENTER') {
      assert.ok(b.s - a.s >= 80, `Adjacent similar notes too close: ${a.s} and ${b.s}`);
    }
  }
});

test('VehiclePhysics accelerates forward on throttle and responds to clutch + manual mode', () => {
  const track = new RallyTrackData(STAGES[0]);
  const car = new VehiclePhysics();
  car.setCarSpec(RALLY_CARS[1]);
  assert.equal(car.mass, RALLY_CARS[1].mass);

  const startSmp = track.samples[2];
  car.reset(startSmp.pos, startSmp.tangent);

  // Clutch depressed allows free-revving RPM without driving wheels forward
  for (let i = 0; i < 45; i++) {
    car.step(1 / 60, { ...IDLE_INPUT, throttle: 1, clutch: 1 }, track);
  }
  assert.ok(car.rpm > 4500, `Expected free-rev RPM > 4500 with clutch held, got ${car.rpm}`);
  assert.ok(car.vel.length() < 1.5, `Expected decoupled wheel speed < 1.5 m/s, got ${car.vel.length()}`);

  // Manual mode holds selected gear even at high RPM unless player shifts
  car.transmission = 'manual';
  car.reset(startSmp.pos, startSmp.tangent);
  for (let i = 0; i < 120; i++) {
    car.step(1 / 60, { ...IDLE_INPUT, throttle: 1 }, track);
  }
  assert.equal(car.gear, 1, 'Manual transmission should hold gear 1 without auto-upshift');
  const speedAfterThrottle = car.vel.length();
  assert.ok(speedAfterThrottle > 8, `Expected forward speed > 8 m/s, got ${speedAfterThrottle.toFixed(2)}`);

  // Shift up and down in manual mode
  car.step(1 / 60, { ...IDLE_INPUT, throttle: 1, shiftUp: true }, track);
  assert.equal(car.gear, 2, 'Manual shiftUp should increment to gear 2');
  for (let i = 0; i < 6; i++) car.step(1 / 60, { ...IDLE_INPUT, throttle: 1 }, track);
  car.step(1 / 60, { ...IDLE_INPUT, throttle: 0, shiftDown: true }, track);
  assert.equal(car.gear, 1, 'Manual shiftDown should decrement back to gear 1');

  // Clutch rev + dump launches car forward via stored flywheel energy
  car.reset(startSmp.pos, startSmp.tangent);
  for (let i = 0; i < 40; i++) {
    car.step(1 / 60, { ...IDLE_INPUT, throttle: 1, clutch: 1 }, track);
  }
  assert.ok(car.rpm > 4500);
  for (let i = 0; i < 20; i++) {
    car.step(1 / 60, { ...IDLE_INPUT, throttle: 0.2, clutch: 0 }, track);
  }
  assert.ok(car.vel.length() > 3.5, `Expected clutch dump launch > 3.5 m/s, got ${car.vel.length().toFixed(2)}`);

  // Survive 2 seconds with zero input without falling through terrain or NaN
  const carIdle = new VehiclePhysics();
  carIdle.reset(startSmp.pos, startSmp.tangent);
  for (let i = 0; i < 120; i++) {
    carIdle.step(1 / 60, IDLE_INPUT, track);
  }
  assert.ok(Number.isFinite(carIdle.pos.y));
  assert.ok(carIdle.pos.y >= startSmp.pos.y - 0.5, 'Car should remain grounded on road');
});

test('VehiclePhysics resolves roadside barrier segment collisions without tunneling', () => {
  const track = new RallyTrackData(STAGES[0]);
  const smp = track.samples[15];
  const wallCenter = smp.pos.clone().addScaledVector(smp.right, 4.5);
  const p1 = wallCenter.clone().addScaledVector(smp.tangent, -25);
  const p2 = wallCenter.clone().addScaledVector(smp.tangent, 25);
  track.barrierSegments.push({
    x1: p1.x,
    z1: p1.z,
    x2: p2.x,
    z2: p2.z,
    nx: -smp.right.x,
    nz: -smp.right.z,
    minY: smp.pos.y - 2,
    maxY: smp.pos.y + 4,
  });

  const car = new VehiclePhysics();
  car.reset(smp.pos, smp.tangent);
  car.vel.copy(smp.right).multiplyScalar(14);
  let impactTriggered = false;
  for (let i = 0; i < 45; i++) {
    car.step(1 / 60, IDLE_INPUT, track, (strength) => {
      if (strength > 0.1) impactTriggered = true;
    });
  }
  const signedDistFromWall =
    (car.pos.x - wallCenter.x) * -smp.right.x + (car.pos.z - wallCenter.z) * -smp.right.z;
  assert.ok(signedDistFromWall >= 1.1, `Car tunneled past barrier: dist=${signedDistFromWall.toFixed(2)}`);
  assert.equal(impactTriggered, true, 'Hard barrier impact should trigger collision callback');
});

test('Dynamic track wear increases rut depth and swept grip line', () => {
  const track = new RallyTrackData(STAGES[0]);
  const idx = 20;
  const bin = 6;
  const beforeDepth = track.ruts[idx][bin].depth;
  const beforeSwept = track.ruts[idx][bin].swept;

  track.applyWheelWear(idx, bin, 1.2, 4000);
  assert.ok(track.ruts[idx][bin].depth > beforeDepth);
  assert.ok(track.ruts[idx][bin].swept > beforeSwept);
});

test('Mechanical damage triggers steering pull, radiator overheat, and tire puncture', () => {
  const car = new VehiclePhysics();
  car.applyDamage('steering', 50, () => 0.2);
  assert.equal(car.damage.steering, 50);
  assert.equal(car.damage.steeringPullDir, -1);

  car.applyDamage('tires', 70, () => 0.5);
  assert.ok(car.damage.puncturedWheel >= 0 && car.damage.puncturedWheel <= 3);

  const track = new RallyTrackData(STAGES[0]);
  car.reset(track.samples[2].pos, track.samples[2].tangent);
  car.applyDamage('radiator', 90);
  for (let i = 0; i < 300; i++) {
    car.step(1 / 60, { ...IDLE_INPUT, throttle: 1 }, track);
  }
  assert.ok(car.engineTemp > 95, `Expected engine temp to climb with damaged radiator, got ${car.engineTemp}`);
});

test('calculateStageReward awards base pay, pace bonus, and clean driving bonus', () => {
  const fastClean = calculateStageReward(0, 80.0, 86.0, 95);
  assert.equal(fastClean.basePay, 5000);
  assert.equal(fastClean.cleanBonus, 1200);
  assert.ok(fastClean.timeBonus > 2500);
  assert.equal(fastClean.total, fastClean.basePay + fastClean.timeBonus + fastClean.cleanBonus);

  const slowDamaged = calculateStageReward(2, 130.0, 106.0, 40);
  assert.equal(slowDamaged.basePay, 9000);
  assert.equal(slowDamaged.cleanBonus, 0);
});

test('Close-ratio gearbox enforces realistic speed bands, bogging, Neutral free-rev, Reverse, and Auto shifts', () => {
  const track = new RallyTrackData(STAGES[0]);
  const startSmp = track.samples[2];

  // 1. Speed bands strictly ascend across 1..6 and 1st gear tops out around rally launch speeds (50-75 km/h)
  const g1Top = estimateGearTopSpeedKmh(1, 50, RALLY_CARS[0].redline);
  const g2Top = estimateGearTopSpeedKmh(2, 50, RALLY_CARS[0].redline);
  const g6Top = estimateGearTopSpeedKmh(6, 50, RALLY_CARS[0].redline);
  assert.ok(g1Top >= 52 && g1Top <= 72, `Expected 1st gear top speed ~61 km/h, got ${g1Top.toFixed(1)}`);
  assert.ok(g2Top > g1Top + 20 && g6Top > 200 && g6Top < 255);

  // 2. High-gear bogging: launching in 6th from standstill is much slower than launching in 1st
  const carG1 = new VehiclePhysics();
  carG1.transmission = 'manual';
  carG1.reset(startSmp.pos, startSmp.tangent);
  for (let i = 0; i < 90; i++) carG1.step(1 / 60, { ...IDLE_INPUT, throttle: 1 }, track);

  const carG6 = new VehiclePhysics();
  carG6.transmission = 'manual';
  carG6.reset(startSmp.pos, startSmp.tangent);
  carG6.gear = 6;
  for (let i = 0; i < 90; i++) carG6.step(1 / 60, { ...IDLE_INPUT, throttle: 1 }, track);
  assert.ok(
    carG1.vel.length() > carG6.vel.length() * 2.0,
    `Expected 1st gear launch (${carG1.vel.length().toFixed(1)} m/s) to far out-pull 6th gear bog (${carG6.vel.length().toFixed(1)} m/s)`
  );

  // 3. Neutral (gear 0) free-revs engine without accelerating car
  const carN = new VehiclePhysics();
  carN.transmission = 'manual';
  carN.reset(startSmp.pos, startSmp.tangent);
  carN.gear = 0;
  for (let i = 0; i < 50; i++) carN.step(1 / 60, { ...IDLE_INPUT, throttle: 1 }, track);
  assert.ok(carN.rpm > 5000, `Neutral should free-rev > 5000 RPM, got ${carN.rpm}`);
  assert.ok(carN.vel.length() < 1.2, `Neutral should not drive wheels, got ${carN.vel.length().toFixed(2)}`);

  // 4. Reverse (gear -1) moves car backward along -tangent
  const carR = new VehiclePhysics();
  carR.transmission = 'manual';
  carR.reset(startSmp.pos, startSmp.tangent);
  carR.gear = -1;
  for (let i = 0; i < 60; i++) carR.step(1 / 60, { ...IDLE_INPUT, throttle: 1 }, track);
  assert.ok(carR.vel.dot(startSmp.tangent) < -4, 'Reverse gear should drive backward');

  // 5. Auto transmission upshifts from 1st to 2nd+ under sustained full throttle
  const carAuto = new VehiclePhysics();
  carAuto.transmission = 'auto';
  carAuto.reset(startSmp.pos, startSmp.tangent);
  for (let i = 0; i < 240; i++) carAuto.step(1 / 60, { ...IDLE_INPUT, throttle: 1 }, track);
  assert.ok(carAuto.gear >= 2, `Auto mode should upshift past 1st gear, got gear ${carAuto.gear}`);
});

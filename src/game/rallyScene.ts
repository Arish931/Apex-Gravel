import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { RALLY_CARS, SURFACES, type CarSpec, type StageDefinition } from './stages';
import type { PaceNote, RallyTrackData } from './trackMath';

export interface StageAtmosphere {
  group: THREE.Group;
  sky: Sky;
  cloudDome: THREE.Mesh;
  cloudMat: THREE.MeshBasicMaterial;
  cloudTexByWeather: Record<'golden' | 'rain' | 'snow', THREE.CanvasTexture>;
  horizonRing: THREE.Mesh;
  horizonMat: THREE.MeshLambertMaterial;
  groundSkirt: THREE.Mesh;
  skirtMat: THREE.MeshLambertMaterial;
  update: (cameraPos: THREE.Vector3, dt: number) => void;
  dispose: () => void;
}

function createProceduralCloudTexture(weather: 'golden' | 'rain' | 'snow'): THREE.CanvasTexture {
  const w = 1024;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const rand = makeSeededRandom(weather === 'golden' ? 101 : weather === 'rain' ? 202 : 303);

  ctx.clearRect(0, 0, w, h);

  if (weather === 'snow') {
    // High-altitude twilight stars near zenith (top 55% of dome texture)
    for (let i = 0; i < 220; i++) {
      const sx = rand() * w;
      const sy = rand() * (h * 0.58);
      const r = 0.7 + rand() * 1.4;
      const alpha = (1 - sy / (h * 0.62)) * (0.35 + rand() * 0.55);
      ctx.fillStyle = `rgba(225, 236, 255, ${alpha.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Soft layered cloud banks (denser for rain storm, wispy golden puffs for golden hour)
  const bankCount = weather === 'rain' ? 150 : weather === 'golden' ? 95 : 70;
  for (let i = 0; i < bankCount; i++) {
    const cx = rand() * w;
    const cy = h * (weather === 'rain' ? 0.14 + rand() * 0.68 : 0.18 + rand() * 0.56);
    const rx = (weather === 'rain' ? 90 : 65) + rand() * 120;
    const ry = rx * (0.28 + rand() * 0.22);

    const drawCloudPuff = (px: number) => {
      const grad = ctx.createRadialGradient(px, cy, rx * 0.08, px, cy, rx);
      if (weather === 'golden') {
        grad.addColorStop(0, 'rgba(255, 232, 198, 0.44)');
        grad.addColorStop(0.45, 'rgba(255, 198, 145, 0.22)');
        grad.addColorStop(1, 'rgba(255, 175, 120, 0)');
      } else if (weather === 'rain') {
        const dark = rand() > 0.45;
        grad.addColorStop(0, dark ? 'rgba(54, 66, 80, 0.62)' : 'rgba(104, 118, 134, 0.48)');
        grad.addColorStop(0.55, 'rgba(70, 82, 98, 0.28)');
        grad.addColorStop(1, 'rgba(58, 70, 84, 0)');
      } else {
        grad.addColorStop(0, 'rgba(124, 144, 182, 0.34)');
        grad.addColorStop(0.5, 'rgba(84, 98, 136, 0.18)');
        grad.addColorStop(1, 'rgba(42, 54, 84, 0)');
      }
      ctx.save();
      ctx.translate(px, cy);
      ctx.scale(1, ry / rx);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, rx, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };

    // Wrap horizontally so cylindrical UV seam is invisible
    drawCloudPuff(cx);
    if (cx < rx) drawCloudPuff(cx + w);
    if (cx > w - rx) drawCloudPuff(cx - w);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

export function createStageAtmosphere(): StageAtmosphere {
  const group = new THREE.Group();

  const sky = new Sky();
  sky.scale.setScalar(4200);
  (sky.material as THREE.ShaderMaterial).depthWrite = false;
  group.add(sky);

  const cloudTexByWeather = {
    golden: createProceduralCloudTexture('golden'),
    rain: createProceduralCloudTexture('rain'),
    snow: createProceduralCloudTexture('snow'),
  };

  const cloudGeo = new THREE.SphereGeometry(2800, 32, 18, 0, Math.PI * 2, 0, Math.PI * 0.56);
  const cloudMat = new THREE.MeshBasicMaterial({
    map: cloudTexByWeather.golden,
    side: THREE.BackSide,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
    fog: false,
  });
  const cloudDome = new THREE.Mesh(cloudGeo, cloudMat);
  cloudDome.renderOrder = 1;
  group.add(cloudDome);

  // Distant mountain horizon ridge ring around the entire valley
  const ringGeo = new THREE.CylinderGeometry(2050, 2250, 340, 72, 4, true);
  const posAttr = ringGeo.attributes.position as THREE.BufferAttribute;
  const ringColors: number[] = [];
  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const y = posAttr.getY(i);
    const z = posAttr.getZ(i);
    const angle = Math.atan2(z, x);
    const normY = (y + 170) / 340; // 0 at base, 1 at top
    if (normY > 0.15) {
      const peak =
        Math.sin(angle * 7 + 0.4) * 62 +
        Math.sin(angle * 15 + 1.8) * 34 +
        Math.cos(angle * 23) * 18 +
        55;
      posAttr.setY(i, -40 + normY * (140 + peak));
    } else {
      posAttr.setY(i, -40);
    }
    const shade = 0.55 + normY * 0.45;
    ringColors.push(shade, shade, shade);
  }
  ringGeo.setAttribute('color', new THREE.Float32BufferAttribute(ringColors, 3));
  ringGeo.computeVertexNormals();
  const horizonMat = new THREE.MeshLambertMaterial({
    color: 0x5c6b58,
    vertexColors: true,
    side: THREE.BackSide,
    fog: true,
  });
  const horizonRing = new THREE.Mesh(ringGeo, horizonMat);
  horizonRing.position.set(0, 0, -700);
  group.add(horizonRing);

  // Seamless infinite-feeling horizon ground skirt beneath all terrain
  const skirtGeo = new THREE.CircleGeometry(4200, 48);
  skirtGeo.rotateX(-Math.PI / 2);
  const skirtMat = new THREE.MeshLambertMaterial({
    color: 0x425630,
    fog: true,
  });
  const groundSkirt = new THREE.Mesh(skirtGeo, skirtMat);
  groundSkirt.position.set(0, -24, 0);
  group.add(groundSkirt);

  return {
    group,
    sky,
    cloudDome,
    cloudMat,
    cloudTexByWeather,
    horizonRing,
    horizonMat,
    groundSkirt,
    skirtMat,
    update: (cameraPos: THREE.Vector3, dt: number) => {
      sky.position.copy(cameraPos);
      cloudDome.position.copy(cameraPos);
      cloudDome.rotation.y += dt * 0.0045;
      groundSkirt.position.x = cameraPos.x;
      groundSkirt.position.z = cameraPos.z;
    },
    dispose: () => {
      cloudGeo.dispose();
      cloudMat.dispose();
      Object.values(cloudTexByWeather).forEach((t) => t.dispose());
      ringGeo.dispose();
      horizonMat.dispose();
      skirtGeo.dispose();
      skirtMat.dispose();
    },
  };
}

export function configureStageAtmosphere(atmo: StageAtmosphere, stage: StageDefinition): void {
  const uniforms = (atmo.sky.material as THREE.ShaderMaterial).uniforms;
  const skySun = stage.sunDir.clone();
  if (stage.id === 0) {
    // Golden hour clear sky with warm horizon scatter
    uniforms['turbidity'].value = 5.2;
    uniforms['rayleigh'].value = 2.1;
    uniforms['mieCoefficient'].value = 0.005;
    uniforms['mieDirectionalG'].value = 0.84;
    skySun.set(0.75, 0.14, -0.64).normalize();
    atmo.cloudMat.opacity = 0.9;
    atmo.horizonMat.color.setHex(0x635b4c);
    atmo.skirtMat.color.setHex(0x4b5835);
  } else if (stage.id === 1) {
    // Moody stormy overcast sky
    uniforms['turbidity'].value = 10.0;
    uniforms['rayleigh'].value = 0.48;
    uniforms['mieCoefficient'].value = 0.016;
    uniforms['mieDirectionalG'].value = 0.58;
    skySun.set(-0.5, 0.055, -0.7).normalize();
    atmo.cloudMat.opacity = 0.96;
    atmo.horizonMat.color.setHex(0x3a4754);
    atmo.skirtMat.color.setHex(0x2d3b24);
  } else {
    // Alpine crisp twilight / dusk sky
    uniforms['turbidity'].value = 2.6;
    uniforms['rayleigh'].value = 2.9;
    uniforms['mieCoefficient'].value = 0.004;
    uniforms['mieDirectionalG'].value = 0.78;
    skySun.set(0.4, 0.025, -0.9).normalize();
    atmo.cloudMat.opacity = 0.95;
    atmo.horizonMat.color.setHex(0x3e4c62);
    atmo.skirtMat.color.setHex(0x889cb4);
  }
  uniforms['sunPosition'].value.copy(skySun.multiplyScalar(4500));
  atmo.cloudMat.map = atmo.cloudTexByWeather[stage.weather];
  atmo.cloudMat.needsUpdate = true;
}

export function createStageSky(): Sky {
  const sky = new Sky();
  sky.scale.setScalar(4200);
  (sky.material as THREE.ShaderMaterial).depthWrite = false;
  return sky;
}

export function configureStageSky(sky: Sky, stage: StageDefinition): void {
  const uniforms = (sky.material as THREE.ShaderMaterial).uniforms;
  const skySun = stage.sunDir.clone();
  if (stage.id === 0) {
    uniforms['turbidity'].value = 5.2;
    uniforms['rayleigh'].value = 2.1;
    uniforms['mieCoefficient'].value = 0.005;
    uniforms['mieDirectionalG'].value = 0.84;
    skySun.set(0.75, 0.14, -0.64).normalize();
  } else if (stage.id === 1) {
    uniforms['turbidity'].value = 10.0;
    uniforms['rayleigh'].value = 0.48;
    uniforms['mieCoefficient'].value = 0.016;
    uniforms['mieDirectionalG'].value = 0.58;
    skySun.set(-0.5, 0.055, -0.7).normalize();
  } else {
    uniforms['turbidity'].value = 2.6;
    uniforms['rayleigh'].value = 2.9;
    uniforms['mieCoefficient'].value = 0.004;
    uniforms['mieDirectionalG'].value = 0.78;
    skySun.set(0.4, 0.025, -0.9).normalize();
  }
  uniforms['sunPosition'].value.copy(skySun.multiplyScalar(4500));
}

export function detectSoftwareGl(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function makeSeededRandom(seedInit: number): () => number {
  let seed = seedInit;
  return () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}

export function createRoadMicroBumpTexture(anisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const d = img.data;
  const rand = makeSeededRandom(1337);
  for (let i = 0; i < d.length; i += 4) {
    const v = Math.floor(90 + rand() * 145);
    d[i] = v;
    d[i + 1] = v;
    d[i + 2] = v;
    d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 160);
  tex.anisotropy = Math.max(1, anisotropy);
  return tex;
}

export function createRoadSurfaceTexture(anisotropy: number): THREE.CanvasTexture {
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const rand = makeSeededRandom(4242);

  // Neutral bright base so Three.js vertexColors tint gravel/tarmac/mud/snow faithfully
  ctx.fillStyle = '#e0e0e0';
  ctx.fillRect(0, 0, w, h);

  // Muddy / earthy outer shoulder ditches
  const leftDitch = ctx.createLinearGradient(0, 0, 52, 0);
  leftDitch.addColorStop(0, 'rgba(54, 46, 38, 0.72)');
  leftDitch.addColorStop(0.7, 'rgba(92, 80, 68, 0.35)');
  leftDitch.addColorStop(1, 'rgba(224, 224, 224, 0)');
  ctx.fillStyle = leftDitch;
  ctx.fillRect(0, 0, 52, h);

  const rightDitch = ctx.createLinearGradient(w - 52, 0, w, 0);
  rightDitch.addColorStop(0, 'rgba(224, 224, 224, 0)');
  rightDitch.addColorStop(0.3, 'rgba(92, 80, 68, 0.35)');
  rightDitch.addColorStop(1, 'rgba(54, 46, 38, 0.72)');
  ctx.fillStyle = rightDitch;
  ctx.fillRect(w - 52, 0, 52, h);

  // Distinct compacted dual tire track ruts
  const drawRutBand = (cx: number, bw: number) => {
    const grad = ctx.createLinearGradient(cx - bw, 0, cx + bw, 0);
    grad.addColorStop(0, 'rgba(130, 122, 114, 0)');
    grad.addColorStop(0.35, 'rgba(115, 108, 100, 0.28)');
    grad.addColorStop(0.5, 'rgba(96, 90, 84, 0.38)');
    grad.addColorStop(0.65, 'rgba(115, 108, 100, 0.28)');
    grad.addColorStop(1, 'rgba(130, 122, 114, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(cx - bw, 0, bw * 2, h);
  };
  drawRutBand(w * 0.35, 36);
  drawRutBand(w * 0.65, 36);

  // Subtle loose center crown ridge
  const crownGrad = ctx.createLinearGradient(w * 0.44, 0, w * 0.56, 0);
  crownGrad.addColorStop(0, 'rgba(255,255,255,0)');
  crownGrad.addColorStop(0.5, 'rgba(255,255,255,0.16)');
  crownGrad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = crownGrad;
  ctx.fillRect(w * 0.44, 0, w * 0.12, h);

  // Crisp rally edge boundary lines (white/pale-amber)
  ctx.fillStyle = 'rgba(252, 246, 224, 0.86)';
  ctx.fillRect(46, 0, 9, h);
  ctx.fillRect(w - 55, 0, 9, h);

  // Longitudinal tire tread striations inside ruts
  ctx.strokeStyle = 'rgba(70, 65, 60, 0.14)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 42; i++) {
    const xBase = (i % 2 === 0 ? w * 0.35 : w * 0.65) + (rand() - 0.5) * 32;
    const y0 = rand() * h;
    const len = 18 + rand() * 38;
    ctx.beginPath();
    ctx.moveTo(xBase, y0);
    ctx.lineTo(xBase + (rand() - 0.5) * 2, y0 + len);
    ctx.stroke();
  }

  // Dense gravel grain noise & micro-stones across surface
  for (let i = 0; i < 11000; i++) {
    const px = rand() * w;
    const py = rand() * h;
    const sz = 1 + rand() * 2.4;
    const bright = rand() > 0.48;
    ctx.fillStyle = bright
      ? `rgba(255, 255, 255, ${(0.06 + rand() * 0.16).toFixed(2)})`
      : `rgba(38, 34, 30, ${(0.08 + rand() * 0.18).toFixed(2)})`;
    ctx.fillRect(px, py, sz, sz);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 130);
  tex.anisotropy = Math.max(1, anisotropy);
  return tex;
}

function createCurbTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const stripes = 4;
  const hStep = 128 / stripes;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#e32419' : '#f3f5f8';
    ctx.fillRect(0, i * hStep, 128, hStep);
  }
  // Subtle rubber scuffing
  const rand = makeSeededRandom(881);
  for (let i = 0; i < 240; i++) {
    ctx.fillStyle = `rgba(20,22,26,${(0.05 + rand() * 0.12).toFixed(2)})`;
    ctx.fillRect(rand() * 128, rand() * 128, 3, 2);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 5);
  tex.anisotropy = Math.max(1, anisotropy);
  return tex;
}

function createChevronTexture(dir: 'LEFT' | 'RIGHT', anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#14171e';
  ctx.fillRect(0, 0, 256, 128);
  ctx.strokeStyle = '#ff4d00';
  ctx.lineWidth = 6;
  ctx.strokeRect(4, 4, 248, 120);

  const pointingRight = dir === 'RIGHT';
  [44, 118, 192].forEach((cx, idx) => {
    ctx.fillStyle = idx % 2 === 0 ? '#ff4d00' : '#ffffff';
    ctx.beginPath();
    if (pointingRight) {
      ctx.moveTo(cx - 24, 22);
      ctx.lineTo(cx + 4, 22);
      ctx.lineTo(cx + 32, 64);
      ctx.lineTo(cx + 4, 106);
      ctx.lineTo(cx - 24, 106);
      ctx.lineTo(cx + 4, 64);
    } else {
      ctx.moveTo(cx + 24, 22);
      ctx.lineTo(cx - 4, 22);
      ctx.lineTo(cx - 32, 64);
      ctx.lineTo(cx - 4, 106);
      ctx.lineTo(cx + 24, 106);
      ctx.lineTo(cx - 4, 64);
    }
    ctx.closePath();
    ctx.fill();
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.max(1, anisotropy);
  return tex;
}

function createDistanceMarkerTexture(label: string, anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#f2efe4';
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = '#ff4d00';
  ctx.fillRect(0, 0, 128, 24);
  ctx.strokeStyle = '#1d2128';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, 122, 122);

  ctx.fillStyle = '#111317';
  ctx.font = 'bold 34px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 64, 78);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.max(1, anisotropy);
  return tex;
}

function createBarkTexture(isBirch: boolean): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const rand = makeSeededRandom(isBirch ? 909 : 303);

  ctx.fillStyle = isBirch ? '#d8d5cc' : '#4a3220';
  ctx.fillRect(0, 0, 128, 128);

  if (isBirch) {
    for (let i = 0; i < 65; i++) {
      ctx.fillStyle = rand() > 0.35 ? '#262523' : '#8c887e';
      ctx.fillRect(rand() * 110, rand() * 124, 10 + rand() * 26, 2 + rand() * 3);
    }
  } else {
    for (let i = 0; i < 95; i++) {
      ctx.fillStyle = rand() > 0.45 ? '#2e1d11' : '#5e422c';
      ctx.fillRect(rand() * 124, rand() * 110, 2 + rand() * 4, 12 + rand() * 36);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function createCarLiveryTexture(anisotropy: number, spec: CarSpec): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  // Primary car livery base
  ctx.fillStyle = spec.primaryHex;
  ctx.fillRect(0, 0, 512, 512);

  // Carbon slate lower rocker band
  ctx.fillStyle = '#151820';
  ctx.fillRect(0, 390, 512, 122);

  // Diagonal motorsport white & accent racing slashes
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(0, 310);
  ctx.lineTo(512, 130);
  ctx.lineTo(512, 196);
  ctx.lineTo(0, 376);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = spec.accentHex;
  ctx.beginPath();
  ctx.moveTo(0, 382);
  ctx.lineTo(512, 202);
  ctx.lineTo(512, 224);
  ctx.lineTo(0, 404);
  ctx.closePath();
  ctx.fill();

  // Door Number Plate
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(168, 126, 176, 152);
  ctx.strokeStyle = '#111317';
  ctx.lineWidth = 8;
  ctx.strokeRect(168, 126, 176, 152);
  ctx.fillStyle = spec.primaryHex;
  ctx.fillRect(172, 130, 168, 32);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 18px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(spec.name.slice(0, 14), 256, 152);

  ctx.fillStyle = '#111317';
  ctx.font = '900 94px sans-serif';
  ctx.fillText(spec.numberLabel, 256, 254);

  // Sponsor geometric accents
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 22px monospace';
  ctx.fillText('GROUP-R // TELEMETRY', 256, 444);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.max(1, anisotropy);
  return tex;
}

function createWindshieldBannerTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#111317';
  ctx.fillRect(0, 0, 256, 64);
  ctx.fillStyle = '#ff4d00';
  ctx.fillRect(0, 52, 256, 12);
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 28px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('APEX GRAVEL', 128, 30);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.max(1, anisotropy);
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 10, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.78)');
  grad.addColorStop(0.62, 'rgba(0, 0, 0, 0.36)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createTireTreadBumpTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 64, 64);
  ctx.fillStyle = '#202020';
  for (let y = 0; y < 64; y += 8) {
    ctx.fillRect(0, y, 28, 3);
    ctx.fillRect(36, y + 4, 28, 3);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 6);
  return tex;
}

function displaceFoliageGeometry(
  geo: THREE.BufferGeometry,
  radialAmp: number,
  yAmp: number,
  seed: number
): THREE.BufferGeometry {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const r = Math.hypot(x, z);
    if (r < 0.04) continue;
    const angle = Math.atan2(z, x);
    const wave =
      Math.sin(angle * 5 + y * 1.4 + seed) * 0.6 +
      Math.cos(angle * 3 - y * 2.1 + seed * 1.7) * 0.4;
    const scaleR = 1 + wave * radialAmp;
    pos.setXYZ(i, x * scaleR, y + Math.sin(angle * 4 + seed) * yAmp, z * scaleR);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

export interface WheelVisual {
  steerPivot: THREE.Group;
  spinGroup: THREE.Group;
  baseX: number;
  baseZ: number;
  front: boolean;
}

export class RallyCarVisual {
  public readonly root = new THREE.Group();
  public readonly chassis = new THREE.Group();
  public readonly spot: THREE.SpotLight;
  public readonly beamL: THREE.Mesh;
  public readonly beamR: THREE.Mesh;
  public readonly brakeMat: THREE.MeshStandardMaterial;
  public readonly brakePointLight: THREE.PointLight;
  public readonly flameL: THREE.Mesh;
  public readonly flameR: THREE.Mesh;
  public readonly contactShadow: THREE.Mesh;
  public readonly wheels: WheelVisual[] = [];
  private readonly cockpitHiddenParts: THREE.Object3D[] = [];
  private readonly bodyMat: THREE.MeshPhysicalMaterial;
  private readonly liveryMat: THREE.MeshPhysicalMaterial;
  private readonly rimMat: THREE.MeshStandardMaterial;
  private readonly anisotropy: number;
  private liveryTex: THREE.CanvasTexture;
  private readonly bannerTex: THREE.CanvasTexture;
  private readonly treadBump: THREE.CanvasTexture;
  private backfireTimer = 0;

  constructor(anisotropy = 4, initialSpec: CarSpec = RALLY_CARS[0]) {
    this.root.add(this.chassis);
    this.anisotropy = anisotropy;

    this.liveryTex = createCarLiveryTexture(anisotropy, initialSpec);
    this.bannerTex = createWindshieldBannerTexture(anisotropy);
    this.treadBump = createTireTreadBumpTexture();

    this.bodyMat = new THREE.MeshPhysicalMaterial({
      color: initialSpec.primaryHex,
      roughness: 0.24,
      metalness: 0.28,
      clearcoat: 0.92,
      clearcoatRoughness: 0.12,
      envMapIntensity: 1.35,
    });
    const bodyMat = this.bodyMat;
    this.liveryMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      map: this.liveryTex,
      roughness: 0.24,
      metalness: 0.24,
      clearcoat: 0.9,
      clearcoatRoughness: 0.12,
      envMapIntensity: 1.35,
    });
    const liveryMat = this.liveryMat;
    const trimMat = new THREE.MeshStandardMaterial({ color: 0xf4f6f9, roughness: 0.34, metalness: 0.16 });
    const carbonMat = new THREE.MeshStandardMaterial({ color: 0x15181f, roughness: 0.62, metalness: 0.28 });
    const chromeMat = new THREE.MeshStandardMaterial({ color: 0xdce2ea, roughness: 0.14, metalness: 0.94 });
    const caliperMat = new THREE.MeshStandardMaterial({ color: 0xe6192e, roughness: 0.35, metalness: 0.35 });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0x101c2a,
      roughness: 0.08,
      metalness: 0.12,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      envMapIntensity: 1.4,
      transparent: true,
      opacity: 0.86,
    });
    this.rimMat = new THREE.MeshStandardMaterial({
      color: initialSpec.rimHex,
      metalness: 0.78,
      roughness: 0.22,
    });

    // 1. Primary Sculpted Lower Hull (ExtrudeGeometry coupe/hatch silhouette)
    const hullShape = new THREE.Shape();
    hullShape.moveTo(-2.14, 0.2);
    hullShape.lineTo(2.14, 0.2);
    hullShape.lineTo(2.16, 0.62);
    hullShape.lineTo(1.75, 0.72);
    hullShape.lineTo(1.1, 0.76);
    hullShape.lineTo(-1.02, 0.74);
    hullShape.lineTo(-1.86, 0.68);
    hullShape.lineTo(-2.16, 0.52);
    hullShape.closePath();

    const hullGeo = new THREE.ExtrudeGeometry(hullShape, {
      depth: 1.84,
      bevelEnabled: true,
      bevelThickness: 0.06,
      bevelSize: 0.05,
      bevelSegments: 2,
    });
    hullGeo.center();
    hullGeo.rotateY(Math.PI / 2);
    const lowerBody = new THREE.Mesh(hullGeo, bodyMat);
    lowerBody.position.set(0, 0.48, 0);
    lowerBody.castShadow = true;
    lowerBody.receiveShadow = true;
    this.chassis.add(lowerBody);

    // 2. Crisp Motorsport Livery Door Panels + Hood Stripe + Grille
    const doorGeo = new THREE.BoxGeometry(0.05, 0.44, 1.56);
    const doorL = new THREE.Mesh(doorGeo, liveryMat);
    doorL.position.set(-0.97, 0.48, 0.02);
    const doorR = new THREE.Mesh(doorGeo, liveryMat);
    doorR.position.set(0.97, 0.48, 0.02);

    const hoodStripe = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.03, 1.1), trimMat);
    hoodStripe.position.set(0, 0.76, -1.34);

    const grille = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.22, 0.08), carbonMat);
    grille.position.set(0, 0.38, -2.18);
    this.chassis.add(doorL, doorR, hoodStripe, grille);

    // 3. Carbon Front Splitter, Side Skirts & Finned Rear Diffuser
    const splitter = new THREE.Mesh(new THREE.BoxGeometry(2.08, 0.07, 0.56), carbonMat);
    splitter.position.set(0, 0.2, -1.98);
    const skirtGeo = new THREE.BoxGeometry(0.14, 0.11, 2.08);
    const skirtL = new THREE.Mesh(skirtGeo, carbonMat);
    skirtL.position.set(-1.0, 0.22, 0);
    const skirtR = new THREE.Mesh(skirtGeo, carbonMat);
    skirtR.position.set(1.0, 0.22, 0);

    const diffuser = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.18, 0.26), carbonMat);
    diffuser.position.set(0, 0.24, 2.08);
    this.chassis.add(splitter, skirtL, skirtR, diffuser);
    [-0.55, -0.2, 0.2, 0.55].forEach((fx) => {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.16, 0.28), carbonMat);
      fin.position.set(fx, 0.22, 2.12);
      this.chassis.add(fin);
    });

    // 4. Sculpted Widebody Flared Wheel Arches (Cylinder half-arch curving cleanly over each wheel)
    const archGeo = new THREE.CylinderGeometry(0.47, 0.5, 0.24, 14, 1, false, 0, Math.PI);
    archGeo.rotateZ(Math.PI / 2);
    [
      { x: -0.97, z: -1.32 },
      { x: 0.97, z: -1.32 },
      { x: -0.97, z: 1.32 },
      { x: 0.97, z: 1.32 },
    ].forEach((ap) => {
      const arch = new THREE.Mesh(archGeo, carbonMat);
      arch.position.set(ap.x, 0.36, ap.z);
      arch.castShadow = true;
      this.chassis.add(arch);
    });

    // 5. Sloped WRC Cabin Glass + Windshield Sun-Banner + Roof + Hood & Roof Scoops
    const cabinShape = new THREE.Shape();
    cabinShape.moveTo(-0.92, 0);
    cabinShape.lineTo(1.08, 0);
    cabinShape.lineTo(0.7, 0.49);
    cabinShape.lineTo(-0.56, 0.49);
    cabinShape.closePath();
    const cabinGeo = new THREE.ExtrudeGeometry(cabinShape, {
      depth: 1.48,
      bevelEnabled: true,
      bevelThickness: 0.04,
      bevelSize: 0.04,
      bevelSegments: 2,
    });
    cabinGeo.center();
    cabinGeo.rotateY(Math.PI / 2);
    const cabin = new THREE.Mesh(cabinGeo, glassMat);
    cabin.position.set(0, 0.95, 0.14);

    const roof = new THREE.Mesh(new THREE.BoxGeometry(1.44, 0.07, 1.34), bodyMat);
    roof.position.set(0, 1.21, 0.16);
    const roofScoop = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.11, 0.54), carbonMat);
    roofScoop.position.set(0, 1.29, -0.14);

    const bannerMat = new THREE.MeshStandardMaterial({ map: this.bannerTex, roughness: 0.3 });
    const banner = new THREE.Mesh(new THREE.PlaneGeometry(1.38, 0.16), bannerMat);
    banner.position.set(0, 1.15, -0.51);
    banner.rotation.x = -0.68;

    const hoodScoop = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.1, 0.66), carbonMat);
    hoodScoop.position.set(0, 0.78, -1.18);
    this.chassis.add(cabin, roof, roofScoop, banner, hoodScoop);
    this.cockpitHiddenParts.push(cabin, roof, roofScoop, banner);

    // 6. Multi-Element Rear Rally Wing + Uprights + 4 Rally Mudflaps
    const wingPlate = new THREE.Mesh(new THREE.BoxGeometry(1.98, 0.07, 0.44), carbonMat);
    wingPlate.position.set(0, 1.3, 2.0);
    wingPlate.rotation.x = 0.08;
    const wingLower = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.05, 0.26), bodyMat);
    wingLower.position.set(0, 1.08, 1.98);
    const wingSideGeo = new THREE.BoxGeometry(0.06, 0.56, 0.48);
    const wingSideL = new THREE.Mesh(wingSideGeo, bodyMat);
    wingSideL.position.set(-0.97, 1.06, 2.0);
    const wingSideR = new THREE.Mesh(wingSideGeo, bodyMat);
    wingSideR.position.set(0.97, 1.06, 2.0);
    const strutGeo = new THREE.BoxGeometry(0.06, 0.56, 0.18);
    const strutL = new THREE.Mesh(strutGeo, carbonMat);
    strutL.position.set(-0.42, 1.0, 1.98);
    const strutR = new THREE.Mesh(strutGeo, carbonMat);
    strutR.position.set(0.42, 1.0, 1.98);
    this.chassis.add(wingPlate, wingLower, wingSideL, wingSideR, strutL, strutR);

    // Mudflaps behind all 4 wheels
    const flapGeo = new THREE.BoxGeometry(0.32, 0.24, 0.035);
    [
      { x: -0.94, z: -0.9 },
      { x: 0.94, z: -0.9 },
      { x: -0.94, z: 1.72 },
      { x: 0.94, z: 1.72 },
    ].forEach((fp) => {
      const flap = new THREE.Mesh(flapGeo, bodyMat);
      flap.position.set(fp.x, 0.22, fp.z);
      this.chassis.add(flap);
    });

    // 7. Dual Exhaust Pipes + Additive Backfire Flame Cones
    const exProfile = [
      new THREE.Vector2(0.055, 0),
      new THREE.Vector2(0.062, 0.22),
      new THREE.Vector2(0.052, 0.24),
    ];
    const exhaustGeo = new THREE.LatheGeometry(exProfile, 12);
    exhaustGeo.rotateX(Math.PI / 2);
    const exL = new THREE.Mesh(exhaustGeo, chromeMat);
    exL.position.set(-0.44, 0.25, 2.04);
    const exR = new THREE.Mesh(exhaustGeo, chromeMat);
    exR.position.set(0.44, 0.25, 2.04);

    const flameGeo = new THREE.ConeGeometry(0.09, 0.52, 10);
    flameGeo.rotateX(Math.PI / 2);
    const flameMat = new THREE.MeshBasicMaterial({
      color: 0xff7b1c,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.flameL = new THREE.Mesh(flameGeo, flameMat);
    this.flameL.position.set(-0.44, 0.25, 2.48);
    this.flameL.visible = false;
    this.flameR = new THREE.Mesh(flameGeo, flameMat);
    this.flameR.position.set(0.44, 0.25, 2.48);
    this.flameR.visible = false;
    this.chassis.add(exL, exR, this.flameL, this.flameR);

    // 8. Dual LED Headlights + 4-Lamp Hood Rally Light Bar + SpotLight
    const ledMat = new THREE.MeshStandardMaterial({
      color: 0xfff8e6,
      emissive: 0xfff0cc,
      emissiveIntensity: 1.8,
      roughness: 0.1,
    });
    [-0.68, 0.68].forEach((hx) => {
      const housing = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.14, 0.08), carbonMat);
      housing.position.set(hx, 0.52, -2.14);
      const lens = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.1, 0.09), ledMat);
      lens.position.set(hx, 0.52, -2.15);
      this.chassis.add(housing, lens);
    });

    const lightBarMount = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.05, 0.16), carbonMat);
    lightBarMount.position.set(0, 0.69, -1.8);
    this.chassis.add(lightBarMount);
    const podGeo = new THREE.CylinderGeometry(0.095, 0.095, 0.14, 12);
    podGeo.rotateX(Math.PI / 2);
    const podLensGeo = new THREE.CylinderGeometry(0.078, 0.078, 0.02, 12);
    podLensGeo.rotateX(Math.PI / 2);
    [-0.42, -0.14, 0.14, 0.42].forEach((lx) => {
      const pod = new THREE.Mesh(podGeo, carbonMat);
      pod.position.set(lx, 0.76, -1.8);
      const podLens = new THREE.Mesh(podLensGeo, ledMat);
      podLens.position.set(lx, 0.76, -1.88);
      this.chassis.add(pod, podLens);
    });

    this.spot = new THREE.SpotLight(0xfff1d6, 55, 82, Math.PI / 4.6, 0.45, 1.25);
    this.spot.position.set(0, 0.8, -1.9);
    const target = new THREE.Object3D();
    target.position.set(0, -0.35, -24);
    this.chassis.add(target);
    this.spot.target = target;
    this.chassis.add(this.spot);

    const coneGeo = new THREE.ConeGeometry(4.2, 22, 16, 1, true);
    coneGeo.translate(0, -11, 0);
    coneGeo.rotateX(Math.PI / 2);
    const coneMat = new THREE.MeshBasicMaterial({
      color: 0xffeacc,
      transparent: true,
      opacity: 0.065,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.beamL = new THREE.Mesh(coneGeo, coneMat);
    this.beamL.position.set(-0.55, 0.56, -2.1);
    this.beamR = new THREE.Mesh(coneGeo, coneMat);
    this.beamR.position.set(0.55, 0.56, -2.1);
    this.chassis.add(this.beamL, this.beamR);

    // 9. Glowing LED Rear Tail Lights, Brake Lenses & Dynamic Brake PointLight
    this.brakeMat = new THREE.MeshStandardMaterial({
      color: 0x99000d,
      emissive: 0x440005,
      emissiveIntensity: 1.0,
      roughness: 0.2,
    });
    const tailL = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.14, 0.07), this.brakeMat);
    tailL.position.set(-0.66, 0.64, 2.15);
    const tailR = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.14, 0.07), this.brakeMat);
    tailR.position.set(0.66, 0.64, 2.15);
    this.brakePointLight = new THREE.PointLight(0xff1a2b, 0, 5.5, 2);
    this.brakePointLight.position.set(0, 0.65, 2.38);
    this.chassis.add(tailL, tailR, this.brakePointLight);

    // 10. Soft Radial Contact Shadow Disc seated flush beneath car
    const shadowTex = createContactShadowTexture();
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.54,
      depthWrite: false,
    });
    this.contactShadow = new THREE.Mesh(new THREE.PlaneGeometry(2.65, 5.2), shadowMat);
    this.contactShadow.rotation.x = -Math.PI / 2;
    this.contactShadow.position.set(0, 0.015, 0);
    this.root.add(this.contactShadow);

    // 11. 4 Articulated Multi-Spoke Rally Wheels with Visible Red Brake Calipers
    const wheelOffsets = [
      { x: -0.95, z: -1.32, front: true },
      { x: 0.95, z: -1.32, front: true },
      { x: -0.95, z: 1.32, front: false },
      { x: 0.95, z: 1.32, front: false },
    ];
    const tireGeo = new THREE.CylinderGeometry(0.35, 0.35, 0.29, 20);
    tireGeo.rotateZ(Math.PI / 2);
    const sidewallGeo = new THREE.TorusGeometry(0.28, 0.075, 8, 20);
    sidewallGeo.rotateY(Math.PI / 2);

    const tireMat = new THREE.MeshStandardMaterial({
      color: 0x181a1f,
      roughness: 0.88,
      metalness: 0.06,
      bumpMap: this.treadBump,
      bumpScale: 0.025,
    });
    const rimLipGeo = new THREE.TorusGeometry(0.215, 0.025, 8, 18);
    rimLipGeo.rotateY(Math.PI / 2);
    const rimBarrelGeo = new THREE.CylinderGeometry(0.21, 0.21, 0.22, 16);
    rimBarrelGeo.rotateZ(Math.PI / 2);
    const goldRimMat = this.rimMat;
    const spokeGeo = new THREE.BoxGeometry(0.03, 0.39, 0.038);
    const rotorGeo = new THREE.CylinderGeometry(0.17, 0.17, 0.04, 16);
    rotorGeo.rotateZ(Math.PI / 2);
    const hubGeo = new THREE.CylinderGeometry(0.065, 0.065, 0.27, 10);
    hubGeo.rotateZ(Math.PI / 2);
    const caliperGeo = new THREE.BoxGeometry(0.075, 0.14, 0.09);

    wheelOffsets.forEach((o) => {
      const steerPivot = new THREE.Group();
      steerPivot.position.set(o.x, 0.35, o.z);
      const sideSign = Math.sign(o.x);

      // Fixed red brake caliper inside wheel (steers with hub, does not spin)
      const caliper = new THREE.Mesh(caliperGeo, caliperMat);
      caliper.position.set(sideSign * 0.04, 0.08, o.front ? 0.11 : -0.11);
      steerPivot.add(caliper);

      const spinGroup = new THREE.Group();
      const tire = new THREE.Mesh(tireGeo, tireMat);
      tire.castShadow = true;
      const sidewall = new THREE.Mesh(sidewallGeo, tireMat);
      sidewall.position.x = sideSign * 0.08;

      const rimBarrel = new THREE.Mesh(rimBarrelGeo, carbonMat);
      const rotor = new THREE.Mesh(rotorGeo, chromeMat);
      rotor.position.x = sideSign * 0.03;

      const rimLip = new THREE.Mesh(rimLipGeo, goldRimMat);
      rimLip.position.x = sideSign * 0.135;

      const hub = new THREE.Mesh(hubGeo, bodyMat);
      hub.position.x = sideSign * 0.03;

      spinGroup.add(tire, sidewall, rimBarrel, rotor, rimLip, hub);
      for (let sp = 0; sp < 3; sp++) {
        const spoke = new THREE.Mesh(spokeGeo, goldRimMat);
        spoke.position.x = sideSign * 0.125;
        spoke.rotation.x = (sp * Math.PI) / 3;
        spinGroup.add(spoke);
      }

      steerPivot.add(spinGroup);
      this.root.add(steerPivot);
      this.wheels.push({ steerPivot, spinGroup, baseX: o.x, baseZ: o.z, front: o.front });
    });
  }

  public setCarSpec(spec: CarSpec): void {
    this.bodyMat.color.set(spec.primaryHex);
    this.rimMat.color.setHex(spec.rimHex);
    const oldTex = this.liveryTex;
    this.liveryTex = createCarLiveryTexture(this.anisotropy, spec);
    this.liveryMat.map = this.liveryTex;
    this.liveryMat.needsUpdate = true;
    oldTex.dispose();
  }

  public setInteriorCamera(isCockpit: boolean): void {
    for (const part of this.cockpitHiddenParts) {
      part.visible = !isCockpit;
    }
  }

  public triggerBackfire(): void {
    this.backfireTimer = 0.12;
  }

  public updateVisualEffects(dt: number, braking: boolean): void {
    if (braking) {
      this.brakeMat.color.setHex(0xe80018);
      this.brakeMat.emissive.setHex(0xff0a1c);
      this.brakeMat.emissiveIntensity = 1.65;
      this.brakePointLight.intensity = 3.8;
    } else {
      this.brakeMat.color.setHex(0x6e0009);
      this.brakeMat.emissive.setHex(0x280003);
      this.brakeMat.emissiveIntensity = 0.6;
      this.brakePointLight.intensity = 0.15;
    }

    if (this.backfireTimer > 0) {
      this.backfireTimer -= dt;
      const sc = 0.75 + Math.random() * 0.65;
      this.flameL.visible = true;
      this.flameR.visible = true;
      this.flameL.scale.set(sc, sc, 0.8 + Math.random() * 0.7);
      this.flameR.scale.set(sc, sc, 0.8 + Math.random() * 0.7);
    } else {
      this.flameL.visible = false;
      this.flameR.visible = false;
    }
  }

  public dispose(): void {
    this.liveryTex.dispose();
    this.bannerTex.dispose();
    this.treadBump.dispose();
  }
}

export interface TrackMeshBundle {
  group: THREE.Group;
  roadGeo: THREE.BufferGeometry;
  roadCols: number;
  dispose: () => void;
}

export function buildTrackSceneObjects(
  trackData: RallyTrackData,
  paceNotes: PaceNote[],
  bumpMap: THREE.CanvasTexture,
  anisotropy = 4
): TrackMeshBundle {
  const group = new THREE.Group();
  const N = trackData.samples.length - 1;
  const stageId = trackData.stage.id;

  const groundHeightAtOffset = (sampleIdx: number, absOffset: number, hw: number, sideSign: number): number => {
    const over = absOffset - hw;
    if (over <= 0) return 0;
    if (over < 4.2) return -(over / 4.2) * 0.32;
    if (over > 52) {
      const farRatio = Math.min(1, (over - 52) / 68);
      const ridge = Math.sin(sampleIdx * 0.045 + (sideSign > 0 ? 1.7 : 0.2)) * 2.2 + 1.4;
      return ridge - 0.32 - farRatio * 14.0;
    }
    const outerRatio = Math.min(1, (over - 4.2) / 36);
    const hill = Math.sin(sampleIdx * 0.045 + (sideSign > 0 ? 1.7 : 0.2)) * 1.9 + 1.4;
    return outerRatio * hill - 0.32;
  };

  // 1. Surrounding Terrain Mesh (wide ±115m corridor blending smoothly into horizon skirt)
  const terrCols = 9;
  const terrPos: number[] = [];
  const terrUvs: number[] = [];
  const terrCol: number[] = [];
  const terrIdx: number[] = [];
  const bankHex = stageId === 2 ? 0x99adc4 : stageId === 1 ? 0x2d3b24 : 0x425630;
  const bankBase = new THREE.Color(bankHex);
  const tmpCol = new THREE.Color();

  for (let i = 0; i <= N; i++) {
    const smp = trackData.samples[i];
    const hw = smp.width * 0.5;
    const offsets = [-hw - 115, -hw - 46, -hw - 16, -hw - 3.8, 0, hw + 3.8, hw + 16, hw + 46, hw + 115];
    for (let c = 0; c < terrCols; c++) {
      const u = offsets[c];
      const p = smp.pos.clone().addScaledVector(smp.right, u);
      const hOff = c === 4 ? -0.14 : groundHeightAtOffset(i, Math.abs(u), hw, u < 0 ? -1 : 1) - 0.04;
      p.y += hOff;
      terrPos.push(p.x, p.y, p.z);
      terrUvs.push(c / (terrCols - 1), smp.t);

      tmpCol.copy(bankBase);
      if (c === 3 || c === 5) tmpCol.multiplyScalar(0.84);
      else if (c === 0 || c === 8) tmpCol.multiplyScalar(1.06);
      terrCol.push(tmpCol.r, tmpCol.g, tmpCol.b);
    }
    if (i < N) {
      const r0 = i * terrCols;
      const r1 = (i + 1) * terrCols;
      for (let c = 0; c < terrCols - 1; c++) {
        terrIdx.push(r0 + c, r0 + c + 1, r1 + c);
        terrIdx.push(r0 + c + 1, r1 + c + 1, r1 + c);
      }
    }
  }
  const terrainGeo = new THREE.BufferGeometry();
  terrainGeo.setAttribute('position', new THREE.Float32BufferAttribute(terrPos, 3));
  terrainGeo.setAttribute('uv', new THREE.Float32BufferAttribute(terrUvs, 2));
  terrainGeo.setAttribute('color', new THREE.Float32BufferAttribute(terrCol, 3));
  terrainGeo.setIndex(terrIdx);
  terrainGeo.computeVertexNormals();

  const terrainMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.94,
    metalness: 0.02,
    bumpMap,
    bumpScale: 0.045,
  });
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  group.add(terrainMesh);

  // 2. Elevated High-Contrast Road Ribbon (+0.08m above terrain base, polygonOffset enabled)
  const roadTex = createRoadSurfaceTexture(anisotropy);
  const roadCols = 7;
  const roadPos: number[] = [];
  const roadUvs: number[] = [];
  const roadCol: number[] = [];
  const roadIdx: number[] = [];

  for (let i = 0; i <= N; i++) {
    const smp = trackData.samples[i];
    const hw = smp.width * 0.5;
    const offsets = [-hw - 0.95, -hw, -hw * 0.45, 0, hw * 0.45, hw, hw + 0.95];
    const surf = SURFACES[smp.surface];
    const baseCol = new THREE.Color(surf.color);

    for (let c = 0; c < roadCols; c++) {
      const u = offsets[c];
      const p = smp.pos.clone().addScaledVector(smp.right, u);
      const yLift = c === 0 || c === 6 ? -0.14 : 0.08;
      p.y += yLift;
      roadPos.push(p.x, p.y, p.z);
      roadUvs.push(c / (roadCols - 1), smp.t);

      tmpCol.copy(baseCol);
      if (c === 0 || c === 6) {
        tmpCol.offsetHSL(0, -0.05, -0.1);
      } else if (c === 1 || c === 5) {
        tmpCol.offsetHSL(0, 0, -0.04);
      } else if (c === 3) {
        tmpCol.offsetHSL(0, 0, smp.surface === 'tarmac' ? 0.04 : 0.03);
      }
      roadCol.push(tmpCol.r, tmpCol.g, tmpCol.b);
    }

    if (i < N) {
      const r0 = i * roadCols;
      const r1 = (i + 1) * roadCols;
      for (let c = 0; c < roadCols - 1; c++) {
        roadIdx.push(r0 + c, r0 + c + 1, r1 + c);
        roadIdx.push(r0 + c + 1, r1 + c + 1, r1 + c);
      }
    }
  }

  const roadGeo = new THREE.BufferGeometry();
  roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(roadPos, 3));
  roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(roadUvs, 2));
  roadGeo.setAttribute('color', new THREE.Float32BufferAttribute(roadCol, 3));
  roadGeo.setIndex(roadIdx);
  roadGeo.computeVertexNormals();

  const roadMat = new THREE.MeshStandardMaterial({
    map: roadTex,
    vertexColors: true,
    roughness: 0.88,
    metalness: 0.04,
    bumpMap,
    bumpScale: 0.06,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const roadMesh = new THREE.Mesh(roadGeo, roadMat);
  roadMesh.receiveShadow = true;
  group.add(roadMesh);

  trackData.onRutDarken = (idx: number) => {
    const colAttr = roadGeo.attributes.color as THREE.BufferAttribute;
    [2, 3, 4].forEach((colOffset) => {
      const vIdx = idx * roadCols + colOffset;
      if (vIdx < colAttr.count) {
        colAttr.setXYZ(
          vIdx,
          colAttr.getX(vIdx) * 0.996,
          colAttr.getY(vIdx) * 0.996,
          colAttr.getZ(vIdx) * 0.996
        );
      }
    });
    colAttr.needsUpdate = true;
  };

  // 3. Red-and-White Rally Corner Apex Curbing (Kerbs) + Reflective Hazard Chevrons (>>>)
  const curbTex = createCurbTexture(anisotropy);
  const curbMat = new THREE.MeshStandardMaterial({
    map: curbTex,
    roughness: 0.72,
    metalness: 0.05,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const chevTexLeft = createChevronTexture('LEFT', anisotropy);
  const chevTexRight = createChevronTexture('RIGHT', anisotropy);
  const chevMatLeft = new THREE.MeshStandardMaterial({
    map: chevTexLeft,
    emissive: 0x331200,
    emissiveMap: chevTexLeft,
    emissiveIntensity: 0.45,
    roughness: 0.35,
  });
  const chevMatRight = new THREE.MeshStandardMaterial({
    map: chevTexRight,
    emissive: 0x331200,
    emissiveMap: chevTexRight,
    emissiveIntensity: 0.45,
    roughness: 0.35,
  });
  const postGeo = new THREE.BoxGeometry(0.12, 1.55, 0.12);
  const postMat = new THREE.MeshStandardMaterial({ color: 0x1c1f26, roughness: 0.65 });
  const boardGeo = new THREE.BoxGeometry(1.55, 0.78, 0.08);

  for (let n = 0; n < paceNotes.length; n++) {
    const note = paceNotes[n];
    if (note.sev > 3 || note.dir === 'CENTER') continue;
    const sIdx = Math.min(N - 6, Math.max(6, Math.round((note.s / trackData.totalLength) * N)));

    // Red-white apex kerb on inside edge of turn
    const insideSign = note.dir === 'LEFT' ? -1 : 1;
    const kStart = Math.max(0, sIdx - 5);
    const kEnd = Math.min(N, sIdx + 5);
    const kPos: number[] = [];
    const kUv: number[] = [];
    const kIdx: number[] = [];
    for (let ki = kStart; ki <= kEnd; ki++) {
      const ksmp = trackData.samples[ki];
      const khw = ksmp.width * 0.5;
      const uIn = insideSign * (khw - 0.75);
      const uOut = insideSign * (khw + 0.12);
      const p0 = ksmp.pos.clone().addScaledVector(ksmp.right, Math.min(uIn, uOut));
      const p1 = ksmp.pos.clone().addScaledVector(ksmp.right, Math.max(uIn, uOut));
      p0.y += 0.105;
      p1.y += 0.105;
      kPos.push(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z);
      const vt = (ki - kStart) / Math.max(1, kEnd - kStart);
      kUv.push(0, vt, 1, vt);
      if (ki < kEnd) {
        const r0 = (ki - kStart) * 2;
        const r1 = r0 + 2;
        kIdx.push(r0, r0 + 1, r1, r0 + 1, r1 + 1, r1);
      }
    }
    const kerbGeo = new THREE.BufferGeometry();
    kerbGeo.setAttribute('position', new THREE.Float32BufferAttribute(kPos, 3));
    kerbGeo.setAttribute('uv', new THREE.Float32BufferAttribute(kUv, 2));
    kerbGeo.setIndex(kIdx);
    kerbGeo.computeVertexNormals();
    const kerbMesh = new THREE.Mesh(kerbGeo, curbMat);
    kerbMesh.receiveShadow = true;
    group.add(kerbMesh);

    // Reflective >>> hazard chevrons & steel roadside guardrail on outside of sharp turns
    const smp = trackData.samples[sIdx];
    const outsideSign = -insideSign;
    const dist = smp.width * 0.5 + 1.35;
    const p = smp.pos.clone().addScaledVector(smp.right, outsideSign * dist);
    const groundOffset = groundHeightAtOffset(sIdx, dist, smp.width * 0.5, outsideSign);
    const signGroup = new THREE.Group();
    const post = new THREE.Mesh(postGeo, postMat);
    post.position.y = 0.75;
    const board = new THREE.Mesh(boardGeo, note.dir === 'LEFT' ? chevMatLeft : chevMatRight);
    board.position.y = 1.48;
    signGroup.add(post, board);
    signGroup.position.set(p.x, p.y + groundOffset, p.z);
    signGroup.lookAt(smp.pos.clone().sub(smp.tangent));
    group.add(signGroup);

    // Steel roadside guardrail ribbon & posts along outside of turn
    const gStart = Math.max(0, sIdx - 10);
    const gEnd = Math.min(N, sIdx + 10);
    const gPos: number[] = [];
    const gIdx: number[] = [];
    const railMat = new THREE.MeshStandardMaterial({ color: 0xb9c2cc, roughness: 0.42, metalness: 0.72, side: THREE.DoubleSide });
    const gPostGeo = new THREE.BoxGeometry(0.1, 0.82, 0.1);
    for (let gi = gStart; gi <= gEnd; gi++) {
      const gsmp = trackData.samples[gi];
      const gDist = gsmp.width * 0.5 + 0.98;
      const gp = gsmp.pos.clone().addScaledVector(gsmp.right, outsideSign * gDist);
      const gyOff = groundHeightAtOffset(gi, gDist, gsmp.width * 0.5, outsideSign);
      const baseY = gp.y + gyOff;
      gPos.push(gp.x, baseY + 0.44, gp.z, gp.x, baseY + 0.76, gp.z);
      if (gi < gEnd) {
        const r0 = (gi - gStart) * 2;
        const r1 = r0 + 2;
        gIdx.push(r0, r0 + 1, r1, r0 + 1, r1 + 1, r1);
      }
      if ((gi - gStart) % 4 === 0) {
        const gpMesh = new THREE.Mesh(gPostGeo, postMat);
        gpMesh.position.set(gp.x, baseY + 0.4, gp.z);
        gpMesh.lookAt(gp.clone().add(gsmp.tangent));
        group.add(gpMesh);
      }
    }
    const railGeo = new THREE.BufferGeometry();
    railGeo.setAttribute('position', new THREE.Float32BufferAttribute(gPos, 3));
    railGeo.setIndex(gIdx);
    railGeo.computeVertexNormals();
    const railMesh = new THREE.Mesh(railGeo, railMat);
    railMesh.castShadow = true;
    group.add(railMesh);
  }

  // 4. Wooden Roadside Distance Markers every ~300m
  const markerPostGeo = new THREE.BoxGeometry(0.11, 1.35, 0.11);
  const markerWoodMat = new THREE.MeshStandardMaterial({ color: 0x5c3f24, roughness: 0.9 });
  const markerBoardGeo = new THREE.BoxGeometry(0.68, 0.56, 0.06);
  for (let mDist = 300; mDist < trackData.totalLength - 180; mDist += 300) {
    const sIdx = Math.min(N - 2, Math.max(2, Math.round((mDist / trackData.totalLength) * N)));
    const smp = trackData.samples[sIdx];
    const side = (mDist / 300) % 2 === 0 ? 1 : -1;
    const dist = smp.width * 0.5 + 1.65;
    const p = smp.pos.clone().addScaledVector(smp.right, side * dist);
    const gOff = groundHeightAtOffset(sIdx, dist, smp.width * 0.5, side);

    const mTex = createDistanceMarkerTexture(`${mDist}m`, anisotropy);
    const mMat = new THREE.MeshStandardMaterial({ map: mTex, roughness: 0.45 });
    const mGroup = new THREE.Group();
    const mPost = new THREE.Mesh(markerPostGeo, markerWoodMat);
    mPost.position.y = 0.65;
    const mBoard = new THREE.Mesh(markerBoardGeo, mMat);
    mBoard.position.y = 1.25;
    mGroup.add(mPost, mBoard);
    mGroup.position.set(p.x, p.y + gOff, p.z);
    mGroup.lookAt(smp.pos.clone().sub(smp.tangent));
    group.add(mGroup);
  }

  // 5. Dense Multi-Tiered Conifer Pines & Silver-Birch Broadleaf Trees across full stage
  const dummy = new THREE.Object3D();
  const pineCount = 460;
  const pineBarkTex = createBarkTexture(false);
  const pineTrunkGeo = new THREE.CylinderGeometry(0.2, 0.38, 2.9, 8);
  pineTrunkGeo.translate(0, 1.45, 0);
  const pineTrunkMat = new THREE.MeshStandardMaterial({ map: pineBarkTex, color: 0xffffff, roughness: 0.92 });

  const tier1Geo = displaceFoliageGeometry(new THREE.ConeGeometry(2.55, 3.2, 12, 2), 0.19, 0.14, 1.1);
  tier1Geo.translate(0, 3.1, 0);
  const tier2Geo = displaceFoliageGeometry(new THREE.ConeGeometry(2.1, 3.0, 12, 2), 0.21, 0.13, 2.4);
  tier2Geo.translate(0, 4.9, 0);
  const tier3Geo = displaceFoliageGeometry(new THREE.ConeGeometry(1.6, 2.8, 12, 2), 0.18, 0.11, 3.7);
  tier3Geo.translate(0, 6.6, 0);
  const tier4Geo = displaceFoliageGeometry(new THREE.ConeGeometry(1.05, 2.4, 10, 2), 0.16, 0.08, 5.2);
  tier4Geo.translate(0, 8.1, 0);

  const foliageMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82 });
  const pineTrunks = new THREE.InstancedMesh(pineTrunkGeo, pineTrunkMat, pineCount);
  const pineT1 = new THREE.InstancedMesh(tier1Geo, foliageMat, pineCount);
  const pineT2 = new THREE.InstancedMesh(tier2Geo, foliageMat, pineCount);
  const pineT3 = new THREE.InstancedMesh(tier3Geo, foliageMat, pineCount);
  const pineT4 = new THREE.InstancedMesh(tier4Geo, foliageMat, pineCount);
  pineTrunks.castShadow = true;
  pineT1.castShadow = true;
  pineT2.castShadow = true;

  const birchCount = 175;
  const birchBarkTex = createBarkTexture(true);
  const birchTrunkGeo = new THREE.CylinderGeometry(0.16, 0.28, 3.6, 8);
  birchTrunkGeo.translate(0, 1.8, 0);
  const birchTrunkMat = new THREE.MeshStandardMaterial({ map: birchBarkTex, color: 0xffffff, roughness: 0.86 });

  const can1Geo = displaceFoliageGeometry(new THREE.IcosahedronGeometry(1.85, 1), 0.13, 0.12, 0.7);
  can1Geo.translate(0, 4.5, 0);
  const can2Geo = displaceFoliageGeometry(new THREE.IcosahedronGeometry(1.45, 1), 0.14, 0.11, 2.1);
  can2Geo.translate(-0.85, 4.0, 0.55);
  const can3Geo = displaceFoliageGeometry(new THREE.IcosahedronGeometry(1.38, 1), 0.13, 0.1, 4.4);
  can3Geo.translate(0.9, 4.15, -0.45);

  const birchTrunks = new THREE.InstancedMesh(birchTrunkGeo, birchTrunkMat, birchCount);
  const birchC1 = new THREE.InstancedMesh(can1Geo, foliageMat, birchCount);
  const birchC2 = new THREE.InstancedMesh(can2Geo, foliageMat, birchCount);
  const birchC3 = new THREE.InstancedMesh(can3Geo, foliageMat, birchCount);
  birchTrunks.castShadow = true;
  birchC1.castShadow = true;

  const basePineHex = stageId === 2 ? 0x386658 : stageId === 1 ? 0x2f633a : 0x2c5632;
  const baseBirchHex = stageId === 2 ? 0x5c756d : stageId === 1 ? 0x4b6e39 : 0x6b7d34;
  const leafTint = new THREE.Color();

  let pIdx = 0;
  let bIdx = 0;
  trackData.treeColliders.length = 0;
  const totalTrees = pineCount + birchCount;

  for (let t = 0; t < totalTrees; t++) {
    const i = 6 + Math.floor((t / totalTrees) * (N - 12));
    const smp = trackData.samples[i];
    const side = t % 2 === 0 ? 1 : -1;
    // Enforce clean safety buffer (> roadWidth/2 + 3.8m) and stagger deep forest rows up to 34m
    const depthBand = (t % 5) * 4.8 + ((t * 17) % 11) * 0.9;
    const dist = smp.width * 0.5 + 3.85 + depthBand;
    const p = smp.pos.clone().addScaledVector(smp.right, side * dist);
    const groundOffset = groundHeightAtOffset(i, dist, smp.width * 0.5, side);
    const sc = 0.8 + ((t * 13) % 11) * 0.042;

    dummy.position.set(p.x, p.y + groundOffset - 0.22, p.z);
    dummy.scale.set(sc, sc * (0.94 + ((t * 3) % 4) * 0.055), sc);
    dummy.rotation.set(0, (t * 1.37) % (Math.PI * 2), 0);
    dummy.updateMatrix();

    const isBirch = t % 4 === 0 && bIdx < birchCount;
    if (isBirch) {
      birchTrunks.setMatrixAt(bIdx, dummy.matrix);
      birchC1.setMatrixAt(bIdx, dummy.matrix);
      birchC2.setMatrixAt(bIdx, dummy.matrix);
      birchC3.setMatrixAt(bIdx, dummy.matrix);
      const varMul = 0.86 + ((t * 7) % 7) * 0.045;
      leafTint.setHex(baseBirchHex).offsetHSL((((t * 5) % 9) - 4) * 0.012, 0.03, 0).multiplyScalar(varMul);
      birchC1.setColorAt(bIdx, leafTint);
      birchC2.setColorAt(bIdx, leafTint.clone().offsetHSL(0.015, 0, 0).multiplyScalar(0.88));
      birchC3.setColorAt(bIdx, leafTint.clone().offsetHSL(-0.018, 0, 0).multiplyScalar(1.14));
      bIdx++;
    } else if (pIdx < pineCount) {
      pineTrunks.setMatrixAt(pIdx, dummy.matrix);
      pineT1.setMatrixAt(pIdx, dummy.matrix);
      pineT2.setMatrixAt(pIdx, dummy.matrix);
      pineT3.setMatrixAt(pIdx, dummy.matrix);
      pineT4.setMatrixAt(pIdx, dummy.matrix);
      const varMul = 0.85 + ((t * 11) % 7) * 0.05;
      leafTint.setHex(basePineHex).offsetHSL((((t * 7) % 10) - 5) * 0.008, 0.02, 0).multiplyScalar(varMul);
      pineT1.setColorAt(pIdx, leafTint);
      pineT2.setColorAt(pIdx, leafTint.clone().multiplyScalar(1.12));
      pineT3.setColorAt(pIdx, leafTint.clone().multiplyScalar(1.24));
      pineT4.setColorAt(pIdx, leafTint.clone().multiplyScalar(1.36));
      pIdx++;
    }

    if (dist < smp.width * 0.5 + 8.5) {
      trackData.treeColliders.push({ x: p.x, z: p.z, r: 0.72 * sc });
    }
  }

  pineTrunks.count = pIdx;
  pineT1.count = pIdx;
  pineT2.count = pIdx;
  pineT3.count = pIdx;
  pineT4.count = pIdx;
  [pineTrunks, pineT1, pineT2, pineT3, pineT4].forEach((m) => {
    m.computeBoundingSphere();
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  });
  group.add(pineTrunks, pineT1, pineT2, pineT3, pineT4);

  birchTrunks.count = bIdx;
  birchC1.count = bIdx;
  birchC2.count = bIdx;
  birchC3.count = bIdx;
  [birchTrunks, birchC1, birchC2, birchC3].forEach((m) => {
    m.computeBoundingSphere();
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  });
  group.add(birchTrunks, birchC1, birchC2, birchC3);

  // 6. Instanced Bushes/Shrubs & Shoulder Grass Tufts (distributed across full track)
  const bushCount = 280;
  const bushGeo = displaceFoliageGeometry(new THREE.IcosahedronGeometry(0.95, 1), 0.15, 0.12, 6.2);
  bushGeo.translate(0, 0.55, 0);
  const bushes = new THREE.InstancedMesh(bushGeo, foliageMat, bushCount);
  for (let bushIdx = 0; bushIdx < bushCount; bushIdx++) {
    const i = 8 + Math.floor((bushIdx / bushCount) * (N - 14));
    const smp = trackData.samples[i];
    const side = bushIdx % 2 === 0 ? -1 : 1;
    const dist = smp.width * 0.5 + 3.2 + ((bushIdx * 11) % 12);
    const p = smp.pos.clone().addScaledVector(smp.right, side * dist);
    const gOff = groundHeightAtOffset(i, dist, smp.width * 0.5, side);
    const sc = 0.7 + ((bushIdx * 7) % 8) * 0.08;
    dummy.position.set(p.x, p.y + gOff - 0.1, p.z);
    dummy.scale.set(sc * 1.25, sc * 0.85, sc * 1.15);
    dummy.rotation.set(0, bushIdx * 0.8, 0);
    dummy.updateMatrix();
    bushes.setMatrixAt(bushIdx, dummy.matrix);
    leafTint.setHex(baseBirchHex).multiplyScalar(0.82 + (bushIdx % 5) * 0.08);
    bushes.setColorAt(bushIdx, leafTint);
  }
  bushes.count = bushCount;
  bushes.computeBoundingSphere();
  if (bushes.instanceColor) bushes.instanceColor.needsUpdate = true;
  group.add(bushes);

  const grassCount = 520;
  const tuftPos: number[] = [];
  for (let b = 0; b < 3; b++) {
    const ang = (b * Math.PI) / 3;
    const ca = Math.cos(ang) * 0.28;
    const sa = Math.sin(ang) * 0.28;
    tuftPos.push(-ca, 0, -sa, ca, 0, sa, sa * 0.35, 0.56, -ca * 0.35);
    tuftPos.push(-ca * 0.65, 0, -sa * 0.65, ca * 0.65, 0, sa * 0.65, -sa * 0.4, 0.44, ca * 0.4);
  }
  const blade1 = new THREE.BufferGeometry();
  blade1.setAttribute('position', new THREE.Float32BufferAttribute(tuftPos, 3));
  blade1.computeVertexNormals();
  const grassMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.9,
    side: THREE.DoubleSide,
  });
  const grassMesh = new THREE.InstancedMesh(blade1, grassMat, grassCount);
  const grassHex = stageId === 2 ? 0x6f827c : stageId === 1 ? 0x455c32 : 0x687a38;
  for (let gIdx = 0; gIdx < grassCount; gIdx++) {
    const i = 6 + Math.floor((gIdx / grassCount) * (N - 10));
    const smp = trackData.samples[i];
    const side = gIdx % 2 === 0 ? 1 : -1;
    const dist = smp.width * 0.5 + 1.6 + ((gIdx * 13) % 9) * 0.9;
    const p = smp.pos.clone().addScaledVector(smp.right, side * dist);
    const gOff = groundHeightAtOffset(i, dist, smp.width * 0.5, side);
    const sc = 0.8 + ((gIdx * 3) % 6) * 0.12;
    dummy.position.set(p.x, p.y + gOff - 0.1, p.z);
    dummy.scale.set(sc, sc, sc);
    dummy.rotation.set(0, gIdx * 1.1, 0);
    dummy.updateMatrix();
    grassMesh.setMatrixAt(gIdx, dummy.matrix);
    leafTint.setHex(grassHex).multiplyScalar(0.84 + (gIdx % 5) * 0.09);
    grassMesh.setColorAt(gIdx, leafTint);
  }
  grassMesh.count = grassCount;
  grassMesh.computeBoundingSphere();
  if (grassMesh.instanceColor) grassMesh.instanceColor.needsUpdate = true;
  group.add(grassMesh);

  // 7. Instanced Roadside Boulders (grounded flush to shoulder height outside safety lane)
  const rockCount = 170;
  const rockGeo = displaceFoliageGeometry(new THREE.DodecahedronGeometry(0.85, 0), 0.15, 0.1, 9.4);
  const rockMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, metalness: 0.05 });
  const rocks = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
  const rockTint = new THREE.Color();
  for (let rIdx = 0; rIdx < rockCount; rIdx++) {
    const i = 12 + Math.floor((rIdx / rockCount) * (N - 22));
    const smp = trackData.samples[i];
    const side = rIdx % 2 === 0 ? -1 : 1;
    const dist = smp.width * 0.5 + 3.0 + ((rIdx * 7) % 6) * 0.45;
    const p = smp.pos.clone().addScaledVector(smp.right, side * dist);
    const groundOffset = groundHeightAtOffset(i, dist, smp.width * 0.5, side);
    const sc = 0.72 + ((rIdx * 5) % 8) * 0.08;
    dummy.position.set(p.x, p.y + groundOffset + sc * 0.14, p.z);
    dummy.scale.set(sc * 1.25, sc * 0.72, sc);
    dummy.rotation.set(rIdx * 0.4, rIdx * 0.9, 0);
    dummy.updateMatrix();
    rocks.setMatrixAt(rIdx, dummy.matrix);
    rockTint.setHex(stageId === 2 ? 0x7b8896 : 0x6a6863).multiplyScalar(0.84 + ((rIdx * 3) % 7) * 0.06);
    rocks.setColorAt(rIdx, rockTint);
  }
  rocks.count = rockCount;
  rocks.computeBoundingSphere();
  if (rocks.instanceColor) rocks.instanceColor.needsUpdate = true;
  group.add(rocks);

  // 8. Start & Finish Rally Gates
  const gatePostGeo = new THREE.BoxGeometry(0.46, 5.2, 0.46);
  const gatePostMat = new THREE.MeshStandardMaterial({ color: 0x111317, roughness: 0.5 });
  [9, N - 3].forEach((si, gi) => {
    const smp = trackData.samples[si];
    const gate = new THREE.Group();
    const banGeo = new THREE.BoxGeometry(smp.width + 1.4, 1.32, 0.36);
    const banMat = new THREE.MeshStandardMaterial({
      color: gi === 0 ? 0xff4d00 : 0x16c765,
      emissive: gi === 0 ? 0x331100 : 0x052812,
      roughness: 0.4,
    });
    const pL = new THREE.Mesh(gatePostGeo, gatePostMat);
    pL.position.set(-smp.width * 0.5 - 0.35, 2.6, 0);
    const pR = new THREE.Mesh(gatePostGeo, gatePostMat);
    pR.position.set(smp.width * 0.5 + 0.35, 2.6, 0);
    const ban = new THREE.Mesh(banGeo, banMat);
    ban.position.set(0, 4.7, 0);
    gate.add(pL, pR, ban);
    gate.position.copy(smp.pos);
    gate.lookAt(smp.pos.clone().add(smp.tangent));
    group.add(gate);
  });

  const dispose = () => {
    roadTex.dispose();
    curbTex.dispose();
    chevTexLeft.dispose();
    chevTexRight.dispose();
    pineBarkTex.dispose();
    birchBarkTex.dispose();
    group.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const m = obj as THREE.Mesh;
        m.geometry?.dispose();
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        mats.forEach((mat) => {
          if (!mat) return;
          const std = mat as THREE.MeshStandardMaterial;
          if (std.map && std.map !== bumpMap) std.map.dispose();
          mat.dispose();
        });
      }
    });
  };

  return { group, roadGeo, roadCols, dispose };
}

export class ParticleSystem {
  private readonly max = 220;
  private readonly pos: Float32Array;
  private readonly col: Float32Array;
  private readonly vel: Float32Array;
  private readonly life: Float32Array;
  private readonly points: THREE.Points;
  private cursor = 0;
  private readonly tmpColor = new THREE.Color();

  constructor(scene: THREE.Scene) {
    const geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(this.max * 3);
    this.col = new Float32Array(this.max * 3);
    this.vel = new Float32Array(this.max * 3);
    this.life = new Float32Array(this.max);
    for (let i = 0; i < this.max; i++) this.pos[i * 3 + 1] = -999;

    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    const mat = new THREE.PointsMaterial({
      size: 0.72,
      vertexColors: true,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    scene.add(this.points);
  }

  public spawn(p: THREE.Vector3, vx: number, vy: number, vz: number, hexColor: number): void {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.max;
    this.pos[i * 3] = p.x;
    this.pos[i * 3 + 1] = p.y;
    this.pos[i * 3 + 2] = p.z;
    this.vel[i * 3] = vx;
    this.vel[i * 3 + 1] = vy;
    this.vel[i * 3 + 2] = vz;
    this.tmpColor.setHex(hexColor);
    this.col[i * 3] = this.tmpColor.r;
    this.col[i * 3 + 1] = this.tmpColor.g;
    this.col[i * 3 + 2] = this.tmpColor.b;
    this.life[i] = 1.0;
  }

  public update(dt: number): void {
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] > 0) {
        this.life[i] -= dt * 1.4;
        this.pos[i * 3] += this.vel[i * 3] * dt;
        this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
        this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
        this.vel[i * 3 + 1] += 0.5 * dt;
      } else {
        this.pos[i * 3 + 1] = -999;
      }
    }
    (this.points.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.points.geometry.attributes.color as THREE.BufferAttribute).needsUpdate = true;
  }

  public clear(): void {
    for (let i = 0; i < this.max; i++) {
      this.life[i] = 0;
      this.pos[i * 3 + 1] = -999;
    }
    (this.points.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }
}

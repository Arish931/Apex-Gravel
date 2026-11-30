import * as THREE from 'three';

/**
 * Spatial deterministic hash noise for seamless, watertight procedural vertex displacement
 * (avoids polar/atan2 UV-seam tearing on IcosahedronGeometry).
 */
function spatialWave(x: number, y: number, z: number, seed: number): number {
  const s1 = Math.sin(x * 2.1 + y * 1.7 + z * 1.9 + seed) * 0.5;
  const s2 = Math.cos(x * 3.7 - y * 2.9 + z * 3.1 + seed * 1.63) * 0.32;
  const s3 = Math.sin(x * 6.3 + y * 5.1 - z * 5.7 + seed * 2.41) * 0.18;
  return s1 + s2 + s3;
}

export interface DisplaceOptions {
  radialAmp?: number;
  yAmp?: number;
  scaleX?: number;
  scaleY?: number;
  scaleZ?: number;
  flattenBaseRatio?: number; // e.g. 0.25 flattens bottom vertices for boulders
}

export function buildDisplacedIcosahedron(
  radius: number,
  detail: number,
  seed: number,
  opts: DisplaceOptions = {}
): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(radius, Math.max(2, detail));
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const radialAmp = opts.radialAmp ?? 0.14;
  const yAmp = opts.yAmp ?? 0.1;
  const sx = opts.scaleX ?? 1;
  const sy = opts.scaleY ?? 1;
  const sz = opts.scaleZ ?? 1;

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    const n = spatialWave(x / Math.max(0.1, radius), y / Math.max(0.1, radius), z / Math.max(0.1, radius), seed);
    const rScale = 1 + n * radialAmp;
    x *= rScale * sx;
    z *= rScale * sz;
    y = y * (1 + n * yAmp) * sy;

    if (opts.flattenBaseRatio !== undefined) {
      const floorY = -radius * sy * opts.flattenBaseRatio;
      if (y < floorY) {
        y = floorY + (y - floorY) * 0.18;
      }
    }

    pos.setXYZ(i, x, y, z);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/**
 * Merge multiple non-indexed or compatible indexed BufferGeometries into one BufferGeometry
 * so multi-cluster canopies render in a single InstancedMesh draw call.
 */
export function mergeBufferGeometries(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const nonIndexed = geos.map((g) => (g.index ? g.toNonIndexed() : g));
  let totalVerts = 0;
  let hasUv = true;
  for (const g of nonIndexed) {
    totalVerts += g.attributes.position.count;
    if (!g.attributes.uv) hasUv = false;
  }

  const posOut = new Float32Array(totalVerts * 3);
  const normOut = new Float32Array(totalVerts * 3);
  const uvOut = hasUv ? new Float32Array(totalVerts * 2) : null;

  let offset = 0;
  for (const g of nonIndexed) {
    if (!g.attributes.normal) g.computeVertexNormals();
    const p = g.attributes.position as THREE.BufferAttribute;
    const n = g.attributes.normal as THREE.BufferAttribute;
    const count = p.count;

    posOut.set(p.array as Float32Array, offset * 3);
    normOut.set(n.array as Float32Array, offset * 3);
    if (uvOut && g.attributes.uv) {
      uvOut.set((g.attributes.uv as THREE.BufferAttribute).array as Float32Array, offset * 2);
    }
    offset += count;
    if (g.index === null && !geos.includes(g)) g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(posOut, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normOut, 3));
  if (uvOut) {
    merged.setAttribute('uv', new THREE.BufferAttribute(uvOut, 2));
  }
  return merged;
}

export function buildConiferTreeGeometries(): {
  trunkGeo: THREE.BufferGeometry;
  lowerCanopyGeo: THREE.BufferGeometry;
  upperCanopyGeo: THREE.BufferGeometry;
} {
  // Sculpted LatheGeometry trunk with root flare
  const trunkProfile = [
    new THREE.Vector2(0.46, 0.0),
    new THREE.Vector2(0.34, 0.45),
    new THREE.Vector2(0.28, 1.8),
    new THREE.Vector2(0.22, 3.6),
    new THREE.Vector2(0.14, 5.8),
    new THREE.Vector2(0.06, 7.6),
  ];
  const trunkGeo = new THREE.LatheGeometry(trunkProfile, 12);

  // Lower & mid organic conifer bough whorls built from vertex-displaced Icosahedron (detail=2)
  const bough1 = buildDisplacedIcosahedron(2.35, 2, 1.1, {
    radialAmp: 0.2,
    yAmp: 0.14,
    scaleX: 1.05,
    scaleY: 0.68,
    scaleZ: 1.05,
    flattenBaseRatio: 0.45,
  });
  bough1.translate(0, 3.05, 0);

  const bough2 = buildDisplacedIcosahedron(1.9, 2, 2.7, {
    radialAmp: 0.21,
    yAmp: 0.14,
    scaleX: 1.02,
    scaleY: 0.72,
    scaleZ: 1.02,
    flattenBaseRatio: 0.42,
  });
  bough2.translate(0.12, 4.75, -0.08);

  const lowerCanopyGeo = mergeBufferGeometries([bough1, bough2]);
  bough1.dispose();
  bough2.dispose();

  // Upper & crown organic conifer clusters
  const bough3 = buildDisplacedIcosahedron(1.42, 2, 4.3, {
    radialAmp: 0.19,
    yAmp: 0.15,
    scaleX: 0.98,
    scaleY: 0.82,
    scaleZ: 0.98,
  });
  bough3.translate(-0.08, 6.45, 0.1);

  const crown = buildDisplacedIcosahedron(0.88, 2, 6.1, {
    radialAmp: 0.17,
    yAmp: 0.16,
    scaleX: 0.88,
    scaleY: 1.18,
    scaleZ: 0.88,
  });
  crown.translate(0, 7.95, 0);

  const upperCanopyGeo = mergeBufferGeometries([bough3, crown]);
  bough3.dispose();
  crown.dispose();

  return { trunkGeo, lowerCanopyGeo, upperCanopyGeo };
}

export function buildBroadleafTreeGeometries(): {
  trunkGeo: THREE.BufferGeometry;
  canopyPrimaryGeo: THREE.BufferGeometry;
  canopyAccentGeo: THREE.BufferGeometry;
} {
  // Tapered birch/broadleaf trunk with organic bend/collar
  const trunkProfile = [
    new THREE.Vector2(0.36, 0.0),
    new THREE.Vector2(0.26, 0.5),
    new THREE.Vector2(0.21, 1.9),
    new THREE.Vector2(0.17, 3.3),
    new THREE.Vector2(0.1, 4.3),
  ];
  const trunkGeo = new THREE.LatheGeometry(trunkProfile, 12);

  const mainCluster = buildDisplacedIcosahedron(1.9, 2, 0.75, {
    radialAmp: 0.15,
    yAmp: 0.13,
    scaleX: 1.12,
    scaleY: 0.9,
    scaleZ: 1.08,
  });
  mainCluster.translate(0, 4.65, 0);

  const sideA = buildDisplacedIcosahedron(1.42, 2, 2.25, {
    radialAmp: 0.15,
    yAmp: 0.12,
    scaleX: 1.06,
    scaleY: 0.88,
    scaleZ: 1.04,
  });
  sideA.translate(-0.95, 4.1, 0.58);

  const canopyPrimaryGeo = mergeBufferGeometries([mainCluster, sideA]);
  mainCluster.dispose();
  sideA.dispose();

  const sideB = buildDisplacedIcosahedron(1.38, 2, 4.45, {
    radialAmp: 0.15,
    yAmp: 0.12,
    scaleX: 1.04,
    scaleY: 0.86,
    scaleZ: 1.06,
  });
  sideB.translate(0.95, 4.25, -0.5);

  const topCluster = buildDisplacedIcosahedron(1.22, 2, 5.9, {
    radialAmp: 0.14,
    yAmp: 0.13,
    scaleX: 1.05,
    scaleY: 0.84,
    scaleZ: 1.05,
  });
  topCluster.translate(0.15, 5.55, 0.22);

  const canopyAccentGeo = mergeBufferGeometries([sideB, topCluster]);
  sideB.dispose();
  topCluster.dispose();

  return { trunkGeo, canopyPrimaryGeo, canopyAccentGeo };
}

export function buildBushGeometry(): THREE.BufferGeometry {
  const c1 = buildDisplacedIcosahedron(0.85, 2, 6.2, {
    radialAmp: 0.17,
    yAmp: 0.13,
    scaleX: 1.22,
    scaleY: 0.82,
    scaleZ: 1.15,
    flattenBaseRatio: 0.45,
  });
  c1.translate(0, 0.46, 0);

  const c2 = buildDisplacedIcosahedron(0.62, 2, 7.8, {
    radialAmp: 0.16,
    yAmp: 0.12,
    scaleX: 1.12,
    scaleY: 0.84,
    scaleZ: 1.1,
    flattenBaseRatio: 0.45,
  });
  c2.translate(0.45, 0.36, 0.25);

  const merged = mergeBufferGeometries([c1, c2]);
  c1.dispose();
  c2.dispose();
  return merged;
}

export function buildBoulderGeometry(): THREE.BufferGeometry {
  const geo = buildDisplacedIcosahedron(0.92, 2, 9.4, {
    radialAmp: 0.24,
    yAmp: 0.18,
    scaleX: 1.24,
    scaleY: 0.74,
    scaleZ: 1.06,
    flattenBaseRatio: 0.32,
  });
  geo.computeBoundingBox();
  if (geo.boundingBox) {
    geo.translate(0, -geo.boundingBox.min.y - 0.08, 0);
  }
  return geo;
}

export function buildGrassTuftGeometry(): THREE.BufferGeometry {
  const bladeGeos: THREE.BufferGeometry[] = [];
  const bladeShape = new THREE.Shape();
  bladeShape.moveTo(-0.045, 0);
  bladeShape.lineTo(0.045, 0);
  bladeShape.quadraticCurveTo(0.055, 0.3, 0.11, 0.56);
  bladeShape.quadraticCurveTo(0.02, 0.34, -0.045, 0);

  const baseBlade = new THREE.ExtrudeGeometry(bladeShape, {
    depth: 0.014,
    bevelEnabled: false,
    curveSegments: 4,
  });

  for (let b = 0; b < 5; b++) {
    const g = baseBlade.clone();
    const ang = (b * Math.PI * 2) / 5 + 0.2;
    const sc = 0.82 + (b % 3) * 0.14;
    g.scale(sc, sc, 1);
    g.rotateY(ang);
    g.translate(Math.cos(ang) * 0.08, 0, Math.sin(ang) * 0.08);
    bladeGeos.push(g);
  }
  baseBlade.dispose();

  const merged = mergeBufferGeometries(bladeGeos);
  bladeGeos.forEach((g) => g.dispose());
  return merged;
}

export function buildChevronSignGeometries(): {
  postGeo: THREE.BufferGeometry;
  boardGeo: THREE.BufferGeometry;
} {
  // Flanged cylindrical steel post
  const postProfile = [
    new THREE.Vector2(0.11, 0.0),
    new THREE.Vector2(0.11, 0.07),
    new THREE.Vector2(0.06, 0.09),
    new THREE.Vector2(0.055, 1.82),
    new THREE.Vector2(0.0, 1.84),
  ];
  const postGeo = new THREE.LatheGeometry(postProfile, 12);

  // Angled beveled chevron sign housing (arrow-pointed end)
  const w = 1.62;
  const h = 0.78;
  const hw = w * 0.5;
  const hh = h * 0.5;
  const tip = 0.24;
  const signShape = new THREE.Shape();
  signShape.moveTo(-hw, -hh);
  signShape.lineTo(hw - tip, -hh);
  signShape.lineTo(hw, 0);
  signShape.lineTo(hw - tip, hh);
  signShape.lineTo(-hw, hh);
  signShape.lineTo(-hw + tip * 0.6, 0);
  signShape.closePath();

  const boardGeo = new THREE.ExtrudeGeometry(signShape, {
    depth: 0.07,
    bevelEnabled: true,
    bevelThickness: 0.018,
    bevelSize: 0.018,
    bevelSegments: 2,
  });
  boardGeo.center();
  boardGeo.translate(0, 1.48, 0);

  return { postGeo, boardGeo };
}

export function buildDistanceMarkerGeometries(): {
  postGeo: THREE.BufferGeometry;
  boardGeo: THREE.BufferGeometry;
} {
  const postProfile = [
    new THREE.Vector2(0.09, 0.0),
    new THREE.Vector2(0.065, 0.12),
    new THREE.Vector2(0.055, 1.45),
    new THREE.Vector2(0.0, 1.48),
  ];
  const postGeo = new THREE.LatheGeometry(postProfile, 10);

  // Chamfered rally distance marker shield
  const s = new THREE.Shape();
  s.moveTo(-0.32, -0.28);
  s.lineTo(0.32, -0.28);
  s.lineTo(0.36, -0.2);
  s.lineTo(0.36, 0.22);
  s.lineTo(0.28, 0.3);
  s.lineTo(-0.28, 0.3);
  s.lineTo(-0.36, 0.22);
  s.lineTo(-0.36, -0.2);
  s.closePath();

  const boardGeo = new THREE.ExtrudeGeometry(s, {
    depth: 0.055,
    bevelEnabled: true,
    bevelThickness: 0.014,
    bevelSize: 0.014,
    bevelSegments: 2,
  });
  boardGeo.center();
  boardGeo.translate(0, 1.25, 0);

  return { postGeo, boardGeo };
}

export function buildGuardrailPostGeometry(): THREE.BufferGeometry {
  // Steel I-beam post via extruded H/I cross-section
  const s = new THREE.Shape();
  s.moveTo(-0.06, -0.05);
  s.lineTo(0.06, -0.05);
  s.lineTo(0.06, -0.03);
  s.lineTo(0.015, -0.03);
  s.lineTo(0.015, 0.03);
  s.lineTo(0.06, 0.03);
  s.lineTo(0.06, 0.05);
  s.lineTo(-0.06, 0.05);
  s.lineTo(-0.06, 0.03);
  s.lineTo(-0.015, 0.03);
  s.lineTo(-0.015, -0.03);
  s.lineTo(-0.06, -0.03);
  s.closePath();

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.84,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.006,
    bevelSegments: 1,
  });
  geo.rotateX(-Math.PI / 2);
  return geo;
}

export function buildGateGeometries(roadWidth: number): {
  pillarGeo: THREE.BufferGeometry;
  archGeo: THREE.BufferGeometry;
} {
  const pillarProfile = [
    new THREE.Vector2(0.36, 0.0),
    new THREE.Vector2(0.34, 0.25),
    new THREE.Vector2(0.24, 0.45),
    new THREE.Vector2(0.21, 4.9),
    new THREE.Vector2(0.26, 5.05),
    new THREE.Vector2(0.0, 5.15),
  ];
  const pillarGeo = new THREE.LatheGeometry(pillarProfile, 14);

  const hw = roadWidth * 0.5 + 0.65;
  const s = new THREE.Shape();
  s.moveTo(-hw, 4.05);
  s.lineTo(-hw + 0.45, 5.35);
  s.quadraticCurveTo(0, 5.75, hw - 0.45, 5.35);
  s.lineTo(hw, 4.05);
  s.lineTo(hw - 0.42, 4.05);
  s.quadraticCurveTo(0, 4.55, -hw + 0.42, 4.05);
  s.closePath();

  const archGeo = new THREE.ExtrudeGeometry(s, {
    depth: 0.36,
    bevelEnabled: true,
    bevelThickness: 0.035,
    bevelSize: 0.03,
    bevelSegments: 2,
  });
  archGeo.translate(0, 0, -0.18);

  return { pillarGeo, archGeo };
}

// ---------------- Sculpted Car Trim & Aero Extrusions ----------------

export function buildCarAeroWingGeometries(): {
  mainPlaneGeo: THREE.BufferGeometry;
  lowerPlaneGeo: THREE.BufferGeometry;
  endplateGeo: THREE.BufferGeometry;
  strutGeo: THREE.BufferGeometry;
} {
  // Cambered airfoil cross-section extruded along X
  const foil = new THREE.Shape();
  foil.moveTo(-0.24, 0.02);
  foil.quadraticCurveTo(0.0, 0.07, 0.23, 0.01);
  foil.quadraticCurveTo(0.0, -0.01, -0.24, 0.02);
  const mainPlaneGeo = new THREE.ExtrudeGeometry(foil, {
    depth: 1.92,
    bevelEnabled: true,
    bevelThickness: 0.015,
    bevelSize: 0.012,
    bevelSegments: 2,
  });
  mainPlaneGeo.center();
  mainPlaneGeo.rotateY(Math.PI / 2);

  const lowerFoil = new THREE.Shape();
  lowerFoil.moveTo(-0.14, 0.01);
  lowerFoil.quadraticCurveTo(0.0, 0.04, 0.14, 0.0);
  lowerFoil.quadraticCurveTo(0.0, -0.01, -0.14, 0.01);
  const lowerPlaneGeo = new THREE.ExtrudeGeometry(lowerFoil, {
    depth: 1.78,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.01,
    bevelSegments: 2,
  });
  lowerPlaneGeo.center();
  lowerPlaneGeo.rotateY(Math.PI / 2);

  // Swept rally wing endplate silhouette
  const plate = new THREE.Shape();
  plate.moveTo(-0.2, -0.26);
  plate.lineTo(0.24, -0.22);
  plate.lineTo(0.28, 0.28);
  plate.lineTo(-0.14, 0.3);
  plate.lineTo(-0.26, 0.04);
  plate.closePath();
  const endplateGeo = new THREE.ExtrudeGeometry(plate, {
    depth: 0.045,
    bevelEnabled: true,
    bevelThickness: 0.01,
    bevelSize: 0.01,
    bevelSegments: 2,
  });
  endplateGeo.center();
  endplateGeo.rotateY(Math.PI / 2);

  // Tapered swan-neck wing upright strut
  const strutShape = new THREE.Shape();
  strutShape.moveTo(-0.1, -0.28);
  strutShape.lineTo(0.09, -0.28);
  strutShape.lineTo(0.06, 0.28);
  strutShape.lineTo(-0.07, 0.28);
  strutShape.closePath();
  const strutGeo = new THREE.ExtrudeGeometry(strutShape, {
    depth: 0.045,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.008,
    bevelSegments: 1,
  });
  strutGeo.center();
  strutGeo.rotateY(Math.PI / 2);

  return { mainPlaneGeo, lowerPlaneGeo, endplateGeo, strutGeo };
}

export function buildCarSplitterAndSkirts(): {
  splitterGeo: THREE.BufferGeometry;
  skirtGeo: THREE.BufferGeometry;
  mudflapGeo: THREE.BufferGeometry;
  hoodScoopGeo: THREE.BufferGeometry;
  roofScoopGeo: THREE.BufferGeometry;
} {
  // Sculpted front splitter with rounded aero nose
  const sp = new THREE.Shape();
  sp.moveTo(-1.02, -0.24);
  sp.lineTo(1.02, -0.24);
  sp.lineTo(0.96, 0.26);
  sp.quadraticCurveTo(0, 0.36, -0.96, 0.26);
  sp.closePath();
  const splitterGeo = new THREE.ExtrudeGeometry(sp, {
    depth: 0.055,
    bevelEnabled: true,
    bevelThickness: 0.016,
    bevelSize: 0.015,
    bevelSegments: 2,
  });
  splitterGeo.center();
  splitterGeo.rotateX(Math.PI / 2);

  // Beveled side skirt blade
  const sk = new THREE.Shape();
  sk.moveTo(-1.02, -0.05);
  sk.lineTo(1.02, -0.05);
  sk.lineTo(0.96, 0.06);
  sk.lineTo(-0.96, 0.06);
  sk.closePath();
  const skirtGeo = new THREE.ExtrudeGeometry(sk, {
    depth: 0.13,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.01,
    bevelSegments: 2,
  });
  skirtGeo.center();
  skirtGeo.rotateY(Math.PI / 2);

  // Tapered rally mudflap (wider bottom, chamfered corners)
  const mf = new THREE.Shape();
  mf.moveTo(-0.18, -0.12);
  mf.lineTo(0.18, -0.12);
  mf.lineTo(0.15, 0.12);
  mf.lineTo(-0.15, 0.12);
  mf.closePath();
  const mudflapGeo = new THREE.ExtrudeGeometry(mf, {
    depth: 0.024,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.008,
    bevelSegments: 1,
  });
  mudflapGeo.center();

  // Hood rally scoop profile
  const hs = new THREE.Shape();
  hs.moveTo(-0.34, 0.0);
  hs.lineTo(0.32, 0.0);
  hs.lineTo(0.28, 0.08);
  hs.quadraticCurveTo(0.0, 0.11, -0.3, 0.02);
  hs.closePath();
  const hoodScoopGeo = new THREE.ExtrudeGeometry(hs, {
    depth: 0.66,
    bevelEnabled: true,
    bevelThickness: 0.014,
    bevelSize: 0.014,
    bevelSegments: 2,
  });
  hoodScoopGeo.center();
  hoodScoopGeo.rotateY(Math.PI / 2);

  // Roof intake scoop profile
  const rs = new THREE.Shape();
  rs.moveTo(-0.27, 0.0);
  rs.lineTo(0.25, 0.0);
  rs.lineTo(0.22, 0.09);
  rs.quadraticCurveTo(-0.02, 0.11, -0.25, 0.03);
  rs.closePath();
  const roofScoopGeo = new THREE.ExtrudeGeometry(rs, {
    depth: 0.4,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.012,
    bevelSegments: 2,
  });
  roofScoopGeo.center();
  roofScoopGeo.rotateY(Math.PI / 2);

  return { splitterGeo, skirtGeo, mudflapGeo, hoodScoopGeo, roofScoopGeo };
}

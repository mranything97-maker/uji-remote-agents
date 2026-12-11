/**
 * Stickman 2D-in-3D Engine v2.5 — Fluid Motion + Rich Dusk Valley + Full Story Choreography
 *
 * Major Smoothness & Visual Upgrades over v2:
 * - True biomechanical walk & run cycles (alternating leg/arm swing, knee flexion, ankle pitch,
 *   double-frequency vertical bob, hip sway, torso counter-twist, head tilt following stride)
 * - Continuous joint-angle pose blending with cubic/smoothstep easing (zero pose snapping!)
 * - Built-in anticipation poses (subtle crouch/coil before big actions)
 * - Lively idle motion (soft chest breathing, occasional head glance, natural eye blinking)
 * - Dynamic facial expressions (neutral, curious, surprised, worried, determined, amazed, happy, relieved)
 *   + true 3D pupil gaze tracking + animated lip-sync mouth during character dialog windows
 * - Brighter golden-violet twilight lighting + shadow-acne-free shadow map + dense foreground props
 *   (swaying 3D grass tufts, wildflowers, pebbles, bushes) filling the lower 9:16 frame
 * - 3D wind storm system (whipping wind ribbons, tumbling leaves, bending trees/grass/scarf)
 * - Luminous "Jejak Cahaya" (Trail of Light) cascading down the valley path for the payoff & ending
 * - Continuous C1-smooth cubic Hermite camera spline with closer, heroic 9:16 portrait framing
 */

import * as THREE from '/node_modules/three/build/three.module.js';

// ---------------------------------------------------------------------------
// Math, Easing & Smooth Spline Helpers
// ---------------------------------------------------------------------------
export function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function lerpAngle(a, b, t) {
  const diff = Math.atan2(Math.sin(b - a), Math.cos(b - a));
  return a + diff * t;
}

export function smoothstep(edge0, edge1, x) {
  const denom = edge1 - edge0;
  const t = Math.abs(denom) < 1e-6 ? (x >= edge1 ? 1 : 0) : clamp((x - edge0) / denom, 0, 1);
  return t * t * (3 - 2 * t);
}

export function smootherstep(edge0, edge1, x) {
  const denom = edge1 - edge0;
  const t = Math.abs(denom) < 1e-6 ? (x >= edge1 ? 1 : 0) : clamp((x - edge0) / denom, 0, 1);
  return t * t * t * (t * (t * 6 - 15) + 10);
}

export function easeOutCubic(x) {
  const t = clamp(x, 0, 1);
  return 1 - Math.pow(1 - t, 3);
}

export function easeInOutCubic(x) {
  const t = clamp(x, 0, 1);
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

/**
 * Evaluate a C1-smooth Catmull-Rom / cubic Hermite curve over timestamped vector keyframes.
 * Ensures continuous camera velocity with zero stop-start jerks at keyframe boundaries.
 */
export function sampleSplineKeys(keys, t) {
  if (t <= keys[0][0]) return keys[0].slice(1);
  const last = keys.length - 1;
  if (t >= keys[last][0]) return keys[last].slice(1);

  let i = 0;
  for (; i < last; i++) {
    if (t >= keys[i][0] && t <= keys[i + 1][0]) break;
  }

  const k0 = keys[Math.max(0, i - 1)];
  const k1 = keys[i];
  const k2 = keys[i + 1];
  const k3 = keys[Math.min(last, i + 2)];

  const dt = Math.max(1e-5, k2[0] - k1[0]);
  const u = clamp((t - k1[0]) / dt, 0, 1);
  const u2 = u * u;
  const u3 = u2 * u;

  // Hermite basis functions
  const h00 = 2 * u3 - 3 * u2 + 1;
  const h10 = u3 - 2 * u2 + u;
  const h01 = -2 * u3 + 3 * u2;
  const h11 = u3 - u2;

  const dims = k1.length - 1;
  const out = new Array(dims);
  for (let d = 0; d < dims; d++) {
    const p0 = k0[d + 1];
    const p1 = k1[d + 1];
    const p2 = k2[d + 1];
    const p3 = k3[d + 1];

    // Finite-difference tangents scaled to segment dt, damped gently to prevent overshoot
    const dtPrev = Math.max(1e-4, k2[0] - k0[0]);
    const dtNext = Math.max(1e-4, k3[0] - k1[0]);
    const m1 = i === 0 ? (p2 - p1) * 0.5 : ((p2 - p0) / dtPrev) * dt * 0.72;
    const m2 = i + 1 === last ? (p2 - p1) * 0.5 : ((p3 - p1) / dtNext) * dt * 0.72;

    out[d] = h00 * p1 + h10 * m1 + h01 * p2 + h11 * m2;
  }
  return out;
}

export function seededRandom(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// ---------------------------------------------------------------------------
// Valley Terrain Heightmap (Shared 120x144 Vertex Grid + Bilinear Sampling)
// ---------------------------------------------------------------------------
export const TERRAIN_WIDTH = 80;
export const TERRAIN_DEPTH = 96;
export const TERRAIN_SEG_X = 120;
export const TERRAIN_SEG_Z = 144;

export function pathCenterX(z) {
  return Math.sin(z * 0.12) * 1.35 + Math.cos(z * 0.06) * 0.30 - 0.30;
}

function getTerrainHeightAnalytic(x, z) {
  const px = pathCenterX(z);
  const distFromPath = Math.abs(x - px);
  const distFromClearing = Math.hypot(x, z);

  // Generous flat clearing around crystal and smooth trail corridor
  const clearingFlat = smoothstep(3.2, 7.2, distFromClearing);
  const pathFlat = smoothstep(1.9, 5.2, distFromPath);
  const frontOpen = 1.0 - 0.80 * smoothstep(2.8, 11.5, z);
  const valleyMask = clearingFlat * pathFlat * frontOpen;

  // Rising valley walls flanking the trail
  const wallRise = Math.pow(Math.max(0, distFromPath - 4.0), 1.35) * 0.15 * frontOpen;
  const undulation =
    (Math.sin(x * 0.18 + z * 0.11) * 0.58 +
      Math.cos(x * 0.09 - z * 0.15) * 0.65 +
      Math.sin(z * 0.22) * 0.18) *
    valleyMask;

  // Back ridge lift far behind the trail (z < -22 only!)
  const backRidge = smoothstep(22, 40, -z) * (3.2 + Math.sin(x * 0.17) * 1.2);
  // Subtle path groove
  const pathGroove = (1.0 - smoothstep(0.0, 2.0, distFromPath)) * -0.04;

  return wallRise * clearingFlat + undulation + backRidge + pathGroove;
}

// Precompute shared vertex height grid matching PlaneGeometry(80, 96, 120, 144) after rotateX(-PI/2)
const TERRAIN_GRID_COLS = TERRAIN_SEG_X + 1;
const TERRAIN_GRID_ROWS = TERRAIN_SEG_Z + 1;
const TERRAIN_HEIGHT_GRID = new Float32Array(TERRAIN_GRID_COLS * TERRAIN_GRID_ROWS);
{
  const halfW = TERRAIN_WIDTH * 0.5;
  const halfD = TERRAIN_DEPTH * 0.5;
  const stepX = TERRAIN_WIDTH / TERRAIN_SEG_X;
  const stepZ = TERRAIN_DEPTH / TERRAIN_SEG_Z;
  for (let iz = 0; iz <= TERRAIN_SEG_Z; iz++) {
    const z = -halfD + iz * stepZ;
    const rowOff = iz * TERRAIN_GRID_COLS;
    for (let ix = 0; ix <= TERRAIN_SEG_X; ix++) {
      const x = -halfW + ix * stepX;
      TERRAIN_HEIGHT_GRID[rowOff + ix] = getTerrainHeightAnalytic(x, z);
    }
  }
}

/**
 * Sample terrain elevation using bilinear interpolation over the exact same vertex grid
 * used to build the terrain PlaneGeometry mesh.
 */
export function getTerrainHeight(x, z) {
  const halfW = TERRAIN_WIDTH * 0.5;
  const halfD = TERRAIN_DEPTH * 0.5;
  const gx = ((x + halfW) / TERRAIN_WIDTH) * TERRAIN_SEG_X;
  const gz = ((z + halfD) / TERRAIN_DEPTH) * TERRAIN_SEG_Z;

  if (gx < 0 || gx > TERRAIN_SEG_X || gz < 0 || gz > TERRAIN_SEG_Z) {
    return getTerrainHeightAnalytic(x, z);
  }

  const ix0 = Math.min(TERRAIN_SEG_X - 1, Math.floor(gx));
  const iz0 = Math.min(TERRAIN_SEG_Z - 1, Math.floor(gz));
  const fx = gx - ix0;
  const fz = gz - iz0;

  const row0 = iz0 * TERRAIN_GRID_COLS;
  const row1 = (iz0 + 1) * TERRAIN_GRID_COLS;
  const h00 = TERRAIN_HEIGHT_GRID[row0 + ix0];
  const h10 = TERRAIN_HEIGHT_GRID[row0 + ix0 + 1];
  const h01 = TERRAIN_HEIGHT_GRID[row1 + ix0];
  const h11 = TERRAIN_HEIGHT_GRID[row1 + ix0 + 1];

  const h0 = h00 + (h10 - h00) * fx;
  const h1 = h01 + (h11 - h01) * fx;
  return h0 + (h1 - h0) * fz;
}

// ---------------------------------------------------------------------------
// Toon Inverted-Hull Outline Helper
// ---------------------------------------------------------------------------
function addOutline(mesh, thickness = 1.07, color = 0x10131c) {
  const outlineMat = new THREE.MeshBasicMaterial({
    color,
    side: THREE.BackSide,
    polygonOffset: true,
    polygonOffsetFactor: 2,
    polygonOffsetUnits: 2,
  });
  const outline = new THREE.Mesh(mesh.geometry, outlineMat);
  outline.scale.setScalar(thickness);
  outline.castShadow = false;
  outline.receiveShadow = false;
  outline.frustumCulled = false;
  outline.renderOrder = 2;
  mesh.renderOrder = 1;
  mesh.frustumCulled = false;
  mesh.add(outline);
  return outline;
}

// ---------------------------------------------------------------------------
// Procedural Pose Dictionary & Smooth Pose Blending
// ---------------------------------------------------------------------------
const POSE_KEYS = [
  'hipY', 'hipX',
  'torsoPitch', 'torsoYaw', 'torsoRoll', 'breathScale',
  'headPitch', 'headYaw', 'headRoll',
  'lLegX', 'lLegZ', 'lKneeX', 'lFootX',
  'rLegX', 'rLegZ', 'rKneeX', 'rFootX',
  'lArmX', 'lArmZ', 'lElbowX',
  'rArmX', 'rArmZ', 'rElbowX',
];

function zeroPose() {
  return {
    hipY: 0, hipX: 0,
    torsoPitch: 0.02, torsoYaw: 0, torsoRoll: 0, breathScale: 1.0,
    headPitch: 0, headYaw: 0, headRoll: 0,
    lLegX: 0, lLegZ: 0.03, lKneeX: 0.06, lFootX: 0,
    rLegX: 0, rLegZ: -0.03, rKneeX: 0.06, rFootX: 0,
    lArmX: 0.06, lArmZ: 0.16, lElbowX: -0.22,
    rArmX: 0.06, rArmZ: -0.16, rElbowX: -0.22,
  };
}

export function blendPose(a, b, alpha) {
  const u = clamp(alpha, 0, 1);
  const out = {};
  for (const k of POSE_KEYS) {
    out[k] = lerp(a[k], b[k], u);
  }
  return out;
}

/** Gentle breathing + occasional subtle head glance when standing still */
export function makeIdlePose(t, seed = 0) {
  const p = zeroPose();
  const breath = Math.sin(t * 2.3 + seed);
  const glanceCycle = Math.sin(t * 0.58 + seed * 1.7);
  const glance = Math.sign(glanceCycle) * Math.pow(Math.max(0, Math.abs(glanceCycle) - 0.52) / 0.48, 2.0) * 0.18;

  p.hipY = breath * 0.014;
  p.torsoPitch = 0.02 + Math.sin(t * 2.3 + seed - 0.4) * 0.016;
  p.torsoRoll = Math.sin(t * 0.85 + seed) * 0.022;
  p.breathScale = 1.0 + breath * 0.02;
  p.headYaw = glance;
  p.headRoll = Math.sin(t * 0.72 + seed + 0.6) * 0.035;
  p.headPitch = -breath * 0.015;
  p.lArmX = 0.06 + Math.sin(t * 1.6 + seed) * 0.035;
  p.rArmX = 0.06 - Math.sin(t * 1.6 + seed + 0.5) * 0.035;
  p.lArmZ = 0.17 + breath * 0.018;
  p.rArmZ = -0.17 - breath * 0.018;
  return p;
}

/** True biomechanical walk cycle (alternating stride, opposite arm swing, double-freq bob, head tilt) */
export function makeWalkPose(phase, t, intensity = 1.0, cautious = 0.0) {
  const p = zeroPose();
  const s = Math.sin(phase);
  const c = Math.cos(phase);
  const s2 = Math.sin(phase * 2.0);
  const c2 = Math.cos(phase * 2.0);
  const k = clamp(intensity, 0, 1.35);

  // Double-frequency gait bob (lowest at contact, highest at mid-stance)
  p.hipY = (-c2 * 0.048 - 0.012 - cautious * 0.06) * k;
  p.hipX = s * 0.032 * k;

  // Forward torso lean + hip/shoulder counter-twist + subtle sway
  p.torsoPitch = (0.09 + cautious * 0.15) * k + s2 * 0.018 * k;
  p.torsoYaw = -s * (0.14 - cautious * 0.04) * k;
  p.torsoRoll = -s * 0.048 * k;
  p.breathScale = 1.0 + Math.sin(t * 3.0) * 0.012;

  // Head tilts & nods gently following stride rhythm
  p.headRoll = Math.sin(phase - 0.35) * 0.068 * k + cautious * 0.08;
  p.headPitch = c2 * 0.032 * k - cautious * 0.05;
  p.headYaw = s * 0.04 * k;

  // Alternating legs with smooth knee bend during swing recovery & contact cushion
  const legAmp = (0.56 - cautious * 0.15) * k;
  p.lLegX = s * legAmp;
  p.rLegX = -s * legAmp;
  p.lKneeX = (0.08 + cautious * 0.22 + Math.max(0, -c) * 0.66 + Math.max(0, s) * 0.14) * k;
  p.rKneeX = (0.08 + cautious * 0.22 + Math.max(0, c) * 0.66 + Math.max(0, -s) * 0.14) * k;
  p.lFootX = -s * 0.22 * k + Math.max(0, -c) * 0.25 * k;
  p.rFootX = s * 0.22 * k + Math.max(0, c) * 0.25 * k;

  // Opposite arm swing with natural trailing elbow bend (cautious mode raises hands slightly)
  const armAmp = (0.54 - cautious * 0.18) * k;
  p.lArmX = -s * armAmp - cautious * 0.32;
  p.rArmX = s * armAmp - cautious * 0.38;
  p.lArmZ = 0.18 + cautious * 0.14;
  p.rArmZ = -0.18 - cautious * 0.14;
  p.lElbowX = -0.26 - cautious * 0.35 - Math.max(0, s) * 0.38 * k;
  p.rElbowX = -0.26 - cautious * 0.35 - Math.max(0, -s) * 0.38 * k;
  return p;
}

/** Energetic running cycle with strong knee drive, pumping bent arms, forward lean & flight bob */
export function makeRunPose(phase, t) {
  const p = zeroPose();
  const s = Math.sin(phase);
  const c = Math.cos(phase);
  const c2 = Math.cos(phase * 2.0);

  p.hipY = -c2 * 0.095 + 0.02;
  p.hipX = s * 0.045;
  p.torsoPitch = 0.26 + c2 * 0.035;
  p.torsoYaw = -s * 0.22;
  p.torsoRoll = -s * 0.075;
  p.headRoll = Math.sin(phase - 0.3) * 0.095;
  p.headPitch = -0.10 + c2 * 0.04;

  p.lLegX = s * 0.92;
  p.rLegX = -s * 0.92;
  p.lKneeX = 0.16 + Math.max(0, -c) * 1.15 + Math.max(0, s) * 0.22;
  p.rKneeX = 0.16 + Math.max(0, c) * 1.15 + Math.max(0, -s) * 0.22;
  p.lFootX = -s * 0.32 + Math.max(0, -c) * 0.35;
  p.rFootX = s * 0.32 + Math.max(0, c) * 0.35;

  p.lArmX = -s * 0.95 - 0.18;
  p.rArmX = s * 0.95 - 0.18;
  p.lArmZ = 0.22;
  p.rArmZ = -0.22;
  p.lElbowX = -1.05 - Math.max(0, s) * 0.35;
  p.rElbowX = -1.05 - Math.max(0, -s) * 0.35;
  return p;
}

/** Anticipation squat/coil before jumping, sprinting, pointing, or lunging */
export function makeAnticipationPose(t) {
  const p = zeroPose();
  p.hipY = -0.14;
  p.torsoPitch = 0.24;
  p.headPitch = -0.10;
  p.lLegX = -0.22; p.lKneeX = 0.52; p.lFootX = -0.22;
  p.rLegX = -0.18; p.rKneeX = 0.48; p.rFootX = -0.20;
  p.lArmX = 0.34; p.lArmZ = 0.26; p.lElbowX = -0.55;
  p.rArmX = 0.34; p.rArmZ = -0.26; p.rElbowX = -0.55;
  return p;
}

export function makeSurprisedPose(t) {
  const p = zeroPose();
  const tremor = Math.sin(t * 28.0) * 0.018;
  p.hipY = 0.04;
  p.torsoPitch = -0.16 + tremor;
  p.headPitch = -0.08;
  p.lArmX = -0.95; p.lArmZ = 0.85; p.lElbowX = -0.78;
  p.rArmX = -0.95; p.rArmZ = -0.85; p.rElbowX = -0.78;
  p.lLegX = -0.14; p.lKneeX = 0.28;
  p.rLegX = 0.14; p.rKneeX = 0.28;
  return p;
}

export function makeCuriousInspectPose(t, seed = 0) {
  const p = makeIdlePose(t, seed);
  p.hipY = -0.05 + Math.sin(t * 2.5) * 0.015;
  p.torsoPitch = 0.24;
  p.headRoll = 0.14 + Math.sin(t * 1.4 + seed) * 0.04;
  p.headPitch = 0.08;
  p.lLegX = 0.12; p.lKneeX = 0.26;
  p.rLegX = -0.10; p.rKneeX = 0.24;
  p.rArmX = -0.82; p.rArmZ = -0.18; p.rElbowX = -0.42;
  p.lArmX = 0.18; p.lArmZ = 0.28; p.lElbowX = -0.45;
  return p;
}

export function makeWavePose(t) {
  const p = zeroPose();
  const w = Math.sin(t * 12.5);
  p.hipY = Math.abs(w) * 0.025;
  p.torsoPitch = 0.04;
  p.torsoRoll = -0.07 + w * 0.035;
  p.headRoll = -0.08 + w * 0.04;
  p.rArmX = -0.35;
  p.rArmZ = -2.35 + w * 0.42;
  p.rElbowX = -0.38 - Math.max(0, w) * 0.22;
  p.lArmX = 0.12; p.lArmZ = 0.26; p.lElbowX = -0.38;
  p.lKneeX = 0.10; p.rKneeX = 0.10;
  return p;
}

export function makePointPose(t, mirror = false) {
  const p = makeIdlePose(t, mirror ? 2.1 : 0.4);
  const pulse = Math.sin(t * 5.0) * 0.04;
  p.hipY = -0.03;
  p.torsoPitch = 0.18;
  p.torsoYaw = mirror ? 0.14 : -0.14;
  p.lKneeX = 0.18; p.rKneeX = 0.18;
  if (!mirror) {
    p.rArmX = -1.16 + pulse; p.rArmZ = -0.20; p.rElbowX = -0.14;
    p.lArmX = 0.22; p.lArmZ = 0.30; p.lElbowX = -0.48;
  } else {
    p.lArmX = -1.16 + pulse; p.lArmZ = 0.20; p.lElbowX = -0.14;
    p.rArmX = 0.22; p.rArmZ = -0.30; p.rElbowX = -0.48;
  }
  return p;
}

export function makeWindBracePose(t, wind = 1.0, seed = 0) {
  const p = zeroPose();
  const gust = Math.sin(t * 11.0 + seed) * 0.04 * wind;
  p.hipY = -0.10;
  p.torsoPitch = 0.26 + wind * 0.14 + gust;
  p.torsoRoll = -0.08 * wind + gust * 0.6;
  p.headPitch = 0.14;
  p.headRoll = -0.10 * wind;
  p.lLegX = 0.24; p.lKneeX = 0.42; p.lLegZ = 0.12;
  p.rLegX = -0.22; p.rKneeX = 0.45; p.rLegZ = -0.12;
  // One arm raised shielding eyes, other bracing
  p.lArmX = -1.42 + gust; p.lArmZ = 0.32; p.lElbowX = -1.25;
  p.rArmX = -0.65; p.rArmZ = -0.52; p.rElbowX = -0.55;
  return p;
}

/** Protective crouch wrapping body & arms around the flickering crystal against the storm */
export function makeShieldCrystalPose(t, wind = 1.0, seed = 0) {
  const p = zeroPose();
  const shiver = Math.sin(t * 16.0 + seed) * 0.022 * wind;
  p.hipY = -0.14 + shiver * 0.4;
  p.torsoPitch = 0.34 + shiver;
  p.torsoRoll = Math.sin(t * 7.0 + seed) * 0.03 * wind;
  p.headPitch = 0.12;
  p.headRoll = Math.sin(t * 6.0 + seed) * 0.04;
  p.lLegX = 0.22; p.lKneeX = 0.54; p.lLegZ = 0.14; p.lFootX = -0.22;
  p.rLegX = -0.16; p.rKneeX = 0.50; p.rLegZ = -0.14; p.rFootX = -0.20;
  // Arms stretched forward and curved protectively around the crystal
  p.lArmX = -1.05; p.lArmZ = 0.55; p.lElbowX = -0.52;
  p.rArmX = -1.05; p.rArmZ = -0.55; p.rElbowX = -0.52;
  return p;
}

export function makeAmazedPose(t, seed = 0) {
  const p = zeroPose();
  const sway = Math.sin(t * 3.4 + seed);
  p.hipY = 0.02 + sway * 0.024;
  p.torsoPitch = -0.15;
  p.torsoRoll = sway * 0.03;
  p.headPitch = -0.32;
  p.lArmX = -2.18; p.lArmZ = -0.48 - sway * 0.08; p.lElbowX = -0.38;
  p.rArmX = -2.18; p.rArmZ = 0.48 + sway * 0.08; p.rElbowX = -0.38;
  p.lKneeX = 0.08; p.rKneeX = 0.08;
  return p;
}

export function makeCelebrateJumpPose(jumpU, t) {
  const p = zeroPose();
  const arc = Math.sin(clamp(jumpU, 0, 1) * Math.PI);
  p.hipY = arc * 0.36;
  p.torsoPitch = -0.12 * arc;
  p.headPitch = -0.22 * arc;
  p.lArmX = -2.35; p.lArmZ = -0.55; p.lElbowX = -0.25;
  p.rArmX = -2.35; p.rArmZ = 0.55; p.rElbowX = -0.25;
  p.lLegX = 0.22 * arc; p.lKneeX = 0.45 * arc;
  p.rLegX = -0.22 * arc; p.rKneeX = 0.45 * arc;
  return p;
}

/** Hands pressed tightly over ears, hunched against the 1883 acoustic shockwave */
export function makeCoverEarsPose(t, seed = 0) {
  const p = zeroPose();
  const tremor = Math.sin(t * 14.0 + seed) * 0.02;
  p.hipY = -0.08;
  p.torsoPitch = 0.16 + tremor;
  p.torsoRoll = Math.sin(t * 6.0 + seed) * 0.03;
  p.headPitch = 0.12;
  p.headRoll = Math.sin(t * 8.0 + seed) * 0.04;
  p.lLegX = 0.14; p.lKneeX = 0.30; p.lLegZ = 0.10;
  p.rLegX = -0.12; p.rKneeX = 0.28; p.rLegZ = -0.10;
  // Upper arms angled up-outward & forearms bent sharply inward so hands cover ears visibly
  p.lArmX = -2.35; p.lArmZ = -0.58; p.lElbowX = -1.25;
  p.rArmX = -2.35; p.rArmZ = 0.58; p.rElbowX = -1.25;
  return p;
}

/** Quiet, respectful solemn posture with slight head bow for memorial beat */
export function makeSolemnBowPose(t, seed = 0) {
  const p = makeIdlePose(t, seed);
  const breath = Math.sin(t * 1.6 + seed);
  p.hipY = -0.02 + breath * 0.01;
  p.torsoPitch = 0.11;
  p.headPitch = 0.22;
  p.headYaw = 0;
  p.headRoll = 0.02 * Math.sin(t * 0.6 + seed);
  p.lArmX = -0.45; p.lArmZ = -0.12; p.lElbowX = -0.58;
  p.rArmX = -0.45; p.rArmZ = 0.12; p.rElbowX = -0.58;
  p.lKneeX = 0.08; p.rKneeX = 0.08;
  return p;
}

// ---------------------------------------------------------------------------
// Articulated 2D-in-3D Stickman Character Rig
// ---------------------------------------------------------------------------
export class Stickman3D {
  constructor(options = {}) {
    this.mode = options.mode || 'final';
    this.isGrey = this.mode === 'grey';
    this.name = options.name || 'stickman';
    this.tunicColor = this.isGrey ? 0x9aa2b0 : options.tunicColor ?? 0xd85742;
    this.hatType = options.hatType || 'beanie';
    this.hatColor = this.isGrey ? 0x7f8796 : options.hatColor ?? 0xb73d31;
    this.accentColor = this.isGrey ? 0xc8ced8 : options.accentColor ?? 0xf6c945;
    this.enableBodyReceiveShadow = options.receiveShadow ?? true;

    this.root = new THREE.Group();
    this.bodyGroup = new THREE.Group();
    this.root.add(this.bodyGroup);

    const inkColor = this.isGrey ? 0x555c68 : 0x12151f;
    const limbMat = new THREE.MeshStandardMaterial({
      color: this.isGrey ? 0x626a78 : 0x161924,
      roughness: 0.78,
      metalness: 0.05,
    });
    const handMat = new THREE.MeshStandardMaterial({
      color: this.isGrey ? 0xd2d6de : 0xf4f6fa,
      roughness: 0.65,
      metalness: 0.02,
    });
    const tunicMat = new THREE.MeshStandardMaterial({
      color: this.tunicColor,
      roughness: 0.62,
      metalness: 0.04,
    });
    const headBaseMat = new THREE.MeshStandardMaterial({
      color: this.isGrey ? 0xd8dce4 : 0xfbfdff,
      roughness: 0.52,
      metalness: 0.02,
    });
    this.tunicMat = tunicMat;
    this.headBaseMat = headBaseMat;
    this._baseTunicColor = new THREE.Color(this.tunicColor);
    this._baseHatColor = new THREE.Color(this.hatColor);
    this._baseHeadColor = new THREE.Color(this.isGrey ? 0xd8dce4 : 0xfbfdff);
    this._shadingTmpCol = new THREE.Color();
    this._shadingState = null;

    // Soft ground contact shadow disc
    const shadowCanvas = document.createElement('canvas');
    shadowCanvas.width = 128;
    shadowCanvas.height = 128;
    const sctx = shadowCanvas.getContext('2d');
    const grad = sctx.createRadialGradient(64, 64, 8, 64, 64, 58);
    grad.addColorStop(0, 'rgba(18, 22, 42, 0.44)');
    grad.addColorStop(0.55, 'rgba(18, 22, 42, 0.18)');
    grad.addColorStop(1, 'rgba(18, 22, 42, 0.0)');
    sctx.fillStyle = grad;
    sctx.fillRect(0, 0, 128, 128);
    const contactTex = new THREE.CanvasTexture(shadowCanvas);
    const contactMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1.18, 1.18),
      new THREE.MeshBasicMaterial({
        map: contactTex,
        transparent: true,
        depthWrite: false,
      })
    );
    contactMesh.rotation.x = -Math.PI / 2;
    contactMesh.position.y = 0.03;
    this.root.add(contactMesh);
    this.contactMesh = contactMesh;

    const hipY = 0.74;
    this.hipY = hipY;

    this.hips = new THREE.Group();
    this.hips.position.y = hipY;
    this.bodyGroup.add(this.hips);

    // Torso
    this.torsoPivot = new THREE.Group();
    this.hips.add(this.torsoPivot);

    const torsoGeo = new THREE.CylinderGeometry(0.22, 0.31, 0.66, 16);
    const torsoMesh = new THREE.Mesh(torsoGeo, tunicMat);
    torsoMesh.position.y = 0.34;
    torsoMesh.castShadow = true;
    torsoMesh.receiveShadow = this.enableBodyReceiveShadow;
    torsoMesh.frustumCulled = false;
    if (!this.isGrey) addOutline(torsoMesh, 1.075, inkColor);
    this.torsoPivot.add(torsoMesh);
    this.torsoMesh = torsoMesh;

    // Scarf for beanie character (reacts dynamically to walk & wind!)
    if (this.hatType === 'beanie') {
      const scarfMat = new THREE.MeshStandardMaterial({
        color: this.accentColor,
        roughness: 0.65,
      });
      const collar = new THREE.Mesh(new THREE.TorusGeometry(0.23, 0.065, 10, 20), scarfMat);
      collar.rotation.x = Math.PI / 2;
      collar.position.y = 0.65;
      collar.castShadow = true;
      if (!this.isGrey) addOutline(collar, 1.09, inkColor);
      this.torsoPivot.add(collar);

      const scarfPivot = new THREE.Group();
      scarfPivot.position.set(-0.16, 0.62, 0.19);
      const tail = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.36, 0.055), scarfMat);
      tail.position.set(0, -0.17, 0);
      tail.castShadow = true;
      if (!this.isGrey) addOutline(tail, 1.12, inkColor);
      scarfPivot.add(tail);
      this.torsoPivot.add(scarfPivot);
      this.scarfTail = scarfPivot;
    }

    // Head
    this.headGroup = new THREE.Group();
    this.headGroup.position.y = 1.04;
    this.torsoPivot.add(this.headGroup);

    const headGeo = new THREE.SphereGeometry(0.41, 24, 20);
    const headMesh = new THREE.Mesh(headGeo, headBaseMat);
    headMesh.scale.set(1.03, 0.96, 0.95);
    headMesh.castShadow = true;
    headMesh.receiveShadow = this.enableBodyReceiveShadow;
    headMesh.frustumCulled = false;
    if (!this.isGrey) addOutline(headMesh, 1.075, inkColor);
    this.headGroup.add(headMesh);
    this.headMesh = headMesh;

    // Expressive 2D Face CanvasTexture
    this.faceCanvas = document.createElement('canvas');
    this.faceCanvas.width = 512;
    this.faceCanvas.height = 512;
    this.faceCtx = this.faceCanvas.getContext('2d');
    this.faceTex = new THREE.CanvasTexture(this.faceCanvas);
    this.faceTex.colorSpace = THREE.SRGBColorSpace;
    this.faceStateKey = '';

    const faceGeo = new THREE.SphereGeometry(
      0.422,
      20,
      16,
      Math.PI * 0.16,
      Math.PI * 0.68,
      Math.PI * 0.22,
      Math.PI * 0.56
    );
    const faceMat = new THREE.MeshBasicMaterial({
      map: this.faceTex,
      transparent: true,
      depthWrite: false,
    });
    const faceMesh = new THREE.Mesh(faceGeo, faceMat);
    faceMesh.scale.set(1.03, 0.96, 0.95);
    faceMesh.visible = !this.isGrey;
    this.headGroup.add(faceMesh);
    this.faceMesh = faceMesh;

    // Headgear
    const hatMat = new THREE.MeshStandardMaterial({
      color: this.hatColor,
      roughness: 0.68,
    });
    this.hatMat = hatMat;
    const accentMat = new THREE.MeshStandardMaterial({
      color: this.accentColor,
      roughness: 0.62,
    });

    if (this.hatType === 'beanie') {
      const dome = new THREE.Mesh(
        new THREE.SphereGeometry(0.425, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.44),
        hatMat
      );
      dome.position.y = 0.07;
      dome.scale.set(1.04, 0.95, 0.98);
      dome.castShadow = true;
      if (!this.isGrey) addOutline(dome, 1.07, inkColor);
      this.headGroup.add(dome);

      const brim = new THREE.Mesh(new THREE.TorusGeometry(0.405, 0.068, 10, 24), hatMat);
      brim.rotation.x = Math.PI / 2;
      brim.position.y = 0.16;
      brim.castShadow = true;
      if (!this.isGrey) addOutline(brim, 1.09, inkColor);
      this.headGroup.add(brim);

      const pom = new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 12), accentMat);
      pom.position.y = 0.50;
      pom.castShadow = true;
      if (!this.isGrey) addOutline(pom, 1.13, inkColor);
      this.headGroup.add(pom);
    } else {
      const dome = new THREE.Mesh(
        new THREE.SphereGeometry(0.425, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.43),
        hatMat
      );
      dome.position.y = 0.08;
      dome.scale.set(1.04, 0.92, 0.98);
      dome.castShadow = true;
      if (!this.isGrey) addOutline(dome, 1.07, inkColor);
      this.headGroup.add(dome);

      const visor = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.065, 0.34), hatMat);
      visor.position.set(0, 0.18, 0.34);
      visor.rotation.x = 0.12;
      visor.castShadow = true;
      if (!this.isGrey) addOutline(visor, 1.11, inkColor);
      this.headGroup.add(visor);
    }

    // Emotion badge sprites ("?" and "!")
    this.badgeQuestion = this._createBadgeSprite('?', '#FFD93D');
    this.badgeQuestion.position.set(0, 0.96, 0);
    this.badgeQuestion.visible = false;
    this.headGroup.add(this.badgeQuestion);

    this.badgeExclaim = this._createBadgeSprite('!', '#FF8A65');
    this.badgeExclaim.position.set(0, 0.96, 0);
    this.badgeExclaim.visible = false;
    this.headGroup.add(this.badgeExclaim);

    // Articulated 2-segment stickman limbs with ankle pivot for feet
    const makeLimb = (upperLen, lowerLen, radius, addHand) => {
      const joint = new THREE.Group();
      const upper = new THREE.Mesh(
        new THREE.CylinderGeometry(radius, radius * 0.95, upperLen, 10),
        limbMat
      );
      upper.position.y = -upperLen * 0.5;
      upper.castShadow = true;
      joint.add(upper);

      const knee = new THREE.Group();
      knee.position.y = -upperLen;
      joint.add(knee);

      const jointBall = new THREE.Mesh(new THREE.SphereGeometry(radius * 1.12, 10, 8), limbMat);
      jointBall.castShadow = true;
      knee.add(jointBall);

      const lower = new THREE.Mesh(
        new THREE.CylinderGeometry(radius * 0.95, radius * 0.88, lowerLen, 10),
        limbMat
      );
      lower.position.y = -lowerLen * 0.5;
      lower.castShadow = true;
      knee.add(lower);

      let ankle = null;
      if (addHand) {
        const hand = new THREE.Mesh(new THREE.SphereGeometry(0.082, 12, 10), handMat);
        hand.position.y = -lowerLen;
        hand.castShadow = true;
        if (!this.isGrey) addOutline(hand, 1.18, inkColor);
        knee.add(hand);
      } else {
        ankle = new THREE.Group();
        ankle.position.y = -lowerLen;
        const foot = new THREE.Mesh(new THREE.CapsuleGeometry(radius * 1.05, 0.14, 6, 10), limbMat);
        foot.rotation.x = Math.PI / 2;
        foot.position.set(0, 0, 0.075);
        foot.castShadow = true;
        ankle.add(foot);
        knee.add(ankle);
      }
      return { joint, knee, ankle };
    };

    this.armL = makeLimb(0.35, 0.34, 0.044, true);
    this.armL.joint.position.set(-0.27, 0.56, 0);
    this.torsoPivot.add(this.armL.joint);

    this.armR = makeLimb(0.35, 0.34, 0.044, true);
    this.armR.joint.position.set(0.27, 0.56, 0);
    this.torsoPivot.add(this.armR.joint);

    this.legL = makeLimb(0.38, 0.38, 0.048, false);
    this.legL.joint.position.set(-0.14, 0.04, 0);
    this.hips.add(this.legL.joint);

    this.legR = makeLimb(0.38, 0.38, 0.048, false);
    this.legR.joint.position.set(0.14, 0.04, 0);
    this.hips.add(this.legR.joint);

    // Exact foot capsule bottom envelope constants for world-space ground clamping
    this.footRadius = 0.048 * 1.05;
    this._footLocalSamples = [
      new THREE.Vector3(0, 0, 0.005), // heel sphere center
      new THREE.Vector3(0, 0, 0.075), // midsole center
      new THREE.Vector3(0, 0, 0.145), // toe sphere center
    ];
    this._tmpFootWorld = new THREE.Vector3();
    this._lastFaceState = null;

    // Disable frustum culling across all animated character parts so dynamic pose/scale
    // transforms can never drop torso/head/limb meshes against stale bounding spheres.
    this.root.traverse((obj) => {
      if (obj.isMesh || obj.isSprite) {
        obj.frustumCulled = false;
      }
    });

    this.drawFace('neutral', 0, 0, 0, 0, 0);
  }

  _createBadgeSprite(symbol, fill) {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d');
    ctx.font = '900 94px "Liberation Sans", "DejaVu Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 16;
    ctx.strokeStyle = '#11141e';
    ctx.strokeText(symbol, 64, 68);
    ctx.fillStyle = fill;
    ctx.fillText(symbol, 64, 68);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true }));
    sp.scale.set(0.54, 0.54, 1);
    return sp;
  }

  drawFace(expression = 'neutral', lookX = 0, lookY = 0, cyanGlow = 0, mouthOpen = 0, blink = 0) {
    if (this.isGrey) return;
    // Hysteresis deadband prevents tiny frame-to-frame micro-oscillations from causing redraw pops
    const prev = this._lastFaceState;
    if (
      prev &&
      prev.expression === expression &&
      Math.abs(lookX - prev.lookX) < 0.012 &&
      Math.abs(lookY - prev.lookY) < 0.012 &&
      Math.abs(cyanGlow - prev.cyanGlow) < 0.015 &&
      Math.abs(mouthOpen - prev.mouthOpen) < 0.015 &&
      Math.abs(blink - prev.blink) < 0.02
    ) {
      return;
    }

    // Fine quantization for deterministic cache key while rendering continuous sub-pixel coordinates
    const qx = Math.round(lookX * 80);
    const qy = Math.round(lookY * 80);
    const qg = Math.round(cyanGlow * 50);
    const qm = Math.round(mouthOpen * 50);
    const qb = Math.round(blink * 30);
    const key = `${expression}_${qx}_${qy}_${qg}_${qm}_${qb}`;
    if (key === this.faceStateKey) return;
    this.faceStateKey = key;
    this._lastFaceState = { expression, lookX, lookY, cyanGlow, mouthOpen, blink };

    const ctx = this.faceCtx;
    ctx.clearRect(0, 0, 512, 512);

    // Reactive crystal light bounce on face
    if (cyanGlow > 0.02) {
      const cg = ctx.createRadialGradient(256, 315, 22, 256, 260, 250);
      cg.addColorStop(0, `rgba(105, 244, 255, ${0.42 * cyanGlow})`);
      cg.addColorStop(1, 'rgba(105, 244, 255, 0)');
      ctx.fillStyle = cg;
      ctx.fillRect(0, 0, 512, 512);
    }

    const eyeY = 228;
    const eyeSep = 74;
    const isWide = expression === 'surprised' || expression === 'amazed';
    const isSquint = expression === 'determined' || expression === 'worried';
    const eyeW = isWide ? 54 : 46;
    const baseEyeH = isWide ? 76 : isSquint ? 54 : 64;
    const eyeH = Math.max(8, baseEyeH * (1.0 - blink * 0.88));
    const px = clamp(lookX, -1, 1) * 18;
    const py = clamp(-lookY, -1, 1) * 18;

    // Warm rosy cheek blushes for happy/relieved/amazed expressions
    if (expression === 'happy' || expression === 'relieved' || expression === 'amazed') {
      ctx.fillStyle = 'rgba(255, 130, 120, 0.28)';
      ctx.beginPath();
      ctx.ellipse(150, 308, 30, 16, 0, 0, Math.PI * 2);
      ctx.ellipse(362, 308, 30, 16, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Draw expressive oval cartoon eyes
    for (const side of [-1, 1]) {
      const ex = 256 + side * eyeSep;
      ctx.save();
      if (blink > 0.78) {
        // Closed blink curve
        ctx.strokeStyle = '#12151f';
        ctx.lineWidth = 14;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(ex, eyeY + 8, 36, Math.PI * 1.15, Math.PI * 1.85);
        ctx.stroke();
      } else if (expression === 'relieved') {
        // Warm happy crescent eyes (slightly open joyful smile eyes)
        ctx.beginPath();
        ctx.ellipse(ex, eyeY, eyeW, eyeH * 0.88, 0, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.lineWidth = 14;
        ctx.strokeStyle = '#12151f';
        ctx.stroke();

        const pr = 18;
        ctx.beginPath();
        ctx.arc(ex + px, eyeY + py, pr, 0, Math.PI * 2);
        ctx.fillStyle = '#12151f';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(ex + px - 6, eyeY + py - 7, 6.5, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.ellipse(ex, eyeY, eyeW, eyeH, 0, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.lineWidth = 14;
        ctx.strokeStyle = '#12151f';
        ctx.stroke();

        // Clip pupil inside eye
        ctx.clip();
        const pr = expression === 'surprised' ? 14 : expression === 'amazed' ? 20 : 18;
        ctx.beginPath();
        ctx.arc(ex + px, eyeY + py, pr, 0, Math.PI * 2);
        ctx.fillStyle = '#12151f';
        ctx.fill();

        // Primary catchlight + secondary sparkle when amazed
        ctx.beginPath();
        ctx.arc(ex + px - 6, eyeY + py - 8, 6.8, 0, Math.PI * 2);
        ctx.fillStyle = cyanGlow > 0.35 ? '#c6fcff' : '#ffffff';
        ctx.fill();
        if (expression === 'amazed' || expression === 'happy') {
          ctx.beginPath();
          ctx.arc(ex + px + 7, eyeY + py + 6, 3.6, 0, Math.PI * 2);
          ctx.fillStyle = '#ffffff';
          ctx.fill();
        }
      }
      ctx.restore();
    }

    // Expressive eyebrows matched to emotional beat
    ctx.strokeStyle = '#12151f';
    ctx.lineWidth = 14;
    ctx.lineCap = 'round';
    for (const side of [-1, 1]) {
      const ex = 256 + side * eyeSep;
      ctx.beginPath();
      if (expression === 'surprised' || expression === 'amazed') {
        ctx.arc(ex, eyeY - 78, 42, Math.PI * 1.15, Math.PI * 1.85);
      } else if (expression === 'worried' || expression === 'solemn') {
        // Inner corners raised gently (anxious for worried, soft reverent for solemn)
        const rise = expression === 'solemn' ? 10 : 14;
        if (side < 0) {
          ctx.moveTo(ex - 36, eyeY - 70);
          ctx.quadraticCurveTo(ex + 2, eyeY - 82, ex + 34, eyeY - 82 - rise);
        } else {
          ctx.moveTo(ex - 34, eyeY - 82 - rise);
          ctx.quadraticCurveTo(ex - 2, eyeY - 82, ex + 36, eyeY - 70);
        }
      } else if (expression === 'determined') {
        // Inner corners furrowed downward with resolve
        if (side < 0) {
          ctx.moveTo(ex - 36, eyeY - 88);
          ctx.quadraticCurveTo(ex + 2, eyeY - 76, ex + 36, eyeY - 62);
        } else {
          ctx.moveTo(ex - 36, eyeY - 62);
          ctx.quadraticCurveTo(ex - 2, eyeY - 76, ex + 36, eyeY - 88);
        }
      } else if (expression === 'curious') {
        if (side < 0) {
          ctx.moveTo(ex - 36, eyeY - 76);
          ctx.quadraticCurveTo(ex, eyeY - 90, ex + 34, eyeY - 76);
        } else {
          ctx.moveTo(ex - 34, eyeY - 88);
          ctx.quadraticCurveTo(ex, eyeY - 108, ex + 36, eyeY - 88);
        }
      } else if (expression === 'happy' || expression === 'relieved') {
        ctx.moveTo(ex - 34, eyeY - 78);
        ctx.quadraticCurveTo(ex, eyeY - 98, ex + 34, eyeY - 78);
      } else {
        ctx.moveTo(ex - 34, eyeY - 76);
        ctx.quadraticCurveTo(ex, eyeY - 88, ex + 34, eyeY - 76);
      }
      ctx.stroke();
    }

    // Expressive cartoon mouth + animated lip-sync during character dialog!
    const my = 352;
    ctx.strokeStyle = '#12151f';
    ctx.fillStyle = '#241a2b';
    ctx.lineWidth = 14;
    ctx.lineCap = 'round';

    if (mouthOpen > 0.08) {
      // Dynamic lip-sync speaking mouth (scales smoothly with syllable energy)
      const mw = 22 + mouthOpen * 22;
      const mh = 12 + mouthOpen * 28;
      ctx.beginPath();
      ctx.ellipse(256, my + 2, mw, mh, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Subtle warm tongue highlight when mouth is wide open
      if (mouthOpen > 0.45) {
        ctx.beginPath();
        ctx.ellipse(256, my + mh * 0.48, mw * 0.55, mh * 0.36, 0, 0, Math.PI * 2);
        ctx.fillStyle = '#d96b78';
        ctx.fill();
      }
    } else if (expression === 'surprised' || expression === 'amazed') {
      ctx.beginPath();
      ctx.ellipse(256, my + 4, expression === 'amazed' ? 32 : 24, expression === 'amazed' ? 40 : 32, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (expression === 'worried') {
      ctx.beginPath();
      ctx.moveTo(224, my + 12);
      ctx.quadraticCurveTo(256, my - 10, 288, my + 12);
      ctx.stroke();
    } else if (expression === 'solemn') {
      ctx.beginPath();
      ctx.moveTo(228, my + 6);
      ctx.quadraticCurveTo(256, my + 2, 284, my + 6);
      ctx.stroke();
    } else if (expression === 'determined') {
      ctx.beginPath();
      ctx.moveTo(222, my + 4);
      ctx.quadraticCurveTo(256, my - 4, 290, my + 4);
      ctx.stroke();
    } else if (expression === 'curious') {
      ctx.beginPath();
      ctx.ellipse(256, my + 2, 16, 18, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (expression === 'happy' || expression === 'relieved') {
      ctx.beginPath();
      ctx.arc(256, my - 14, 46, 0.16 * Math.PI, 0.84 * Math.PI);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(256, my - 18, 34, 0.25 * Math.PI, 0.75 * Math.PI);
      ctx.stroke();
    }

    this.faceTex.needsUpdate = true;
  }

  /**
   * Stabilize character body shading band during high-contrast twilight beats (e.g. senja_merah).
   * Stateless and strictly clamped so parallel render workers always produce identical results,
   * base diffuse colors can never become zero/black, and receiveShadow is never toggled at runtime.
   */
  applyShadingLock(shadingLock = null) {
    if (this.isGrey) return;

    // Always keep core body/head/hat meshes & diffuse colors valid and visible
    this.torsoMesh.visible = true;
    this.headMesh.visible = true;
    this.tunicMat.visible = true;
    this.headBaseMat.visible = true;
    this.hatMat.visible = true;
    this.tunicMat.color.copy(this._baseTunicColor);
    this.headBaseMat.color.copy(this._baseHeadColor);
    this.hatMat.color.copy(this._baseHatColor);

    const rawW = shadingLock && Number.isFinite(shadingLock.weight) ? shadingLock.weight : 0;
    const w = clamp(rawW, 0, 1);
    const rawFloor = shadingLock && Number.isFinite(shadingLock.bandFloor) ? shadingLock.bandFloor : 0.36;
    const bandFloor = clamp(rawFloor, 0, 0.85);
    const tintHex = shadingLock && Number.isFinite(shadingLock.tintHex) ? shadingLock.tintHex : 0x5c2432;

    if (w <= 0.001) {
      this.tunicMat.emissive.setHex(0x000000);
      this.tunicMat.emissiveIntensity = 0.0;
      this.tunicMat.roughness = 0.62;
      this.hatMat.emissive.setHex(0x000000);
      this.hatMat.emissiveIntensity = 0.0;
      this.headBaseMat.emissive.setHex(0x000000);
      this.headBaseMat.emissiveIntensity = 0.0;
      return;
    }

    // Lock body/hat/head into a smooth, harmonious twilight shading band (no bright <-> dark flipping!)
    this._shadingTmpCol.setHex(tintHex);
    this.tunicMat.emissive.copy(this._baseTunicColor).lerp(this._shadingTmpCol, 0.28);
    this.tunicMat.emissiveIntensity = w * bandFloor;
    this.tunicMat.roughness = lerp(0.62, 0.88, w);

    this.hatMat.emissive.copy(this._baseHatColor).lerp(this._shadingTmpCol, 0.26);
    this.hatMat.emissiveIntensity = w * (bandFloor * 0.82);

    this.headBaseMat.emissive.copy(this._baseHeadColor).lerp(this._shadingTmpCol, 0.35);
    this.headBaseMat.emissiveIntensity = w * 0.18;
  }

  /**
   * Apply a continuously interpolated joint pose dictionary + ground clamp + 3D gaze + lip-sync + wind physics.
   */
  applyState({
    x = 0,
    z = 0,
    facingYaw = 0,
    poseData,
    t = 0,
    windStrength = 0,
    expression = 'neutral',
    lookTarget = null,
    cameraPos = null,
    cyanGlow = 0,
    mouthOpen = 0,
    badge = null, // null | '?' | '!'
    blinkSeed = 0,
    isJump = false,
    jumpWeight = 0,
    getHeightFn = getTerrainHeight,
    shadingLock = null,
  }) {
    const gy = getHeightFn(x, z);
    this.root.position.set(x, gy, z);
    this.bodyGroup.rotation.y = facingYaw;

    // Badges
    this.badgeQuestion.visible = badge === '?' && !this.isGrey;
    this.badgeExclaim.visible = badge === '!' && !this.isGrey;
    if (badge) {
      const sp = badge === '?' ? this.badgeQuestion : this.badgeExclaim;
      sp.position.y = 0.94 + Math.sin(t * 7.5) * 0.08;
    }

    const p = poseData || zeroPose();

    this.hips.position.set(p.hipX, this.hipY + p.hipY, 0);
    this.torsoPivot.rotation.set(p.torsoPitch, p.torsoYaw, p.torsoRoll);
    this.torsoMesh.scale.set(p.breathScale, 1.0, p.breathScale);

    this.legL.joint.rotation.set(p.lLegX, 0, p.lLegZ);
    this.legL.knee.rotation.set(p.lKneeX, 0, 0);
    if (this.legL.ankle) this.legL.ankle.rotation.set(p.lFootX, 0, 0);

    this.legR.joint.rotation.set(p.rLegX, 0, p.rLegZ);
    this.legR.knee.rotation.set(p.rKneeX, 0, 0);
    if (this.legR.ankle) this.legR.ankle.rotation.set(p.rFootX, 0, 0);

    this.armL.joint.rotation.set(p.lArmX, 0, p.lArmZ);
    this.armL.knee.rotation.set(p.lElbowX, 0, 0);
    this.armR.joint.rotation.set(p.rArmX, 0, p.rArmZ);
    this.armR.knee.rotation.set(p.rElbowX, 0, 0);

    // World-space foot ground clamping: ensure lowest stance foot touches terrain cleanly
    // (Jump arcs are excluded when airborne, while still preventing ground penetration on takeoff/landing)
    this.root.updateMatrixWorld(true);
    let minClearance = Infinity;
    const ankles = [this.legL.ankle, this.legR.ankle];
    for (const ankle of ankles) {
      if (!ankle) continue;
      for (const localPt of this._footLocalSamples) {
        this._tmpFootWorld.copy(localPt).applyMatrix4(ankle.matrixWorld);
        const surfY = getHeightFn(this._tmpFootWorld.x, this._tmpFootWorld.z);
        const clearance = (this._tmpFootWorld.y - this.footRadius) - surfY;
        if (clearance < minClearance) minClearance = clearance;
      }
    }

    let finalClearance = 0;
    if (Number.isFinite(minClearance)) {
      const GROUND_EPS = 0.002;
      const clampDelta = GROUND_EPS - minClearance;
      let effectiveDelta = clampDelta;
      if (isJump || jumpWeight > 0) {
        const jw = isJump ? Math.max(jumpWeight, 1.0) : clamp(jumpWeight, 0, 1);
        // Never sink below ground even during jump, but allow airborne lift according to jumpWeight
        effectiveDelta = clampDelta > 0 ? clampDelta : lerp(clampDelta, 0, jw);
      }
      this.root.position.y += effectiveDelta;
      finalClearance = Math.max(0, minClearance + effectiveDelta);
    }

    // Keep contact shadow flush on terrain surface and subtly scale with airborne height
    this.contactMesh.position.y = (gy - this.root.position.y) + 0.025;
    const jumpFactor = clamp(1.0 - finalClearance * 0.9, 0.55, 1.05);
    this.contactMesh.scale.setScalar(jumpFactor);

    // Subtle camera-readability head bias blended smoothly with lookTarget
    let extraHeadYaw = 0;
    let extraHeadPitch = 0;
    let lookX = 0;
    let lookY = 0;

    if (lookTarget) {
      const headWorldY = this.root.position.y + this.hipY + p.hipY + 1.04;
      const dx = lookTarget.x - x;
      const dy = lookTarget.y - headWorldY;
      const dz = lookTarget.z - z;
      const horizDist = Math.max(0.15, Math.hypot(dx, dz));
      const worldYaw = Math.atan2(dx, dz);
      const relYaw = Math.atan2(Math.sin(worldYaw - facingYaw), Math.cos(worldYaw - facingYaw));
      const worldPitch = -Math.atan2(dy, horizDist);

      extraHeadYaw = clamp(relYaw * 0.42, -0.58, 0.58);
      extraHeadPitch = clamp(worldPitch * 0.48, -0.45, 0.35);

      // Pupils track the residual angle toward the 3D object!
      const pupilYaw = relYaw - extraHeadYaw;
      const pupilPitch = -worldPitch - (-extraHeadPitch);
      lookX = clamp(pupilYaw * 1.15, -0.95, 0.95);
      lookY = clamp(pupilPitch * 1.35 + (dy / (horizDist + 1.2)) * 0.45, -0.85, 0.85);
    } else if (cameraPos) {
      const camYaw = Math.atan2(cameraPos.x - x, cameraPos.z - z);
      const relCam = Math.atan2(Math.sin(camYaw - facingYaw), Math.cos(camYaw - facingYaw));
      extraHeadYaw = clamp(relCam * 0.32, -0.45, 0.45);
    }

    this.headGroup.rotation.set(
      p.headPitch + extraHeadPitch,
      p.headYaw + extraHeadYaw,
      p.headRoll
    );

    // Scarf physics reacts smoothly to movement + wind storm!
    if (this.scarfTail) {
      const flutter = Math.sin(t * (5.2 + windStrength * 14.0)) * (0.14 + windStrength * 0.34);
      this.scarfTail.rotation.z = 0.24 + windStrength * 0.95 + flutter;
      this.scarfTail.rotation.x = -0.18 - windStrength * 0.45 + Math.cos(t * 9.0) * 0.08 * windStrength;
    }

    // Natural periodic eye blink (suppressed during wide-eyed surprise/amazement)
    let blink = 0;
    if (expression !== 'surprised' && expression !== 'amazed') {
      const blinkPeriod = 3.55;
      const bPhase = (t + blinkSeed) % blinkPeriod;
      if (bPhase < 0.14) {
        blink = Math.sin((bPhase / 0.14) * Math.PI);
      }
    }

    this.drawFace(expression, lookX, lookY, cyanGlow, mouthOpen, blink);
    this.applyShadingLock(shadingLock);
    this.root.updateMatrixWorld(true);
  }
}

// ---------------------------------------------------------------------------
// 3D Valley Environment Builder (Bright Dusk + Foreground Props + Wind + Light Trail)
// ---------------------------------------------------------------------------
export function buildValleyEnvironment(scene, mode = 'final') {
  const isGrey = mode === 'grey';
  const rand = seededRandom(202609);

  // Lighter, richer twilight fog (keeps mood senja while preventing muddy blackness!)
  scene.fog = new THREE.FogExp2(isGrey ? 0xc4cad4 : 0x3b315e, isGrey ? 0.014 : 0.0128);
  scene.background = new THREE.Color(isGrey ? 0xc8ced8 : 0x222048);

  // Rich Golden-Violet Dusk Sky Gradient Dome
  const skyGeo = new THREE.SphereGeometry(120, 32, 20);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      topColor: { value: new THREE.Color(isGrey ? 0xaab2bf : 0x1c2352) },
      midColor: { value: new THREE.Color(isGrey ? 0xc6ccd6 : 0x5c3e82) },
      horizonColor: { value: new THREE.Color(isGrey ? 0xd9dde4 : 0xf49362) },
      bottomColor: { value: new THREE.Color(isGrey ? 0xb8bec8 : 0x312b4f) },
      uStormDim: { value: 0.0 },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 midColor;
      uniform vec3 horizonColor;
      uniform vec3 bottomColor;
      uniform float uStormDim;
      varying vec3 vWorldPos;
      void main() {
        float h = normalize(vWorldPos).y;
        vec3 col;
        if (h >= 0.0) {
          float t1 = smoothstep(0.0, 0.28, h);
          float t2 = smoothstep(0.24, 0.75, h);
          col = mix(horizonColor, midColor, t1);
          col = mix(col, topColor, t2);
        } else {
          col = mix(horizonColor, bottomColor, smoothstep(0.0, -0.25, h));
        }
        col = mix(col, col * vec3(0.72, 0.76, 0.90), uStormDim * 0.55);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  scene.add(skyDome);

  // Soft circular glow texture (reused for stars, moon halo, light trail orbs)
  const orbCanvas = document.createElement('canvas');
  orbCanvas.width = 64;
  orbCanvas.height = 64;
  const octx = orbCanvas.getContext('2d');
  const og = octx.createRadialGradient(32, 32, 2, 32, 32, 30);
  og.addColorStop(0, 'rgba(255,255,255,1)');
  og.addColorStop(0.42, 'rgba(255,255,255,0.82)');
  og.addColorStop(1, 'rgba(255,255,255,0)');
  octx.fillStyle = og;
  octx.fillRect(0, 0, 64, 64);
  const orbTex = new THREE.CanvasTexture(orbCanvas);

  let starsPoints = null;
  const clouds = [];
  if (!isGrey) {
    // Glowing Crescent/Full Dusk Moon
    const moon = new THREE.Mesh(
      new THREE.SphereGeometry(3.8, 24, 24),
      new THREE.MeshBasicMaterial({ color: 0xffebb0, fog: false })
    );
    moon.position.set(14, 30, -72);
    scene.add(moon);

    const haloCanvas = document.createElement('canvas');
    haloCanvas.width = 256;
    haloCanvas.height = 256;
    const hctx = haloCanvas.getContext('2d');
    const hg = hctx.createRadialGradient(128, 128, 22, 128, 128, 124);
    hg.addColorStop(0, 'rgba(255, 232, 168, 0.72)');
    hg.addColorStop(0.45, 'rgba(255, 190, 140, 0.24)');
    hg.addColorStop(1, 'rgba(255, 180, 120, 0)');
    hctx.fillStyle = hg;
    hctx.fillRect(0, 0, 256, 256);
    const moonHalo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: new THREE.CanvasTexture(haloCanvas),
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      })
    );
    moonHalo.position.copy(moon.position);
    moonHalo.scale.set(24, 24, 1);
    scene.add(moonHalo);

    // 3D Starfield
    const starPositions = [];
    for (let i = 0; i < 260; i++) {
      const theta = rand() * Math.PI * 2;
      const phi = rand() * Math.PI * 0.40 + 0.06;
      const r = 95;
      starPositions.push(
        r * Math.sin(phi) * Math.cos(theta),
        r * Math.cos(phi) + 8,
        r * Math.sin(phi) * Math.sin(theta)
      );
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.Float32BufferAttribute(starPositions, 3));
    starsPoints = new THREE.Points(
      starGeo,
      new THREE.PointsMaterial({
        color: 0xf8faff,
        map: orbTex,
        size: 1.05,
        transparent: true,
        opacity: 0.85,
        alphaTest: 0.02,
        depthWrite: false,
        fog: false,
      })
    );
    scene.add(starsPoints);

    // Warm sunset-lit 3D Clouds
    const cloudMat = new THREE.MeshStandardMaterial({
      color: 0xa47b96,
      emissive: 0x4b2f4d,
      roughness: 0.92,
      flatShading: true,
      fog: false,
    });
    const cloudSpecs = [
      [-18, 21, -48, 1.35],
      [9, 24, -55, 1.2],
      [25, 18, -42, 1.05],
      [-28, 16, -36, 1.0],
      [-1, 27, -60, 1.45],
    ];
    for (const [cx, cy, cz, cs] of cloudSpecs) {
      const cg = new THREE.Group();
      const puffs = [
        [0, 0, 0, 2.2],
        [-1.8, -0.35, 0.2, 1.55],
        [1.9, -0.25, -0.1, 1.65],
        [0.4, 0.5, 0.3, 1.4],
      ];
      for (const [px, py, pz, pr] of puffs) {
        const m = new THREE.Mesh(new THREE.DodecahedronGeometry(pr, 1), cloudMat);
        m.position.set(px, py, pz);
        m.scale.set(1.3, 0.65, 0.85);
        cg.add(m);
      }
      cg.position.set(cx, cy, cz);
      cg.scale.setScalar(cs);
      scene.add(cg);
      clouds.push({ group: cg, baseX: cx, speed: 0.22 + rand() * 0.16 });
    }
  }

  // -------------------------------------------------------------------------
  // Balanced Golden-Violet Twilight Lighting + Clean Shadow Map
  // -------------------------------------------------------------------------
  const hemiLight = new THREE.HemisphereLight(
    isGrey ? 0xffffff : 0xaebef5,
    isGrey ? 0x828996 : 0x4c5270,
    isGrey ? 1.02 : 1.32
  );
  scene.add(hemiLight);

  const dirLight = new THREE.DirectionalLight(
    isGrey ? 0xfffdf8 : 0xffd6a0,
    isGrey ? 1.32 : 1.78
  );
  const shadowMapSize = 2048;
  const shadowHalfExtent = 14.5;
  const shadowTexelSize = (shadowHalfExtent * 2) / shadowMapSize;
  const lightOffset = new THREE.Vector3(13, 19, -11);
  const lightZAxis = lightOffset.clone().normalize();
  const lightXAxis = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), lightZAxis).normalize();
  const lightYAxis = new THREE.Vector3().crossVectors(lightZAxis, lightXAxis).normalize();
  const rawShadowFocus = new THREE.Vector3();
  const snappedShadowFocus = new THREE.Vector3();

  dirLight.position.copy(lightOffset);
  dirLight.castShadow = true;
  dirLight.shadow.mapSize.width = shadowMapSize;
  dirLight.shadow.mapSize.height = shadowMapSize;
  dirLight.shadow.camera.near = 2;
  dirLight.shadow.camera.far = 54;
  dirLight.shadow.camera.left = -shadowHalfExtent;
  dirLight.shadow.camera.right = shadowHalfExtent;
  dirLight.shadow.camera.top = shadowHalfExtent;
  dirLight.shadow.camera.bottom = -shadowHalfExtent;
  dirLight.shadow.bias = -0.0008;
  dirLight.shadow.normalBias = 0.09;
  scene.add(dirLight);
  scene.add(dirLight.target);

  // Soft cool-violet front fill light so faces & foreground props read vividly
  const fillLight = new THREE.DirectionalLight(
    isGrey ? 0xdbe2f0 : 0x96b8f5,
    isGrey ? 0.40 : 0.68
  );
  fillLight.position.set(-9, 8, 13);
  scene.add(fillLight);

  // -------------------------------------------------------------------------
  // 3D Valley Heightmap Terrain Mesh (120x144 shared grid, consistent with getTerrainHeight)
  // -------------------------------------------------------------------------
  const terrainGeo = new THREE.PlaneGeometry(
    TERRAIN_WIDTH,
    TERRAIN_DEPTH,
    TERRAIN_SEG_X,
    TERRAIN_SEG_Z
  );
  terrainGeo.rotateX(-Math.PI / 2);
  const posAttr = terrainGeo.attributes.position;
  const colors = new Float32Array(posAttr.count * 3);
  const cPath = new THREE.Color(isGrey ? 0xb8bec9 : 0xc9a57a);
  const cPathEdge = new THREE.Color(isGrey ? 0xa8afbb : 0x8b8364);
  const cGrass = new THREE.Color(isGrey ? 0x9ca4b0 : 0x4c7c58);
  const cSlope = new THREE.Color(isGrey ? 0x8f97a5 : 0x3b5362);
  const tmpCol = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    const y = getTerrainHeight(x, z);
    posAttr.setY(i, y);

    const distPath = Math.abs(x - pathCenterX(z));
    const pathBlend = 1.0 - smoothstep(1.0, 2.35, distPath);
    const edgeBlend = smoothstep(0.9, 1.85, distPath) * (1.0 - smoothstep(1.85, 3.1, distPath));
    const slopeBlend = smoothstep(1.0, 4.4, y);

    tmpCol.copy(cGrass).lerp(cSlope, slopeBlend);
    tmpCol.lerp(cPathEdge, edgeBlend * 0.55);
    tmpCol.lerp(cPath, pathBlend);

    const n = (Math.sin(x * 1.2 + z * 1.5) * 0.5 + 0.5) * 0.06 - 0.03;
    colors[i * 3] = clamp(tmpCol.r + n, 0, 1);
    colors[i * 3 + 1] = clamp(tmpCol.g + n, 0, 1);
    colors[i * 3 + 2] = clamp(tmpCol.b + n, 0, 1);
  }
  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  terrainGeo.computeVertexNormals();

  const terrainMesh = new THREE.Mesh(
    terrainGeo,
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.90,
      metalness: 0.02,
      flatShading: true,
    })
  );
  terrainMesh.receiveShadow = true;
  scene.add(terrainMesh);

  // Distant 3D Mountain Silhouette Peaks (warm twilight indigo-violet)
  const mtnMat = new THREE.MeshStandardMaterial({
    color: isGrey ? 0x9aa2b0 : 0x514c7e,
    roughness: 0.94,
    flatShading: true,
  });
  const mountainSpecs = [
    [-26, -42, 19, 17],
    [-7, -48, 22, 20],
    [13, -45, 21, 18],
    [32, -38, 18, 16],
    [-38, -20, 16, 14],
    [38, -18, 16, 14],
  ];
  for (const [mx, mz, mr, mh] of mountainSpecs) {
    const m = new THREE.Mesh(new THREE.ConeGeometry(mr, mh, 7), mtnMat);
    m.position.set(mx, mh * 0.42 - 1.5, mz);
    m.rotation.y = rand() * Math.PI;
    m.castShadow = false;
    m.receiveShadow = false;
    scene.add(m);
  }

  // -------------------------------------------------------------------------
  // 3D Stylized Pine Trees (sway dynamically during wind storm!)
  // -------------------------------------------------------------------------
  const trunkMat = new THREE.MeshStandardMaterial({
    color: isGrey ? 0x868e9c : 0x6f4b34,
    roughness: 0.88,
    flatShading: true,
  });
  const pineColors = isGrey ? [0xa4acb8, 0x9aa2b0, 0xb0b7c4] : [0x357a5d, 0x428c68, 0x2e6852];
  const pineMats = pineColors.map(
    (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.80, flatShading: true })
  );
  const swayTrees = [];

  function addPineTree(x, z, scale = 1.0) {
    const g = new THREE.Group();
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.25, 1.3, 7), trunkMat);
    trunk.position.y = 0.65;
    trunk.castShadow = true;
    g.add(trunk);

    const crown = new THREE.Group();
    crown.position.y = 1.05;
    const mat = pineMats[Math.floor(rand() * pineMats.length)];
    const tiers = [
      [1.25, 1.75, 0.70],
      [0.98, 1.55, 1.60],
      [0.68, 1.35, 2.40],
    ];
    for (const [r, h, y] of tiers) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(r, h, 7), mat);
      cone.position.y = y;
      cone.rotation.y = rand() * 0.8;
      cone.castShadow = true;
      crown.add(cone);
    }
    g.add(crown);

    const gy = getTerrainHeight(x, z);
    g.position.set(x, gy - 0.08, z);
    g.scale.setScalar(scale);
    g.rotation.y = rand() * Math.PI * 2;
    scene.add(g);
    swayTrees.push({ crown, phase: rand() * 6.28, stiffness: 0.8 + rand() * 0.4 });
  }

  const treeCoords = [
    // Left grove & path flank
    [-4.8, -1.6, 1.05],
    [-6.0, -5.2, 1.2],
    [-4.0, -7.8, 0.95],
    [-7.5, 1.8, 1.12],
    [-5.8, 5.2, 0.92],
    [-8.8, -9.5, 1.32],
    [-4.8, -13.0, 1.14],
    [-5.6, -17.5, 1.25],
    [-4.2, -21.5, 1.12],
    // Right grove & path flank
    [4.6, -1.2, 1.08],
    [5.9, -4.6, 1.22],
    [4.0, -8.2, 0.98],
    [7.2, 2.2, 1.1],
    [5.8, 5.0, 0.90],
    [8.8, -8.8, 1.28],
    [4.9, -13.5, 1.18],
    [5.5, -18.2, 1.24],
    [4.4, -22.0, 1.15],
    // Deeper horizon trees
    [-8.8, -16.0, 1.4],
    [8.4, -16.5, 1.38],
    [-2.8, -25.0, 1.15],
    [3.1, -26.0, 1.2],
  ];
  for (const [tx, tz, ts] of treeCoords) addPineTree(tx, tz, ts);

  // -------------------------------------------------------------------------
  // 3D Faceted Boulders + Foreground Pebbles & Mossy Stones
  // -------------------------------------------------------------------------
  const rockMatA = new THREE.MeshStandardMaterial({
    color: isGrey ? 0x9ea5b2 : 0x707b92,
    roughness: 0.84,
    flatShading: true,
  });
  const rockMatB = new THREE.MeshStandardMaterial({
    color: isGrey ? 0x8f97a6 : 0x5c667d,
    roughness: 0.88,
    flatShading: true,
  });

  const rockSpecs = [
    [-3.1, 1.9, 0.62, 0.42, 0.54],
    [-3.6, -2.5, 0.78, 0.52, 0.68],
    [3.1, 1.4, 0.70, 0.45, 0.60],
    [3.6, -2.1, 0.56, 0.38, 0.52],
    [2.6, -4.8, 0.66, 0.46, 0.58],
    [-2.8, -5.4, 0.62, 0.40, 0.55],
    [-4.3, 3.9, 0.82, 0.50, 0.70],
    [4.2, 3.8, 0.78, 0.48, 0.66],
    [-3.4, -10.5, 0.74, 0.46, 0.64],
    [3.5, -11.2, 0.70, 0.44, 0.60],
    // Rich foreground stones & pebbles filling the lower frame!
    [-1.75, 2.85, 0.34, 0.20, 0.30],
    [1.85, 2.75, 0.38, 0.22, 0.32],
    [-2.45, 4.35, 0.44, 0.26, 0.38],
    [2.35, 4.15, 0.40, 0.24, 0.34],
    [-1.25, 4.95, 0.28, 0.16, 0.25],
    [1.35, 4.85, 0.30, 0.17, 0.26],
    [-0.55, 5.65, 0.22, 0.12, 0.20],
    [0.75, 5.45, 0.24, 0.13, 0.22],
    [-2.10, 6.20, 0.46, 0.26, 0.40],
    [2.15, 6.10, 0.42, 0.24, 0.36],
    [-1.10, 3.55, 0.20, 0.11, 0.18],
    [1.05, 3.45, 0.22, 0.12, 0.19],
    [-2.20, -8.20, 0.36, 0.21, 0.30],
    [2.40, -7.80, 0.34, 0.20, 0.28],
    [-2.10, -14.5, 0.42, 0.24, 0.36],
    [2.30, -15.2, 0.38, 0.22, 0.32],
  ];
  const rockGeoUnit = new THREE.DodecahedronGeometry(1.0, 0);
  for (let i = 0; i < rockSpecs.length; i++) {
    const [rx, rz, sx, sy, sz] = rockSpecs[i];
    const mesh = new THREE.Mesh(rockGeoUnit, i % 2 === 0 ? rockMatA : rockMatB);
    mesh.scale.set(sx, sy, sz);
    mesh.rotation.set(rand() * 0.5, rand() * Math.PI, rand() * 0.5);
    const gy = getTerrainHeight(rx, rz);
    mesh.position.set(rx, gy + sy * 0.36, rz);
    mesh.castShadow = sx >= 0.50;
    mesh.receiveShadow = false;
    scene.add(mesh);
  }

  // -------------------------------------------------------------------------
  // 3D Wooden Signpost "ZONA 0"
  // -------------------------------------------------------------------------
  const signGroup = new THREE.Group();
  const woodMat = new THREE.MeshStandardMaterial({
    color: isGrey ? 0x9098a6 : 0x82593b,
    roughness: 0.85,
  });
  const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.55, 0.14), woodMat);
  post.position.y = 0.77;
  post.castShadow = true;
  post.receiveShadow = true;
  signGroup.add(post);

  const signCanvas = document.createElement('canvas');
  signCanvas.width = 256;
  signCanvas.height = 96;
  const sctx = signCanvas.getContext('2d');
  sctx.fillStyle = isGrey ? '#aab1be' : '#b27f4e';
  sctx.fillRect(0, 0, 256, 96);
  if (!isGrey) {
    sctx.strokeStyle = '#3f2818';
    sctx.lineWidth = 8;
    sctx.strokeRect(4, 4, 248, 88);
    sctx.fillStyle = '#1b1410';
    sctx.font = '900 44px "Liberation Sans", "DejaVu Sans", sans-serif';
    sctx.textAlign = 'center';
    sctx.textBaseline = 'middle';
    sctx.fillText('ZONA 0', 128, 50);
  }
  const signTex = new THREE.CanvasTexture(signCanvas);
  signTex.colorSpace = THREE.SRGBColorSpace;
  const boardMats = [
    woodMat, woodMat, woodMat, woodMat,
    new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.78 }),
    new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.78 }),
  ];
  const board = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.36, 0.08), boardMats);
  board.position.set(0.18, 1.24, 0.02);
  board.rotation.z = 0.04;
  board.castShadow = true;
  board.receiveShadow = true;
  signGroup.add(board);

  const signX = -3.15;
  const signZ = -0.95;
  signGroup.position.set(signX, getTerrainHeight(signX, signZ) - 0.04, signZ);
  signGroup.rotation.y = 0.28;
  scene.add(signGroup);

  // -------------------------------------------------------------------------
  // Rich Foreground & Trail-Side Flora: Swaying Grass Tufts, Wildflowers, Bushes
  // (Fills lower half of vertical 9:16 frame with lively 3D depth!)
  // -------------------------------------------------------------------------
  const swayFlora = [];
  const bladeMatA = new THREE.MeshStandardMaterial({
    color: isGrey ? 0x9aa2b0 : 0x529263,
    roughness: 0.82,
    side: THREE.DoubleSide,
  });
  const bladeMatB = new THREE.MeshStandardMaterial({
    color: isGrey ? 0xa4acb8 : 0x67a872,
    roughness: 0.82,
    side: THREE.DoubleSide,
  });
  const bushMat = new THREE.MeshStandardMaterial({
    color: isGrey ? 0x939ba8 : 0x3b7a58,
    roughness: 0.86,
    flatShading: true,
  });
  const petalColors = [0xff7d68, 0xffd55c, 0xc39eff, 0xf6f9ff];
  const petalMats = petalColors.map(
    (c) =>
      new THREE.MeshStandardMaterial({
        color: isGrey ? 0xc2c8d2 : c,
        emissive: isGrey ? 0x000000 : c,
        emissiveIntensity: isGrey ? 0 : 0.16,
        roughness: 0.55,
      })
  );

  const bladeGeo = new THREE.ConeGeometry(0.042, 0.38, 4);
  bladeGeo.translate(0, 0.19, 0);
  const budGeo = new THREE.SphereGeometry(0.062, 8, 8);

  function addGrassAndFlower(fx, fz, scale = 1.0, hasFlower = false) {
    const fg = new THREE.Group();
    const bMat = rand() > 0.5 ? bladeMatA : bladeMatB;
    const count = 5;
    for (let b = 0; b < count; b++) {
      const blade = new THREE.Mesh(bladeGeo, bMat);
      const ang = (b / count) * Math.PI * 2 + rand() * 0.4;
      blade.position.set(Math.cos(ang) * 0.06, 0, Math.sin(ang) * 0.06);
      blade.rotation.z = (b - 2) * 0.18 + (rand() - 0.5) * 0.15;
      blade.rotation.x = (rand() - 0.5) * 0.25;
      blade.scale.set(1, 0.8 + rand() * 0.45, 1);
      fg.add(blade);
    }
    if (hasFlower) {
      const pMat = petalMats[Math.floor(rand() * petalMats.length)];
      const bud = new THREE.Mesh(budGeo, pMat);
      bud.position.set(0, 0.38, 0);
      fg.add(bud);
      // Tiny second bud for richer silhouette
      const bud2 = new THREE.Mesh(budGeo, pMat);
      bud2.scale.setScalar(0.72);
      bud2.position.set(0.11, 0.30, 0.05);
      fg.add(bud2);
    }
    fg.position.set(fx, getTerrainHeight(fx, fz) - 0.02, fz);
    fg.scale.setScalar(scale);
    scene.add(fg);
    swayFlora.push({ group: fg, phase: rand() * 6.28, amp: 0.85 + rand() * 0.4 });
  }

  // Carefully placed dense foreground + path-flanking grass & wildflowers
  // (keeps center clearing radius <1.8m around crystal clear while filling lower 9:16 edges!)
  const floraSpots = [
    // Prominent foreground lower-frame dressing (z = 2.0 .. 7.2)
    [-1.45, 2.45, 1.15, true],
    [1.65, 2.35, 1.10, true],
    [-2.25, 3.15, 1.25, false],
    [2.35, 3.05, 1.20, true],
    [-0.95, 3.75, 0.95, false],
    [0.90, 3.65, 0.92, true],
    [-1.90, 4.10, 1.30, true],
    [1.85, 4.05, 1.25, false],
    [-0.45, 4.55, 0.88, true],
    [0.55, 4.65, 0.90, false],
    [-2.85, 4.85, 1.35, true],
    [2.80, 4.75, 1.32, true],
    [-1.40, 5.25, 1.18, true],
    [1.45, 5.15, 1.15, false],
    [-0.15, 5.45, 0.82, false],
    [-2.30, 5.85, 1.35, false],
    [2.20, 5.75, 1.30, true],
    [-0.95, 6.20, 1.10, true],
    [1.05, 6.15, 1.05, true],
    [-3.30, 2.65, 1.35, true],
    [3.35, 2.55, 1.30, false],
    [-3.65, 0.45, 1.25, true],
    [3.55, -0.35, 1.20, true],
    // Midground & deep valley path edges (for camera orbit & walk-home payoff!)
    [-2.65, -2.20, 1.15, true],
    [2.75, -2.40, 1.12, false],
    [-2.90, -4.10, 1.20, true],
    [3.05, -4.30, 1.18, true],
    [-2.40, -6.50, 1.15, false],
    [2.65, -6.70, 1.18, true],
    [-2.35, -9.00, 1.20, true],
    [2.55, -9.30, 1.15, false],
    [-2.20, -11.8, 1.22, true],
    [2.45, -12.1, 1.20, true],
    [-2.40, -14.8, 1.25, false],
    [2.50, -15.0, 1.22, true],
    [-2.30, -18.0, 1.28, true],
    [2.40, -18.2, 1.25, false],
  ];
  for (const [fx, fz, fs, fl] of floraSpots) {
    addGrassAndFlower(fx, fz, fs, fl);
  }

  // Stylized low-poly bushes framing foreground corners & pine bases
  const bushSpots = [
    [-3.6, 3.2, 0.85],
    [3.6, 3.1, 0.82],
    [-4.1, -0.4, 0.95],
    [4.0, -0.6, 0.92],
    [-3.5, -4.2, 0.88],
    [3.5, -4.5, 0.90],
    [-2.9, 5.5, 0.78],
    [2.9, 5.4, 0.75],
    [-3.4, -10.0, 0.95],
    [3.5, -10.5, 0.92],
  ];
  for (const [bx, bz, bs] of bushSpots) {
    const bg = new THREE.Group();
    for (let k = 0; k < 3; k++) {
      const m = new THREE.Mesh(new THREE.DodecahedronGeometry(0.42 - k * 0.05, 0), bushMat);
      m.position.set((k - 1) * 0.28, 0.24 + (k === 1 ? 0.10 : 0), (k % 2 - 0.5) * 0.16);
      m.scale.set(1.15, 0.85, 1.0);
      m.castShadow = true;
      m.receiveShadow = true;
      bg.add(m);
    }
    bg.position.set(bx, getTerrainHeight(bx, bz) - 0.03, bz);
    bg.scale.setScalar(bs);
    scene.add(bg);
    swayFlora.push({ group: bg, phase: rand() * 6.28, amp: 0.45 });
  }

  // -------------------------------------------------------------------------
  // 3D Wind Storm Visuals: Whipping Wind Ribbons + Tumbling Leaves
  // -------------------------------------------------------------------------
  const windGroup = new THREE.Group();
  windGroup.visible = false;
  scene.add(windGroup);

  const windRibbons = [];
  const ribbonCanvas = document.createElement('canvas');
  ribbonCanvas.width = 256;
  ribbonCanvas.height = 32;
  const rctx = ribbonCanvas.getContext('2d');
  const rGradH = rctx.createLinearGradient(0, 0, 256, 0);
  rGradH.addColorStop(0.0, 'rgba(223, 246, 255, 0.0)');
  rGradH.addColorStop(0.22, 'rgba(223, 246, 255, 0.85)');
  rGradH.addColorStop(0.78, 'rgba(223, 246, 255, 0.85)');
  rGradH.addColorStop(1.0, 'rgba(223, 246, 255, 0.0)');
  rctx.fillStyle = rGradH;
  rctx.fillRect(0, 8, 256, 16);
  const ribbonTex = new THREE.CanvasTexture(ribbonCanvas);

  const ribbonMat = new THREE.MeshBasicMaterial({
    map: ribbonTex,
    color: 0xdff6ff,
    transparent: true,
    opacity: 0.0,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const ribbonGeo = new THREE.PlaneGeometry(2.6, 0.065);
  for (let i = 0; i < 20; i++) {
    const m = new THREE.Mesh(ribbonGeo, ribbonMat);
    windGroup.add(m);
    windRibbons.push({
      mesh: m,
      y: 0.45 + rand() * 2.25,
      z: -3.5 + rand() * 7.6,
      speed: 4.2 + rand() * 2.6,
      phase: rand() * 14.0,
      scaleX: 0.7 + rand() * 0.85,
    });
  }

  const windLeaves = [];
  const leafColors = [0x88c98a, 0xf2b56b, 0xe87d68, 0xcbe8a0];
  const leafGeo = new THREE.PlaneGeometry(0.14, 0.08);
  for (let i = 0; i < 42; i++) {
    const lMat = new THREE.MeshBasicMaterial({
      color: leafColors[i % leafColors.length],
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
    });
    const m = new THREE.Mesh(leafGeo, lMat);
    windGroup.add(m);
    windLeaves.push({
      mesh: m,
      y: 0.35 + rand() * 3.4,
      z: -4.0 + rand() * 8.5,
      speed: 5.5 + rand() * 4.5,
      phase: rand() * 14.0,
      spinX: 4.0 + rand() * 6.0,
      spinY: 3.0 + rand() * 5.0,
    });
  }

  // -------------------------------------------------------------------------
  // Luminous "Jejak Cahaya" (Trail of Light) flanking the Valley Path Home
  // -------------------------------------------------------------------------
  const trailOrbs = [];
  const trailCount = 16;
  const trailOrbGeo = new THREE.SphereGeometry(0.11, 14, 12);
  const trailPoolGeo = new THREE.PlaneGeometry(1.15, 1.15);

  for (let i = 0; i < trailCount; i++) {
    const frac = i / (trailCount - 1);
    const tz = lerp(-1.4, -22.5, frac);
    const side = i % 2 === 0 ? -1.05 : 1.05;
    const tx = pathCenterX(tz) + side;
    const ty = getTerrainHeight(tx, tz);

    const orbGroup = new THREE.Group();
    orbGroup.position.set(tx, ty, tz);
    orbGroup.visible = false;

    const orbMat = new THREE.MeshBasicMaterial({
      color: i % 2 === 0 ? 0xffe074 : 0x7af4ff,
      transparent: true,
      opacity: 0,
    });
    const orbMesh = new THREE.Mesh(trailOrbGeo, orbMat);
    orbMesh.position.y = 0.24;
    orbGroup.add(orbMesh);

    const spriteMat = new THREE.SpriteMaterial({
      map: orbTex,
      color: i % 2 === 0 ? 0xffd252 : 0x5beeff,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const halo = new THREE.Sprite(spriteMat);
    halo.position.y = 0.24;
    halo.scale.set(0.75, 0.75, 1);
    orbGroup.add(halo);

    const poolMat = new THREE.MeshBasicMaterial({
      map: orbTex,
      color: i % 2 === 0 ? 0xffcc4a : 0x4ee8ff,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const pool = new THREE.Mesh(trailPoolGeo, poolMat);
    pool.rotation.x = -Math.PI / 2;
    pool.position.y = 0.04;
    orbGroup.add(pool);

    scene.add(orbGroup);
    trailOrbs.push({ group: orbGroup, orbMesh, orbMat, halo, spriteMat, pool, poolMat, index: i, frac });
  }

  // Gentle warm PointLight traveling along the lit trail
  const trailLight = new THREE.PointLight(0xffdc80, 0.0, 14, 1.6);
  trailLight.position.set(0, 1.4, -5);
  scene.add(trailLight);

  return {
    dirLight,
    hemiLight,
    fillLight,
    starsPoints,
    clouds,
    update(t, { windStrength = 0, trailProgress = 0, focusX = 0, focusZ = 0 } = {}) {
      // Shift directional shadow camera with action center using light-space texel snapping
      // so shadow texels stay locked in world space (zero shadow swimming!)
      const clampedFocusX = clamp(focusX, -12, 12);
      const clampedFocusZ = clamp(focusZ, -16, 2);
      const focusY = getTerrainHeight(clampedFocusX, clampedFocusZ);
      rawShadowFocus.set(clampedFocusX, focusY, clampedFocusZ);

      const snappedLx = Math.round(rawShadowFocus.dot(lightXAxis) / shadowTexelSize) * shadowTexelSize;
      const snappedLy = Math.round(rawShadowFocus.dot(lightYAxis) / shadowTexelSize) * shadowTexelSize;
      const lz = rawShadowFocus.dot(lightZAxis);

      snappedShadowFocus
        .set(0, 0, 0)
        .addScaledVector(lightXAxis, snappedLx)
        .addScaledVector(lightYAxis, snappedLy)
        .addScaledVector(lightZAxis, lz);

      dirLight.target.position.copy(snappedShadowFocus);
      dirLight.position.copy(snappedShadowFocus).add(lightOffset);
      dirLight.target.updateMatrixWorld();
      dirLight.updateMatrixWorld();

      // Storm atmosphere tint
      if (!isGrey) {
        skyMat.uniforms.uStormDim.value = windStrength;
        dirLight.intensity = 1.78 - windStrength * 0.48;
        hemiLight.intensity = 1.32 - windStrength * 0.28;
      }

      // Drifting clouds (faster during wind)
      for (const c of clouds) {
        c.group.position.x = c.baseX + Math.sin(t * 0.06 + c.baseX) * 1.4 + t * c.speed * (0.28 + windStrength * 0.45);
      }
      if (starsPoints) {
        starsPoints.material.opacity = 0.72 + Math.sin(t * 2.4) * 0.14;
      }

      // Sway pine trees with breeze & storm wind
      for (const tr of swayTrees) {
        const gust = Math.sin(t * (2.2 + windStrength * 5.2) + tr.phase);
        tr.crown.rotation.z = -(windStrength * 0.18 + gust * (0.015 + windStrength * 0.095)) * tr.stiffness;
        tr.crown.rotation.x = Math.cos(t * 3.1 + tr.phase) * (0.01 + windStrength * 0.04);
      }

      // Sway foreground grass tufts, wildflowers & bushes
      for (const fl of swayFlora) {
        const gust = Math.sin(t * (2.8 + windStrength * 6.5) + fl.phase);
        fl.group.rotation.z = -(windStrength * 0.42 + gust * (0.045 + windStrength * 0.22)) * fl.amp;
      }

      // Update 3D Wind Ribbons & Leaves
      if (!isGrey && windStrength > 0.02) {
        windGroup.visible = true;
        ribbonMat.opacity = clamp(windStrength * 0.30, 0, 0.32);
        for (const r of windRibbons) {
          const xPos = 8.0 - ((t * r.speed + r.phase) % 16.0);
          const yWave = Math.sin(t * 2.4 + r.phase) * 0.12;
          r.mesh.position.set(xPos, r.y + yWave, r.z);
          r.mesh.scale.set(r.scaleX * (0.75 + windStrength * 0.5), 1, 1);
          r.mesh.rotation.z = -0.08 + Math.cos(t * 2.2 + r.phase) * 0.04;
        }
        for (const lf of windLeaves) {
          const xPos = 8.5 - ((t * lf.speed + lf.phase) % 17.0);
          const yWave = Math.sin(t * 3.2 + lf.phase) * 0.42;
          lf.mesh.position.set(xPos, Math.max(0.25, Math.min(2.65, lf.y + yWave)), lf.z);
          lf.mesh.rotation.set(t * lf.spinX, t * lf.spinY, t * 2.5);
          lf.mesh.material.opacity = clamp(windStrength * 1.0, 0, 0.88);
        }
      } else {
        windGroup.visible = false;
      }

      // Update Luminous "Jejak Cahaya" Trail Orbs (sequential eased cascade!)
      if (!isGrey && trailProgress > 0.005) {
        for (const orb of trailOrbs) {
          const appearStart = orb.frac * 0.72;
          const u = smootherstep(appearStart, appearStart + 0.26, trailProgress);
          if (u > 0.005) {
            orb.group.visible = true;
            const bob = Math.sin(t * 3.2 + orb.index * 0.7) * 0.09;
            const pulse = 0.88 + Math.sin(t * 4.5 + orb.index * 0.9) * 0.14;
            orb.orbMesh.position.y = 0.22 + u * 0.22 + bob;
            orb.halo.position.y = orb.orbMesh.position.y;
            const sc = easeOutCubic(u) * pulse;
            orb.orbMesh.scale.setScalar(sc);
            orb.orbMat.opacity = clamp(u * 0.92, 0, 0.92);
            orb.spriteMat.opacity = clamp(u * 0.55 * pulse, 0, 0.62);
            orb.halo.scale.setScalar(0.55 + sc * 0.42);
            orb.poolMat.opacity = clamp(u * 0.45 * pulse, 0, 0.52);
            orb.pool.scale.setScalar(0.65 + sc * 0.45);
          } else {
            orb.group.visible = false;
          }
        }
        trailLight.intensity = smootherstep(0.05, 0.55, trailProgress) * 5.2;
        const leadZ = lerp(-1.5, Math.min(-4.0, focusZ - 2.0), smootherstep(0.0, 1.0, trailProgress));
        trailLight.position.set(pathCenterX(leadZ), 1.4, leadZ);
      } else {
        for (const orb of trailOrbs) orb.group.visible = false;
        trailLight.intensity = 0;
      }
    },
  };
}

// ---------------------------------------------------------------------------
// 3D Crystal Artifact + Rhythmic Pulse + Multi-Wave Easing + Wind-Aware Particles
// ---------------------------------------------------------------------------
export function buildCrystalSystem(scene, mode = 'final') {
  const isGrey = mode === 'grey';
  const group = new THREE.Group();
  const baseY = getTerrainHeight(0, 0);
  group.position.set(0, baseY, 0);
  scene.add(group);

  const crystalHolder = new THREE.Group();
  group.add(crystalHolder);

  const crystalGeo = new THREE.OctahedronGeometry(0.58, 0);
  crystalGeo.scale(0.68, 1.38, 0.68);
  const crystalMat = new THREE.MeshStandardMaterial({
    color: isGrey ? 0xc8ced8 : 0x62eeff,
    emissive: isGrey ? 0x20242c : 0x24d4ff,
    emissiveIntensity: isGrey ? 0.15 : 1.0,
    roughness: 0.16,
    metalness: 0.14,
    flatShading: true,
  });
  const crystalMesh = new THREE.Mesh(crystalGeo, crystalMat);
  crystalMesh.castShadow = true;
  crystalMesh.receiveShadow = false;
  crystalHolder.add(crystalMesh);

  if (!isGrey) {
    const edges = new THREE.EdgesGeometry(crystalGeo);
    const line = new THREE.LineSegments(
      edges,
      new THREE.LineBasicMaterial({ color: 0x0f2538, transparent: true, opacity: 0.78 })
    );
    crystalMesh.add(line);
  }

  // Satellite crystal shards
  const shards = [];
  for (let i = 0; i < 3; i++) {
    const sg = new THREE.OctahedronGeometry(0.16, 0);
    sg.scale(0.65, 1.45, 0.65);
    const sm = new THREE.Mesh(sg, crystalMat);
    sm.castShadow = true;
    crystalHolder.add(sm);
    shards.push(sm);
  }

  const pointLight = new THREE.PointLight(
    isGrey ? 0xffffff : 0x52eeff,
    isGrey ? 0.6 : 4.5,
    28,
    1.4
  );
  pointLight.position.set(0, 0.9, 0);
  group.add(pointLight);

  const glowCanvas = document.createElement('canvas');
  glowCanvas.width = 256;
  glowCanvas.height = 256;
  const gctx = glowCanvas.getContext('2d');
  const gg = gctx.createRadialGradient(128, 128, 10, 128, 128, 122);
  gg.addColorStop(0, 'rgba(155, 252, 255, 0.95)');
  gg.addColorStop(0.45, 'rgba(60, 220, 255, 0.42)');
  gg.addColorStop(1, 'rgba(40, 210, 255, 0.0)');
  gctx.fillStyle = gg;
  gctx.fillRect(0, 0, 256, 256);
  const glowTex = new THREE.CanvasTexture(glowCanvas);

  const groundGlow = new THREE.Mesh(
    new THREE.PlaneGeometry(3.4, 3.4),
    new THREE.MeshBasicMaterial({
      map: glowTex,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      opacity: isGrey ? 0.0 : 0.65,
    })
  );
  groundGlow.rotation.x = -Math.PI / 2;
  groundGlow.position.y = 0.04;
  group.add(groundGlow);

  const auraSprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTex,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      opacity: isGrey ? 0.0 : 0.55,
    })
  );
  crystalHolder.add(auraSprite);

  // Volumetric sky light pillar
  const beamGeo = new THREE.CylinderGeometry(1.25, 0.44, 24, 20, 1, true);
  beamGeo.translate(0, 12, 0);
  const beamMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uIntensity: { value: 0.0 },
      uColor: { value: new THREE.Color(0x7af5ff) },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uIntensity;
      uniform vec3 uColor;
      varying vec2 vUv;
      void main() {
        float fadeY = pow(1.0 - vUv.y, 1.65) * smoothstep(0.0, 0.08, vUv.y);
        float alpha = fadeY * uIntensity * 0.44;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
  });
  const beamMesh = new THREE.Mesh(beamGeo, beamMat);
  beamMesh.visible = !isGrey;
  group.add(beamMesh);

  // Two concentric eased shockwave rings (used for hook flash, step pulse, and payoff blast!)
  const ringMat1 = new THREE.MeshBasicMaterial({
    color: 0xaef9ff,
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const shockRing1 = new THREE.Mesh(new THREE.TorusGeometry(1.0, 0.055, 10, 48), ringMat1);
  shockRing1.rotation.x = Math.PI / 2;
  shockRing1.position.y = 0.45;
  shockRing1.visible = false;
  group.add(shockRing1);

  const ringMat2 = new THREE.MeshBasicMaterial({
    color: 0xffe478,
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const shockRing2 = new THREE.Mesh(new THREE.TorusGeometry(1.0, 0.045, 10, 48), ringMat2);
  shockRing2.rotation.x = Math.PI / 2;
  shockRing2.position.y = 0.65;
  shockRing2.visible = false;
  group.add(shockRing2);

  // 84 3D Floating Rising Sparkle Particles (respond to power + wind!)
  const rand = seededRandom(9907);
  const pCount = 84;
  const pData = [];
  const pPositions = new Float32Array(pCount * 3);
  const pColors = new Float32Array(pCount * 3);
  const cCyan = new THREE.Color(0x7af5ff);
  const cGold = new THREE.Color(0xffe173);
  const cWhite = new THREE.Color(0xf2fdff);
  for (let i = 0; i < pCount; i++) {
    const col = i % 4 === 0 ? cGold : i % 4 === 1 ? cWhite : cCyan;
    pColors[i * 3] = col.r;
    pColors[i * 3 + 1] = col.g;
    pColors[i * 3 + 2] = col.b;
    pData.push({
      angle: rand() * Math.PI * 2,
      radius: 0.40 + rand() * 1.85,
      speed: 0.42 + rand() * 0.82,
      phase: rand() * 6.28,
      heightMax: 2.2 + rand() * 5.6,
    });
  }
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPositions, 3));
  pGeo.setAttribute('color', new THREE.BufferAttribute(pColors, 3));
  const particles = new THREE.Points(
    pGeo,
    new THREE.PointsMaterial({
      size: 0.34,
      map: glowTex,
      vertexColors: true,
      transparent: true,
      opacity: isGrey ? 0.0 : 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      alphaTest: 0.01,
    })
  );
  group.add(particles);

  const colCyan = new THREE.Color(0x52eeff);
  const colGold = new THREE.Color(0xffe07d);
  const colDim = new THREE.Color(0x4a7ea8);

  return {
    group,
    pointLight,
    getCrystalWorldPos() {
      return new THREE.Vector3(0, baseY + crystalHolder.position.y, 0);
    },
    update(
      t,
      {
        levitate = 0,
        power = 0.25,
        shockProgress = 0,
        shockRadius = 11.5,
        goldMix = 0,
        windStrength = 0,
        flicker = 1.0,
      }
    ) {
      const hoverY = 0.62 + levitate * 2.25 + Math.sin(t * 2.7) * (0.065 + levitate * 0.08);
      crystalHolder.position.y = hoverY;
      crystalMesh.rotation.y = t * (0.85 + power * 1.45);
      crystalMesh.rotation.z = Math.sin(t * 1.8) * 0.08 + windStrength * Math.sin(t * 15.0) * 0.06;
      const sc = 0.92 + clamp(power, 0, 1.5) * 0.24;
      crystalMesh.scale.setScalar(sc);

      // Orbiting satellite shards
      for (let i = 0; i < shards.length; i++) {
        const ang = t * (1.7 + power * 1.5) + (i * Math.PI * 2) / shards.length;
        const rad = 0.56 + levitate * 0.48 + power * 0.14;
        shards[i].position.set(
          Math.cos(ang) * rad,
          Math.sin(t * 3.0 + i * 2.1) * 0.22,
          Math.sin(ang) * rad
        );
        shards[i].rotation.y = -ang * 1.6;
        shards[i].scale.setScalar(0.42 + clamp(power, 0, 1.3) * 0.45);
      }

      pointLight.position.y = hoverY + 0.25;
      if (!isGrey) {
        // Rhythmic heartbeat crystal pulse + wind vulnerability flicker
        const rhythmicPulse = 1.0 + Math.sin(t * 4.4) * 0.14 + Math.sin(t * 8.8) * 0.04;
        const effPower = Math.max(0.02, power * flicker);

        // Blend color from dim cool blue -> bright cyan -> radiant cyan-gold during payoff
        const activeCol = colDim
          .clone()
          .lerp(colCyan, clamp(effPower * 2.2, 0, 1))
          .lerp(colGold, clamp(goldMix, 0, 1) * 0.45);
        crystalMat.emissive.copy(activeCol);
        pointLight.color.copy(activeCol);
        beamMat.uniforms.uColor.value.copy(activeCol);

        crystalMat.emissiveIntensity = (0.35 + effPower * 2.05) * rhythmicPulse;
        pointLight.intensity = (1.5 + effPower * 15.5) * rhythmicPulse;
        auraSprite.scale.setScalar(1.25 + effPower * 2.75);
        auraSprite.material.opacity = clamp(0.18 + effPower * 0.52, 0, 0.82);
        groundGlow.scale.setScalar(0.78 + effPower * 1.25);
        groundGlow.material.opacity = clamp(0.22 + effPower * 0.48, 0, 0.78);

        beamMat.uniforms.uIntensity.value = clamp(
          levitate * 1.15 + Math.max(0, effPower - 0.65) * 1.1,
          0,
          1.35
        );

        // Smoothly eased expanding light wave rings
        if (shockProgress > 0 && shockProgress < 1) {
          const eased1 = easeOutCubic(shockProgress);
          shockRing1.visible = true;
          const r1 = 0.45 + eased1 * shockRadius;
          shockRing1.scale.set(r1, r1, 1);
          ringMat1.opacity = Math.pow(1.0 - shockProgress, 1.8) * 0.92;

          const p2 = clamp((shockProgress - 0.12) / 0.88, 0, 1);
          if (p2 > 0 && p2 < 1) {
            const eased2 = easeOutCubic(p2);
            shockRing2.visible = true;
            const r2 = 0.35 + eased2 * (shockRadius * 0.82);
            shockRing2.scale.set(r2, r2, 1);
            ringMat2.opacity = Math.pow(1.0 - p2, 1.8) * 0.72;
          } else {
            shockRing2.visible = false;
          }
        } else {
          shockRing1.visible = false;
          shockRing2.visible = false;
        }

        // 3D Rising Sparkle Particles (swept sideways during wind gust!)
        const pos = pGeo.attributes.position.array;
        const spread = 0.60 + effPower * 1.35;
        for (let i = 0; i < pCount; i++) {
          const pd = pData[i];
          const life = (t * pd.speed * 0.27 + pd.phase) % 1.0;
          const ang = pd.angle + t * (0.55 + effPower * 0.6);
          const rad = pd.radius * spread * (0.55 + 0.45 * Math.sin(life * Math.PI));
          const windPushX = -windStrength * life * 3.8;
          pos[i * 3] = Math.cos(ang) * rad + windPushX;
          pos[i * 3 + 1] = 0.22 + life * (pd.heightMax * (0.40 + levitate * 0.85)) * (1.0 - windStrength * 0.35);
          pos[i * 3 + 2] = Math.sin(ang) * rad;
        }
        pGeo.attributes.position.needsUpdate = true;
        particles.material.opacity = clamp(0.20 + effPower * 0.72, 0, 1);
      }
    },
  };
}

// ---------------------------------------------------------------------------
// Speaking Mouth Lip-Sync Evaluator
// ---------------------------------------------------------------------------
function getMouthOpenFor(speaker, t, timeline) {
  const wins = timeline.speaking_windows || [];
  for (const w of wins) {
    if (w.speaker === speaker && t >= w.start && t <= w.end) {
      const fadeIn = smoothstep(w.start, w.start + 0.08, t);
      const fadeOut = 1.0 - smoothstep(w.end - 0.08, w.end, t);
      const env = fadeIn * fadeOut;
      // Natural multi-frequency speech syllable rhythm
      const syl =
        0.52 * Math.abs(Math.sin((t - w.start) * 16.5)) +
        0.33 * Math.abs(Math.sin((t - w.start) * 26.0 + 1.1)) +
        0.15 * Math.abs(Math.cos((t - w.start) * 9.2));
      return clamp(env * (0.18 + syl * 0.85), 0, 1);
    }
  }
  return 0;
}

// ---------------------------------------------------------------------------
// Full 45-60s Story Choreography: "CAHAYA DI LEMBAH" (6 Acts, Smooth Motion!)
// ---------------------------------------------------------------------------
function evaluateFullStoryAt(t, timeline, stickmanA, stickmanB, crystalSys, envSys, camera) {
  const L = timeline.landmarks;
  const dur = timeline.duration;

  const tHookIgnite = L.hook_ignite;
  const tAppStart = L.approach_start;
  const tAppEnd = L.approach_end;
  const tPulseStart = L.pulse_start;
  const tPulseEnd = L.pulse_end;
  const tCallStart = L.call_start;
  const tDlgAStart = L.dlg_a_start;
  const tDlgAEnd = L.dlg_a_end;
  const tRunStart = L.run_start;
  const tRunEnd = L.run_end;
  const tDlgBStart = L.dlg_b_start;
  const tDlgBEnd = L.dlg_b_end;
  const tWindStart = L.wind_start;
  const tShieldStart = L.shield_start;
  const tPayoffStart = L.payoff_start;
  const tPayoffExplode = L.payoff_explode;
  const tLevitate = L.levitate_start;
  const tTrailStart = L.trail_start;
  const tWalkHome = L.walk_home_start;
  const tCtaStart = L.cta_start;

  // -------------------------------------------------------------------------
  // 1. Wind Storm Envelope, Crystal State, Shockwaves & Trail of Light
  // -------------------------------------------------------------------------
  const windUp = smootherstep(tWindStart - 0.3, tWindStart + 1.4, t);
  const windDown = 1.0 - smootherstep(tPayoffExplode - 0.15, tPayoffExplode + 0.75, t);
  const windStrength = clamp(windUp * windDown, 0, 1);

  // Crystal power curve:
  // - Dormant dim glow before hook ignite (0..tHookIgnite)
  // - Sudden bright ignition burst at hook_ignite!
  // - Rhythmic step-reactive pulses during pulse beat (3 gentle waves)
  // - Dimming & fluttering vulnerably during wind storm
  // - Radiant golden-cyan explosion & soaring levitation at payoff!
  const hookFlash =
    smootherstep(tHookIgnite - 0.08, tHookIgnite + 0.18, t) *
    (1.0 - 0.55 * smootherstep(tHookIgnite + 0.35, tHookIgnite + 1.5, t));

  const baseAwake = smootherstep(tHookIgnite - 0.12, tHookIgnite + 0.25, t) * 0.34;

  // 3 step-reactive crystal pulses synced to audio SFX
  const pulseSpan = Math.max(2.0, tPulseEnd - tPulseStart);
  let stepPulseBoost = 0;
  let activeShock = 0;
  let activeShockRad = 10.0;

  // Hook ignition shockwave
  if (t >= tHookIgnite && t < tHookIgnite + 1.45) {
    activeShock = (t - tHookIgnite) / 1.45;
    activeShockRad = 8.5;
  }

  for (const frac of [0.08, 0.42, 0.76]) {
    const tp = tPulseStart + pulseSpan * frac;
    const dtP = t - tp;
    if (dtP >= 0 && dtP < 1.15) {
      stepPulseBoost += Math.sin((dtP / 1.15) * Math.PI) * 0.36;
      activeShock = dtP / 1.15;
      activeShockRad = 5.2;
    }
  }

  // Wind dimming & smooth vulnerable pulse (avoid high-frequency strobing at 30fps)
  const stormDim = smootherstep(tWindStart + 0.4, tShieldStart + 1.2, t) * windDown;
  const shieldWarmth = smootherstep(tShieldStart + 0.8, tPayoffStart, t) * windDown * 0.12;
  const flicker =
    windStrength > 0.05
      ? 1.0 - windStrength * (0.42 + 0.14 * Math.sin(t * 5.2) * Math.cos(t * 3.1))
      : 1.0;

  // Payoff explosion & soaring levitation
  const payoffSpike =
    smootherstep(tPayoffExplode - 0.14, tPayoffExplode + 0.22, t) *
    (1.0 - 0.28 * smootherstep(tPayoffExplode + 0.6, tTrailStart + 2.5, t));
  if (t >= tPayoffExplode && t < tPayoffExplode + 1.85) {
    activeShock = (t - tPayoffExplode) / 1.85;
    activeShockRad = 14.5;
  }

  const power = Math.max(
    0.05,
    0.04 +
      baseAwake +
      hookFlash * 0.42 +
      stepPulseBoost -
      stormDim * 0.24 +
      shieldWarmth +
      payoffSpike * 0.92
  );
  const levitate = smootherstep(tLevitate - 0.1, tTrailStart + 1.2, t);
  const goldMix = smootherstep(tPayoffExplode, tTrailStart + 0.8, t);
  const trailProgress = smootherstep(tTrailStart - 0.15, tWalkHome + 1.5, t);

  crystalSys.update(t, {
    levitate,
    power,
    shockProgress: activeShock,
    shockRadius: activeShockRad,
    goldMix,
    windStrength,
    flicker,
  });

  const crystalPos = crystalSys.getCrystalWorldPos();
  const cyanGlow = clamp(0.12 + power * flicker * 0.68, 0, 0.96);

  // -------------------------------------------------------------------------
  // 2. Character Positions & Smooth Paths (distance-synced stride phases!)
  // -------------------------------------------------------------------------
  // --- Stickman A ("Raka" — Red Beanie + Yellow Scarf) ---
  let ax, az, aYaw, aPose, aExpr = 'neutral', aLook = crystalPos, aBadge = null, aJumpWeight = 0;
  const aMouth = getMouthOpenFor('A', t, timeline);

  // Precompute walk-home progress for both characters
  const homeU = smootherstep(tWalkHome - 0.1, dur, t);
  const homeZ = lerp(0.55, -10.8, homeU);
  const homeCenterX = pathCenterX(homeZ);

  if (t < tHookIgnite) {
    // Act A1 (0..hook_ignite): Raka walks cheerfully along path toward clearing
    const u = smootherstep(0.0, tHookIgnite, t);
    ax = lerp(-3.15, -1.75, u);
    az = lerp(1.95, 0.65, u);
    aYaw = Math.atan2(-1.75 - -3.15, 0.65 - 1.95);
    const distWalked = u * Math.hypot(1.4, 1.3);
    aPose = makeWalkPose(distWalked * 5.2, t, 1.0, 0.0);
    aExpr = 'neutral';
    aLook = new THREE.Vector3(0, 0.9, -1.0);
  } else if (t < tAppStart + 1.05) {
    // Act A2 (hook flash): Raka jolts back in surprise! Smoothly blended from walk -> surprised
    const uStop = easeOutCubic(clamp((t - tHookIgnite) / 0.45, 0, 1));
    ax = lerp(-1.75, -1.92, uStop);
    az = lerp(0.65, 0.78, uStop);
    aYaw = lerpAngle(Math.atan2(1.4, -1.3), Math.atan2(0 - ax, 0 - az), uStop);
    const walkEnd = makeWalkPose(Math.hypot(1.4, 1.3) * 5.2, t, 0.4, 0);
    const surp = makeSurprisedPose(t);
    const idleBack = makeCuriousInspectPose(t, 0.2);
    const blendIn = smootherstep(tHookIgnite, tHookIgnite + 0.28, t);
    const settleOut = smootherstep(tAppStart + 0.35, tAppStart + 1.05, t);
    aPose = blendPose(blendPose(walkEnd, surp, blendIn), idleBack, settleOut);
    aExpr = settleOut > 0.65 ? 'curious' : 'surprised';
    aBadge = t < tAppStart + 0.55 ? '!' : null;
  } else if (t < tCallStart) {
    // Act B (cautious approach + crystal responds to each step!)
    const uApp = smootherstep(tAppStart + 1.05, tPulseEnd - 0.55, t);
    ax = lerp(-1.92, -1.25, uApp);
    az = lerp(0.78, 0.25, uApp);
    aYaw = Math.atan2(0 - ax, 0 - az);
    const dist = uApp * Math.hypot(0.67, 0.53);
    const speedBlend =
      smootherstep(tAppStart + 1.05, tAppStart + 1.55, t) *
      (1.0 - smootherstep(tPulseEnd - 1.15, tPulseEnd - 0.45, t));
    const cautiousWalk = makeWalkPose(dist * 9.5, t, 0.92, 0.85);
    const inspect = makeCuriousInspectPose(t, 0.3);
    aPose = blendPose(inspect, cautiousWalk, speedBlend);
    aExpr = 'curious';
    aBadge = t > tPulseStart + 0.5 && t < tPulseEnd - 0.4 ? '?' : null;
  } else if (t < tRunStart + 0.35) {
    // Act C1 (calls friend!): anticipation crouch -> turn -> wave & shout dialog!
    ax = -1.25;
    az = 0.25;
    const turnToFriend = smootherstep(tCallStart + 0.15, tDlgAStart + 0.15, t);
    aYaw = lerpAngle(Math.atan2(1.25, -0.25), 2.55, turnToFriend);
    const inspect = makeCuriousInspectPose(t, 0.3);
    const antic = makeAnticipationPose(t);
    const wave = makeWavePose(t);
    const uAntic = smootherstep(tCallStart, tCallStart + 0.28, t) * (1.0 - smootherstep(tCallStart + 0.28, tDlgAStart + 0.05, t));
    const uWave = smootherstep(tCallStart + 0.30, tDlgAStart + 0.15, t);
    aPose = blendPose(blendPose(inspect, antic, uAntic), wave, uWave);
    aExpr = 'happy';
    aLook = new THREE.Vector3(2.4, 1.5, -10.5);
  } else if (t < tWindStart) {
    // Act C2 (Bima runs in, Raka turns back proudly pointing to crystal)
    ax = -1.25;
    az = 0.25;
    const turnBack = smootherstep(tRunStart + 0.35, tRunStart + 1.15, t);
    aYaw = lerpAngle(2.55, 1.24, turnBack);
    const wave = makeWavePose(t);
    const point = makePointPose(t, false);
    const idleHappy = makeIdlePose(t, 0.4);
    const uPoint = smootherstep(tRunStart + 0.55, tRunStart + 1.25, t);
    const uRelax = smootherstep(tDlgBStart + 0.3, tDlgBEnd, t);
    aPose = blendPose(blendPose(wave, point, uPoint), idleHappy, uRelax);
    aExpr = 'happy';
    aLook = t > tDlgBStart ? new THREE.Vector3(1.32, 1.75, 0.28) : crystalPos;
  } else if (t < tShieldStart) {
    // Act D1 (wind hits!): Raka braces against howling wind, worried as crystal dims
    ax = -1.25;
    az = 0.25;
    aYaw = 1.24;
    const idlePrev = makeIdlePose(t, 0.4);
    const brace = makeWindBracePose(t, windStrength, 0.2);
    const uBrace = smootherstep(tWindStart, tWindStart + 0.65, t);
    aPose = blendPose(idlePrev, brace, uBrace);
    aExpr = 'worried';
    aLook = crystalPos;
    aBadge = t < tWindStart + 1.3 ? '!' : null;
  } else if (t < tPayoffExplode) {
    // Act D2 (shielding crystal!): anticipation dip -> lunge closer & wrap arms protectively (clean non-overlapping spacing!)
    const uLunge = smootherstep(tShieldStart + 0.22, tShieldStart + 0.95, t);
    ax = lerp(-1.25, -1.04, uLunge);
    az = lerp(0.25, 0.20, uLunge);
    aYaw = lerpAngle(1.24, 1.12, uLunge);
    const brace = makeWindBracePose(t, windStrength, 0.2);
    const antic = makeAnticipationPose(t);
    const shield = makeShieldCrystalPose(t, windStrength, 0.2);
    const uAnt = smootherstep(tShieldStart, tShieldStart + 0.25, t) * (1.0 - smootherstep(tShieldStart + 0.25, tShieldStart + 0.55, t));
    const uSh = smootherstep(tShieldStart + 0.28, tShieldStart + 0.95, t);
    aPose = blendPose(blendPose(brace, antic, uAnt), shield, uSh);
    aExpr = 'determined';
    aLook = crystalPos;
  } else if (t < tWalkHome - 0.15) {
    // Act E (payoff!): steps back in awe, celebratory hop, watches levitating crystal & glowing trail!
    const uBack = smootherstep(tPayoffExplode, tPayoffExplode + 0.85, t);
    ax = lerp(-1.04, -1.65, uBack);
    az = lerp(0.20, 0.52, uBack);
    aYaw = lerpAngle(1.12, t > tTrailStart ? 2.55 : 1.12, smootherstep(tTrailStart - 0.2, tTrailStart + 1.1, t));
    const shield = makeShieldCrystalPose(t, 0.2, 0.2);
    const amazed = makeAmazedPose(t, 0.1);
    const pointTrail = makePointPose(t, false);
    const uAmaze = smootherstep(tPayoffExplode, tPayoffExplode + 0.65, t);
    const uTrailLook = smootherstep(tTrailStart + 0.25, tTrailStart + 1.05, t);
    let baseP = blendPose(blendPose(shield, amazed, uAmaze), pointTrail, uTrailLook);
    const hopStart = tLevitate + 0.35;
    if (t >= hopStart && t <= hopStart + 0.55) {
      const hopU = (t - hopStart) / 0.55;
      aJumpWeight = Math.sin(hopU * Math.PI);
      baseP = blendPose(baseP, makeCelebrateJumpPose(hopU, t), aJumpWeight * 0.78);
    }
    aPose = baseP;
    aExpr = t > tTrailStart + 0.5 ? 'happy' : 'amazed';
    aLook = t > tTrailStart ? new THREE.Vector3(pathCenterX(-8), 0.7, -8.0) : crystalPos;
  } else {
    // Act F (walk home together along glowing trail of light!)
    const startX = -1.65;
    const targetX = homeCenterX - 0.56;
    const blendInPath = smootherstep(tWalkHome - 0.1, tWalkHome + 1.1, t);
    ax = lerp(startX, targetX, blendInPath);
    az = homeZ;
    const nextZ = az - 1.2;
    const pathYaw = Math.atan2(pathCenterX(nextZ) - pathCenterX(az), nextZ - az);
    aYaw = lerpAngle(2.55, pathYaw, smootherstep(tWalkHome - 0.1, tWalkHome + 0.85, t));

    const distHome = Math.abs(homeZ - 0.55);
    const walkBlend = smootherstep(tWalkHome - 0.1, tWalkHome + 0.55, t);
    const prevPose = makePointPose(t, false);
    const happyWalk = makeWalkPose(distHome * 4.4, t, 0.96, 0.0);
    aPose = blendPose(prevPose, happyWalk, walkBlend);
    aExpr = t > tCtaStart ? 'relieved' : 'happy';
    const glanceFriend = Math.sin(t * 1.1) > 0.35;
    aLook = glanceFriend
      ? new THREE.Vector3(homeCenterX + 0.56, 1.65, homeZ)
      : new THREE.Vector3(pathCenterX(az - 5.0), 0.9, az - 5.0);
  }

  // --- Stickman B ("Bima" — Blue Cap + Cobalt Tunic) ---
  let bx, bz, bYaw, bPose, bExpr = 'neutral', bLook = crystalPos, bBadge = null, bJumpWeight = 0;
  const bMouth = getMouthOpenFor('B', t, timeline);

  if (t < tRunStart - 0.35) {
    // Tucked further up the winding valley bend until Raka calls him
    bx = pathCenterX(-14.5) + 3.2;
    bz = -14.5;
    bYaw = 0.08;
    bPose = makeIdlePose(t, 1.9);
    bExpr = 'neutral';
    bLook = new THREE.Vector3(0, 1.3, 0);
  } else if (t < tRunEnd + 0.25) {
    // Act C: Bima hears Raka -> quick anticipation -> sprints joyfully down the valley trail!
    const uAnt = smootherstep(tRunStart - 0.35, tRunStart - 0.10, t) * (1.0 - smootherstep(tRunStart - 0.10, tRunStart + 0.12, t));
    const uRun = smootherstep(tRunStart - 0.12, tRunEnd + 0.05, t);
    bx = lerp(pathCenterX(-13.5) + 2.4, 1.32, uRun) + Math.sin(uRun * Math.PI) * 0.45;
    bz = lerp(-13.5, 0.30, uRun);
    const moveYaw = Math.atan2(1.32 - bx, 0.30 - bz);
    bYaw = lerpAngle(
      uRun < 0.8 ? moveYaw : 0.05,
      -1.22,
      smootherstep(0.76, 1.0, uRun)
    );

    const distRun = uRun * 13.8;
    const runSpeedBlend =
      smootherstep(tRunStart - 0.12, tRunStart + 0.25, t) *
      (1.0 - smootherstep(tRunEnd - 0.35, tRunEnd + 0.22, t));
    const idlePrev = makeIdlePose(t, 1.9);
    const antic = makeAnticipationPose(t);
    const runP = makeRunPose(distRun * 3.1, t);
    const curiousStop = makeCuriousInspectPose(t, 1.4);
    const baseRun = blendPose(blendPose(idlePrev, antic, uAnt), runP, runSpeedBlend);
    bPose = blendPose(baseRun, curiousStop, smootherstep(tRunEnd - 0.35, tRunEnd + 0.25, t));
    bExpr = uRun > 0.72 ? 'curious' : 'happy';
    bBadge = uRun > 0.55 && uRun < 0.95 ? '?' : null;
    bLook = crystalPos;
  } else if (t < tWindStart) {
    // Act C2: Bima marvels at crystal & delivers dialog line ("Wah, apa itu? Indah sekali sinarnya!")
    bx = 1.32;
    bz = 0.30;
    bYaw = -1.22;
    const inspect = makeCuriousInspectPose(t, 1.4);
    const pointExcited = makePointPose(t, true);
    const uSpeakPose = smootherstep(tDlgBStart - 0.15, tDlgBStart + 0.35, t);
    bPose = blendPose(inspect, pointExcited, uSpeakPose);
    bExpr = t >= tDlgBStart ? 'amazed' : 'curious';
    bLook = crystalPos;
  } else if (t < tShieldStart) {
    // Act D1: Wind storm strikes -> braces against gusts!
    bx = 1.32;
    bz = 0.30;
    bYaw = -1.22;
    const prevP = makePointPose(t, true);
    const brace = makeWindBracePose(t, windStrength, 1.6);
    bPose = blendPose(prevP, brace, smootherstep(tWindStart, tWindStart + 0.65, t));
    bExpr = 'worried';
    bLook = crystalPos;
    bBadge = t < tWindStart + 1.3 ? '!' : null;
  } else if (t < tPayoffExplode) {
    // Act D2: Lunges forward with Raka to shield the flickering crystal (clean spacing, visible determined face!)
    const uLunge = smootherstep(tShieldStart + 0.22, tShieldStart + 0.95, t);
    bx = lerp(1.32, 1.06, uLunge);
    bz = lerp(0.30, 0.22, uLunge);
    bYaw = lerpAngle(-1.22, -1.12, uLunge);
    const brace = makeWindBracePose(t, windStrength, 1.6);
    const antic = makeAnticipationPose(t);
    const shield = makeShieldCrystalPose(t, windStrength, 1.7);
    const uAnt = smootherstep(tShieldStart, tShieldStart + 0.25, t) * (1.0 - smootherstep(tShieldStart + 0.25, tShieldStart + 0.55, t));
    const uSh = smootherstep(tShieldStart + 0.28, tShieldStart + 0.95, t);
    bPose = blendPose(blendPose(brace, antic, uAnt), shield, uSh);
    bExpr = 'determined';
    bLook = crystalPos;
  } else if (t < tWalkHome - 0.15) {
    // Act E: Payoff explosion -> steps back in awe + celebratory hop + admires trail of light!
    const uBack = smootherstep(tPayoffExplode, tPayoffExplode + 0.85, t);
    bx = lerp(1.06, 1.68, uBack);
    bz = lerp(0.22, 0.54, uBack);
    bYaw = lerpAngle(-1.12, t > tTrailStart ? -2.55 : -1.12, smootherstep(tTrailStart - 0.2, tTrailStart + 1.1, t));
    const shield = makeShieldCrystalPose(t, 0.2, 1.7);
    const amazed = makeAmazedPose(t, 1.5);
    const happyIdle = makeIdlePose(t, 1.8);
    const uAmaze = smootherstep(tPayoffExplode, tPayoffExplode + 0.65, t);
    const uTrailLook = smootherstep(tTrailStart + 0.4, tTrailStart + 1.2, t);
    let baseP = blendPose(blendPose(shield, amazed, uAmaze), happyIdle, uTrailLook);
    const hopStart = tLevitate + 0.48;
    if (t >= hopStart && t <= hopStart + 0.55) {
      const hopU = (t - hopStart) / 0.55;
      bJumpWeight = Math.sin(hopU * Math.PI);
      baseP = blendPose(baseP, makeCelebrateJumpPose(hopU, t), bJumpWeight * 0.78);
    }
    bPose = baseP;
    bExpr = t > tTrailStart + 0.5 ? 'happy' : 'amazed';
    bLook = t > tTrailStart ? new THREE.Vector3(pathCenterX(-8), 0.7, -8.0) : crystalPos;
  } else {
    // Act F: Walks home side-by-side with Raka along glowing trail!
    const startX = 1.68;
    const targetX = homeCenterX + 0.56;
    const blendInPath = smootherstep(tWalkHome - 0.1, tWalkHome + 1.1, t);
    bx = lerp(startX, targetX, blendInPath);
    bz = homeZ + 0.18;
    const nextZ = bz - 1.2;
    const pathYaw = Math.atan2(pathCenterX(nextZ) - pathCenterX(bz), nextZ - bz);
    bYaw = lerpAngle(-2.55, pathYaw, smootherstep(tWalkHome - 0.1, tWalkHome + 0.85, t));

    const distHome = Math.abs(homeZ - 0.55);
    const walkBlend = smootherstep(tWalkHome - 0.1, tWalkHome + 0.55, t);
    const prevPose = makeIdlePose(t, 1.8);
    const happyWalk = makeWalkPose(distHome * 4.4 + 1.1, t, 0.96, 0.0);
    bPose = blendPose(prevPose, happyWalk, walkBlend);
    bExpr = t > tCtaStart ? 'relieved' : 'happy';
    const glanceFriend = Math.sin(t * 1.1 + 1.5) > 0.35;
    bLook = glanceFriend
      ? new THREE.Vector3(homeCenterX - 0.56, 1.65, homeZ)
      : new THREE.Vector3(pathCenterX(bz - 5.0), 0.9, bz - 5.0);
  }

  // -------------------------------------------------------------------------
  // 3. Continuous C1-Smooth Camera Spline (Heroic 9:16 Framing, Zero Cropping!)
  // -------------------------------------------------------------------------
  const focusX = t >= tWalkHome ? homeCenterX : 0.0;
  const focusZ = t >= tWalkHome ? homeZ : 0.0;
  envSys.update(t, { windStrength, trailProgress, focusX, focusZ });

  // Keyframe tuple: [time, orbitAngle, radius, camHeightAboveGround, targetX, targetHeightAboveGround, targetZ, fov]
  const camKeys = [
    // (a) Hook 3s: full Raka walking & jolting back + crystal suddenly bursting alive!
    [0.0,               -0.16, 7.6, 2.25, -1.05, 1.02,  0.38, 46],
    [tHookIgnite + 0.35,-0.04, 7.2, 2.05, -0.88, 1.00,  0.32, 46],
    // (b) Cautious approach & responsive crystal pulse: smooth close orbit
    [tAppStart + 1.6,    0.20, 6.6, 1.95, -0.68, 0.98,  0.22, 45],
    [tPulseEnd,          0.32, 6.4, 1.90, -0.52, 0.96,  0.18, 45],
    // (c) Calling friend & Bima running in down the valley path!
    [tDlgAStart + 0.6,  -0.16, 7.2, 2.15, -0.22, 1.05, -0.35, 46],
    [tRunStart + 1.8,   -0.32, 8.2, 2.45,  0.18, 1.10, -1.25, 47],
    [tDlgBStart + 0.8,  -0.12, 7.4, 2.12,  0.04, 1.02,  0.22, 46],
    // (d) Escalation: wind storm & heroic low-angle orbit around both shielding the crystal!
    [tWindStart + 1.4,   0.14, 7.3, 2.10,  0.00, 1.00,  0.20, 46],
    [tShieldStart + 1.5, 0.28, 6.9, 1.88,  0.02, 0.94,  0.18, 45],
    // (e) Payoff: dramatic pull-back + rising crane reveal of levitating crystal & sky beam!
    [tPayoffExplode+0.6, 0.14, 7.8, 2.25,  0.00, 1.38,  0.00, 47],
    [tTrailStart + 0.6, -0.18, 8.4, 2.65,  0.00, 1.48, -1.20, 48],
    // (f) Penutup: warm 3/4 front-side tracking framing BOTH smiling characters & the glowing trail!
    [tWalkHome + 1.5,    1.25, 7.6, 2.35,  pathCenterX(-2.4), 1.05, -2.4, 47],
    [tCtaStart + 0.8,    2.62, 7.6, 2.20,  pathCenterX(-6.8), 1.02, -6.8, 46],
    [dur,                2.78, 8.0, 2.35,  pathCenterX(-10.6), 1.05, -10.6, 47],
  ];

  const [angle, radius, camH, tx, tyH, tz, fov] = sampleSplineKeys(camKeys, t);

  // Subtle low-frequency camera sway on hook ignition, wind gusts & payoff explosion (no 30fps aliasing jitter)
  let shakeX = 0, shakeY = 0;
  if (t >= tHookIgnite && t < tHookIgnite + 0.45) {
    const d = 1.0 - (t - tHookIgnite) / 0.45;
    shakeX += Math.sin(t * 22.0) * 0.06 * d * d;
    shakeY += Math.cos(t * 26.0) * 0.045 * d * d;
  }
  if (windStrength > 0.15) {
    shakeX += Math.sin(t * 2.8) * 0.014 * windStrength;
    shakeY += Math.cos(t * 2.1) * 0.009 * windStrength;
  }
  if (t >= tPayoffExplode && t < tPayoffExplode + 0.80) {
    const d = 1.0 - (t - tPayoffExplode) / 0.80;
    shakeX += Math.sin(t * 24.0) * 0.10 * d * d;
    shakeY += Math.cos(t * 28.0) * 0.08 * d * d;
  }

  const targetGroundY = getTerrainHeight(tx, tz);
  const camX = tx + Math.sin(angle) * radius + shakeX;
  const camZ = tz + Math.cos(angle) * radius;
  const camGroundY = getTerrainHeight(camX, camZ);
  const finalCamY = Math.max(targetGroundY + camH, camGroundY + 1.35) + shakeY;

  camera.fov = fov;
  camera.updateProjectionMatrix();
  camera.position.set(camX, finalCamY, camZ);
  camera.lookAt(tx, targetGroundY + tyH, tz);

  // Apply final character poses with true 3D gaze tracking, foot ground clamping & lip-sync!
  stickmanA.applyState({
    x: ax,
    z: az,
    facingYaw: aYaw,
    poseData: aPose,
    t,
    windStrength,
    expression: aExpr,
    lookTarget: aLook,
    cameraPos: camera.position,
    cyanGlow,
    mouthOpen: aMouth,
    badge: aBadge,
    blinkSeed: 0.7,
    jumpWeight: aJumpWeight,
  });

  stickmanB.applyState({
    x: bx,
    z: bz,
    facingYaw: bYaw,
    poseData: bPose,
    t,
    windStrength,
    expression: bExpr,
    lookTarget: bLook,
    cameraPos: camera.position,
    cyanGlow,
    mouthOpen: bMouth,
    badge: bBadge,
    blinkSeed: 2.3,
    jumpWeight: bJumpWeight,
  });
}

// ---------------------------------------------------------------------------
// Legacy Short Story Fallback + Unified Entrypoint
// ---------------------------------------------------------------------------
export function evaluateStoryAt(t, timeline, stickmanA, stickmanB, crystalSys, envSys, camera) {
  if (timeline.story === 'full' || (timeline.landmarks && timeline.landmarks.hook_ignite !== undefined)) {
    return evaluateFullStoryAt(t, timeline, stickmanA, stickmanB, crystalSys, envSys, camera);
  }

  // Fallback compatibility for short demo timing.json (now also enjoying smooth blended poses!)
  const L = timeline.landmarks;
  const dur = timeline.duration;
  const power = 0.22 + smoothstep(L.touch_time - 0.2, L.explode_time, t) * 0.4 + smoothstep(L.explode_time - 0.12, L.explode_time + 0.18, t) * 0.85;
  const levitate = smootherstep(L.explode_time + 0.15, L.levitate_time + 2.2, t);
  const shockProgress = clamp((t - L.explode_time) / 1.55, 0, 1);

  crystalSys.update(t, { levitate, power, shockProgress });
  envSys.update(t, { windStrength: 0, trailProgress: 0, focusZ: 0 });
  const cPos = crystalSys.getCrystalWorldPos();
  const cyanGlow = clamp(0.2 + power * 0.7, 0, 0.95);

  const uWalkA = smootherstep(0.0, L.discovery_start + 1.5, t);
  const ax = lerp(-3.6, -1.45, uWalkA);
  const az = lerp(1.5, 0.3, uWalkA);
  const aPose = blendPose(makeWalkPose(uWalkA * 12, t, 1, 0), makeAmazedPose(t, 0), smootherstep(L.explode_time, L.levitate_time, t));
  stickmanA.applyState({ x: ax, z: az, facingYaw: 1.3, poseData: aPose, t, expression: t > L.explode_time ? 'amazed' : 'curious', lookTarget: cPos, cameraPos: camera.position, cyanGlow, mouthOpen: getMouthOpenFor('A', t, timeline) });

  const uRunB = smootherstep(L.friend_start, L.friend_end, t);
  const bx = lerp(1.6, 1.45, uRunB);
  const bz = lerp(-9.0, 0.3, uRunB);
  const bPose = blendPose(makeRunPose(uRunB * 28, t), makeAmazedPose(t, 1.2), smootherstep(L.friend_end - 0.4, L.explode_time, t));
  stickmanB.applyState({ x: bx, z: bz, facingYaw: -1.3, poseData: bPose, t, expression: t > L.explode_time ? 'amazed' : 'curious', lookTarget: cPos, cameraPos: camera.position, cyanGlow, mouthOpen: getMouthOpenFor('B', t, timeline) });

  const angle = lerp(-0.22, 0.42, smootherstep(0, dur, t));
  camera.fov = 46;
  camera.updateProjectionMatrix();
  camera.position.set(Math.sin(angle) * 6.8, 2.2, Math.cos(angle) * 6.8);
  camera.lookAt(0, 1.15, 0);
}

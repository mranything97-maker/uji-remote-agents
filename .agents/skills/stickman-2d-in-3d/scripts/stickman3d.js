/**
 * Stickman 2D-in-3D Engine v2 — True 3D Three.js Scene & Articulated Character Module
 *
 * Features:
 * - Real 3D sculpted valley heightmap terrain with winding dirt path & surrounding ridges
 * - Real 3D low-poly pine trees, faceted boulders, wooden "ZONA 0" signpost, wildflowers
 * - Real DirectionalLight + HemisphereLight + PCFSoftShadowMap (true cast & received shadows)
 * - Dynamic crystal PointLight, volumetric light pillar, shockwave ring & 3D floating particles
 * - Atmospheric FogExp2, dusk gradient sky dome, glowing moon, 3D stars & drifting clouds
 * - Articulated 2D-in-3D Stickman3D rigs (big expressive cartoon face CanvasTexture + inverted-hull
 *   black toon outlines + 3D hats/scarf/tunic + articulated shadow-casting stick limbs)
 * - Seamless 'grey' draft mode (studio clay blockout) vs 'final' lit film mode
 */

import * as THREE from '/node_modules/three/build/three.module.js';

// ---------------------------------------------------------------------------
// Math & Easing Helpers
// ---------------------------------------------------------------------------
export function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / Math.max(1e-6, edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function smootherstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / Math.max(1e-6, edge1 - edge0), 0, 1);
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function seededRandom(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// ---------------------------------------------------------------------------
// Valley Terrain Mathematical Heightmap (shared by terrain mesh & object placement)
// ---------------------------------------------------------------------------
export function pathCenterX(z) {
  return Math.sin(z * 0.13) * 1.45 + Math.cos(z * 0.065) * 0.35 - 0.35;
}

export function getTerrainHeight(x, z) {
  const px = pathCenterX(z);
  const distFromPath = Math.abs(x - px);
  const distFromClearing = Math.hypot(x, z);

  // Generous flat clearing around the crystal and open foreground floor for clean 3D camera orbiting
  const clearingFlat = smoothstep(3.4, 7.6, distFromClearing);
  const pathFlat = smoothstep(1.8, 5.2, distFromPath);
  const frontOpen = 1.0 - 0.82 * smoothstep(2.5, 11.0, z);
  const valleyMask = clearingFlat * pathFlat * frontOpen;

  // Rising valley walls on left and right (mostly beside & behind clearing)
  const wallRise = Math.pow(Math.max(0, distFromPath - 4.2), 1.38) * 0.16 * frontOpen;
  // Gentle organic hills
  const undulation =
    (Math.sin(x * 0.18 + z * 0.11) * 0.65 +
      Math.cos(x * 0.09 - z * 0.15) * 0.75 +
      Math.sin(z * 0.22) * 0.2) *
    valleyMask;

  // Back ridge lift for depth behind the valley
  const backRidge = smoothstep(-10, -30, z) * (2.8 + Math.sin(x * 0.17) * 1.2);

  // Subtle recessed path groove
  const pathGroove = (1.0 - smoothstep(0.0, 2.0, distFromPath)) * -0.05;

  return wallRise * clearingFlat + undulation + backRidge + pathGroove;
}

// ---------------------------------------------------------------------------
// Toon Inverted-Hull Outline Helper (gives 3D meshes authentic 2D cartoon ink edge)
// ---------------------------------------------------------------------------
function addOutline(mesh, thickness = 1.07, color = 0x10131c) {
  const outlineMat = new THREE.MeshBasicMaterial({
    color,
    side: THREE.BackSide,
  });
  const outline = new THREE.Mesh(mesh.geometry, outlineMat);
  outline.scale.setScalar(thickness);
  outline.castShadow = false;
  outline.receiveShadow = false;
  mesh.add(outline);
  return outline;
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
    this.hatType = options.hatType || 'beanie'; // 'beanie' | 'cap'
    this.hatColor = this.isGrey ? 0x7f8796 : options.hatColor ?? 0xb73d31;
    this.accentColor = this.isGrey ? 0xc8ced8 : options.accentColor ?? 0xf6c945;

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
      roughness: 0.68,
      metalness: 0.04,
    });
    const headBaseMat = new THREE.MeshStandardMaterial({
      color: this.isGrey ? 0xd8dce4 : 0xfafcff,
      roughness: 0.55,
      metalness: 0.02,
    });

    // Soft ground contact shadow disc right at y=0.02
    const shadowCanvas = document.createElement('canvas');
    shadowCanvas.width = 128;
    shadowCanvas.height = 128;
    const sctx = shadowCanvas.getContext('2d');
    const grad = sctx.createRadialGradient(64, 64, 8, 64, 64, 58);
    grad.addColorStop(0, 'rgba(18, 22, 42, 0.48)');
    grad.addColorStop(0.55, 'rgba(18, 22, 42, 0.22)');
    grad.addColorStop(1, 'rgba(18, 22, 42, 0.0)');
    sctx.fillStyle = grad;
    sctx.fillRect(0, 0, 128, 128);
    const contactTex = new THREE.CanvasTexture(shadowCanvas);
    const contactMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1.15, 1.15),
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

    // Dimensions (total height ~2.05 units)
    const hipY = 0.74;
    this.hipY = hipY;

    this.hips = new THREE.Group();
    this.hips.position.y = hipY;
    this.bodyGroup.add(this.hips);

    // Torso (stylized 3D bean/tunic)
    this.torsoPivot = new THREE.Group();
    this.hips.add(this.torsoPivot);

    const torsoGeo = new THREE.CylinderGeometry(0.22, 0.31, 0.66, 16);
    const torsoMesh = new THREE.Mesh(torsoGeo, tunicMat);
    torsoMesh.position.y = 0.34;
    torsoMesh.castShadow = true;
    torsoMesh.receiveShadow = true;
    if (!this.isGrey) addOutline(torsoMesh, 1.075, inkColor);
    this.torsoPivot.add(torsoMesh);
    this.torsoMesh = torsoMesh;

    // Optional scarf for beanie character
    if (this.hatType === 'beanie') {
      const scarfMat = new THREE.MeshStandardMaterial({
        color: this.accentColor,
        roughness: 0.7,
      });
      const collar = new THREE.Mesh(new THREE.TorusGeometry(0.23, 0.065, 10, 20), scarfMat);
      collar.rotation.x = Math.PI / 2;
      collar.position.y = 0.65;
      collar.castShadow = true;
      if (!this.isGrey) addOutline(collar, 1.09, inkColor);
      this.torsoPivot.add(collar);

      const tail = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.34, 0.055), scarfMat);
      tail.position.set(-0.18, 0.46, 0.23);
      tail.rotation.z = 0.25;
      tail.rotation.x = -0.15;
      tail.castShadow = true;
      if (!this.isGrey) addOutline(tail, 1.12, inkColor);
      this.torsoPivot.add(tail);
      this.scarfTail = tail;
    }

    // Neck + Big Round Cartoon Head
    this.headGroup = new THREE.Group();
    this.headGroup.position.y = 1.04;
    this.torsoPivot.add(this.headGroup);

    const headGeo = new THREE.SphereGeometry(0.41, 24, 20);
    const headMesh = new THREE.Mesh(headGeo, headBaseMat);
    headMesh.scale.set(1.03, 0.96, 0.95);
    headMesh.castShadow = true;
    headMesh.receiveShadow = true;
    if (!this.isGrey) addOutline(headMesh, 1.075, inkColor);
    this.headGroup.add(headMesh);
    this.headMesh = headMesh;

    // Expressive 2D Face CanvasTexture on front curved cap (not shown in grey draft)
    this.faceCanvas = document.createElement('canvas');
    this.faceCanvas.width = 512;
    this.faceCanvas.height = 512;
    this.faceCtx = this.faceCanvas.getContext('2d');
    this.faceTex = new THREE.CanvasTexture(this.faceCanvas);
    this.faceTex.colorSpace = THREE.SRGBColorSpace;
    this.faceStateKey = '';

    // Front face curved patch hugging the sphere cleanly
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
    // SphereGeometry phi=0 starts at +X, center of [0.16pi..0.84pi] is 0.5pi = +Z!
    // Flip U so face reads naturally from +Z facing viewer
    faceMesh.visible = !this.isGrey;
    this.headGroup.add(faceMesh);
    this.faceMesh = faceMesh;

    // Hat / Headgear
    const hatMat = new THREE.MeshStandardMaterial({
      color: this.hatColor,
      roughness: 0.72,
    });
    const accentMat = new THREE.MeshStandardMaterial({
      color: this.accentColor,
      roughness: 0.65,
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
      // Cap with visor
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

    // Floating "?" badge sprite above head (used when curious)
    this.badgeSprite = this._createBadgeSprite('?');
    this.badgeSprite.position.set(0, 0.96, 0);
    this.badgeSprite.visible = false;
    this.headGroup.add(this.badgeSprite);

    // Helper for articulated 2-segment stickman limbs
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

      if (addHand) {
        const hand = new THREE.Mesh(new THREE.SphereGeometry(0.082, 12, 10), handMat);
        hand.position.y = -lowerLen;
        hand.castShadow = true;
        if (!this.isGrey) addOutline(hand, 1.18, inkColor);
        knee.add(hand);
      } else {
        const foot = new THREE.Mesh(new THREE.CapsuleGeometry(radius * 1.05, 0.13, 6, 10), limbMat);
        foot.rotation.x = Math.PI / 2;
        foot.position.set(0, -lowerLen, 0.07);
        foot.castShadow = true;
        knee.add(foot);
      }
      return { joint, knee };
    };

    // Arms attached to shoulders
    this.armL = makeLimb(0.35, 0.34, 0.044, true);
    this.armL.joint.position.set(-0.27, 0.56, 0);
    this.torsoPivot.add(this.armL.joint);

    this.armR = makeLimb(0.35, 0.34, 0.044, true);
    this.armR.joint.position.set(0.27, 0.56, 0);
    this.torsoPivot.add(this.armR.joint);

    // Legs attached to hips
    this.legL = makeLimb(0.38, 0.38, 0.048, false);
    this.legL.joint.position.set(-0.14, 0.04, 0);
    this.hips.add(this.legL.joint);

    this.legR = makeLimb(0.38, 0.38, 0.048, false);
    this.legR.joint.position.set(0.14, 0.04, 0);
    this.hips.add(this.legR.joint);

    this.drawFace('neutral', 0, 0, 0);
  }

  _createBadgeSprite(symbol) {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d');
    ctx.font = '900 92px "Liberation Sans", "DejaVu Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 16;
    ctx.strokeStyle = '#11141e';
    ctx.strokeText(symbol, 64, 68);
    ctx.fillStyle = '#FFD93D';
    ctx.fillText(symbol, 64, 68);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true }));
    sp.scale.set(0.55, 0.55, 1);
    return sp;
  }

  drawFace(expression = 'neutral', lookX = 0, lookY = 0, cyanGlow = 0) {
    if (this.isGrey) return;
    const qx = Math.round(lookX * 10);
    const qy = Math.round(lookY * 10);
    const qg = Math.round(cyanGlow * 10);
    const key = `${expression}_${qx}_${qy}_${qg}`;
    if (key === this.faceStateKey) return;
    this.faceStateKey = key;

    const ctx = this.faceCtx;
    ctx.clearRect(0, 0, 512, 512);

    // Subtle reactive cyan crystal bounce glow on face
    if (cyanGlow > 0.02) {
      const cg = ctx.createRadialGradient(256, 310, 20, 256, 260, 250);
      cg.addColorStop(0, `rgba(90, 240, 255, ${0.42 * cyanGlow})`);
      cg.addColorStop(1, 'rgba(90, 240, 255, 0)');
      ctx.fillStyle = cg;
      ctx.fillRect(0, 0, 512, 512);
    }

    const eyeY = 230;
    const eyeSep = 74;
    const eyeW = expression === 'surprised' || expression === 'amazed' ? 54 : 46;
    const eyeH = expression === 'surprised' || expression === 'amazed' ? 76 : 64;
    const px = clamp(lookX, -1, 1) * 16;
    const py = clamp(-lookY, -1, 1) * 18;

    // Draw big oval cartoon eyes
    for (const side of [-1, 1]) {
      const ex = 256 + side * eyeSep;
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(ex, eyeY, eyeW, eyeH, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.lineWidth = 14;
      ctx.strokeStyle = '#12151f';
      ctx.stroke();

      // Pupil
      const pr = expression === 'surprised' ? 14 : 18;
      ctx.beginPath();
      ctx.arc(ex + px, eyeY + py, pr, 0, Math.PI * 2);
      ctx.fillStyle = '#12151f';
      ctx.fill();

      // Specular catchlight
      ctx.beginPath();
      ctx.arc(ex + px - 6, eyeY + py - 8, 6.5, 0, Math.PI * 2);
      ctx.fillStyle = cyanGlow > 0.35 ? '#b8fbff' : '#ffffff';
      ctx.fill();
      ctx.restore();
    }

    // Expressive eyebrows
    ctx.strokeStyle = '#12151f';
    ctx.lineWidth = 14;
    ctx.lineCap = 'round';
    for (const side of [-1, 1]) {
      const ex = 256 + side * eyeSep;
      ctx.beginPath();
      if (expression === 'surprised' || expression === 'amazed') {
        ctx.arc(ex, eyeY - 76, 42, Math.PI * 1.15, Math.PI * 1.85);
      } else if (expression === 'curious') {
        if (side < 0) {
          ctx.moveTo(ex - 36, eyeY - 78);
          ctx.quadraticCurveTo(ex, eyeY - 94, ex + 34, eyeY - 78);
        } else {
          ctx.moveTo(ex - 34, eyeY - 88);
          ctx.quadraticCurveTo(ex, eyeY - 108, ex + 36, eyeY - 88);
        }
      } else {
        ctx.moveTo(ex - 34, eyeY - 76);
        ctx.quadraticCurveTo(ex, eyeY - 88, ex + 34, eyeY - 76);
      }
      ctx.stroke();
    }

    // Expressive cartoon mouth
    const my = 352;
    ctx.strokeStyle = '#12151f';
    ctx.fillStyle = '#1e1c2a';
    ctx.lineWidth = 14;
    ctx.lineCap = 'round';

    if (expression === 'surprised' || expression === 'amazed') {
      ctx.beginPath();
      ctx.ellipse(256, my + 4, expression === 'amazed' ? 32 : 24, expression === 'amazed' ? 40 : 32, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (expression === 'speaking') {
      ctx.beginPath();
      ctx.ellipse(256, my + 2, 34, 24, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (expression === 'curious') {
      ctx.beginPath();
      ctx.ellipse(256, my + 2, 16, 18, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (expression === 'happy') {
      ctx.beginPath();
      ctx.arc(256, my - 10, 42, 0.18 * Math.PI, 0.82 * Math.PI);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(256, my - 18, 34, 0.25 * Math.PI, 0.75 * Math.PI);
      ctx.stroke();
    }

    this.faceTex.needsUpdate = true;
  }

  setPose({
    x = 0,
    z = 0,
    facingYaw = 0,
    pose = 'idle',
    t = 0,
    walkPhase = 0,
    expression = 'neutral',
    lookX = 0,
    lookY = 0,
    headPitch = 0,
    headYaw = 0,
    cyanGlow = 0,
    showBadge = false,
  }) {
    const gy = getTerrainHeight(x, z);
    this.root.position.set(x, gy, z);
    this.bodyGroup.rotation.y = facingYaw;
    this.badgeSprite.visible = showBadge && !this.isGrey;
    if (showBadge) {
      this.badgeSprite.position.y = 0.94 + Math.sin(t * 7.0) * 0.08;
    }

    // Reset neutral joint angles
    let bob = Math.sin(t * 3.0) * 0.018;
    let torsoPitch = 0.02;
    let torsoRoll = 0;
    let lLegX = 0, lKneeX = 0.08, rLegX = 0, rKneeX = 0.08;
    let lArmX = 0.08, lArmZ = 0.16, lElbowX = -0.25;
    let rArmX = 0.08, rArmZ = -0.16, rElbowX = -0.25;

    if (pose === 'walk' || pose === 'jog') {
      const amp = pose === 'jog' ? 0.72 : 0.48;
      const s = Math.sin(walkPhase);
      const c = Math.cos(walkPhase);
      bob = Math.abs(s) * (pose === 'jog' ? 0.095 : 0.055);
      torsoPitch = pose === 'jog' ? 0.16 : 0.08;
      lLegX = s * amp;
      rLegX = -s * amp;
      lKneeX = Math.max(0.05, -c * amp * 1.15);
      rKneeX = Math.max(0.05, c * amp * 1.15);
      lArmX = -s * amp * 0.9;
      rArmX = s * amp * 0.9;
      lElbowX = -0.45 - Math.max(0, s) * 0.4;
      rElbowX = -0.45 - Math.max(0, -s) * 0.4;
    } else if (pose === 'surprised') {
      bob = 0.04;
      torsoPitch = -0.14;
      lArmX = -0.85; lArmZ = 0.85; lElbowX = -0.6;
      rArmX = -0.85; rArmZ = -0.85; rElbowX = -0.6;
      lLegX = -0.12; lKneeX = 0.22;
      rLegX = 0.12; rKneeX = 0.22;
    } else if (pose === 'wave') {
      torsoPitch = 0.04;
      torsoRoll = -0.06;
      rArmX = -0.25;
      rArmZ = -2.35 + Math.sin(t * 14.0) * 0.42;
      rElbowX = -0.35;
      lArmX = 0.12; lArmZ = 0.25; lElbowX = -0.3;
    } else if (pose === 'point_curious') {
      torsoPitch = 0.18;
      rArmX = -1.15; rArmZ = -0.22; rElbowX = -0.15;
      lArmX = 0.2; lArmZ = 0.28; lElbowX = -0.4;
      lKneeX = 0.18; rKneeX = 0.18;
    } else if (pose === 'reach_touch') {
      torsoPitch = 0.26;
      rArmX = -1.32; rArmZ = -0.08; rElbowX = -0.08;
      lArmX = 0.3; lArmZ = 0.35; lElbowX = -0.45;
      lLegX = 0.18; lKneeX = 0.22;
      rLegX = -0.16; rKneeX = 0.24;
    } else if (pose === 'recoil') {
      torsoPitch = -0.26;
      lArmX = -1.25; lArmZ = 0.65; lElbowX = -1.1;
      rArmX = -1.25; rArmZ = -0.65; rElbowX = -1.1;
      lLegX = -0.22; lKneeX = 0.35;
      rLegX = 0.22; rKneeX = 0.35;
    } else if (pose === 'amazed') {
      bob = Math.sin(t * 3.5) * 0.025;
      torsoPitch = -0.14;
      lArmX = -2.25; lArmZ = -0.52 - Math.sin(t * 4.0) * 0.08; lElbowX = -0.42;
      rArmX = -2.25; rArmZ = 0.52 + Math.sin(t * 4.0) * 0.08; rElbowX = -0.42;
    }

    this.hips.position.y = this.hipY + bob;
    this.torsoPivot.rotation.set(torsoPitch, 0, torsoRoll);
    this.headGroup.rotation.set(headPitch, headYaw, 0);

    this.legL.joint.rotation.set(lLegX, 0, 0);
    this.legL.knee.rotation.set(lKneeX, 0, 0);
    this.legR.joint.rotation.set(rLegX, 0, 0);
    this.legR.knee.rotation.set(rKneeX, 0, 0);

    this.armL.joint.rotation.set(lArmX, 0, lArmZ);
    this.armL.knee.rotation.set(lElbowX, 0, 0);
    this.armR.joint.rotation.set(rArmX, 0, rArmZ);
    this.armR.knee.rotation.set(rElbowX, 0, 0);

    if (this.scarfTail) {
      this.scarfTail.rotation.z = 0.22 + Math.sin(t * 4.5 + walkPhase * 0.5) * 0.14;
    }

    this.drawFace(expression, lookX, lookY, cyanGlow);
  }
}

// ---------------------------------------------------------------------------
// 3D Valley Environment Builder (Terrain, Trees, Rocks, Signpost, Sky, Fog)
// ---------------------------------------------------------------------------
export function buildValleyEnvironment(scene, mode = 'final') {
  const isGrey = mode === 'grey';
  const rand = seededRandom(202604);

  // Atmospheric Fog
  scene.fog = new THREE.FogExp2(isGrey ? 0xc4cad4 : 0x201d36, isGrey ? 0.017 : 0.0185);
  scene.background = new THREE.Color(isGrey ? 0xc8ced8 : 0x121328);

  // Sky Gradient Dome
  const skyGeo = new THREE.SphereGeometry(115, 32, 20);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      topColor: { value: new THREE.Color(isGrey ? 0xaab2bf : 0x0b0f26) },
      midColor: { value: new THREE.Color(isGrey ? 0xc6ccd6 : 0x35234e) },
      horizonColor: { value: new THREE.Color(isGrey ? 0xd9dde4 : 0xd46b4c) },
      bottomColor: { value: new THREE.Color(isGrey ? 0xb8bec8 : 0x1c1e34) },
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
      varying vec3 vWorldPos;
      void main() {
        float h = normalize(vWorldPos).y;
        vec3 col;
        if (h >= 0.0) {
          float t1 = smoothstep(0.0, 0.26, h);
          float t2 = smoothstep(0.22, 0.72, h);
          col = mix(horizonColor, midColor, t1);
          col = mix(col, topColor, t2);
        } else {
          col = mix(horizonColor, bottomColor, smoothstep(0.0, -0.25, h));
        }
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  scene.add(skyDome);

  // Moon + Stars + 3D Clouds (skipped/muted in grey mode)
  let starsPoints = null;
  const clouds = [];
  if (!isGrey) {
    // Glowing Moon
    const moon = new THREE.Mesh(
      new THREE.SphereGeometry(3.4, 24, 24),
      new THREE.MeshBasicMaterial({ color: 0xffe49e, fog: false })
    );
    moon.position.set(14, 34, -68);
    scene.add(moon);

    const haloCanvas = document.createElement('canvas');
    haloCanvas.width = 256;
    haloCanvas.height = 256;
    const hctx = haloCanvas.getContext('2d');
    const hg = hctx.createRadialGradient(128, 128, 22, 128, 128, 124);
    hg.addColorStop(0, 'rgba(255, 226, 152, 0.65)');
    hg.addColorStop(0.45, 'rgba(255, 190, 130, 0.18)');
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
    moonHalo.scale.set(22, 22, 1);
    scene.add(moonHalo);

    // 3D Starfield with crisp round glow sprite texture
    const orbCanvas = document.createElement('canvas');
    orbCanvas.width = 64;
    orbCanvas.height = 64;
    const octx = orbCanvas.getContext('2d');
    const og = octx.createRadialGradient(32, 32, 2, 32, 32, 30);
    og.addColorStop(0, 'rgba(255,255,255,1)');
    og.addColorStop(0.4, 'rgba(255,255,255,0.85)');
    og.addColorStop(1, 'rgba(255,255,255,0)');
    octx.fillStyle = og;
    octx.fillRect(0, 0, 64, 64);
    const orbTex = new THREE.CanvasTexture(orbCanvas);

    const starPositions = [];
    for (let i = 0; i < 240; i++) {
      const theta = rand() * Math.PI * 2;
      const phi = rand() * Math.PI * 0.42 + 0.06;
      const r = 92;
      starPositions.push(
        r * Math.sin(phi) * Math.cos(theta),
        r * Math.cos(phi) + 6,
        r * Math.sin(phi) * Math.sin(theta)
      );
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.Float32BufferAttribute(starPositions, 3));
    starsPoints = new THREE.Points(
      starGeo,
      new THREE.PointsMaterial({
        color: 0xf4f7ff,
        map: orbTex,
        size: 1.05,
        transparent: true,
        opacity: 0.9,
        alphaTest: 0.02,
        depthWrite: false,
        fog: false,
      })
    );
    scene.add(starsPoints);

    // Soft stylized 3D Clouds
    const cloudMat = new THREE.MeshStandardMaterial({
      color: 0x6f556e,
      emissive: 0x2b1d34,
      roughness: 0.95,
      flatShading: true,
      fog: false,
    });
    const cloudSpecs = [
      [-18, 22, -46, 1.3],
      [8, 25, -52, 1.15],
      [24, 19, -40, 1.0],
      [-28, 17, -34, 0.95],
      [0, 28, -58, 1.4],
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
      clouds.push({ group: cg, baseX: cx, speed: 0.18 + rand() * 0.14 });
    }
  }

  // -------------------------------------------------------------------------
  // Lighting + Real Shadow Map (PCFSoftShadowMap)
  // -------------------------------------------------------------------------
  const hemiLight = new THREE.HemisphereLight(
    isGrey ? 0xffffff : 0x8392d8,
    isGrey ? 0x767d8a : 0x2d324c,
    isGrey ? 0.98 : 1.05
  );
  scene.add(hemiLight);

  const dirLight = new THREE.DirectionalLight(
    isGrey ? 0xfffdf8 : 0xffcfa0,
    isGrey ? 1.3 : 1.5
  );
  dirLight.position.set(12, 19, -10);
  dirLight.castShadow = true;
  dirLight.shadow.mapSize.width = 1024;
  dirLight.shadow.mapSize.height = 1024;
  dirLight.shadow.camera.near = 2;
  dirLight.shadow.camera.far = 52;
  const d = 14;
  dirLight.shadow.camera.left = -d;
  dirLight.shadow.camera.right = d;
  dirLight.shadow.camera.top = d;
  dirLight.shadow.camera.bottom = -d;
  dirLight.shadow.bias = -0.0028;
  dirLight.shadow.normalBias = 0.085;
  scene.add(dirLight);

  // Subtle cool fill light from front-left so stickmen and props read crisply
  const fillLight = new THREE.DirectionalLight(
    isGrey ? 0xdbe2f0 : 0x90b0f0,
    isGrey ? 0.38 : 0.56
  );
  fillLight.position.set(-10, 8, 14);
  scene.add(fillLight);

  // -------------------------------------------------------------------------
  // 3D Valley Heightmap Terrain Mesh
  // -------------------------------------------------------------------------
  const terrainGeo = new THREE.PlaneGeometry(78, 86, 56, 64);
  terrainGeo.rotateX(-Math.PI / 2);
  const posAttr = terrainGeo.attributes.position;
  const colors = new Float32Array(posAttr.count * 3);
  const cPath = new THREE.Color(isGrey ? 0xb5bbc6 : 0xa98862);
  const cPathEdge = new THREE.Color(isGrey ? 0xa5acb8 : 0x6f6750);
  const cGrass = new THREE.Color(isGrey ? 0x9aa1ae : 0x3a5244);
  const cSlope = new THREE.Color(isGrey ? 0x8d95a3 : 0x2b3944);
  const tmpCol = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    const y = getTerrainHeight(x, z);
    posAttr.setY(i, y);

    const distPath = Math.abs(x - pathCenterX(z));
    const pathBlend = 1.0 - smoothstep(1.0, 2.35, distPath);
    const edgeBlend = smoothstep(0.9, 1.8, distPath) * (1.0 - smoothstep(1.8, 3.0, distPath));
    const slopeBlend = smoothstep(0.9, 4.2, y);

    tmpCol.copy(cGrass).lerp(cSlope, slopeBlend);
    tmpCol.lerp(cPathEdge, edgeBlend * 0.55);
    tmpCol.lerp(cPath, pathBlend);

    // Subtle per-vertex organic variation
    const n = (Math.sin(x * 1.3 + z * 1.7) * 0.5 + 0.5) * 0.06 - 0.03;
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
      roughness: 0.92,
      metalness: 0.02,
      flatShading: true,
      side: THREE.DoubleSide,
    })
  );
  terrainMesh.receiveShadow = true;
  scene.add(terrainMesh);

  // Distant 3D Mountain Silhouette Peaks (outside shadow frustum, clean atmospheric depth)
  const mtnMat = new THREE.MeshStandardMaterial({
    color: isGrey ? 0x9aa2b0 : 0x353256,
    roughness: 0.95,
    flatShading: true,
  });
  const mountainSpecs = [
    [-26, -38, 18, 16],
    [-8, -44, 21, 19],
    [12, -41, 20, 17],
    [30, -35, 17, 15],
    [-36, -18, 15, 13],
    [36, -16, 15, 13],
  ];
  for (const [mx, mz, mr, mh] of mountainSpecs) {
    const mGeo = new THREE.ConeGeometry(mr, mh, 7);
    const m = new THREE.Mesh(mGeo, mtnMat);
    m.position.set(mx, mh * 0.42 - 1.5, mz);
    m.rotation.y = rand() * Math.PI;
    m.castShadow = false;
    m.receiveShadow = false;
    scene.add(m);
  }

  // -------------------------------------------------------------------------
  // 3D Stylized Pine Trees (Multi-tier low-poly cones + trunks)
  // -------------------------------------------------------------------------
  const trunkMat = new THREE.MeshStandardMaterial({
    color: isGrey ? 0x868e9c : 0x5d3d2a,
    roughness: 0.9,
    flatShading: true,
  });
  const pineColors = isGrey ? [0xa4acb8, 0x9aa2b0, 0xb0b7c4] : [0x2b5f4b, 0x336f55, 0x244f41];
  const pineMats = pineColors.map(
    (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.82, flatShading: true })
  );

  function addPineTree(x, z, scale = 1.0) {
    const g = new THREE.Group();
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.25, 1.3, 7), trunkMat);
    trunk.position.y = 0.65;
    trunk.castShadow = true;
    trunk.receiveShadow = true;
    g.add(trunk);

    const mat = pineMats[Math.floor(rand() * pineMats.length)];
    const tiers = [
      [1.25, 1.75, 1.75],
      [0.98, 1.55, 2.65],
      [0.68, 1.35, 3.45],
    ];
    for (const [r, h, y] of tiers) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(r, h, 7), mat);
      cone.position.y = y;
      cone.rotation.y = rand() * 0.8;
      cone.castShadow = true;
      cone.receiveShadow = true;
      g.add(cone);
    }

    const gy = getTerrainHeight(x, z);
    g.position.set(x, gy - 0.08, z);
    g.scale.setScalar(scale);
    g.rotation.y = rand() * Math.PI * 2;
    scene.add(g);
  }

  const treeCoords = [
    // Left grove
    [-4.8, -1.6, 1.05],
    [-6.2, -5.2, 1.2],
    [-3.7, -6.8, 0.92],
    [-7.8, 1.8, 1.12],
    [-6.6, 5.4, 0.96],
    [-9.5, -9.0, 1.35],
    [-4.6, -12.5, 1.15],
    // Right grove
    [4.6, -1.2, 1.08],
    [6.1, -4.6, 1.24],
    [3.8, -7.8, 0.95],
    [7.4, 2.2, 1.1],
    [6.5, 5.4, 0.92],
    [9.2, -8.4, 1.3],
    [4.9, -13.0, 1.18],
    // Deeper valley flanking trees
    [-8.4, -15.5, 1.4],
    [8.2, -16.2, 1.38],
    [-2.4, -17.5, 1.05],
    [2.9, -18.5, 1.1],
  ];
  for (const [tx, tz, ts] of treeCoords) addPineTree(tx, tz, ts);

  // -------------------------------------------------------------------------
  // 3D Faceted Boulders / Rocks
  // -------------------------------------------------------------------------
  const rockMatA = new THREE.MeshStandardMaterial({
    color: isGrey ? 0x9ea5b2 : 0x5d6678,
    roughness: 0.88,
    flatShading: true,
  });
  const rockMatB = new THREE.MeshStandardMaterial({
    color: isGrey ? 0x8f97a6 : 0x4b5366,
    roughness: 0.9,
    flatShading: true,
  });

  const rockSpecs = [
    [-3.1, 1.8, 0.62, 0.42, 0.54],
    [-3.6, -2.5, 0.78, 0.52, 0.68],
    [3.1, 1.3, 0.72, 0.46, 0.62],
    [3.6, -2.1, 0.56, 0.38, 0.52],
    [2.5, -4.6, 0.66, 0.46, 0.58],
    [-2.7, -5.2, 0.62, 0.40, 0.55],
    [-4.6, 3.8, 0.85, 0.54, 0.74],
    [4.5, 4.0, 0.82, 0.52, 0.70],
  ];
  for (let i = 0; i < rockSpecs.length; i++) {
    const [rx, rz, sx, sy, sz] = rockSpecs[i];
    const geo = new THREE.DodecahedronGeometry(1.0, 0);
    const mesh = new THREE.Mesh(geo, i % 2 === 0 ? rockMatA : rockMatB);
    mesh.scale.set(sx, sy, sz);
    mesh.rotation.set(rand() * 0.5, rand() * Math.PI, rand() * 0.5);
    const gy = getTerrainHeight(rx, rz);
    mesh.position.set(rx, gy + sy * 0.42, rz);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    scene.add(mesh);
  }

  // -------------------------------------------------------------------------
  // 3D Wooden Signpost "ZONA 0"
  // -------------------------------------------------------------------------
  const signGroup = new THREE.Group();
  const woodMat = new THREE.MeshStandardMaterial({
    color: isGrey ? 0x9098a6 : 0x6f4b32,
    roughness: 0.88,
  });
  const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.55, 0.14), woodMat);
  post.position.y = 0.77;
  post.castShadow = true;
  post.receiveShadow = true;
  signGroup.add(post);

  // Canvas texture for "ZONA 0" board
  const signCanvas = document.createElement('canvas');
  signCanvas.width = 256;
  signCanvas.height = 96;
  const sctx = signCanvas.getContext('2d');
  sctx.fillStyle = isGrey ? '#aab1be' : '#9c6e44';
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
    woodMat,
    woodMat,
    woodMat,
    woodMat,
    new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.8 }),
    new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.8 }),
  ];
  const board = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.36, 0.08), boardMats);
  board.position.set(0.18, 1.24, 0.02);
  board.rotation.z = 0.04;
  board.castShadow = true;
  board.receiveShadow = true;
  signGroup.add(board);

  const signX = -3.15;
  const signZ = -0.85;
  signGroup.position.set(signX, getTerrainHeight(signX, signZ) - 0.04, signZ);
  signGroup.rotation.y = 0.25;
  scene.add(signGroup);

  // -------------------------------------------------------------------------
  // 3D Grass Tufts & Wildflowers along path edges (kept clear of center focal zone)
  // -------------------------------------------------------------------------
  if (!isGrey) {
    const bladeMat = new THREE.MeshStandardMaterial({ color: 0x457354, roughness: 0.85, side: THREE.DoubleSide });
    const petalMat = new THREE.MeshStandardMaterial({ color: 0xee6c57, emissive: 0x35120d, roughness: 0.6 });
    const flowerSpots = [
      [-3.3, 2.7],
      [3.4, 2.4],
      [-2.8, -3.5],
      [3.1, -3.2],
      [-3.6, 0.4],
      [3.6, -0.5],
      [-2.9, 4.6],
      [3.2, 4.4],
    ];
    for (const [fx, fz] of flowerSpots) {
      const fg = new THREE.Group();
      for (let b = 0; b < 4; b++) {
        const blade = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.28, 4), bladeMat);
        blade.position.set((b - 1.5) * 0.05, 0.12, (b % 2 - 0.5) * 0.05);
        blade.rotation.z = (b - 1.5) * 0.22;
        fg.add(blade);
      }
      const bud = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 8), petalMat);
      bud.position.set(0, 0.30, 0);
      fg.add(bud);
      fg.position.set(fx, getTerrainHeight(fx, fz), fz);
      scene.add(fg);
    }
  }

  return {
    dirLight,
    hemiLight,
    starsPoints,
    clouds,
    update(t) {
      for (const c of clouds) {
        c.group.position.x = c.baseX + Math.sin(t * 0.06 + c.baseX) * 1.4 + t * c.speed * 0.25;
      }
      if (starsPoints) {
        starsPoints.material.opacity = 0.72 + Math.sin(t * 2.4) * 0.15;
      }
    },
  };
}

// ---------------------------------------------------------------------------
// 3D Crystal Artifact + Dynamic PointLight + Light Pillar + Shockwave + Particles
// ---------------------------------------------------------------------------
export function buildCrystalSystem(scene, mode = 'final') {
  const isGrey = mode === 'grey';
  const group = new THREE.Group();
  const baseY = getTerrainHeight(0, 0);
  group.position.set(0, baseY, 0);
  scene.add(group);

  // Main 3D faceted crystal mesh
  const crystalHolder = new THREE.Group();
  group.add(crystalHolder);

  const crystalGeo = new THREE.OctahedronGeometry(0.58, 0);
  crystalGeo.scale(0.68, 1.38, 0.68);
  const crystalMat = new THREE.MeshStandardMaterial({
    color: isGrey ? 0xc8ced8 : 0x5beaff,
    emissive: isGrey ? 0x20242c : 0x1ac8ff,
    emissiveIntensity: isGrey ? 0.15 : 1.15,
    roughness: 0.18,
    metalness: 0.15,
    flatShading: true,
  });
  const crystalMesh = new THREE.Mesh(crystalGeo, crystalMat);
  crystalMesh.castShadow = true;
  crystalMesh.receiveShadow = false;
  crystalHolder.add(crystalMesh);

  // Graphic dark edge lines for 2D-in-3D clarity
  if (!isGrey) {
    const edges = new THREE.EdgesGeometry(crystalGeo);
    const line = new THREE.LineSegments(
      edges,
      new THREE.LineBasicMaterial({ color: 0x0f2538, transparent: true, opacity: 0.8 })
    );
    crystalMesh.add(line);
  }

  // Two small orbiting satellite crystal shards
  const shards = [];
  for (let i = 0; i < 2; i++) {
    const sg = new THREE.OctahedronGeometry(0.18, 0);
    sg.scale(0.65, 1.45, 0.65);
    const sm = new THREE.Mesh(sg, crystalMat);
    sm.castShadow = true;
    crystalHolder.add(sm);
    shards.push(sm);
  }

  // Real Dynamic PointLight illuminating valley terrain, trees, rocks & stickmen
  const pointLight = new THREE.PointLight(
    isGrey ? 0xffffff : 0x45ebff,
    isGrey ? 0.6 : 4.5,
    26,
    1.45
  );
  pointLight.position.set(0, 0.9, 0);
  group.add(pointLight);

  // Glowing ground pool disc beneath crystal
  const glowCanvas = document.createElement('canvas');
  glowCanvas.width = 256;
  glowCanvas.height = 256;
  const gctx = glowCanvas.getContext('2d');
  const gg = gctx.createRadialGradient(128, 128, 10, 128, 128, 122);
  gg.addColorStop(0, 'rgba(130, 250, 255, 0.95)');
  gg.addColorStop(0.45, 'rgba(40, 210, 255, 0.40)');
  gg.addColorStop(1, 'rgba(40, 210, 255, 0.0)');
  gctx.fillStyle = gg;
  gctx.fillRect(0, 0, 256, 256);
  const glowTex = new THREE.CanvasTexture(glowCanvas);

  const groundGlow = new THREE.Mesh(
    new THREE.PlaneGeometry(3.2, 3.2),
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

  // Outer crystal aura sprite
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

  // Volumetric vertical sky light pillar (ignites on explosion/levitation)
  const beamGeo = new THREE.CylinderGeometry(1.15, 0.42, 22, 20, 1, true);
  beamGeo.translate(0, 11, 0);
  const beamMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uIntensity: { value: 0.0 },
      uColor: { value: new THREE.Color(0x5ef0ff) },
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
        float fadeY = pow(1.0 - vUv.y, 1.7) * smoothstep(0.0, 0.08, vUv.y);
        float alpha = fadeY * uIntensity * 0.42;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
  });
  const beamMesh = new THREE.Mesh(beamGeo, beamMat);
  beamMesh.visible = !isGrey;
  group.add(beamMesh);

  // Expanding 3D Shockwave Ring
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0x9cf7ff,
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const shockRing = new THREE.Mesh(new THREE.TorusGeometry(1.0, 0.06, 10, 48), ringMat);
  shockRing.rotation.x = Math.PI / 2;
  shockRing.position.y = 0.55;
  shockRing.visible = !isGrey;
  group.add(shockRing);

  // 3D Floating Sparkle Particles
  const rand = seededRandom(9901);
  const pCount = 64;
  const pData = [];
  const pPositions = new Float32Array(pCount * 3);
  const pColors = new Float32Array(pCount * 3);
  const cCyan = new THREE.Color(0x7af5ff);
  const cGold = new THREE.Color(0xffe173);
  for (let i = 0; i < pCount; i++) {
    const col = i % 3 === 0 ? cGold : cCyan;
    pColors[i * 3] = col.r;
    pColors[i * 3 + 1] = col.g;
    pColors[i * 3 + 2] = col.b;
    pData.push({
      angle: rand() * Math.PI * 2,
      radius: 0.45 + rand() * 1.65,
      speed: 0.45 + rand() * 0.85,
      phase: rand() * 6.28,
      heightMax: 2.2 + rand() * 5.2,
    });
  }
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPositions, 3));
  pGeo.setAttribute('color', new THREE.BufferAttribute(pColors, 3));
  const particles = new THREE.Points(
    pGeo,
    new THREE.PointsMaterial({
      size: 0.36,
      map: glowTex,
      vertexColors: true,
      transparent: true,
      opacity: isGrey ? 0.0 : 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      alphaTest: 0.01,
    })
  );
  group.add(particles);

  return {
    group,
    pointLight,
    update(t, { levitate = 0, power = 0.25, shockProgress = 0 }) {
      const hoverY = 0.62 + levitate * 2.15 + Math.sin(t * 2.8) * (0.06 + levitate * 0.08);
      crystalHolder.position.y = hoverY;
      crystalMesh.rotation.y = t * (0.85 + power * 1.4);
      crystalMesh.rotation.z = Math.sin(t * 1.8) * 0.08;
      const sc = 1.0 + power * 0.22;
      crystalMesh.scale.setScalar(sc);

      // Orbiting satellite shards
      for (let i = 0; i < shards.length; i++) {
        const ang = t * (1.8 + power * 1.5) + i * Math.PI;
        const rad = 0.58 + levitate * 0.45;
        shards[i].position.set(
          Math.cos(ang) * rad,
          Math.sin(t * 3.1 + i * 2.0) * 0.22,
          Math.sin(ang) * rad
        );
        shards[i].rotation.y = -ang * 1.5;
        shards[i].scale.setScalar(0.55 + power * 0.5);
      }

      pointLight.position.y = hoverY + 0.25;
      if (!isGrey) {
        const pulse = 1.0 + Math.sin(t * 5.5) * 0.12;
        crystalMat.emissiveIntensity = (0.95 + power * 2.8) * pulse;
        pointLight.intensity = (4.2 + power * 34.0) * pulse;
        auraSprite.scale.setScalar(2.0 + power * 4.2);
        auraSprite.material.opacity = clamp(0.38 + power * 0.55, 0, 0.95);
        groundGlow.scale.setScalar(0.95 + power * 1.55);
        groundGlow.material.opacity = clamp(0.5 + power * 0.45, 0, 0.95);

        // Light beam ignites as power/levitation rises
        beamMat.uniforms.uIntensity.value = clamp(levitate * 1.15 + Math.max(0, power - 0.55) * 1.2, 0, 1.35);

        // Shockwave ring
        if (shockProgress > 0 && shockProgress < 1) {
          shockRing.visible = true;
          const rScale = 0.5 + shockProgress * 12.5;
          shockRing.scale.set(rScale, rScale, 1);
          ringMat.opacity = (1.0 - shockProgress) * (1.0 - shockProgress) * 0.92;
        } else {
          shockRing.visible = false;
        }

        // Update 3D particles
        const pos = pGeo.attributes.position.array;
        const spread = 0.65 + power * 1.35;
        for (let i = 0; i < pCount; i++) {
          const pd = pData[i];
          const life = (t * pd.speed * 0.28 + pd.phase) % 1.0;
          const ang = pd.angle + t * (0.55 + power * 0.6);
          const rad = pd.radius * spread * (0.6 + 0.4 * Math.sin(life * Math.PI));
          pos[i * 3] = Math.cos(ang) * rad;
          pos[i * 3 + 1] = 0.25 + life * (pd.heightMax * (0.45 + levitate * 0.85));
          pos[i * 3 + 2] = Math.sin(ang) * rad;
        }
        pGeo.attributes.position.needsUpdate = true;
        particles.material.opacity = clamp(0.45 + power * 0.55, 0, 1);
      }
    },
  };
}

// ---------------------------------------------------------------------------
// Story Choreography Evaluator: "CAHAYA DI LEMBAH" driven by locked VO timing
// ---------------------------------------------------------------------------
export function evaluateStoryAt(t, timeline, stickmanA, stickmanB, crystalSys, envSys, camera) {
  const L = timeline.landmarks;
  const dur = timeline.duration;

  const tDiscStart = L.discovery_start; // ~2.0
  const tDiscEnd = L.discovery_end;     // ~6.0
  const tFriendStart = L.friend_start;  // ~6.45
  const tFriendEnd = L.friend_end;      // ~10.45
  const tTouchStart = L.touch_start;    // ~10.9
  const tTouch = L.touch_time;          // ~11.25
  const tExplode = L.explode_time;      // ~12.6
  const tLevitate = L.levitate_time;    // ~15.0

  // --- Crystal power, shockwave & levitation ---
  const preCharge = smoothstep(tTouch - 0.2, tExplode, t) * 0.35;
  const explodeSpike =
    smoothstep(tExplode - 0.12, tExplode + 0.18, t) *
    (1.0 - 0.35 * smoothstep(tExplode + 0.4, tLevitate + 1.0, t));
  const power = 0.18 + preCharge + explodeSpike * 0.88;
  const levitate = smootherstep(tExplode + 0.15, tLevitate + 2.2, t);
  const shockProgress = clamp((t - tExplode) / 1.55, 0, 1);

  crystalSys.update(t, { levitate, power, shockProgress });
  envSys.update(t);

  // Cyan glow bounce on stickmen faces
  const cyanGlow = clamp(0.22 + power * 0.72, 0, 0.95);

  // --- Stickman A (Red Beanie + Yellow Scarf) Choreography ---
  let ax, az, aYaw, aPose, aWalk = 0, aExpr = 'neutral', aLookX = 0, aLookY = 0, aHeadPitch = 0, aHeadYaw = 0;

  if (t < tDiscStart + 1.5) {
    // Walks in along left valley path toward crystal
    const u = smootherstep(0.0, tDiscStart + 1.5, t);
    ax = lerp(-4.3, -1.65, u);
    az = lerp(1.6, 0.35, u);
    aYaw = Math.atan2(0 - ax, 0 - az) - 0.15;
    aPose = u < 0.97 ? 'walk' : 'idle';
    aWalk = t * 6.8;
    aExpr = u > 0.65 ? 'curious' : 'neutral';
    aLookX = 0.4;
    aLookY = -0.2;
  } else if (t < tFriendStart) {
    // Stops in surprise at glowing crystal!
    ax = -1.65;
    az = 0.35;
    aYaw = 1.25;
    aPose = t < tDiscEnd - 0.6 ? 'surprised' : 'point_curious';
    aExpr = t < tDiscEnd - 0.6 ? 'surprised' : 'curious';
    aLookX = 0.35;
    aLookY = -0.25;
  } else if (t < tFriendStart + 2.1) {
    // Turns back and waves excitedly to call friend!
    const turnU = smoothstep(tFriendStart, tFriendStart + 0.5, t);
    ax = -1.65;
    az = 0.35;
    aYaw = lerp(1.25, 2.35, turnU);
    aPose = 'wave';
    aExpr = 'speaking';
    aLookX = 0.1;
    aLookY = 0.05;
  } else if (t < tTouchStart) {
    // Turns back toward crystal & friend, pointing excitedly
    const turnU = smoothstep(tFriendStart + 2.1, tFriendStart + 2.7, t);
    ax = lerp(-1.65, -1.35, turnU);
    az = lerp(0.35, 0.18, turnU);
    aYaw = lerp(2.35, 1.35, turnU);
    aPose = 'point_curious';
    aExpr = 'speaking';
    aLookX = 0.25;
    aLookY = -0.2;
  } else if (t < tExplode) {
    // Steps slightly closer and reaches gently to touch crystal!
    const u = smootherstep(tTouchStart, tTouch + 0.5, t);
    ax = lerp(-1.35, -1.05, u);
    az = lerp(0.18, 0.10, u);
    aYaw = 1.48;
    aPose = 'reach_touch';
    aExpr = 'curious';
    aLookX = 0.15;
    aLookY = -0.15;
  } else if (t < tLevitate - 0.15) {
    // Recoils backward in awe as blue shockwave explodes!
    const u = smootherstep(tExplode, tExplode + 0.65, t);
    ax = lerp(-1.05, -2.05, u);
    az = lerp(0.10, 0.45, u);
    aYaw = 1.22;
    aPose = 'recoil';
    aExpr = 'surprised';
    aLookX = 0.2;
    aLookY = 0.25;
    aHeadPitch = -0.18;
  } else {
    // Looks up in wonder as crystal levitates high!
    ax = -2.05;
    az = 0.45;
    aYaw = 1.15;
    aPose = 'amazed';
    aExpr = 'amazed';
    aLookX = 0.15;
    aLookY = 0.65;
    aHeadPitch = -0.38 * smoothstep(tLevitate - 0.1, tLevitate + 1.2, t);
  }

  stickmanA.setPose({
    x: ax,
    z: az,
    facingYaw: aYaw,
    pose: aPose,
    t,
    walkPhase: aWalk,
    expression: aExpr,
    lookX: aLookX,
    lookY: aLookY,
    headPitch: aHeadPitch,
    headYaw: aHeadYaw,
    cyanGlow,
    showBadge: false,
  });

  // --- Stickman B (Blue Cap + Cobalt Tunic) Choreography ---
  let bx, bz, bYaw, bPose, bWalk = 0, bExpr = 'neutral', bLookX = 0, bLookY = 0, bHeadPitch = 0, bBadge = false;

  if (t < tFriendStart - 0.4) {
    // Far up the valley trail walking leisurely before being called
    bx = 1.6;
    bz = -9.5;
    bYaw = 0.1;
    bPose = 'idle';
    bExpr = 'neutral';
  } else if (t < tFriendEnd - 0.4) {
    // Jogs forward down the 3D valley path (grows dramatically in perspective!)
    const u = smootherstep(tFriendStart - 0.2, tFriendEnd - 0.45, t);
    bx = lerp(1.65, 1.55, u) + Math.sin(u * Math.PI) * 0.4;
    bz = lerp(-9.2, 0.25, u);
    bYaw = lerp(0.05, -1.25, smoothstep(0.7, 1.0, u));
    bPose = u < 0.96 ? 'jog' : 'idle';
    bWalk = t * 9.8;
    bExpr = u > 0.72 ? 'curious' : 'neutral';
    bBadge = u > 0.55;
    bLookX = -0.25;
    bLookY = -0.15;
  } else if (t < tExplode) {
    // Inspecting crystal curiously beside Stickman A
    bx = 1.55;
    bz = 0.25;
    bYaw = -1.32;
    bPose = 'point_curious';
    bExpr = t > tTouch ? 'surprised' : 'curious';
    bBadge = t < tTouch;
    bLookX = -0.25;
    bLookY = -0.2;
  } else if (t < tLevitate - 0.15) {
    // Recoils backward from explosion
    const u = smootherstep(tExplode, tExplode + 0.65, t);
    bx = lerp(1.55, 2.15, u);
    bz = lerp(0.25, 0.55, u);
    bYaw = -1.18;
    bPose = 'recoil';
    bExpr = 'surprised';
    bLookX = -0.2;
    bLookY = 0.25;
    bHeadPitch = -0.18;
  } else {
    // Amazed looking up at levitating crystal
    bx = 2.15;
    bz = 0.55;
    bYaw = -1.12;
    bPose = 'amazed';
    bExpr = 'amazed';
    bLookX = -0.15;
    bLookY = 0.65;
    bHeadPitch = -0.38 * smoothstep(tLevitate - 0.1, tLevitate + 1.2, t);
  }

  stickmanB.setPose({
    x: bx,
    z: bz,
    facingYaw: bYaw,
    pose: bPose,
    t,
    walkPhase: bWalk,
    expression: bExpr,
    lookX: bLookX,
    lookY: bLookY,
    headPitch: bHeadPitch,
    cyanGlow,
    showBadge: bBadge,
  });

  // -------------------------------------------------------------------------
  // True 3D Camera Orbit + Dolly + Crane Choreography (9:16 portrait-safe FOV)
  // -------------------------------------------------------------------------
  const keys = [
    // [time, orbitAngle(rad), radius, camHeight, targetX, targetY, targetZ, fov]
    [0.0,              -0.20, 14.8, 5.4,  -0.2, 1.55, -0.5, 57], // Establishing wide crane above valley
    [tDiscStart,       -0.06, 12.2, 4.1,  -0.3, 1.35, -0.2, 56], // Smooth push-in as title fades
    [tDiscEnd,          0.28,  9.8, 3.1,  -0.5, 1.20,  0.0, 55], // Dolly-in + orbit left on discovery
    [tFriendStart+1.8, -0.22, 11.0, 3.5,   0.0, 1.25, -0.8, 56], // Sweeping 3D orbit revealing path & friend!
    [tTouchStart,      -0.46,  9.8, 3.15,  0.0, 1.20,  0.0, 55], // Orbit right around both stickmen
    [tExplode - 0.1,    0.08,  8.4, 2.55, -0.1, 1.15,  0.0, 54], // Dramatic low-angle dolly on touch!
    [tExplode + 0.9,    0.20, 10.2, 3.05,  0.0, 1.55,  0.0, 56], // Dynamic pull-back on crystal blast
    [tLevitate + 0.8,   0.38, 12.4, 3.85,  0.0, 2.05, -0.2, 58], // Rising crane + orbit reveal
    [dur,               0.54, 14.0, 4.65,  0.0, 2.35, -0.4, 59], // Grand wide 3D orbital payoff!
  ];

  let k0 = keys[0];
  let k1 = keys[keys.length - 1];
  for (let i = 0; i < keys.length - 1; i++) {
    if (t >= keys[i][0] && t <= keys[i + 1][0]) {
      k0 = keys[i];
      k1 = keys[i + 1];
      break;
    }
  }
  const segT = smootherstep(k0[0], k1[0], t);
  const angle = lerp(k0[1], k1[1], segT);
  const radius = lerp(k0[2], k1[2], segT);
  const camY = lerp(k0[3], k1[3], segT);
  const tx = lerp(k0[4], k1[4], segT);
  const ty = lerp(k0[5], k1[5], segT);
  const tz = lerp(k0[6], k1[6], segT);
  const fov = lerp(k0[7], k1[7], segT);

  // Punchy camera micro-shake right on crystal explosion
  let shakeX = 0, shakeY = 0;
  if (t >= tExplode && t < tExplode + 0.75) {
    const decay = 1.0 - (t - tExplode) / 0.75;
    shakeX = Math.sin(t * 58.0) * 0.15 * decay * decay;
    shakeY = Math.cos(t * 71.0) * 0.12 * decay * decay;
  }

  const camX = tx + Math.sin(angle) * radius + shakeX;
  const camZ = tz + Math.cos(angle) * radius;
  const minSafeCamY = getTerrainHeight(camX, camZ) + 2.05;

  camera.fov = fov;
  camera.updateProjectionMatrix();
  camera.position.set(camX, Math.max(camY, minSafeCamY) + shakeY, camZ);
  camera.lookAt(tx, ty, tz);

  // Gently bias stickman heads slightly toward camera readability when facing sideways
  const camDirA = Math.atan2(camera.position.x - ax, camera.position.z - az);
  const relA = Math.atan2(Math.sin(camDirA - aYaw), Math.cos(camDirA - aYaw));
  stickmanA.headGroup.rotation.y = clamp(relA * 0.45, -0.62, 0.62);

  const camDirB = Math.atan2(camera.position.x - bx, camera.position.z - bz);
  const relB = Math.atan2(Math.sin(camDirB - bYaw), Math.cos(camDirB - bYaw));
  stickmanB.headGroup.rotation.y = clamp(relB * 0.45, -0.62, 0.62);
}

/**
 * Krakatau 1883 Historical Mode for Stickman 2D-in-3D Engine (built on bcbb8eb quality baseline)
 *
 * Preserves all bcbb8eb quality guarantees:
 * - Shared 120x144 vertex height grid (KRAKATAU_HEIGHT_GRID) + bilinear getKrakatauTerrainHeight(x, z)
 * - World-space foot-capsule ground-contact clamping every frame via Stickman3D.applyState({ getHeightFn })
 * - 2048x2048 PCFSoftShadowMap with light-space texel snapping (zero shadow swimming)
 * - Native 1080x1920 glScale 1.0 rendering + smooth low-frequency atmosphere (zero strobing/flicker)
 *
 * 13 Historical Beats (Raka & Bima as respectful highland coastal witnesses; ZERO victims depicted):
 * asap_awal -> ancaman -> ledakan -> energi -> dentuman -> tsunami -> pesisir ->
 * korban -> abu_global -> gelombang_kejut -> senja_merah -> anak_krakatau -> penutup
 */

import * as THREE from '/node_modules/three/build/three.module.js';
import {
  clamp,
  lerp,
  lerpAngle,
  smoothstep,
  smootherstep,
  easeOutCubic,
  sampleSplineKeys,
  seededRandom,
  blendPose,
  makeIdlePose,
  makeWalkPose,
  makeRunPose,
  makeSurprisedPose,
  makePointPose,
  makeWindBracePose,
  makeCoverEarsPose,
  makeSolemnBowPose,
} from '/stickman3d.js';

// ---------------------------------------------------------------------------
// 1. Coastal Highland Terrain Heightmap (120x144 Shared Grid + Bilinear)
// ---------------------------------------------------------------------------
export const KRAKATAU_TERRAIN_WIDTH = 80;
export const KRAKATAU_TERRAIN_DEPTH = 96;
export const KRAKATAU_SEG_X = 120;
export const KRAKATAU_SEG_Z = 144;

function getKrakatauTerrainHeightAnalytic(x, z) {
  // Sea basin for z < -9.5; low sandy coastal plain for z in [-9.5, -2.5];
  // rising coastal bluff & highland witness overlook for z > -2.5 (smooth climb to +z for tsunami retreat!)
  const seaFloor = -2.4 * (1.0 - smoothstep(-14.0, -7.8, z));
  const beachShelf = 0.32 * smoothstep(-9.2, -5.8, z);
  const bluffRise = 1.85 * smoothstep(-2.8, 1.4, z);
  // Smooth uphill highland slope for z in [1.4, 14.0] so retreat climb is unmistakably uphill
  const uphillSlope = 2.65 * smoothstep(1.2, 11.5, z);

  // Subtle coastal headland framing on far left/right flanks (kept clear in center corridor |x| < 4.5)
  const sideMask = smoothstep(5.2, 16.0, Math.abs(x)) * smoothstep(-6.5, 2.0, z);
  const sideHills = sideMask * (2.4 + Math.sin(x * 0.22 + z * 0.14) * 0.65);

  // Gentle organic coastal undulation damped along the witness overlook & retreat path
  const pathClear = smoothstep(2.4, 6.2, Math.abs(x));
  const undul =
    (Math.sin(x * 0.21 + z * 0.17) * 0.18 + Math.cos(x * 0.14 - z * 0.19) * 0.16) *
    smoothstep(-6.0, 0.5, z) *
    (0.25 + 0.75 * pathClear);

  return seaFloor + beachShelf + bluffRise + uphillSlope + sideHills + undul;
}

const K_GRID_COLS = KRAKATAU_SEG_X + 1;
const K_GRID_ROWS = KRAKATAU_SEG_Z + 1;
export const KRAKATAU_HEIGHT_GRID = new Float32Array(K_GRID_COLS * K_GRID_ROWS);
{
  const halfW = KRAKATAU_TERRAIN_WIDTH * 0.5;
  const halfD = KRAKATAU_TERRAIN_DEPTH * 0.5;
  const stepX = KRAKATAU_TERRAIN_WIDTH / KRAKATAU_SEG_X;
  const stepZ = KRAKATAU_TERRAIN_DEPTH / KRAKATAU_SEG_Z;
  for (let iz = 0; iz <= KRAKATAU_SEG_Z; iz++) {
    const z = -halfD + iz * stepZ;
    const rowOff = iz * K_GRID_COLS;
    for (let ix = 0; ix <= KRAKATAU_SEG_X; ix++) {
      const x = -halfW + ix * stepX;
      KRAKATAU_HEIGHT_GRID[rowOff + ix] = getKrakatauTerrainHeightAnalytic(x, z);
    }
  }
}

/**
 * Exact bilinear interpolation over KRAKATAU_HEIGHT_GRID matching the terrain PlaneGeometry mesh.
 */
export function getKrakatauTerrainHeight(x, z) {
  const halfW = KRAKATAU_TERRAIN_WIDTH * 0.5;
  const halfD = KRAKATAU_TERRAIN_DEPTH * 0.5;
  const gx = ((x + halfW) / KRAKATAU_TERRAIN_WIDTH) * KRAKATAU_SEG_X;
  const gz = ((z + halfD) / KRAKATAU_TERRAIN_DEPTH) * KRAKATAU_SEG_Z;

  if (gx < 0 || gx > KRAKATAU_SEG_X || gz < 0 || gz > KRAKATAU_SEG_Z) {
    return getKrakatauTerrainHeightAnalytic(x, z);
  }

  const ix0 = Math.min(KRAKATAU_SEG_X - 1, Math.floor(gx));
  const iz0 = Math.min(KRAKATAU_SEG_Z - 1, Math.floor(gz));
  const fx = gx - ix0;
  const fz = gz - iz0;

  const row0 = iz0 * K_GRID_COLS;
  const row1 = (iz0 + 1) * K_GRID_COLS;
  const h00 = KRAKATAU_HEIGHT_GRID[row0 + ix0];
  const h10 = KRAKATAU_HEIGHT_GRID[row0 + ix0 + 1];
  const h01 = KRAKATAU_HEIGHT_GRID[row1 + ix0];
  const h11 = KRAKATAU_HEIGHT_GRID[row1 + ix0 + 1];

  const h0 = h00 + (h10 - h00) * fx;
  const h1 = h01 + (h11 - h01) * fx;
  return h0 + (h1 - h0) * fz;
}

// ---------------------------------------------------------------------------
// 2. Procedural Helpers (Soft Glow Sprite + Stylized Earth Equirectangular Map)
// ---------------------------------------------------------------------------
function makeRadialGlowTex(innerRgba, midRgba, outerRgba, size = 128) {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const h = size / 2;
  const g = ctx.createRadialGradient(h, h, size * 0.04, h, h, h * 0.96);
  g.addColorStop(0.0, innerRgba);
  g.addColorStop(0.45, midRgba);
  g.addColorStop(1.0, outerRgba);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeEarthMapTexture(isGrey) {
  const w = 1024;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');

  // Ocean base
  const oceanGrad = ctx.createLinearGradient(0, 0, 0, h);
  if (isGrey) {
    oceanGrad.addColorStop(0, '#9ba3b0');
    oceanGrad.addColorStop(0.5, '#868f9e');
    oceanGrad.addColorStop(1, '#9ba3b0');
  } else {
    oceanGrad.addColorStop(0, '#2a5678');
    oceanGrad.addColorStop(0.5, '#193e61');
    oceanGrad.addColorStop(1, '#254a6b');
  }
  ctx.fillStyle = oceanGrad;
  ctx.fillRect(0, 0, w, h);

  // Subtle lat/lon graticule lines for crisp documentary feel
  ctx.strokeStyle = isGrey ? 'rgba(255,255,255,0.14)' : 'rgba(130, 200, 240, 0.14)';
  ctx.lineWidth = 2;
  for (let i = 1; i < 6; i++) {
    const y = (h / 6) * i;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }
  for (let i = 0; i < 12; i++) {
    const x = (w / 12) * i;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }

  // Stylized continent silhouettes (lon -180..180 -> x 0..w, lat 90..-90 -> y 0..h)
  const proj = (lon, lat) => [((lon + 180) / 360) * w, ((90 - lat) / 180) * h];
  const drawPoly = (pts, fill) => {
    ctx.beginPath();
    pts.forEach(([lon, lat], idx) => {
      const [px, py] = proj(lon, lat);
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = isGrey ? '#646b76' : '#1b2c25';
    ctx.stroke();
  };

  const land = isGrey ? '#c5cbd4' : '#588c60';
  const landWarm = isGrey ? '#bcc3cd' : '#6c9c64';

  // Eurasia
  drawPoly(
    [
      [-10, 36], [5, 44], [26, 40], [42, 42], [60, 26], [76, 8], [92, 22], [102, 4],
      [112, 22], [124, 38], [142, 46], [164, 62], [140, 72], [80, 74], [30, 70], [8, 60], [-8, 50],
    ],
    land
  );
  // Africa
  drawPoly(
    [[-16, 15], [-6, 35], [12, 34], [32, 31], [48, 12], [40, -14], [28, -33], [16, -33], [10, -4], [-10, 4]],
    landWarm
  );
  // Indonesia archipelago (Sumatra, Java, Kalimantan, Sulawesi, Papua)
  drawPoly([[95, 5], [105, -6], [103, -6], [95, 2]], landWarm); // Sumatra
  drawPoly([[105.5, -6.2], [114.5, -8.2], [114, -7.0], [106, -5.8]], landWarm); // Java
  drawPoly([[109, 2], [118, 4], [117, -3], [110, -3]], land); // Kalimantan
  drawPoly([[131, -2], [146, -8], [142, -5], [133, -1]], land); // Papua
  // Australia
  drawPoly([[114, -22], [130, -12], [144, -14], [153, -28], [146, -38], [130, -33], [115, -34]], landWarm);
  // North America
  drawPoly(
    [[-162, 65], [-130, 70], [-78, 62], [-64, 45], [-82, 26], [-97, 16], [-115, 28], [-126, 48], [-152, 58]],
    land
  );
  // South America
  drawPoly([[-80, 9], [-60, 8], [-35, -6], [-42, -23], [-56, -38], [-68, -54], [-74, -40], [-80, -6]], landWarm);

  // Highlight Krakatau epicenter (105.42°E, 6.10°S)
  if (!isGrey) {
    const [kx, ky] = proj(105.42, -6.1);
    const kg = ctx.createRadialGradient(kx, ky, 2, kx, ky, 22);
    kg.addColorStop(0, 'rgba(255, 95, 45, 1.0)');
    kg.addColorStop(0.5, 'rgba(255, 120, 50, 0.55)');
    kg.addColorStop(1, 'rgba(255, 120, 50, 0.0)');
    ctx.fillStyle = kg;
    ctx.beginPath();
    ctx.arc(kx, ky, 22, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#fff2d0';
    ctx.beginPath();
    ctx.arc(kx, ky, 5, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

// ---------------------------------------------------------------------------
// 3. Krakatau 3D Environment Builder
// ---------------------------------------------------------------------------
export function buildKrakatauEnvironment(scene, mode = 'final') {
  const isGrey = mode === 'grey';
  const rand = seededRandom(18830827);

  scene.fog = new THREE.FogExp2(isGrey ? 0xc4cad4 : 0x5d82a3, isGrey ? 0.011 : 0.0085);
  scene.background = new THREE.Color(isGrey ? 0xc8ced8 : 0x2b5582);

  // --- Dynamic Sky Gradient Dome (smooth color uniforms, zero flickering!) ---
  const skyGeo = new THREE.SphereGeometry(140, 32, 20);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      topColor: { value: new THREE.Color(isGrey ? 0xaab2bf : 0x265b94) },
      midColor: { value: new THREE.Color(isGrey ? 0xc6ccd6 : 0x6ea9cf) },
      horizonColor: { value: new THREE.Color(isGrey ? 0xd9dde4 : 0xf2d2a0) },
      bottomColor: { value: new THREE.Color(isGrey ? 0xb8bec8 : 0x224663) },
      uFlash: { value: 0.0 },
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
      uniform float uFlash;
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
        col += vec3(1.0, 0.56, 0.24) * uFlash * (1.0 - smoothstep(0.0, 0.75, abs(h)));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  scene.add(skyDome);

  // Soft sun / sunset disc on horizon (accentuates senja_merah & asap_awal)
  const sunHaloTex = makeRadialGlowTex(
    'rgba(255, 240, 195, 0.92)',
    'rgba(255, 130, 75, 0.36)',
    'rgba(255, 90, 50, 0.0)',
    256
  );
  const sunSprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: sunHaloTex,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
      opacity: isGrey ? 0.0 : 0.45,
    })
  );
  sunSprite.position.set(16, 16, -88);
  sunSprite.scale.set(34, 34, 1);
  scene.add(sunSprite);

  // --- Lighting + 2048x2048 Texel-Snapped Shadow Map (identical to bcbb8eb!) ---
  const hemiLight = new THREE.HemisphereLight(
    isGrey ? 0xffffff : 0xbdd6f5,
    isGrey ? 0x828996 : 0x4b5563,
    isGrey ? 1.04 : 1.28
  );
  scene.add(hemiLight);

  const dirLight = new THREE.DirectionalLight(
    isGrey ? 0xfffdf8 : 0xffe4bc,
    isGrey ? 1.32 : 1.82
  );
  const shadowMapSize = 2048;
  const shadowHalfExtent = 14.5;
  const shadowTexelSize = (shadowHalfExtent * 2) / shadowMapSize;
  const lightOffset = new THREE.Vector3(14, 21, 10);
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
  dirLight.shadow.camera.far = 58;
  dirLight.shadow.camera.left = -shadowHalfExtent;
  dirLight.shadow.camera.right = shadowHalfExtent;
  dirLight.shadow.camera.top = shadowHalfExtent;
  dirLight.shadow.camera.bottom = -shadowHalfExtent;
  dirLight.shadow.bias = -0.0008;
  dirLight.shadow.normalBias = 0.09;
  scene.add(dirLight);
  scene.add(dirLight.target);

  const fillLight = new THREE.DirectionalLight(
    isGrey ? 0xdbe2f0 : 0x9ac2f0,
    isGrey ? 0.42 : 0.65
  );
  fillLight.position.set(-10, 9, -8);
  scene.add(fillLight);

  // Fiery eruption point light near volcano
  const eruptionLight = new THREE.PointLight(0xff7226, 0.0, 120, 1.3);
  eruptionLight.position.set(0, 11, -36);
  scene.add(eruptionLight);

  // Warm memorial lantern point light near shore
  const memorialLight = new THREE.PointLight(0xffb854, 0.0, 28, 1.4);
  memorialLight.position.set(0, 1.8, -8.0);
  scene.add(memorialLight);

  // --- Coastal Highland Terrain Mesh (120x144 shared grid) ---
  const terrainGeo = new THREE.PlaneGeometry(
    KRAKATAU_TERRAIN_WIDTH,
    KRAKATAU_TERRAIN_DEPTH,
    KRAKATAU_SEG_X,
    KRAKATAU_SEG_Z
  );
  terrainGeo.rotateX(-Math.PI / 2);
  const posAttr = terrainGeo.attributes.position;
  const colors = new Float32Array(posAttr.count * 3);
  const cSeabed = new THREE.Color(isGrey ? 0x868e9c : 0x234559);
  const cSand = new THREE.Color(isGrey ? 0xc0c6d0 : 0xd9be90);
  const cPath = new THREE.Color(isGrey ? 0xb4bac5 : 0xc5a87d);
  const cGrass = new THREE.Color(isGrey ? 0x9ca4b0 : 0x4b8054);
  const cCliff = new THREE.Color(isGrey ? 0x8a92a0 : 0x5c646d);
  const tmpCol = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    const y = getKrakatauTerrainHeight(x, z);
    posAttr.setY(i, y);

    const beachBlend = smoothstep(-0.3, 0.25, y);
    const grassBlend = smoothstep(0.75, 1.75, y);
    const pathBlend = (1.0 - smoothstep(1.3, 3.0, Math.abs(x))) * smoothstep(0.6, 2.0, z);
    const cliffBlend = smoothstep(5.0, 12.0, Math.abs(x)) * smoothstep(2.6, 5.2, y);

    tmpCol.copy(cSeabed).lerp(cSand, beachBlend);
    tmpCol.lerp(cGrass, grassBlend);
    tmpCol.lerp(cPath, pathBlend * 0.72);
    tmpCol.lerp(cCliff, cliffBlend * 0.68);

    const n = (Math.sin(x * 1.1 + z * 1.3) * 0.5 + 0.5) * 0.05 - 0.025;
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

  // --- Sunda Strait 3D Ocean Surface ---
  const oceanMat = new THREE.MeshStandardMaterial({
    color: isGrey ? 0x8f98a8 : 0x1c5d80,
    emissive: isGrey ? 0x000000 : 0x082032,
    emissiveIntensity: isGrey ? 0 : 0.35,
    roughness: 0.28,
    metalness: 0.14,
    flatShading: true,
  });
  const oceanGeo = new THREE.PlaneGeometry(240, 130, 56, 36);
  oceanGeo.rotateX(-Math.PI / 2);
  const oceanBaseY = new Float32Array(oceanGeo.attributes.position.count);
  const oceanMesh = new THREE.Mesh(oceanGeo, oceanMat);
  oceanMesh.position.set(0, 0.0, -56);
  oceanMesh.receiveShadow = true;
  scene.add(oceanMesh);

  // Subtle shoreline foam band
  const foamMat = new THREE.MeshBasicMaterial({
    color: isGrey ? 0xdde2ea : 0xe4f5ff,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
  });
  const shoreFoam = new THREE.Mesh(new THREE.PlaneGeometry(74, 0.65), foamMat);
  shoreFoam.rotation.x = -Math.PI / 2;
  shoreFoam.position.set(0, 0.06, -8.4);
  scene.add(shoreFoam);

  // --- Krakatau Island (1883 Multi-Cone Volcano) at (0, 0, -40) ---
  const volcanoGroup = new THREE.Group();
  volcanoGroup.position.set(0, 0, -40);
  scene.add(volcanoGroup);

  const basaltMat = new THREE.MeshStandardMaterial({
    color: isGrey ? 0x8b92a0 : 0x3b3f4a,
    roughness: 0.92,
    flatShading: true,
  });
  const volcanoGreenMat = new THREE.MeshStandardMaterial({
    color: isGrey ? 0x9ca4b0 : 0x3b634b,
    roughness: 0.88,
    flatShading: true,
  });
  const lavaMat = new THREE.MeshBasicMaterial({
    color: isGrey ? 0xd0d5de : 0xff6220,
    transparent: true,
    opacity: 0.0,
  });

  // Surviving caldera remnant rim (Rakata south-east flank)
  const remnantBase = new THREE.Mesh(new THREE.ConeGeometry(9.5, 6.2, 9), volcanoGreenMat);
  remnantBase.position.set(5.4, 2.4, 1.8);
  remnantBase.scale.set(1.15, 0.85, 0.95);
  volcanoGroup.add(remnantBase);

  const remnantWest = new THREE.Mesh(new THREE.ConeGeometry(6.8, 3.8, 8), basaltMat);
  remnantWest.position.set(-7.2, 1.3, 2.2);
  volcanoGroup.add(remnantWest);

  // Upper 2/3 of Krakatau (Perboewatan + Danan) that collapses into the sea during eruption/tsunami
  const upperConeGroup = new THREE.Group();
  volcanoGroup.add(upperConeGroup);

  const mainCone = new THREE.Mesh(new THREE.ConeGeometry(10.8, 13.8, 10), basaltMat);
  mainCone.position.set(-0.4, 6.4, -0.4);
  upperConeGroup.add(mainCone);

  const lowerApron = new THREE.Mesh(new THREE.ConeGeometry(13.2, 5.6, 10), volcanoGreenMat);
  lowerApron.position.set(-0.4, 2.3, -0.4);
  upperConeGroup.add(lowerApron);

  const subPeak = new THREE.Mesh(new THREE.ConeGeometry(7.0, 9.6, 8), basaltMat);
  subPeak.position.set(-4.6, 4.3, 0.8);
  upperConeGroup.add(subPeak);

  // Glowing summit vent / eruption flash core (compact core + radial blastHalo sprite)
  const craterGlow = new THREE.Mesh(new THREE.SphereGeometry(1.15, 16, 12), lavaMat);
  craterGlow.position.set(-0.4, 12.6, -0.4);
  volcanoGroup.add(craterGlow);

  const blastHaloTex = makeRadialGlowTex(
    'rgba(255, 245, 200, 1.0)',
    'rgba(255, 118, 35, 0.72)',
    'rgba(255, 60, 10, 0.0)',
    256
  );
  const blastHalo = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: blastHaloTex,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
      opacity: 0.0,
    })
  );
  blastHalo.position.set(-0.4, 13.4, -0.4);
  blastHalo.scale.set(22, 22, 1);
  volcanoGroup.add(blastHalo);

  // Layered 3D Volcanic Smoke & Plinian Ash Column (smooth stylized puffs)
  const smokeGroup = new THREE.Group();
  smokeGroup.position.set(-0.4, 12.4, -0.4);
  volcanoGroup.add(smokeGroup);

  const smokePuffs = [];
  const puffGeo = new THREE.DodecahedronGeometry(1.0, 1);
  for (let i = 0; i < 24; i++) {
    const pMat = new THREE.MeshStandardMaterial({
      color: isGrey ? 0xb4bcc8 : 0x5c606b,
      emissive: isGrey ? 0x000000 : 0x26120a,
      emissiveIntensity: 0.0,
      roughness: 0.96,
      flatShading: true,
      transparent: true,
      opacity: 0.85,
    });
    const m = new THREE.Mesh(puffGeo, pMat);
    smokeGroup.add(m);
    smokePuffs.push({
      mesh: m,
      mat: pMat,
      frac: i / 24,
      ang: rand() * Math.PI * 2,
      radial: 0.35 + rand() * 0.9,
      size: 1.0 + rand() * 0.85,
    });
  }

  // Volcanic Plinian anvil cap (appears at ledakan/energi/dentuman)
  const anvilMat = new THREE.MeshStandardMaterial({
    color: isGrey ? 0x9ea6b2 : 0x3a373f,
    emissive: isGrey ? 0x000000 : 0x7c2a0c,
    emissiveIntensity: 0.0,
    roughness: 0.95,
    flatShading: true,
    transparent: true,
    opacity: 0.0,
  });
  const anvilGroup = new THREE.Group();
  anvilGroup.position.set(0, 22, 0);
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    const rad = i === 0 ? 0 : 7.5;
    const m = new THREE.Mesh(puffGeo, anvilMat);
    m.position.set(Math.cos(a) * rad, (i % 2) * 1.4, Math.sin(a) * rad * 0.65);
    m.scale.set(6.5, 2.8, 5.5);
    anvilGroup.add(m);
  }
  smokeGroup.add(anvilGroup);

  // Expanding 3D Acoustic & Blast Shockwave Rings radiating from Krakatau
  const shockRings = [];
  for (let i = 0; i < 4; i++) {
    const rMat = new THREE.MeshBasicMaterial({
      color: i % 2 === 0 ? 0xffb36b : 0x9eeeff,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.0, 0.045, 10, 64), rMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(0, 6.8 + i * 0.8, -40);
    ring.visible = false;
    scene.add(ring);
    shockRings.push({ mesh: ring, mat: rMat, idx: i });
  }

  // --- Anak Krakatau (1927 Emerging Volcanic Cone inside Caldera) ---
  const anakGroup = new THREE.Group();
  anakGroup.position.set(-0.5, -7.5, -40);
  anakGroup.visible = false;
  scene.add(anakGroup);

  const anakMat = new THREE.MeshStandardMaterial({
    color: isGrey ? 0x78808e : 0x262830,
    roughness: 0.90,
    flatShading: true,
  });
  const anakCone = new THREE.Mesh(new THREE.ConeGeometry(6.4, 5.8, 10), anakMat);
  anakCone.position.y = 2.6;
  anakGroup.add(anakCone);

  const anakShoulder = new THREE.Mesh(new THREE.ConeGeometry(4.2, 3.2, 8), anakMat);
  anakShoulder.position.set(2.8, 1.2, 1.0);
  anakGroup.add(anakShoulder);

  // Thin glowing lava rim & vertical lava veins on Anak Krakatau
  const anakLavaMat = new THREE.MeshBasicMaterial({
    color: isGrey ? 0xd2d8e2 : 0xff6a24,
    transparent: true,
    opacity: 0.92,
  });
  const anakRim = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.16, 8, 20), anakLavaMat);
  anakRim.rotation.x = Math.PI / 2;
  anakRim.position.y = 5.15;
  anakGroup.add(anakRim);

  for (let i = 0; i < 3; i++) {
    const vein = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.2, 0.16), anakLavaMat);
    const a = -0.6 + i * 0.6;
    vein.position.set(Math.sin(a) * 1.45, 3.85, Math.cos(a) * 1.45);
    vein.rotation.z = -Math.sin(a) * 0.45;
    vein.rotation.x = Math.cos(a) * 0.45;
    anakGroup.add(vein);
  }

  const anakFoamRing = new THREE.Mesh(
    new THREE.RingGeometry(5.6, 7.6, 32),
    new THREE.MeshBasicMaterial({
      color: isGrey ? 0xdde2ea : 0xdcf4ff,
      transparent: true,
      opacity: 0.52,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  anakFoamRing.rotation.x = -Math.PI / 2;
  anakFoamRing.position.y = 0.09;
  anakGroup.add(anakFoamRing);

  const anakSteamPuffs = [];
  const anakSteamMat = new THREE.MeshStandardMaterial({
    color: isGrey ? 0xd0d6e0 : 0xdbe3ec,
    roughness: 0.95,
    flatShading: true,
    transparent: true,
    opacity: 0.55,
  });
  for (let i = 0; i < 6; i++) {
    const sp = new THREE.Mesh(puffGeo, anakSteamMat);
    anakGroup.add(sp);
    anakSteamPuffs.push({ mesh: sp, frac: i / 6 });
  }

  // --- Flock of Fleeing 3D Birds (beat: ancaman) ---
  const birdGroup = new THREE.Group();
  birdGroup.visible = false;
  scene.add(birdGroup);

  const birdMat = new THREE.MeshStandardMaterial({
    color: isGrey ? 0x626a78 : 0x1e222e,
    roughness: 0.7,
    side: THREE.DoubleSide,
  });
  const wingGeo = new THREE.BoxGeometry(0.45, 0.04, 0.18);
  wingGeo.translate(0.22, 0, 0);
  const birds = [];
  for (let i = 0; i < 14; i++) {
    const bg = new THREE.Group();
    const lw = new THREE.Mesh(wingGeo, birdMat);
    const rw = new THREE.Mesh(wingGeo, birdMat);
    rw.scale.x = -1;
    bg.add(lw);
    bg.add(rw);
    birdGroup.add(bg);
    birds.push({
      group: bg,
      lw,
      rw,
      baseX: (rand() - 0.5) * 16,
      baseY: 7.5 + rand() * 8.5,
      baseZ: -32 + rand() * 14,
      speedZ: 3.6 + rand() * 2.2,
      driftX: (rand() - 0.5) * 1.6,
      phase: rand() * 6.28,
      scale: 0.75 + rand() * 0.55,
    });
  }

  // --- Massive 3D Tsunami Wall ("Dinding Tsunami") ---
  const tsunamiGroup = new THREE.Group();
  tsunamiGroup.visible = false;
  scene.add(tsunamiGroup);

  const waveWidth = 96;
  const waveBodyGeo = new THREE.PlaneGeometry(waveWidth, 12.5, 40, 14);
  const wbPos = waveBodyGeo.attributes.position;
  for (let i = 0; i < wbPos.count; i++) {
    const wx = wbPos.getX(i);
    const wy = wbPos.getY(i) + 6.25; // 0 .. 12.5
    const hNorm = wy / 12.5;
    // Concave breaking face curling forward (+z) near the top crest!
    const curlZ = Math.pow(hNorm, 2.2) * 3.8 + Math.sin(wx * 0.16) * 0.55;
    const crestLift = Math.sin(wx * 0.11) * 0.65 * hNorm;
    wbPos.setY(i, wy + crestLift);
    wbPos.setZ(i, curlZ);
  }
  waveBodyGeo.computeVertexNormals();

  const waveBodyMat = new THREE.MeshStandardMaterial({
    color: isGrey ? 0x8e98a8 : 0x175a78,
    emissive: isGrey ? 0x000000 : 0x0c344a,
    roughness: 0.25,
    metalness: 0.12,
    flatShading: true,
    side: THREE.DoubleSide,
  });
  const waveMesh = new THREE.Mesh(waveBodyGeo, waveBodyMat);
  tsunamiGroup.add(waveMesh);

  // Sloping dark back of the tsunami surge wall
  const waveBack = new THREE.Mesh(
    new THREE.BoxGeometry(waveWidth, 9.2, 8.0),
    waveBodyMat
  );
  waveBack.position.set(0, 4.4, -3.9);
  tsunamiGroup.add(waveBack);

  // Bright frothy white curling foam crest & base surge foam
  const crestFoamMat = new THREE.MeshStandardMaterial({
    color: isGrey ? 0xdde3ec : 0xedf9ff,
    emissive: isGrey ? 0x000000 : 0x76b8d4,
    emissiveIntensity: 0.22,
    roughness: 0.75,
    flatShading: true,
  });
  const foamBillows = [];
  for (let i = 0; i < 24; i++) {
    const fx = lerp(-36, 36, i / 23);
    const crest = new THREE.Mesh(puffGeo, crestFoamMat);
    crest.position.set(fx, 12.3 + Math.sin(fx * 0.11) * 0.55, 3.8 + Math.sin(fx * 0.16) * 0.45);
    crest.scale.set(2.4 + (i % 3) * 0.4, 1.35, 1.65);
    tsunamiGroup.add(crest);
    foamBillows.push({ mesh: crest, baseY: crest.position.y, phase: i * 0.6 });

    const baseFoam = new THREE.Mesh(puffGeo, crestFoamMat);
    baseFoam.position.set(fx, 0.55, 4.2 + (i % 2) * 0.6);
    baseFoam.scale.set(2.6, 0.85, 1.8);
    tsunamiGroup.add(baseFoam);
  }

  // --- Empty Coastal Village: 5 Traditional Rumah Panggung (ZERO victims!) ---
  const villageGroup = new THREE.Group();
  scene.add(villageGroup);

  const woodDarkMat = new THREE.MeshStandardMaterial({
    color: isGrey ? 0x7f8794 : 0x5d3d28,
    roughness: 0.90,
    flatShading: true,
  });
  const wallBambooMat = new THREE.MeshStandardMaterial({
    color: isGrey ? 0xadb4c0 : 0xb89362,
    roughness: 0.85,
    flatShading: true,
  });
  const roofThatchMat = new THREE.MeshStandardMaterial({
    color: isGrey ? 0x8e96a3 : 0x6b412c,
    roughness: 0.92,
    flatShading: true,
  });

  const houses = [];
  const houseSpecs = [
    [-5.8, -5.8, 0.95, 0.18],
    [-2.4, -6.5, 1.02, -0.10],
    [0.9, -5.4, 1.00, 0.08],
    [3.8, -6.4, 0.96, -0.22],
    [6.4, -5.2, 0.92, 0.14],
  ];

  for (const [hx, hz, hs, hrot] of houseSpecs) {
    const hg = new THREE.Group();
    const gy = getKrakatauTerrainHeight(hx, hz);
    hg.position.set(hx, gy, hz);
    hg.rotation.y = hrot;
    hg.scale.setScalar(hs);

    const structure = new THREE.Group();
    hg.add(structure);

    // 4 wooden stilts (tiang panggung)
    for (const sx of [-0.72, 0.72]) {
      for (const sz of [-0.55, 0.55]) {
        const stilt = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.075, 0.85, 6), woodDarkMat);
        stilt.position.set(sx, 0.40, sz);
        stilt.castShadow = true;
        structure.add(stilt);
      }
    }
    // Raised floor deck
    const deck = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.12, 1.50), woodDarkMat);
    deck.position.y = 0.82;
    deck.castShadow = true;
    deck.receiveShadow = true;
    structure.add(deck);

    // Cabin walls
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.58, 0.96, 1.24), wallBambooMat);
    cabin.position.y = 1.35;
    cabin.castShadow = true;
    cabin.receiveShadow = true;
    structure.add(cabin);

    // Pitched traditional Indonesian roof
    const roof = new THREE.Mesh(new THREE.ConeGeometry(1.42, 0.88, 4), roofThatchMat);
    roof.position.y = 2.24;
    roof.rotation.y = Math.PI / 4;
    roof.scale.set(1.12, 1.0, 0.92);
    roof.castShadow = true;
    structure.add(roof);

    villageGroup.add(hg);
    houses.push({
      group: hg,
      structure,
      baseY: gy,
      baseZ: hz,
      tiltDir: rand() > 0.5 ? 1 : -1,
      delay: (hz + 7.0) * 0.14,
    });
  }

  // --- Coastal Tropical Palm Trees & Highland Rocks (carefully clear of camera & retreat corridor!) ---
  const palmTrunkMat = new THREE.MeshStandardMaterial({
    color: isGrey ? 0x868e9c : 0x7b5b3e,
    roughness: 0.90,
    flatShading: true,
  });
  const palmLeafMat = new THREE.MeshStandardMaterial({
    color: isGrey ? 0x9fa7b4 : 0x3b7d4e,
    roughness: 0.80,
    flatShading: true,
    side: THREE.DoubleSide,
  });
  const swayPalms = [];

  function addPalmTree(px, pz, scale = 1.0, leanDir = 1) {
    const g = new THREE.Group();
    const gy = getKrakatauTerrainHeight(px, pz);
    g.position.set(px, gy - 0.06, pz);
    g.scale.setScalar(scale);

    // Curved segmented trunk
    let curY = 0;
    let curX = 0;
    for (let s = 0; s < 5; s++) {
      const seg = new THREE.Mesh(
        new THREE.CylinderGeometry(0.11 - s * 0.012, 0.14 - s * 0.012, 0.72, 6),
        palmTrunkMat
      );
      seg.position.set(curX, curY + 0.34, 0);
      seg.rotation.z = -leanDir * (0.06 + s * 0.045);
      seg.castShadow = true;
      g.add(seg);
      curY += 0.66;
      curX += leanDir * (0.06 + s * 0.045) * 0.66;
    }

    const crown = new THREE.Group();
    crown.position.set(curX, curY, 0);
    for (let f = 0; f < 6; f++) {
      const ang = (f / 6) * Math.PI * 2 + rand() * 0.25;
      const frondPivot = new THREE.Group();
      frondPivot.rotation.y = ang;
      const frond = new THREE.Mesh(new THREE.ConeGeometry(0.32, 1.95, 4), palmLeafMat);
      frond.rotation.z = -Math.PI * 0.42;
      frond.position.set(0.85, -0.15, 0);
      frond.scale.set(0.45, 1.0, 0.85);
      frond.castShadow = true;
      frondPivot.add(frond);
      crown.add(frondPivot);
    }
    g.add(crown);
    scene.add(g);
    swayPalms.push({ crown, phase: rand() * 6.28 });
  }

  // Placed well outside the central witness, retreat corridor, shadow rays & camera tracking path
  const palmSpots = [
    [-6.2, 0.4, 1.10, 1],
    [6.4, 0.8, 1.08, -1],
    [-9.6, 4.6, 1.20, 1],
    [8.6, 5.4, 1.15, -1],
    [-8.2, -3.2, 1.05, 1],
    [8.2, -3.6, 1.05, -1],
    [-9.4, 8.8, 1.18, 1],
    [6.2, 9.0, 1.16, -1],
  ];
  for (const [px, pz, ps, lean] of palmSpots) addPalmTree(px, pz, ps, lean);

  // Coastal highland boulders & foreground stones (outside foot-strip path!)
  const rockMat = new THREE.MeshStandardMaterial({
    color: isGrey ? 0x959da9 : 0x5c6470,
    roughness: 0.88,
    flatShading: true,
  });
  const rockGeo = new THREE.DodecahedronGeometry(1.0, 0);
  const rockCoords = [
    [-3.6, 0.4, 0.72, 0.46, 0.62],
    [3.8, 0.6, 0.68, 0.44, 0.58],
    [-4.2, 3.8, 0.82, 0.52, 0.70],
    [4.4, 4.0, 0.76, 0.48, 0.64],
    [-3.8, 7.2, 0.75, 0.45, 0.62],
    [4.0, 7.4, 0.70, 0.44, 0.60],
    [-4.8, -2.0, 0.90, 0.55, 0.75],
    [5.0, -2.2, 0.86, 0.52, 0.70],
  ];
  for (const [rx, rz, sx, sy, sz] of rockCoords) {
    const m = new THREE.Mesh(rockGeo, rockMat);
    m.scale.set(sx, sy, sz);
    m.rotation.set(rand() * 0.4, rand() * Math.PI, rand() * 0.4);
    m.position.set(rx, getKrakatauTerrainHeight(rx, rz) + sy * 0.32, rz);
    m.castShadow = true;
    scene.add(m);
  }

  // --- Memorial Lanterns ("Lampion di Tepi Air" — Beat: korban) ---
  const lanternGroup = new THREE.Group();
  lanternGroup.visible = false;
  scene.add(lanternGroup);

  const lanternHaloTex = makeRadialGlowTex(
    'rgba(255, 232, 155, 0.95)',
    'rgba(255, 168, 66, 0.42)',
    'rgba(255, 130, 35, 0.0)',
    128
  );
  const lanternBodyGeo = new THREE.CylinderGeometry(0.14, 0.16, 0.28, 8);
  const lanternBaseGeo = new THREE.CylinderGeometry(0.22, 0.20, 0.05, 8);
  const lanternBaseMat = new THREE.MeshStandardMaterial({
    color: isGrey ? 0x8e96a3 : 0x5c3e26,
    roughness: 0.85,
  });

  const lanterns = [];
  for (let i = 0; i < 28; i++) {
    const lg = new THREE.Group();
    const lx = lerp(-10.5, 10.5, i / 27) + (rand() - 0.5) * 0.8;
    const lz = -9.0 - rand() * 7.5;

    const lMat = new THREE.MeshBasicMaterial({
      color: isGrey ? 0xe0e5ee : i % 3 === 0 ? 0xffd578 : 0xffbc58,
      transparent: true,
      opacity: 0.0,
    });
    const base = new THREE.Mesh(lanternBaseGeo, lanternBaseMat);
    base.position.y = 0.03;
    lg.add(base);

    const body = new THREE.Mesh(lanternBodyGeo, lMat);
    body.position.y = 0.19;
    lg.add(body);

    const haloMat = new THREE.SpriteMaterial({
      map: lanternHaloTex,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      opacity: 0.0,
    });
    const halo = new THREE.Sprite(haloMat);
    halo.position.y = 0.22;
    halo.scale.set(1.35, 1.35, 1);
    lg.add(halo);

    const reflMat = new THREE.MeshBasicMaterial({
      map: lanternHaloTex,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      opacity: 0.0,
    });
    const refl = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.5), reflMat);
    refl.rotation.x = -Math.PI / 2;
    refl.position.y = 0.04;
    lg.add(refl);

    lg.position.set(lx, 0.02, lz);
    lanternGroup.add(lg);
    lanterns.push({
      group: lg,
      lMat,
      haloMat,
      reflMat,
      baseX: lx,
      baseZ: lz,
      phase: rand() * 6.28,
    });
  }

  // --- 3D Earth Globe Prop + Unified Sulfur Haze Shader + 7x Shockwave Rings ---
  // Strict explicit renderOrder (10 -> 11 -> 12 -> 13..16), frustumCulled=false on all globe
  // parts, dedicated self-contained ShaderMaterial on earthMesh (zero PBR/shadow-map/dual-sampler
  // hazard), and depthWrite=false on haze/atmo/waves eliminate 1-frame earthMesh dropouts completely.
  const globeGroup = new THREE.Group();
  globeGroup.position.set(0, 7.6, -2.8);
  globeGroup.visible = false;
  globeGroup.frustumCulled = false;
  scene.add(globeGroup);

  const globeRadius = 2.15;
  const earthTex = makeEarthMapTexture(isGrey);
  const earthMat = new THREE.ShaderMaterial({
    transparent: false,
    depthTest: true,
    depthWrite: true,
    side: THREE.FrontSide,
    fog: false,
    toneMapped: true,
    uniforms: {
      uMap: { value: earthTex },
      uLightDir: { value: new THREE.Vector3(0.36, 0.54, 0.76).normalize() },
      uBrightness: { value: isGrey ? 0.92 : 1.0 },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormalWorld;
      void main() {
        vUv = uv;
        vNormalWorld = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D uMap;
      uniform vec3 uLightDir;
      uniform float uBrightness;
      varying vec2 vUv;
      varying vec3 vNormalWorld;
      void main() {
        vec3 albedo = texture2D(uMap, vUv).rgb;
        vec3 n = normalize(vNormalWorld);
        float ndl = max(dot(n, normalize(uLightDir)), 0.0);
        float hemi = mix(0.30, 0.50, n.y * 0.5 + 0.5);
        float shade = (0.34 + hemi * 0.44 + ndl * 0.62) * uBrightness;
        gl_FragColor = vec4(albedo * shade, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const earthMesh = new THREE.Mesh(new THREE.SphereGeometry(globeRadius, 48, 32), earthMat);
  earthMesh.renderOrder = 10;
  earthMesh.castShadow = false;
  earthMesh.receiveShadow = false;
  earthMesh.frustumCulled = false;
  // Rotate so Sunda Strait (lon ~105.4°E) faces clearly toward the camera!
  earthMesh.rotation.y = -Math.PI * 0.5 - THREE.MathUtils.degToRad(105.42);
  globeGroup.add(earthMesh);

  // Subtle glowing atmospheric rim behind/around globe (strictly ordered after opaque earth)
  const atmoMat = new THREE.MeshBasicMaterial({
    color: isGrey ? 0xd2d8e2 : 0x7cb8e8,
    transparent: true,
    opacity: 0.18,
    side: THREE.BackSide,
    depthTest: true,
    depthWrite: false,
    fog: false,
  });
  const atmoMesh = new THREE.Mesh(new THREE.SphereGeometry(globeRadius * 1.07, 36, 24), atmoMat);
  atmoMesh.renderOrder = 11;
  atmoMesh.castShadow = false;
  atmoMesh.receiveShadow = false;
  atmoMesh.frustumCulled = false;
  globeGroup.add(atmoMesh);

  // Single unified feathered sulfur-ash haze shell (strictly depthWrite:false, depthTest:true,
  // renderOrder=12, frustumCulled=false; never toggled independently while globe is visible).
  const sulfurHazeMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
    fog: false,
    side: THREE.FrontSide,
    uniforms: {
      uSulfurAlpha: { value: 0.0 },
      uPhase: { value: 0.0 },
      uColorBand: { value: new THREE.Color(isGrey ? 0xc2c8d2 : 0xd2c08a) },
      uColorLimb: { value: new THREE.Color(isGrey ? 0xb0b8c4 : 0xa59b84) },
    },
    vertexShader: `
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      varying vec3 vLocalDir;
      void main() {
        vLocalDir = normalize(position);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormalView = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform float uSulfurAlpha;
      uniform float uPhase;
      uniform vec3 uColorBand;
      uniform vec3 uColorLimb;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      varying vec3 vLocalDir;
      void main() {
        if (uSulfurAlpha <= 0.001) discard;
        float ndv = clamp(dot(normalize(vNormalView), normalize(vViewDir)), 0.0, 1.0);
        float fresnel = pow(1.0 - ndv, 2.0);
        // Smooth Gaussian equatorial volcanic sulfur band (zero hard edges!)
        float latBand = exp(-pow(vLocalDir.y / 0.46, 2.0));
        float lon = atan(vLocalDir.x, vLocalDir.z);
        float wisp = 0.88 + 0.12 * sin(lon * 2.0 - uPhase) * cos(vLocalDir.y * 3.0 + uPhase * 0.4);
        vec3 col = mix(uColorBand, uColorLimb, fresnel * 0.65);
        // Strictly capped alpha so continents & Sunda Strait marker never wash into a flat brown disc
        float alpha = clamp(uSulfurAlpha, 0.0, 1.0) * clamp(latBand * 0.25 * wisp + fresnel * 0.34, 0.0, 0.44);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
  const sulfurHazeMesh = new THREE.Mesh(
    new THREE.SphereGeometry(globeRadius * 1.098, 48, 32),
    sulfurHazeMat
  );
  sulfurHazeMesh.renderOrder = 12;
  sulfurHazeMesh.castShadow = false;
  sulfurHazeMesh.receiveShadow = false;
  sulfurHazeMesh.frustumCulled = false;
  sulfurHazeMesh.visible = true;
  globeGroup.add(sulfurHazeMesh);

  // Axis aligned to Krakatau point on globe (for spherical-cap shockwaves wrapping Earth 7x!)
  const waveAxisGroup = new THREE.Group();
  // Local +Z points toward Sunda Strait (lat -6.1°, lon 105.42°) after earthMesh initial facing
  waveAxisGroup.rotation.x = THREE.MathUtils.degToRad(6.1);
  globeGroup.add(waveAxisGroup);

  const globeWaves = [];
  for (let i = 0; i < 4; i++) {
    const wMat = new THREE.MeshBasicMaterial({
      color: i % 2 === 0 ? 0x7af5ff : 0xffcc66,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthTest: true,
      depthWrite: false,
      fog: false,
    });
    const wRing = new THREE.Mesh(new THREE.TorusGeometry(1.0, 0.042, 12, 64), wMat);
    wRing.renderOrder = 13 + i;
    wRing.frustumCulled = false;
    wRing.visible = false;
    waveAxisGroup.add(wRing);
    globeWaves.push({ mesh: wRing, mat: wMat, idx: i });
  }

  // Dedicated steady soft documentary light for the Globe prop (fixed position, zero jitter)
  const globeLight = new THREE.PointLight(0xe6f0fa, 0.0, 28, 1.3);
  globeLight.position.set(3.2, 10.2, 5.4);
  scene.add(globeLight);

  // Disable frustum culling across all animated/dynamic environment meshes so stale bounding
  // spheres during scaling/translation/deforming passes can never drop a mesh for 1 frame.
  for (const grp of [
    skyDome,
    sunSprite,
    oceanMesh,
    shoreFoam,
    volcanoGroup,
    anakGroup,
    birdGroup,
    tsunamiGroup,
    villageGroup,
    lanternGroup,
    globeGroup,
  ]) {
    grp.traverse((obj) => {
      if (obj.isMesh || obj.isSprite) obj.frustumCulled = false;
    });
  }
  for (const r of shockRings) r.mesh.frustumCulled = false;

  // Reusable color objects (zero per-frame allocation)
  const colTop = new THREE.Color();
  const colMid = new THREE.Color();
  const colHor = new THREE.Color();
  const colBot = new THREE.Color();
  const colFog = new THREE.Color();
  const colSea = new THREE.Color();
  const colSeaEm = new THREE.Color();
  const colSun = new THREE.Color();
  const colDir = new THREE.Color();
  const colHemiSky = new THREE.Color();
  const colHemiGnd = new THREE.Color();
  const setCol = (dst, val) => (val && val.isColor ? dst.copy(val) : dst.setHex(val));

  return {
    dirLight,
    hemiLight,
    fillLight,
    globeGroup,
    update(
      t,
      {
        focusX = 0,
        focusZ = 2.2,
        skyTop = 0x265b94,
        skyMid = 0x6ea9cf,
        skyHorizon = 0xf2d2a0,
        skyBottom = 0x224663,
        fogColor = 0x5d82a3,
        fogDensity = 0.0085,
        seaColor = 0x1c5d80,
        seaEmissive = 0x082032,
        dirIntensity = 1.82,
        dirColor = 0xffe4bc,
        hemiSkyColor = 0xbdd6f5,
        hemiGroundColor = 0x4b5563,
        hemiIntensity = 1.28,
        sunOpacity = 0.45,
        sunColor = 0xffd290,
        sunY = 16.0,
        flashIntensity = 0.0,
        smokeIntensity = 0.22,
        plinianHeight = 0.0,
        collapseFactor = 0.0,
        shockPhase = -1.0,
        birdsProgress = -1.0,
        tsunamiProgress = -1.0,
        villageCollapse = 0.0,
        lanternAlpha = 0.0,
        globeAlpha = 0.0,
        sulfurAlpha = 0.0,
        globeWaveCycle = -1.0,
        anakEmerge = 0.0,
        windStrength = 0.0,
        seaChoppiness = 0.14,
      } = {}
    ) {
      // 1. Texel-snapped directional shadow map following active character center (bcbb8eb guarantee!)
      const clampedX = clamp(focusX, -10, 10);
      const clampedZ = clamp(focusZ, -8, 12);
      const focusY = getKrakatauTerrainHeight(clampedX, clampedZ);
      rawShadowFocus.set(clampedX, focusY, clampedZ);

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

      // 2. Continuous floating-point atmosphere, sky, fog & lighting updates (zero 8-bit integer steps!)
      if (!isGrey) {
        setCol(colTop, skyTop);
        setCol(colMid, skyMid);
        setCol(colHor, skyHorizon);
        setCol(colBot, skyBottom);
        setCol(colFog, fogColor);
        setCol(colSea, seaColor);
        setCol(colSeaEm, seaEmissive);
        setCol(colSun, sunColor);
        setCol(colDir, dirColor);
        setCol(colHemiSky, hemiSkyColor);
        setCol(colHemiGnd, hemiGroundColor);

        skyMat.uniforms.topColor.value.copy(colTop);
        skyMat.uniforms.midColor.value.copy(colMid);
        skyMat.uniforms.horizonColor.value.copy(colHor);
        skyMat.uniforms.bottomColor.value.copy(colBot);
        skyMat.uniforms.uFlash.value = flashIntensity;

        scene.fog.color.copy(colFog);
        scene.fog.density = fogDensity;
        scene.background.copy(colTop);

        oceanMat.color.copy(colSea);
        oceanMat.emissive.copy(colSeaEm);
        dirLight.color.copy(colDir);
        dirLight.intensity = dirIntensity;
        hemiLight.color.copy(colHemiSky);
        hemiLight.groundColor.copy(colHemiGnd);
        hemiLight.intensity = hemiIntensity;

        sunSprite.material.color.copy(colSun);
        sunSprite.material.opacity = sunOpacity;
        sunSprite.position.y = sunY;
      }

      // 3. Gentle low-frequency Sunda Strait ocean surface waves
      const oPos = oceanGeo.attributes.position;
      for (let i = 0; i < oPos.count; i++) {
        const ox = oPos.getX(i);
        const oz = oPos.getZ(i);
        const wave =
          Math.sin(ox * 0.14 + t * 1.1) * 0.55 +
          Math.cos(oz * 0.18 - t * 1.4) * 0.45;
        oceanBaseY[i] = wave * seaChoppiness;
        oPos.setY(i, oceanBaseY[i]);
      }
      oPos.needsUpdate = true;
      shoreFoam.position.z = -8.4 + Math.sin(t * 1.5) * 0.25;

      // 4. Krakatau 1883 Collapse, Eruption Flash & Smoke/Plinian Column
      upperConeGroup.position.y = -collapseFactor * 11.2;
      upperConeGroup.rotation.z = collapseFactor * 0.16;
      upperConeGroup.scale.set(
        1.0 - collapseFactor * 0.22,
        Math.max(0.05, 1.0 - collapseFactor * 0.72),
        1.0 - collapseFactor * 0.22
      );
      upperConeGroup.visible = collapseFactor < 0.96;

      if (!isGrey) {
        lavaMat.opacity = clamp(flashIntensity * 1.15 + plinianHeight * 0.35, 0, 0.92);
        craterGlow.scale.setScalar(0.65 + flashIntensity * 0.95 + plinianHeight * 0.30);
        blastHalo.material.opacity = clamp(flashIntensity * 0.92, 0, 0.92);
        blastHalo.scale.setScalar(16 + flashIntensity * 30);
        eruptionLight.intensity = flashIntensity * 26.0 + plinianHeight * 6.0;
      }

      const showSmoke = smokeIntensity > 0.02 || plinianHeight > 0.02;
      smokeGroup.visible = showSmoke;
      if (showSmoke) {
        smokeGroup.position.y = lerp(12.2, 4.0, collapseFactor);
        const maxH = 7.5 + smokeIntensity * 9.0 + plinianHeight * 24.0;
        for (const p of smokePuffs) {
          const life = (p.frac + t * (0.045 + plinianHeight * 0.06)) % 1.0;
          const riseY = life * maxH;
          const spread = (0.7 + life * (2.6 + plinianHeight * 6.2)) * p.radial;
          const driftX = life * (2.8 + windStrength * 3.5);
          p.mesh.position.set(
            Math.cos(p.ang + t * 0.15) * spread + driftX,
            riseY,
            Math.sin(p.ang + t * 0.15) * spread * 0.7
          );
          const sc = p.size * (0.65 + life * (1.2 + plinianHeight * 2.2)) * (0.45 + smokeIntensity * 0.75);
          p.mesh.scale.set(sc * 1.18, sc * 0.88, sc);
          if (!isGrey) {
            const darkness = clamp(smokeIntensity * 0.65 + plinianHeight * 0.55, 0, 1);
            const gVal = lerp(0.76, 0.22, darkness);
            p.mat.color.setRGB(gVal, gVal * 0.97, gVal * 0.95);
            // Fiery orange underside glow near the eruption base
            const baseGlow = (1.0 - smoothstep(0.0, 0.45, life)) * (flashIntensity * 1.4 + plinianHeight * 0.65);
            p.mat.emissive.setHex(0xff5b1a);
            p.mat.emissiveIntensity = baseGlow;
            p.mat.opacity = clamp((0.25 + smokeIntensity * 0.68) * (1.0 - Math.pow(life, 2.5) * 0.5), 0, 0.94);
          }
        }
        anvilGroup.visible = plinianHeight > 0.08;
        anvilGroup.position.y = 14.0 + plinianHeight * 15.0;
        anvilGroup.scale.setScalar(0.55 + plinianHeight * 0.95);
        if (!isGrey) {
          anvilMat.opacity = clamp(plinianHeight * 0.88, 0, 0.88);
          anvilMat.emissiveIntensity = flashIntensity * 0.75 + plinianHeight * 0.25;
        }
      }

      // 5. Expanding 3D Shockwave Rings from Krakatau (energi & dentuman)
      if (!isGrey && shockPhase >= 0) {
        for (const r of shockRings) {
          const cyc = (shockPhase - r.idx * 0.24) % 1.0;
          if (cyc > 0.01 && cyc < 0.99 && shockPhase >= r.idx * 0.24) {
            r.mesh.visible = true;
            const e = easeOutCubic(cyc);
            const rad = 2.5 + e * 64.0;
            r.mesh.scale.set(rad, rad, 1.0 + e * 2.0);
            r.mat.opacity = Math.pow(1.0 - cyc, 1.45) * 0.78;
          } else {
            r.mesh.visible = false;
          }
        }
      } else {
        for (const r of shockRings) r.mesh.visible = false;
      }

      // 6. Fleeing 3D Bird Flock (ancaman)
      if (birdsProgress >= 0 && birdsProgress <= 1.2) {
        birdGroup.visible = true;
        for (const b of birds) {
          const prog = clamp(birdsProgress, 0, 1.2);
          b.group.position.set(
            b.baseX + prog * b.driftX * 6.0,
            b.baseY + Math.sin(t * 2.2 + b.phase) * 0.35 + prog * 1.5,
            b.baseZ + prog * b.speedZ * 6.8
          );
          b.group.scale.setScalar(b.scale);
          const flap = Math.sin(t * 10.5 + b.phase) * 0.58;
          b.lw.rotation.z = flap;
          b.rw.rotation.z = -flap;
        }
      } else {
        birdGroup.visible = false;
      }

      // 7. Tsunami Water Wall (tsunami & pesisir)
      if (tsunamiProgress >= 0 && tsunamiProgress <= 1.15) {
        tsunamiGroup.visible = true;
        // Surges from z = -34 across the strait to z = -5.5 (washing empty beach, NEVER hitting highland bluff!)
        const tz = lerp(-34.0, -4.8, clamp(tsunamiProgress, 0, 1));
        const heightScale =
          smoothstep(0.0, 0.16, tsunamiProgress) *
          (1.0 - 0.35 * smoothstep(0.85, 1.12, tsunamiProgress));
        tsunamiGroup.position.set(0, -0.3, tz);
        tsunamiGroup.scale.set(1.0, Math.max(0.05, heightScale), 1.0);
        for (const fb of foamBillows) {
          fb.mesh.position.y = fb.baseY + Math.sin(t * 5.0 + fb.phase) * 0.22;
        }
      } else {
        tsunamiGroup.visible = false;
      }

      // 8. Empty Coastal Stilt Houses Toppling in Tsunami Surge (pesisir)
      for (const h of houses) {
        const u = smootherstep(h.delay, h.delay + 0.55, villageCollapse);
        h.structure.rotation.x = u * 1.12; // pitches inland under wave impact
        h.structure.rotation.z = u * 0.48 * h.tiltDir;
        h.structure.position.y = -u * 0.55;
        h.structure.position.z = u * 1.25;
        // Once wave recedes into korban & later acts, cleared coast has no distracting submerged ruins
        h.group.visible = villageCollapse < 0.99;
      }

      // 9. Palm Sway
      for (const p of swayPalms) {
        const g = Math.sin(t * (2.0 + windStrength * 4.5) + p.phase);
        p.crown.rotation.z = -(windStrength * 0.22 + g * (0.02 + windStrength * 0.08));
      }

      // 10. Memorial Lanterns (korban)
      if (lanternAlpha > 0.01) {
        lanternGroup.visible = true;
        memorialLight.intensity = isGrey ? 0.5 : lanternAlpha * 7.2;
        for (const l of lanterns) {
          l.group.position.y = 0.04 + Math.sin(t * 1.6 + l.phase) * 0.045;
          l.group.position.x = l.baseX + Math.sin(t * 0.35 + l.phase) * 0.18;
          l.lMat.opacity = clamp(lanternAlpha * 0.96, 0, 0.96);
          const glowPulse = 0.90 + Math.sin(t * 2.4 + l.phase) * 0.10;
          l.haloMat.opacity = isGrey ? 0 : clamp(lanternAlpha * 0.68 * glowPulse, 0, 0.72);
          l.reflMat.opacity = isGrey ? 0 : clamp(lanternAlpha * 0.34 * glowPulse, 0, 0.40);
        }
      } else {
        lanternGroup.visible = false;
        memorialLight.intensity = 0;
      }

      // 11. 3D Earth Globe Prop + Unified Sulfur Haze Shader + 7x Atmospheric Shockwave Rings
      if (globeAlpha > 0.005) {
        globeGroup.visible = true;
        earthMesh.visible = true;
        atmoMesh.visible = true;
        sulfurHazeMesh.visible = true;
        const sc = easeOutCubic(clamp(globeAlpha, 0, 1));
        globeGroup.scale.setScalar(Math.max(0.01, sc));
        globeGroup.position.y = lerp(5.4, 7.6, sc);
        // Very slow, buttery-smooth steady rotation (zero high-frequency shimmer!)
        earthMesh.rotation.y = -Math.PI * 0.5 - THREE.MathUtils.degToRad(105.42) + Math.sin(t * 0.14) * 0.14;
        globeLight.intensity = sc * 3.6;

        // Stateless continuous sulfur haze (100% deterministic across parallel workers, zero visibility toggle)
        const effSulfur = clamp(sulfurAlpha, 0, 1) * sc;
        sulfurHazeMat.uniforms.uSulfurAlpha.value = effSulfur;
        sulfurHazeMat.uniforms.uPhase.value = t * 0.16;

        if (!isGrey && globeWaveCycle >= 0) {
          // 7+ atmospheric waves propagating pole-to-pole from Krakatau across globe surface!
          for (const gw of globeWaves) {
            const c = (globeWaveCycle - gw.idx * 0.26) % 1.0;
            if (c > 0.01 && c < 0.99 && globeWaveCycle >= gw.idx * 0.26) {
              gw.mesh.visible = true;
              // theta goes 0 -> PI (Krakatau to antipode) -> 0 (rebound)
              const theta = c < 0.5 ? c * 2.0 * Math.PI : (1.0 - (c - 0.5) * 2.0) * Math.PI;
              const ringR = Math.max(0.08, Math.sin(theta) * (globeRadius * 1.045));
              const ringZ = Math.cos(theta) * (globeRadius * 1.045);
              gw.mesh.position.set(0, 0, ringZ);
              gw.mesh.scale.set(ringR, ringR, 1.0);
              gw.mat.opacity = Math.sin(theta) * 0.88 * sc;
            } else {
              gw.mesh.visible = false;
            }
          }
        } else {
          for (const gw of globeWaves) gw.mesh.visible = false;
        }
      } else {
        globeGroup.visible = false;
        sulfurHazeMat.uniforms.uSulfurAlpha.value = 0.0;
        globeLight.intensity = 0;
        for (const gw of globeWaves) gw.mesh.visible = false;
      }

      // 12. Anak Krakatau (1927) Emerging from Calm Caldera
      if (anakEmerge > 0.01) {
        anakGroup.visible = true;
        const em = easeOutCubic(anakEmerge);
        anakGroup.position.y = lerp(-5.8, -0.1, em);
        anakFoamRing.position.y = -anakGroup.position.y + 0.08;
        anakFoamRing.scale.setScalar(0.65 + em * 0.55);
        anakLavaMat.opacity = isGrey ? 0.2 : 0.72 + Math.sin(t * 2.5) * 0.18;
        for (const sp of anakSteamPuffs) {
          const life = (sp.frac + t * 0.14) % 1.0;
          sp.mesh.position.set(
            Math.sin(t * 0.6 + sp.frac * 6.28) * (0.4 + life * 1.4),
            5.2 + life * 4.8,
            Math.cos(t * 0.5 + sp.frac * 6.28) * 0.5
          );
          const sc = (0.45 + life * 1.25) * em;
          sp.mesh.scale.set(sc * 1.15, sc * 0.8, sc);
        }
      } else {
        anakGroup.visible = false;
      }
    },
  };
}

// ---------------------------------------------------------------------------
// 4. Krakatau 13-Beat Choreography Evaluator
// ---------------------------------------------------------------------------
export function evaluateKrakatauStoryAt(t, timeline, stickmanA, stickmanB, envSys, camera) {
  const L = timeline.landmarks || {};
  const dur = timeline.duration || 71.5;

  const t1 = L.asap_awal ?? 0.45;
  const t2 = L.ancaman ?? 7.6;
  const t3 = L.ledakan ?? 12.7;
  const t4 = L.energi ?? 18.8;
  const t5 = L.dentuman ?? 23.6;
  const t6 = L.tsunami ?? 29.4;
  const t7 = L.pesisir ?? 34.1;
  const t8 = L.korban ?? 37.9;
  const t9 = L.abu_global ?? 42.3;
  const t10 = L.gelombang_kejut ?? 48.6;
  const t11 = L.senja_merah ?? 52.4;
  const t12 = L.anak_krakatau ?? 57.8;
  const t13 = L.penutup ?? 62.2;

  // --- Beat Weights & Atmospheric Transitions ---
  const uAncaman = smootherstep(t2 - 0.5, t2 + 1.4, t);
  const uLedakan = smootherstep(t3 - 0.25, t3 + 0.55, t);
  const uEnergi = smootherstep(t4 - 0.3, t4 + 0.8, t);
  const uDentuman = smootherstep(t5 - 0.3, t5 + 0.7, t);
  const uTsunami = smootherstep(t6 - 0.3, t6 + 0.7, t);
  const uPesisir = smootherstep(t7 - 0.25, t7 + 0.6, t);
  const uKorban = smootherstep(t8 - 0.5, t8 + 1.0, t);
  const uAbu = smootherstep(t9 - 0.65, t9 - 0.05, t);
  const uGel = smootherstep(t10 - 0.4, t10 + 0.7, t);
  const uSenja = smootherstep(t11 - 0.65, t11 - 0.05, t);
  const uAnak = smootherstep(t12 - 0.45, t12 + 1.05, t);
  const uPenutup = smootherstep(t13 - 0.5, t13 + 1.1, t);

  // Continuous floating-point THREE.Color blending (eliminates 8-bit integer step jumps in sky & lighting!)
  const tmpTargetCol = new THREE.Color();
  const mixCol = (colObj, targetHex, a) => {
    const u = clamp(a, 0, 1);
    if (u <= 0) return colObj;
    tmpTargetCol.setHex(targetHex);
    return colObj.lerp(tmpTargetCol, u);
  };

  // Multi-beat sky palette (continuous float RGB, zero integer rounding shimmer!)
  const skyTop = new THREE.Color(0x2a66a3);
  const skyMid = new THREE.Color(0x76b2d8);
  const skyHorizon = new THREE.Color(0xf4d8a8);
  const skyBottom = new THREE.Color(0x254c6b);
  const fogColor = new THREE.Color(0x78a3c2);
  let fogDensity = 0.0072;
  const seaColor = new THREE.Color(0x1d6287);
  const seaEmissive = new THREE.Color(0x092438);
  const dirColor = new THREE.Color(0xffe6bf);
  const hemiSkyColor = new THREE.Color(0xbdd6f5);
  const hemiGroundColor = new THREE.Color(0x4b5563);
  let dirIntensity = 1.85;
  let hemiIntensity = 1.32;
  let sunOpacity = 0.42;
  const sunColor = new THREE.Color(0xffe2a8);
  let sunY = 18.0;

  // ancaman -> brooding overcast
  mixCol(skyTop, 0x262d3c, uAncaman);
  mixCol(skyMid, 0x4b5364, uAncaman);
  mixCol(skyHorizon, 0x918171, uAncaman);
  mixCol(fogColor, 0x525763, uAncaman);
  mixCol(seaColor, 0x1b3f54, uAncaman);
  dirIntensity = lerp(dirIntensity, 1.32, uAncaman);
  hemiIntensity = lerp(hemiIntensity, 1.08, uAncaman);
  sunOpacity = lerp(sunOpacity, 0.14, uAncaman);

  // ledakan & energi -> fiery volcanic orange sky
  const fireWindow = uLedakan * (1.0 - uDentuman * 0.72);
  mixCol(skyTop, 0x2b151a, fireWindow);
  mixCol(skyMid, 0x8f341b, fireWindow);
  mixCol(skyHorizon, 0xff8b3d, fireWindow);
  mixCol(fogColor, 0x82442c, fireWindow);
  mixCol(seaColor, 0x452b28, fireWindow);
  mixCol(seaEmissive, 0x4a1e0c, fireWindow);
  mixCol(dirColor, 0xffae66, fireWindow);
  dirIntensity = lerp(dirIntensity, 1.75, fireWindow);

  // dentuman / tsunami / pesisir -> stormy dark slate sea
  const stormSea = uDentuman * (1.0 - uKorban);
  mixCol(skyTop, 0x1f2838, stormSea);
  mixCol(skyMid, 0x484e5c, stormSea);
  mixCol(skyHorizon, 0x9e7d64, stormSea);
  mixCol(fogColor, 0x4e5460, stormSea);
  mixCol(seaColor, 0x16445e, stormSea);
  mixCol(dirColor, 0xdce4f0, stormSea);
  dirIntensity = lerp(dirIntensity, 1.48, stormSea);
  hemiIntensity = lerp(hemiIntensity, 1.15, stormSea);

  // korban -> deep reverent indigo twilight
  const memWin = uKorban * (1.0 - uAbu);
  mixCol(skyTop, 0x101730, memWin);
  mixCol(skyMid, 0x253257, memWin);
  mixCol(skyHorizon, 0x5c506b, memWin);
  mixCol(fogColor, 0x232c47, memWin);
  mixCol(seaColor, 0x12223d, memWin);
  mixCol(seaEmissive, 0x10182b, memWin);
  dirIntensity = lerp(dirIntensity, 0.92, memWin);
  hemiIntensity = lerp(hemiIntensity, 0.92, memWin);

  // abu_global & gelombang_kejut -> clean steady dark volcanic ash twilight (ultra-low flicker!)
  const ashWin = uAbu * (1.0 - uSenja);
  mixCol(skyTop, 0x1b1e25, ashWin);
  mixCol(skyMid, 0x31353e, ashWin);
  mixCol(skyHorizon, 0x575a62, ashWin);
  mixCol(fogColor, 0x2f333c, ashWin);
  fogDensity = lerp(fogDensity, 0.010, ashWin);
  mixCol(seaColor, 0x212730, ashWin);
  mixCol(dirColor, 0xd2d8e4, ashWin);
  mixCol(hemiSkyColor, 0xc4ccd8, ashWin);
  mixCol(hemiGroundColor, 0x3f444f, ashWin);
  dirIntensity = lerp(dirIntensity, 1.12, ashWin);
  hemiIntensity = lerp(hemiIntensity, 1.05, ashWin);
  sunOpacity = lerp(sunOpacity, 0.0, ashWin);

  // senja_merah -> iconic blood-red volcanic sunset with harmonized twilight character fill!
  const redWin = uSenja * (1.0 - uAnak);
  mixCol(skyTop, 0x2a0c1a, redWin);
  mixCol(skyMid, 0x991f2a, redWin);
  mixCol(skyHorizon, 0xed5636, redWin);
  mixCol(skyBottom, 0x451218, redWin);
  mixCol(fogColor, 0x7d292a, redWin);
  mixCol(seaColor, 0x4f1c24, redWin);
  mixCol(seaEmissive, 0x380e12, redWin);
  mixCol(dirColor, 0xff9a7a, redWin);
  mixCol(hemiSkyColor, 0xd9a8bc, redWin);
  mixCol(hemiGroundColor, 0x56323c, redWin);
  dirIntensity = lerp(dirIntensity, 1.48, redWin);
  hemiIntensity = lerp(hemiIntensity, 1.24, redWin);
  sunOpacity = lerp(sunOpacity, 0.86, redWin);
  mixCol(sunColor, 0xff623e, redWin);
  sunY = lerp(sunY, 8.5, redWin);

  // anak_krakatau & penutup -> solemn clearing indigo-amber horizon
  mixCol(skyTop, 0x1b2c52, uAnak);
  mixCol(skyMid, 0x49618a, uAnak);
  mixCol(skyHorizon, 0xda9868, uAnak);
  mixCol(skyBottom, 0x1d2d45, uAnak);
  mixCol(fogColor, 0x4a5f80, uAnak);
  fogDensity = lerp(fogDensity, 0.0074, uAnak);
  mixCol(seaColor, 0x1c496e, uAnak);
  mixCol(seaEmissive, 0x0d2138, uAnak);
  mixCol(dirColor, 0xffddb0, uAnak);
  mixCol(hemiSkyColor, 0xbcd4f2, uAnak);
  mixCol(hemiGroundColor, 0x4a5468, uAnak);
  dirIntensity = lerp(dirIntensity, 1.68, uAnak);
  hemiIntensity = lerp(hemiIntensity, 1.24, uAnak);
  sunOpacity = lerp(sunOpacity, 0.52, uAnak);
  mixCol(sunColor, 0xffc882, uAnak);
  sunY = lerp(sunY, 12.5, uAnak);

  // --- Volcano, Shockwave, Birds, Tsunami, Village, Lanterns, Globe, Anak Krakatau ---
  const flashIntensity =
    smootherstep(t3 - 0.1, t3 + 0.35, t) * (1.0 - smootherstep(t3 + 1.8, t4 + 1.2, t));
  const smokeIntensity =
    (0.24 + uAncaman * 0.58 + uLedakan * 0.25) * (1.0 - smootherstep(t7 + 1.2, t8 + 0.6, t));
  const plinianHeight =
    smootherstep(t3 + 0.1, t3 + 2.2, t) * (1.0 - smootherstep(t6 + 2.0, t8, t));
  const collapseFactor = smootherstep(t6 - 0.8, t6 + 1.8, t);

  let shockPhase = -1.0;
  if (t >= t4 - 0.2 && t <= t6 + 0.4) {
    shockPhase = (t - (t4 - 0.2)) * 0.42;
  }

  let birdsProgress = -1.0;
  if (t >= t2 - 0.2 && t <= t3 + 0.6) {
    birdsProgress = (t - (t2 - 0.2)) / Math.max(2.0, t3 - t2 + 0.8);
  }

  let tsunamiProgress = -1.0;
  if (t >= t6 - 0.3 && t <= t8 + 0.4) {
    tsunamiProgress = (t - (t6 - 0.3)) / Math.max(3.5, t8 - t6 + 0.4);
  }

  const villageCollapse = smootherstep(t7 - 0.15, t7 + 2.4, t);
  const lanternAlpha =
    smootherstep(t8 - 0.2, t8 + 1.1, t) * (1.0 - smootherstep(t9 - 0.3, t9 + 0.6, t));

  // Smooth, monotonic Globe & Sulfur Ash transitions (fully settled by beat start t9 & cleared cleanly before t11!)
  const globeAlpha =
    smootherstep(t9 - 0.58, t9 - 0.05, t) * (1.0 - smootherstep(t11 - 0.62, t11 - 0.12, t));
  const sulfurAlpha =
    smootherstep(t9 - 0.35, t9 + 0.45, t) * (1.0 - smootherstep(t10 + 0.25, t10 + 1.25, t));

  let globeWaveCycle = -1.0;
  if (t >= t10 - 0.2 && t <= t11 + 0.3) {
    // 7+ cycles clearly sweeping across the globe!
    globeWaveCycle = (t - (t10 - 0.2)) * 0.72;
  }

  const anakEmerge = smootherstep(t12 - 0.1, t12 + 3.2, t);
  const windStrength =
    (uLedakan * 0.85 + uDentuman * 0.25) * (1.0 - uKorban);
  const seaChoppiness = lerp(0.10, 0.38, uTsunami * (1.0 - uKorban)) * (1.0 - ashWin * 0.75);

  // --- Character Choreography: Raka (A) & Bima (B) as Respectful Highland Witnesses ---
  const volcanoPos = new THREE.Vector3(0, 7.5, -40);
  const anakPos = new THREE.Vector3(0, 3.5, -40);
  const tsunamiLookPos = new THREE.Vector3(0, 6.0, -18);
  const lanternLookPos = new THREE.Vector3(0, 0.6, -11);

  let ax = -0.68, az = 2.0, aYaw = Math.PI - 0.14, aPose = makeIdlePose(t, 0.3);
  let aExpr = 'neutral', aLook = volcanoPos, aBadge = null;

  let bx = 0.68, bz = 2.10, bYaw = Math.PI + 0.14, bPose = makeIdlePose(t, 1.9);
  let bExpr = 'neutral', bLook = volcanoPos, bBadge = null;

  let showCharacters = true;

  if (t < t2) {
    // Seg 1 (asap_awal): Standing on coastal highland overlook, gazing out at thin smoke from Krakatau
    ax = -0.68; az = 1.95; aYaw = Math.PI - 0.18;
    bx = 0.68;  bz = 2.05; bYaw = Math.PI + 0.18;
    const uPoint = smootherstep(t1 + 1.6, t1 + 2.6, t);
    aPose = blendPose(makeIdlePose(t, 0.3), makePointPose(t, false), uPoint * 0.75);
    bPose = makeIdlePose(t, 1.9);
    aExpr = 'curious'; bExpr = 'curious';
    aLook = volcanoPos; bLook = volcanoPos;
  } else if (t < t3) {
    // Seg 2 (ancaman): Sky darkens, birds flee; Raka & Bima look up worried
    ax = -0.68; az = 1.95; aYaw = Math.PI - 0.18;
    bx = 0.68;  bz = 2.05; bYaw = Math.PI + 0.18;
    const uWorry = smootherstep(t2, t2 + 0.9, t);
    aPose = blendPose(makePointPose(t, false), makeIdlePose(t, 0.4), uWorry);
    bPose = makeIdlePose(t, 2.0);
    aExpr = 'worried'; bExpr = 'worried';
    aLook = new THREE.Vector3(0, 12.0, -28);
    bLook = new THREE.Vector3(2.0, 12.0, -28);
  } else if (t < t5) {
    // Seg 3-4 (ledakan & energi): Jolt back in shock & brace as orange eruption lights the strait
    const uStepBack = smootherstep(t3, t3 + 0.9, t);
    ax = lerp(-0.68, -0.76, uStepBack);
    az = lerp(1.95, 2.30, uStepBack);
    bx = lerp(0.68, 0.76, uStepBack);
    bz = lerp(2.05, 2.40, uStepBack);
    aYaw = Math.PI - 0.16;
    bYaw = Math.PI + 0.16;
    const uSurp = smootherstep(t3, t3 + 0.35, t);
    const uBrace = smootherstep(t4 - 0.2, t4 + 0.7, t);
    aPose = blendPose(blendPose(makeIdlePose(t, 0.4), makeSurprisedPose(t), uSurp), makeWindBracePose(t, 0.8, 0.2), uBrace);
    bPose = blendPose(blendPose(makeIdlePose(t, 2.0), makeSurprisedPose(t), uSurp), makeWindBracePose(t, 0.8, 1.5), uBrace);
    aExpr = 'surprised'; bExpr = 'surprised';
    aBadge = t < t3 + 1.5 ? '!' : null;
    bBadge = t < t3 + 1.5 ? '!' : null;
    aLook = new THREE.Vector3(0, 14.0, -40);
    bLook = new THREE.Vector3(0, 14.0, -40);
  } else if (t < t6) {
    // Seg 5 (dentuman): Acoustic shockwaves sweep across sea -> both recoil 3/4 & cover their ears!
    ax = -0.74; az = 2.30;
    bx = 0.74;  bz = 2.40;
    const uCover = smootherstep(t5 - 0.1, t5 + 0.55, t);
    aYaw = lerpAngle(Math.PI - 0.16, 0.55, uCover);
    bYaw = lerpAngle(Math.PI + 0.16, -0.55, uCover);
    aPose = blendPose(makeWindBracePose(t, 0.8, 0.2), makeCoverEarsPose(t, 0.3), uCover);
    bPose = blendPose(makeWindBracePose(t, 0.8, 1.5), makeCoverEarsPose(t, 1.7), uCover);
    aExpr = 'worried'; bExpr = 'worried';
    aLook = new THREE.Vector3(0, getKrakatauTerrainHeight(0, 2.3) + 1.1, 6.5);
    bLook = new THREE.Vector3(0, getKrakatauTerrainHeight(0, 2.3) + 1.1, 6.5);
  } else if (t < t7) {
    // Seg 6 (tsunami): MASSIVE WAVE APPROACHING -> Raka & Bima retreat briskly uphill to higher safety!
    // Smooth distance-synced stride on the 120x144 rising coastal highland slope (zero foot-sinking!)
    const retreatDur = Math.max(2.5, t7 - t6);
    const uMove = smootherstep(t6 + 0.15, t6 + retreatDur - 0.15, t);
    ax = lerp(-0.82, -0.82, uMove);
    az = lerp(2.35, 7.65, uMove);
    bx = lerp(0.84, 0.84, uMove);
    bz = lerp(2.48, 7.95, uMove);

    // Facing uphill (+z) while retreating cleanly up the slope
    aYaw = lerpAngle(0.55, 0.08, smootherstep(t6, t6 + 0.50, t));
    bYaw = lerpAngle(-0.55, -0.08, smootherstep(t6, t6 + 0.50, t));

    const distA = Math.abs(az - 2.35);
    const distB = Math.abs(bz - 2.48);
    const runBlend =
      smootherstep(t6 + 0.05, t6 + 0.45, t) *
      (1.0 - smootherstep(t7 - 0.45, t7, t));
    const prevA = makeCoverEarsPose(t, 0.3);
    const prevB = makeCoverEarsPose(t, 1.7);
    const strideA = makeWalkPose(distA * 4.4, t, 1.18, 0.0);
    const strideB = makeWalkPose(distB * 4.4 + 1.35, t, 1.18, 0.0);
    aPose = blendPose(prevA, strideA, runBlend);
    bPose = blendPose(prevB, strideB, runBlend);
    aExpr = 'worried'; bExpr = 'worried';
    aLook = new THREE.Vector3(-0.8, getKrakatauTerrainHeight(-0.8, 10) + 1.5, 10.5);
    bLook = new THREE.Vector3(0.8, getKrakatauTerrainHeight(0.8, 10) + 1.5, 10.5);
  } else if (t < t8) {
    // Seg 7 (pesisir): Safe up on the highland overlook (camera frames empty coastal village below)
    ax = -0.82; az = 7.65; aYaw = Math.PI - 0.10;
    bx = 0.84;  bz = 7.95; bYaw = Math.PI + 0.10;
    aPose = makeIdlePose(t, 0.5);
    bPose = makeIdlePose(t, 2.1);
    aExpr = 'worried'; bExpr = 'worried';
    aLook = tsunamiLookPos; bLook = tsunamiLookPos;
  } else if (t < t9 - 0.12) {
    // Seg 8 (korban): Respectful memorial beat by highland coastal terrace overlooking floating lanterns
    ax = -0.68; az = 1.95; aYaw = Math.PI - 0.22;
    bx = 0.68;  bz = 2.02; bYaw = Math.PI + 0.22;
    aPose = makeSolemnBowPose(t, 0.2);
    bPose = makeSolemnBowPose(t, 1.6);
    aExpr = 'solemn'; bExpr = 'solemn';
    aLook = lanternLookPos; bLook = lanternLookPos;
  } else if (t < t11 - 0.10) {
    // Seg 9-10 (abu_global & gelombang_kejut): Focus entirely on 3D Globe prop & ash sky
    showCharacters = false;
    ax = -0.68; az = 1.95;
    bx = 0.68;  bz = 2.02;
  } else if (t < t12) {
    // Seg 11 (senja_merah): Standing solemnly on highland bluff gazing at blood-red twilight sky
    ax = -0.68; az = 2.05; aYaw = Math.PI - 0.22;
    bx = 0.68;  bz = 2.12; bYaw = Math.PI + 0.22;
    aPose = makeIdlePose(t, 0.4);
    bPose = makeIdlePose(t, 1.8);
    aExpr = 'solemn'; bExpr = 'solemn';
    aLook = new THREE.Vector3(4.0, 9.5, -55);
    bLook = new THREE.Vector3(4.0, 9.5, -55);
  } else if (t < t13) {
    // Seg 12 (anak_krakatau): Unobstructed caldera view as Anak Krakatau emerges from the sea
    showCharacters = false;
    ax = -0.68; az = 2.05;
    bx = 0.68;  bz = 2.12;
  } else {
    // Seg 13 (penutup): Raka & Bima side-by-side gazing solemnly at Anak Krakatau
    ax = -0.66; az = 2.05; aYaw = Math.PI - 0.26;
    bx = 0.66;  bz = 2.12; bYaw = Math.PI + 0.26;
    const uTurn = smootherstep(t13 + 3.2, t13 + 5.2, t);
    aYaw = lerpAngle(Math.PI - 0.26, Math.PI - 0.56, uTurn);
    bYaw = lerpAngle(Math.PI + 0.26, Math.PI + 0.56, uTurn);
    aPose = makeIdlePose(t, 0.7);
    bPose = makeIdlePose(t, 2.2);
    aExpr = 'solemn'; bExpr = 'solemn';
    aLook = uTurn > 0.6 ? new THREE.Vector3(0, getKrakatauTerrainHeight(0, 2.1) + 1.5, 8.5) : anakPos;
    bLook = uTurn > 0.6 ? new THREE.Vector3(0, getKrakatauTerrainHeight(0, 2.1) + 1.5, 8.5) : anakPos;
  }

  stickmanA.root.visible = showCharacters;
  stickmanB.root.visible = showCharacters;

  // --- C1-Smooth Camera Choreography Across All 13 Beats ---
  // Keyframe tuple: [time, camX, camY, camZ, targetX, targetY, targetZ, fov]
  const yOverlook = getKrakatauTerrainHeight(0, 2.0);
  const yRetreatMid = getKrakatauTerrainHeight(0, 5.2);
  const yRetreatTop = getKrakatauTerrainHeight(0, 7.6);
  const tKorbanHoldEnd = Math.max(t8 + 2.2, t9 - 1.05);
  const tGelHoldEnd = Math.min(t11 - 0.95, t10 + 3.0);

  const camKeys = [
    // 1. asap_awal: centered behind Raka & Bima framing calm Sunda Strait + conical Krakatau + thin smoke
    [0.0,         0.15, yOverlook + 2.25,  9.2,   0.0,  yOverlook + 1.55, -14.0, 47],
    [t2 - 0.4,   -0.25, yOverlook + 2.30,  9.0,   0.0,  yOverlook + 1.95, -16.0, 47],
    // 2. ancaman: brooding sky, thicker plume & fleeing birds, BOTH witnesses clearly framed
    [t2 + 1.8,   -0.30, yOverlook + 2.30,  9.2,   0.0,  yOverlook + 3.30, -18.0, 48],
    // 3. ledakan: dramatic wide framing of erupting Krakatau + fiery orange Plinian column + both witnesses
    [t3 + 1.4,    0.20, yOverlook + 2.45,  9.5,   0.0,  yOverlook + 5.60, -24.0, 52],
    // 4. energi: heroic view of expanding shockwave rings radiating from volcano + both witnesses
    [t4 + 1.8,    0.35, yOverlook + 2.75,  9.4,   0.0,  yOverlook + 4.00, -26.0, 52],
    // 5. dentuman: clean centered framing of BOTH witnesses covering ears with sea & sweeping shockwaves behind!
    [t5 + 1.8,    0.00, yOverlook + 1.95,  8.8,   0.0,  yOverlook + 1.65, -12.0, 48],
    // 6. tsunami: clean side-3/4 uphill framing showing BOTH characters' feet climbing slope + tsunami wall behind!
    [t6 + 0.8,   -4.85, yRetreatMid + 1.45, 7.2,  0.0,  yRetreatMid + 0.85,  2.8, 48],
    [t6 + 2.6,   -5.15, yRetreatTop + 1.50, 9.8,  0.0,  yRetreatTop + 0.90,  4.8, 48],
    // 7. pesisir: wide elevated coastal view showing empty beach & wooden stilt houses toppling in wave!
    [t7 + 0.6,   -0.90, 5.95,              4.2,   0.1,  0.85,               -6.2, 52],
    [t7 + 2.6,    0.20, 5.75,              4.0,   0.2,  0.80,               -6.4, 52],
    // 8. korban: serene twilight memorial framing lanterns floating on dark sea + BOTH respectful witnesses
    [t8 + 1.2,    0.25, yOverlook + 2.00,  9.0,   0.0,  yOverlook + 0.15,  -9.5, 48],
    [tKorbanHoldEnd, -0.15, yOverlook + 1.95, 8.8, 0.0, yOverlook + 0.10, -10.5, 48],
    // 9. abu_global: steady, clean documentary framing of ENTIRE 3D Earth Globe + sulfur haze in pure ash sky!
    [t9 - 0.05,   0.00, 7.20,              8.70,  0.0,  7.75,               -2.8, 46],
    [t9 + 4.4,    0.20, 7.20,              8.66,  0.0,  7.75,               -2.8, 46],
    // 10. gelombang_kejut: smooth slow orbit around ENTIRE Globe showing 7x atmospheric shockwaves!
    [t10 + 1.4,  -0.55, 7.25,              8.55,  0.0,  7.75,               -2.8, 46],
    [tGelHoldEnd,-0.95, 7.30,              8.50,  0.0,  7.75,               -2.8, 46],
    // 11. senja_merah: steady solemn centered framing of blood-red volcanic sunset + BOTH witnesses
    [t11 - 0.05, -0.12, yOverlook + 2.15,  9.2,   0.15, yOverlook + 2.10, -24.0, 48],
    [t11 + 5.2,   0.08, yOverlook + 2.15,  9.2,   0.15, yOverlook + 2.10, -24.0, 48],
    // 12. anak_krakatau: panoramic unobstructed view across calm caldera onto emerging Anak Krakatau cone
    [t12 + 1.4,   0.35, yOverlook + 2.65,  1.6,  -0.4,  2.55,              -40.0, 45],
    [t12 + 3.4,   0.65, yOverlook + 2.50,  1.8,  -0.4,  2.75,              -40.0, 45],
    // 13. penutup: warm centered 3/4 framing of BOTH Raka & Bima side-by-side gazing at Anak Krakatau!
    [t13 + 1.6,   0.00, yOverlook + 2.10,  9.2,   0.0,  yOverlook + 1.40, -16.0, 48],
    [dur,         0.00, yOverlook + 2.15,  9.4,   0.0,  yOverlook + 1.45, -16.0, 48],
  ];

  const [camXBase, camYBase, camZBase, tx, ty, tz, fov] = sampleSplineKeys(camKeys, t);

  // Brief, damped, low-frequency camera shake ONLY at ledakan peak (zero shake during abu_global & senja_merah!)
  let shakeX = 0, shakeY = 0;
  if (t >= t3 && t < t3 + 1.35) {
    const d = 1.0 - (t - t3) / 1.35;
    shakeX = Math.sin(t * 18.0) * 0.14 * d * d;
    shakeY = Math.cos(t * 21.0) * 0.11 * d * d;
  }

  const camX = camXBase + shakeX;
  const camZ = camZBase;
  const camGroundY = getKrakatauTerrainHeight(camX, camZ);
  const finalCamY = Math.max(camYBase, camGroundY + 1.25) + shakeY;

  camera.fov = fov;
  camera.updateProjectionMatrix();
  camera.position.set(camX, finalCamY, camZ);
  camera.lookAt(tx, ty, tz);

  // Update Krakatau 3D environment with texel-snapped shadows focused on active characters
  envSys.update(t, {
    focusX: (ax + bx) * 0.5,
    focusZ: (az + bz) * 0.5,
    skyTop,
    skyMid,
    skyHorizon,
    skyBottom,
    fogColor,
    fogDensity,
    seaColor,
    seaEmissive,
    dirIntensity,
    dirColor,
    hemiSkyColor,
    hemiGroundColor,
    hemiIntensity,
    sunOpacity,
    sunColor,
    sunY,
    flashIntensity,
    smokeIntensity,
    plinianHeight,
    collapseFactor,
    shockPhase,
    birdsProgress,
    tsunamiProgress,
    villageCollapse,
    lanternAlpha,
    globeAlpha,
    sulfurAlpha,
    globeWaveCycle,
    anakEmerge,
    windStrength,
    seaChoppiness,
  });

  // Lock character shading band with hysteresis during senja_merah so Bima's tunic stays
  // rock-steady twilight blue (zero bright-blue <-> dark-silhouette cel/shadow flipping!)
  const senjaShadingLock =
    redWin > 0.01
      ? {
          weight: redWin,
          tintHex: 0x5c2432,
          bandFloor: 0.38,
          disableSelfReceive: true,
        }
      : null;

  // Apply Raka & Bima states with exact world-space foot ground clamping on KRAKATAU_HEIGHT_GRID!
  if (showCharacters) {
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
      cyanGlow: 0,
      mouthOpen: 0,
      badge: aBadge,
      blinkSeed: 0.7,
      getHeightFn: getKrakatauTerrainHeight,
      shadingLock: senjaShadingLock,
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
      cyanGlow: 0,
      mouthOpen: 0,
      badge: bBadge,
      blinkSeed: 2.3,
      getHeightFn: getKrakatauTerrainHeight,
      shadingLock: senjaShadingLock,
    });
  }
}

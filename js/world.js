import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { rng, Simplex2, clamp, smoothstep, lerp } from './noise.js';
import { dreadTint, buildDreadProps, buildDreadCenter, dreadTime } from './dread.js';
import { D_LAKES, nearShip, exactHeight, desertHeight, desertColor, buildDesertTrees, buildDesertProps, buildDesertCenter } from './desert.js';

export const SIZE = 1000, HALF = 500, N = 384, CELL = SIZE / N, PLAY = 470;
export const LAKES = [[-190, 120, 62], [-70, -270, 48], [150, -160, 36], [-330, -120, 40], [60, 300, 44]];
export const riverX = (z) => 250 + Math.sin(z * 0.007) * 55 + Math.sin(z * 0.019 + 1) * 18;

// Shared uniforms (time + fire-zone radius) used by many materials
export const U = { day: { value: 1 }, time: { value: 0 }, zone: { value: 9999 }, fadeC: { value: new THREE.Vector3() }, fadeR: { value: 0 } };

const frame = () => new Promise(r => requestAnimationFrame(() => r()));
const srgb = (r, g, b) => new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);
const lightDirTmp = new THREE.Vector3();

function colorize(geo, fn) {
  const p = geo.attributes.position, n = p.count, c = new Float32Array(n * 3);
  const col = new THREE.Color();
  for (let i = 0; i < n; i++) { fn(col, p.getX(i), p.getY(i), p.getZ(i)); c[i * 3] = col.r; c[i * 3 + 1] = col.g; c[i * 3 + 2] = col.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return geo;
}
function displace(geo, noise, amt, freq) {
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const len = Math.hypot(x, y, z) || 1;
    const d = 1 + noise.noise(x * freq + z * 0.71 * freq, y * freq * 1.3 + 7.1) * amt;
    p.setXYZ(i, x * d, y * d, z * d);
  }
  geo.computeVertexNormals();
  return geo;
}

// Inject wind sway + fire-burn effects into standard materials
export function inject(mat, { wind = 0, collapse = false, burn = '0.05,0.04,0.035' } = {}) {
  const vtx = (sh) => {
    sh.uniforms.uTime = U.time; sh.uniforms.uZone = U.zone;
    sh.vertexShader = 'uniform float uTime;\nuniform float uZone;\nvarying float vBurn;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vec3 ip = vec3(0.0);
      #ifdef USE_INSTANCING
        ip = (instanceMatrix * vec4(0.0,0.0,0.0,1.0)).xyz;
      #endif
      vBurn = smoothstep(uZone, uZone + 5.0, length(ip.xz));
      ${wind ? `float sw = sin(uTime*1.3 + ip.x*0.07 + ip.z*0.05) + 0.5*sin(uTime*2.1 + ip.z*0.11);
      float hk = max(0.0, transformed.y - 1.5);
      transformed.x += sw * ${wind.toFixed(4)} * hk; transformed.z += sw * ${(wind * 0.6).toFixed(4)} * hk;` : ''}
      ${collapse ? 'transformed *= (1.0 - vBurn);' : ''}
      #ifdef USE_INSTANCING
        vLeafW = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
      #else
        vLeafW = (modelMatrix * vec4(transformed, 1.0)).xyz;
      #endif`);
    sh.vertexShader = 'varying vec3 vLeafW;\n' + sh.vertexShader;
  };
  mat.onBeforeCompile = (sh) => {
    vtx(sh);
    sh.uniforms.uFadeC = U.fadeC; sh.uniforms.uFadeR = U.fadeR;
    sh.fragmentShader = 'varying float vBurn;\nvarying vec3 vLeafW;\nuniform vec3 uFadeC;\nuniform float uFadeR;\n' + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(${burn}), vBurn * 0.93);
      ${collapse ? `{ float dith = fract(sin(dot(floor(gl_FragCoord.xy), vec2(12.9898, 78.233))) * 43758.5453);
        float cdist = length(vLeafW - cameraPosition);
        if (cdist < 5.0 && dith > (cdist - 1.2) / 3.8) discard;
        float pd = length(vLeafW - uFadeC);
        if (uFadeR > 0.0 && pd < uFadeR && dith > (pd / uFadeR - 0.55) / 0.45) discard; }` : `{ float dith = fract(sin(dot(floor(gl_FragCoord.xy), vec2(12.9898, 78.233))) * 43758.5453);
        float cdist = length(vLeafW - cameraPosition); if (cdist < 1.6 && dith > (cdist - 0.5) / 1.1) discard; }`}`);
  };
  if (wind || collapse) {
    const dm = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    dm.onBeforeCompile = (sh) => { vtx(sh); sh.fragmentShader = 'varying float vBurn;\nvarying vec3 vLeafW;\n' + sh.fragmentShader; };
    mat.userData.depth = dm;
  }
  return mat;
}

// Streams instances near the camera into an InstancedMesh (fast for thousands of objects)
export class Stream {
  constructor(scene, geo, mat, list, radius, { shadow = true, receive = true, lodGeo = null, lodR = 75 } = {}) {
    this.n = list.length; this.radius = radius; this.lodR = lodR;
    this.mats = new Float32Array(this.n * 16); this.cols = new Float32Array(this.n * 3);
    this.xs = new Float32Array(this.n); this.zs = new Float32Array(this.n);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3();
    list.forEach((it, i) => {
      e.set(it.tx || 0, it.ry || 0, it.tz || 0); q.setFromEuler(e);
      p.set(it.x, it.y, it.z); s.set(it.sx ?? it.s, it.sy ?? it.s, it.sz ?? it.s);
      m.compose(p, q, s); m.toArray(this.mats, i * 16);
      const c = it.c || [1, 1, 1]; this.cols[i * 3] = c[0]; this.cols[i * 3 + 1] = c[1]; this.cols[i * 3 + 2] = c[2];
      this.xs[i] = it.x; this.zs[i] = it.z;
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, this.n));
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, this.n) * 3), 3);
    this.mesh.count = 0; this.mesh.frustumCulled = false;
    this.mesh.castShadow = shadow; this.mesh.receiveShadow = receive;
    if (mat.userData.depth) this.mesh.customDepthMaterial = mat.userData.depth;
    scene.add(this.mesh);
    if (lodGeo) { // far, low-poly copy without shadows
      this.far = new THREE.InstancedMesh(lodGeo, mat, Math.max(1, this.n));
      this.far.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, this.n) * 3), 3);
      this.far.count = 0; this.far.frustumCulled = false; this.far.castShadow = false; this.far.receiveShadow = receive;
      scene.add(this.far);
    }
    this.lx = 1e9; this.lz = 1e9;
  }
  update(cx, cz, force) {
    if (!force && (cx - this.lx) ** 2 + (cz - this.lz) ** 2 < 64) return;
    this.lx = cx; this.lz = cz;
    const r2 = this.radius * this.radius, l2 = this.far ? this.lodR * this.lodR : Infinity;
    const meshes = [this.mesh, this.far].filter(Boolean), ks = [0, 0];
    for (let i = 0; i < this.n; i++) {
      const dx = this.xs[i] - cx, dz = this.zs[i] - cz, d2 = dx * dx + dz * dz;
      if (d2 > r2) continue;
      const w = d2 < l2 ? 0 : 1, m = meshes[w], k = ks[w]++;
      m.instanceMatrix.array.set(this.mats.subarray(i * 16, i * 16 + 16), k * 16);
      const dc = m.instanceColor.array; dc[k * 3] = this.cols[i * 3]; dc[k * 3 + 1] = this.cols[i * 3 + 1]; dc[k * 3 + 2] = this.cols[i * 3 + 2];
    }
    meshes.forEach((m, w) => { m.count = ks[w]; m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true; });
  }
}

export class World {
  static async create(renderer, scene, quality, progress = () => { }, biome = 'forest') {
    const w = new World(renderer, scene, quality, biome);
    const D = biome === 'desert';
    const steps = biome === 'dread' ? [
      ['Hollowing the ground…', () => w.buildHeights()],
      ['Blackening the earth…', () => w.buildTerrain()],
      ['Stilling the water…', () => w.buildWater()],
      ['Raising the blood moon…', () => w.buildSky()],
      ['Killing the trees…', () => w.buildTrees()],
      ['Digging the graves…', () => w.buildProps()],
      ['Withering the grass…', () => w.buildGrass()],
      ['Tarnishing the Cornucopia…', () => w.buildCornucopia()],
      ['Lighting the fire line…', () => w.buildFire()],
      ['Kindling the braziers…', () => buildDreadCenter(w)],
    ] : D ? [
      ['Raising the dunes…', () => w.buildHeights()],
      ['Filling the oasis…', () => w.buildTerrain()],
      ['Pouring the water…', () => w.buildWater()],
      ['Painting the sky…', () => w.buildSky()],
      ['Planting palms…', () => w.buildTrees()],
      ['Scattering stones and bones…', () => w.buildProps()],
      ['Growing the oasis grass…', () => w.buildGrass()],
      ['Raising the ruins and mooring the ship…', () => w.buildCornucopia()],
      ['Lighting the fire line…', () => w.buildFire()],
    ] : [
      ['Shaping the land…', () => w.buildHeights()],
      ['Carving rivers and lakes…', () => w.buildTerrain()],
      ['Filling the water…', () => w.buildWater()],
      ['Painting the sky…', () => w.buildSky()],
      ['Planting the forest…', () => w.buildTrees()],
      ['Scattering stones and undergrowth…', () => w.buildProps()],
      ['Growing the grass…', () => w.buildGrass()],
      ['Forging the Cornucopia…', () => w.buildCornucopia()],
      ['Lighting the fire line…', () => w.buildFire()],
    ];
    for (let i = 0; i < steps.length; i++) { progress(steps[i][0], i / steps.length); await frame(); steps[i][1](); }
    progress('Ready', 1);
    return w;
  }

  constructor(renderer, scene, quality, biome = 'forest') {
    this.renderer = renderer; this.scene = scene; this.q = quality; // 0 low, 1 med, 2 high
    this.biome = biome; this.root = new THREE.Group(); this.root.name = 'world-' + biome; scene.add(this.root);
    this.exactH = biome === 'desert' ? exactHeight : null;
    this.lakes = biome === 'desert' ? D_LAKES : LAKES; this.riverX = biome === 'desert' ? null : riverX;
    this.n1 = new Simplex2(rng(1337)); this.n2 = new Simplex2(rng(4242)); this.n3 = new Simplex2(rng(77));
    this.colliders = []; this.grid = new Map(); this.streams = [];
    const pm = new THREE.PMREMGenerator(renderer);
    this.envTex = pm.fromScene(new RoomEnvironment(renderer), 0.04).texture;
    this.berryBushes = []; this.shore = []; this.crateSpots = [];
  }

  dispose() {
    this.scene.remove(this.root);
    this.root.traverse(o => { if (o.geometry) o.geometry.dispose(); const m = o.material; if (m) (Array.isArray(m) ? m : [m]).forEach(x => x.dispose && x.dispose()); });
    if (this.motes) { this.motes.geometry.dispose(); }
  }

  // ---------- heights ----------
  rawHeight(x, z) {
    if (this.biome === 'desert') return desertHeight(this, x, z);
    const n = this.n1, d = Math.hypot(x, z);
    let h = 7 + n.fbm(x * 0.0035, z * 0.0035, 5) * 16;
    const r = 1 - Math.abs(n.fbm(x * 0.0022 + 40, z * 0.0022 - 17, 4));
    h += r * r * 20 - 6;
    h += n.fbm(x * 0.03, z * 0.03, 2) * 0.8;
    const plain = smoothstep(55, 170, d);
    h = lerp(4.5 + n.noise(x * 0.02, z * 0.02) * 0.5, h, plain);
    const e = Math.max(Math.abs(x), Math.abs(z));
    const m = smoothstep(370, 485, e);
    h += m * (55 + n.fbm(x * 0.01, z * 0.01, 3) * 30);
    const dr = Math.abs(x - riverX(z));
    const rv = (1 - smoothstep(7, 26, dr)) * (1 - m);
    h = lerp(h, -2.6 - 2.6 * (1 - smoothstep(3, 17, dr)), rv);
    for (const [lx, lz, lr] of LAKES) {
      const dl = Math.hypot(x - lx, z - lz) + n.noise(x * 0.03, z * 0.03) * 6;
      const k = 1 - smoothstep(lr * 0.55, lr * 1.05, dl);
      if (k > 0) h = lerp(h, -3.2 - 5.0 * (1 - smoothstep(0, lr * 0.62, dl)), k);
    }
    return h;
  }
  forestDensity(x, z) {
    const d = Math.hypot(x, z);
    return smoothstep(-0.3, 0.35, this.n2.fbm(x * 0.006, z * 0.006, 3)) * smoothstep(80, 140, d);
  }
  buildHeights() {
    const S = N + 1; this.H = new Float32Array(S * S);
    this.RH = null; // optional heights used only for drawing (the ground under the ship is not drawn up to the deck)
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) this.H[j * S + i] = this.rawHeight(-HALF + i * CELL, -HALF + j * CELL);
    if (this.biome === 'desert') { this.RH = new Float32Array(this.H); for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) { const x = -HALF + i * CELL, z = -HALF + j * CELL; if (nearShip(x, z)) this.RH[j * S + i] = desertHeight(this, x, z, false); } }
  }
  heightAt(x, z) {
    if (this.exactH) { const e = this.exactH(x, z); if (e !== null) return e; }
    const fx = clamp((x + HALF) / CELL, 0, N - 0.001), fz = clamp((z + HALF) / CELL, 0, N - 0.001);
    const i = fx | 0, j = fz | 0, tx = fx - i, tz = fz - j, S = N + 1, H = this.H;
    const a = H[j * S + i], b = H[j * S + i + 1], c = H[(j + 1) * S + i], d = H[(j + 1) * S + i + 1];
    return (a * (1 - tx) + b * tx) * (1 - tz) + (c * (1 - tx) + d * tx) * tz;
  }
  normalAt(x, z, out = new THREE.Vector3()) {
    const e = 1.5;
    return out.set(this.heightAt(x - e, z) - this.heightAt(x + e, z), 2 * e, this.heightAt(x, z - e) - this.heightAt(x, z + e)).normalize();
  }
  isWater(x, z) { return this.heightAt(x, z) < -0.35; }
  waterDepth(x, z) { return Math.max(0, -this.heightAt(x, z)); }

  // ---------- terrain ----------
  buildTerrain() {
    const S = N + 1, pos = new Float32Array(S * S * 3), col = new Float32Array(S * S * 3), uv = new Float32Array(S * S * 2);
    this.G = new Float32Array(S * S); // grass density
    const nrm = new THREE.Vector3(), c = new THREE.Color(), tmp = new THREE.Color();
    const C = {
      lush: srgb(.25, .44, .13), dry: srgb(.45, .52, .2), deep: srgb(.16, .27, .09), litter: srgb(.3, .25, .13),
      mud: srgb(.32, .26, .17), sand: srgb(.42, .38, .27), rock: srgb(.42, .41, .38), rock2: srgb(.55, .53, .49), dirt: srgb(.42, .34, .22),
    };
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
      const k = j * S + i, x = -HALF + i * CELL, z = -HALF + j * CELL, h = this.H[k];
      pos[k * 3] = x; pos[k * 3 + 1] = this.RH ? this.RH[k] : h; pos[k * 3 + 2] = z; uv[k * 2] = i / N; uv[k * 2 + 1] = j / N;
      this.normalAt(x, z, nrm);
      if (this.biome === 'desert') { this.G[k] = desertColor(this, x, z, h, nrm, c); col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b; continue; }
      const v = this.n3.fbm(x * 0.02, z * 0.02, 3), fd = this.forestDensity(x, z), d = Math.hypot(x, z);
      c.copy(C.lush).lerp(C.dry, smoothstep(-0.2, 0.6, v) * 0.7);
      c.lerp(C.deep, fd * 0.6); c.lerp(tmp.copy(C.litter), fd * smoothstep(0, 0.5, this.n3.noise(x * 0.05, z * 0.05)) * 0.55);
      let g = 1 - fd * 0.45;
      if (d < 48) { const t = (1 - smoothstep(20, 48, d)) * 0.75; c.lerp(C.dirt, t); g *= 1 - t; }
      const wet = 1 - smoothstep(0.2, 1.6, h); c.lerp(C.mud, wet); g *= 1 - wet;
      if (h < -0.4) { c.copy(C.sand); g = 0; }
      const rk = smoothstep(0.86, 0.68, nrm.y) + smoothstep(35, 55, h);
      if (rk > 0) { c.lerp(v > 0 ? C.rock : C.rock2, clamp(rk, 0, 1)); g *= 1 - clamp(rk, 0, 1); }
      if (this.biome === 'dread') { dreadTint(this, x, z, h, c); g *= 0.55; }
      this.G[k] = clamp(g, 0, 1);
      col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b;
    }
    const idx = new Uint32Array(N * N * 6); let t = 0;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const a = j * S + i, b = a + 1, cc = a + S, dd = cc + 1;
      idx[t++] = a; idx[t++] = cc; idx[t++] = b; idx[t++] = b; idx[t++] = cc; idx[t++] = dd;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.computeVertexNormals();

    // Height + grass-density texture for grass/water shaders
    const hd = new Uint16Array(S * S * 2);
    for (let k = 0; k < S * S; k++) { hd[k * 2] = THREE.DataUtils.toHalfFloat(this.RH ? this.RH[k] : this.H[k]); hd[k * 2 + 1] = THREE.DataUtils.toHalfFloat(this.G[k]); }
    this.hTex = new THREE.DataTexture(hd, S, S, THREE.RGFormat, THREE.HalfFloatType);
    this.hTex.minFilter = this.hTex.magFilter = THREE.LinearFilter; this.hTex.needsUpdate = true;

    this.detailTex = makeDetailTexture();
    const bumpTex = this.detailTex.clone(); bumpTex.repeat.set(150, 150); bumpTex.needsUpdate = true;
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0, bumpMap: bumpTex, bumpScale: 3.5 });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = U.time; sh.uniforms.uZone = U.zone; sh.uniforms.uDetail = { value: this.detailTex }; sh.uniforms.uDay = U.day; sh.uniforms.uDesert = { value: this.biome === 'desert' ? 1 : 0 };
      sh.vertexShader = 'varying vec3 vWP;\nvarying vec3 vWN;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvWP = (modelMatrix * vec4(transformed,1.0)).xyz;\nvWN = normalize(mat3(modelMatrix) * objectNormal);');
      sh.fragmentShader = 'uniform float uTime;\nuniform float uZone;\nuniform float uDay;\nuniform float uDesert;\nuniform sampler2D uDetail;\nvarying vec3 vWP;\nvarying vec3 vWN;\n' + sh.fragmentShader
        .replace('#include <color_fragment>', `#include <color_fragment>
          float dt1 = texture2D(uDetail, vWP.xz * 0.11).r, dt2 = texture2D(uDetail, vWP.xz * 0.013).g;
          diffuseColor.rgb *= 0.78 + 0.32 * dt1 + 0.18 * (dt2 - 0.5);
          float g1 = texture2D(uDetail, vWP.xz * 0.55).r, g2 = texture2D(uDetail, vWP.xz * 1.9 + 0.37).r;
          diffuseColor.rgb *= (0.9 + 0.2 * g1) * (0.9 + 0.18 * g2);
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.08, 1.05, 0.85), smoothstep(0.55, 0.8, texture2D(uDetail, vWP.xz * 0.035).g) * 0.5);
          // rock strata on cliffs and steep slopes
          float slope = 1.0 - clamp(vWN.y, 0.0, 1.0);
          float strata = texture2D(uDetail, vec2(vWP.x * 0.04 + vWP.z * 0.03, vWP.y * 0.35)).r * 0.6 + texture2D(uDetail, vWP.xz * 0.3 + vWP.y * 0.2).g * 0.4;
          vec3 rockCol = mix(vec3(0.33, 0.31, 0.29), vec3(0.55, 0.53, 0.49), strata) * (0.8 + 0.3 * sin(vWP.y * 2.6 + strata * 5.0) * 0.5);
          rockCol *= mix(vec3(1.0), vec3(1.45, 0.98, 0.66), uDesert); // sandstone in the desert
          diffuseColor.rgb = mix(diffuseColor.rgb, rockCol, smoothstep(0.22, 0.42, slope));
          float burnt = smoothstep(uZone, uZone + 6.0, length(vWP.xz));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05, 0.045, 0.04) * (0.7 + dt1 * 0.6), burnt * 0.95);
          float wdp = clamp(-vWP.y, 0.0, 10.0);
          if (wdp > 0.02) {
            vec3 bedC = mix(vec3(0.46, 0.41, 0.3), vec3(0.24, 0.26, 0.19), smoothstep(0.4, 3.5, wdp + (g1 - 0.5) * 1.5)) * (0.72 + 0.5 * dt1);
            diffuseColor.rgb = mix(diffuseColor.rgb, bedC, smoothstep(0.02, 0.5, wdp));
            diffuseColor.rgb *= mix(vec3(1.0), vec3(0.5, 0.78, 0.8), smoothstep(0.3, 7.0, wdp));
          }`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          float emb = smoothstep(uZone + 2.0, uZone + 10.0, length(vWP.xz)) * smoothstep(0.62, 0.9, texture2D(uDetail, vWP.xz * 0.21 + vec2(uTime*0.01)).r);
          totalEmissiveRadiance += vec3(1.0, 0.28, 0.04) * emb * (0.6 + 0.4 * sin(uTime * 3.0 + vWP.x));
          if (vWP.y < -0.15) {
            vec2 cq = vWP.xz * 0.85;
            float ca = sin(cq.x + sin(cq.y * 1.3 + uTime * 0.9) * 1.3 + uTime * 0.6) + sin(cq.y * 1.1 + sin(cq.x * 1.2 - uTime * 0.7) * 1.3 - uTime * 0.5);
            float cb = sin((cq.x + cq.y) * 0.8 + sin(cq.x * 0.7 + uTime) * 1.1 - uTime * 0.4);
            float caus = pow(1.0 - clamp(abs(ca) * 0.5, 0.0, 1.0), 6.0) + pow(1.0 - clamp(abs(cb), 0.0, 1.0), 8.0) * 0.5;
            float wd2 = -vWP.y;
            totalEmissiveRadiance += vec3(0.55, 0.85, 0.8) * caus * 0.32 * uDay * exp(-wd2 * 0.22) * smoothstep(0.15, 0.7, wd2);
          }`);
    };
    this.terrain = new THREE.Mesh(geo, mat);
    this.terrain.receiveShadow = true;
    this.root.add(this.terrain);

    // shoreline points (for bots finding water) & crate spots
    const r = rng(555);
    for (let z = -PLAY; z < PLAY; z += 9) for (let x = -PLAY; x < PLAY; x += 9) {
      const h = this.heightAt(x, z);
      if (h < -0.4 && h > -1.3) this.shore.push([x, z]);
    }
    let tries = 0;
    while (this.crateSpots.length < 72 && tries++ < 5000) {
      const x = (r() * 2 - 1) * 440, z = (r() * 2 - 1) * 440;
      if (Math.hypot(x, z) < 110) continue;
      const h = this.heightAt(x, z); if (h < 1 || h > 40) continue;
      if (this.normalAt(x, z).y < 0.85) continue;
      if (this.crateSpots.some(([a, b]) => Math.hypot(a - x, b - z) < 45)) continue;
      this.crateSpots.push([x, z]);
    }
  }

  // ---------- water ----------
  buildWater() {
    const geo = new THREE.PlaneGeometry(SIZE, SIZE, 1, 1); geo.rotateX(-Math.PI / 2);
    this.waterMat = new THREE.ShaderMaterial({
      transparent: true, side: THREE.DoubleSide,
      uniforms: {
        uTime: U.time, uH: { value: this.hTex }, uSun: { value: new THREE.Vector3(0, 1, 0) }, uSunI: { value: 1 },
        uSky: { value: new THREE.Color(0.6, 0.75, 0.85) }, uTint: { value: new THREE.Vector3(1, 1, 1) }, uFog: { value: new THREE.Color() }, uFogNear: { value: 30 }, uFogFar: { value: 340 }, uLight: { value: 1 },
      },
      vertexShader: `varying vec3 vWP; varying float vDepth;
        void main(){ vec4 w = modelMatrix * vec4(position,1.0); vWP = w.xyz; vec4 mv = viewMatrix * w; vDepth = -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform float uTime; uniform sampler2D uH; uniform vec3 uSun; uniform float uSunI; uniform vec3 uSky; uniform vec3 uFog; uniform float uFogNear; uniform float uFogFar; uniform float uLight; uniform vec3 uTint;
        varying vec3 vWP; varying float vDepth;
        void main(){
          vec2 uv = (vWP.xz + ${HALF.toFixed(1)}) / ${SIZE.toFixed(1)} * ${(N / (N + 1)).toFixed(6)} + ${(0.5 / (N + 1)).toFixed(6)};
          float h = texture2D(uH, uv).r;
          float depth = clamp(-h / 5.0, 0.0, 1.0);
          vec2 p = vWP.xz;
          float dx = cos(p.x*0.35 + uTime*1.2)*0.35*cos(p.y*0.3 - uTime*0.9) + cos((p.x+p.y)*0.6 + uTime*1.7)*0.3 + cos(p.x*1.3 - uTime*2.0)*0.12;
          float dz = -sin(p.x*0.35 + uTime*1.2)*sin(p.y*0.3 - uTime*0.9)*0.3 + cos((p.x+p.y)*0.6 + uTime*1.7)*0.3 + cos(p.y*1.1 + uTime*1.6)*0.12;
          vec3 N = normalize(vec3(-dx*0.12, 1.0, -dz*0.12));
          vec3 V = normalize(cameraPosition - vWP);
          if (!gl_FrontFacing) {
            float win = smoothstep(0.7, 0.96, abs(V.y));
            vec3 uc = mix(vec3(0.04, 0.2, 0.22) * uLight, uSky * 1.3 + vec3(0.12, 0.16, 0.14) * uLight, win);
            uc += vec3(0.85, 1.0, 0.95) * pow(abs(dx * 0.6 + dz * 0.4), 3.0) * 0.35 * uLight * (0.3 + win);
            uc = mix(uc, uFog, smoothstep(uFogNear, uFogFar, vDepth));
            gl_FragColor = vec4(uc * 1.5, 0.95);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
            return;
          }
          float fres = pow(1.0 - max(dot(N, V), 0.0), 3.0);
          vec3 col = mix(vec3(0.16, 0.36, 0.3), vec3(0.03, 0.12, 0.15), depth) * uLight * uTint;
          col = mix(col, uSky, fres * 0.65);
          float spec = pow(max(dot(reflect(-uSun, N), V), 0.0), 90.0) * uSunI;
          col += vec3(1.0, 0.95, 0.85) * spec * 1.6;
          float foam = (1.0 - smoothstep(0.0, 0.07, depth)) * (0.6 + 0.4*sin(uTime*2.0 + p.x*0.8 + p.y*0.6));
          col = mix(col, vec3(0.85) * uLight, foam * 0.5);
          float a = mix(0.45, 0.93, smoothstep(0.0, 0.5, depth)) + fres * 0.15;
          float f = smoothstep(uFogNear, uFogFar, vDepth);
          gl_FragColor = vec4(mix(col * 1.9, uFog * 1.9, f), a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.water = new THREE.Mesh(geo, this.waterMat);
    this.water.position.y = 0; this.water.renderOrder = 2;
    this.root.add(this.water);
  }

  // ---------- sky + lights ----------
  buildSky() {
    this.sky = new Sky(); this.sky.scale.setScalar(4500);
    const su = this.sky.material.uniforms;
    su.turbidity.value = this.biome === 'desert' ? 9 : 5; su.rayleigh.value = this.biome === 'desert' ? 1.0 : 1.4; su.mieCoefficient.value = 0.004; su.mieDirectionalG.value = 0.82;
    this.root.add(this.sky);
    // stars
    const sp = new Float32Array(1800 * 3), r = rng(9);
    for (let i = 0; i < 1800; i++) {
      const u = r() * 2 - 1, th = r() * Math.PI * 2, s = Math.sqrt(1 - u * u);
      sp[i * 3] = Math.cos(th) * s * 4000; sp[i * 3 + 1] = Math.abs(u) * 4000; sp[i * 3 + 2] = Math.sin(th) * s * 4000;
    }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
    this.stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xffffff, size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false }));
    this.root.add(this.stars);

    this.hemi = new THREE.HemisphereLight(0xcfe6ff, 0x3a4a22, 1.2);
    this.root.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff1d6, 3.2);
    const shadows = this.q > 0;
    this.sun.castShadow = shadows;
    const ss = this.q === 2 ? 4096 : 2048;
    this.sun.shadow.mapSize.set(ss, ss);
    const sc = this.sun.shadow.camera; sc.left = -75; sc.right = 75; sc.top = 75; sc.bottom = -75; sc.near = 1; sc.far = 400;
    this.sun.shadow.radius = 3;
    this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.6;
    this.root.add(this.sun); this.root.add(this.sun.target);
    this.scene.fog = new THREE.Fog(0x9fb5a6, 30, 340);
    this.sunDir = new THREE.Vector3();
    this.fireLight = new THREE.PointLight(0xff6a20, 0, 90, 1.6);
    this.root.add(this.fireLight);
    this.setTime(0.32, new THREE.Vector3());
  }
  // tod 0..1 (0.25 sunrise, 0.5 noon, 0.75 sunset)
  setTime(tod, focus) {
    const a = (tod - 0.25) * Math.PI * 2;
    const el = Math.sin(a), az = Math.cos(a);
    this.sunDir.set(az * 0.8, el, 0.45).normalize();
    const day = smoothstep(-0.08, 0.2, el), dusk = smoothstep(0.35, 0.0, Math.abs(el)) * 0.9;
    if (this.biome === 'dread') { this.sunDir.copy(lightDirTmp.set(0, -1, 0)); return dreadTime(this, day, focus, U); }
    this.dayFactor = day; U.day.value = day;
    this.sky.material.uniforms.sunPosition.value.copy(this.sunDir);
    this.stars.material.opacity = smoothstep(0.1, -0.15, el) * 0.9;
    // sun or moon
    const lightDir = el > -0.05 ? this.sunDir : this.sunDir.clone().negate();
    this.sun.intensity = el > -0.05 ? 3.4 * day : 0.5;
    this.sun.color.setRGB(1, lerp(0.95, 0.6, dusk), lerp(0.85, 0.4, dusk));
    if (el <= -0.05) this.sun.color.setRGB(0.55, 0.65, 1.0);
    this.hemi.intensity = lerp(0.25, 1.25, day);
    this.hemi.color.setRGB(lerp(0.35, 0.8, day), lerp(0.4, 0.9, day), lerp(0.6, 1, day));
    const fog = this.scene.fog.color;
    fog.setRGB(lerp(0.035, 0.62, day), lerp(0.05, 0.71, day), lerp(0.08, 0.68, day));
    fog.lerp(new THREE.Color(0.85, 0.55, 0.35), dusk * day * 0.45);
    this.scene.fog.far = lerp(170, 340, day);
    if (this.biome === 'desert') { this.waterMat.uniforms.uTint.value.set(0.55, 1.35, 1.45); fog.lerp(new THREE.Color(0.86, 0.72, 0.55), 0.55 * day); this.scene.fog.far = lerp(190, 420, day); this.hemi.groundColor.setRGB(0.55, 0.42, 0.28); }
    this.renderer.toneMappingExposure = lerp(0.62, 0.5, day);
    this.sun.position.copy(focus).addScaledVector(lightDir, 180);
    this.sun.target.position.copy(focus);
    // water uniforms
    const wu = this.waterMat.uniforms;
    wu.uSun.value.copy(lightDir); wu.uSunI.value = el > 0 ? day : 0.15; wu.uFog.value.copy(fog);
    wu.uFogFar.value = this.scene.fog.far; wu.uLight.value = lerp(0.25, 1, day);
    wu.uSky.value.setRGB(lerp(0.05, 0.55, day), lerp(0.07, 0.7, day), lerp(0.12, 0.85, day));
    if (this.biome === 'desert') wu.uSky.value.multiplyScalar(0.62);
    if (this.grassMat) { const gu = this.grassMat.uniforms; gu.uLight.value = lerp(0.22, 1, day); gu.uFog.value.copy(fog); gu.uFogFar.value = this.scene.fog.far; }
  }

  // ---------- colliders ----------
  addCollider(x, z, r, top = 99, kind = 'r') {
    const c = { x, z, r, top, kind, base: this.heightAt(x, z) }; this.colliders.push(c);
    const k = ((Math.floor(x / 10) + 100) * 1000) + Math.floor(z / 10) + 100;
    if (!this.grid.has(k)) this.grid.set(k, []);
    this.grid.get(k).push(c);
    return c;
  }
  removeCollider(c) {
    const i = this.colliders.indexOf(c); if (i >= 0) this.colliders.splice(i, 1);
    const k = ((Math.floor(c.x / 10) + 100) * 1000) + Math.floor(c.z / 10) + 100, g = this.grid.get(k);
    if (g) { const j = g.indexOf(c); if (j >= 0) g.splice(j, 1); }
  }
  nearestTree(x, z, maxD) {
    let best = null, bd = maxD;
    const gx = Math.floor(x / 10), gz = Math.floor(z / 10), span = Math.ceil(maxD / 10);
    for (let a = -span; a <= span; a++) for (let b = -span; b <= span; b++) {
      const l = this.grid.get(((gx + a + 100) * 1000) + gz + b + 100); if (!l) continue;
      for (const c of l) { if (c.kind !== 't') continue; const d = Math.hypot(c.x - x, c.z - z) - c.r; if (d < bd) { bd = d; best = c; } }
    }
    return best;
  }
  // a small campfire: logs + stones (positioned) and flames/smoke (world-space instanced billboards)
  makeCampfire(x, z) {
    const y = this.heightAt(x, z), root = new THREE.Group(), logs = new THREE.Group();
    const wood = new THREE.MeshStandardMaterial({ color: 0x4a3020, roughness: 0.9 }), char = new THREE.MeshStandardMaterial({ color: 0x1a1410, roughness: 1, emissive: 0x401000 });
    for (let i = 0; i < 4; i++) { const l = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.9, 8), i % 2 ? wood : char); l.rotation.set(Math.PI / 2 - 0.35, i * Math.PI / 2, 0); l.position.y = 0.15; logs.add(l); }
    const stone = new THREE.MeshStandardMaterial({ color: 0x77736c, roughness: 0.95 });
    for (let i = 0; i < 9; i++) { const s = new THREE.Mesh(new THREE.DodecahedronGeometry(0.11, 1), stone); const a = i / 9 * Math.PI * 2; s.position.set(Math.cos(a) * 0.55, 0.05, Math.sin(a) * 0.55); logs.add(s); }
    logs.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    logs.position.set(x, y, z); root.add(logs);
    const mk = (mat, n, sc, rise) => {
      const geo = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0), seeds = new Float32Array(n);
      for (let i = 0; i < n; i++) seeds[i] = Math.random();
      geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 1));
      const m = new THREE.InstancedMesh(geo, mat, n); m.frustumCulled = false;
      const mm = new THREE.Matrix4();
      for (let i = 0; i < n; i++) { const s = sc * (0.7 + Math.random() * 0.5); mm.makeScale(s, s, s).setPosition(x + (Math.random() - 0.5) * 0.25, y + (rise ? 0 : 0.05), z + (Math.random() - 0.5) * 0.25); m.setMatrixAt(i, mm); }
      root.add(m);
    };
    mk(this.flameMat, 4, 0.75, false); mk(this.smokeMat, 5, 2.2, true);
    root.userData.pos = new THREE.Vector3(x, y + 0.6, z);
    return root;
  }
  near(x, z, fn) {
    const gx = Math.floor(x / 10), gz = Math.floor(z / 10);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const l = this.grid.get(((gx + a + 100) * 1000) + gz + b + 100); if (l) for (const c of l) fn(c);
    }
  }
  collide(p, rad) {
    this.near(p.x, p.z, (c) => {
      if (p.y > c.top) return;
      const dx = p.x - c.x, dz = p.z - c.z, d2 = dx * dx + dz * dz, rr = c.r + rad;
      if (d2 < rr * rr && d2 > 1e-6) { const d = Math.sqrt(d2), k = (rr - d) / d; p.x += dx * k; p.z += dz * k; }
    });
    p.x = clamp(p.x, -PLAY - 15, PLAY + 15); p.z = clamp(p.z, -PLAY - 15, PLAY + 15);
  }
  // segment vs collider cylinders; returns t in [0,1] or -1
  segHit(a, b, pad = 0) {
    let best = -1;
    const mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2;
    this.near(mx, mz, (c) => {
      const dx = b.x - a.x, dz = b.z - a.z, fx = a.x - c.x, fz = a.z - c.z;
      const A = dx * dx + dz * dz; if (A < 1e-8) return;
      const rr = c.r + pad;
      const B = 2 * (fx * dx + fz * dz), C = fx * fx + fz * fz - rr * rr;
      if (C < 0) return; // segment starts inside (e.g. pivot touching a trunk): ignore
      const disc = B * B - 4 * A * C; if (disc < 0) return;
      const t = (-B - Math.sqrt(disc)) / (2 * A);
      if (t < 0 || t > 1) return;
      const y = a.y + (b.y - a.y) * t; if (y > c.top) return;
      if (best < 0 || t < best) best = t;
    });
    return best;
  }

  // ---------- trees ----------
  buildTrees() {
    if (this.biome === 'desert') return buildDesertTrees(this);
    const r = rng(99), n = this.n3, S = 6.6;
    const pines = [], oaks = [], birches = [];
    for (let gz = 0; gz < SIZE / S; gz++) for (let gx = 0; gx < SIZE / S; gx++) {
      const x = -HALF + (gx + r()) * S, z = -HALF + (gz + r()) * S;
      if (Math.abs(x) > 478 || Math.abs(z) > 478) continue;
      const h = this.heightAt(x, z); if (h < 0.9) continue;
      if (this.normalAt(x, z).y < 0.76) continue;
      const fd = this.forestDensity(x, z) * (1 - smoothstep(40, 75, h));
      if (r() > fd * 0.78 + (Math.hypot(x, z) > 120 ? 0.025 : 0)) continue;
      const s = 0.85 + r() * 0.55, ry = r() * Math.PI * 2;
      const t = { x, y: h - 0.2, z, s, ry, tx: (r() - 0.5) * 0.06, tz: (r() - 0.5) * 0.06 };
      const kind = h > 26 || n.noise(x * 0.004, z * 0.004) > 0.25 ? (r() < 0.8 ? 0 : 1) : (h < 4 && r() < 0.45 ? 2 : (r() < 0.25 ? 0 : (r() < 0.2 ? 2 : 1)));
      const v = r();
      if (kind === 0) { t.c = [lerp(.75, 1.1, v), lerp(.85, 1.1, v), lerp(.8, 1, v)]; pines.push(t); this.addCollider(x, z, 0.32 * s, h + 9 * s, 't'); }
      else if (kind === 1) { t.c = [lerp(.8, 1.2, v), lerp(.85, 1.15, v), lerp(.7, 1, v)]; oaks.push(t); this.addCollider(x, z, 0.42 * s, h + 5.5 * s, 't'); }
      else { t.c = [lerp(.95, 1.25, v), lerp(.95, 1.15, v), lerp(.7, .9, v)]; birches.push(t); this.addCollider(x, z, 0.22 * s, h + 8 * s, 't'); }
    }
    this.treeCount = pines.length + oaks.length + birches.length;
    const R = [180, 260, 340][this.q];
    const BT = natureTex('bark'), LT = natureTex('leaf');
    const bark = inject(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, map: BT, bumpMap: BT, bumpScale: 4 }));
    const leaf = inject(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, map: LT, bumpMap: LT, bumpScale: 3 }), { wind: 0.022, collapse: true });
    const g = treeGeos(this.n3, false), lo = treeGeos(this.n3, true);
    const lodR = [60, 95, 130][this.q];
    if (this.biome === 'dread') { bark.color.setRGB(0.55, 0.5, 0.48); leaf.color.setRGB(0.22, 0.2, 0.16); }
    const add = (k, mat, list) => this.streams.push(new Stream(this.root, g[k], mat, list, R, { shadow: this.q > 0, lodGeo: lo[k], lodR }));
    const keep = (l, f) => this.biome === 'dread' ? l.filter((t, i) => ((i * 2654435761) >>> 0) % 100 < f * 100) : l;
    const plain = (l) => l.map(t => ({ ...t, c: [1, 1, 1] }));
    add('pineTrunk', bark, plain(pines)); add('pineLeaf', leaf, keep(pines, 0.45));
    add('oakTrunk', bark, plain(oaks)); add('oakLeaf', leaf, keep(oaks, 0.15));
    add('birchTrunk', bark, plain(birches)); add('birchLeaf', leaf, keep(birches, 0.1));
  }

  // ---------- rocks, bushes, ferns, logs, mushrooms, berry bushes ----------
  buildProps() {
    if (this.biome === 'desert') return buildDesertProps(this);
    if (this.biome === 'dread') buildDreadProps(this);
    const r = rng(31), n = this.n3;
    const rocks = [], ferns = [], bushes = [], shrooms = [], logs = [], pebbles = [], twigs = [], leaves = [];
    for (let i = 0; i < 900; i++) {
      const x = (r() * 2 - 1) * 485, z = (r() * 2 - 1) * 485, h = this.heightAt(x, z);
      if (Math.hypot(x, z) < 60 || h < -2) continue;
      const big = Math.max(Math.abs(x), Math.abs(z)) > 380 || r() < 0.15;
      const s = big ? 1.6 + r() * 3 : 0.4 + r() * 1.1;
      const g = 0.85 + r() * 0.25;
      rocks.push({ x, y: h - s * 0.25, z, s, sy: s * (0.55 + r() * 0.4), sx: s, sz: s * (0.8 + r() * 0.4), ry: r() * 6.3, c: [g, g, g * 0.97] });
      if (s > 0.7) this.addCollider(x, z, s * 0.85, h + s * 0.7);
    }
    // a few boulders near the cornucopia for cover
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + 0.3, d = 62 + r() * 18, x = Math.cos(a) * d, z = Math.sin(a) * d, s = 1.6 + r() * 1.4, h = this.heightAt(x, z);
      rocks.push({ x, y: h - s * 0.2, z, s, sy: s * 0.8, sx: s, sz: s * 1.1, ry: r() * 6.3, c: [0.9, 0.9, 0.88] });
      this.addCollider(x, z, s * 0.9, h + s * 0.8);
    }
    for (let i = 0; i < 9000; i++) {
      const x = (r() * 2 - 1) * 480, z = (r() * 2 - 1) * 480, h = this.heightAt(x, z);
      if (h < 0.5 || h > 45) continue;
      const fd = this.forestDensity(x, z);
      const roll = r();
      if (roll < 0.55) { if (r() > fd + 0.1) continue; const s = 0.6 + r() * 0.8, v = r(); ferns.push({ x, y: h, z, s, ry: r() * 6.3, c: [lerp(.8, 1.15, v), lerp(.9, 1.1, v), .9] }); }
      else if (roll < 0.85) { if (r() > fd * 0.7 + 0.15) continue; const s = 0.7 + r() * 0.9, v = r(); bushes.push({ x, y: h - 0.15, z, s, sy: s * 0.8, ry: r() * 6.3, c: [lerp(.75, 1.1, v), lerp(.85, 1.1, v), lerp(.7, .95, v)] }); }
      else if (roll < 0.97) { if (r() > fd) continue; const s = 0.6 + r() * 0.9, v = r(); shrooms.push({ x, y: h, z, s, ry: r() * 6.3, c: v < 0.6 ? [1, .25, .2] : [.95, .8, .6] }); }
      else if (logs.length < 160 && fd > 0.3) { const s = 0.8 + r() * 0.5; logs.push({ x, y: h + 0.25 * s, z, s, ry: r() * 6.3, tz: Math.PI / 2, c: [1, 1, 1] }); }
    }
    const g = propGeos(this.n3);
    const RT = natureTex('rock');
    const rockMat = inject(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, map: RT, bumpMap: RT, bumpScale: 5 }), { burn: '0.06,0.055,0.05' });
    const bushMat = inject(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }), { wind: 0.04, collapse: true });
    const plainMat = inject(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, map: natureTex('bark'), bumpMap: natureTex('bark'), bumpScale: 2 }));
    const Rs = [100, 140, 180][this.q];
    this.streams.push(new Stream(this.root, g.rock, rockMat, rocks, [220, 300, 340][this.q]));
    this.streams.push(new Stream(this.root, g.fern, bushMat, ferns, Rs * 0.8, { shadow: false }));
    this.streams.push(new Stream(this.root, g.bush, bushMat, bushes, Rs, { shadow: this.q === 2 }));
    this.streams.push(new Stream(this.root, g.shroom, plainMat, shrooms, 70, { shadow: false }));
    const rc = rng(808);
    for (let i = 0; i < 26000; i++) {
      const x = (rc() * 2 - 1) * 470, z = (rc() * 2 - 1) * 470, h = this.heightAt(x, z);
      if (h < 0.3 || h > 50) continue;
      const fd = this.forestDensity(x, z), roll = rc(), v = rc();
      if (roll < 0.35) { const s = 0.05 + rc() * 0.12, gr = 0.75 + v * 0.35; pebbles.push({ x, y: h - s * 0.2, z, s, sy: s * 0.6, ry: rc() * 6.3, c: [gr, gr * 0.98, gr * 0.93] }); }
      else if (roll < 0.6) { if (rc() > fd + 0.15) continue; const s = 0.4 + rc() * 0.8; twigs.push({ x, y: h + 0.02, z, s, ry: rc() * 6.3, tz: Math.PI / 2, c: [0.8 + v * 0.3, 0.75 + v * 0.25, 0.7] }); }
      else { if (rc() > fd + 0.05) continue; const s = 0.08 + rc() * 0.07; const k = rc(); leaves.push({ x, y: h + 0.015, z, s, ry: rc() * 6.3, tx: (rc() - 0.5) * 0.4, c: k < 0.4 ? [0.75, 0.45, 0.15] : k < 0.7 ? [0.6, 0.38, 0.18] : k < 0.85 ? [0.85, 0.65, 0.2] : [0.45, 0.5, 0.2] }); }
    }
    const clutterMat = inject(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }));
    const CR = [35, 55, 75][this.q];
    this.streams.push(new Stream(this.root, g.pebble, clutterMat, pebbles, CR, { shadow: false }));
    this.streams.push(new Stream(this.root, g.twig, clutterMat, twigs, CR, { shadow: false }));
    this.streams.push(new Stream(this.root, g.leaf, clutterMat, leaves, CR * 0.8, { shadow: false }));
    this.streams.push(new Stream(this.root, g.log, plainMat, logs, Rs));

    // Berry bushes (food). red = safe, blue = safe, purple-black = poisonous
    const bb = [], berries = [];
    for (let i = 0; i < 2000 && bb.length < 340; i++) {
      const x = (r() * 2 - 1) * 450, z = (r() * 2 - 1) * 450, h = this.heightAt(x, z);
      if (h < 0.8 || h > 35 || Math.hypot(x, z) < 70) continue;
      const roll = r(), type = roll < 0.45 ? 'red' : roll < 0.75 ? 'blue' : 'poison';
      const s = 0.9 + r() * 0.3;
      const bush = { x, y: h, z, type, s, has: true, regrow: 0, idx: berries.length };
      bb.push(bush);
      const col = type === 'red' ? [0.85, 0.08, 0.1] : type === 'blue' ? [0.18, 0.28, 0.85] : [0.18, 0.04, 0.22];
      for (let k = 0; k < 9; k++) {
        const a = r() * Math.PI * 2, rr = 0.45 + r() * 0.35, yy = 0.35 + r() * 0.6;
        berries.push({ x: x + Math.cos(a) * rr * s, y: h + yy * s, z: z + Math.sin(a) * rr * s, s: 0.055 + r() * 0.03, c: col });
      }
    }
    this.berryBushes = bb;
    const bbMesh = new THREE.InstancedMesh(g.bush, bushMat, bb.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion();
    bb.forEach((b, i) => { m.compose(new THREE.Vector3(b.x, b.y - 0.1, b.z), q.setFromEuler(new THREE.Euler(0, i, 0)), new THREE.Vector3(b.s, b.s * 0.85, b.s)); bbMesh.setMatrixAt(i, m); bbMesh.setColorAt(i, new THREE.Color(0.75, 0.9, 0.7)); });
    bbMesh.castShadow = true; bbMesh.receiveShadow = true; bbMesh.customDepthMaterial = bushMat.userData.depth;
    this.root.add(bbMesh);
    const berryMat = new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.0 });
    this.berryMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 6), berryMat, berries.length);
    this.berryMats = berries.map((b, i) => { const mm = new THREE.Matrix4().compose(new THREE.Vector3(b.x, b.y, b.z), q.identity(), new THREE.Vector3(b.s, b.s, b.s)); this.berryMesh.setMatrixAt(i, mm); this.berryMesh.setColorAt(i, new THREE.Color(...b.c)); return mm; });
    this.root.add(this.berryMesh);
  }
  setBerries(bush, on) {
    bush.has = on;
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let k = 0; k < 9; k++) this.berryMesh.setMatrixAt(bush.idx + k, on ? this.berryMats[bush.idx + k] : zero);
    this.berryMesh.instanceMatrix.needsUpdate = true;
  }

  // ---------- grass (GPU instanced, follows camera) ----------
  buildGrass() {
    const count = [50000, 120000, 200000][this.q], R = [30, 40, 50][this.q];
    // each instance is a small tuft of 3 blades fanned around a point (x/z in "blade width" units, y = height fraction)
    const bp = [], bi = [], blade = [[-0.5, 0], [0.5, 0], [-0.36, 0.45], [0.36, 0.45], [0, 1]];
    for (let k = 0; k < 3; k++) {
      const a = k * 2.094 + 0.4, ca = Math.cos(a), sa = Math.sin(a), o = bp.length / 3;
      for (const [x, y] of blade) { const out = 0.7 + y * 1.6; bp.push(x * ca + out * sa, y * (1 - k * 0.12), -x * sa + out * ca); }
      bi.push(o, o + 1, o + 2, o + 1, o + 3, o + 2, o + 2, o + 3, o + 4);
    }
    const base = new THREE.BufferGeometry();
    base.setAttribute('position', new THREE.BufferAttribute(new Float32Array(bp), 3));
    base.setIndex(bi);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = base.index; geo.attributes.position = base.attributes.position;
    const off = new Float32Array(count * 2), rnd = new Float32Array(count), r = rng(5);
    for (let i = 0; i < count; i++) { off[i * 2] = (r() * 2 - 1) * R; off[i * 2 + 1] = (r() * 2 - 1) * R; rnd[i] = r(); }
    geo.setAttribute('aOff', new THREE.InstancedBufferAttribute(off, 2));
    geo.setAttribute('aRnd', new THREE.InstancedBufferAttribute(rnd, 1));
    geo.instanceCount = count;
    this.grassMat = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: {
        uCenter: { value: new THREE.Vector2() }, uR: { value: R }, uH: { value: this.hTex }, uTime: U.time, uZone: U.zone,
        uLight: { value: 1 }, uFog: { value: new THREE.Color() }, uFogNear: { value: 30 }, uFogFar: { value: 340 }, uDead: { value: this.biome === 'dread' ? 1 : 0 },
      },
      vertexShader: `uniform vec2 uCenter; uniform float uR; uniform sampler2D uH; uniform float uTime; uniform float uZone; uniform float uDead;
        attribute vec2 aOff; attribute float aRnd; varying float vY; varying vec3 vCol; varying float vDepth;
        void main(){
          vec2 wp = aOff + floor((uCenter - aOff) / (2.0*uR) + 0.5) * 2.0 * uR;
          vec2 uv = (wp + ${HALF.toFixed(1)}) / ${SIZE.toFixed(1)} * ${(N / (N + 1)).toFixed(6)} + ${(0.5 / (N + 1)).toFixed(6)};
          vec4 t = texture2D(uH, uv);
          float dist = length(wp - uCenter);
          float show = step(aRnd, t.g * 1.05) * (1.0 - smoothstep(uR*0.62, uR, dist)) * (1.0 - step(uZone, length(wp))) * step(0.0, t.r);
          float r2 = fract(aRnd * 13.73), r3 = fract(aRnd * 91.31);
          float hgt = (0.13 + r2 * 0.2) * show;
          float ang = aRnd * 61.0, c = cos(ang), s = sin(ang);
          float bw = 0.035 + r3*0.02;
          vec3 p = position;
          vec3 lp = vec3((p.x*c - p.z*s) * bw, p.y*hgt, (p.x*s + p.z*c) * bw);
          float wind = sin(uTime*1.7 + wp.x*0.13 + wp.y*0.09)*0.6 + sin(uTime*3.3 + wp.x*0.5 + wp.y*0.3)*0.25;
          lp.x += wind * p.y*p.y * 0.28 * hgt; lp.z += wind * p.y*p.y * 0.14 * hgt;
          vec4 mv = viewMatrix * vec4(wp.x + lp.x, t.r + lp.y - 0.03, wp.y + lp.z, 1.0);
          gl_Position = projectionMatrix * mv;
          vY = p.y; vDepth = -mv.z;
          vec3 tip = mix(vec3(0.26, 0.46, 0.1), vec3(0.4, 0.52, 0.14), r2);
          if (r3 > 0.995) tip = r2 > 0.5 ? vec3(0.9, 0.75, 0.2) : vec3(0.55, 0.35, 0.8);
          vCol = mix(tip, vec3(0.2, 0.17, 0.11) * (0.6 + r2 * 0.6), uDead);
        }`,
      fragmentShader: `uniform float uLight; uniform vec3 uFog; uniform float uFogNear; uniform float uFogFar; uniform float uDead;
        varying float vY; varying vec3 vCol; varying float vDepth;
        void main(){
          vec3 base = mix(vec3(0.07, 0.15, 0.035), vec3(0.045, 0.04, 0.03), uDead);
          vec3 col = mix(base, vCol, smoothstep(0.0, 1.0, vY)) * uLight * mix(1.55, 0.8, uDead);
          col = mix(col, uFog * 1.9, smoothstep(uFogNear, uFogFar, vDepth));
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.grass = new THREE.Mesh(geo, this.grassMat);
    this.grass.frustumCulled = false;
    this.root.add(this.grass);
  }

  // ---------- cornucopia ----------
  buildCornucopia() {
    if (this.biome === 'desert') return buildDesertCenter(this);
    const pts = [[0, 0, 0], [5, 0.1, 0.4], [10, 0.6, 1.2], [14.5, 1.8, 1.6], [17.5, 3.6, 1.2], [18.2, 5.6, 0.2], [17, 6.6, -0.8], [15.6, 6.0, -1.0]].map(p => new THREE.Vector3(...p));
    const curve = new THREE.CatmullRomCurve3(pts);
    const SEG = 90, RAD = 40, frames = curve.computeFrenetFrames(SEG, false);
    const pos = [], idx = [], uvs = [];
    const rad = (t) => (4.4 * Math.pow(1 - t, 1.5) + 0.1) * (1 + 0.035 * Math.pow(Math.abs(Math.sin(t * Math.PI * 13)), 8));
    for (let i = 0; i <= SEG; i++) {
      const t = i / SEG, P = curve.getPointAt(t), Nn = frames.normals[i], B = frames.binormals[i], R = rad(t);
      for (let j = 0; j <= RAD; j++) {
        const v = j / RAD * Math.PI * 2, cx = Math.cos(v), sx = Math.sin(v);
        uvs.push(j / RAD, i / SEG);
        pos.push(P.x + R * (cx * Nn.x + sx * B.x), P.y + R * (cx * Nn.y + sx * B.y) + Math.max(R, rad(0) * (1 - t * 1.6)), P.z + R * (cx * Nn.z + sx * B.z));
      }
    }
    for (let i = 0; i < SEG; i++) for (let j = 0; j < RAD; j++) {
      const a = i * (RAD + 1) + j, b = a + RAD + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); geo.setIndex(idx); geo.computeVertexNormals();
    const gt = goldTextures();
    const gold = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 1, roughness: 0.32, side: THREE.DoubleSide, envMap: this.envTex, envMapIntensity: 1.25, map: gt.color, bumpMap: gt.bump, bumpScale: 2.2, roughnessMap: gt.rough });
    const horn = new THREE.Mesh(geo, gold);
    horn.castShadow = horn.receiveShadow = true;
    horn.position.set(-6, this.heightAt(0, 0) - 0.4, 0);
    this.root.add(horn);
    this.horn = horn;
    // colliders along the narrow back of the horn
    for (let i = 0.3; i <= 0.75; i += 0.06) {
      const P = curve.getPointAt(i);
      this.addCollider(P.x - 6, P.z, rad(i) * 0.95, 20, 'h');
    }
    // solid side walls along the open front of the horn: overlapping posts every metre on both sides, so nobody can walk through the gold
    { const L = curve.getLength(), tmp = new THREE.Vector3();
      for (let d = 0; d / L <= 0.34; d += 0.9) {
        const t = d / L, P = curve.getPointAt(t), T = curve.getTangentAt(t, tmp), R = rad(t);
        const sx = -T.z, sz = T.x, sl = Math.hypot(sx, sz) || 1;
        for (const k of [-1, 1]) {
          const ox = k * sx / sl, oz = k * sz / sl;
          this.addCollider(P.x - 6 + ox * R * 0.72, P.z + oz * R * 0.72, 0.6, 20, 'h');            // inner row: keeps you inside the horn
          this.addCollider(P.x - 6 + ox * (R - 0.2), P.z + oz * (R - 0.2), 0.32, 20, 'h');          // outer row: keeps you out of the gold
        }
      } }

    // spawn plates
    this.plates = [];
    const plateMat = new THREE.MeshStandardMaterial({ color: this.biome === 'dread' ? 0x3a3532 : 0x6f767c, metalness: 0.9, roughness: this.biome === 'dread' ? 0.55 : 0.35, envMap: this.envTex, envMapIntensity: this.biome === 'dread' ? 0.3 : 1 });
    const plateGeo = new THREE.CylinderGeometry(0.8, 0.9, 0.18, 32);
    const mouthX = -6;
    for (let i = 0; i < 24; i++) {
      const a = Math.PI + (i / 23 - 0.5) * (Math.PI * 2 / 3), x = mouthX + Math.cos(a) * 44, z = Math.sin(a) * 44, h = this.heightAt(x, z);
      const pl = new THREE.Mesh(plateGeo, plateMat); pl.position.set(x, h + 0.05, z); pl.receiveShadow = true; pl.castShadow = true;
      this.root.add(pl); this.plates.push({ x, z, y: h + 0.14, yaw: Math.atan2(mouthX - x, -z) });
    }
    // crates & barrels around the horn (cover)
    const crateMat = new THREE.MeshStandardMaterial({ color: 0x8a6239, roughness: 0.85 });
    const crateGeo = new RoundedBoxGeometry(1.2, 1.0, 1.2, 3, 0.08);
    const barrelMat = new THREE.MeshStandardMaterial({ color: 0x6b4a2c, roughness: 0.8 });
    const barrelGeo = new THREE.CylinderGeometry(0.45, 0.45, 1.1, 20);
    const r = rng(12);
    for (let i = 0; i < 14; i++) {
      const a = r() * Math.PI * 2, d = 9 + r() * 9, x = Math.cos(a) * d, z = Math.sin(a) * d;
      if (x < 12 && x > -8 && Math.abs(z) < 6) continue;
      const h = this.heightAt(x, z), barrel = r() < 0.4;
      const m = new THREE.Mesh(barrel ? barrelGeo : crateGeo, barrel ? barrelMat : crateMat);
      m.position.set(x, h + (barrel ? 0.55 : 0.5), z); m.rotation.y = r() * 3; m.castShadow = m.receiveShadow = true;
      this.root.add(m); this.addCollider(x, z, barrel ? 0.5 : 0.75, h + 1.05, 'h');
      if (!barrel && r() < 0.5) { const m2 = m.clone(); m2.position.y += 1.0; m2.rotation.y += 0.5; this.root.add(m2); }
    }
  }

  // ---------- fire ring (the closing zone) ----------
  buildFire() {
    const count = [220, 360, 480][this.q];
    const flameGeo = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
    const noise = `float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
      float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }`;
    const vs = (rise) => `uniform float uTime; attribute float aSeed; varying vec2 vUv; varying float vSeed; varying float vLife;
      void main(){
        vec3 c = (instanceMatrix * vec4(0.0,0.0,0.0,1.0)).xyz; float sc = length(instanceMatrix[0].xyz);
        vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        float life = fract(uTime * ${rise ? '0.06' : '0.0'} + aSeed);
        vLife = life;
        vec3 p = c + right * position.x * sc * ${rise ? '(1.0 + life*1.5)' : '1.0'} + vec3(0.0, position.y * sc * ${rise ? '1.0' : '1.7'} ${rise ? '+ life * 38.0 + 3.0' : ''}, 0.0);
        ${rise ? 'p.x += sin(uTime*0.3 + aSeed*10.0) * life * 8.0;' : ''}
        vUv = uv; vSeed = aSeed;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`;
    this.flameMat = new THREE.ShaderMaterial({
      uniforms: { uTime: U.time }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      vertexShader: vs(false),
      fragmentShader: `uniform float uTime; varying vec2 vUv; varying float vSeed; varying float vLife; ${noise}
        void main(){
          vec2 uv = vUv;
          float n = vn(vec2(uv.x*4.0 + vSeed*20.0, uv.y*3.0 - uTime*3.2 + vSeed*9.0)) * 0.6 + vn(vec2(uv.x*9.0, uv.y*7.0 - uTime*5.0)) * 0.4;
          float shape = 1.0 - abs(uv.x - 0.5) * 2.0 * (0.7 + uv.y * 1.2) - uv.y * 0.95 + n * 0.6 - 0.18;
          float a = smoothstep(0.0, 0.3, shape);
          vec3 col = mix(vec3(0.9, 0.18, 0.02), vec3(1.0, 0.85, 0.35), smoothstep(0.15, 0.7, shape));
          gl_FragColor = vec4(col * a * 1.6, a);
        }`,
    });
    this.smokeMat = new THREE.ShaderMaterial({
      uniforms: { uTime: U.time }, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: vs(true),
      fragmentShader: `uniform float uTime; varying vec2 vUv; varying float vSeed; varying float vLife; ${noise}
        void main(){
          float d = length(vUv - 0.5) * 2.0;
          float n = vn(vUv * 3.0 + vSeed * 7.0 + uTime * 0.1);
          float a = (1.0 - smoothstep(0.3, 1.0, d + n * 0.4)) * smoothstep(0.0, 0.15, vLife) * (1.0 - vLife) * 0.55;
          gl_FragColor = vec4(vec3(0.12, 0.11, 0.1) + vLife * 0.15, a);
        }`,
    });
    const mk = (mat, n) => {
      const geo = flameGeo.clone(); const seeds = new Float32Array(n); const r = rng(3 + n);
      for (let i = 0; i < n; i++) seeds[i] = r();
      geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 1));
      const m = new THREE.InstancedMesh(geo, mat, n); m.frustumCulled = false; m.count = 0; this.root.add(m); return m;
    };
    this.flames = mk(this.flameMat, count);
    this.smoke = mk(this.smokeMat, Math.floor(count / 4));
  }
  updateFire(R, cam) {
    const show = R < 700;
    const fl = this.flames, sm = this.smoke;
    if (!show) { fl.count = 0; sm.count = 0; this.fireLight.intensity = 0; return 999; }
    const dc = Math.hypot(cam.x, cam.z), distToRing = Math.abs(dc - R);
    const ang = Math.atan2(cam.z, cam.x);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
    const place = (mesh, n, spacing, scale, jitter) => {
      const dA = spacing / R, base = Math.round(ang / dA);
      for (let k = 0; k < n; k++) {
        const gi = base + k - (n >> 1), a = gi * dA;
        const h1 = Math.abs(Math.sin(gi * 12.9898) * 43758.5453) % 1;
        const rr = R + (h1 - 0.5) * jitter;
        const x = Math.cos(a) * rr, z = Math.sin(a) * rr;
        const sc = scale * (0.7 + h1 * 0.6);
        p.set(x, this.heightAt(x, z) - 0.3, z); s.set(sc, sc, sc);
        m.compose(p, q, s); mesh.setMatrixAt(k, m);
      }
      mesh.count = distToRing < 420 ? n : 0; mesh.instanceMatrix.needsUpdate = true;
    };
    place(fl, fl.instanceMatrix.count, 2.2, 4.2, 5);
    place(sm, sm.instanceMatrix.count, 8.8, 9, 10);
    // glow light at nearest ring point
    const nx = Math.cos(ang) * R, nz = Math.sin(ang) * R;
    this.fireLight.position.set(nx, this.heightAt(nx, nz) + 6, nz);
    this.fireLight.intensity = distToRing < 90 ? 900 * (1 - distToRing / 90) : 0;
    return distToRing;
  }

  update(dt, camPos, force = false) {
    for (const s of this.streams) s.update(camPos.x, camPos.z, force);
    this.grassMat.uniforms.uCenter.value.set(camPos.x, camPos.z);
    // floating pollen / dust motes around the camera
    if (!this.motes) {
      const n = 500, p = new Float32Array(n * 3);
      for (let i = 0; i < n * 3; i++) p[i] = (Math.random() - 0.5) * 40;
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
      const c = document.createElement('canvas'); c.width = c.height = 32; const x = c.getContext('2d');
      const gr = x.createRadialGradient(16, 16, 0, 16, 16, 16); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = gr; x.fillRect(0, 0, 32, 32);
      this.motes = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xfff0b0, size: 0.035, map: new THREE.CanvasTexture(c), transparent: true, opacity: 0.7, depthWrite: false, blending: THREE.AdditiveBlending }));
      this.motes.frustumCulled = false; this.root.add(this.motes);
    }
    const mp = this.motes.geometry.attributes.position, t = U.time.value;
    for (let i = 0; i < mp.count; i++) {
      let x = mp.getX(i) + Math.sin(t * 0.3 + i) * dt * 0.3, y = mp.getY(i) + Math.sin(t * 0.5 + i * 1.7) * dt * 0.15, z = mp.getZ(i) + dt * 0.25;
      x = ((x - camPos.x + 20) % 40 + 40) % 40 - 20 + camPos.x; z = ((z - camPos.z + 20) % 40 + 40) % 40 - 20 + camPos.z;
      const gy = this.heightAt(x, z); if (y < gy + 0.2 || y > gy + 9) y = gy + 0.5 + Math.random() * 7;
      mp.setXYZ(i, x, y, z);
    }
    mp.needsUpdate = true;
    this.motes.material.opacity = this.biome === 'dread' ? 0.12 : 0.15 + 0.55 * this.dayFactor;
  }
}

// ---------- geometry factories ----------
function treeGeos(n, lo) {
  const out = {};
  // low-detail variants share the same silhouettes with far fewer polygons
  const seg = (hi, low) => lo ? low : hi;
  const barkC = (c, x, y, z) => { const v = 0.75 + 0.25 * Math.sin(y * 3 + x * 9); c.copy(srgb(0.33, 0.23, 0.15)).multiplyScalar(v); };
  const leafGrad = (base, lo, hi) => (c, x, y, z) => { const t = clamp((y - lo) / (hi - lo), 0, 1); c.copy(base).multiplyScalar(0.5 + 0.6 * t + 0.08 * n.noise(x * 2, z * 2)); };
  // pine
  let t = new THREE.CylinderGeometry(0.12, 0.32, 10.5, seg(9, 5), seg(3, 1)); t.translate(0, 5.25, 0); out.pineTrunk = colorize(t, barkC);
  const cones = [];
  for (let k = 0; k < 5; k++) {
    const c = new THREE.ConeGeometry(2.7 - k * 0.48, 3.0 - k * 0.22, seg(18, 10), seg(3, 1)); c.translate(0, 4.9 + k * 1.4, 0);
    const p = c.attributes.position;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), d = 1 + n.noise(x * 1.7 + k, z * 1.7 + y) * 0.13; p.setXYZ(i, x * d, y + n.noise(x + k * 3, z) * 0.12, z * d); }
    c.computeVertexNormals(); cones.push(c);
  }
  out.pineLeaf = colorize(mergeGeometries(cones), leafGrad(srgb(0.12, 0.3, 0.14), 3.5, 11.5));
  // oak
  const oakParts = [new THREE.CylinderGeometry(0.26, 0.42, 5.6, seg(10, 5), seg(3, 1)).translate(0, 2.8, 0)];
  if (!lo) {
    const br = new THREE.CylinderGeometry(0.08, 0.16, 2.6, 7); br.rotateZ(0.8); br.translate(0.9, 4.3, 0); oakParts.push(br);
    const br2 = new THREE.CylinderGeometry(0.07, 0.14, 2.2, 7); br2.rotateZ(-0.7); br2.rotateY(1.8); br2.translate(-0.3, 4.4, 0.7); oakParts.push(br2);
  }
  out.oakTrunk = colorize(mergeGeometries(oakParts), barkC);
  const blobs = [];
  const bp = [[0, 6.6, 0, 2.5], [1.6, 6.0, 0.4, 1.8], [-1.4, 6.2, -0.6, 1.9], [0.3, 7.6, -1.2, 1.7], [-0.4, 7.4, 1.3, 1.8], [1.0, 7.9, 0.9, 1.5], [-1.2, 5.6, 1.0, 1.5]];
  for (const [x, y, z, r] of (lo ? bp.slice(0, 5) : bp)) { const s = displace(new THREE.SphereGeometry(lo ? r * 1.08 : r, seg(18, 10), seg(13, 7)), n, 0.16, 0.9); s.translate(x, y, z); blobs.push(s); }
  out.oakLeaf = colorize(mergeGeometries(blobs), leafGrad(srgb(0.22, 0.45, 0.13), 4, 9.5));
  // birch
  t = new THREE.CylinderGeometry(0.12, 0.2, 8.5, seg(9, 5), seg(6, 2)); t.translate(0, 4.25, 0);
  out.birchTrunk = colorize(t, (c, x, y, z) => { const sp = n.noise(y * 3.3 + Math.atan2(z, x) * 1.5, x * 6) > 0.45; c.copy(sp ? srgb(0.12, 0.1, 0.09) : srgb(0.9, 0.88, 0.82)); });
  const bb = [];
  const bbp = [[0, 7.4, 0, 1.4], [0.7, 6.4, 0.3, 1.1], [-0.6, 6.7, -0.4, 1.15], [0.1, 8.5, 0.2, 1.0], [0.2, 5.6, -0.3, 0.9]];
  for (const [x, y, z, r] of bbp) { const s = displace(new THREE.SphereGeometry(r, seg(16, 9), seg(12, 7)), n, 0.18, 1.2); s.scale(1, 1.35, 1); s.translate(x, y, z); bb.push(s); }
  out.birchLeaf = colorize(mergeGeometries(bb), leafGrad(srgb(0.42, 0.58, 0.16), 4.5, 9.5));
  return out;
}

export function propGeos(n) {
  const out = {};
  const rock = displace(displace(new THREE.SphereGeometry(1, 24, 18), n, 0.26, 0.8), n, 0.05, 3.2);
  out.rock = colorize(rock, (c, x, y, z) => { const v = 0.75 + 0.2 * n.noise(x * 3, z * 3 + y * 2); c.copy(srgb(0.46, 0.45, 0.42)).multiplyScalar(v); if (y > 0.55) c.lerp(srgb(0.3, 0.42, 0.18), smoothstep(0.55, 0.95, y) * 0.6); });
  // fern: radiating flattened fronds
  const fr = [];
  for (let k = 0; k < 7; k++) {
    const f = new THREE.SphereGeometry(0.5, 8, 5); f.scale(0.22, 0.05, 1); f.translate(0, 0, 0.5); f.rotateX(-0.55); f.rotateY((k / 7) * Math.PI * 2); f.translate(0, 0.25, 0); fr.push(f);
  }
  out.fern = colorize(mergeGeometries(fr), (c, x, y, z) => c.copy(srgb(0.2, 0.42, 0.12)).multiplyScalar(0.6 + y * 0.9));
  const bush = [];
  for (const [x, y, z, r] of [[0, 0.55, 0, 0.7], [0.45, 0.45, 0.2, 0.5], [-0.4, 0.5, -0.2, 0.55], [0.1, 0.85, -0.25, 0.45]]) { const s = displace(new THREE.SphereGeometry(r, 10, 8), n, 0.2, 2); s.translate(x, y, z); bush.push(s); }
  out.bush = colorize(mergeGeometries(bush), (c, x, y, z) => c.copy(srgb(0.2, 0.38, 0.12)).multiplyScalar(0.55 + y * 0.6));
  const stem = new THREE.CylinderGeometry(0.03, 0.04, 0.16, 8).translate(0, 0.08, 0);
  const cap = new THREE.SphereGeometry(0.09, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.6, 1).translate(0, 0.15, 0);
  colorize(stem, (c) => c.set(0xeae4d4)); colorize(cap, (c) => c.set(0xffffff));
  out.pebble = colorize(displace(new THREE.SphereGeometry(1, 10, 7), n, 0.25, 2.5), (c, x, y, z) => c.copy(srgb(0.5, 0.49, 0.46)).multiplyScalar(0.8 + 0.25 * n.noise(x * 4, z * 4 + y)));
  { const a = new THREE.CylinderGeometry(0.012, 0.02, 1, 5), b = new THREE.CylinderGeometry(0.006, 0.01, 0.35, 4); b.rotateZ(0.6); b.translate(0.08, 0.15, 0);
    out.twig = colorize(mergeGeometries([a, b]), (c) => c.copy(srgb(0.32, 0.23, 0.15))); }
  out.leaf = colorize(new THREE.SphereGeometry(1, 8, 4).scale(1, 0.04, 0.6), (c, x) => c.setRGB(1, 1, 1).multiplyScalar(0.85 + 0.15 * Math.abs(x)));
  out.shroom = mergeGeometries([stem, cap]);
  const log = new THREE.CylinderGeometry(0.28, 0.32, 4.5, 12, 2);
  out.log = colorize(log, (c, x, y, z) => { const end = Math.abs(y) > 2.2 && Math.hypot(x, z) < 0.27; c.copy(end ? srgb(0.6, 0.48, 0.3) : srgb(0.3, 0.22, 0.14)).multiplyScalar(0.8 + 0.2 * Math.sin(y * 5)); });
  return out;
}

function makeDetailTexture() {
  const S = 256, cv = document.createElement('canvas'); cv.width = cv.height = S;
  const ctx = cv.getContext('2d'), img = ctx.createImageData(S, S), r = rng(17);
  const oct = (L) => { const g = new Float32Array(L * L); for (let i = 0; i < L * L; i++) g[i] = r(); return g; };
  const layers = [8, 16, 32, 64, 128].map(L => ({ L, g: oct(L) }));
  const sample = (lay, x, y) => {
    const L = lay.L, fx = x / S * L, fy = y / S * L, i = Math.floor(fx), j = Math.floor(fy), tx = fx - i, ty = fy - j;
    const g = lay.g, a = g[(j % L) * L + (i % L)], b = g[(j % L) * L + ((i + 1) % L)], c = g[((j + 1) % L) * L + (i % L)], d = g[((j + 1) % L) * L + ((i + 1) % L)];
    const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    return (a * (1 - sx) + b * sx) * (1 - sy) + (c * (1 - sx) + d * sx) * sy;
  };
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    let v = 0, w = 0, amp = 1; for (let k = 2; k < 5; k++) { v += sample(layers[k], x, y) * amp; w += amp; amp *= 0.6; }
    let v2 = 0; w = 0; amp = 1; let w2 = 0; for (let k = 0; k < 3; k++) { v2 += sample(layers[k], x, y) * amp; w2 += amp; amp *= 0.5; }
    const i = (y * S + x) * 4; img.data[i] = (v / 1.96) * 255; img.data[i + 1] = (v2 / w2) * 255; img.data[i + 2] = 0; img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(cv); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.colorSpace = THREE.NoColorSpace;
  return tex;
}

// Hammered, engraved gold for the Cornucopia: colour with darker patina in the grooves, a bump map and roughness variation
function goldTextures() {
  const S = 512, mk = () => { const c = document.createElement('canvas'); c.width = c.height = S; return c; };
  const cb = mk(), cc = mk(), cr = mk(), b = cb.getContext('2d'), col = cc.getContext('2d'), ro = cr.getContext('2d');
  const r = rng(4711);
  b.fillStyle = '#808080'; b.fillRect(0, 0, S, S);
  // hammer dimples
  for (let i = 0; i < 2600; i++) {
    const x = r() * S, y = r() * S, rad = 3 + r() * 9, g = b.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, 'rgba(40,40,40,0.35)'); g.addColorStop(0.7, 'rgba(150,150,150,0.15)'); g.addColorStop(1, 'rgba(128,128,128,0)');
    b.fillStyle = g; b.beginPath(); b.arc(x, y, rad, 0, Math.PI * 2); b.fill();
  }
  // engraved ring grooves and a vine band
  b.strokeStyle = 'rgba(20,20,20,0.8)';
  for (let k = 0; k < 4; k++) { const y = (k + 0.5) * S / 4; b.lineWidth = 5; b.beginPath(); b.moveTo(0, y); b.lineTo(S, y); b.stroke(); b.lineWidth = 2; b.beginPath(); b.moveTo(0, y + 10); b.lineTo(S, y + 10); b.stroke(); }
  b.lineWidth = 2.5;
  for (let k = 0; k < 4; k++) {
    const y0 = (k + 0.5) * S / 4 + 38; b.beginPath();
    for (let x = 0; x <= S; x += 4) { const y = y0 + Math.sin(x / S * Math.PI * 8) * 12; x ? b.lineTo(x, y) : b.moveTo(x, y); } b.stroke();
    for (let x = 16; x < S; x += 32) { const y = y0 + Math.sin(x / S * Math.PI * 8) * 12; b.beginPath(); b.ellipse(x + 6, y - 7, 7, 3.5, -0.6, 0, Math.PI * 2); b.stroke(); }
  }
  // colour: gold with darker patina where the bump is low
  const bd = b.getImageData(0, 0, S, S).data, ci = col.createImageData(S, S), ri = ro.createImageData(S, S);
  for (let i = 0; i < S * S; i++) {
    const h = bd[i * 4] / 255, n = r();
    const k = Math.min(1, Math.max(0, 0.55 + (h - 0.5) * 1.6 + (n - 0.5) * 0.08));
    ci.data[i * 4] = 140 + 115 * k; ci.data[i * 4 + 1] = 100 + 105 * k; ci.data[i * 4 + 2] = 45 + 60 * k; ci.data[i * 4 + 3] = 255;
    const rv = 120 + (1 - k) * 110 + (n - 0.5) * 30; ri.data[i * 4] = ri.data[i * 4 + 1] = ri.data[i * 4 + 2] = rv; ri.data[i * 4 + 3] = 255;
  }
  col.putImageData(ci, 0, 0); ro.putImageData(ri, 0, 0);
  const t = (c, srgbSpace) => { const x = new THREE.CanvasTexture(c); x.wrapS = x.wrapT = THREE.RepeatWrapping; x.repeat.set(5, 8); x.anisotropy = 8; x.colorSpace = srgbSpace ? THREE.SRGBColorSpace : THREE.NoColorSpace; return x; };
  return { bump: t(cb, false), color: t(cc, true), rough: t(cr, false) };
}

// High-detail grayscale surface textures for nature (multiplied with vertex colours and used as bump maps)
const NTEX = {};
export function natureTex(kind) {
  if (NTEX[kind]) return NTEX[kind];
  const S = 512, c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d'), r = rng(kind.length * 977);
  if (kind === 'bark') {
    x.fillStyle = '#b4b4b4'; x.fillRect(0, 0, S, S);
    for (let i = 0; i < 70; i++) { // deep vertical furrows that wander
      let px = r() * S; x.strokeStyle = `rgba(30,30,30,${0.4 + r() * 0.4})`; x.lineWidth = 2 + r() * 6; x.beginPath(); x.moveTo(px, -10);
      for (let y = 0; y <= S + 20; y += 24) { px += (r() - 0.5) * 14; x.lineTo(px, y); } x.stroke();
    }
    for (let i = 0; i < 900; i++) { x.fillStyle = `rgba(${r() < 0.5 ? '255,255,255' : '0,0,0'},${0.05 + r() * 0.1})`; x.fillRect(r() * S, r() * S, 2 + r() * 10, 1 + r() * 3); }
  } else if (kind === 'leaf') {
    x.fillStyle = '#8a8a8a'; x.fillRect(0, 0, S, S);
    for (let i = 0; i < 5200; i++) { // overlapping leaf shapes
      const px = r() * S, py = r() * S, l = 6 + r() * 10, a = r() * 6.28, v = 70 + r() * 185;
      x.fillStyle = `rgb(${v},${v},${v})`; x.beginPath(); x.ellipse(px, py, l, l * 0.42, a, 0, Math.PI * 2); x.fill();
      x.strokeStyle = `rgba(0,0,0,0.25)`; x.lineWidth = 0.7; x.beginPath(); x.moveTo(px - Math.cos(a) * l, py - Math.sin(a) * l); x.lineTo(px + Math.cos(a) * l, py + Math.sin(a) * l); x.stroke();
    }
  } else { // rock: mottled grain, cracks and lichen spots
    const img = x.createImageData(S, S);
    for (let i = 0; i < S * S; i++) { const v = 150 + (r() - 0.5) * 60; img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v; img.data[i * 4 + 3] = 255; }
    x.putImageData(img, 0, 0); x.filter = 'blur(1.2px)'; x.drawImage(c, 0, 0); x.filter = 'none';
    for (let i = 0; i < 260; i++) { const px = r() * S, py = r() * S, rad = 10 + r() * 40, g = x.createRadialGradient(px, py, 0, px, py, rad); const v = r() < 0.5 ? '255,255,255' : '0,0,0'; g.addColorStop(0, `rgba(${v},0.18)`); g.addColorStop(1, `rgba(${v},0)`); x.fillStyle = g; x.fillRect(px - rad, py - rad, rad * 2, rad * 2); }
    for (let i = 0; i < 30; i++) { let px = r() * S, py = r() * S; x.strokeStyle = 'rgba(20,20,20,0.7)'; x.lineWidth = 1 + r() * 2; x.beginPath(); x.moveTo(px, py); for (let k = 0; k < 8; k++) { px += (r() - 0.5) * 40; py += (r() - 0.5) * 40; x.lineTo(px, py); } x.stroke(); }
    for (let i = 0; i < 140; i++) { x.fillStyle = `rgba(230,230,200,${0.15 + r() * 0.2})`; x.beginPath(); x.arc(r() * S, r() * S, 2 + r() * 7, 0, Math.PI * 2); x.fill(); }
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.NoColorSpace; t.anisotropy = 8;
  t.repeat.set(...({ bark: [3, 5], leaf: [3, 3], rock: [2, 2] }[kind]));
  return (NTEX[kind] = t);
}

import * as THREE from 'three';
import { roadCenterX, roadHalfWidth, roadSlope, roadYaw } from '@forge/shared';
import {
  buildBush,
  buildCliffRock,
  buildDeadTree,
  buildFence,
  buildGiantRoot,
  buildGlowShroom,
  buildLampPost,
  buildLog,
  buildMushroom,
  buildRock,
  buildRuinBrazier,
  buildRuinPillar,
  buildRuinWall,
  buildSignpost,
  buildStoneArch,
  buildStumpCamp,
  buildTallPine,
  buildTree,
  buildWildflower,
} from './models';

export const CHUNK_LENGTH = 40;
const CHUNKS_BEHIND = 3;
const CHUNKS_AHEAD = 4;
export const ACTIVE_CHUNKS = CHUNKS_BEHIND + 1 + CHUNKS_AHEAD;

function mulberry32(seed: number): () => number {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type TravelZone = 'clearing' | 'tunnel' | 'ruins' | 'ravine';
const ZONE_LENGTH = 100;
const ZONE_BLEND_HALF = 18;
const ZONE_ORDER: TravelZone[] = ['clearing', 'tunnel', 'ruins', 'ravine'];

export interface ZoneWeights {
  clearing: number;
  tunnel: number;
  ruins: number;
  ravine: number;
}

function smooth01(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

/** Deterministic travel micro-zone cycling every 400m (100m per zone). */
export function zoneAt(z: number): TravelZone {
  const idx = ((Math.floor(z / ZONE_LENGTH) % 4) + 4) % 4;
  return ZONE_ORDER[idx];
}

/** C1-smooth cross-fading weights across a ±18m transition band at each 100m boundary. */
export function zoneWeights(z: number): ZoneWeights {
  const w: ZoneWeights = { clearing: 0, tunnel: 0, ruins: 0, ravine: 0 };
  const i = Math.floor(z / ZONE_LENGTH);
  const local = z - i * ZONE_LENGTH;
  const cur = ZONE_ORDER[((i % 4) + 4) % 4];
  if (local < ZONE_BLEND_HALF) {
    const prev = ZONE_ORDER[(((i - 1) % 4) + 4) % 4];
    const u = (local + ZONE_BLEND_HALF) / (ZONE_BLEND_HALF * 2);
    const curW = smooth01(u);
    w[prev] = 1 - curW;
    w[cur] = curW;
  } else if (local > ZONE_LENGTH - ZONE_BLEND_HALF) {
    const next = ZONE_ORDER[(((i + 1) % 4) + 4) % 4];
    const u = (local - (ZONE_LENGTH - ZONE_BLEND_HALF)) / (ZONE_BLEND_HALF * 2);
    const nextW = smooth01(u);
    w[cur] = 1 - nextW;
    w[next] = nextW;
  } else {
    w[cur] = 1;
  }
  return w;
}

/** Canopy closure (0 = sunlit open clearing, 1 = deep shadowed forest tunnel). */
export function canopyDensity(z: number): number {
  const widthNorm = (roadHalfWidth(z) - 2.9) / 3.3;
  const inv = 1 - Math.max(0, Math.min(1, widthNorm));
  const wave = 0.5 + 0.5 * Math.sin(z * 0.021 - 0.6);
  const zw = zoneWeights(z);
  const base = inv * 0.72 + wave * 0.28;
  const mod = 0.38 * zw.tunnel - 0.34 * zw.clearing + 0.08 * zw.ruins + 0.14 * zw.ravine;
  return Math.max(0, Math.min(1, base + mod));
}

/** Smooth continuous valley cross-section following the winding, variable-width road and ravine walls. */
export function terrainHeight(worldX: number, worldZ: number): number {
  const latX = worldX - roadCenterX(worldZ);
  const ax = Math.abs(latX);
  const rw = roadHalfWidth(worldZ);
  if (ax <= rw) return 0.0;
  const rav = zoneWeights(worldZ).ravine;
  // Periodic wave ensures chunk edges stitch with zero seam
  const zPhase = (worldZ / CHUNK_LENGTH) * Math.PI * 2;
  const shoulderSpan = 2.0 - rav * 0.6;
  const shoulderTop = 0.24 + rav * 0.42;
  if (ax <= rw + shoulderSpan) {
    const t = (ax - rw) / shoulderSpan;
    const smooth = t * t * (3 - 2 * t);
    return smooth * shoulderTop;
  }
  const u = Math.min(1, (ax - (rw + shoulderSpan)) / (49.8 + (2.0 - shoulderSpan)));
  const exp = 0.88 - rav * 0.18;
  const rise = shoulderTop + Math.pow(u, exp) * 13.4 * (1 + rav * 0.55);
  const wave =
    (Math.sin(zPhase + (latX > 0 ? 0.9 : -0.6)) * 1.15 +
      Math.cos(zPhase * 2 + (latX > 0 ? 0.3 : 1.7)) * 0.55) *
    Math.min(1, u * 2.2);
  return Math.max(0.18, rise + wave);
}

let sunShaftMat: THREE.MeshBasicMaterial | null = null;
let sunShaftGeo: THREE.PlaneGeometry | null = null;

function makeSunShaftTexture(): THREE.CanvasTexture {
  const w = 64;
  const h = 128;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    const v = y / (h - 1);
    const vFade = Math.sin(v * Math.PI) * (0.35 + 0.65 * (1 - v));
    for (let x = 0; x < w; x++) {
      const u = (x / (w - 1)) * 2 - 1;
      // Gently widens from canopy gap (top) toward ground (bottom)
      const halfW = 0.34 + v * 0.52;
      const d = Math.abs(u) / halfW;
      const hFade = d >= 1 ? 0 : Math.pow(1 - d, 2.2);
      const a = Math.max(0, Math.min(1, hFade * vFade));
      const idx = (y * w + x) * 4;
      img.data[idx] = 255;
      img.data[idx + 1] = 243;
      img.data[idx + 2] = 190;
      img.data[idx + 3] = Math.round(a * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Soft N64 crossed diagonal sunbeam aligned with the +X filtered directional sun. */
function buildSunShaft(rng: () => number): THREE.Group {
  if (!sunShaftMat) {
    sunShaftMat = new THREE.MeshBasicMaterial({
      map: makeSunShaftTexture(),
      color: 0xfff1b8,
      transparent: true,
      opacity: 0.16,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: true,
    });
  }
  if (!sunShaftGeo) {
    sunShaftGeo = new THREE.PlaneGeometry(1, 1);
  }
  const g = new THREE.Group();
  const width = 2.6 + rng() * 1.4;
  const height = 18;
  for (const ry of [0, 1.082]) {
    const plane = new THREE.Mesh(sunShaftGeo, sunShaftMat);
    plane.scale.set(width, height, 1);
    plane.rotation.y = ry;
    plane.castShadow = false;
    plane.receiveShadow = false;
    g.add(plane);
  }
  g.rotation.z = -0.58;
  return g;
}

/** Soft 32x32 N64 painted ground texture multiplied with vertex colors for dirt/moss/forest transitions. */
function makeTerrainTexture(): THREE.CanvasTexture {
  const size = 32;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const rng = mulberry32(4242);
  for (let i = 0; i < size * size; i++) {
    const x = i % size;
    const y = Math.floor(i / size);
    const wave = Math.sin(x * 0.6) * Math.cos(y * 0.6) * 0.08;
    const v = 0.88 + wave + (rng() - 0.5) * 0.16;
    // Slight 5-bit quantization feel for N64 softness
    const q = Math.round(Math.max(0.70, Math.min(1.0, v)) * 31) / 31;
    const byte = Math.floor(q * 255);
    const idx = i * 4;
    img.data[idx] = byte;
    img.data[idx + 1] = byte;
    img.data[idx + 2] = Math.floor(byte * 0.96);
    img.data[idx + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(18, 8);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const TERRAIN_XS = [
  -56, -40, -28, -20, -14, -10.5, -7.8, -6.2, -5.0, -4.1, -2.8, -1.65, -1.2, -0.75, 0,
  0.75, 1.2, 1.65, 2.8, 4.1, 5.0, 6.2, 7.8, 10.5, 14, 20, 28, 40, 56,
];
const TERRAIN_Z_SEGS = 16;

const T_C_RUT = new THREE.Color(0x9a6f3f);
const T_C_ROCK_BASE = new THREE.Color(0x5d5742);
const T_C_MID = new THREE.Color(0x487332);
const T_C_DEEP = new THREE.Color(0x28451f);
const T_C_DIRT_CLEAR = new THREE.Color(0xd0a062);
const T_C_VERGE_CLEAR = new THREE.Color(0x76a846);
const T_C_DIRT_TUN = new THREE.Color(0x8e693e);
const T_C_VERGE_TUN = new THREE.Color(0x3e6b34);
const T_C_DIRT_RUIN = new THREE.Color(0x9e957c);
const T_C_VERGE_RUIN = new THREE.Color(0x5d7049);
const T_C_DIRT_RAV = new THREE.Color(0xa98d66);
const T_C_VERGE_RAV = new THREE.Color(0x5a684a);
const T_C_BANK_RAV = new THREE.Color(0x575b5c);
const T_TMP_DIRT = new THREE.Color();
const T_TMP_VERGE = new THREE.Color();
const T_TMP_BANK = new THREE.Color();
const T_TMP_OUT = new THREE.Color();

/** Shared curved N64 terrain geometry with rich per-zone vertex colors. */
function buildTerrainGeometry(): THREE.BufferGeometry {
  const zCount = TERRAIN_Z_SEGS + 1;
  const xCount = TERRAIN_XS.length;
  const positions = new Float32Array(xCount * zCount * 3);
  const colors = new Float32Array(xCount * zCount * 3);
  const uvs = new Float32Array(xCount * zCount * 2);

  let uIdx = 0;
  for (let iz = 0; iz < zCount; iz++) {
    const zFrac = iz / TERRAIN_Z_SEGS;
    for (let ix = 0; ix < xCount; ix++) {
      const x = TERRAIN_XS[ix];
      uvs[uIdx] = (x + 56) / 112;
      uvs[uIdx + 1] = zFrac;
      uIdx += 2;
    }
  }

  const indices: number[] = [];
  for (let iz = 0; iz < TERRAIN_Z_SEGS; iz++) {
    for (let ix = 0; ix < xCount - 1; ix++) {
      const a = iz * xCount + ix;
      const b = a + 1;
      const c = a + xCount;
      const d = c + 1;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  updateTerrainGeometry(geo, 0);
  return geo;
}

/** Bend a chunk's terrain vertices and smoothly tint vertex colors by zoneWeights(worldZ). */
function updateTerrainGeometry(geo: THREE.BufferGeometry, chunkCenterZ: number): void {
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const col = geo.getAttribute('color') as THREE.BufferAttribute;
  const arr = pos.array as Float32Array;
  const cArr = col.array as Float32Array;
  const zCount = TERRAIN_Z_SEGS + 1;
  const xCount = TERRAIN_XS.length;
  let pIdx = 0;
  for (let iz = 0; iz < zCount; iz++) {
    const localZ = -CHUNK_LENGTH / 2 + (iz / TERRAIN_Z_SEGS) * CHUNK_LENGTH;
    const worldZ = chunkCenterZ + localZ;
    const cx = roadCenterX(worldZ);
    const rw = roadHalfWidth(worldZ);
    const zw = zoneWeights(worldZ);

    T_TMP_DIRT.setRGB(
      T_C_DIRT_CLEAR.r * zw.clearing + T_C_DIRT_TUN.r * zw.tunnel + T_C_DIRT_RUIN.r * zw.ruins + T_C_DIRT_RAV.r * zw.ravine,
      T_C_DIRT_CLEAR.g * zw.clearing + T_C_DIRT_TUN.g * zw.tunnel + T_C_DIRT_RUIN.g * zw.ruins + T_C_DIRT_RAV.g * zw.ravine,
      T_C_DIRT_CLEAR.b * zw.clearing + T_C_DIRT_TUN.b * zw.tunnel + T_C_DIRT_RUIN.b * zw.ruins + T_C_DIRT_RAV.b * zw.ravine,
    );
    T_TMP_VERGE.setRGB(
      T_C_VERGE_CLEAR.r * zw.clearing + T_C_VERGE_TUN.r * zw.tunnel + T_C_VERGE_RUIN.r * zw.ruins + T_C_VERGE_RAV.r * zw.ravine,
      T_C_VERGE_CLEAR.g * zw.clearing + T_C_VERGE_TUN.g * zw.tunnel + T_C_VERGE_RUIN.g * zw.ruins + T_C_VERGE_RAV.g * zw.ravine,
      T_C_VERGE_CLEAR.b * zw.clearing + T_C_VERGE_TUN.b * zw.tunnel + T_C_VERGE_RUIN.b * zw.ruins + T_C_VERGE_RAV.b * zw.ravine,
    );
    T_TMP_BANK.copy(T_C_ROCK_BASE).lerp(T_C_BANK_RAV, zw.ravine);

    for (let ix = 0; ix < xCount; ix++) {
      const baseX = TERRAIN_XS[ix];
      const ax = Math.abs(baseX);
      const sign = baseX < 0 ? -1 : 1;
      let localX = baseX;
      if (ax > 1.65 && ax <= 4.1) {
        localX = sign * (1.65 + ((ax - 1.65) / (4.1 - 1.65)) * (rw - 1.65));
      } else if (ax > 4.1) {
        localX = baseX + sign * (rw - 4.1);
      }
      const worldX = cx + localX;
      arr[pIdx] = worldX;
      arr[pIdx + 1] = terrainHeight(worldX, worldZ);
      arr[pIdx + 2] = localZ;

      if (ax <= 3.6) {
        const rutDist = Math.abs(ax - 1.2);
        const rutAmt = rutDist < 0.55 ? 1 - rutDist / 0.55 : 0;
        T_TMP_OUT.copy(T_TMP_DIRT).lerp(T_C_RUT, rutAmt * 0.72);
      } else if (ax <= 5.2) {
        T_TMP_OUT.copy(T_TMP_DIRT).lerp(T_TMP_VERGE, (ax - 3.6) / 1.6);
      } else if (ax <= 15) {
        T_TMP_OUT.copy(T_TMP_VERGE).lerp(T_C_MID, (ax - 5.2) / 9.8);
        const bank = Math.sin(Math.min(1, Math.max(0, (ax - 6.8) / 8.2)) * Math.PI);
        T_TMP_OUT.lerp(T_TMP_BANK, bank * (0.34 + zw.ravine * 0.36));
      } else {
        T_TMP_OUT.copy(T_C_MID).lerp(T_C_DEEP, Math.min(1, (ax - 15) / 26));
        if (zw.ravine > 0.01) T_TMP_OUT.lerp(T_C_BANK_RAV, zw.ravine * 0.32);
      }

      const zTint = 0.94 + Math.sin((worldZ / CHUNK_LENGTH) * Math.PI * 2 + baseX * 0.08) * 0.06;
      cArr[pIdx] = T_TMP_OUT.r * zTint;
      cArr[pIdx + 1] = T_TMP_OUT.g * zTint;
      cArr[pIdx + 2] = T_TMP_OUT.b * zTint;
      pIdx += 3;
    }
  }
  pos.needsUpdate = true;
  col.needsUpdate = true;
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
}

interface Chunk {
  group: THREE.Group;
  terrainGeo: THREE.BufferGeometry;
  decor: THREE.Group;
  index: number;
}

/** Pool of 8 stationary 40m road chunks (320m total span), extending well past the fog horizon. */
export class RoadChunks {
  readonly group = new THREE.Group();
  private chunks: Chunk[] = [];

  constructor() {
    const terrainMat = new THREE.MeshStandardMaterial({
      map: makeTerrainTexture(),
      vertexColors: true,
      roughness: 0.96,
      metalness: 0,
    });

    for (let i = 0; i < ACTIVE_CHUNKS; i++) {
      const group = new THREE.Group();
      const terrainGeo = buildTerrainGeometry();
      const terrain = new THREE.Mesh(terrainGeo, terrainMat);
      terrain.receiveShadow = true;
      terrain.castShadow = false;
      group.add(terrain);

      const decor = new THREE.Group();
      group.add(decor);
      this.group.add(group);
      this.chunks.push({ group, terrainGeo, decor, index: -999 });
    }
    this.update(0);
  }

  /** Ensure stationary chunks cover [current-3, current+4] (120m behind to 160m ahead). */
  update(z: number): void {
    const current = Math.floor(z / CHUNK_LENGTH);
    const wanted: number[] = [];
    for (let i = current - CHUNKS_BEHIND; i <= current + CHUNKS_AHEAD; i++) wanted.push(i);
    const free = this.chunks.filter((c) => !wanted.includes(c.index));
    for (const idx of wanted) {
      if (this.chunks.some((c) => c.index === idx)) continue;
      const c = free.pop();
      if (c) this.assign(c, idx);
    }
  }

  private assign(c: Chunk, index: number): void {
    c.index = index;
    const chunkCenterZ = index * CHUNK_LENGTH + CHUNK_LENGTH / 2;
    c.group.position.z = chunkCenterZ;
    updateTerrainGeometry(c.terrainGeo, chunkCenterZ);
    c.decor.clear();
    const rng = mulberry32(index * 7919 + 13);
    const half = CHUNK_LENGTH / 2;
    const zone = zoneAt(chunkCenterZ);
    const zw = zoneWeights(chunkCenterZ);

    // Both forest flanks following roadCenterX(worldZ) and variable roadHalfWidth(worldZ)
    for (const side of [-1, 1]) {
      // 1. Forest verge edge undergrowth: bushes, rocks, fallen mossy logs
      for (let z = -half + 1.5; z < half - 1; z += 3.2 + rng() * 1.8) {
        const worldZ = chunkCenterZ + z;
        const rw = roadHalfWidth(worldZ);
        const x = roadCenterX(worldZ) + side * (rw + 2.6 + rng() * 2.8);
        const y = terrainHeight(x, worldZ) - 0.06;
        const r = rng();
        if (r < 0.4) {
          const bush = buildBush(rng);
          bush.position.set(x, y, z);
          c.decor.add(bush);
        } else if (r < 0.7) {
          const rock = buildRock(rng);
          rock.position.set(x, y, z);
          c.decor.add(rock);
        } else {
          const log = buildLog(rng);
          log.position.set(x, y, z);
          c.decor.add(log);
        }
      }

      // 1.5 Canopy tunnel border: pulls wide in clearings, vaults overhead in dark tunnels
      for (let z = -half + 1.8; z < half - 0.5; z += 3.0 + rng() * 1.6) {
        const worldZ = chunkCenterZ + z;
        const rw = roadHalfWidth(worldZ);
        const cd = canopyDensity(worldZ);
        const lzw = zoneWeights(worldZ);
        const lateralPad = 3.0 + (1 - cd) * 1.4 + lzw.clearing * 1.6 - lzw.tunnel * 0.55 + rng() * 1.6;
        const x = roadCenterX(worldZ) + side * Math.max(rw + 2.15, rw + lateralPad);
        const y = terrainHeight(x, worldZ) - 0.12;
        const arch = buildTree(rng);
        const sc = 1.35 + cd * 0.45 + lzw.tunnel * 0.35 + rng() * 0.45;
        arch.scale.set(sc * (1.0 + rng() * 0.18), sc, sc * (1.0 + rng() * 0.18));
        const lean = (0.02 + cd * 0.12 + lzw.tunnel * 0.12 + rng() * 0.08) * (1 - lzw.clearing * 0.72);
        arch.rotation.z = -side * lean;
        arch.position.set(x, y, z);
        c.decor.add(arch);
      }

      // 1.75 Eye-level undergrowth wall behind border trunks to seal horizon gaps
      for (let z = -half + 1.0; z < half; z += 2.6 + rng() * 1.4) {
        const worldZ = chunkCenterZ + z;
        const rw = roadHalfWidth(worldZ);
        const x = roadCenterX(worldZ) + side * (rw + 3.4 + rng() * 10.0);
        const y = terrainHeight(x, worldZ) - 0.14;
        if (rng() < 0.68) {
          const bush = buildBush(rng);
          const sc = 1.45 + rng() * 0.80;
          bush.scale.set(sc * 1.15, sc, sc * 1.15);
          bush.position.set(x, y, z);
          c.decor.add(bush);
        } else {
          const rock = buildRock(rng);
          const sc = 1.15 + rng() * 0.60;
          rock.scale.multiplyScalar(sc);
          rock.position.set(x, y, z);
          c.decor.add(rock);
        }
      }

      // 2. Mid-woods: dense tall oaks on the rising valley flank (thinned slightly in ravines so slate cliffs pop)
      for (let z = -half + 1; z < half; z += 2.3 + rng() * 1.2) {
        const worldZ = chunkCenterZ + z;
        if (zoneWeights(worldZ).ravine > 0.45 && rng() < 0.35) continue;
        const rw = roadHalfWidth(worldZ);
        const x = roadCenterX(worldZ) + side * (rw + 5.8 + rng() * 8.5);
        const y = terrainHeight(x, worldZ) - 0.12;
        const t = buildTree(rng);
        const sc = 1.20 + rng() * 0.35;
        t.scale.multiplyScalar(sc);
        t.position.set(x, y, z);
        c.decor.add(t);
      }

      // 3. Deep woods / forest wall: towering ancient pines rising from the ridge
      for (let z = -half + 1; z < half; z += 2.7 + rng() * 1.5) {
        const worldZ = chunkCenterZ + z;
        const rw = roadHalfWidth(worldZ);
        const x = roadCenterX(worldZ) + side * (rw + 14.5 + rng() * 20);
        const y = terrainHeight(x, worldZ) - 0.16;
        const pine = buildTallPine(rng);
        const sc = 1.25 + rng() * 0.50;
        pine.scale.multiplyScalar(sc);
        pine.position.set(x, y, z);
        c.decor.add(pine);
      }

      // Second staggered layer in deep woods to completely block the horizon
      for (let z = -half + 2.2; z < half; z += 3.4 + rng() * 1.6) {
        const worldZ = chunkCenterZ + z;
        const rw = roadHalfWidth(worldZ);
        const x = roadCenterX(worldZ) + side * (rw + 21.5 + rng() * 20);
        const y = terrainHeight(x, worldZ) - 0.18;
        const pine = buildTallPine(rng);
        const sc = 1.25 + rng() * 0.50;
        pine.scale.multiplyScalar(sc);
        pine.position.set(x, y, z);
        c.decor.add(pine);
      }
    }

    // Road-edge guide stones (using low-poly N64 boulders following the curve & variable width)
    for (let z = -half + 1; z < half; z += 2.8 + rng() * 1.4) {
      const worldZ = chunkCenterZ + z;
      const cx = roadCenterX(worldZ);
      const rw = roadHalfWidth(worldZ);
      for (const side of [-1, 1]) {
        if (rng() < 0.55) {
          const x = cx + side * (rw + 0.15 + rng() * 0.40);
          const s = buildRock(rng);
          const sc = 0.28 + rng() * 0.18;
          s.scale.multiplyScalar(sc);
          s.position.set(x, terrainHeight(x, worldZ) - 0.03, z);
          c.decor.add(s);
        }
      }
    }

    // Phase 3A/3B + Phase 4 micro-zone road props
    // Sun shafts in sunlit clearings (+ occasional dramatic shaft in ruins)
    if (zw.clearing > 0.35) {
      const shaftCount = 3 + Math.floor(rng() * 3);
      for (let i = 0; i < shaftCount; i++) {
        const localZ = -half + 4 + rng() * (CHUNK_LENGTH - 8);
        const worldZ = chunkCenterZ + localZ;
        const cx = roadCenterX(worldZ);
        const rw = roadHalfWidth(worldZ);
        const shaft = buildSunShaft(rng);
        shaft.position.set(cx + (rng() - 0.5) * (rw * 1.6), 6.5, localZ);
        const sc = 0.9 + rng() * 0.25;
        shaft.scale.set(sc, sc, sc);
        c.decor.add(shaft);
      }
    } else if (zone === 'ruins' && rng() < 0.6) {
      const archLocalZ = index % 2 === 0 ? -6 : 6;
      const worldZ = chunkCenterZ + archLocalZ;
      const shaft = buildSunShaft(rng);
      shaft.position.set(roadCenterX(worldZ) + (rng() - 0.5) * 2.2, 6.8, archLocalZ + (rng() - 0.5) * 3);
      c.decor.add(shaft);
    }

    // Lamp posts: stone braziers in ruins, guaranteed pair in tunnels, curve-based elsewhere
    if (zone === 'ruins') {
      const archLocalZ = index % 2 === 0 ? -6 : 6;
      for (let slot = 0; slot < 2; slot++) {
        const localZ = archLocalZ + (slot === 0 ? -4.5 : 4.5);
        const worldZ = chunkCenterZ + localZ;
        const side = (index + slot) % 2 === 0 ? -1 : 1;
        const cx = roadCenterX(worldZ);
        const rw = roadHalfWidth(worldZ);
        const x = cx + side * (rw + 1.15);
        const brazier = buildRuinBrazier(rng);
        brazier.position.set(x, terrainHeight(x, worldZ) - 0.04, localZ);
        c.decor.add(brazier);
      }
    } else {
      const lampSlots = [-11, 11];
      for (let slot = 0; slot < lampSlots.length; slot++) {
        const localZ = lampSlots[slot];
        const worldZ = chunkCenterZ + localZ;
        const slope = roadSlope(worldZ);
        const cd = canopyDensity(worldZ);
        if (zone === 'tunnel' || Math.abs(slope) > 0.2 || cd > 0.45 || rng() < 0.55) {
          const side = (index + slot) % 2 === 0 ? -1 : 1;
          const cx = roadCenterX(worldZ);
          const rw = roadHalfWidth(worldZ);
          const x = cx + side * (rw + 1.05);
          const yaw = roadYaw(worldZ);
          const lamp = buildLampPost(rng);
          lamp.position.set(x, terrainHeight(x, worldZ) - 0.05, localZ);
          lamp.rotation.y = side < 0 ? yaw : yaw + Math.PI;
          c.decor.add(lamp);
        }
      }
    }

    // Signpost: ~1 every 2 chunks, angled slightly toward approaching players
    if (rng() < 0.55) {
      const localZ = -5 + rng() * 10;
      const worldZ = chunkCenterZ + localZ;
      const side = rng() < 0.5 ? -1 : 1;
      const cx = roadCenterX(worldZ);
      const rw = roadHalfWidth(worldZ);
      const x = cx + side * (rw + 1.3);
      const yaw = roadYaw(worldZ);
      const sign = buildSignpost(rng);
      sign.position.set(x, terrainHeight(x, worldZ) - 0.04, localZ);
      sign.rotation.y = yaw + (side < 0 ? -0.35 : Math.PI + 0.35);
      c.decor.add(sign);
    }

    // Curve edge barriers: ancient crumbled stone walls in ruins, wooden fences elsewhere
    const midSlope = roadSlope(chunkCenterZ);
    const needRavineFence = zw.ravine > 0.35 && Math.abs(midSlope) > 0.14;
    if (zone === 'ruins') {
      const segCount = rng() < 0.5 ? 2 : 3;
      const startZ = -((segCount - 1) * 3.3) / 2;
      const outerSide = midSlope >= 0 ? -1 : 1;
      for (let i = 0; i < segCount; i++) {
        const localZ = startZ + i * 3.3;
        const worldZ = chunkCenterZ + localZ;
        const cx = roadCenterX(worldZ);
        const rw = roadHalfWidth(worldZ);
        const x = cx + outerSide * (rw + 1.4);
        const wall = buildRuinWall(rng);
        wall.position.set(x, terrainHeight(x, worldZ) - 0.04, localZ);
        wall.rotation.y = roadYaw(worldZ);
        c.decor.add(wall);
      }
    } else if (needRavineFence || Math.abs(midSlope) > 0.24) {
      const segCount = needRavineFence ? (rng() < 0.5 ? 3 : 4) : (rng() < 0.5 ? 2 : 3);
      const startZ = -((segCount - 1) * 3.1) / 2;
      for (let i = 0; i < segCount; i++) {
        const localZ = startZ + i * 3.1;
        const worldZ = chunkCenterZ + localZ;
        const outerSide = midSlope > 0 ? -1 : 1;
        const cx = roadCenterX(worldZ);
        const rw = roadHalfWidth(worldZ);
        const x = cx + outerSide * (rw + 1.35);
        const fence = buildFence(rng);
        fence.position.set(x, terrainHeight(x, worldZ) - 0.04, localZ);
        fence.rotation.y = roadYaw(worldZ);
        c.decor.add(fence);
      }
    }

    // Zone-exclusive identity props: Clearing (wildflowers + rest stumps)
    if (zw.clearing > 0.35) {
      const wfCount = 6 + Math.floor(rng() * 4);
      for (let i = 0; i < wfCount; i++) {
        const localZ = -half + 2.0 + rng() * (CHUNK_LENGTH - 4.0);
        const worldZ = chunkCenterZ + localZ;
        const side = rng() < 0.5 ? -1 : 1;
        const x = roadCenterX(worldZ) + side * (roadHalfWidth(worldZ) + 0.55 + rng() * 2.25);
        const wf = buildWildflower(rng);
        wf.position.set(x, terrainHeight(x, worldZ) - 0.02, localZ);
        c.decor.add(wf);
      }
      const stumpCount = 1 + (rng() < 0.55 ? 1 : 0);
      for (let i = 0; i < stumpCount; i++) {
        const localZ = -10 + i * 18 + (rng() - 0.5) * 6;
        const worldZ = chunkCenterZ + localZ;
        const side = (index + i) % 2 === 0 ? -1 : 1;
        const x = roadCenterX(worldZ) + side * (roadHalfWidth(worldZ) + 1.65 + rng() * 1.35);
        const stump = buildStumpCamp(rng);
        stump.position.set(x, terrainHeight(x, worldZ) - 0.03, localZ);
        c.decor.add(stump);
      }
    }

    // Zone-exclusive identity props: Dark Tunnel (giant arching roots + bioluminescent cyan mushrooms)
    if (zw.tunnel > 0.35) {
      const rootCount = 2 + (rng() < 0.5 ? 1 : 0);
      for (let i = 0; i < rootCount; i++) {
        const localZ = -13 + i * 13 + (rng() - 0.5) * 5;
        const worldZ = chunkCenterZ + localZ;
        const side = (index + i) % 2 === 0 ? -1 : 1;
        const x = roadCenterX(worldZ) + side * (roadHalfWidth(worldZ) + 1.55 + rng() * 0.85);
        const root = buildGiantRoot(rng);
        root.position.set(x, terrainHeight(x, worldZ) - 0.08, localZ);
        root.rotation.y = roadYaw(worldZ) + (rng() - 0.5) * 0.55 + Math.PI * 0.5;
        c.decor.add(root);
      }
      const glowCount = 4 + Math.floor(rng() * 3);
      for (let i = 0; i < glowCount; i++) {
        const localZ = -half + 2.5 + rng() * (CHUNK_LENGTH - 5.0);
        const worldZ = chunkCenterZ + localZ;
        const side = rng() < 0.5 ? -1 : 1;
        const x = roadCenterX(worldZ) + side * (roadHalfWidth(worldZ) + 0.70 + rng() * 1.5);
        const gs = buildGlowShroom(rng);
        gs.position.set(x, terrainHeight(x, worldZ) - 0.03, localZ);
        c.decor.add(gs);
      }
    }

    // Mossy stone arch, broken pillars & ruin rubble in ruins; occasional landmark elsewhere
    if (zone === 'ruins' && index >= 0) {
      const localZ = index % 2 === 0 ? -6 : 6;
      const worldZ = chunkCenterZ + localZ;
      const cx = roadCenterX(worldZ);
      const rw = roadHalfWidth(worldZ);
      const arch = buildStoneArch(rng);
      const scaleX = Math.max(0.92, (rw + 0.95) / 4.4);
      arch.scale.set(scaleX, arch.scale.y, arch.scale.z);
      arch.position.set(cx, -0.04, localZ);
      arch.rotation.y = roadYaw(worldZ);
      c.decor.add(arch);

      const pillarCount = 2 + (rng() < 0.5 ? 1 : 0);
      for (let i = 0; i < pillarCount; i++) {
        const pz = -12 + i * 12 + (rng() - 0.5) * 4;
        const pwz = chunkCenterZ + pz;
        const side = i % 2 === 0 ? -1 : 1;
        const px = roadCenterX(pwz) + side * (roadHalfWidth(pwz) + 1.5 + rng() * 1.9);
        const pillar = buildRuinPillar(rng);
        pillar.position.set(px, terrainHeight(px, pwz) - 0.06, pz);
        c.decor.add(pillar);
      }

      const rubbleCount = 4 + Math.floor(rng() * 3);
      for (let i = 0; i < rubbleCount; i++) {
        const rz = -half + 3 + rng() * (CHUNK_LENGTH - 6);
        const rwz = chunkCenterZ + rz;
        const side = rng() < 0.5 ? -1 : 1;
        const rx = roadCenterX(rwz) + side * (roadHalfWidth(rwz) + 1.4 + rng() * 3.2);
        const rock = buildRock(rng);
        const sc = 1.15 + rng() * 0.7;
        rock.scale.multiplyScalar(sc);
        rock.position.set(rx, terrainHeight(rx, rwz) - 0.14, rz);
        c.decor.add(rock);
      }
    } else if (index > 0 && index % 4 === 2 && zone !== 'clearing') {
      const localZ = 0;
      const worldZ = chunkCenterZ + localZ;
      const cx = roadCenterX(worldZ);
      const rw = roadHalfWidth(worldZ);
      const arch = buildStoneArch(rng);
      const scaleX = Math.max(0.92, (rw + 0.95) / 4.4);
      arch.scale.set(scaleX, arch.scale.y, arch.scale.z);
      arch.position.set(cx, -0.04, localZ);
      arch.rotation.y = roadYaw(worldZ);
      c.decor.add(arch);
    }

    // Ravine angular slate cliff monoliths & dead mountain trees on steep embankments
    if (zw.ravine > 0.35) {
      const cliffCount = 6 + Math.floor(rng() * 3);
      for (let i = 0; i < cliffCount; i++) {
        const bz = -half + 2.5 + rng() * (CHUNK_LENGTH - 5);
        const bwz = chunkCenterZ + bz;
        const side = i % 2 === 0 ? -1 : 1;
        const bx = roadCenterX(bwz) + side * (roadHalfWidth(bwz) + 2.8 + rng() * 4.7);
        const cliff = buildCliffRock(rng);
        cliff.position.set(bx, terrainHeight(bx, bwz) - 0.55, bz);
        c.decor.add(cliff);
      }
      const deadCount = 3 + Math.floor(rng() * 3);
      for (let i = 0; i < deadCount; i++) {
        const dz = -half + 3 + rng() * (CHUNK_LENGTH - 6);
        const dwz = chunkCenterZ + dz;
        const side = i % 2 === 0 ? -1 : 1;
        const dx = roadCenterX(dwz) + side * (roadHalfWidth(dwz) + 4.5 + rng() * 7.0);
        const dead = buildDeadTree(rng);
        dead.position.set(dx, terrainHeight(dx, dwz) - 0.14, dz);
        c.decor.add(dead);
      }
    }

    // Enchanted red mushroom clusters (reduced inside tunnel since cyan glow mushrooms take half)
    const shroomCount = zone === 'tunnel' ? 3 + Math.floor(rng() * 2) : 2 + Math.floor(rng() * 3);
    for (let i = 0; i < shroomCount; i++) {
      const localZ = -half + 2.5 + rng() * (CHUNK_LENGTH - 5.0);
      const worldZ = chunkCenterZ + localZ;
      const side = rng() < 0.5 ? -1 : 1;
      const cx = roadCenterX(worldZ);
      const rw = roadHalfWidth(worldZ);
      const x = cx + side * (rw + 0.75 + rng() * 2.4);
      const shroom = buildMushroom(rng);
      shroom.position.set(x, terrainHeight(x, worldZ) - 0.03, localZ);
      c.decor.add(shroom);
    }
  }
}

/** Procedural low-res N64 equirectangular sky: vibrant enchanted daytime turquoise & sunlit clouds. */
function makeSkyGradient(): THREE.CanvasTexture {
  const w = 256;
  const h = 128;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  // In EquirectangularReflectionMapping: y=0 is top zenith (+Y), y=0.5 is horizon (Y=0), y=1 is bottom (-Y)
  grad.addColorStop(0.0, '#2b78c4');
  grad.addColorStop(0.24, '#6fc4dc');
  grad.addColorStop(0.42, '#b7e4d8');
  grad.addColorStop(0.51, '#9fd4c4');
  grad.addColorStop(0.66, '#4f825b');
  grad.addColorStop(1.0, '#2b4a32');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Bright high sunlit disc + soft halo aligned with the +X filtered sun
  const sunX = w * 0.25;
  const sunY = h * 0.24;
  const halo = ctx.createRadialGradient(sunX, sunY, 3, sunX, sunY, 34);
  halo.addColorStop(0.0, 'rgba(255, 252, 224, 0.96)');
  halo.addColorStop(0.32, 'rgba(255, 244, 186, 0.50)');
  halo.addColorStop(0.70, 'rgba(186, 240, 222, 0.16)');
  halo.addColorStop(1.0, 'rgba(186, 240, 222, 0.0)');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = 'rgba(255, 253, 232, 0.98)';
  ctx.beginPath();
  ctx.arc(sunX, sunY, 6.0, 0, Math.PI * 2);
  ctx.fill();

  // Soft painted low-res N64 sunlit cream/white clouds glimpsed through canopy gaps
  const drawCloud = (cx: number, cy: number, rx: number, ry: number, color: string) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    if (cx - rx < 0) {
      ctx.beginPath();
      ctx.ellipse(cx + w, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    if (cx + rx > w) {
      ctx.beginPath();
      ctx.ellipse(cx - w, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  };
  const clouds: [number, number, number, number, string][] = [
    [28, 28, 28, 5.2, 'rgba(255, 252, 240, 0.52)'],
    [76, 35, 34, 5.8, 'rgba(244, 252, 248, 0.46)'],
    [60, 21, 22, 4.0, 'rgba(255, 253, 246, 0.38)'],
    [126, 30, 32, 5.0, 'rgba(240, 252, 248, 0.44)'],
    [172, 36, 36, 5.6, 'rgba(252, 253, 246, 0.48)'],
    [214, 26, 26, 4.6, 'rgba(238, 252, 248, 0.40)'],
    [244, 38, 30, 5.2, 'rgba(255, 252, 242, 0.46)'],
  ];
  for (const [cx, cy, rx, ry, col] of clouds) drawCloud(cx, cy, rx, ry, col);

  // Two seamless periodic N64 distant hill & treeline silhouette bands along the horizon
  // Layer 1: Distant misty hills
  ctx.fillStyle = 'rgba(116, 174, 158, 0.85)';
  ctx.beginPath();
  ctx.moveTo(0, h * 0.60);
  for (let x = 0; x <= w; x += 2) {
    const a = (x / w) * Math.PI * 2;
    const ridge = h * 0.455 - Math.sin(a * 3 + 0.4) * 5.2 - Math.cos(a * 5 + 1.1) * 3.0;
    ctx.lineTo(x, ridge);
  }
  ctx.lineTo(w, h * 0.60);
  ctx.closePath();
  ctx.fill();

  // Layer 2: Closer undulating pine & canopy treeline dissolving into mist
  ctx.fillStyle = 'rgba(72, 128, 96, 0.92)';
  ctx.beginPath();
  ctx.moveTo(0, h * 0.64);
  for (let x = 0; x <= w; x += 2) {
    const a = (x / w) * Math.PI * 2;
    const hills = Math.sin(a * 4 + 2.0) * 3.2 + Math.cos(a * 7 + 0.5) * 1.8;
    const crowns = Math.abs(Math.sin(a * 22 + 0.3)) * 3.6 + Math.abs(Math.cos(a * 35)) * 1.9;
    ctx.lineTo(x, h * 0.505 - hills - crowns);
  }
  ctx.lineTo(w, h * 0.64);
  ctx.closePath();
  ctx.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  return tex;
}

/** Lightweight drifting Kokiri-style fairy spores floating around the enchanted trail. */
class ForestMotes {
  readonly points: THREE.Points;
  private readonly mat: THREE.PointsMaterial;
  private readonly count = 140;
  private readonly baseX: Float32Array;
  private readonly baseY: Float32Array;
  private readonly zArr: Float32Array;
  private readonly phase: Float32Array;
  private readonly speed: Float32Array;
  private readonly posAttr: THREE.BufferAttribute;
  private time = 0;

  constructor() {
    const texCanvas = document.createElement('canvas');
    texCanvas.width = 16;
    texCanvas.height = 16;
    const ctx = texCanvas.getContext('2d')!;
    const g = ctx.createRadialGradient(8, 8, 1, 8, 8, 8);
    g.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
    g.addColorStop(0.45, 'rgba(255, 255, 220, 0.55)');
    g.addColorStop(1.0, 'rgba(255, 255, 220, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 16, 16);
    const spriteTex = new THREE.CanvasTexture(texCanvas);

    const rng = mulberry32(9911);
    const positions = new Float32Array(this.count * 3);
    const colors = new Float32Array(this.count * 3);
    this.baseX = new Float32Array(this.count);
    this.baseY = new Float32Array(this.count);
    this.zArr = new Float32Array(this.count);
    this.phase = new Float32Array(this.count);
    this.speed = new Float32Array(this.count);

    const cGold = new THREE.Color(0xfff2a6);
    const cMint = new THREE.Color(0xa8ffd4);

    for (let i = 0; i < this.count; i++) {
      const bx = (rng() - 0.5) * 22;
      const by = 0.5 + rng() * 5.3;
      const z = -26 + rng() * 60;
      this.baseX[i] = bx;
      this.baseY[i] = by;
      this.zArr[i] = z;
      this.phase[i] = rng() * Math.PI * 2;
      this.speed[i] = 0.6 + rng() * 0.9;

      positions[i * 3] = bx;
      positions[i * 3 + 1] = by;
      positions[i * 3 + 2] = z;

      const c = rng() < 0.52 ? cGold : cMint;
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }

    const geo = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(positions, 3);
    geo.setAttribute('position', this.posAttr);
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    this.mat = new THREE.PointsMaterial({
      size: 0.28,
      map: spriteTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    });

    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false;
  }

  update(playerZ: number, dt: number, canopy = 0.35): void {
    this.time += dt;
    this.mat.opacity = THREE.MathUtils.lerp(0.52, 0.96, canopy);
    this.mat.size = THREE.MathUtils.lerp(0.24, 0.36, canopy);
    const minZ = playerZ - 26;
    const maxZ = playerZ + 34;
    const span = maxZ - minZ;
    const arr = this.posAttr.array as Float32Array;

    for (let i = 0; i < this.count; i++) {
      let z = this.zArr[i];
      if (z < minZ) z += span * Math.ceil((minZ - z) / span);
      else if (z > maxZ) z -= span * Math.ceil((z - maxZ) / span);
      this.zArr[i] = z;

      const t = this.time * this.speed[i] + this.phase[i];
      arr[i * 3] = roadCenterX(z) + this.baseX[i] + Math.sin(t * 0.7) * 0.55;
      arr[i * 3 + 1] = this.baseY[i] + Math.sin(t * 1.1) * 0.35;
      arr[i * 3 + 2] = z + Math.cos(t * 0.5) * 0.4;
    }
    this.posAttr.needsUpdate = true;
  }
}

/** Scene, lights, camera, renderer. */
export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(50, 1, 0.1, 200);
  readonly sun: THREE.DirectionalLight;
  readonly road = new RoadChunks();
  readonly motes = new ForestMotes();
  private readonly hemi: THREE.HemisphereLight;
  private readonly fog: THREE.Fog;
  private currentCanopy = 0.35;
  private zoneBlend: ZoneWeights = { clearing: 1, tunnel: 0, ruins: 0, ravine: 0 };
  private readonly zonePalettes: Record<TravelZone, {
    sunInt: number;
    sunCol: THREE.Color;
    hemiInt: number;
    hemiSky: THREE.Color;
    hemiGnd: THREE.Color;
    fogNear: number;
    fogFar: number;
    fogCol: THREE.Color;
    exposure: number;
  }> = {
    clearing: {
      sunInt: 2.75,
      sunCol: new THREE.Color(0xfff5d4),
      hemiInt: 1.06,
      hemiSky: new THREE.Color(0xdcf8ff),
      hemiGnd: new THREE.Color(0x4a7d40),
      fogNear: 28,
      fogFar: 92,
      fogCol: new THREE.Color(0xbce8da),
      exposure: 1.06,
    },
    tunnel: {
      sunInt: 0.95,
      sunCol: new THREE.Color(0xcfe5c8),
      hemiInt: 0.54,
      hemiSky: new THREE.Color(0x5ca392),
      hemiGnd: new THREE.Color(0x132619),
      fogNear: 12,
      fogFar: 48,
      fogCol: new THREE.Color(0x467d6e),
      exposure: 0.84,
    },
    ruins: {
      sunInt: 1.85,
      sunCol: new THREE.Color(0xeef2dc),
      hemiInt: 0.8,
      hemiSky: new THREE.Color(0xa9dcd2),
      hemiGnd: new THREE.Color(0x2c4d33),
      fogNear: 18,
      fogFar: 68,
      fogCol: new THREE.Color(0x8bbeb2),
      exposure: 0.95,
    },
    ravine: {
      sunInt: 2.15,
      sunCol: new THREE.Color(0xffecc4),
      hemiInt: 0.78,
      hemiSky: new THREE.Color(0x9fd0cc),
      hemiGnd: new THREE.Color(0x28402a),
      fogNear: 16,
      fogFar: 64,
      fogCol: new THREE.Color(0x7fb0a8),
      exposure: 0.94,
    },
  };
  private readonly tmpSunCol = new THREE.Color();
  private readonly tmpHemiSky = new THREE.Color();
  private readonly tmpHemiGnd = new THREE.Color();
  private readonly tmpFogCol = new THREE.Color();
  private camPos = new THREE.Vector3(0, 11, -14);
  private shake = 0;
  private sunZ = -9999;

  get canopy(): number {
    return this.currentCanopy;
  }

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;

    // Enchanted daytime sky glimpsed through the dense green canopy
    this.scene.background = makeSkyGradient();
    // Soft emerald-aqua mist swallowing the end of the valley trail
    this.fog = new THREE.Fog(0x9fd4c4, 20, 74);
    this.scene.fog = this.fog;

    // Fresh mossy ambient bounce (mint sky + lush moss ground) so N64 textures show true colors
    this.hemi = new THREE.HemisphereLight(0xd8f6ff, 0x3b6639, 0.95);
    this.scene.add(this.hemi);

    // Higher golden-cream filtered daylight (~53 deg) for dappled shadows across the trail
    this.sun = new THREE.DirectionalLight(0xfff2cf, 2.35);
    this.sun.castShadow = true;
    // High horizontal resolution along the road Z-axis (4096) and cross-section (2048)
    this.sun.shadow.mapSize.set(4096, 2048);
    const sc = this.sun.shadow.camera;
    // In sun space, left/right is purely World Z, covering ±135m (270m total, well past the fog limit)
    sc.left = -135;
    sc.right = 135;
    sc.top = 28;
    sc.bottom = -28;
    sc.near = 1;
    sc.far = 110;
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.04;
    this.scene.add(this.sun, this.sun.target);

    this.scene.add(this.road.group);
    this.scene.add(this.motes.points);

    this.camera.position.copy(this.camPos);
    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  resize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
  }

  addShake(amount: number): void {
    this.shake = Math.min(1, this.shake + amount);
  }

  /** First-person camera: places camera at player eye height (plus jump) and rotates with pitch and yaw. */
  setFirstPerson(playerX: number, playerZ: number, yaw: number, pitch: number, cartZ: number, dt: number, playerY = 0, fovTarget = 50): void {
    // Eye level ~1.7m above ground + vertical jump offset
    this.camera.position.set(playerX, 1.7 + playerY, playerZ);
    if (this.shake > 0.001) {
      this.camera.position.x += (Math.random() - 0.5) * this.shake * 0.3;
      this.camera.position.y += (Math.random() - 0.5) * this.shake * 0.3;
      this.shake *= Math.exp(-8 * dt);
    }

    // Set rotation: pitch (X) and yaw (Y) with order YXZ
    // Three.js camera faces -Z by default; adding Math.PI aligns it with +Z (down the road towards the cart)
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.y = yaw + Math.PI;
    this.camera.rotation.x = pitch;
    this.camera.rotation.z = 0;

    // Smooth FOV interpolation (e.g. slight FOV kick on sprint)
    if (Math.abs(this.camera.fov - fovTarget) > 0.05) {
      this.camera.fov += (fovTarget - this.camera.fov) * (1 - Math.exp(-10 * dt));
      this.camera.updateProjectionMatrix();
    }

    // Keep sun stationary in world space while walking; only step in exact shadow-texel increments every 15m
    if (Math.abs(playerZ - this.sunZ) > 15) {
      const texelZ = 270 / 4096;
      this.sunZ = Math.round(playerZ / texelZ) * texelZ;
      const sunCenterX = roadCenterX(this.sunZ);
      this.sun.position.set(sunCenterX + 18, 24, this.sunZ);
      this.sun.target.position.set(sunCenterX, 0, this.sunZ);
      this.sun.target.updateMatrixWorld();
    }
    // Dynamic forest breathing + smooth 4-zone atmosphere blending (zero per-frame allocations)
    const targetCanopy = canopyDensity(playerZ);
    this.currentCanopy += (targetCanopy - this.currentCanopy) * (1 - Math.exp(-1.8 * dt));
    const targetZone = zoneWeights(playerZ);
    const zk = 1 - Math.exp(-1.6 * dt);
    this.zoneBlend.clearing += (targetZone.clearing - this.zoneBlend.clearing) * zk;
    this.zoneBlend.tunnel += (targetZone.tunnel - this.zoneBlend.tunnel) * zk;
    this.zoneBlend.ruins += (targetZone.ruins - this.zoneBlend.ruins) * zk;
    this.zoneBlend.ravine += (targetZone.ravine - this.zoneBlend.ravine) * zk;

    let sunInt = 0;
    let hemiInt = 0;
    let fogNear = 0;
    let fogFar = 0;
    let exposure = 0;
    this.tmpSunCol.setRGB(0, 0, 0);
    this.tmpHemiSky.setRGB(0, 0, 0);
    this.tmpHemiGnd.setRGB(0, 0, 0);
    this.tmpFogCol.setRGB(0, 0, 0);
    for (const key of ZONE_ORDER) {
      const w = this.zoneBlend[key];
      if (w <= 0.0001) continue;
      const p = this.zonePalettes[key];
      sunInt += p.sunInt * w;
      hemiInt += p.hemiInt * w;
      fogNear += p.fogNear * w;
      fogFar += p.fogFar * w;
      exposure += p.exposure * w;
      this.tmpSunCol.r += p.sunCol.r * w;
      this.tmpSunCol.g += p.sunCol.g * w;
      this.tmpSunCol.b += p.sunCol.b * w;
      this.tmpHemiSky.r += p.hemiSky.r * w;
      this.tmpHemiSky.g += p.hemiSky.g * w;
      this.tmpHemiSky.b += p.hemiSky.b * w;
      this.tmpHemiGnd.r += p.hemiGnd.r * w;
      this.tmpHemiGnd.g += p.hemiGnd.g * w;
      this.tmpHemiGnd.b += p.hemiGnd.b * w;
      this.tmpFogCol.r += p.fogCol.r * w;
      this.tmpFogCol.g += p.fogCol.g * w;
      this.tmpFogCol.b += p.fogCol.b * w;
    }

    // Subtle local canopy breathing around the current zone's palette
    const d = this.currentCanopy;
    const breath = 1 + (0.5 - d) * 0.14;
    this.sun.intensity = sunInt * breath;
    this.sun.color.copy(this.tmpSunCol);
    this.hemi.intensity = hemiInt * (1 + (0.5 - d) * 0.1);
    this.hemi.color.copy(this.tmpHemiSky);
    this.hemi.groundColor.copy(this.tmpHemiGnd);
    this.fog.near = fogNear + (0.5 - d) * 3.0;
    this.fog.far = fogFar + (0.5 - d) * 6.0;
    this.fog.color.copy(this.tmpFogCol);
    this.renderer.toneMappingExposure = exposure + (0.5 - d) * 0.04;

    this.road.update(playerZ);
    this.motes.update(playerZ, dt, d);
  }

  render(): void {
    this.renderer.render(this.scene, this.camera);
  }
}

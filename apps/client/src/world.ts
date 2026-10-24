import * as THREE from 'three';
import { PAL, box, buildBush, buildLog, buildRock, buildTallPine, buildTree } from './models';
import { ROAD_HALF_WIDTH } from '@forge/shared';

export const CHUNK_LENGTH = 40;
export const ACTIVE_CHUNKS = 3;
const GROUND_WIDTH = 120;

function mulberry32(seed: number): () => number {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Chunk {
  group: THREE.Group;
  decor: THREE.Group;
  index: number;
}

/** Pool of exactly 3 road chunks, recycled ahead of the cart as it advances. */
export class RoadChunks {
  readonly group = new THREE.Group();
  private chunks: Chunk[] = [];

  constructor() {
    for (let i = 0; i < ACTIVE_CHUNKS; i++) {
      const group = new THREE.Group();
      // Main meadow base
      const ground = box(GROUND_WIDTH, 0.6, CHUNK_LENGTH, PAL.grass, 0, -0.3, 0);
      ground.castShadow = false;
      group.add(ground);

      // Dirt road in the center
      const road = box(ROAD_HALF_WIDTH * 2, 0.62, CHUNK_LENGTH, PAL.dirt, 0, -0.3, 0);
      road.castShadow = false;
      group.add(road);

      // Worn centre cart wheel ruts
      for (const x of [-1.2, 1.2]) {
        const rut = box(0.5, 0.64, CHUNK_LENGTH, PAL.dirtDark, x, -0.3, 0);
        rut.castShadow = false;
        group.add(rut);
      }

      // Rolling forested embankments and hills along both flanks (eliminates the flat-world look)
      for (const side of [-1, 1]) {
        // Lower verge slope
        const b1 = box(14, 1.1, CHUNK_LENGTH, PAL.grassDark, side * 13, 0.25, 0);
        b1.castShadow = false;
        group.add(b1);

        // Mid-forest ridge
        const b2 = box(16, 2.2, CHUNK_LENGTH, 0x52873d, side * 24, 0.8, 0);
        b2.castShadow = false;
        group.add(b2);

        // Towering deep-woods background ridge
        const b3 = box(22, 3.8, CHUNK_LENGTH, 0x386127, side * 38, 1.5, 0);
        b3.castShadow = false;
        group.add(b3);
      }

      const decor = new THREE.Group();
      group.add(decor);
      this.group.add(group);
      this.chunks.push({ group, decor, index: -999 });
    }
    this.update(0);
  }

  /** Make sure chunks cover [current-1, current+1] where current = floor(z / length). */
  update(cartZ: number): void {
    const current = Math.floor(cartZ / CHUNK_LENGTH);
    const wanted: number[] = [];
    for (let i = current - 1; i <= current + 1; i++) wanted.push(i);
    const free = this.chunks.filter((c) => !wanted.includes(c.index));
    for (const idx of wanted) {
      if (this.chunks.some((c) => c.index === idx)) continue;
      const c = free.pop();
      if (c) this.assign(c, idx);
    }
  }

  private assign(c: Chunk, index: number): void {
    c.index = index;
    c.group.position.z = index * CHUNK_LENGTH + CHUNK_LENGTH / 2;
    c.decor.clear();
    const rng = mulberry32(index * 7919 + 13);
    const half = CHUNK_LENGTH / 2;

    // Both forest flanks
    for (const side of [-1, 1]) {
      // 1. Forest verge edge undergrowth: bushes, rocks, fallen mossy logs
      for (let z = -half + 1.5; z < half - 1; z += 3.2 + rng() * 1.8) {
        const x = side * (6.8 + rng() * 3.0);
        const r = rng();
        if (r < 0.4) {
          const bush = buildBush(rng);
          bush.position.set(x, 0.1, z);
          c.decor.add(bush);
        } else if (r < 0.7) {
          const rock = buildRock(rng);
          rock.position.set(x, 0.1, z);
          c.decor.add(rock);
        } else {
          const log = buildLog(rng);
          log.position.set(x, 0.1, z);
          c.decor.add(log);
        }
      }

      // 2. Mid-woods: dense deciduous and mixed pines forming a thick canopy
      for (let z = -half + 1; z < half; z += 2.2 + rng() * 1.2) {
        const x = side * (10 + rng() * 8.5);
        const y = 0.5 + rng() * 0.4;
        const t = buildTree(rng);
        t.position.set(x, y, z);
        c.decor.add(t);
      }

      // 3. Deep woods / forest wall: towering ancient pines rising from the ridge
      for (let z = -half + 1; z < half; z += 2.6 + rng() * 1.5) {
        const x = side * (19 + rng() * 22);
        const y = 1.3 + rng() * 1.2;
        const pine = buildTallPine(rng);
        pine.position.set(x, y, z);
        c.decor.add(pine);
      }

      // Second staggered layer in deep woods to completely block the horizon
      for (let z = -half + 2.2; z < half; z += 3.2 + rng() * 1.6) {
        const x = side * (26 + rng() * 20);
        const y = 1.8 + rng() * 1.4;
        const pine = buildTallPine(rng);
        pine.position.set(x, y, z);
        c.decor.add(pine);
      }
    }

    // Road-edge guide stones
    for (let z = -half + 1; z < half; z += 2.5 + rng()) {
      for (const side of [-1, 1]) {
        if (rng() < 0.6) {
          const s = box(0.35 + rng() * 0.2, 0.25, 0.4, PAL.rock, side * (ROAD_HALF_WIDTH + 0.1), 0.1, z);
          s.castShadow = false;
          c.decor.add(s);
        }
      }
    }
  }
}

/** Scene, lights, camera, renderer. */
export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(50, 1, 0.1, 200);
  readonly sun: THREE.DirectionalLight;
  readonly road = new RoadChunks();
  private camPos = new THREE.Vector3(0, 11, -14);
  private shake = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene.background = new THREE.Color(0xa2d3e4);
    // Soft forest mist blending into the dense pines
    this.scene.fog = new THREE.Fog(0x92c2b0, 35, 110);

    this.scene.add(new THREE.HemisphereLight(0xe4f7ff, 0x6e914e, 1.15));

    // Warm sun; shadow frustum is small and follows the cart perimeter.
    this.sun = new THREE.DirectionalLight(0xffe0b0, 2.6);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = -18;
    sc.right = 18;
    sc.top = 18;
    sc.bottom = -18;
    sc.near = 1;
    sc.far = 80;
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.04;
    this.scene.add(this.sun, this.sun.target);

    this.scene.add(this.road.group);

    this.camera.position.copy(this.camPos);
    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  resize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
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

    // keep sun + shadow frustum centered near the player and cart
    const midZ = (playerZ + cartZ) * 0.5;
    this.sun.position.set(14, 26, midZ - 10);
    this.sun.target.position.set(0, 0, midZ);
    this.road.update(playerZ);
  }

  render(): void {
    this.renderer.render(this.scene, this.camera);
  }
}

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { CART_HALF_X, CART_HALF_Z, OX_OFFSET_Z, ANVIL_OFFSET, RACK_OFFSET, PLAYER_COLORS } from '@forge/shared';
import type { EnemyKind } from '@forge/shared';

/** Palette: warm timber, brass/iron accents, lush greens, soft dirt. */
export const PAL = {
  timber: 0xa8683a,
  timberDark: 0x7a4626,
  timberLight: 0xc98a52,
  iron: 0x5d6770,
  ironDark: 0x3a4148,
  brass: 0xd9a63a,
  canvas: 0xf2e3c0,
  skin: 0xf0c49a,
  grass: 0x7fb857,
  grassDark: 0x5f9b46,
  dirt: 0xc9a06a,
  dirtDark: 0xb08850,
  leaf: 0x4f9a45,
  leafLight: 0x74b84f,
  pine: 0x2f7a52,
  rock: 0x9a9a92,
  goblin: 0x6fae45,
  bandit: 0x8c3b2e,
  ox: 0x8a5a3a,
  sky: 0xbfe3f2,
};

const matCache = new Map<number, THREE.MeshStandardMaterial>();
export function mat(color: number): THREE.MeshStandardMaterial {
  let m = matCache.get(color);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.9, metalness: 0 });
    matCache.set(color, m);
  }
  return m;
}
const metalMat = (color: number) => {
  const key = color + 0x1000000;
  let m = matCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.45, metalness: 0.55 });
    matCache.set(key, m);
  }
  return m;
};

const geoCache = new Map<string, THREE.BufferGeometry>();
function cached<T extends THREE.BufferGeometry>(key: string, make: () => T): T {
  let g = geoCache.get(key) as T | undefined;
  if (!g) {
    g = make();
    geoCache.set(key, g);
  }
  return g;
}

export function box(w: number, h: number, d: number, color: number, x = 0, y = 0, z = 0, metal = false): THREE.Mesh {
  const m = new THREE.Mesh(
    cached(`b${w},${h},${d}`, () => new THREE.BoxGeometry(w, h, d)),
    metal ? metalMat(color) : mat(color),
  );
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

export function cyl(rt: number, rb: number, h: number, seg: number, color: number, x = 0, y = 0, z = 0, metal = false): THREE.Mesh {
  const m = new THREE.Mesh(
    cached(`c${rt},${rb},${h},${seg}`, () => new THREE.CylinderGeometry(rt, rb, h, seg)),
    metal ? metalMat(color) : mat(color),
  );
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

export function ico(r: number, detail: number, color: number, x = 0, y = 0, z = 0): THREE.Mesh {
  const m = new THREE.Mesh(
    cached(`i${r},${detail}`, () => new THREE.IcosahedronGeometry(r, detail)),
    mat(color),
  );
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

export function cone(r: number, h: number, seg: number, color: number, x = 0, y = 0, z = 0): THREE.Mesh {
  const m = new THREE.Mesh(
    cached(`k${r},${h},${seg}`, () => new THREE.ConeGeometry(r, h, seg)),
    mat(color),
  );
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

/* ------------------------------ caravan kit ------------------------------- */

interface CaravanKit {
  ox: THREE.Group;
  sword: THREE.Group;
  loot: THREE.Group;
  player: THREE.Group;
}

let caravanKit: CaravanKit | null = null;

export async function loadCaravanKit(): Promise<void> {
  try {
    const loader = new GLTFLoader();
    const [ox, sword, loot, player] = await Promise.all([
      loader.loadAsync('/models/ox_n64.glb'),
      loader.loadAsync('/models/sword_n64.glb'),
      loader.loadAsync('/models/loot_n64.glb'),
      loader.loadAsync('/models/player_n64.glb'),
    ]);
    caravanKit = {
      ox: prepareGltfProp(ox.scene),
      sword: prepareGltfProp(sword.scene),
      loot: prepareGltfProp(loot.scene),
      player: prepareGltfProp(player.scene),
    };
  } catch (err) {
    console.warn('Failed to load N64 caravan kit, using procedural fallbacks:', err);
  }
}

/* --------------------------------- sword --------------------------------- */

export function buildSword(): THREE.Group {
  if (caravanKit) return caravanKit.sword.clone(true);
  const g = new THREE.Group();
  g.add(box(0.1, 0.9, 0.04, 0xd8dee3, 0, 0.55, 0, true));
  g.add(box(0.36, 0.07, 0.08, PAL.brass, 0, 0.08, 0, true));
  g.add(box(0.08, 0.28, 0.08, PAL.timberDark, 0, -0.08, 0));
  return g;
}

/* ---------------------------------- cart ---------------------------------- */

export interface CartModel {
  group: THREE.Group;
  wheels: THREE.Object3D[];
  rackSwords: THREE.Object3D[];
  ox: OxModel;
  anvil: THREE.Object3D;
  lanternLight?: THREE.PointLight;
  anvilGlow?: THREE.PointLight;
}

export interface OxModel {
  group: THREE.Group;
  legs: THREE.Object3D[];
}

function buildOx(): OxModel {
  if (caravanKit) {
    const g = caravanKit.ox.clone(true);
    const legs: THREE.Object3D[] = [];
    for (const name of ['Leg_FL', 'Leg_FR', 'Leg_RL', 'Leg_RR']) {
      const leg = g.getObjectByName(name);
      if (leg) legs.push(leg);
    }
    return { group: g, legs };
  }
  const g = new THREE.Group();
  const legs: THREE.Object3D[] = [];
  g.add(box(0.9, 0.8, 1.7, PAL.ox, 0, 1.0, 0));
  g.add(box(0.7, 0.55, 0.5, PAL.timberLight, 0, 1.15, 0.9)); // shoulder hump
  g.add(box(0.6, 0.55, 0.6, PAL.ox, 0, 1.2, 1.3)); // head
  g.add(box(0.4, 0.25, 0.25, 0xf0d9c0, 0, 1.08, 1.66)); // muzzle
  g.add(cone(0.07, 0.4, 5, PAL.canvas, 0.38, 1.6, 1.3).rotateZ(-0.7));
  g.add(cone(0.07, 0.4, 5, PAL.canvas, -0.38, 1.6, 1.3).rotateZ(0.7));
  g.add(box(0.1, 0.5, 0.1, PAL.timberDark, 0, 1.0, -0.95).rotateX(0.3)); // tail
  g.add(box(1.0, 0.12, 0.5, PAL.timberDark, 0, 1.5, 0.55)); // yoke
  for (const [x, z] of [
    [-0.28, 0.6],
    [0.28, 0.6],
    [-0.28, -0.6],
    [0.28, -0.6],
  ] as const) {
    const leg = new THREE.Group();
    leg.position.set(x, 0.7, z);
    const m = box(0.22, 0.7, 0.22, PAL.timberDark, 0, -0.35, 0);
    leg.add(m);
    leg.add(box(0.26, 0.1, 0.26, 0x2b2420, 0, -0.68, 0));
    g.add(leg);
    legs.push(leg);
  }
  return { group: g, legs };
}

export function buildCart(): CartModel {
  const g = new THREE.Group();
  const wheels: THREE.Object3D[] = [];

  // bed + sides
  g.add(box(2.4, 0.2, 3.8, PAL.timber, 0, 0.85, 0));
  g.add(box(0.14, 0.6, 3.8, PAL.timberLight, CART_HALF_X - 0.1, 1.25, 0));
  g.add(box(0.14, 0.6, 3.8, PAL.timberLight, -CART_HALF_X + 0.1, 1.25, 0));
  g.add(box(2.4, 0.6, 0.14, PAL.timberLight, 0, 1.25, CART_HALF_Z - 0.1));
  // iron straps
  for (const z of [-1.2, 0, 1.2]) {
    g.add(box(2.46, 0.1, 0.1, PAL.iron, 0, 1.4, z, true));
  }
  // canvas hoop cover over the front half
  for (const z of [0.3, 1.0, 1.7]) {
    g.add(box(0.1, 1.1, 0.1, PAL.timberDark, CART_HALF_X - 0.15, 1.8, z));
    g.add(box(0.1, 1.1, 0.1, PAL.timberDark, -CART_HALF_X + 0.15, 1.8, z));
    g.add(box(2.5, 0.1, 0.1, PAL.timberDark, 0, 2.35, z));
  }
  g.add(box(2.7, 0.08, 1.6, PAL.canvas, 0, 2.43, 1.0));
  g.add(box(0.1, 0.9, 1.6, PAL.canvas, CART_HALF_X + 0.1, 2.0, 1.0).rotateZ(0));
  // cargo crates + barrel
  g.add(box(0.7, 0.6, 0.7, PAL.timberLight, 0.5, 1.25, 1.4));
  g.add(cyl(0.35, 0.35, 0.8, 8, PAL.timberDark, -0.5, 1.35, 1.5));
  // lantern at front with dynamic warm light
  g.add(box(0.14, 0.9, 0.14, PAL.iron, 0.9, 1.7, 2.0, true));
  const lanternBulb = new THREE.Mesh(
    new THREE.BoxGeometry(0.28, 0.28, 0.28),
    new THREE.MeshBasicMaterial({ color: 0xffe28a }),
  );
  lanternBulb.position.set(0.9, 2.25, 2.0);
  g.add(lanternBulb);
  const lanternLight = new THREE.PointLight(0xff9d2e, 5.5, 18, 1.3);
  lanternLight.position.set(0.9, 2.25, 2.2);
  g.add(lanternLight);

  // wheels
  for (const [x, z] of [
    [1.3, -1.2],
    [-1.3, -1.2],
    [1.3, 1.2],
    [-1.3, 1.2],
  ] as const) {
    const w = new THREE.Group();
    w.position.set(x, 0.6, z);
    const rim = cyl(0.6, 0.6, 0.16, 10, PAL.timberDark);
    rim.rotation.z = Math.PI / 2;
    w.add(rim);
    const hub = cyl(0.14, 0.14, 0.24, 6, PAL.brass, 0, 0, 0, true);
    hub.rotation.z = Math.PI / 2;
    w.add(hub);
    for (let i = 0; i < 3; i++) {
      const spoke = box(0.12, 1.15, 0.1, PAL.timberLight, x > 0 ? 0.04 : -0.04, 0, 0);
      spoke.rotation.x = (i * Math.PI) / 3;
      w.add(spoke);
    }
    g.add(w);
    wheels.push(w);
  }

  // anvil on rear with warm forge glow
  const anvil = new THREE.Group();
  anvil.position.set(ANVIL_OFFSET.x, 1.0, ANVIL_OFFSET.z + 0.35);
  anvil.add(box(1.3, 0.12, 0.9, PAL.timberDark, 0, 0, 0)); // mounting platform
  anvil.add(box(0.5, 0.35, 0.4, PAL.ironDark, 0, 0.25, 0, true));
  anvil.add(box(0.8, 0.2, 0.3, PAL.iron, 0, 0.5, 0, true));
  anvil.add(cone(0.12, 0.35, 4, PAL.iron, 0.55, 0.5, 0).rotateZ(-Math.PI / 2));
  const anvilGlow = new THREE.PointLight(0xff5e1a, 2.4, 7.5, 1.5);
  anvilGlow.position.set(0, 0.85, -0.1);
  anvil.add(anvilGlow);
  g.add(anvil);

  // sword rack (mounted on the top rail of the left side)
  const rack = new THREE.Group();
  // Positioned directly on the left rail top (x: -CART_HALF_X, y: 1.55, z: RACK_OFFSET.z)
  rack.position.set(-CART_HALF_X + 0.05, 1.55, RACK_OFFSET.z);
  // Sturdy wooden rack stand with iron brackets
  rack.add(box(0.24, 0.16, 1.6, PAL.timberDark, 0, 0, 0));
  rack.add(box(0.26, 0.22, 0.12, PAL.iron, 0, 0.05, -0.65, true));
  rack.add(box(0.26, 0.22, 0.12, PAL.iron, 0, 0.05, 0.65, true));

  const rackSwords: THREE.Object3D[] = [];
  for (let i = 0; i < 4; i++) {
    const s = buildSword();
    // Swords stand upright angled out slightly (-X) for clear visibility from any perspective
    s.position.set(-0.08, 0.45, -0.48 + i * 0.32);
    s.rotation.set(-0.10, 0, 0.25);
    s.scale.setScalar(0.9); // Full size spare swords
    s.visible = false;
    rack.add(s);
    rackSwords.push(s);
  }
  g.add(rack);

  // hitch pole + ox
  g.add(box(0.14, 0.14, 2.2, PAL.timberDark, 0, 1.0, CART_HALF_Z + 0.8));
  const ox = buildOx();
  ox.group.position.set(0, 0, OX_OFFSET_Z);
  g.add(ox.group);

  return { group: g, wheels, rackSwords, ox, anvil, lanternLight, anvilGlow };
}

export async function loadCart(): Promise<CartModel> {
  try {
    const loader = new GLTFLoader();
    const gltf = await loader.loadAsync('/models/cart_n64.glb');

    const g = new THREE.Group();
    g.add(gltf.scene);

    const wheels: THREE.Object3D[] = [];
    const wheelNames = new Set(['Wheel_FL', 'Wheel_FR', 'Wheel_RL', 'Wheel_RR']);
    let anvilNode: THREE.Object3D | null = null;

    gltf.scene.traverse((obj) => {
      if (wheelNames.has(obj.name)) wheels.push(obj);
      if (obj.name === 'Anvil') anvilNode = obj;

      if (obj instanceof THREE.Mesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (m instanceof THREE.MeshStandardMaterial && m.map) {
            m.map.magFilter = THREE.LinearFilter;
            m.map.minFilter = THREE.LinearMipmapLinearFilter;
            m.map.needsUpdate = true;
          }
        }
      }
    });

    // Ensure warm forge glow is attached to the Anvil node (or fallback group)
    const anvil: THREE.Object3D = anvilNode ?? (() => {
      const a = new THREE.Group();
      a.position.set(ANVIL_OFFSET.x, 1.0, ANVIL_OFFSET.z + 0.35);
      g.add(a);
      return a;
    })();
    const anvilGlow = new THREE.PointLight(0xff6a1f, 2.2, 7.0, 1.5);
    anvilGlow.position.set(0, 0.85, -0.1);
    anvil.add(anvilGlow);

    // Front lantern warm point light (balanced for enchanted daytime forest)
    const lanternLight = new THREE.PointLight(0xffad3b, 2.6, 11, 1.4);
    lanternLight.position.set(1.28, 2.12, 2.28);
    g.add(lanternLight);

    // Attach spare swords on the left sword rack
    const rackSwords: THREE.Object3D[] = [];
    const rackMount = new THREE.Group();
    rackMount.position.set(-CART_HALF_X - 0.04, 1.55, RACK_OFFSET.z);
    for (let i = 0; i < 4; i++) {
      const s = buildSword();
      s.position.set(-0.08, 0.45, -0.48 + i * 0.32);
      s.rotation.set(-0.10, 0, 0.25);
      s.scale.setScalar(0.9);
      s.visible = false;
      rackMount.add(s);
      rackSwords.push(s);
    }
    g.add(rackMount);

    // Keep the procedural ox pulling the wagon for now
    const ox = buildOx();
    ox.group.position.set(0, 0, OX_OFFSET_Z);
    g.add(ox.group);

    return { group: g, wheels, rackSwords, ox, anvil, lanternLight, anvilGlow };
  } catch (err) {
    console.warn('Failed to load /models/cart_n64.glb, falling back to procedural cart:', err);
    return buildCart();
  }
}

/* ------------------------------- characters ------------------------------- */

export interface CharacterModel {
  group: THREE.Group;
  armR: THREE.Object3D;
  armL: THREE.Object3D;
  legR: THREE.Object3D;
  legL: THREE.Object3D;
  body: THREE.Object3D;
  weapon: THREE.Object3D | null;
  bodyBaseY?: number;
  head?: THREE.Object3D;
  forearmR?: THREE.Object3D;
  forearmL?: THREE.Object3D;
  shinR?: THREE.Object3D;
  shinL?: THREE.Object3D;
  tail?: THREE.Object3D;
}

function limb(w: number, h: number, color: number, x: number, y: number): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, y, 0);
  g.add(box(w, h, w, color, 0, -h / 2, 0));
  return g;
}

export function buildPlayer(colorIndex: number): CharacterModel {
  const tunic = PLAYER_COLORS[colorIndex % PLAYER_COLORS.length];
  if (caravanKit) {
    const g = caravanKit.player.clone(true);
    g.traverse((obj) => {
      if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshStandardMaterial) {
        if (obj.material.name === 'N64_Tunic') {
          const cloned = obj.material.clone();
          cloned.color.setHex(tunic);
          obj.material = cloned;
        }
      }
    });
    const body = g.getObjectByName('Body') ?? g;
    const armR = g.getObjectByName('ArmR') ?? new THREE.Group();
    const armL = g.getObjectByName('ArmL') ?? new THREE.Group();
    const legR = g.getObjectByName('LegR') ?? new THREE.Group();
    const legL = g.getObjectByName('LegL') ?? new THREE.Group();
    const head = g.getObjectByName('Head') ?? undefined;
    const forearmR = g.getObjectByName('ForearmR') ?? undefined;
    const forearmL = g.getObjectByName('ForearmL') ?? undefined;
    const shinR = g.getObjectByName('ShinR') ?? undefined;
    const shinL = g.getObjectByName('ShinL') ?? undefined;
    const weapon = buildSword();
    if (forearmR) {
      weapon.position.set(0, -0.26, 0.06);
      weapon.rotation.x = Math.PI / 2;
      forearmR.add(weapon);
    } else {
      weapon.position.set(0, -0.56, 0.12);
      weapon.rotation.x = Math.PI / 2;
      armR.add(weapon);
    }
    return {
      group: g,
      armR,
      armL,
      legR,
      legL,
      body,
      weapon,
      bodyBaseY: body.position.y,
      head,
      forearmR,
      forearmL,
      shinR,
      shinL,
    };
  }
  const g = new THREE.Group();
  const body = new THREE.Group();
  g.add(body);
  body.add(box(0.7, 0.75, 0.45, tunic, 0, 1.0, 0));
  body.add(box(0.74, 0.12, 0.5, PAL.timberDark, 0, 0.68, 0)); // belt
  body.add(box(0.14, 0.14, 0.04, PAL.brass, 0, 0.68, 0.26, true)); // buckle
  body.add(ico(0.36, 0, PAL.skin, 0, 1.75, 0)); // head
  const hat = cone(0.38, 0.4, 6, tunic, 0, 2.15, 0);
  body.add(hat);
  body.add(box(0.1, 0.1, 0.04, 0x2b2420, 0.12, 1.78, 0.32));
  body.add(box(0.1, 0.1, 0.04, 0x2b2420, -0.12, 1.78, 0.32));
  const armR = limb(0.2, 0.65, PAL.skin, 0.46, 1.32);
  const armL = limb(0.2, 0.65, PAL.skin, -0.46, 1.32);
  body.add(armR, armL);
  const legR = limb(0.26, 0.65, PAL.timberDark, 0.18, 0.65);
  const legL = limb(0.26, 0.65, PAL.timberDark, -0.18, 0.65);
  g.add(legR, legL);
  const weapon = buildSword();
  weapon.position.set(0, -0.6, 0.12);
  weapon.rotation.x = Math.PI / 2;
  armR.add(weapon);
  return { group: g, armR, armL, legR, legL, body, weapon };
}

/* ------------------------------- enemy kit -------------------------------- */

let enemyKit: Record<EnemyKind, THREE.Group> | null = null;

export async function loadEnemyKit(): Promise<void> {
  try {
    const loader = new GLTFLoader();
    const [goblin, bandit, wolf, ogre] = await Promise.all([
      loader.loadAsync('/models/goblin_n64.glb'),
      loader.loadAsync('/models/bandit_n64.glb'),
      loader.loadAsync('/models/wolf_n64.glb'),
      loader.loadAsync('/models/ogre_n64.glb'),
    ]);
    enemyKit = {
      goblin: prepareGltfProp(goblin.scene),
      bandit: prepareGltfProp(bandit.scene),
      wolf: prepareGltfProp(wolf.scene),
      ogre: prepareGltfProp(ogre.scene),
    };
  } catch (err) {
    console.warn('Failed to load N64 enemy kit, using procedural fallbacks:', err);
  }
}

export function buildEnemy(kind: EnemyKind): CharacterModel {
  if (enemyKit) {
    const g = enemyKit[kind].clone(true);
    const body = g.getObjectByName('Body') ?? g;
    const armR = g.getObjectByName('ArmR') ?? new THREE.Group();
    const armL = g.getObjectByName('ArmL') ?? new THREE.Group();
    const legR = g.getObjectByName('LegR') ?? new THREE.Group();
    const legL = g.getObjectByName('LegL') ?? new THREE.Group();
    return {
      group: g,
      armR,
      armL,
      legR,
      legL,
      body,
      weapon: null,
      bodyBaseY: body.position.y,
      head: g.getObjectByName('Head'),
      forearmR: g.getObjectByName('ForearmR'),
      forearmL: g.getObjectByName('ForearmL'),
      shinR: g.getObjectByName('ShinR'),
      shinL: g.getObjectByName('ShinL'),
      tail: g.getObjectByName('Tail'),
    };
  }
  const g = new THREE.Group();
  const body = new THREE.Group();
  g.add(body);

  if (kind === 'goblin') {
    g.scale.setScalar(0.85);
    body.add(box(0.6, 0.6, 0.45, PAL.timberDark, 0, 0.9, 0));
    body.add(ico(0.38, 0, PAL.goblin, 0, 1.5, 0));
    body.add(cone(0.12, 0.45, 4, PAL.goblin, 0.45, 1.58, 0).rotateZ(-1.3));
    body.add(cone(0.12, 0.45, 4, PAL.goblin, -0.45, 1.58, 0).rotateZ(1.3));
    body.add(box(0.1, 0.1, 0.04, 0xffe14a, 0.14, 1.55, 0.32));
    body.add(box(0.1, 0.1, 0.04, 0xffe14a, -0.14, 1.55, 0.32));

    const armR = limb(0.18, 0.6, PAL.goblin, 0.46, 1.25);
    const armL = limb(0.18, 0.6, PAL.goblin, -0.46, 1.25);
    body.add(armR, armL);
    const legR = limb(0.24, 0.65, PAL.ironDark, 0.18, 0.65);
    const legL = limb(0.24, 0.65, PAL.ironDark, -0.18, 0.65);
    g.add(legR, legL);

    const weapon = new THREE.Group();
    weapon.add(box(0.08, 0.5, 0.04, 0xb8bec4, 0, 0.35, 0, true));
    weapon.add(box(0.07, 0.2, 0.07, PAL.timberDark, 0, -0.05, 0));
    weapon.position.set(0, -0.6, 0.12);
    weapon.rotation.x = Math.PI / 2;
    armR.add(weapon);
    return { group: g, armR, armL, legR, legL, body, weapon };
  }

  if (kind === 'bandit') {
    g.scale.setScalar(1.05);
    body.add(box(0.8, 0.9, 0.5, PAL.bandit, 0, 1.0, 0));
    body.add(ico(0.36, 0, PAL.skin, 0, 1.8, 0));
    body.add(box(0.8, 0.35, 0.7, 0x3d2a26, 0, 1.9, -0.02)); // hood
    body.add(box(0.74, 0.18, 0.06, 0x241a18, 0, 1.78, 0.33)); // mask
    body.add(box(0.1, 0.06, 0.04, 0xffffff, 0.12, 1.8, 0.37));
    body.add(box(0.1, 0.06, 0.04, 0xffffff, -0.12, 1.8, 0.37));

    const armR = limb(0.20, 0.65, PAL.skin, 0.52, 1.32);
    const armL = limb(0.20, 0.65, PAL.skin, -0.52, 1.32);
    body.add(armR, armL);
    const legR = limb(0.26, 0.65, PAL.ironDark, 0.20, 0.65);
    const legL = limb(0.26, 0.65, PAL.ironDark, -0.20, 0.65);
    g.add(legR, legL);

    const weapon = new THREE.Group();
    weapon.add(box(0.1, 0.65, 0.05, 0xd0d5da, 0, 0.42, 0, true));
    weapon.add(box(0.28, 0.06, 0.08, PAL.brass, 0, 0.1, 0, true));
    weapon.add(box(0.08, 0.22, 0.08, PAL.timberDark, 0, -0.06, 0));
    weapon.position.set(0, -0.65, 0.12);
    weapon.rotation.x = Math.PI / 2;
    armR.add(weapon);
    return { group: g, armR, armL, legR, legL, body, weapon };
  }

  if (kind === 'wolf') {
    // Quadruped Wolf model
    g.scale.setScalar(0.95);
    const wolfFur = 0x3c3836;
    const wolfUnder = 0x665c54;
    // Torso / chest
    body.add(box(0.5, 0.52, 1.05, wolfFur, 0, 0.58, 0));
    body.add(box(0.44, 0.45, 0.4, wolfUnder, 0, 0.62, 0.38));
    // Head + Snout
    const head = new THREE.Group();
    head.position.set(0, 0.78, 0.65);
    head.add(box(0.38, 0.36, 0.42, wolfFur, 0, 0, 0));
    head.add(box(0.24, 0.22, 0.34, 0x282828, 0, -0.06, 0.32)); // muzzle
    // Ears
    head.add(cone(0.07, 0.22, 4, wolfFur, 0.13, 0.25, -0.05).rotateZ(-0.2));
    head.add(cone(0.07, 0.22, 4, wolfFur, -0.13, 0.25, -0.05).rotateZ(0.2));
    // Glowing yellow eyes
    head.add(box(0.06, 0.06, 0.03, 0xfabd2f, 0.11, 0.05, 0.22));
    head.add(box(0.06, 0.06, 0.03, 0xfabd2f, -0.11, 0.05, 0.22));
    body.add(head);

    // Tail
    body.add(box(0.14, 0.14, 0.5, wolfFur, 0, 0.68, -0.7).rotateX(-0.5));

    // 4 legs
    const armR = limb(0.16, 0.55, wolfFur, 0.22, 0.55); // Front right
    const armL = limb(0.16, 0.55, wolfFur, -0.22, 0.55); // Front left
    body.add(armR, armL);
    const legR = limb(0.18, 0.55, wolfFur, 0.20, 0.55); // Back right
    const legL = limb(0.18, 0.55, wolfFur, -0.20, 0.55); // Back left
    legR.position.z = -0.38;
    legL.position.z = -0.38;
    armR.position.z = 0.38;
    armL.position.z = 0.38;
    g.add(legR, legL);

    return { group: g, armR, armL, legR, legL, body, weapon: null };
  }

  // kind === 'ogre' (Brute Mini-Boss)
  g.scale.setScalar(1.65);
  const ogreSkin = 0x5a6345; // mossy green-gray
  const ogreCloth = 0x3d3224;
  // Massive hunched body
  body.add(box(1.2, 1.15, 0.8, ogreSkin, 0, 1.35, 0));
  body.add(box(1.24, 0.45, 0.84, ogreCloth, 0, 0.9, 0)); // tattered loincloth
  // Broad neck & head
  body.add(ico(0.48, 0, ogreSkin, 0, 2.1, 0.15));
  // Heavy jaw & tusks
  body.add(box(0.42, 0.25, 0.35, 0x485136, 0, 1.88, 0.38));
  body.add(cone(0.06, 0.18, 4, 0xe0d7bf, 0.15, 1.98, 0.52).rotateX(0.4));
  body.add(cone(0.06, 0.18, 4, 0xe0d7bf, -0.15, 1.98, 0.52).rotateX(0.4));
  // Small red angry eyes
  body.add(box(0.08, 0.07, 0.04, 0xcc241d, 0.15, 2.15, 0.48));
  body.add(box(0.08, 0.07, 0.04, 0xcc241d, -0.15, 2.15, 0.48));

  // Massive arms
  const armR = limb(0.35, 0.95, ogreSkin, 0.82, 1.65);
  const armL = limb(0.35, 0.95, ogreSkin, -0.82, 1.65);
  body.add(armR, armL);
  // Sturdy thick legs
  const legR = limb(0.42, 0.8, 0x352b20, 0.34, 0.8);
  const legL = limb(0.42, 0.8, 0x352b20, -0.34, 0.8);
  g.add(legR, legL);

  // Giant crude wooden spiked club
  const weapon = new THREE.Group();
  weapon.add(cyl(0.08, 0.09, 0.7, 6, PAL.timberDark, 0, 0, 0)); // handle
  weapon.add(cyl(0.24, 0.14, 0.9, 6, 0x4a3425, 0, 0.65, 0)); // heavy head
  // Spikes on club
  for (let s = 0; s < 4; s++) {
    const ang = (s * Math.PI) / 2;
    const spike = cone(0.06, 0.18, 4, PAL.iron, Math.cos(ang) * 0.22, 0.75, Math.sin(ang) * 0.22);
    spike.rotation.z = Math.cos(ang) * 1.2;
    spike.rotation.x = Math.sin(ang) * 1.2;
    weapon.add(spike);
  }
  weapon.position.set(0, -0.85, 0.25);
  weapon.rotation.x = Math.PI / 2;
  armR.add(weapon);

  return { group: g, armR, armL, legR, legL, body, weapon };
}

export function buildLoot(): THREE.Group {
  const g = new THREE.Group();
  if (caravanKit) {
    const pile = caravanKit.loot.clone(true);
    g.add(pile);
  } else {
    const ingot = box(0.55, 0.3, 0.3, PAL.iron, 0, 0.35, 0, true);
    ingot.rotation.y = 0.4;
    g.add(ingot);
    const top = box(0.4, 0.12, 0.2, 0xb4bcc2, 0, 0.55, 0, true);
    top.rotation.y = 0.4;
    g.add(top);
  }
  const ring = new THREE.Mesh(
    cached('ring', () => new THREE.RingGeometry(0.5, 0.65, 12)),
    new THREE.MeshBasicMaterial({ color: PAL.brass, transparent: true, opacity: 0.55, side: THREE.DoubleSide }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.04;
  g.add(ring);
  return g;
}

/* --------------------------------- scenery -------------------------------- */

interface ForestKit {
  oak: THREE.Group;
  pine: THREE.Group;
  bush: THREE.Group;
  rock: THREE.Group;
  log: THREE.Group;
}

let forestKit: ForestKit | null = null;

function prepareGltfProp(scene: THREE.Group): THREE.Group {
  scene.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (m instanceof THREE.MeshStandardMaterial && m.map) {
          m.map.magFilter = THREE.LinearFilter;
          m.map.minFilter = THREE.LinearMipmapLinearFilter;
          m.map.needsUpdate = true;
        }
      }
    }
  });
  return scene;
}

export async function loadForestKit(): Promise<void> {
  try {
    const loader = new GLTFLoader();
    const [oak, pine, bush, rock, log] = await Promise.all([
      loader.loadAsync('/models/tree_oak_n64.glb'),
      loader.loadAsync('/models/pine_n64.glb'),
      loader.loadAsync('/models/bush_n64.glb'),
      loader.loadAsync('/models/rock_n64.glb'),
      loader.loadAsync('/models/log_n64.glb'),
    ]);
    forestKit = {
      oak: prepareGltfProp(oak.scene),
      pine: prepareGltfProp(pine.scene),
      bush: prepareGltfProp(bush.scene),
      rock: prepareGltfProp(rock.scene),
      log: prepareGltfProp(log.scene),
    };
  } catch (err) {
    console.warn('Failed to load N64 forest kit, using procedural fallbacks:', err);
  }
}

export function buildTree(rng: () => number): THREE.Group {
  if (forestKit) {
    const useOak = rng() < 0.55;
    const g = (useOak ? forestKit.oak : forestKit.pine).clone(true);
    const s = useOak ? 0.95 + rng() * 0.55 : 0.72 + rng() * 0.42;
    g.scale.set(s * (0.9 + rng() * 0.2), s, s * (0.9 + rng() * 0.2));
    g.rotation.y = rng() * Math.PI * 2;
    return g;
  }
  const g = new THREE.Group();
  const s = 0.8 + rng() * 0.7;
  if (rng() < 0.5) {
    g.add(cyl(0.2, 0.28, 1.6, 6, PAL.timberDark, 0, 0.8, 0));
    g.add(ico(1.2, 0, rng() < 0.5 ? PAL.leaf : PAL.leafLight, 0, 2.5, 0));
    g.add(ico(0.8, 0, PAL.leafLight, 0.6, 3.2, 0.2));
  } else {
    g.add(cyl(0.18, 0.25, 1.0, 6, PAL.timberDark, 0, 0.5, 0));
    g.add(cone(1.3, 1.8, 7, PAL.pine, 0, 1.9, 0));
    g.add(cone(1.0, 1.6, 7, PAL.pine, 0, 3.0, 0));
    g.add(cone(0.65, 1.3, 7, 0x3b8c5d, 0, 4.0, 0));
  }
  g.scale.setScalar(s);
  g.rotation.y = rng() * Math.PI * 2;
  return g;
}

export function buildRock(rng: () => number): THREE.Object3D {
  if (forestKit) {
    const g = forestKit.rock.clone(true);
    const s = 0.5 + rng() * 0.75;
    g.scale.set(s * (0.9 + rng() * 0.3), s * (0.75 + rng() * 0.35), s * (0.9 + rng() * 0.3));
    g.rotation.y = rng() * Math.PI * 2;
    return g;
  }
  const r = 0.4 + rng() * 0.7;
  const m = new THREE.Mesh(
    cached(`rock${r.toFixed(1)}`, () => new THREE.DodecahedronGeometry(r, 0)),
    mat(PAL.rock),
  );
  m.scale.set(1, 0.65 + rng() * 0.3, 1);
  m.position.y = r * 0.35;
  m.rotation.set(rng(), rng() * 6, rng());
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

export function buildBush(rng: () => number): THREE.Group {
  if (forestKit) {
    const g = forestKit.bush.clone(true);
    const s = 0.85 + rng() * 0.55;
    g.scale.setScalar(s);
    g.rotation.y = rng() * Math.PI * 2;
    return g;
  }
  const g = new THREE.Group();
  g.add(ico(0.6, 0, PAL.leaf, 0, 0.4, 0));
  g.add(ico(0.45, 0, PAL.leafLight, 0.45, 0.3, 0.1));
  if (rng() < 0.4) g.add(ico(0.12, 0, 0xf2a0b8, 0.2, 0.85, 0.3));
  g.rotation.y = rng() * 6;
  return g;
}

/** Towering ancient pine for deep dense forest backdrop. */
export function buildTallPine(rng: () => number): THREE.Group {
  if (forestKit) {
    const g = forestKit.pine.clone(true);
    const s = 1.0 + rng() * 0.75;
    g.scale.set(s * (0.9 + rng() * 0.2), s * (1.0 + rng() * 0.25), s * (0.9 + rng() * 0.2));
    g.rotation.y = rng() * Math.PI * 2;
    return g;
  }
  const g = new THREE.Group();
  const s = 1.3 + rng() * 0.9;
  const darkPine = 0x214b30;
  const midPine = 0x2d6842;
  const lightPine = 0x3d8254;

  // Tall trunk
  g.add(cyl(0.24, 0.38, 2.2, 6, PAL.timberDark, 0, 1.1, 0));
  // 4 staggered conical tiers
  g.add(cone(1.8, 2.4, 7, darkPine, 0, 3.0, 0));
  g.add(cone(1.4, 2.2, 7, midPine, 0, 4.6, 0));
  g.add(cone(1.0, 2.0, 7, midPine, 0, 6.0, 0));
  g.add(cone(0.65, 1.6, 7, lightPine, 0, 7.2, 0));

  g.scale.setScalar(s);
  g.rotation.y = rng() * Math.PI * 2;
  return g;
}

/** Fallen mossy log for the forest edge undergrowth. */
export function buildLog(rng: () => number): THREE.Group {
  if (forestKit) {
    const g = forestKit.log.clone(true);
    const s = 0.85 + rng() * 0.45;
    g.scale.set(s * (0.95 + rng() * 0.3), s, s);
    g.rotation.y = rng() * Math.PI * 2;
    return g;
  }
  const g = new THREE.Group();
  const len = 2.2 + rng() * 1.5;
  const logMesh = cyl(0.22, 0.26, len, 6, PAL.timberDark);
  logMesh.rotation.z = Math.PI / 2;
  logMesh.position.set(0, 0.2, 0);
  g.add(logMesh);
  // Moss patch on top
  const moss = box(len * 0.6, 0.08, 0.3, 0x487a38, 0, 0.42, 0);
  g.add(moss);
  // Occasional wild mushroom
  if (rng() < 0.6) {
    const shroom = cone(0.08, 0.1, 4, 0xd9534f, (rng() - 0.5) * len * 0.5, 0.5, 0.05);
    g.add(shroom);
  }
  g.rotation.y = rng() * Math.PI;
  return g;
}

/* ------------------------------- road props ------------------------------- */

interface RoadPropsKit {
  lampPost: THREE.Group;
  signpost: THREE.Group;
  fence: THREE.Group;
  archStone: THREE.Group;
  mushroom: THREE.Group;
}

let roadPropsKit: RoadPropsKit | null = null;
let lanternHaloMat: THREE.SpriteMaterial | null = null;

function makeLanternHaloTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 3, 32, 32, 30);
  grad.addColorStop(0.0, 'rgba(255, 224, 148, 0.92)');
  grad.addColorStop(0.32, 'rgba(255, 186, 78, 0.45)');
  grad.addColorStop(0.70, 'rgba(255, 148, 42, 0.14)');
  grad.addColorStop(1.0, 'rgba(255, 128, 30, 0.0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  return tex;
}

function getLanternHaloMaterial(): THREE.SpriteMaterial {
  if (!lanternHaloMat) {
    lanternHaloMat = new THREE.SpriteMaterial({
      map: makeLanternHaloTexture(),
      color: 0xffd078,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
  }
  return lanternHaloMat;
}

export async function loadRoadProps(): Promise<void> {
  try {
    const loader = new GLTFLoader();
    const [lampPost, signpost, fence, archStone, mushroom] = await Promise.all([
      loader.loadAsync('/models/lamp_post_n64.glb'),
      loader.loadAsync('/models/signpost_n64.glb'),
      loader.loadAsync('/models/fence_n64.glb'),
      loader.loadAsync('/models/arch_stone_n64.glb'),
      loader.loadAsync('/models/mushroom_n64.glb'),
    ]);
    const shroomScene = prepareGltfProp(mushroom.scene);
    shroomScene.traverse((obj) => {
      if (obj instanceof THREE.Mesh) obj.castShadow = false;
    });
    roadPropsKit = {
      lampPost: prepareGltfProp(lampPost.scene),
      signpost: prepareGltfProp(signpost.scene),
      fence: prepareGltfProp(fence.scene),
      archStone: prepareGltfProp(archStone.scene),
      mushroom: shroomScene,
    };
  } catch (err) {
    console.warn('Failed to load N64 road props kit, using procedural fallbacks:', err);
  }
}

export function buildLampPost(rng: () => number): THREE.Group {
  const g = roadPropsKit ? roadPropsKit.lampPost.clone(true) : (() => {
    const fb = new THREE.Group();
    fb.add(cyl(0.09, 0.14, 3.5, 5, PAL.timberDark, 0, 1.75, 0));
    fb.add(box(0.85, 0.11, 0.11, PAL.timberDark, 0.42, 3.16, 0));
    fb.add(box(0.24, 0.34, 0.24, 0xffca5c, 0.8, 2.57, 0));
    return fb;
  })();
  const halo = new THREE.Sprite(getLanternHaloMaterial());
  halo.position.set(0.8, 2.57, 0.05);
  const s = 1.0 + rng() * 0.1;
  halo.scale.set(1.05 * s, 1.05 * s, 1);
  g.add(halo);
  return g;
}

export function buildSignpost(rng: () => number): THREE.Group {
  if (roadPropsKit) {
    const g = roadPropsKit.signpost.clone(true);
    const s = 0.94 + rng() * 0.12;
    g.scale.setScalar(s);
    return g;
  }
  const g = new THREE.Group();
  g.add(cyl(0.09, 0.12, 2.3, 5, PAL.timberDark, 0, 1.15, 0));
  g.add(box(1.1, 0.25, 0.06, PAL.timberLight, 0.15, 1.9, 0.08));
  g.add(box(0.95, 0.24, 0.06, PAL.timberLight, -0.1, 1.48, 0.09));
  return g;
}

export function buildFence(rng: () => number): THREE.Group {
  if (roadPropsKit) {
    const g = roadPropsKit.fence.clone(true);
    const s = 0.96 + rng() * 0.08;
    g.scale.set(s, s, 1.0);
    return g;
  }
  const g = new THREE.Group();
  for (const z of [-1.5, 0, 1.5]) g.add(cyl(0.08, 0.1, 1.12, 5, PAL.timberDark, 0, 0.56, z));
  g.add(box(0.08, 0.12, 3.1, PAL.timber, 0, 0.84, 0));
  g.add(box(0.08, 0.12, 3.1, PAL.timber, 0, 0.4, 0));
  return g;
}

export function buildStoneArch(rng: () => number): THREE.Group {
  if (roadPropsKit) {
    const g = roadPropsKit.archStone.clone(true);
    const sy = 0.95 + rng() * 0.1;
    g.scale.set(1, sy, 0.95 + rng() * 0.1);
    return g;
  }
  const g = new THREE.Group();
  g.add(box(1.4, 4.2, 1.3, PAL.rock, -4.7, 2.1, 0));
  g.add(box(1.4, 4.2, 1.3, PAL.rock, 4.7, 2.1, 0));
  g.add(box(10.8, 1.1, 1.3, PAL.rock, 0, 4.75, 0));
  return g;
}

export function buildMushroom(rng: () => number): THREE.Group {
  if (roadPropsKit) {
    const g = roadPropsKit.mushroom.clone(true);
    const s = 0.85 + rng() * 0.5;
    g.scale.setScalar(s);
    g.rotation.y = rng() * Math.PI * 2;
    return g;
  }
  const g = new THREE.Group();
  const s = 0.85 + rng() * 0.5;
  const stem = cyl(0.05, 0.07, 0.46, 5, 0xe2d2b0, 0, 0.23, 0);
  const cap = cone(0.22, 0.15, 6, 0xc84232, 0, 0.48, 0);
  stem.castShadow = false;
  cap.castShadow = false;
  g.add(stem, cap);
  g.scale.setScalar(s);
  g.rotation.y = rng() * Math.PI * 2;
  return g;
}

/* ------------------------------- zone props ------------------------------- */

interface ZonePropsKit {
  wildflower: THREE.Group;
  stumpCamp: THREE.Group;
  giantRoot: THREE.Group;
  glowShroom: THREE.Group;
  ruinPillar: THREE.Group;
  ruinWall: THREE.Group;
  ruinBrazier: THREE.Group;
  cliffRock: THREE.Group;
  deadTree: THREE.Group;
}

let zonePropsKit: ZonePropsKit | null = null;
let brazierHaloMat: THREE.SpriteMaterial | null = null;
let cyanHaloMat: THREE.SpriteMaterial | null = null;

function makeSoftGlowMaterial(inner: string, mid: string, outer: string, tint: number, opacity: number): THREE.SpriteMaterial {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0.0, inner);
  grad.addColorStop(0.38, mid);
  grad.addColorStop(1.0, outer);
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  return new THREE.SpriteMaterial({
    map: tex,
    color: tint,
    transparent: true,
    opacity,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

function getBrazierHaloMaterial(): THREE.SpriteMaterial {
  if (!brazierHaloMat) {
    brazierHaloMat = makeSoftGlowMaterial(
      'rgba(255, 224, 150, 0.94)',
      'rgba(255, 136, 48, 0.48)',
      'rgba(255, 92, 20, 0.0)',
      0xff9840,
      0.62,
    );
  }
  return brazierHaloMat;
}

function getCyanHaloMaterial(): THREE.SpriteMaterial {
  if (!cyanHaloMat) {
    cyanHaloMat = makeSoftGlowMaterial(
      'rgba(180, 255, 232, 0.90)',
      'rgba(74, 236, 198, 0.40)',
      'rgba(40, 200, 165, 0.0)',
      0x5ef2cc,
      0.42,
    );
  }
  return cyanHaloMat;
}

export async function loadZoneProps(): Promise<void> {
  try {
    const loader = new GLTFLoader();
    const [
      wildflower,
      stumpCamp,
      giantRoot,
      glowShroom,
      ruinPillar,
      ruinWall,
      ruinBrazier,
      cliffRock,
      deadTree,
    ] = await Promise.all([
      loader.loadAsync('/models/wildflower_n64.glb'),
      loader.loadAsync('/models/stump_camp_n64.glb'),
      loader.loadAsync('/models/giant_root_n64.glb'),
      loader.loadAsync('/models/glow_shroom_n64.glb'),
      loader.loadAsync('/models/ruin_pillar_n64.glb'),
      loader.loadAsync('/models/ruin_wall_n64.glb'),
      loader.loadAsync('/models/ruin_brazier_n64.glb'),
      loader.loadAsync('/models/cliff_rock_n64.glb'),
      loader.loadAsync('/models/dead_tree_n64.glb'),
    ]);
    const wfScene = prepareGltfProp(wildflower.scene);
    wfScene.traverse((obj) => {
      if (obj instanceof THREE.Mesh) obj.castShadow = false;
    });
    const gsScene = prepareGltfProp(glowShroom.scene);
    gsScene.traverse((obj) => {
      if (obj instanceof THREE.Mesh) obj.castShadow = false;
    });
    zonePropsKit = {
      wildflower: wfScene,
      stumpCamp: prepareGltfProp(stumpCamp.scene),
      giantRoot: prepareGltfProp(giantRoot.scene),
      glowShroom: gsScene,
      ruinPillar: prepareGltfProp(ruinPillar.scene),
      ruinWall: prepareGltfProp(ruinWall.scene),
      ruinBrazier: prepareGltfProp(ruinBrazier.scene),
      cliffRock: prepareGltfProp(cliffRock.scene),
      deadTree: prepareGltfProp(deadTree.scene),
    };
  } catch (err) {
    console.warn('Failed to load N64 zone props kit, using procedural fallbacks:', err);
  }
}

export function buildWildflower(rng: () => number): THREE.Group {
  if (zonePropsKit) {
    const g = zonePropsKit.wildflower.clone(true);
    g.scale.setScalar(0.85 + rng() * 0.45);
    g.rotation.y = rng() * Math.PI * 2;
    return g;
  }
  const g = new THREE.Group();
  const s = 0.85 + rng() * 0.45;
  const tuft = ico(0.28, 0, PAL.leafLight, 0, 0.14, 0);
  tuft.castShadow = false;
  g.add(tuft);
  g.add(ico(0.08, 0, 0xf4d448, 0.12, 0.34, 0.08));
  g.add(ico(0.07, 0, 0xf5f2e4, -0.14, 0.30, -0.06));
  g.scale.setScalar(s);
  g.rotation.y = rng() * Math.PI * 2;
  return g;
}

export function buildStumpCamp(rng: () => number): THREE.Group {
  if (zonePropsKit) {
    const g = zonePropsKit.stumpCamp.clone(true);
    g.scale.setScalar(0.9 + rng() * 0.28);
    g.rotation.y = rng() * Math.PI * 2;
    return g;
  }
  const g = new THREE.Group();
  g.add(cyl(0.36, 0.5, 0.68, 6, PAL.timberDark, -0.2, 0.34, 0));
  g.add(box(0.6, 0.22, 0.45, PAL.timber, 0.55, 0.11, 0));
  g.rotation.y = rng() * Math.PI * 2;
  return g;
}

export function buildGiantRoot(rng: () => number): THREE.Group {
  if (zonePropsKit) {
    const g = zonePropsKit.giantRoot.clone(true);
    g.scale.setScalar(0.9 + rng() * 0.35);
    return g;
  }
  const g = new THREE.Group();
  const arch = cyl(0.2, 0.26, 2.8, 5, PAL.timberDark, 0, 0.7, 0);
  arch.rotation.z = Math.PI / 2;
  g.add(arch);
  g.scale.setScalar(0.9 + rng() * 0.35);
  return g;
}

export function buildGlowShroom(rng: () => number): THREE.Group {
  const g = zonePropsKit ? zonePropsKit.glowShroom.clone(true) : (() => {
    const fb = new THREE.Group();
    const stem = cyl(0.04, 0.05, 0.6, 5, 0xb8dcd0, 0, 0.3, 0);
    const cap = cone(0.2, 0.18, 6, 0x245e5e, 0, 0.62, 0);
    stem.castShadow = false;
    cap.castShadow = false;
    fb.add(stem, cap);
    return fb;
  })();
  const halo = new THREE.Sprite(getCyanHaloMaterial());
  halo.position.set(0.05, 0.52, 0.02);
  halo.scale.set(0.9, 0.9, 1);
  g.add(halo);
  g.scale.setScalar(0.85 + rng() * 0.5);
  g.rotation.y = rng() * Math.PI * 2;
  return g;
}

export function buildRuinPillar(rng: () => number): THREE.Group {
  if (zonePropsKit) {
    const g = zonePropsKit.ruinPillar.clone(true);
    g.scale.setScalar(0.9 + rng() * 0.3);
    g.rotation.y = rng() * Math.PI * 2;
    return g;
  }
  const g = new THREE.Group();
  g.add(box(1.1, 0.36, 1.1, PAL.rock, 0, 0.18, 0));
  g.add(cyl(0.35, 0.4, 2.5, 6, PAL.rock, 0, 1.55, 0));
  g.rotation.y = rng() * Math.PI * 2;
  return g;
}

export function buildRuinWall(rng: () => number): THREE.Group {
  if (zonePropsKit) {
    const g = zonePropsKit.ruinWall.clone(true);
    g.scale.set(0.95 + rng() * 0.1, 0.92 + rng() * 0.16, 1.0);
    return g;
  }
  const g = new THREE.Group();
  g.add(box(0.6, 0.95, 3.3, PAL.rock, 0, 0.47, 0));
  return g;
}

export function buildRuinBrazier(rng: () => number): THREE.Group {
  const g = zonePropsKit ? zonePropsKit.ruinBrazier.clone(true) : (() => {
    const fb = new THREE.Group();
    fb.add(cyl(0.32, 0.48, 1.24, 8, PAL.rock, 0, 0.62, 0));
    fb.add(cyl(0.5, 0.34, 0.36, 6, PAL.ironDark, 0, 1.4, 0));
    return fb;
  })();
  const halo = new THREE.Sprite(getBrazierHaloMaterial());
  halo.position.set(0, 1.72, 0);
  halo.scale.set(1.15, 1.15, 1);
  g.add(halo);
  g.scale.setScalar(0.95 + rng() * 0.15);
  return g;
}

export function buildCliffRock(rng: () => number): THREE.Group {
  if (zonePropsKit) {
    const g = zonePropsKit.cliffRock.clone(true);
    g.scale.set(0.9 + rng() * 0.45, 0.95 + rng() * 0.5, 0.9 + rng() * 0.45);
    g.rotation.y = rng() * Math.PI * 2;
    return g;
  }
  const g = new THREE.Group();
  g.add(box(2.2, 4.0, 1.8, 0x5c6066, 0, 2.0, 0));
  g.rotation.y = rng() * Math.PI * 2;
  return g;
}

export function buildDeadTree(rng: () => number): THREE.Group {
  if (zonePropsKit) {
    const g = zonePropsKit.deadTree.clone(true);
    g.scale.setScalar(0.88 + rng() * 0.44);
    g.rotation.y = rng() * Math.PI * 2;
    return g;
  }
  const g = new THREE.Group();
  g.add(cyl(0.08, 0.38, 4.4, 5, 0x5d5246, 0, 2.2, 0));
  g.rotation.y = rng() * Math.PI * 2;
  return g;
}

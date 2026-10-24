import * as THREE from 'three';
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
  return m;
}

/* --------------------------------- sword --------------------------------- */

export function buildSword(): THREE.Group {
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
}

export interface OxModel {
  group: THREE.Group;
  legs: THREE.Object3D[];
}

function buildOx(): OxModel {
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
  // lantern at front
  g.add(box(0.14, 0.9, 0.14, PAL.iron, 0.9, 1.7, 2.0, true));
  g.add(box(0.28, 0.28, 0.28, 0xffd36a, 0.9, 2.25, 2.0));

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

  // anvil on rear
  const anvil = new THREE.Group();
  anvil.position.set(ANVIL_OFFSET.x, 1.0, ANVIL_OFFSET.z + 0.35);
  anvil.add(box(1.3, 0.12, 0.9, PAL.timberDark, 0, 0, 0)); // mounting platform
  anvil.add(box(0.5, 0.35, 0.4, PAL.ironDark, 0, 0.25, 0, true));
  anvil.add(box(0.8, 0.2, 0.3, PAL.iron, 0, 0.5, 0, true));
  anvil.add(cone(0.12, 0.35, 4, PAL.iron, 0.55, 0.5, 0).rotateZ(-Math.PI / 2));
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

  return { group: g, wheels, rackSwords, ox, anvil };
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
}

function limb(w: number, h: number, color: number, x: number, y: number): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, y, 0);
  g.add(box(w, h, w, color, 0, -h / 2, 0));
  return g;
}

export function buildPlayer(colorIndex: number): CharacterModel {
  const g = new THREE.Group();
  const tunic = PLAYER_COLORS[colorIndex % PLAYER_COLORS.length];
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

export function buildEnemy(kind: EnemyKind): CharacterModel {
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
  const ingot = box(0.55, 0.3, 0.3, PAL.iron, 0, 0.35, 0, true);
  ingot.rotation.y = 0.4;
  g.add(ingot);
  const top = box(0.4, 0.12, 0.2, 0xb4bcc2, 0, 0.55, 0, true);
  top.rotation.y = 0.4;
  g.add(top);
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

export function buildTree(rng: () => number): THREE.Group {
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

export function buildRock(rng: () => number): THREE.Mesh {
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
  const g = new THREE.Group();
  g.add(ico(0.6, 0, PAL.leaf, 0, 0.4, 0));
  g.add(ico(0.45, 0, PAL.leafLight, 0.45, 0.3, 0.1));
  if (rng() < 0.4) g.add(ico(0.12, 0, 0xf2a0b8, 0.2, 0.85, 0.3));
  g.rotation.y = rng() * 6;
  return g;
}

/** Towering ancient pine for deep dense forest backdrop. */
export function buildTallPine(rng: () => number): THREE.Group {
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

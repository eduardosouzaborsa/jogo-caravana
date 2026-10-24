import {
  ANVIL_OFFSET,
  CART_HALF_X,
  CART_SPEED,
  CART_HALF_Z,
  LEASH_AHEAD,
  LEASH_BEHIND,
  OX_HALF_X,
  OX_HALF_Z,
  OX_OFFSET_Z,
  PLAYER_RADIUS,
  PLAYER_SPEED,
  PLAYER_SPRINT_SPEED,
  RACK_OFFSET,
  WALK_LIMIT_X,
} from './constants';

export interface Vec2 {
  x: number;
  z: number;
}

interface Box {
  cx: number;
  cz: number;
  hx: number;
  hz: number;
}

export function cartBoxes(cartZ: number): Box[] {
  return [
    { cx: 0, cz: cartZ, hx: CART_HALF_X, hz: CART_HALF_Z },
    { cx: 0, cz: cartZ + OX_OFFSET_Z, hx: OX_HALF_X, hz: OX_HALF_Z },
  ];
}

export const anvilPos = (cartZ: number): Vec2 => ({ x: ANVIL_OFFSET.x, z: cartZ + ANVIL_OFFSET.z });
export const rackPos = (cartZ: number): Vec2 => ({ x: RACK_OFFSET.x, z: cartZ + RACK_OFFSET.z });

export const dist2D = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.z - b.z);

/** Closest point on the cart's hull to a position (used by enemies to attack the cart). */
export function closestCartPoint(p: Vec2, cartZ: number): Vec2 {
  return {
    x: Math.max(-CART_HALF_X, Math.min(CART_HALF_X, p.x)),
    z: Math.max(cartZ - CART_HALF_Z, Math.min(cartZ + CART_HALF_Z, p.z)),
  };
}

/** Push a circle out of an AABB. Mutates `p`. */
function pushOutOfBox(p: Vec2, r: number, b: Box): void {
  const dx = p.x - b.cx;
  const dz = p.z - b.cz;
  const px = b.hx + r - Math.abs(dx);
  const pz = b.hz + r - Math.abs(dz);
  if (px <= 0 || pz <= 0) return;
  // Rounded corners: only push radially when outside the box's flat faces.
  const ox = Math.abs(dx) - b.hx;
  const oz = Math.abs(dz) - b.hz;
  if (ox > 0 && oz > 0) {
    const d = Math.hypot(ox, oz);
    if (d >= r) return;
    const k = (r - d) / (d || 1);
    p.x += Math.sign(dx) * ox * k;
    p.z += Math.sign(dz) * oz * k;
    return;
  }
  if (px < pz) p.x += Math.sign(dx || 1) * px;
  else p.z += Math.sign(dz || 1) * pz;
}

/** Apply world bounds, leash around the cart, and cart collision. Mutates `p`. */
export function resolvePlayer(p: Vec2, cartZ: number): void {
  for (const b of cartBoxes(cartZ)) pushOutOfBox(p, PLAYER_RADIUS, b);
  p.x = Math.max(-WALK_LIMIT_X, Math.min(WALK_LIMIT_X, p.x));
  p.z = Math.max(cartZ - LEASH_BEHIND, Math.min(cartZ + LEASH_AHEAD, p.z));
}

/** Deterministic movement step shared by client prediction/reconciliation and the server. */
export function stepPlayer(p: Vec2, dx: number, dz: number, dt: number, cartZ: number, sprint = false): void {
  const len = Math.hypot(dx, dz);
  if (len > 1) {
    dx /= len;
    dz /= len;
  }
  const speed = sprint ? PLAYER_SPRINT_SPEED : PLAYER_SPEED;
  p.x += dx * speed * dt;
  p.z += dz * speed * dt;
  resolvePlayer(p, cartZ);
}

/** Forge quality (0..1) from per-strike errors (0 perfect .. 1 miss). */
export function forgeQuality(errors: number[]): number {
  if (errors.length === 0) return 0;
  let s = 0;
  for (const e of errors) s += 1 - Math.max(0, Math.min(1, e));
  return s / errors.length;
}

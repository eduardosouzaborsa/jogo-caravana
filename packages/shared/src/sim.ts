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

const CURVE_B_OFFSET = Math.sin(1.3) * 7.5;

/** Shared deterministic winding forest road centerline X at world Z (starts at x=0 when z=0). */
export function roadCenterX(z: number): number {
  return Math.sin(z * 0.042) * 11.5 + Math.sin(z * 0.017 + 1.3) * 7.5 - CURVE_B_OFFSET;
}

/** Derivative dX/dZ of the road centerline at world Z. */
export function roadSlope(z: number): number {
  return Math.cos(z * 0.042) * (11.5 * 0.042) + Math.cos(z * 0.017 + 1.3) * (7.5 * 0.017);
}

/** Tangent heading angle (radians, Three.js rotation.y) matching +Z forward along the curve. */
export function roadYaw(z: number): number {
  return Math.atan(roadSlope(z));
}

/** Variable half-width of the dirt road: narrows to ~2.9m in bottlenecks and opens to ~6.2m in clearings. */
export function roadHalfWidth(z: number): number {
  const w = 0.5 + 0.34 * Math.sin(z * 0.031 + 0.4) + 0.16 * Math.cos(z * 0.013 - 0.8);
  return 2.9 + Math.max(0, Math.min(1, w)) * 3.3;
}

/** Walkable lateral half-limit following the variable road width. */
export function walkLimit(z: number): number {
  return roadHalfWidth(z) + 2.2;
}

export function cartBoxes(cartZ: number): Box[] {
  const oxZ = cartZ + OX_OFFSET_Z;
  return [
    { cx: roadCenterX(cartZ), cz: cartZ, hx: CART_HALF_X, hz: CART_HALF_Z },
    { cx: roadCenterX(oxZ), cz: oxZ, hx: OX_HALF_X, hz: OX_HALF_Z },
  ];
}

function rotateLocalCartOffset(cartZ: number, lx: number, lz: number): Vec2 {
  const yaw = roadYaw(cartZ);
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return {
    x: roadCenterX(cartZ) + lx * c + lz * s,
    z: cartZ - lx * s + lz * c,
  };
}

export const anvilPos = (cartZ: number): Vec2 => rotateLocalCartOffset(cartZ, ANVIL_OFFSET.x, ANVIL_OFFSET.z);
export const rackPos = (cartZ: number): Vec2 => rotateLocalCartOffset(cartZ, RACK_OFFSET.x, RACK_OFFSET.z);

export const dist2D = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.z - b.z);

/** Closest point on the cart's hull to a position (used by enemies to attack the cart). */
export function closestCartPoint(p: Vec2, cartZ: number): Vec2 {
  const cx = roadCenterX(cartZ);
  return {
    x: Math.max(cx - CART_HALF_X, Math.min(cx + CART_HALF_X, p.x)),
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

/** Apply world bounds following the curved variable-width road, leash around the cart, and cart collision. */
export function resolvePlayer(p: Vec2, cartZ: number): void {
  for (const b of cartBoxes(cartZ)) pushOutOfBox(p, PLAYER_RADIUS, b);
  p.z = Math.max(cartZ - LEASH_BEHIND, Math.min(cartZ + LEASH_AHEAD, p.z));
  const cx = roadCenterX(p.z);
  const limit = walkLimit(p.z);
  p.x = Math.max(cx - limit, Math.min(cx + limit, p.x));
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

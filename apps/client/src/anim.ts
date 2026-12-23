import * as THREE from 'three';
import { ATTACK_ANIM_TIME } from '@forge/shared';
import type { EnemyKind, PlayerAnim } from '@forge/shared';
import type { CharacterModel } from './models';

export type CharacterArchetype = EnemyKind | 'player';

export interface AnimView {
  model: CharacterModel;
  phase: number;
  attackT: number; // <0 inactive, 0..1 progress
  flinchT: number; // >0 decaying hit-recoil (1 -> 0)
  lx: number;
  lz: number;
  moving: boolean;
}

/* -------------------------- easing helpers -------------------------- */

const easeOutQuad = (t: number) => t * (2 - t);
const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);
const easeInCubic = (t: number) => t * t * t;
const smoothstep = (t: number) => t * t * (3 - 2 * t);
const lerp = THREE.MathUtils.lerp;

/* --------------------- 1st-person 3-hit sword rig --------------------- */

const COMBO_WINDOW = 0.95;
const HITSTOP_TIME = 0.045;
const SLASH_PEAK_T = 0.22;

const REST_POS = new THREE.Vector3(0.26, -0.22, -0.44);
const REST_ROT = new THREE.Euler(-0.28, 0.14, -0.14, 'YXZ');

export class FirstPersonSwordRig {
  private comboStep: 0 | 1 | 2 = 0;
  private comboWindowT = 0;
  private swingT = -1;
  private slashFired = false;
  private hitstopT = 0;

  private swayX = 0;
  private swayY = 0;
  private landDip = 0;

  cameraPitchKick = 0;
  cameraRollKick = 0;

  get isSwinging(): boolean {
    return this.swingT >= 0 && this.swingT < 0.72;
  }

  startSwing(): 0 | 1 | 2 {
    if (this.comboWindowT > 0) {
      this.comboStep = ((this.comboStep + 1) % 3) as 0 | 1 | 2;
    } else {
      this.comboStep = 0;
    }
    this.swingT = 0;
    this.slashFired = false;
    this.comboWindowT = COMBO_WINDOW;

    // Subtle directional camera tilt per combo step
    if (this.comboStep === 0) {
      this.cameraRollKick += 0.022;
      this.cameraPitchKick -= 0.012;
    } else if (this.comboStep === 1) {
      this.cameraRollKick -= 0.024;
      this.cameraPitchKick -= 0.010;
    } else {
      this.cameraPitchKick -= 0.032;
      this.cameraRollKick += 0.010;
    }
    return this.comboStep;
  }

  triggerHitstop(): void {
    this.hitstopT = HITSTOP_TIME;
    // Crisp impact recoil kick
    this.cameraPitchKick += 0.026;
    this.cameraRollKick += (this.comboStep === 1 ? -1 : 1) * 0.018;
  }

  addMouseSway(dx: number, dy: number): void {
    this.swayX = Math.max(-0.045, Math.min(0.045, this.swayX - dx * 0.00045));
    this.swayY = Math.max(-0.035, Math.min(0.035, this.swayY + dy * 0.00038));
  }

  triggerLandDip(): void {
    this.landDip = 0.065;
  }

  update(
    weapon: THREE.Object3D,
    dt: number,
    now: number,
    moving: boolean,
    sprinting: boolean,
    onSlashPeak: (comboStep: 0 | 1 | 2) => void,
  ): void {
    // Exponential spring decay for sway, landing dip, and camera kicks
    const swayDecay = Math.exp(-10 * dt);
    this.swayX *= swayDecay;
    this.swayY *= swayDecay;
    this.landDip *= Math.exp(-9 * dt);

    const kickDecay = Math.exp(-14 * dt);
    this.cameraPitchKick *= kickDecay;
    this.cameraRollKick *= kickDecay;

    if (this.swingT < 0) {
      this.comboWindowT = Math.max(0, this.comboWindowT - dt);
    }

    // Organic idle breathing / stride bob
    const stepRate = sprinting ? 0.015 : 0.010;
    const bobX = moving
      ? Math.sin(now * stepRate) * (sprinting ? 0.024 : 0.014)
      : Math.sin(now * 0.0021) * 0.003;
    const bobY = moving
      ? -Math.abs(Math.cos(now * stepRate)) * (sprinting ? 0.022 : 0.012)
      : Math.cos(now * 0.0026) * 0.0025;
    const bobRotZ = moving
      ? Math.sin(now * stepRate) * (sprinting ? 0.042 : 0.022)
      : 0;

    let jitterX = 0;
    let jitterY = 0;
    if (this.hitstopT > 0) {
      this.hitstopT = Math.max(0, this.hitstopT - dt);
      jitterX = (Math.random() - 0.5) * 0.010;
      jitterY = (Math.random() - 0.5) * 0.010;
    } else if (this.swingT >= 0) {
      const duration = this.comboStep === 2 ? ATTACK_ANIM_TIME * 1.12 : ATTACK_ANIM_TIME;
      this.swingT += dt / duration;
      if (!this.slashFired && this.swingT >= SLASH_PEAK_T) {
        this.slashFired = true;
        onSlashPeak(this.comboStep);
      }
      if (this.swingT >= 1) {
        this.swingT = -1;
        this.comboWindowT = COMBO_WINDOW;
      }
    }

    // Use YXZ so Rx cleanly pitches the blade tip (+Y) backward (+) or forward into -Z (-)
    weapon.rotation.order = 'YXZ';

    if (this.swingT < 0) {
      weapon.position.set(
        REST_POS.x + bobX + this.swayX,
        REST_POS.y + bobY + this.swayY - this.landDip,
        REST_POS.z,
      );
      weapon.rotation.set(
        REST_ROT.x + this.swayY * 1.8 - this.landDip * 1.4,
        REST_ROT.y + this.swayX * 1.6,
        REST_ROT.z + bobRotZ - this.swayX * 0.8,
      );
      return;
    }

    const t = Math.min(1, this.swingT);
    let px = REST_POS.x;
    let py = REST_POS.y;
    let pz = REST_POS.z;
    let rx = REST_ROT.x;
    let ry = REST_ROT.y;
    let rz = REST_ROT.z;

    if (this.comboStep === 0) {
      // Combo 1: Diagonal Right -> Left (blade tip pulls back then whips forward into -Z)
      if (t < 0.18) {
        const k = easeOutQuad(t / 0.18);
        px = lerp(REST_POS.x, 0.34, k);
        py = lerp(REST_POS.y, 0.04, k);
        pz = lerp(REST_POS.z, -0.34, k);
        rx = lerp(REST_ROT.x, 0.28, k);
        ry = lerp(REST_ROT.y, -0.25, k);
        rz = lerp(REST_ROT.z, -0.58, k);
      } else if (t < 0.52) {
        const p = (t - 0.18) / 0.34;
        const k = smoothstep(p);
        const thrust = Math.sin(p * Math.PI) * 0.16;
        px = lerp(0.34, -0.18, k);
        py = lerp(0.04, -0.22, k);
        pz = lerp(-0.34, -0.48, k) - thrust;
        rx = lerp(0.28, -1.55, k);
        ry = lerp(-0.25, 0.62, k);
        rz = lerp(-0.58, 0.85, k);
      } else {
        const k = easeOutCubic((t - 0.52) / 0.48);
        px = lerp(-0.18, REST_POS.x, k);
        py = lerp(-0.22, REST_POS.y, k);
        pz = lerp(-0.48, REST_POS.z, k);
        rx = lerp(-1.55, REST_ROT.x, k);
        ry = lerp(0.62, REST_ROT.y, k);
        rz = lerp(0.85, REST_ROT.z, k);
      }
    } else if (this.comboStep === 1) {
      // Combo 2: Reverse Diagonal Left -> Right (rising blade-leading sweep)
      if (t < 0.18) {
        const k = easeOutQuad(t / 0.18);
        px = lerp(REST_POS.x, -0.22, k);
        py = lerp(REST_POS.y, -0.20, k);
        pz = lerp(REST_POS.z, -0.36, k);
        rx = lerp(REST_ROT.x, -0.30, k);
        ry = lerp(REST_ROT.y, 0.58, k);
        rz = lerp(REST_ROT.z, 1.05, k);
      } else if (t < 0.54) {
        const p = (t - 0.18) / 0.36;
        const k = smoothstep(p);
        const thrust = Math.sin(p * Math.PI) * 0.16;
        px = lerp(-0.22, 0.34, k);
        py = lerp(-0.20, 0.02, k);
        pz = lerp(-0.36, -0.48, k) - thrust;
        rx = lerp(-0.30, -1.48, k);
        ry = lerp(0.58, -0.60, k);
        rz = lerp(1.05, -0.82, k);
      } else {
        const k = easeOutCubic((t - 0.54) / 0.46);
        px = lerp(0.34, REST_POS.x, k);
        py = lerp(0.02, REST_POS.y, k);
        pz = lerp(-0.48, REST_POS.z, k);
        rx = lerp(-1.48, REST_ROT.x, k);
        ry = lerp(-0.60, REST_ROT.y, k);
        rz = lerp(-0.82, REST_ROT.z, k);
      }
    } else {
      // Combo 3: Heavy Overhead Vertical Cleave (blade tip whips straight forward & down)
      if (t < 0.24) {
        const k = easeOutQuad(t / 0.24);
        px = lerp(REST_POS.x, 0.08, k);
        py = lerp(REST_POS.y, 0.14, k);
        pz = lerp(REST_POS.z, -0.32, k);
        rx = lerp(REST_ROT.x, 0.52, k);
        ry = lerp(REST_ROT.y, 0.0, k);
        rz = lerp(REST_ROT.z, -0.08, k);
      } else if (t < 0.56) {
        const p = (t - 0.24) / 0.32;
        const k = easeInCubic(Math.min(1, p * 1.15));
        const thrust = Math.sin(p * Math.PI) * 0.20;
        px = lerp(0.08, 0.0, k);
        py = lerp(0.14, -0.28, k);
        pz = lerp(-0.32, -0.54, k) - thrust;
        rx = lerp(0.52, -1.85, k);
        ry = lerp(0.0, 0.08, k);
        rz = lerp(-0.08, 0.10, k);
      } else {
        const k = easeOutCubic((t - 0.56) / 0.44);
        px = lerp(0.0, REST_POS.x, k);
        py = lerp(-0.28, REST_POS.y, k);
        pz = lerp(-0.54, REST_POS.z, k);
        rx = lerp(-1.85, REST_ROT.x, k);
        ry = lerp(0.08, REST_ROT.y, k);
        rz = lerp(0.10, REST_ROT.z, k);
      }
    }

    weapon.position.set(
      px + bobX * 0.35 + this.swayX * 0.45 + jitterX,
      py + bobY * 0.35 + this.swayY * 0.45 - this.landDip * 0.5 + jitterY,
      pz,
    );
    weapon.rotation.set(rx, ry, rz + bobRotZ * 0.4);
  }
}

/* ---------------- archetype-specific character animation ---------------- */

const ENEMY_ATTACK_DUR: Record<CharacterArchetype, number> = {
  goblin: 0.42,
  bandit: 0.52,
  wolf: 0.48,
  ogre: 0.88,
  player: ATTACK_ANIM_TIME,
};

export function animateCharacter(
  v: AnimView,
  kind: CharacterArchetype,
  dt: number,
  now: number,
  anim: PlayerAnim | 'attackE',
  down = false,
): void {
  const m = v.model;
  const baseY = m.bodyBaseY ?? 0;

  // Reset secondary axes every frame so archetype transitions never leave stale twists
  m.body.rotation.set(0, 0, 0);
  m.body.position.set(0, baseY, 0);
  m.armR.rotation.set(0, 0, 0);
  m.armL.rotation.set(0, 0, 0);
  if (m.forearmR) m.forearmR.rotation.set(0, 0, 0);
  if (m.forearmL) m.forearmL.rotation.set(0, 0, 0);
  if (m.head) m.head.rotation.set(0, 0, 0);

  // Advance locomotion cycle per archetype speed
  const walkSpeed =
    kind === 'goblin' ? 14.5 :
    kind === 'wolf' ? 13.5 :
    kind === 'ogre' ? 6.5 :
    11.0;

  if (v.moving) v.phase += dt * walkSpeed;
  const s = Math.sin(v.phase);
  const c = Math.cos(v.phase);

  // Base locomotion pose
  if (kind === 'wolf') {
    // True quadruped gallop: front legs oppose hind legs, spine pitches, tail wags
    const stride = v.moving ? 0.92 : 0;
    m.armR.rotation.x = s * stride;
    m.armL.rotation.x = (s * 0.92 + Math.sin(v.phase + 0.5) * 0.14) * (v.moving ? 1 : 0);
    m.legR.rotation.x = -s * stride;
    m.legL.rotation.x = -(s * 0.92 + Math.sin(v.phase + 0.5) * 0.14) * (v.moving ? 1 : 0);
    if (m.shinR) m.shinR.rotation.x = v.moving ? Math.max(0, c) * 0.55 : 0;
    if (m.shinL) m.shinL.rotation.x = v.moving ? Math.max(0, -c) * 0.55 : 0;
    if (m.forearmR) m.forearmR.rotation.x = v.moving ? Math.max(0, -c) * 0.45 : 0;
    if (m.forearmL) m.forearmL.rotation.x = v.moving ? Math.max(0, c) * 0.45 : 0;
    m.body.position.y = baseY + (v.moving ? Math.abs(s) * 0.10 : Math.sin(now * 0.004) * 0.015);
    m.body.rotation.x = v.moving ? s * 0.14 + 0.04 : 0.02;
    if (m.head) {
      m.head.rotation.x = v.moving ? -s * 0.09 : Math.sin(now * 0.003) * 0.04;
      m.head.rotation.y = v.moving ? c * 0.08 : Math.sin(now * 0.0022) * 0.18;
    }
    if (m.tail) {
      m.tail.rotation.y = Math.sin(now * (v.moving ? 0.022 : 0.009)) * (v.moving ? 0.52 : 0.26);
      m.tail.rotation.x = v.moving ? 0.18 : 0.04;
    }
  } else {
    // Bipedal stride tuned per archetype
    const legAmp =
      kind === 'goblin' ? 0.92 :
      kind === 'ogre' ? 0.62 :
      0.80;
    const swing = v.moving ? s * legAmp : 0;
    m.legR.rotation.x = swing;
    m.legL.rotation.x = -swing;
    if (m.shinR) m.shinR.rotation.x = v.moving ? Math.max(0, -s) * (kind === 'ogre' ? 0.38 : 0.58) : 0;
    if (m.shinL) m.shinL.rotation.x = v.moving ? Math.max(0, s) * (kind === 'ogre' ? 0.38 : 0.58) : 0;

    m.armL.rotation.x = -swing * 0.7;
    m.armR.rotation.x = swing * 0.7;
    if (m.forearmL) {
      m.forearmL.rotation.x = v.moving ? -0.14 - Math.abs(s) * 0.2 : Math.sin(now * 0.003) * 0.06;
    }
    if (m.forearmR) {
      m.forearmR.rotation.x = v.moving ? -0.12 + s * 0.2 : Math.sin(now * 0.003) * 0.05;
    }

    if (kind === 'goblin') {
      // Hunched sneaky scurry
      m.body.position.y = baseY - 0.04 + (v.moving ? Math.abs(s) * 0.09 : Math.sin(now * 0.005) * 0.02);
      m.body.rotation.x = v.moving ? 0.26 : 0.16;
      m.body.rotation.z = v.moving ? s * 0.08 : 0;
      if (m.head) {
        m.head.rotation.x = v.moving ? -0.18 + Math.sin(v.phase * 2) * 0.06 : -0.10;
        m.head.rotation.y = v.moving ? s * 0.14 : Math.sin(now * 0.0028) * 0.22;
      }
    } else if (kind === 'bandit') {
      // Guarded combat posture: left buckler raised to protect torso
      m.body.position.y = baseY + (v.moving ? Math.abs(s) * 0.06 : Math.sin(now * 0.003) * 0.015);
      m.body.rotation.x = v.moving ? 0.12 : 0.04;
      m.armL.rotation.x = -0.78 + (v.moving ? s * 0.12 : 0);
      m.armL.rotation.y = 0.28;
      if (m.forearmL) m.forearmL.rotation.x = -0.58;
      if (m.head) {
        m.head.rotation.x = v.moving ? -0.06 : 0;
        m.head.rotation.y = Math.sin(now * 0.002) * 0.12;
      }
    } else if (kind === 'ogre') {
      // Heavy lumbering gait with lateral shoulder roll
      m.body.position.y = baseY + (v.moving ? Math.abs(s) * 0.07 : Math.sin(now * 0.002) * 0.02);
      m.body.rotation.x = v.moving ? 0.14 : 0.06;
      m.body.rotation.z = v.moving ? -s * 0.11 : Math.sin(now * 0.0018) * 0.02;
      m.armR.rotation.z = -0.16;
      m.armL.rotation.z = 0.16;
      if (m.head) {
        m.head.rotation.x = v.moving ? -0.05 + Math.sin(v.phase * 2) * 0.04 : Math.sin(now * 0.0016) * 0.04;
        m.head.rotation.y = Math.sin(now * 0.0015) * 0.10;
      }
    } else {
      // Player heroic stride
      m.body.position.y = baseY + (v.moving ? Math.abs(s) * 0.08 : Math.sin(now * 0.003) * 0.015);
      m.body.rotation.x = v.moving ? 0.10 : 0;
      if (m.head) {
        m.head.rotation.x = v.moving ? -0.06 + Math.sin(v.phase * 2) * 0.04 : Math.sin(now * 0.0025) * 0.03;
        m.head.rotation.y = v.moving ? s * 0.07 : Math.sin(now * 0.0018) * 0.10;
      }
    }
  }

  // Distinct attack animation per archetype
  const attacking = anim === 'attack' || anim === 'attackE';
  if (attacking && v.attackT < 0) v.attackT = 0;
  if (!attacking && v.attackT >= 1) v.attackT = -1;

  if (v.attackT >= 0) {
    v.attackT = Math.min(1.01, v.attackT + dt / ENEMY_ATTACK_DUR[kind]);
    const t = Math.min(1, v.attackT);

    if (kind === 'goblin') {
      // Fast feral torso twist + curved dagger lunge stab
      if (t < 0.30) {
        const k = easeOutQuad(t / 0.30);
        m.body.rotation.y = lerp(0, -0.58, k);
        m.body.rotation.x = lerp(0.18, 0.34, k);
        m.armR.rotation.x = lerp(0, -1.05, k);
        m.armR.rotation.y = lerp(0, -0.45, k);
        if (m.forearmR) m.forearmR.rotation.x = lerp(0, -0.85, k);
      } else if (t < 0.62) {
        const p = (t - 0.30) / 0.32;
        const k = smoothstep(p);
        m.body.rotation.y = lerp(-0.58, 0.48, k);
        m.body.rotation.x = lerp(0.34, 0.46, Math.sin(p * Math.PI));
        m.body.position.z = Math.sin(p * Math.PI) * 0.34;
        m.body.position.y = baseY + Math.sin(p * Math.PI) * 0.14;
        m.armR.rotation.x = lerp(-1.05, -1.62, k);
        m.armR.rotation.y = lerp(-0.45, 0.32, k);
        if (m.forearmR) m.forearmR.rotation.x = lerp(-0.85, 0.12, k);
      } else {
        const k = easeOutCubic((t - 0.62) / 0.38);
        m.body.rotation.y = lerp(0.48, 0, k);
        m.body.rotation.x = lerp(0.24, 0.16, k);
        m.armR.rotation.x = lerp(-1.62, 0, k);
        m.armR.rotation.y = lerp(0.32, 0, k);
        if (m.forearmR) m.forearmR.rotation.x = lerp(0.12, 0, k);
      }
    } else if (kind === 'bandit') {
      // Buckler guard tightens + wide horizontal scimitar slash
      if (t < 0.32) {
        const k = easeOutQuad(t / 0.32);
        m.body.rotation.y = lerp(0, -0.68, k);
        m.armL.rotation.x = lerp(-0.78, -1.08, k);
        m.armL.rotation.y = lerp(0.28, 0.50, k);
        m.armR.rotation.x = lerp(0, -1.55, k);
        m.armR.rotation.z = lerp(0, -0.95, k);
        if (m.forearmR) m.forearmR.rotation.x = lerp(0, -0.62, k);
      } else if (t < 0.66) {
        const k = smoothstep((t - 0.32) / 0.34);
        m.body.rotation.y = lerp(-0.68, 0.72, k);
        m.body.rotation.x = 0.20 + Math.sin(k * Math.PI) * 0.18;
        m.armL.rotation.x = lerp(-1.08, -0.62, k);
        m.armL.rotation.y = lerp(0.50, 0.15, k);
        m.armR.rotation.x = lerp(-1.55, -1.15, k);
        m.armR.rotation.y = lerp(-0.20, 0.95, k);
        m.armR.rotation.z = lerp(-0.95, 0.45, k);
        if (m.forearmR) m.forearmR.rotation.x = lerp(-0.62, -0.10, k);
      } else {
        const k = easeOutCubic((t - 0.66) / 0.34);
        m.body.rotation.y = lerp(0.72, 0, k);
        m.body.rotation.x = lerp(0.20, 0.04, k);
        m.armR.rotation.x = lerp(-1.15, 0, k);
        m.armR.rotation.y = lerp(0.95, 0, k);
        m.armR.rotation.z = lerp(0.45, 0, k);
        if (m.forearmR) m.forearmR.rotation.x = lerp(-0.10, 0, k);
      }
    } else if (kind === 'wolf') {
      // Crouch wind-up -> forward bite lunge (never lifts paw like a sword!)
      if (t < 0.34) {
        const k = easeOutQuad(t / 0.34);
        m.body.position.y = baseY - 0.18 * k;
        m.body.position.z = -0.14 * k;
        m.body.rotation.x = 0.22 * k;
        if (m.head) m.head.rotation.x = -0.24 * k;
        m.armR.rotation.x = 0.38 * k;
        m.armL.rotation.x = 0.38 * k;
        m.legR.rotation.x = -0.42 * k;
        m.legL.rotation.x = -0.42 * k;
      } else if (t < 0.68) {
        const p = (t - 0.34) / 0.34;
        const arc = Math.sin(p * Math.PI);
        m.body.position.y = baseY + arc * 0.30;
        m.body.position.z = lerp(-0.14, 0.56, easeOutQuad(p));
        m.body.rotation.x = lerp(0.22, -0.26, p) + (p > 0.5 ? 0.38 * (p - 0.5) * 2 : 0);
        if (m.head) m.head.rotation.x = lerp(-0.24, 0.34, p);
        m.armR.rotation.x = lerp(0.38, -0.78, arc);
        m.armL.rotation.x = lerp(0.38, -0.78, arc);
        m.legR.rotation.x = lerp(-0.42, 0.72, arc);
        m.legL.rotation.x = lerp(-0.42, 0.72, arc);
      } else {
        const k = easeOutCubic((t - 0.68) / 0.32);
        m.body.position.z = lerp(0.56, 0, k);
        m.body.position.y = baseY;
        m.body.rotation.x = lerp(0.12, 0.02, k);
        if (m.head) m.head.rotation.x = lerp(0.34, 0, k);
      }
    } else if (kind === 'ogre') {
      // Slow towering overhead wind-up -> crushing downward slam
      if (t < 0.46) {
        const k = easeOutQuad(t / 0.46);
        m.body.rotation.x = lerp(0.06, -0.28, k);
        m.body.rotation.y = lerp(0, -0.18, k);
        m.armR.rotation.x = lerp(0, -2.95, k);
        m.armR.rotation.z = lerp(-0.16, -0.25, k);
        m.armL.rotation.x = lerp(0, -1.65, k);
        if (m.forearmR) m.forearmR.rotation.x = lerp(0, -0.45, k);
        if (m.head) m.head.rotation.x = -0.18 * k;
      } else if (t < 0.72) {
        const k = easeInCubic((t - 0.46) / 0.26);
        m.body.rotation.x = lerp(-0.28, 0.44, k);
        m.body.position.y = baseY - 0.14 * k;
        m.body.position.z = 0.22 * k;
        m.armR.rotation.x = lerp(-2.95, -0.22, k);
        m.armL.rotation.x = lerp(-1.65, 0.30, k);
        if (m.forearmR) m.forearmR.rotation.x = lerp(-0.45, 0.18, k);
        if (m.head) m.head.rotation.x = lerp(-0.18, 0.22, k);
      } else {
        const k = easeOutCubic((t - 0.72) / 0.28);
        m.body.rotation.x = lerp(0.44, 0.06, k);
        m.body.position.y = lerp(baseY - 0.14, baseY, k);
        m.body.position.z = lerp(0.22, 0, k);
        m.armR.rotation.x = lerp(-0.22, 0, k);
        if (m.forearmR) m.forearmR.rotation.x = lerp(0.18, 0, k);
      }
    } else {
      // Player 3rd-person diagonal sword slash with torso twist & elbow snap
      if (t < 0.22) {
        const k = easeOutQuad(t / 0.22);
        m.body.rotation.y = lerp(0, -0.46, k);
        m.body.rotation.x = lerp(0, -0.14, k);
        m.armR.rotation.x = lerp(0, -2.55, k);
        m.armR.rotation.z = lerp(0, -0.35, k);
        if (m.forearmR) m.forearmR.rotation.x = lerp(0, -0.58, k);
      } else if (t < 0.60) {
        const k = smoothstep((t - 0.22) / 0.38);
        m.body.rotation.y = lerp(-0.46, 0.50, k);
        m.body.rotation.x = lerp(-0.14, 0.28, k);
        m.armR.rotation.x = lerp(-2.55, -0.18, k);
        m.armR.rotation.y = lerp(0, 0.42, k);
        m.armR.rotation.z = lerp(-0.35, 0.24, k);
        if (m.forearmR) m.forearmR.rotation.x = lerp(-0.58, -0.10, k);
      } else {
        const k = easeOutCubic((t - 0.60) / 0.40);
        m.body.rotation.y = lerp(0.50, 0, k);
        m.body.rotation.x = lerp(0.28, 0, k);
        m.armR.rotation.x = lerp(-0.18, 0, k);
        m.armR.rotation.y = lerp(0.42, 0, k);
        m.armR.rotation.z = lerp(0.24, 0, k);
        if (m.forearmR) m.forearmR.rotation.x = lerp(-0.10, 0, k);
      }
    }
  }

  // Player forging animation (rhythmic anvil hammering)
  if (anim === 'forge') {
    const h = Math.sin(now * 0.014);
    m.armR.rotation.x = -1.35 + h * 0.72;
    if (m.forearmR) m.forearmR.rotation.x = -0.35 - Math.max(0, -h) * 0.45;
    m.body.rotation.x = 0.14 + Math.max(0, h) * 0.12;
  }

  // Physical hit-flinch recoil on damage
  if (v.flinchT > 0) {
    v.flinchT = Math.max(0, v.flinchT - dt / 0.18);
    const f = Math.sin(v.flinchT * Math.PI);
    m.body.rotation.x -= f * 0.30;
    m.body.rotation.y += f * 0.22;
    if (m.head) m.head.rotation.x -= f * 0.28;
  }

  m.group.rotation.x = down ? -1.4 : 0;
  m.group.position.y = down ? 0.35 : m.group.position.y;
}

import * as THREE from 'three';
import {
  ATTACK_ANIM_TIME,
  ATTACK_COOLDOWN,
  CART_SPEED,
  GRAVITY,
  INTERACT_RANGE,
  PLAYER_JUMP_SPEED,
  PLAYER_SPRINT_SPEED,
  ROOM_ID_PATTERN,
  anvilPos,
  dist2D,
  rackPos,
  roadCenterX,
  roadYaw,
  stepPlayer,
} from '@forge/shared';
import type { EnemyState, GameEvent, PlayerAnim, PlayerState, ServerWorldStatePacket } from '@forge/shared';
import './style.css';
import { ForgeGame, Hud, type GameOptions } from './hud';
import { PAL, box, buildCart, loadCart, loadCaravanKit, loadEnemyKit, loadForestKit, loadRoadProps, loadZoneProps, buildEnemy, buildLoot, buildPlayer, buildSword, type CharacterModel } from './models';
import { FirstPersonSwordRig, animateCharacter, type AnimView } from './anim';
import { Network } from './net';
import { LocalPhysics } from './physics';
import { Stage, terrainHeight } from './world';
import { Sfx } from './audio';

/* ------------------------------- room / setup ------------------------------ */

function resolveRoomId(): string {
  const raw = location.hash.replace(/^#/, '');
  if (ROOM_ID_PATTERN.test(raw)) return raw.toLowerCase();
  const id = 'room-' + Math.random().toString(36).slice(2, 6);
  location.hash = id;
  return id;
}

const lerpAngle = (a: number, b: number, t: number) => {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
};

function makeLabel(text: string): THREE.Sprite {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const g = c.getContext('2d')!;
  g.font = 'bold 34px Trebuchet MS, sans-serif';
  g.textAlign = 'center';
  g.lineWidth = 8;
  g.strokeStyle = '#3a2412';
  g.strokeText(text, 128, 44);
  g.fillStyle = '#fff';
  g.fillText(text, 128, 44);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false, transparent: true }));
  s.scale.set(2.2, 0.55, 1);
  s.position.y = 3.0;
  s.renderOrder = 10;
  return s;
}

/* ------------------------------- animation -------------------------------- */

function newView(model: CharacterModel, x: number, z: number): AnimView {
  return { model, phase: 0, attackT: -1, flinchT: 0, lx: x, lz: z, moving: false };
}

/* --------------------------------- effects -------------------------------- */

interface Particle {
  sprite: THREE.Sprite;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  gravity: number;
  baseScale: number;
  baseOpacity: number;
  grow: number;
}

interface SlashArc {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
  parent: THREE.Camera;
  step: 0 | 1 | 2;
}

function makePuffTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 16;
  c.height = 16;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(8, 8, 1.5, 8, 8, 7.5);
  grad.addColorStop(0.0, 'rgba(255, 255, 255, 0.95)');
  grad.addColorStop(0.55, 'rgba(245, 240, 232, 0.65)');
  grad.addColorStop(1.0, 'rgba(240, 232, 220, 0.0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 16, 16);
  const tex = new THREE.CanvasTexture(c);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  return tex;
}

function makeSparkTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 16;
  c.height = 16;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(8, 8, 0.5, 8, 8, 7.5);
  grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  grad.addColorStop(0.35, 'rgba(255, 240, 180, 0.85)');
  grad.addColorStop(1.0, 'rgba(255, 180, 80, 0.0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 16, 16);
  // Crisp N64 4-point star glint
  g.fillStyle = 'rgba(255, 255, 255, 0.9)';
  g.fillRect(7, 2, 2, 12);
  g.fillRect(2, 7, 12, 2);
  const tex = new THREE.CanvasTexture(c);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  return tex;
}

function makeSlashTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 32;
  const g = c.getContext('2d')!;
  g.save();
  // Tapered glowing cream-gold crescent arc
  g.beginPath();
  g.moveTo(4, 24);
  g.quadraticCurveTo(32, -2, 60, 22);
  g.quadraticCurveTo(32, 12, 4, 24);
  g.closePath();
  const grad = g.createLinearGradient(4, 22, 60, 22);
  grad.addColorStop(0.0, 'rgba(255, 245, 200, 0.0)');
  grad.addColorStop(0.35, 'rgba(255, 244, 190, 0.92)');
  grad.addColorStop(0.75, 'rgba(255, 255, 245, 1.0)');
  grad.addColorStop(1.0, 'rgba(255, 220, 140, 0.0)');
  g.fillStyle = grad;
  g.shadowColor = 'rgba(255, 228, 130, 0.95)';
  g.shadowBlur = 6;
  g.fill();
  g.restore();
  const tex = new THREE.CanvasTexture(c);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  return tex;
}

class Effects {
  private list: Particle[] = [];
  private slashes: SlashArc[] = [];
  private puffTex = makePuffTexture();
  private sparkTex = makeSparkTexture();
  private slashGeo = new THREE.PlaneGeometry(0.95, 0.42);
  private slashTex = makeSlashTexture();

  constructor(private scene: THREE.Scene) {}

  private spawnSprite(
    tex: THREE.Texture,
    color: number,
    x: number,
    y: number,
    z: number,
    vel: THREE.Vector3,
    life: number,
    gravity: number,
    baseScale: number,
    baseOpacity: number,
    additive: boolean,
    grow = 0,
  ): void {
    const mat = new THREE.SpriteMaterial({
      map: tex,
      color,
      transparent: true,
      opacity: baseOpacity,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.position.set(x, y, z);
    sprite.scale.setScalar(baseScale);
    this.scene.add(sprite);
    this.list.push({ sprite, vel, life, maxLife: life, gravity, baseScale, baseOpacity, grow });
  }

  burst(x: number, z: number, color: number, n = 8, y = 1.2): void {
    for (let i = 0; i < n; i++) {
      const life = 0.36 + Math.random() * 0.28;
      this.spawnSprite(
        this.sparkTex,
        color,
        x + (Math.random() - 0.5) * 0.2,
        y + (Math.random() - 0.5) * 0.2,
        z + (Math.random() - 0.5) * 0.2,
        new THREE.Vector3((Math.random() - 0.5) * 4.2, 2.0 + Math.random() * 3.0, (Math.random() - 0.5) * 4.2),
        life,
        10.5,
        0.28 + Math.random() * 0.16,
        0.95,
        true,
      );
    }
  }

  /** Soft 16x16 N64 dust puff sprites rising gently from cart wheels and ox hooves. */
  dust(x: number, z: number, y = 0.12): void {
    const life = 0.50 + Math.random() * 0.32;
    this.spawnSprite(
      this.puffTex,
      0xd8b482,
      x + (Math.random() - 0.5) * 0.24,
      y,
      z + (Math.random() - 0.5) * 0.24,
      new THREE.Vector3((Math.random() - 0.5) * 0.28, 0.34 + Math.random() * 0.24, -0.35 - Math.random() * 0.25),
      life,
      0.1,
      0.32 + Math.random() * 0.16,
      0.52,
      false,
      0.42,
    );
  }

  /** Soft painted smoke and glowing star embers rising from the cart's anvil while forging. */
  anvilEmbers(cartZ: number, strike = false): void {
    const ap = anvilPos(cartZ);
    const ax = ap.x;
    const ay = 1.62;
    const az = ap.z;

    if (strike || Math.random() < 0.65) {
      const life = 0.65 + Math.random() * 0.35;
      this.spawnSprite(
        this.puffTex,
        0x9ca2a8,
        ax + (Math.random() - 0.5) * 0.26,
        ay,
        az + (Math.random() - 0.5) * 0.2,
        new THREE.Vector3((Math.random() - 0.5) * 0.35, 0.65 + Math.random() * 0.4, (Math.random() - 0.5) * 0.35),
        life,
        -0.25,
        0.34,
        0.44,
        false,
        0.55,
      );
    }

    const emberCount = strike ? 8 : 2;
    for (let i = 0; i < emberCount; i++) {
      const col = Math.random() < 0.45 ? 0xffdf66 : 0xff7b29;
      const life = 0.38 + Math.random() * 0.34;
      const spread = strike ? 2.1 : 0.7;
      this.spawnSprite(
        this.sparkTex,
        col,
        ax + (Math.random() - 0.5) * 0.3,
        ay + 0.04,
        az + (Math.random() - 0.5) * 0.22,
        new THREE.Vector3(
          (Math.random() - 0.5) * spread,
          (strike ? 1.6 : 0.9) + Math.random() * 0.9,
          (Math.random() - 0.5) * spread,
        ),
        life,
        strike ? 3.8 : 0.4,
        strike ? 0.26 : 0.18,
        0.95,
        true,
      );
    }
  }

  /** First-person glowing sword slash arc synced and oriented per combo step. */
  slash(camera: THREE.Camera, comboStep: 0 | 1 | 2 = 0): void {
    const mat = new THREE.MeshBasicMaterial({
      map: this.slashTex,
      transparent: true,
      opacity: 0.92,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(this.slashGeo, mat);
    if (comboStep === 1) {
      mesh.position.set(-0.08, -0.02, -0.78);
      mesh.rotation.set(0.08, 0.08, 0.38);
      mesh.scale.set(-0.88, 0.82, 1);
    } else if (comboStep === 2) {
      mesh.position.set(0.0, 0.04, -0.76);
      mesh.rotation.set(0.10, 0.0, -1.48);
      mesh.scale.set(1.02, 0.96, 1);
    } else {
      mesh.position.set(0.08, -0.04, -0.78);
      mesh.rotation.set(0.08, -0.08, -0.35);
      mesh.scale.set(0.85, 0.80, 1);
    }
    mesh.renderOrder = 20;
    camera.add(mesh);
    this.slashes.push({ mesh, life: 0.17, maxLife: 0.17, parent: camera, step: comboStep });
  }

  update(dt: number): void {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const p = this.list[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.scene.remove(p.sprite);
        p.sprite.material.dispose();
        this.list.splice(i, 1);
        continue;
      }
      const frac = p.life / p.maxLife;
      const age = 1 - frac;
      p.vel.y -= p.gravity * dt;
      p.sprite.position.addScaledVector(p.vel, dt);
      const scale = p.grow > 0 ? p.baseScale * (1 + age * p.grow) : p.baseScale * Math.max(0.15, frac);
      p.sprite.scale.setScalar(scale);
      p.sprite.material.opacity = p.baseOpacity * frac;
    }

    for (let i = this.slashes.length - 1; i >= 0; i--) {
      const s = this.slashes[i];
      s.life -= dt;
      if (s.life <= 0) {
        s.parent.remove(s.mesh);
        (s.mesh.material as THREE.MeshBasicMaterial).dispose();
        this.slashes.splice(i, 1);
        continue;
      }
      const age = 1 - s.life / s.maxLife;
      const mat = s.mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = 0.92 * (1 - age * age);
      if (s.step === 1) {
        s.mesh.rotation.z = 0.38 - age * 0.74;
        s.mesh.position.x = -0.10 + age * 0.20;
        s.mesh.scale.set(-(0.88 + age * 0.35), 0.82 + age * 0.25, 1);
      } else if (s.step === 2) {
        s.mesh.rotation.z = -1.48 + age * 0.48;
        s.mesh.position.y = 0.08 - age * 0.22;
        s.mesh.scale.set(1.05 + age * 0.38, 0.96 + age * 0.28, 1);
      } else {
        s.mesh.rotation.z = -0.35 + age * 0.72;
        s.mesh.position.x = 0.12 - age * 0.18;
        s.mesh.scale.set(0.85 + age * 0.35, 0.8 + age * 0.25, 1);
      }
    }
  }
}

/* ----------------------------------- main ---------------------------------- */

async function main(): Promise<void> {
  const roomId = resolveRoomId();
  window.addEventListener('hashchange', () => location.reload());

  const hud = new Hud();
  hud.setRoom(roomId, 1);
  const [physics] = await Promise.all([LocalPhysics.create(), loadForestKit(), loadCaravanKit(), loadEnemyKit(), loadRoadProps(), loadZoneProps()]);
  const stage = new Stage(document.getElementById('game') as HTMLCanvasElement);
  const fx = new Effects(stage.scene);

  const sfx = new Sfx();
  hud.setMuted(sfx.muted);
  hud.onMuteToggle(() => sfx.toggleMute());

  const cart = await loadCart();
  stage.scene.add(cart.group);

  const playerViews = new Map<number, AnimView & { label: THREE.Sprite; colorIndex: number }>();
  const enemyViews = new Map<number, AnimView & { flashT: number; lastHp: number; clonedMats: boolean }>();
  const lootViews = new Map<number, THREE.Group>();
  const fpRig = new FirstPersonSwordRig();

  let myId = -1;
  let me: PlayerState | null = null;
  let latest: ServerWorldStatePacket | null = null;
  let latestAt = 0;
  let cartZ = 0;
  let seq = 0;
  let needSnap = true;
  let lastPhase = 'playing';
  let rotY = 0;
  let pitch = 0;
  let playerY = 0;
  let playerVy = 0;
  let isGrounded = true;
  let attackTimer = 0;
  let attackCd = 0;
  let localView: (AnimView & { label: THREE.Sprite; colorIndex: number }) | null = null;
  const pending: { seq: number; dx: number; dz: number; dt: number; sprint?: boolean }[] = [];

  // First-person viewmodel: clean, unobtrusive sword attached directly to camera
  const fpWeapon = buildSword();
  fpWeapon.scale.setScalar(0.44);
  stage.camera.add(fpWeapon);
  stage.scene.add(stage.camera); // Needed for camera children to render

  /* ---------------------------- settings + menu ---------------------------- */

  const defaultHeroName = 'Herói-' + Math.random().toString(36).slice(2, 5);
  const settings: GameOptions = {
    name: localStorage.getItem('forge-name') || defaultHeroName,
    mouseSens: Math.max(0.4, Math.min(2.5, Number(localStorage.getItem('forge-sens') || '1.0'))),
    fov: Math.max(45, Math.min(75, Number(localStorage.getItem('forge-fov') || '50'))),
    invertY: localStorage.getItem('forge-inverty') === '1',
    sound: localStorage.getItem('forge-muted') !== '1',
  };
  sfx.muted = !settings.sound;
  hud.setMuted(!settings.sound);

  let gameStarted = false;

  /* ---------------------------- network + forge ---------------------------- */

  const net = new Network(roomId, settings.name, {
    onWelcome: (id, rid) => {
      myId = id;
      hud.setRoom(rid, 1);
      hud.toast('Bem-vindo à caravana! Pressione E na bigorna ou suporte.');
    },
    onState: (s) => {
      latest = s;
      latestAt = performance.now();
      me = s.players.find((p) => p.id === myId) ?? null;
      hud.setRoom(roomId, s.players.length);
      hud.setPaused(!!s.paused, s.pausedBy);
      for (const e of s.events) handleEvent(e);
      if (s.phase !== lastPhase) {
        hud.phase(s.phase, s.cartZ);
        if (s.phase === 'playing') needSnap = true;
        if (s.phase === 'victory') sfx.victory();
        else if (s.phase === 'defeat') sfx.defeat();
        lastPhase = s.phase;
      }
    },
    onError: (m) => hud.setConnected(false, m),
    onStatus: (ok) => {
      hud.setConnected(ok);
      if (!ok) needSnap = true;
    },
  });

  hud.onRestart(() => net.sendRestart());

  hud.initMenu(
    roomId,
    settings,
    (chosen) => {
      // User clicked Play / Continuar
      settings.name = chosen.name;
      settings.mouseSens = chosen.mouseSens;
      settings.fov = chosen.fov;
      settings.invertY = chosen.invertY;
      settings.sound = chosen.sound;

      localStorage.setItem('forge-name', settings.name);
      localStorage.setItem('forge-sens', String(settings.mouseSens));
      localStorage.setItem('forge-fov', String(settings.fov));
      localStorage.setItem('forge-inverty', settings.invertY ? '1' : '0');
      localStorage.setItem('forge-muted', settings.sound ? '0' : '1');

      sfx.muted = !settings.sound;
      hud.setMuted(!settings.sound);
      sfx.unlock();

      hud.hideMenu();
      gameStarted = true;

      if (!net.isConnected) {
        net.setName(settings.name);
        net.connect();
      } else {
        net.sendPause(false);
      }

      if (document.pointerLockElement !== canvas) {
        canvas.requestPointerLock();
      }
    },
    (updated) => {
      // User adjusted options
      settings.name = updated.name;
      settings.mouseSens = updated.mouseSens;
      settings.fov = updated.fov;
      settings.invertY = updated.invertY;
      settings.sound = updated.sound;

      localStorage.setItem('forge-name', settings.name);
      localStorage.setItem('forge-sens', String(settings.mouseSens));
      localStorage.setItem('forge-fov', String(settings.fov));
      localStorage.setItem('forge-inverty', settings.invertY ? '1' : '0');
      localStorage.setItem('forge-muted', settings.sound ? '0' : '1');

      sfx.muted = !settings.sound;
      hud.setMuted(!settings.sound);
      net.setName(settings.name);
    },
    () => {
      // User requested match restart
      net.sendRestart();
      net.sendPause(false);
      if (document.pointerLockElement !== canvas) {
        canvas.requestPointerLock();
      }
    },
    (paused) => {
      if (gameStarted && net.isConnected) {
        net.sendPause(paused);
      }
    },
    () => {
      sfx.unlock();
      sfx.click();
    },
  );

  hud.onMuteToggle(() => sfx.toggleMute());

  const forge = new ForgeGame(
    (r) => {
      net.sendForge(r);
    },
    (msg) => {
      sfx.error();
      hud.toast(msg);
    },
    (quality) => {
      sfx.unlock();
      sfx.anvil(quality);
      fx.anvilEmbers(cartZ, true);
    },
    () => {
      // Retoma o mouse para a câmera automaticamente ao concluir ou sair da bigorna
      if (latest?.phase === 'playing' && !latest?.paused && gameStarted && !hud.isMenuOpen) {
        if (document.pointerLockElement !== canvas) {
          canvas.requestPointerLock();
        }
      }
    },
  );

  function handleEvent(e: GameEvent): void {
    const near = me ? dist2D(me, e) < 14 : true;
    const vol = me ? Math.max(0.15, 1 - dist2D(me, e) / 18) : 1;
    switch (e.kind) {
      case 'hit':
        fx.burst(e.x, e.z, 0xfff1b0, 7);
        for (const ev of enemyViews.values()) {
          if (Math.hypot(ev.lx - e.x, ev.lz - e.z) <= 1.8) ev.flashT = 0.14;
        }
        if (near) sfx.hit(vol);
        break;
      case 'cartHit':
        fx.burst(e.x, e.z, PAL.timberLight, 10);
        stage.addShake(0.5);
        if (near) sfx.cartHit(vol);
        break;
      case 'playerHit':
        fx.burst(e.x, e.z, 0xe8665f, 8);
        if (near) {
          stage.addShake(0.25);
          sfx.hurt(vol);
        }
        break;
      case 'shatter':
        fx.burst(e.x, e.z, 0xd8dee3, 16);
        sfx.shatter(vol);
        if (e.msg) hud.toast(e.msg);
        break;
      case 'forged':
        fx.burst(e.x, e.z, PAL.brass, 14, 1.8);
        sfx.forged();
        if (e.msg) hud.toast(e.msg);
        break;
      case 'pickup':
        fx.burst(e.x, e.z, PAL.brass, 6, 0.6);
        if (near) sfx.pickup(vol);
        break;
      case 'info':
        if (e.msg?.includes('blade')) sfx.grab();
        if (e.msg) hud.toast(e.msg);
        break;
      case 'milestone':
        fx.burst(e.x, e.z, 0xffd700, 20, 2.0);
        sfx.forged();
        if (e.msg) hud.toast(e.msg);
        break;
    }
  }

  /* --------------------------------- input --------------------------------- */

  const keys = new Set<string>();
  const alive = () => !!me && me.hp > 0 && latest?.phase === 'playing' && !latest?.paused;

  function tryAttack(): void {
    sfx.unlock();
    if (!alive() || forge.isOpen || attackCd > 0 || !gameStarted || hud.isMenuOpen || latest?.paused) return;
    if (!me || me.weaponDur <= 0) {
      sfx.error();
      hud.toast('Sua lâmina quebrou — pegue outra no suporte da carroça (E)!');
      attackCd = 0.6;
      return;
    }
    sfx.swing();
    fpRig.startSwing();
    attackTimer = ATTACK_ANIM_TIME;
    attackCd = ATTACK_COOLDOWN;
  }

  function tryJump(): void {
    sfx.unlock();
    if (!alive() || forge.isOpen || latest?.phase !== 'playing' || latest?.paused || !gameStarted || hud.isMenuOpen) return;
    if (isGrounded) {
      playerVy = PLAYER_JUMP_SPEED;
      isGrounded = false;
      sfx.jump();
    }
  }

  function interact(): void {
    sfx.unlock();
    if (!alive() || !latest || latest?.paused || !gameStarted || hud.isMenuOpen) return;
    const pos = physics.position;
    if (dist2D(pos, anvilPos(cartZ)) <= INTERACT_RANGE) {
      sfx.click();
      forge.open(latest.metal, latest.cartHp < 100);
    } else if (dist2D(pos, rackPos(cartZ)) <= INTERACT_RANGE) {
      if (latest.rack.length === 0) {
        sfx.error();
        hud.toast('O suporte está vazio — forje uma espada na bigorna.');
      } else {
        sfx.grab();
        net.sendGrab();
      }
    }
  }

  const canvas = document.getElementById('game') as HTMLCanvasElement;
  const lockNotice = document.getElementById('lockNotice');

  function updateLockNotice(): void {
    if (!lockNotice) return;
    if (document.pointerLockElement === canvas) {
      lockNotice.classList.add('hidden');
    } else if (latest?.phase === 'playing' && !latest?.paused && !forge.isOpen && gameStarted && !hud.isMenuOpen) {
      lockNotice.classList.remove('hidden');
    } else {
      lockNotice.classList.add('hidden');
    }
  }

  document.addEventListener('pointerlockchange', updateLockNotice);

  window.addEventListener('keydown', (ev) => {
    if (ev.repeat) return;
    if (ev.code === 'Escape') {
      if (forge.isOpen) {
        forge.close();
        return;
      }
      if (hud.isMenuOpen && hud.handleMenuBack()) {
        return;
      }
      if (gameStarted) {
        sfx.unlock();
        sfx.click();
        if (hud.isMenuOpen) {
          hud.hideMenu();
          net.sendPause(false);
          if (document.pointerLockElement !== canvas) {
            canvas.requestPointerLock();
          }
        } else {
          hud.showMenu(true);
          net.sendPause(true);
        }
        return;
      }
    }
    if (hud.isMenuOpen) {
      const tag = document.activeElement?.tagName;
      if (tag !== 'INPUT' && tag !== 'TEXTAREA') {
        if (ev.code === 'KeyQ') {
          ev.preventDefault();
          sfx.unlock();
          hud.cyclePauseTab(-1);
          return;
        }
        if (ev.code === 'KeyE') {
          ev.preventDefault();
          sfx.unlock();
          hud.cyclePauseTab(1);
          return;
        }
      }
      return;
    }
    if (latest?.paused) return;
    if (forge.handleKey(ev.code)) {
      ev.preventDefault();
      return;
    }
    keys.add(ev.code);
    if (ev.code === 'KeyE') interact();
    if (ev.code === 'KeyF') tryAttack();
    if (ev.code === 'Space') {
      ev.preventDefault();
      tryJump();
    }
  });
  window.addEventListener('keyup', (ev) => keys.delete(ev.code));
  window.addEventListener('blur', () => keys.clear());

  canvas.addEventListener('mousedown', (ev) => {
    sfx.unlock();
    if (forge.isOpen) {
      forge.handleAction();
      return;
    }
    const canLock = latest?.phase === 'playing' && !latest?.paused && gameStarted && !hud.isMenuOpen;
    if (document.pointerLockElement !== canvas && canLock) {
      canvas.requestPointerLock();
    }
    if (ev.button === 0 && canLock) tryAttack();
  });

  window.addEventListener('mousemove', (ev) => {
    // Only rotate view when pointer is locked AND not in menus or forging
    if (document.pointerLockElement !== canvas || latest?.phase !== 'playing' || latest?.paused || !gameStarted || hud.isMenuOpen || forge.isOpen) {
      return;
    }
    const sens = 0.0024 * settings.mouseSens;
    const invertYMult = settings.invertY ? -1 : 1;
    rotY -= ev.movementX * sens;
    pitch -= ev.movementY * sens * invertYMult;
    // Clamp pitch between roughly -75 deg and +75 deg
    pitch = Math.max(-1.3, Math.min(1.3, pitch));
    fpRig.addMouseSway(ev.movementX, ev.movementY);
  });

  /* ------------------------------- entity sync ------------------------------ */

  function syncEntities(dt: number, now: number): void {
    const snap = net.interpolated(now);
    if (!snap) return;

    // players
    const seen = new Set<number>();
    for (const p of snap.players) {
      seen.add(p.id);
      let v = playerViews.get(p.id);
      if (!v) {
        const model = buildPlayer(p.colorIndex);
        const label = makeLabel(p.name);
        model.group.add(label);
        v = Object.assign(newView(model, p.x, p.z), { label, colorIndex: p.colorIndex });
        stage.scene.add(model.group);
        playerViews.set(p.id, v);
      }
      if (p.id === myId) {
        localView = v;
        continue; // driven by prediction below
      }
      const g = v.model.group;
      v.moving = Math.hypot(p.x - v.lx, p.z - v.lz) / Math.max(dt, 1e-3) > 0.5;
      v.lx = p.x;
      v.lz = p.z;
      g.position.x = p.x;
      g.position.y = p.y ?? 0;
      g.position.z = p.z;
      g.rotation.y = lerpAngle(g.rotation.y, p.rotY, 0.3);
      if (v.model.weapon) v.model.weapon.visible = p.weaponDur > 0;
      animateCharacter(v, 'player', dt, now, p.anim, p.hp <= 0);
    }
    for (const [id, v] of playerViews) {
      if (!seen.has(id)) {
        stage.scene.remove(v.model.group);
        playerViews.delete(id);
        if (id === myId) localView = null;
      }
    }

    // enemies
    const seenE = new Set<number>();
    for (const e of snap.enemies as EnemyState[]) {
      seenE.add(e.id);
      let v = enemyViews.get(e.id);
      if (!v) {
        v = Object.assign(newView(buildEnemy(e.kind), e.x, e.z), { flashT: 0, lastHp: e.hp, clonedMats: false });
        v.model.group.position.set(e.x, 0, e.z);
        stage.scene.add(v.model.group);
        enemyViews.set(e.id, v);
      } else if (e.hp < v.lastHp) {
        v.flashT = 0.14;
        v.flinchT = 1.0;
        if (fpRig.isSwinging && dist2D(physics.position, e) < 4.4) {
          fpRig.triggerHitstop();
        }
      }
      v.lastHp = e.hp;

      // Classic N64 warm-white emissive hit-flash
      if (v.flashT > 0) {
        if (!v.clonedMats) {
          v.model.group.traverse((obj) => {
            if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshStandardMaterial) {
              if (obj.material.emissive.getHex() === 0x000000) {
                obj.material = obj.material.clone();
                obj.material.userData.flashable = true;
              }
            }
          });
          v.clonedMats = true;
        }
        v.flashT = Math.max(0, v.flashT - dt);
        const k = (v.flashT / 0.14) * 1.35;
        v.model.group.traverse((obj) => {
          if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshStandardMaterial && obj.material.userData.flashable) {
            if (v!.flashT > 0) {
              obj.material.emissive.setHex(0xffeedd);
              obj.material.emissiveIntensity = k;
            } else {
              obj.material.emissive.setHex(0x000000);
              obj.material.emissiveIntensity = 0;
            }
          }
        });
      }

      v.moving = Math.hypot(e.x - v.lx, e.z - v.lz) / Math.max(dt, 1e-3) > 0.5;
      v.lx = e.x;
      v.lz = e.z;
      const groundY = terrainHeight(e.x, e.z);
      v.model.group.position.x = e.x;
      v.model.group.position.y = groundY;
      v.model.group.position.z = e.z;
      v.model.group.rotation.y = lerpAngle(v.model.group.rotation.y, e.rotY, 0.25);
      animateCharacter(v, e.kind, dt, now, e.attacking ? 'attackE' : 'idle', false);
    }
    for (const [id, v] of enemyViews) {
      if (!seenE.has(id)) {
        stage.scene.remove(v.model.group);
        enemyViews.delete(id);
      }
    }

    // loot
    const seenL = new Set<number>();
    for (const l of snap.loot) {
      seenL.add(l.id);
      let g = lootViews.get(l.id);
      if (!g) {
        g = buildLoot();
        g.position.set(l.x, 0, l.z);
        stage.scene.add(g);
        lootViews.set(l.id, g);
      }
      g.rotation.y = now * 0.002;
      g.children[0].position.y = 0.35 + Math.sin(now * 0.004 + l.id) * 0.08;
    }
    for (const [id, g] of lootViews) {
      if (!seenL.has(id)) {
        stage.scene.remove(g);
        lootViews.delete(id);
      }
    }
  }

  /* -------------------------------- main loop ------------------------------- */

  let last = performance.now();
  let dustTimer = 0;
  let emberTimer = 0;
  function frame(): void {
    requestAnimationFrame(frame);
    const now = performance.now();
    const dt = Math.min(0.25, (now - last) / 1000);
    last = now;

    // cart: deterministic motion, extrapolated from the last server snapshot
    if (latest) {
      const playing = latest.phase === 'playing' && !latest.paused;
      const target = latest.cartZ + (playing ? ((now - latestAt) / 1000) * CART_SPEED : 0);
      if (needSnap || Math.abs(target - cartZ) > 4) cartZ = target;
      else {
        if (playing) cartZ += CART_SPEED * dt;
        cartZ += (target - cartZ) * (1 - Math.exp(-6 * dt));
      }
    }

    // local player prediction (Rapier character controller)
    attackTimer = Math.max(0, attackTimer - dt);
    attackCd = Math.max(0, attackCd - dt);
    forge.update(dt);
    physics.syncCart(cartZ);

    // vertical jump integration
    if (!isGrounded || playerVy !== 0) {
      playerVy -= GRAVITY * dt;
      playerY += playerVy * dt;
      if (playerY <= 0) {
        if (!isGrounded) fpRig.triggerLandDip();
        playerY = 0;
        playerVy = 0;
        isGrounded = true;
      }
    }

    let dx = 0;
    let dz = 0;
    let isSprinting = false;
    if (alive() && !forge.isOpen && gameStarted && !hud.isMenuOpen) {
      // First person controls: W/S forward/backward in view direction, A/D strafe left/right
      let fwd = 0;
      let strafe = 0;
      if (keys.has('KeyW') || keys.has('ArrowUp')) fwd += 1;
      if (keys.has('KeyS') || keys.has('ArrowDown')) fwd -= 1;
      if (keys.has('KeyD') || keys.has('ArrowRight')) strafe += 1;
      if (keys.has('KeyA') || keys.has('ArrowLeft')) strafe -= 1;

      isSprinting = (keys.has('ShiftLeft') || keys.has('ShiftRight')) && (fwd !== 0 || strafe !== 0);

      // With camera yaw aligned to +Z at rotY = 0:
      // Forward vector is (sin(rotY), cos(rotY)).
      // Right strafe vector is (-cos(rotY), sin(rotY)).
      const sinY = Math.sin(rotY);
      const cosY = Math.cos(rotY);
      const fwdX = sinY;
      const fwdZ = cosY;
      const rightX = -cosY;
      const rightZ = sinY;

      dx = fwdX * fwd + rightX * strafe;
      dz = fwdZ * fwd + rightZ * strafe;
    }
    const moving = dx !== 0 || dz !== 0;
    const action: PlayerAnim = attackTimer > 0 ? 'attack' : forge.isOpen ? 'forge' : moving ? 'walk' : 'idle';

    if (me && net.latest && !needSnap) {
      if (forge.isOpen) {
        // While forging, carry the player smoothly along with the moving cart anvil
        const at = anvilPos(cartZ);
        physics.teleport(at.x, at.z - 0.7);
      }
      // sub-step so slow frames still integrate the full elapsed time (server clamps each input to 50 ms)
      const steps = Math.max(1, Math.ceil(dt / 0.05));
      const sub = dt / steps;
      for (let i = 0; i < steps; i++) {
        physics.move(dx, dz, sub, cartZ, isSprinting);
        if (alive()) {
          seq++;
          net.sendInput({ seq, dx, dz, dt: sub, rotY, action, y: playerY, sprint: isSprinting });
          pending.push({ seq, dx, dz, dt: sub, sprint: isSprinting });
          if (pending.length > 240) pending.shift();
        }
      }
      // reconcile: server position + replay of unacknowledged inputs
      while (pending.length && pending[0].seq <= me.lastSeq) pending.shift();
      const recon = { x: me.x, z: me.z };
      if (alive()) for (const i of pending) stepPlayer(recon, i.dx, i.dz, i.dt, cartZ, i.sprint);
      const cur = physics.position;
      const ex = recon.x - cur.x;
      const ez = recon.z - cur.z;
      if (me.hp <= 0 || Math.hypot(ex, ez) > 1.2) physics.teleport(recon.x, recon.z);
      else physics.teleport(cur.x + ex * 0.1, cur.z + ez * 0.1);
    } else if (me && needSnap) {
      physics.teleport(me.x, me.z);
      pending.length = 0;
      needSnap = false;
      seq = Math.max(seq, me.lastSeq);
    }

    syncEntities(dt, now);
    if (import.meta.env.DEV) {
      // read by apps/client/scripts/diag.mjs
      (window as any).__dbg = { myId, hasMe: !!me, hasLocal: !!localView, phys: physics.position, cartZ, needSnap, views: playerViews.size, lp: localView?.model.group.position.toArray() };
    }

    if (localView && me) {
      const g = localView.model.group;
      const p = physics.position;
      localView.moving = moving;
      g.position.x = p.x;
      g.position.z = p.z;
      g.rotation.y = rotY;
      // In first-person, hide the local player's outer model so it does not block the camera
      g.visible = false;
    }

    // First person weapon animation: 3-hit alternating combo, synced slash, sway & hitstop
    if (me && me.weaponDur > 0 && me.hp > 0 && !forge.isOpen) {
      fpWeapon.visible = true;
      fpRig.update(fpWeapon, dt, now, moving, isSprinting, (step) => fx.slash(stage.camera, step));
    } else {
      fpWeapon.visible = false;
    }

    // cart visuals following the winding road
    cart.group.position.x = roadCenterX(cartZ);
    cart.group.position.z = cartZ;
    cart.group.rotation.y = roadYaw(cartZ);
    const moveRate = (latest?.phase === 'playing' && !latest?.paused) ? CART_SPEED : 0;
    for (const w of cart.wheels) w.rotation.x += (moveRate * dt) / 0.6;
    cart.ox.legs.forEach((l, i) => (l.rotation.x = moveRate ? Math.sin(now * 0.008 + (i % 2) * Math.PI) * 0.45 : 0));
    cart.ox.group.position.y = moveRate ? Math.abs(Math.sin(now * 0.008)) * 0.03 : 0;
    const rackN = latest?.rack.length ?? 0;
    cart.rackSwords.forEach((s, i) => (s.visible = i < rackN));

    // Subtle wheel and ox-hoof dust particles while the cart moves
    if (moveRate > 0) {
      dustTimer -= dt;
      if (dustTimer <= 0) {
        dustTimer = 0.1;
        const rearZ = cartZ - 1.25;
        const frontZ = cartZ + 1.15;
        const wz = Math.random() < 0.5 ? rearZ : frontZ;
        const wcx = roadCenterX(wz);
        fx.dust(wcx - 1.3, wz);
        fx.dust(wcx + 1.3, wz);
        const oxZ = cartZ + 3.4;
        fx.dust(roadCenterX(oxZ) + (Math.random() - 0.5) * 0.6, oxZ);
      }
    }

    // Subtle smoke and embers rising from the anvil when in use
    const anvilActive = forge.isOpen || !!latest?.players.some((p) => p.anim === 'forge');
    if (anvilActive) {
      emberTimer -= dt;
      if (emberTimer <= 0) {
        emberTimer = 0.11;
        fx.anvilEmbers(cartZ, false);
      }
    }

    // Dynamic warm lantern & anvil glow compensating for dense shaded canopy tunnels
    const d = stage.canopy;
    const flicker = Math.sin(now * 0.007) * 0.25 + Math.sin(now * 0.019) * 0.12;
    if (cart.lanternLight) {
      cart.lanternLight.intensity = THREE.MathUtils.lerp(2.2, 6.2, d) + flicker;
      cart.lanternLight.distance = THREE.MathUtils.lerp(10, 18, d);
    }
    if (cart.anvilGlow) {
      cart.anvilGlow.intensity = THREE.MathUtils.lerp(1.8, 4.4, d) + (anvilActive ? 1.2 : 0) + flicker * 0.8;
    }

    // HUD
    if (latest) {
      hud.update({
        cartHp: latest.cartHp,
        metal: latest.metal,
        rack: latest.rack.length,
        weaponDur: me?.weaponDur ?? 0,
        selfHp: me?.hp ?? 0,
        cartZ,
      });
      const pos = physics.position;
      let prompt = '';
      if (me && me.hp <= 0) prompt = 'Você caiu… renascendo na carroça';
      else if (me && alive() && !forge.isOpen && gameStarted && !hud.isMenuOpen) {
        if (dist2D(pos, anvilPos(cartZ)) <= INTERACT_RANGE) prompt = 'E — Usar a bigorna (forjar / reparar)';
        else if (dist2D(pos, rackPos(cartZ)) <= INTERACT_RANGE) prompt = rackN ? 'E — Pegar espada do suporte' : 'Suporte de espadas vazio';
        else if (me.weaponDur <= 0) prompt = 'Lâmina quebrada! Vá até o suporte da carroça (lado esquerdo)';
      }
      hud.prompt(forge.isOpen || hud.isMenuOpen || !gameStarted ? '' : prompt);
    }

    fx.update(dt);
    const targetFov = isSprinting ? settings.fov + 6 : settings.fov;
    stage.setFirstPerson(physics.position.x, physics.position.z, rotY, pitch, cartZ, dt, playerY, targetFov);
    stage.camera.rotation.x += fpRig.cameraPitchKick;
    stage.camera.rotation.z += fpRig.cameraRollKick;
    stage.render();
  }
  frame();
}

main().catch((e) => {
  console.error(e);
  const el = document.getElementById('conn');
  if (el) el.textContent = 'Failed to start: ' + (e as Error).message;
});

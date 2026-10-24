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
  stepPlayer,
} from '@forge/shared';
import type { EnemyState, GameEvent, PlayerAnim, PlayerState, ServerWorldStatePacket } from '@forge/shared';
import './style.css';
import { ForgeGame, Hud, type GameOptions } from './hud';
import { PAL, box, buildCart, buildEnemy, buildLoot, buildPlayer, buildSword, type CharacterModel } from './models';
import { Network } from './net';
import { LocalPhysics } from './physics';
import { Stage } from './world';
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

interface View {
  model: CharacterModel;
  phase: number;
  attackT: number; // <0 inactive
  lx: number;
  lz: number;
  moving: boolean;
}

function newView(model: CharacterModel, x: number, z: number): View {
  return { model, phase: 0, attackT: -1, lx: x, lz: z, moving: false };
}

function animate(v: View, dt: number, now: number, anim: PlayerAnim | 'attackE', down = false): void {
  const m = v.model;
  if (v.moving) v.phase += dt * 11;
  const swing = v.moving ? Math.sin(v.phase) * 0.8 : 0;
  m.legR.rotation.x = swing;
  m.legL.rotation.x = -swing;
  m.armL.rotation.x = -swing * 0.7;
  m.armR.rotation.x = swing * 0.7;
  m.body.position.y = v.moving ? Math.abs(Math.sin(v.phase)) * 0.08 : Math.sin(now * 0.003) * 0.015;

  const attacking = anim === 'attack' || anim === 'attackE';
  if (attacking && v.attackT < 0) v.attackT = 0;
  if (!attacking && v.attackT >= 1) v.attackT = -1;
  if (v.attackT >= 0) {
    v.attackT = Math.min(1.01, v.attackT + dt / ATTACK_ANIM_TIME);
    const t = Math.min(1, v.attackT);
    m.armR.rotation.x = -2.7 + 2.6 * Math.pow(t, 0.6);
  }
  if (anim === 'forge') m.armR.rotation.x = -1.3 + Math.sin(now * 0.014) * 0.7;
  m.group.rotation.x = down ? -1.4 : 0;
  m.group.position.y = down ? 0.35 : 0;
}

/* --------------------------------- effects -------------------------------- */

interface Particle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
}

class Effects {
  private list: Particle[] = [];
  constructor(private scene: THREE.Scene) {}
  burst(x: number, z: number, color: number, n = 8, y = 1.2): void {
    for (let i = 0; i < n; i++) {
      const mesh = box(0.14, 0.14, 0.14, color, x, y, z);
      mesh.castShadow = false;
      this.scene.add(mesh);
      this.list.push({
        mesh,
        vel: new THREE.Vector3((Math.random() - 0.5) * 4, 2 + Math.random() * 3, (Math.random() - 0.5) * 4),
        life: 0.5 + Math.random() * 0.3,
      });
    }
  }
  update(dt: number): void {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const p = this.list[i];
      p.life -= dt;
      p.vel.y -= 12 * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.scale.setScalar(Math.max(0.01, p.life * 2));
      if (p.life <= 0) {
        this.scene.remove(p.mesh);
        this.list.splice(i, 1);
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
  const physics = await LocalPhysics.create();
  const stage = new Stage(document.getElementById('game') as HTMLCanvasElement);
  const fx = new Effects(stage.scene);

  const sfx = new Sfx();
  hud.setMuted(sfx.muted);
  hud.onMuteToggle(() => sfx.toggleMute());

  const cart = buildCart();
  stage.scene.add(cart.group);

  const playerViews = new Map<number, View & { label: THREE.Sprite; colorIndex: number }>();
  const enemyViews = new Map<number, View>();
  const lootViews = new Map<number, THREE.Group>();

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
  let localView: (View & { label: THREE.Sprite; colorIndex: number }) | null = null;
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
      if (gameStarted) {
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
    if (hud.isMenuOpen || latest?.paused) return;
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
      animate(v, dt, now, p.anim, p.hp <= 0);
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
        v = newView(buildEnemy(e.kind), e.x, e.z);
        v.model.group.position.set(e.x, 0, e.z);
        stage.scene.add(v.model.group);
        enemyViews.set(e.id, v);
      }
      v.moving = Math.hypot(e.x - v.lx, e.z - v.lz) / Math.max(dt, 1e-3) > 0.5;
      v.lx = e.x;
      v.lz = e.z;
      const groundY = Math.max(0, Math.min(1.2, (Math.abs(e.x) - 6.0) * 0.1));
      v.model.group.position.x = e.x;
      v.model.group.position.y = groundY;
      v.model.group.position.z = e.z;
      v.model.group.rotation.y = lerpAngle(v.model.group.rotation.y, e.rotY, 0.25);
      animate(v, dt, now, e.attacking ? 'attackE' : 'idle');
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

    // First person weapon animation and dynamic organic bobbing
    if (me && me.weaponDur > 0 && me.hp > 0 && !forge.isOpen) {
      fpWeapon.visible = true;

      // Gentle organic sway (breathing when idle, step rhythm when moving)
      const stepRate = isSprinting ? 0.015 : 0.01;
      const bobX = moving ? Math.sin(now * stepRate) * (isSprinting ? 0.024 : 0.015) : Math.sin(now * 0.002) * 0.003;
      const bobY = moving ? -Math.abs(Math.cos(now * stepRate)) * (isSprinting ? 0.022 : 0.012) : Math.cos(now * 0.0025) * 0.002;
      const bobRotZ = moving ? Math.sin(now * stepRate) * (isSprinting ? 0.04 : 0.02) : 0;

      let swingProgress = 0;
      if (attackTimer > 0) {
        swingProgress = Math.max(0, Math.min(1, (ATTACK_ANIM_TIME - attackTimer) / ATTACK_ANIM_TIME));
      }

      if (swingProgress > 0) {
        const t = swingProgress;

        if (t < 0.20) {
          // Phase 1: Quick, crisp wind-up (pulling hilt back and raising tip ready to strike)
          const p = t / 0.20;
          const k = p * (2 - p); // easeOut
          const posX = THREE.MathUtils.lerp(0.24, 0.28, k) + bobX;
          const posY = THREE.MathUtils.lerp(-0.18, -0.06, k) + bobY;
          const posZ = THREE.MathUtils.lerp(-0.40, -0.32, k);
          const rotX = THREE.MathUtils.lerp(-0.35, -0.80, k);
          const rotY = THREE.MathUtils.lerp(-0.20, 0.15, k);
          const rotZ = THREE.MathUtils.lerp(0.18, 0.55, k) + bobRotZ;
          fpWeapon.position.set(posX, posY, posZ);
          fpWeapon.rotation.set(rotX, rotY, rotZ);
        } else if (t < 0.60) {
          // Phase 2: Snappy diagonal slash cutting cleanly across screen center
          const p = (t - 0.20) / 0.40;
          const k = p * p * (3 - 2 * p); // smoothstep
          const fwdPush = Math.sin(p * Math.PI) * 0.14;
          const posX = THREE.MathUtils.lerp(0.28, -0.16, k) + bobX * 0.3;
          const posY = THREE.MathUtils.lerp(-0.06, -0.16, k);
          const posZ = THREE.MathUtils.lerp(-0.32, -0.42, k) - fwdPush;
          const rotX = THREE.MathUtils.lerp(-0.80, 0.45, k);
          const rotY = THREE.MathUtils.lerp(0.15, -0.75, k);
          const rotZ = THREE.MathUtils.lerp(0.55, -0.90, k);
          fpWeapon.position.set(posX, posY, posZ);
          fpWeapon.rotation.set(rotX, rotY, rotZ);
        } else {
          // Phase 3: Smooth return to guard stance
          const p = (t - 0.60) / 0.40;
          const k = 1 - Math.pow(1 - p, 3); // easeOutCubic
          const posX = THREE.MathUtils.lerp(-0.16, 0.24, k) + bobX;
          const posY = THREE.MathUtils.lerp(-0.16, -0.18, k) + bobY;
          const posZ = THREE.MathUtils.lerp(-0.42, -0.40, k);
          const rotX = THREE.MathUtils.lerp(0.45, -0.35, k);
          const rotY = THREE.MathUtils.lerp(-0.75, -0.20, k);
          const rotZ = THREE.MathUtils.lerp(-0.90, 0.18, k) + bobRotZ;
          fpWeapon.position.set(posX, posY, posZ);
          fpWeapon.rotation.set(rotX, rotY, rotZ);
        }
      } else {
        // Resting guard stance: neatly positioned in the bottom-right corner, non-intrusive
        fpWeapon.position.set(0.24 + bobX, -0.18 + bobY, -0.40);
        fpWeapon.rotation.set(-0.35, -0.20, 0.18 + bobRotZ);
      }
    } else {
      fpWeapon.visible = false;
    }

    // cart visuals
    cart.group.position.z = cartZ;
    const moveRate = (latest?.phase === 'playing' && !latest?.paused) ? CART_SPEED : 0;
    for (const w of cart.wheels) w.rotation.x += (moveRate * dt) / 0.6;
    cart.ox.legs.forEach((l, i) => (l.rotation.x = moveRate ? Math.sin(now * 0.008 + (i % 2) * Math.PI) * 0.45 : 0));
    cart.ox.group.position.y = moveRate ? Math.abs(Math.sin(now * 0.008)) * 0.03 : 0;
    const rackN = latest?.rack.length ?? 0;
    cart.rackSwords.forEach((s, i) => (s.visible = i < rackN));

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
    stage.render();
  }
  frame();
}

main().catch((e) => {
  console.error(e);
  const el = document.getElementById('conn');
  if (el) el.textContent = 'Failed to start: ' + (e as Error).message;
});

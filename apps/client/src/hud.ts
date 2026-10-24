import { CART_MAX_HP, FORGE_HITS_REQUIRED, REPAIR_COST, SWORD_COST, TARGET_DISTANCE, WEAPON_MAX_DURABILITY } from '@forge/shared';
import type { ForgeItem, Phase } from '@forge/shared';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export interface GameOptions {
  name: string;
  mouseSens: number;
  fov: number;
  invertY: boolean;
  sound: boolean;
}

export class Hud {
  private lastCartHp = CART_MAX_HP;
  private onPauseCallback?: (paused: boolean) => void;

  constructor() {
    const savedRecord = localStorage.getItem('forge-record') || '0';
    const recordEl = $('recordTxt');
    if (recordEl) recordEl.textContent = `${savedRecord} m`;
  }

  get isMenuOpen(): boolean {
    const m = $('startMenu');
    return !!m && !m.classList.contains('hidden');
  }

  showMenu(isPlaying: boolean): void {
    const m = $('startMenu');
    if (!m) return;
    m.classList.remove('hidden');
    const btnPlay = $('btnPlay');
    if (btnPlay) {
      btnPlay.textContent = isPlaying ? 'CONTINUAR JOGO' : 'JOGAR AGORA';
    }
    const btnRestart = $('btnRestart');
    if (btnRestart) {
      btnRestart.classList.toggle('hidden', !isPlaying);
    }
    const sub = $('menuSubtitle');
    if (sub) {
      sub.textContent = isPlaying
        ? 'Partida em andamento · Ajuste as opções ou convide amigos'
        : 'Sobrevivência & Escolta em Cooperativo 3D';
    }
    if (document.pointerLockElement) {
      document.exitPointerLock();
    }
    const crosshair = $('crosshair');
    if (crosshair) crosshair.classList.add('hidden');
    const lockNotice = $('lockNotice');
    if (lockNotice) lockNotice.classList.add('hidden');

    if (isPlaying) {
      this.onPauseCallback?.(true);
    }
  }

  hideMenu(): void {
    const m = $('startMenu');
    if (m) m.classList.add('hidden');
    this.onPauseCallback?.(false);
  }

  setPaused(isPaused: boolean, pausedBy?: string): void {
    const notice = $('pauseNotice');
    if (!notice) return;
    if (isPaused && !this.isMenuOpen) {
      notice.classList.remove('hidden');
      const author = $('pauseAuthor');
      if (author) {
        author.textContent = pausedBy ? `Pausado por ${pausedBy}` : 'Partida pausada';
      }
    } else {
      notice.classList.add('hidden');
    }
  }

  initMenu(
    roomId: string,
    initialOptions: GameOptions,
    onPlay: (opts: GameOptions) => void,
    onOptionsChange: (opts: GameOptions) => void,
    onRestartMatch?: () => void,
    onPauseToggle?: (paused: boolean) => void,
  ): void {
    this.onPauseCallback = onPauseToggle;

    // Room badge
    const badge = $('menuRoomBadge');
    if (badge) badge.textContent = `#${roomId}`;

    // Player name
    const nameInput = $('playerNameInput') as HTMLInputElement;
    if (nameInput) nameInput.value = initialOptions.name;

    // Sens slider
    const sensInput = $('sensSlider') as HTMLInputElement;
    const sensVal = $('sensVal');
    if (sensInput) {
      sensInput.value = String(initialOptions.mouseSens);
      if (sensVal) sensVal.textContent = `${initialOptions.mouseSens.toFixed(1)}x`;
    }

    // FOV slider
    const fovInput = $('fovSlider') as HTMLInputElement;
    const fovVal = $('fovVal');
    if (fovInput) {
      fovInput.value = String(initialOptions.fov);
      if (fovVal) fovVal.textContent = `${initialOptions.fov}°`;
    }

    // Invert Y checkbox
    const invertYInput = $('invertYCheck') as HTMLInputElement;
    if (invertYInput) invertYInput.checked = initialOptions.invertY;

    // Sound checkbox
    const soundInput = $('soundCheck') as HTMLInputElement;
    if (soundInput) soundInput.checked = initialOptions.sound;

    const readOptions = (): GameOptions => ({
      name: nameInput?.value.trim().slice(0, 16) || 'Herói',
      mouseSens: parseFloat(sensInput?.value || '1.0'),
      fov: parseInt(fovInput?.value || '50', 10),
      invertY: !!invertYInput?.checked,
      sound: !!soundInput?.checked,
    });

    sensInput?.addEventListener('input', () => {
      if (sensVal) sensVal.textContent = `${parseFloat(sensInput.value).toFixed(1)}x`;
      onOptionsChange(readOptions());
    });

    fovInput?.addEventListener('input', () => {
      if (fovVal) fovVal.textContent = `${fovInput.value}°`;
      onOptionsChange(readOptions());
    });

    invertYInput?.addEventListener('change', () => {
      onOptionsChange(readOptions());
    });

    soundInput?.addEventListener('change', () => {
      onOptionsChange(readOptions());
    });

    nameInput?.addEventListener('input', () => {
      onOptionsChange(readOptions());
    });

    const copyHandler = () => this.copyLinkToClipboard();
    $('menuCopyLink')?.addEventListener('click', copyHandler);
    $('copyLink')?.addEventListener('click', copyHandler);

    $('menuNewRoom')?.addEventListener('click', () => {
      const newRoom = 'room-' + Math.random().toString(36).slice(2, 6);
      location.hash = '#' + newRoom;
      location.reload();
    });

    $('btnPlay')?.addEventListener('click', () => {
      onPlay(readOptions());
      this.hideMenu();
    });

    $('btnRestart')?.addEventListener('click', () => {
      onRestartMatch?.();
      this.hideMenu();
    });

    $('menuBtn')?.addEventListener('click', () => {
      this.showMenu(true);
    });
  }

  private copyLinkToClipboard(): void {
    const url = location.href;
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(url).then(
        () => this.toast('Link de convite copiado!'),
        () => this.fallbackCopy(url),
      );
    } else {
      this.fallbackCopy(url);
    }
  }

  private fallbackCopy(url: string): void {
    const t = document.createElement('textarea');
    t.value = url;
    document.body.appendChild(t);
    t.select();
    document.execCommand('copy');
    t.remove();
    this.toast('Link de convite copiado!');
  }

  onRestart(cb: () => void): void {
    $('restart').addEventListener('click', cb);
  }

  onMuteToggle(cb: () => boolean): void {
    const btn = $('muteBtn');
    btn?.addEventListener('click', () => {
      const isMuted = cb();
      btn.textContent = isMuted ? 'Som: Não' : 'Som: Sim';
      const soundCheck = $('soundCheck') as HTMLInputElement | null;
      if (soundCheck) soundCheck.checked = !isMuted;
    });
  }

  setMuted(isMuted: boolean): void {
    const btn = $('muteBtn');
    if (btn) btn.textContent = isMuted ? 'Som: Não' : 'Som: Sim';
    const soundCheck = $('soundCheck') as HTMLInputElement | null;
    if (soundCheck) soundCheck.checked = !isMuted;
  }

  setRoom(roomId: string, players: number): void {
    $('roomInfo').textContent = `#${roomId} · ${players}/4 jogadores`;
    const badge = $('menuRoomBadge');
    if (badge) badge.textContent = `#${roomId}`;
  }

  setConnected(ok: boolean, msg?: string): void {
    const el = $('conn');
    el.textContent = msg ?? (ok ? 'conectado' : 'reconectando…');
    el.classList.toggle('bad', !ok);
  }

  update(s: { cartHp: number; metal: number; rack: number; weaponDur: number; selfHp: number; cartZ: number }): void {
    const pct = (v: number, max: number) => `${Math.max(0, Math.min(100, (v / max) * 100))}%`;
    $('cartBar').style.width = pct(s.cartHp, CART_MAX_HP);
    $('cartTxt').textContent = `${Math.ceil(s.cartHp)}%`;
    $('weaponBar').style.width = pct(s.weaponDur, WEAPON_MAX_DURABILITY);
    $('weaponTxt').textContent = s.weaponDur > 0 ? `${s.weaponDur}` : 'quebrada!';
    $('selfBar').style.width = pct(s.selfHp, 100);
    $('metal').textContent = String(s.metal);
    $('rack').textContent = String(s.rack);

    // Infinite mode: visual progression loops every 500m segment, text shows total meters
    const currentSegmentProgress = (s.cartZ % 500) / 500;
    $('distBar').style.width = `${Math.round(currentSegmentProgress * 100)}%`;
    $('distTxt').textContent = `${Math.floor(s.cartZ)} m`;

    // High score / best distance record
    const bestRecord = Math.max(
      Math.floor(s.cartZ),
      parseInt(localStorage.getItem('forge-record') || '0', 10),
    );
    localStorage.setItem('forge-record', String(bestRecord));
    const recordEl = $('recordTxt');
    if (recordEl) recordEl.textContent = `${bestRecord} m`;

    if (s.cartHp < this.lastCartHp) {
      const bar = $('cartBar');
      bar.classList.remove('flash');
      void bar.offsetWidth;
      bar.classList.add('flash');
    }
    this.lastCartHp = s.cartHp;
  }

  toast(msg: string): void {
    const box = $('toasts');
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    box.appendChild(el);
    setTimeout(() => el.remove(), 3300);
    while (box.children.length > 4) box.firstChild?.remove();
  }

  prompt(text: string): void {
    const el = $('prompt');
    if (el.textContent !== text) el.textContent = text;
  }

  phase(p: Phase, finalDist = 0): void {
    const o = $('overlay');
    const crosshair = $('crosshair');
    const lockNotice = $('lockNotice');
    if (p === 'playing') {
      this.setPaused(false);
      if (crosshair && !this.isMenuOpen) crosshair.classList.remove('hidden');
      return o.classList.add('hidden');
    }
    // When game ends, release pointer lock so player can see cursor & click Play Again
    if (document.pointerLockElement) {
      document.exitPointerLock();
    }
    if (crosshair) crosshair.classList.add('hidden');
    if (lockNotice) lockNotice.classList.add('hidden');
    o.classList.remove('hidden');

    const bestRecord = Math.max(
      Math.floor(finalDist),
      parseInt(localStorage.getItem('forge-record') || '0', 10),
    );
    localStorage.setItem('forge-record', String(bestRecord));

    $('overlayTitle').textContent = p === 'victory' ? 'Expedição Lendária!' : 'A Caravana Sucumbiu';
    $('overlayText').textContent =
      `Distância percorrida: ${Math.floor(finalDist)} metros. Recorde da equipe: ${bestRecord} metros.`;
    $('restart').textContent = 'Tentar Novamente';
  }
}

export interface ForgeResult {
  item: ForgeItem;
  hitErrors: number[];
  durationMs: number;
}

/** Timed-hit anvil minigame: a hammer marker sweeps a bar; hit Space inside the glowing zone. */
export class ForgeGame {
  private state: 'closed' | 'menu' | 'playing' = 'closed';
  private item: ForgeItem = 'sword';
  private pos = 0;
  private dir = 1;
  private zone = 0.5;
  private errors: number[] = [];
  private startedAt = 0;
  private metal = 0;
  private cartHurt = false;

  constructor(
    private onDone: (r: ForgeResult) => void,
    private onNotice: (msg: string) => void,
    private onHit?: (quality: number) => void,
    private onClose?: () => void,
  ) {
    document.querySelectorAll<HTMLButtonElement>('#forgeMenu button[data-item]').forEach((b) =>
      b.addEventListener('click', () => this.start(b.dataset.item as ForgeItem)),
    );
    document.getElementById('forgeCancelBtn')?.addEventListener('click', () => this.close());
    document.getElementById('forgeGameCancelBtn')?.addEventListener('click', () => this.close());
    document.getElementById('forgeBar')?.addEventListener('click', () => this.hit());
  }

  get isOpen(): boolean {
    return this.state !== 'closed';
  }

  open(metal: number, cartHurt: boolean): void {
    this.state = 'menu';
    this.metal = metal;
    this.cartHurt = cartHurt;
    document.getElementById('forge')!.classList.remove('hidden');
    document.getElementById('forgeMenu')!.classList.remove('hidden');
    document.getElementById('forgeGame')!.classList.add('hidden');
    // Release pointer lock so the cursor is immediately visible and free to click menu items
    if (document.pointerLockElement) {
      document.exitPointerLock();
    }
  }

  close(): void {
    this.state = 'closed';
    document.getElementById('forge')!.classList.add('hidden');
    this.onClose?.();
  }

  start(item: ForgeItem): void {
    if (this.state !== 'menu') return;
    const cost = item === 'sword' ? SWORD_COST : REPAIR_COST;
    if (this.metal < cost) return this.onNotice(`Precisa de ${cost} metais — colete sucata!`);
    if (item === 'repair' && !this.cartHurt) return this.onNotice('A carroça está totalmente reparada!');
    this.item = item;
    this.state = 'playing';
    this.errors = [];
    this.startedAt = performance.now();
    this.pos = 0;
    this.dir = 1;
    this.newZone();
    document.getElementById('forgeMenu')!.classList.add('hidden');
    document.getElementById('forgeGame')!.classList.remove('hidden');
    document.getElementById('forgeTitle')!.textContent = item === 'sword' ? 'Forjando uma lâmina…' : 'Martelando reparos na carroça…';
    this.renderHits();
  }

  private newZone(): void {
    this.zone = 0.2 + Math.random() * 0.6;
    document.getElementById('forgeZone')!.style.left = `${(this.zone - 0.08) * 100}%`;
  }

  private renderHits(): void {
    document.getElementById('forgeHits')!.textContent = `${this.errors.length}/${FORGE_HITS_REQUIRED} golpes`;
  }

  hit(): void {
    if (this.state !== 'playing') return;
    const d = Math.abs(this.pos - this.zone);
    const err = Math.max(0, Math.min(1, (d - 0.03) / 0.22));
    this.errors.push(err);
    this.onHit?.(1 - err);
    this.renderHits();
    if (this.errors.length >= FORGE_HITS_REQUIRED) {
      const res: ForgeResult = {
        item: this.item,
        hitErrors: this.errors,
        durationMs: performance.now() - this.startedAt,
      };
      this.close();
      this.onDone(res);
    } else {
      this.newZone();
    }
  }

  handleKey(code: string): boolean {
    if (this.state === 'closed') return false;
    if (code === 'Escape') this.close();
    else if (this.state === 'menu' && (code === 'Digit1' || code === 'Numpad1')) this.start('sword');
    else if (this.state === 'menu' && (code === 'Digit2' || code === 'Numpad2')) this.start('repair');
    else if (this.state === 'playing' && (code === 'Space' || code === 'KeyE')) this.hit();
    return true;
  }

  handleAction(): boolean {
    if (this.state === 'closed') return false;
    if (this.state === 'playing') {
      this.hit();
      return true;
    }
    return false;
  }

  update(dt: number): void {
    if (this.state !== 'playing') return;
    const speed = 0.9 + this.errors.length * 0.3;
    this.pos += this.dir * speed * dt;
    if (this.pos > 1) (this.pos = 1), (this.dir = -1);
    if (this.pos < 0) (this.pos = 0), (this.dir = 1);
    document.getElementById('forgeMarker')!.style.left = `${this.pos * 100}%`;
  }
}

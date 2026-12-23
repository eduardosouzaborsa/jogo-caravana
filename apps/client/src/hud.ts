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
  private onUiSound?: () => void;
  private isInGameMenu = false;
  private activeTab: 'expedition' | 'caravan' | 'options' = 'expedition';
  private syncSoundToggle?: (on: boolean) => void;
  private lastStats = {
    cartHp: CART_MAX_HP,
    metal: 0,
    rack: 0,
    weaponDur: WEAPON_MAX_DURABILITY,
    selfHp: 100,
    cartZ: 0,
  };

  constructor() {
    const savedRecord = localStorage.getItem('forge-record') || '0';
    const recordEl = $('recordTxt');
    if (recordEl) recordEl.textContent = `${savedRecord} m`;
  }

  get isMenuOpen(): boolean {
    const m = $('startMenu');
    return !!m && !m.classList.contains('hidden');
  }

  private renderPauseStats(): void {
    const s = this.lastStats;
    const savedRecord = Math.max(
      Math.floor(s.cartZ),
      parseInt(localStorage.getItem('forge-record') || '0', 10),
    );
    const setTxt = (id: string, val: string) => {
      const el = document.getElementById(id);
      if (el) el.textContent = val;
    };
    setTxt('pauseDist', `${Math.floor(s.cartZ)} m`);
    setTxt('pauseRecord', `${savedRecord} m`);
    setTxt('pauseHeroHp', `${Math.max(0, Math.ceil(s.selfHp))} / 100`);
    setTxt('pauseCartHp', `${Math.max(0, Math.ceil(s.cartHp))}%`);
    setTxt('pauseWeaponDur', `${Math.max(0, s.weaponDur)} / ${WEAPON_MAX_DURABILITY}`);
    setTxt('pauseMetal', String(s.metal));
    setTxt('pauseRack', String(s.rack));
  }

  private setPauseTab(tab: 'expedition' | 'caravan' | 'options', playSound = false): void {
    this.activeTab = tab;
    const map: Array<['expedition' | 'caravan' | 'options', string, string]> = [
      ['expedition', 'tabBtnExpedition', 'tabExpedition'],
      ['caravan', 'tabBtnCaravan', 'tabCaravan'],
      ['options', 'tabBtnOptions', 'tabOptions'],
    ];
    for (const [key, btnId, paneId] of map) {
      document.getElementById(btnId)?.classList.toggle('active', key === tab);
      const pane = document.getElementById(paneId);
      if (!pane) continue;
      const show = key === tab;
      pane.classList.toggle('hidden', !show);
      if (show) {
        pane.classList.remove('tab-enter');
        void pane.offsetWidth;
        pane.classList.add('tab-enter');
      }
    }
    if (playSound) this.onUiSound?.();
  }

  cyclePauseTab(dir: -1 | 1): void {
    const shell = $('pauseShell');
    if (!shell || shell.classList.contains('hidden')) return;
    const order: Array<'expedition' | 'caravan' | 'options'> = this.isInGameMenu
      ? ['expedition', 'caravan', 'options']
      : ['caravan', 'options'];
    const cur = order.indexOf(this.activeTab);
    const next = order[(Math.max(0, cur) + dir + order.length) % order.length];
    this.setPauseTab(next, true);
  }

  handleMenuBack(): boolean {
    const shell = $('pauseShell');
    if (!this.isInGameMenu && shell && !shell.classList.contains('hidden')) {
      shell.classList.add('hidden');
      $('menuMain')?.classList.remove('hidden');
      this.onUiSound?.();
      return true;
    }
    return false;
  }

  showMenu(isPlaying: boolean): void {
    const m = $('startMenu');
    if (!m) return;
    m.classList.remove('hidden');
    this.isInGameMenu = isPlaying;

    const mainEl = $('menuMain');
    const shellEl = $('pauseShell');
    const tabExpBtn = $('tabBtnExpedition');
    const hintEl = $('pauseControlsHint');
    const backEl = $('pauseBackBtn');

    if (isPlaying) {
      mainEl?.classList.add('hidden');
      shellEl?.classList.remove('hidden');
      tabExpBtn?.classList.remove('hidden');
      hintEl?.classList.remove('hidden');
      backEl?.classList.add('hidden');
      this.renderPauseStats();
      this.setPauseTab('expedition', false);
    } else {
      mainEl?.classList.remove('hidden');
      shellEl?.classList.add('hidden');
      tabExpBtn?.classList.add('hidden');
      hintEl?.classList.add('hidden');
      backEl?.classList.remove('hidden');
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
    $('pauseShell')?.classList.add('hidden');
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
    onUiSound?: () => void,
  ): void {
    this.onPauseCallback = onPauseToggle;
    this.onUiSound = onUiSound;

    const opts: GameOptions = { ...initialOptions };

    // Room badge
    const badge = $('menuRoomBadge');
    if (badge) badge.textContent = `#${roomId}`;

    // Player name
    const nameInput = $('playerNameInput') as HTMLInputElement | null;
    if (nameInput) nameInput.value = opts.name;

    // Navigation between title screen and horizontal N64 tabbed pause shell
    const openTitleSubTab = (tab: 'caravan' | 'options') => {
      $('menuMain')?.classList.add('hidden');
      $('pauseShell')?.classList.remove('hidden');
      $('tabBtnExpedition')?.classList.add('hidden');
      $('pauseControlsHint')?.classList.add('hidden');
      $('pauseBackBtn')?.classList.remove('hidden');
      this.setPauseTab(tab, true);
    };

    $('btnOpenCaravan')?.addEventListener('click', () => openTitleSubTab('caravan'));
    $('btnOpenOptions')?.addEventListener('click', () => openTitleSubTab('options'));
    $('pauseBackBtn')?.addEventListener('click', () => this.handleMenuBack());

    document.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tab = btn.dataset.tab as 'expedition' | 'caravan' | 'options' | undefined;
        if (tab && (tab !== 'expedition' || this.isInGameMenu)) {
          this.setPauseTab(tab, true);
        }
      });
    });

    // Direct dry console-style steppers (no glowing block widgets)
    const SENS_MIN = 0.4;
    const SENS_MAX = 2.5;
    const FOV_MIN = 45;
    const FOV_MAX = 75;

    const sensVal = $('sensVal');
    const fovVal = $('fovVal');
    const invertYToggle = $('invertYToggle');
    const soundToggle = $('soundToggle');

    const emitChange = () => {
      opts.name = nameInput?.value.trim().slice(0, 16) || 'Herói';
      renderOptions();
      onOptionsChange({ ...opts });
      this.onUiSound?.();
    };

    const renderOptions = () => {
      if (sensVal) sensVal.textContent = `${opts.mouseSens.toFixed(1)}x`;
      if (fovVal) fovVal.textContent = `${opts.fov}°`;

      if (invertYToggle) {
        invertYToggle.textContent = opts.invertY ? '◀  Sim  ▶' : '◀  Não  ▶';
        invertYToggle.classList.toggle('is-on', opts.invertY);
      }
      if (soundToggle) {
        soundToggle.textContent = opts.sound ? '◀  Sim  ▶' : '◀  Não  ▶';
        soundToggle.classList.toggle('is-on', opts.sound);
      }
    };

    this.syncSoundToggle = (on: boolean) => {
      opts.sound = on;
      renderOptions();
    };

    renderOptions();

    $('sensDec')?.addEventListener('click', () => {
      opts.mouseSens = Math.max(SENS_MIN, Math.round((opts.mouseSens - 0.1) * 10) / 10);
      emitChange();
    });
    $('sensInc')?.addEventListener('click', () => {
      opts.mouseSens = Math.min(SENS_MAX, Math.round((opts.mouseSens + 0.1) * 10) / 10);
      emitChange();
    });
    $('fovDec')?.addEventListener('click', () => {
      opts.fov = Math.max(FOV_MIN, opts.fov - 2);
      emitChange();
    });
    $('fovInc')?.addEventListener('click', () => {
      opts.fov = Math.min(FOV_MAX, opts.fov + 2);
      emitChange();
    });

    invertYToggle?.addEventListener('click', () => {
      opts.invertY = !opts.invertY;
      emitChange();
    });
    soundToggle?.addEventListener('click', () => {
      opts.sound = !opts.sound;
      emitChange();
    });

    nameInput?.addEventListener('input', () => {
      opts.name = nameInput.value.trim().slice(0, 16) || 'Herói';
      onOptionsChange({ ...opts });
    });

    const copyHandler = () => {
      this.onUiSound?.();
      this.copyLinkToClipboard();
    };
    $('menuCopyLink')?.addEventListener('click', copyHandler);
    $('copyLink')?.addEventListener('click', copyHandler);

    $('menuNewRoom')?.addEventListener('click', () => {
      this.onUiSound?.();
      const newRoom = 'room-' + Math.random().toString(36).slice(2, 6);
      location.hash = '#' + newRoom;
      location.reload();
    });

    const resumeHandler = () => {
      opts.name = nameInput?.value.trim().slice(0, 16) || 'Herói';
      this.onUiSound?.();
      onPlay({ ...opts });
      this.hideMenu();
    };
    $('btnPlay')?.addEventListener('click', resumeHandler);
    $('btnResume')?.addEventListener('click', resumeHandler);

    $('btnRestart')?.addEventListener('click', () => {
      this.onUiSound?.();
      onRestartMatch?.();
      this.hideMenu();
    });

    $('menuBtn')?.addEventListener('click', () => {
      this.onUiSound?.();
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
      btn.classList.toggle('is-muted', isMuted);
      btn.title = isMuted ? 'Ativar Efeitos Sonoros' : 'Silenciar Efeitos Sonoros';
      this.syncSoundToggle?.(!isMuted);
    });
  }

  setMuted(isMuted: boolean): void {
    const btn = $('muteBtn');
    if (btn) {
      btn.classList.toggle('is-muted', isMuted);
      btn.title = isMuted ? 'Ativar Efeitos Sonoros' : 'Silenciar Efeitos Sonoros';
    }
    this.syncSoundToggle?.(!isMuted);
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
    this.lastStats = s;
    const pct = (v: number, max: number) => `${Math.max(0, Math.min(100, (v / max) * 100))}%`;
    $('cartBar').style.width = pct(s.cartHp, CART_MAX_HP);
    $('cartTxt').textContent = `${Math.ceil(s.cartHp)}%`;
    $('weaponBar').style.width = pct(s.weaponDur, WEAPON_MAX_DURABILITY);
    $('weaponTxt').textContent = s.weaponDur > 0 ? `${s.weaponDur}` : '!';
    const med = document.getElementById('weaponMedallion');
    if (med) {
      med.classList.toggle('low', s.weaponDur > 0 && s.weaponDur <= 5);
      med.classList.toggle('broken', s.weaponDur <= 0);
    }
    $('selfBar').style.width = pct(s.selfHp, 100);
    const selfTxt = document.getElementById('selfTxt');
    if (selfTxt) selfTxt.textContent = `${Math.max(0, Math.ceil(s.selfHp))}`;
    $('metal').textContent = String(s.metal);
    $('rack').textContent = String(s.rack);

    // Infinite mode: visual progression loops every 500m segment, text shows total meters
    const currentSegmentProgress = (s.cartZ % 500) / 500;
    const progressPct = `${Math.round(currentSegmentProgress * 100)}%`;
    $('distBar').style.width = progressPct;
    const distMarker = document.getElementById('distMarker');
    if (distMarker) distMarker.style.left = progressPct;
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
      const row = document.getElementById('cartRow');
      if (row) {
        row.classList.remove('hurt-shake');
        void row.offsetWidth;
        row.classList.add('hurt-shake');
      }
    }
    this.lastCartHp = s.cartHp;
    if (this.isMenuOpen) this.renderPauseStats();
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

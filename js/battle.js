/* ============================================================
   Math Battle — боевая сцена
   ============================================================ */

(function () {
  "use strict";

  const WORLD = { minX: -10, maxX: 10, minY: -6.5, maxY: 6.5 };
  const BODY_R = 0.46;
  const MATCH_TIME = 60;
  const START = {
    player: { x: -5.4, y: -1.6 },
    enemy: { x: 5.4, y: 1.6 },
  };
  const MONO = 'Consolas, "Cascadia Mono", "Courier New", monospace';
  const DISPLAY = '"Palatino Linotype", "Book Antiqua", Georgia, serif';
  const UI = '"Segoe UI", "Helvetica Neue", Arial, sans-serif';

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function distance(a, b) {
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  function normalize(x, y) {
    const l = Math.hypot(x, y);
    return l > 0.0001 ? { x: x / l, y: y / l } : { x: 1, y: 0 };
  }

  function pointSegmentDistance(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len2 = dx * dx + dy * dy;
    let t = len2 ? ((px - x1) * dx + (py - y1) * dy) / len2 : 0;
    t = clamp(t, 0, 1);
    return Math.hypot(px - (x1 + dx * t), py - (y1 + dy * t));
  }

  /* ------------------------------------------------------------
     Мини-синтезатор
     ------------------------------------------------------------ */

  class SoundFX {
    constructor() {
      this.ctx = null;
      this.enabled = true;
    }

    unlock() {
      if (!this.enabled) return;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!this.ctx) this.ctx = new AC();
      if (this.ctx.state === "suspended") this.ctx.resume();
    }

    tone(freq, to, dur, type, gain, delay) {
      if (!this.enabled || !this.ctx) return;
      const start = this.ctx.currentTime + (delay || 0);
      const osc = this.ctx.createOscillator();
      const amp = this.ctx.createGain();
      osc.type = type || "sine";
      osc.frequency.setValueAtTime(freq, start);
      osc.frequency.exponentialRampToValueAtTime(Math.max(28, to || freq), start + dur);
      amp.gain.setValueAtTime(0.0001, start);
      amp.gain.exponentialRampToValueAtTime(gain || 0.04, start + 0.012);
      amp.gain.exponentialRampToValueAtTime(0.0001, start + dur);
      osc.connect(amp).connect(this.ctx.destination);
      osc.start(start);
      osc.stop(start + dur + 0.03);
    }

    count() { this.tone(520, 520, 0.08, "sine", 0.025); }
    fight() { this.tone(280, 820, 0.32, "triangle", 0.05); }
    ability() { this.tone(660, 240, 0.18, "triangle", 0.045); }
    hit() { this.tone(170, 58, 0.16, "square", 0.03); }
    win() {
      this.tone(392, 392, 0.2, "sine", 0.045, 0);
      this.tone(494, 494, 0.2, "sine", 0.045, 0.12);
      this.tone(660, 660, 0.3, "sine", 0.05, 0.24);
    }
    lose() {
      this.tone(240, 220, 0.26, "triangle", 0.045, 0);
      this.tone(170, 120, 0.4, "triangle", 0.045, 0.16);
    }
  }

  /* ------------------------------------------------------------
     Battle
     ------------------------------------------------------------ */

  class Battle {
    constructor(options) {
      this.canvas = options.canvas;
      this.ctx = this.canvas.getContext("2d");
      this.playerChar = options.playerChar;
      this.enemyChar = options.enemyChar;
      this.els = options.els;
      this.onExit = options.onExit;
      this.sound = new SoundFX();

      this.netRole = options.netRole || null;
      this.netCallbacks = options.netCallbacks || null;
      this.remoteInput = { left: false, right: false, up: false, down: false };
      this.remoteAbilityQueued = false;
      this.netSnapshotAccum = 0;
      this.netInputAccum = 0;
      this.netEndShown = false;

      this.keys = new Set();
      this.running = false;
      this.state = "idle";
      this.last = 0;
      this.raf = 0;
      this.scale = 40;
      this.ox = 0;
      this.oy = 0;
      this.w = 0;
      this.h = 0;

      this.onKeyDown = this.onKeyDown.bind(this);
      this.onKeyUp = this.onKeyUp.bind(this);
      this.onBlur = this.onBlur.bind(this);
      this.tick = this.tick.bind(this);
      this.resize = this.resize.bind(this);

      this.ro = new ResizeObserver(this.resize);
      this.ro.observe(this.canvas.parentElement);

      this.els.abilityBtn.onclick = () => {
        this.sound.unlock();
        if (this.netRole === "guest") this.sendNetAbility();
        else this.useAbility(this.player);
      };
      this.els.rematchBtn.onclick = () => this.rematch();
      this.els.changeBtn.onclick = () => this.onExit();
    }

    /* ---------- жизненный цикл ---------- */

    start() {
      if (this.running) return;
      this.reset();
      this.running = true;
      this.endDelay = 0;
      this.overlayShown = false;
      this.netEndShown = false;
      this.netSnapshotAccum = 0;
      this.netInputAccum = 0;
      this.els.endOverlay.hidden = true;
      this.els.abilityBtn.classList.remove("is-cooling");
      this.els.rematchBtn.hidden = !!this.netRole;
      this.els.changeBtn.textContent = this.netRole ? "В лобби" : "Сменить бойца";

      if (this.netRole === "guest") {
        this.state = "netwait";
        this.countdown = 0;
        this.banner = 0;
        this.lastCount = 0;
        this.els.countdown.hidden = true;
        this.els.countdown.classList.remove("is-fight");
      } else {
        this.state = "countdown";
        this.countdown = 3;
        this.lastCount = 4;
        this.banner = 0;
        this.els.countdown.hidden = false;
        this.els.countdown.classList.remove("is-fight");
        this.els.countdown.textContent = "3";
      }

      this.sound.unlock();

      window.addEventListener("keydown", this.onKeyDown);
      window.addEventListener("keyup", this.onKeyUp);
      window.addEventListener("blur", this.onBlur);

      this.resize();
      this.updateHud();
      this.last = performance.now();
      this.raf = requestAnimationFrame(this.tick);
    }

    stop() {
      this.running = false;
      cancelAnimationFrame(this.raf);
      window.removeEventListener("keydown", this.onKeyDown);
      window.removeEventListener("keyup", this.onKeyUp);
      window.removeEventListener("blur", this.onBlur);
      this.ro.disconnect();
      this.keys.clear();
      if (this.sound.ctx) this.sound.ctx.suspend();
    }

    rematch() {
      this.reset();
      this.els.endOverlay.hidden = true;
      this.els.countdown.hidden = false;
      this.els.countdown.classList.remove("is-fight");
      this.els.countdown.textContent = "3";
      this.state = "countdown";
      this.countdown = 3;
      this.lastCount = 4;
      this.banner = 0;
      this.endDelay = 0;
      this.overlayShown = false;
      this.keys.clear();
      this.last = performance.now();
      this.updateHud();
    }

    reset() {
      this.player = this.makeFighter(this.playerChar, START.player, true);
      this.enemy = this.makeFighter(this.enemyChar, START.enemy, false);
      this.projectiles = [];
      this.pulses = [];
      this.beams = [];
      this.particles = [];
      this.numbers = [];
      this.shake = 0;
      this.timeLeft = MATCH_TIME;
      this.damageDealt = 0;
      this.aiTimer = 0;
      this.aiStrafe = 1;
      this.endReason = "damage";

      const p = this.playerChar;
      const e = this.enemyChar;
      this.els.playerCard.style.setProperty("--c", p.color);
      this.els.playerCard.style.setProperty("--soft", p.soft);
      this.els.enemyCard.style.setProperty("--c", e.color);
      this.els.enemyCard.style.setProperty("--soft", e.soft);
      this.els.playerBadge.textContent = p.symbol;
      this.els.playerName.textContent = p.name;
      this.els.enemyBadge.textContent = e.symbol;
      this.els.enemyName.textContent = e.name;
      this.els.abilityBtn.style.setProperty("--c", p.color);
      this.els.abilityName.textContent = p.ability.name;
      this.els.abilityDesc.textContent = p.ability.desc;
      this.els.matchTimer.classList.remove("is-low");
    }

    makeFighter(char, pos, isPlayer) {
      return {
        char,
        isPlayer,
        x: pos.x,
        y: pos.y,
        hp: char.hp,
        maxHp: char.hp,
        cooldown: 0,
        hitFlash: 0,
        dash: null,
        netX: null,
        netY: null,
        facing: { x: isPlayer ? 1 : -1, y: 0 },
      };
    }

    /* ---------- размеры ---------- */

    resize() {
      if (!this.running) return;
      const rect = this.canvas.getBoundingClientRect();
      if (rect.width < 10 || rect.height < 10) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.w = rect.width;
      this.h = rect.height;
      this.canvas.width = Math.round(rect.width * dpr);
      this.canvas.height = Math.round(rect.height * dpr);
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      this.scale = Math.min(
        rect.width / (WORLD.maxX - WORLD.minX),
        rect.height / (WORLD.maxY - WORLD.minY)
      );
      this.ox = (rect.width - (WORLD.maxX - WORLD.minX) * this.scale) / 2;
      this.oy = (rect.height - (WORLD.maxY - WORLD.minY) * this.scale) / 2;
    }

    sx(x) { return this.ox + (x - WORLD.minX) * this.scale; }
    sy(y) { return this.oy + (WORLD.maxY - y) * this.scale; }

    /* ---------- ввод ---------- */

    onKeyDown(event) {
      if (!this.running) return;
      const handled = [
        "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight",
        "KeyW", "KeyA", "KeyS", "KeyD", "Space", "Escape",
      ];
      if (handled.indexOf(event.code) !== -1) event.preventDefault();

      if (event.code === "Escape") {
        this.onExit();
        return;
      }
      if (event.code === "Space") {
        if (!event.repeat) {
          if (this.netRole === "guest") this.sendNetAbility();
          else this.useAbility(this.player);
        }
        return;
      }
      this.keys.add(event.code);
    }

    onKeyUp(event) {
      this.keys.delete(event.code);
    }

    onBlur() {
      this.keys.clear();
    }

    /* ---------- цикл ---------- */

    tick(now) {
      if (!this.running) return;
      let dt = (now - this.last) / 1000;
      this.last = now;
      if (!isFinite(dt) || dt < 0) dt = 0;
      if (dt > 0.05) dt = 0.05;

      if (this.netRole === "guest") {
        this.updateNetGuest(dt);
        this.updateEffects(dt);
        this.draw();
        this.updateHud();
        this.raf = requestAnimationFrame(this.tick);
        return;
      }

      if (this.state === "countdown") this.updateCountdown(dt);
      else if (this.state === "fight") this.updateFight(dt);
      else if (this.state === "over") this.updateEnd(dt);

      this.updateEffects(dt);

      if (
        this.netRole === "host" &&
        this.netCallbacks &&
        this.netCallbacks.onSnapshot
      ) {
        this.netSnapshotAccum += dt;
        if (this.netSnapshotAccum >= 0.05) {
          this.netSnapshotAccum = 0;
          this.emitSnapshot();
        }
      }

      this.draw();
      this.updateHud();
      this.raf = requestAnimationFrame(this.tick);
    }

    updateCountdown(dt) {
      this.countdown -= dt;
      const num = Math.max(0, Math.ceil(this.countdown));
      if (num !== this.lastCount) {
        this.lastCount = num;
        if (num > 0) {
          this.els.countdown.textContent = String(num);
          this.popCountdown();
          this.sound.count();
        }
      }
      if (this.countdown <= 0) {
        this.state = "fight";
        this.banner = 0.9;
        this.els.countdown.textContent = "БОЙ!";
        this.els.countdown.classList.add("is-fight");
        this.popCountdown();
        this.sound.fight();
      }
    }

    popCountdown() {
      const el = this.els.countdown;
      el.classList.remove("pop");
      void el.offsetWidth;
      el.classList.add("pop");
    }

    updateFight(dt) {
      if (this.banner > 0) {
        this.banner -= dt;
        if (this.banner <= 0) this.els.countdown.hidden = true;
      }

      this.timeLeft = Math.max(0, this.timeLeft - dt);
      if (this.timeLeft <= 0) {
        this.finish(this.player.hp > this.enemy.hp, "time");
        return;
      }

      this.updatePlayer(dt);
      this.updateAI(dt);
      this.updateProjectiles(dt);
      this.updatePulses(dt);
      this.updateBeams(dt);
      this.separateFighters();
    }

    updateEnd(dt) {
      this.endDelay -= dt;
      if (this.endDelay <= 0 && !this.overlayShown) {
        this.overlayShown = true;
        this.showEndOverlay();
      }
    }

    updateRemoteEnemy(dt) {
      const e = this.enemy;
      e.cooldown = Math.max(0, e.cooldown - dt);

      if (e.dash) {
        this.updateDash(e, this.player, dt);
        return;
      }

      let dx = 0;
      let dy = 0;
      if (this.remoteInput.left) dx -= 1;
      if (this.remoteInput.right) dx += 1;
      if (this.remoteInput.up) dy += 1;
      if (this.remoteInput.down) dy -= 1;

      if (dx || dy) {
        const dir = normalize(dx, dy);
        e.facing.x = dir.x;
        e.facing.y = dir.y;
        e.x += dir.x * e.char.speed * dt;
        e.y += dir.y * e.char.speed * dt;
        this.clampFighter(e);
      }

      if (this.remoteAbilityQueued) {
        this.remoteAbilityQueued = false;
        this.useAbility(e);
      }
    }

    setRemoteInput(input) {
      if (!input) return;
      this.remoteInput.left = !!input.left;
      this.remoteInput.right = !!input.right;
      this.remoteInput.up = !!input.up;
      this.remoteInput.down = !!input.down;
    }

    queueRemoteAbility() {
      this.remoteAbilityQueued = true;
    }

    /* ---------- сетевой режим ---------- */

    sendNetInput() {
      if (this.netRole !== "guest" || !this.netCallbacks || !this.netCallbacks.onInput) return;
      this.netCallbacks.onInput({
        left: this.keys.has("ArrowLeft") || this.keys.has("KeyA"),
        right: this.keys.has("ArrowRight") || this.keys.has("KeyD"),
        up: this.keys.has("ArrowUp") || this.keys.has("KeyW"),
        down: this.keys.has("ArrowDown") || this.keys.has("KeyS"),
      });
    }

    sendNetAbility() {
      if (
        this.netRole !== "guest" ||
        !this.netCallbacks ||
        !this.netCallbacks.onAbility ||
        this.state !== "fight" ||
        !this.player ||
        this.player.cooldown > 0.05
      ) return;

      this.netCallbacks.onAbility();
      this.sound.ability();
      this.els.abilityBtn.classList.add("is-flash");
      setTimeout(() => this.els.abilityBtn.classList.remove("is-flash"), 300);
    }

    updateNetGuest(dt) {
      const smooth = Math.min(1, dt * 18);
      for (const fighter of [this.player, this.enemy]) {
        if (fighter.netX == null || fighter.netY == null) continue;
        fighter.x += (fighter.netX - fighter.x) * smooth;
        fighter.y += (fighter.netY - fighter.y) * smooth;
      }

      this.netInputAccum += dt;
      if (this.netInputAccum >= 0.05) {
        this.netInputAccum = 0;
        this.sendNetInput();
      }
    }

    emitSnapshot() {
      if (!this.netCallbacks || !this.netCallbacks.onSnapshot) return;
      try {
        this.netCallbacks.onSnapshot(this.buildSnapshot());
      } catch (error) {
        /* noop */
      }
    }

    buildSnapshot() {
      const fighter = (f) => ({
        char: f.char.id,
        x: +f.x.toFixed(3),
        y: +f.y.toFixed(3),
        hp: +f.hp.toFixed(1),
        maxHp: f.maxHp,
        cooldown: +f.cooldown.toFixed(2),
        facing: { x: f.facing.x, y: f.facing.y },
        hitFlash: +f.hitFlash.toFixed(2),
      });

      return {
        phase: this.state,
        countdown: this.countdown,
        banner: this.banner,
        timeLeft: +this.timeLeft.toFixed(2),
        host: fighter(this.player),
        guest: fighter(this.enemy),
        projectiles: this.projectiles.map((p) => ({
          x: +p.x.toFixed(3),
          y: +p.y.toFixed(3),
          r: p.r,
          color: p.color,
          soft: p.soft,
          symbol: p.symbol,
          glyph: p.glyph,
          owner: p.owner === this.player ? "host" : "guest",
          trail: p.trail.map((point) => ({
            x: +point.x.toFixed(2),
            y: +point.y.toFixed(2),
          })),
          wave: !!p.wave,
          t: p.t || 0,
          ox: p.ox,
          oy: p.oy,
          dx: p.dx,
          dy: p.dy,
          speed: p.speed,
          amp: p.amp,
          freq: p.freq,
        })),
        pulses: this.pulses.map((p) => ({
          x: +p.x.toFixed(2),
          y: +p.y.toFixed(2),
          radius: +p.radius.toFixed(2),
          color: p.color,
          strong: !!p.strong,
          t: p.t,
          owner: p.owner === this.player ? "host" : "guest",
        })),
        beams: this.beams.map((b) => ({
          x1: +b.x1.toFixed(2),
          y1: +b.y1.toFixed(2),
          x2: +b.x2.toFixed(2),
          y2: +b.y2.toFixed(2),
          t: b.t,
          life: b.life,
          delay: b.delay,
          color: b.color,
          owner: b.owner === this.player ? "host" : "guest",
        })),
        numbers: this.numbers.map((n) => ({
          x: +n.x.toFixed(2),
          y: +n.y.toFixed(2),
          text: n.text,
          t: n.t,
          life: n.life,
          color: n.color,
        })),
        winner: this.state === "over" ? (this.playerWon ? "host" : "guest") : null,
        endReason: this.endReason,
        elapsed: +(MATCH_TIME - this.timeLeft).toFixed(1),
      };
    }

    applySnapshot(snap) {
      if (this.netRole !== "guest" || !snap) return;
      this.lastSnapshotAt = performance.now();

      this.applyGuestFighter(this.player, snap.guest);
      this.applyGuestFighter(this.enemy, snap.host);

      this.projectiles = (snap.projectiles || []).map((p) => ({
        ...p,
        owner: p.owner === "guest" ? this.player : this.enemy,
        trail: p.trail || [],
      }));
      this.pulses = (snap.pulses || []).map((p) => ({
        ...p,
        owner: p.owner === "guest" ? this.player : this.enemy,
      }));
      this.beams = (snap.beams || []).map((b) => ({
        ...b,
        owner: b.owner === "guest" ? this.player : this.enemy,
      }));
      this.numbers = (snap.numbers || []).map((n) => ({ ...n }));

      if (typeof snap.timeLeft === "number") this.timeLeft = snap.timeLeft;
      this.state = snap.phase || this.state;

      this.updateNetOverlay(snap);
    }

    applyGuestFighter(fighter, data) {
      if (!fighter || !data) return;
      const prevHp = fighter.hp;
      fighter.hp = data.hp;
      fighter.maxHp = data.maxHp;
      fighter.cooldown = data.cooldown;
      if (data.facing) fighter.facing = { x: data.facing.x, y: data.facing.y };

      if (fighter.netX == null) {
        fighter.x = data.x;
        fighter.y = data.y;
      }
      fighter.netX = data.x;
      fighter.netY = data.y;

      if (data.hitFlash > 0) fighter.hitFlash = Math.max(fighter.hitFlash, 0.15);

      if (data.hp < prevHp) {
        this.burst(fighter.x, fighter.y, fighter.char.color, 10, 1.1);
        this.shake = Math.min(9, this.shake + 5);
        this.sound.hit();
      }
    }

    updateNetOverlay(snap) {
      const countdown = this.els.countdown;

      if (snap.phase === "countdown") {
        countdown.hidden = false;
        countdown.classList.remove("is-fight");
        const value = String(Math.max(1, Math.ceil(snap.countdown || 1)));
        if (countdown.textContent !== value) {
          countdown.textContent = value;
          this.popCountdown();
        }
      } else if (snap.phase === "fight" && snap.banner > 0) {
        countdown.hidden = false;
        countdown.classList.add("is-fight");
        if (countdown.textContent !== "БОЙ!") {
          countdown.textContent = "БОЙ!";
          this.popCountdown();
        }
      } else {
        countdown.hidden = true;
      }

      if (snap.phase === "over") this.showNetEnd(snap);
      else if (!this.netEndShown) this.els.endOverlay.hidden = true;
    }

    showNetEnd(snap) {
      if (this.netEndShown) return;
      this.netEndShown = true;
      const won = snap.winner === "guest";

      this.els.countdown.hidden = true;
      this.els.endOverlay.hidden = false;
      this.els.endKicker.textContent = snap.endReason === "time" ? "время вышло" : "матч завершён";
      this.els.endTitle.textContent = won ? "Победа" : "Поражение";
      this.els.endTitle.dataset.result = won ? "win" : "lose";
      this.els.endSub.textContent =
        "Соперник: " + this.enemyChar.name +
        " · " + Number(snap.elapsed || 0).toFixed(1) + " с";

      if (won) this.sound.win();
      else this.sound.lose();
    }

    /* ---------- игрок ---------- */

    updatePlayer(dt) {
      const p = this.player;
      p.cooldown = Math.max(0, p.cooldown - dt);

      if (p.dash) {
        this.updateDash(p, this.enemy, dt);
        return;
      }

      let dx = 0;
      let dy = 0;
      if (this.keys.has("ArrowLeft") || this.keys.has("KeyA")) dx -= 1;
      if (this.keys.has("ArrowRight") || this.keys.has("KeyD")) dx += 1;
      if (this.keys.has("ArrowUp") || this.keys.has("KeyW")) dy += 1;
      if (this.keys.has("ArrowDown") || this.keys.has("KeyS")) dy -= 1;

      if (dx || dy) {
        const dir = normalize(dx, dy);
        p.facing.x = dir.x;
        p.facing.y = dir.y;
        p.x += dir.x * p.char.speed * dt;
        p.y += dir.y * p.char.speed * dt;
        this.clampFighter(p);
      }
    }

    /* ---------- ИИ ---------- */

    updateAI(dt) {
      if (this.netRole === "host") {
        this.updateRemoteEnemy(dt);
        return;
      }

      const e = this.enemy;
      const p = this.player;
      e.cooldown = Math.max(0, e.cooldown - dt);

      const dir = normalize(p.x - e.x, p.y - e.y);
      e.facing.x = dir.x;
      e.facing.y = dir.y;

      if (e.dash) {
        this.updateDash(e, p, dt);
        return;
      }

      this.aiTimer -= dt;
      if (this.aiTimer <= 0) {
        this.aiStrafe = Math.random() < 0.5 ? -1 : 1;
        this.aiTimer = 1.1 + Math.random() * 1.6;
      }

      const d = Math.max(0.001, distance(e, p));
      const preferred = {
        sqrt2: 1.9,
        pi: 4.6,
        fib: 2.2,
        sin: 6.2,
        cos: 3.4,
        binom: 4.0,
        rooti: 3.2,
        prob: 5.6,
        vector: 4.8,
        infinity: 2.2,
      }[e.char.id] || 3;
      let mx = 0;
      let my = 0;

      if (d > preferred + 0.55) {
        mx += dir.x;
        my += dir.y;
      } else if (d < preferred - 0.7) {
        mx -= dir.x;
        my -= dir.y;
      }
      mx += -dir.y * this.aiStrafe * 0.8;
      my += dir.x * this.aiStrafe * 0.8;

      if (e.x < WORLD.minX + 1) mx += 0.8;
      if (e.x > WORLD.maxX - 1) mx -= 0.8;
      if (e.y < WORLD.minY + 1) my += 0.8;
      if (e.y > WORLD.maxY - 1) my -= 0.8;

      if (mx || my) {
        const move = normalize(mx, my);
        const sp = e.char.speed * 0.84;
        e.x += move.x * sp * dt;
        e.y += move.y * sp * dt;
        this.clampFighter(e);
      }

      if (e.cooldown <= 0) {
        let intent = false;
        if (e.char.id === "sqrt2") intent = d < 4.1;
        else if (e.char.id === "pi") intent = d < 8.4;
        else if (e.char.id === "fib") intent = d < 4.4;
        else if (e.char.id === "sin") intent = d < 8.4;
        else if (e.char.id === "cos") intent = d < 3.6;
        else if (e.char.id === "binom") intent = d < 7.4;
        else if (e.char.id === "rooti") intent = d < 6.5;
        else if (e.char.id === "prob") intent = d < 8.2;
        else if (e.char.id === "vector") intent = d < 8.2;
        else if (e.char.id === "infinity") intent = d < 8.5;

        if (intent && Math.random() < dt * 2.2) this.useAbility(e);
      }
    }

    /* ---------- способности ---------- */

    useAbility(fighter) {
      if (!this.running || this.state !== "fight" || !fighter) return;
      if (fighter.cooldown > 0 || fighter.dash) return;

      const char = fighter.char;
      fighter.cooldown = char.cooldown;
      const color = char.color;

      if (char.id === "sqrt2") {
        fighter.dash = {
          t: 0,
          dur: 0.16,
          dir: { x: fighter.facing.x, y: fighter.facing.y },
          hit: false,
        };
        this.burst(fighter.x, fighter.y, color, 10, 1.1);
      } else if (char.id === "pi") {
        const dir = fighter.facing;
        this.projectiles.push({
          x: fighter.x + dir.x * 0.78,
          y: fighter.y + dir.y * 0.78,
          vx: dir.x * 12,
          vy: dir.y * 12,
          life: 1.25,
          owner: fighter,
          color,
          soft: char.soft,
          symbol: char.symbol,
          dmg: 12,
          r: 0.3,
          trail: [],
        });
        this.burst(fighter.x + dir.x * 0.6, fighter.y + dir.y * 0.6, color, 6, 0.8);
      } else if (char.id === "fib") {
        this.pulses.push({
          x: fighter.x,
          y: fighter.y,
          radius: 0.35,
          max: 5.8,
          speed: 10.5,
          owner: fighter,
          color,
          soft: char.soft,
          dmg: 16,
          hit: false,
          t: 0,
        });
        this.burst(fighter.x, fighter.y, color, 14, 1.2);
      } else if (char.id === "sin") {
        const dir = fighter.facing;
        const ox = fighter.x + dir.x * 0.72;
        const oy = fighter.y + dir.y * 0.72;
        this.projectiles.push({
          x: ox,
          y: oy,
          ox,
          oy,
          dx: dir.x,
          dy: dir.y,
          speed: 9.5,
          t: 0,
          amp: 0.55,
          freq: 9.5,
          wave: true,
          vx: 0,
          vy: 0,
          life: 1.55,
          owner: fighter,
          color,
          soft: char.soft,
          symbol: "∿",
          glyph: "∿",
          dmg: 11,
          r: 0.27,
          trail: [],
        });
        this.burst(ox, oy, color, 7, 0.8);
      } else if (char.id === "cos") {
        const dir = fighter.facing;
        const oldX = fighter.x;
        const oldY = fighter.y;
        fighter.x -= dir.x * 3.2;
        fighter.y -= dir.y * 3.2;
        this.clampFighter(fighter);
        this.pulses.push({
          x: oldX,
          y: oldY,
          radius: 0.35,
          max: 2.5,
          speed: 14,
          owner: fighter,
          color,
          soft: char.soft,
          dmg: 8,
          hit: false,
          t: 0,
        });
        this.burst(oldX, oldY, color, 12, 1);
        this.burst(fighter.x, fighter.y, color, 8, 0.7);
      } else if (char.id === "binom") {
        const base = Math.atan2(fighter.facing.y, fighter.facing.x);
        for (let i = -1; i <= 1; i++) {
          const angle = base + i * 0.26;
          const dx = Math.cos(angle);
          const dy = Math.sin(angle);
          this.projectiles.push({
            x: fighter.x + dx * 0.7,
            y: fighter.y + dy * 0.7,
            vx: dx * 13,
            vy: dy * 13,
            life: 0.95,
            owner: fighter,
            color,
            soft: char.soft,
            symbol: "C",
            glyph: "C",
            dmg: 7,
            r: 0.22,
            trail: [],
          });
        }
        this.burst(fighter.x, fighter.y, color, 8, 0.8);
      } else if (char.id === "rooti") {
        const target = fighter === this.player ? this.enemy : this.player;
        const vx = fighter.x - target.x;
        const vy = fighter.y - target.y;
        const options = [
          { x: target.x - vy, y: target.y + vx },
          { x: target.x + vy, y: target.y - vx },
        ];
        let best = null;
        let bestScore = -Infinity;
        for (const option of options) {
          const cx = clamp(option.x, WORLD.minX + BODY_R * 2, WORLD.maxX - BODY_R * 2);
          const cy = clamp(option.y, WORLD.minY + BODY_R * 2, WORLD.maxY - BODY_R * 2);
          const penalty = Math.hypot(option.x - cx, option.y - cy);
          const edge = Math.min(
            cx - WORLD.minX,
            WORLD.maxX - cx,
            cy - WORLD.minY,
            WORLD.maxY - cy
          );
          const score = edge - penalty * 4;
          if (score > bestScore) {
            bestScore = score;
            best = { x: cx, y: cy };
          }
        }
        const fromX = fighter.x;
        const fromY = fighter.y;
        fighter.x = best.x;
        fighter.y = best.y;
        fighter.facing = normalize(target.x - fighter.x, target.y - fighter.y);
        for (let i = 0; i <= 6; i++) {
          const k = i / 6;
          this.burst(
            fromX + (fighter.x - fromX) * k,
            fromY + (fighter.y - fromY) * k,
            color,
            3,
            0.5
          );
        }
        this.damage(target, 10, fighter);
      } else if (char.id === "prob") {
        const dir = fighter.facing;
        this.projectiles.push({
          x: fighter.x + dir.x * 0.78,
          y: fighter.y + dir.y * 0.78,
          vx: dir.x * 11.5,
          vy: dir.y * 11.5,
          life: 1.2,
          owner: fighter,
          color,
          soft: char.soft,
          symbol: "P",
          glyph: "P",
          dmg: 0,
          random: true,
          r: 0.32,
          trail: [],
        });
        this.burst(fighter.x + dir.x * 0.6, fighter.y + dir.y * 0.6, color, 8, 0.9);
      } else if (char.id === "vector") {
        let angle = Math.atan2(fighter.facing.y, fighter.facing.x);
        if (!fighter.isPlayer) angle += (Math.random() - 0.5) * 0.13;
        const dx = Math.cos(angle);
        const dy = Math.sin(angle);
        const length = Math.min(9, this.rayLength(fighter.x, fighter.y, dx, dy));
        this.beams.push({
          x1: fighter.x,
          y1: fighter.y,
          x2: fighter.x + dx * length,
          y2: fighter.y + dy * length,
          t: 0,
          life: 0.55,
          delay: 0.22,
          owner: fighter,
          color,
          dmg: 15,
          hit: false,
        });
        this.burst(fighter.x + dx * 0.6, fighter.y + dy * 0.6, color, 8, 0.9);
      } else if (char.id === "infinity") {
        const target = fighter === this.player ? this.enemy : this.player;
        const d = distance(fighter, target);
        if (d > 2.2) {
          const ux = (target.x - fighter.x) / d;
          const uy = (target.y - fighter.y) / d;
          target.x = fighter.x + ux * 2.2;
          target.y = fighter.y + uy * 2.2;
          this.clampFighter(target);
          this.burst(target.x, target.y, color, 16, 1.3);
          this.burst(
            (target.x + fighter.x) / 2,
            (target.y + fighter.y) / 2,
            color,
            10,
            1
          );
        }
        this.pulses.push({
          x: fighter.x,
          y: fighter.y,
          radius: 0.4,
          max: 9.8,
          speed: 17,
          owner: fighter,
          color,
          soft: char.soft,
          dmg: 24,
          hit: false,
          t: 0,
          strong: true,
        });
        this.burst(fighter.x, fighter.y, color, 22, 1.6);
        this.shake = Math.max(this.shake, 9);
      }

      this.sound.ability();
      this.els.abilityBtn.classList.add("is-flash");
      setTimeout(() => this.els.abilityBtn.classList.remove("is-flash"), 300);
    }

    updateDash(fighter, target, dt) {
      const dash = fighter.dash;
      dash.t += dt;
      fighter.x += dash.dir.x * 24 * dt;
      fighter.y += dash.dir.y * 24 * dt;
      this.clampFighter(fighter);

      if (Math.random() < 0.9) {
        this.particles.push({
          x: fighter.x - dash.dir.x * 0.3,
          y: fighter.y - dash.dir.y * 0.3,
          vx: (Math.random() - 0.5) * 1.2,
          vy: (Math.random() - 0.5) * 1.2,
          t: 0,
          life: 0.3,
          size: 0.07 + Math.random() * 0.06,
          color: fighter.char.color,
        });
      }

      if (!dash.hit && distance(fighter, target) < BODY_R * 2 + 0.3) {
        dash.hit = true;
        this.damage(target, 14, fighter);
      }
      if (dash.t >= dash.dur) fighter.dash = null;
    }

    /* ---------- снаряды и эффекты ---------- */

    updateProjectiles(dt) {
      for (let i = this.projectiles.length - 1; i >= 0; i--) {
        const shot = this.projectiles[i];
        shot.life -= dt;

        if (shot.wave) {
          shot.t += dt;
          const swing = Math.sin(shot.t * shot.freq) * shot.amp;
          shot.x = shot.ox + shot.dx * shot.speed * shot.t - shot.dy * swing;
          shot.y = shot.oy + shot.dy * shot.speed * shot.t + shot.dx * swing;
        } else {
          shot.x += shot.vx * dt;
          shot.y += shot.vy * dt;
        }

        shot.trail.unshift({ x: shot.x, y: shot.y });
        const trailLimit = shot.wave ? 26 : 8;
        if (shot.trail.length > trailLimit) shot.trail.pop();

        const target = shot.owner === this.player ? this.enemy : this.player;
        if (this.state === "fight" && distance(shot, target) < shot.r + BODY_R) {
          const amount = shot.random ? 4 + Math.floor(Math.random() * 21) : shot.dmg;
          this.damage(target, amount, shot.owner);
          this.burst(shot.x, shot.y, shot.color, 10, 1);
          this.projectiles.splice(i, 1);
          continue;
        }

        if (
          shot.life <= 0 ||
          shot.x < WORLD.minX - 1 || shot.x > WORLD.maxX + 1 ||
          shot.y < WORLD.minY - 1 || shot.y > WORLD.maxY + 1
        ) {
          this.projectiles.splice(i, 1);
        }
      }
    }

    updatePulses(dt) {
      for (let i = this.pulses.length - 1; i >= 0; i--) {
        const pulse = this.pulses[i];
        pulse.t += dt;
        pulse.radius += pulse.speed * dt;
        const target = pulse.owner === this.player ? this.enemy : this.player;
        const d = distance(pulse, target);

        if (
          this.state === "fight" &&
          !pulse.hit &&
          Math.abs(d - pulse.radius) < 0.65 + BODY_R * 0.4
        ) {
          pulse.hit = true;
          this.damage(target, pulse.dmg, pulse.owner);
        }

        if (pulse.radius >= pulse.max) this.pulses.splice(i, 1);
      }
    }

    updateBeams(dt) {
      for (let i = this.beams.length - 1; i >= 0; i--) {
        const beam = this.beams[i];
        beam.t += dt;

        if (!beam.hit && beam.t >= beam.delay) {
          beam.hit = true;
          const target = beam.owner === this.player ? this.enemy : this.player;
          if (
            this.state === "fight" &&
            pointSegmentDistance(target.x, target.y, beam.x1, beam.y1, beam.x2, beam.y2) <
              BODY_R + 0.22
          ) {
            this.damage(target, beam.dmg, beam.owner);
          }
        }

        if (beam.t >= beam.life) this.beams.splice(i, 1);
      }
    }

    rayLength(x, y, dx, dy) {
      let length = 20;
      if (dx > 0) length = Math.min(length, (WORLD.maxX - 0.04 - x) / dx);
      else if (dx < 0) length = Math.min(length, (WORLD.minX + 0.04 - x) / dx);
      if (dy > 0) length = Math.min(length, (WORLD.maxY - 0.04 - y) / dy);
      else if (dy < 0) length = Math.min(length, (WORLD.minY + 0.04 - y) / dy);
      return Math.max(0, length);
    }

    separateFighters() {
      const a = this.player;
      const b = this.enemy;
      const d = distance(a, b);
      const min = BODY_R * 2;
      if (d > 0.0001 && d < min) {
        const push = (min - d) / 2;
        const ux = (a.x - b.x) / d;
        const uy = (a.y - b.y) / d;
        a.x += ux * push;
        a.y += uy * push;
        b.x -= ux * push;
        b.y -= uy * push;
        this.clampFighter(a);
        this.clampFighter(b);
      }
    }

    clampFighter(fighter) {
      fighter.x = clamp(fighter.x, WORLD.minX + BODY_R, WORLD.maxX - BODY_R);
      fighter.y = clamp(fighter.y, WORLD.minY + BODY_R, WORLD.maxY - BODY_R);
    }

    damage(target, amount, source) {
      if (this.state !== "fight") return;
      target.hp = Math.max(0, target.hp - amount);
      target.hitFlash = 0.18;
      this.numbers.push({
        x: target.x + (Math.random() - 0.5) * 0.4,
        y: target.y + 0.55,
        text: "−" + amount,
        t: 0,
        life: 0.95,
        color: target.char.color,
      });
      this.burst(target.x, target.y, target.char.color, 12, 1.25);
      this.shake = Math.min(11, this.shake + 5.5);
      this.sound.hit();

      if (source === this.player) this.damageDealt += amount;
      if (target.hp <= 0) this.finish(target !== this.player, "damage");
    }

    updateEffects(dt) {
      this.shake = Math.max(0, this.shake - dt * 34);
      for (const f of [this.player, this.enemy]) {
        if (f && f.hitFlash > 0) f.hitFlash = Math.max(0, f.hitFlash - dt);
      }
      for (let i = this.particles.length - 1; i >= 0; i--) {
        const p = this.particles[i];
        p.t += dt;
        if (p.t >= p.life) {
          this.particles.splice(i, 1);
          continue;
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vx *= 0.965;
        p.vy *= 0.965;
      }
      for (let i = this.numbers.length - 1; i >= 0; i--) {
        const n = this.numbers[i];
        n.t += dt;
        if (n.t >= n.life) this.numbers.splice(i, 1);
      }
    }

    burst(x, y, color, count, power) {
      const n = count || 10;
      for (let i = 0; i < n; i++) {
        const angle = Math.random() * Math.PI * 2;
        const speed = (0.9 + Math.random() * 2.8) * (power || 1);
        const offset = 0.08 + Math.random() * 0.35;
        this.particles.push({
          x: x + Math.cos(angle) * offset,
          y: y + Math.sin(angle) * offset,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          t: 0,
          life: 0.35 + Math.random() * 0.45,
          size: 0.045 + Math.random() * 0.075,
          color,
        });
      }
    }

    finish(playerWon, reason) {
      if (this.state === "over") return;
      this.state = "over";
      this.endReason = reason || "damage";
      this.playerWon = !!playerWon;
      this.endDelay = 0.45;
      this.els.countdown.hidden = true;
      this.keys.clear();
      if (playerWon) this.sound.win();
      else this.sound.lose();
    }

    showEndOverlay() {
      const won = this.playerWon;
      const elapsed = MATCH_TIME - this.timeLeft;
      this.els.endKicker.textContent =
        this.endReason === "time" ? "время вышло" : "матч завершён";
      this.els.endTitle.textContent = won ? "Победа" : "Поражение";
      this.els.endTitle.dataset.result = won ? "win" : "lose";
      this.els.endSub.textContent =
        "Соперник: " + this.enemyChar.name +
        " · " + elapsed.toFixed(1) + " с · нанесено " +
        Math.round(this.damageDealt) + " урона";
      this.els.endOverlay.hidden = false;
    }

    /* ---------- HUD ---------- */

    updateHud() {
      if (!this.player) return;
      const p = this.player;
      const e = this.enemy;
      const els = this.els;

      els.playerHp.style.width = (p.hp / p.maxHp) * 100 + "%";
      els.enemyHp.style.width = (e.hp / e.maxHp) * 100 + "%";
      els.playerHpText.textContent = Math.ceil(p.hp) + " / " + p.maxHp;
      els.enemyHpText.textContent = Math.ceil(e.hp) + " / " + e.maxHp;

      const seconds = Math.ceil(this.timeLeft);
      els.matchTimer.textContent = seconds < 10 ? "0" + seconds : String(seconds);
      els.matchTimer.classList.toggle("is-low", seconds <= 10);

      const cd = p.cooldown;
      const ready = 1 - cd / p.char.cooldown;
      els.abilityBtn.style.setProperty("--ready", String(clamp(ready, 0, 1)));
      if (cd > 0.05) {
        els.abilityBtn.classList.add("is-cooling");
        els.abilityCd.hidden = false;
        els.abilityCd.textContent = cd.toFixed(1);
      } else {
        els.abilityBtn.classList.remove("is-cooling");
        els.abilityCd.hidden = true;
      }
    }

    /* ---------- отрисовка ---------- */

    draw() {
      if (!this.w || !this.h) return;
      const ctx = this.ctx;
      ctx.clearRect(0, 0, this.w, this.h);
      ctx.fillStyle = "#f8f5ec";
      ctx.fillRect(0, 0, this.w, this.h);

      ctx.save();
      if (this.shake > 0.2) {
        ctx.translate(
          (Math.random() - 0.5) * this.shake,
          (Math.random() - 0.5) * this.shake
        );
      }

      this.drawPlane();
      this.drawBeams();
      this.drawPulses();
      this.drawProjectiles();
      this.drawParticles();
      this.drawFighter(this.enemy);
      this.drawFighter(this.player);
      this.drawNumbers();

      ctx.restore();
    }

    drawPlane() {
      const ctx = this.ctx;
      const s = this.scale;

      ctx.lineWidth = 1;
      for (let x = Math.ceil(WORLD.minX); x <= Math.floor(WORLD.maxX); x++) {
        if (x === 0) continue;
        const px = Math.round(this.sx(x)) + 0.5;
        ctx.strokeStyle = x % 5 === 0 ? "#d5cdb9" : "#e8e2d4";
        ctx.beginPath();
        ctx.moveTo(px, this.oy);
        ctx.lineTo(px, this.oy + (WORLD.maxY - WORLD.minY) * s);
        ctx.stroke();
      }
      for (let y = Math.ceil(WORLD.minY); y <= Math.floor(WORLD.maxY); y++) {
        if (y === 0) continue;
        const py = Math.round(this.sy(y)) + 0.5;
        ctx.strokeStyle = y % 5 === 0 ? "#d5cdb9" : "#e8e2d4";
        ctx.beginPath();
        ctx.moveTo(this.ox, py);
        ctx.lineTo(this.ox + (WORLD.maxX - WORLD.minX) * s, py);
        ctx.stroke();
      }

      const axisX = Math.round(this.sx(0)) + 0.5;
      const axisY = Math.round(this.sy(0)) + 0.5;
      const right = this.ox + (WORLD.maxX - WORLD.minX) * s;
      const top = this.oy;

      ctx.strokeStyle = "#a99f89";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(this.ox, axisY);
      ctx.lineTo(right, axisY);
      ctx.moveTo(axisX, this.oy + (WORLD.maxY - WORLD.minY) * s);
      ctx.lineTo(axisX, top);
      ctx.stroke();

      // стрелки осей
      ctx.fillStyle = "#a99f89";
      ctx.beginPath();
      ctx.moveTo(right, axisY);
      ctx.lineTo(right - 8, axisY - 4);
      ctx.lineTo(right - 8, axisY + 4);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(axisX, top);
      ctx.lineTo(axisX - 4, top + 8);
      ctx.lineTo(axisX + 4, top + 8);
      ctx.closePath();
      ctx.fill();

      // подписи осей
      ctx.fillStyle = "#a99f89";
      ctx.font = "italic 13px " + DISPLAY;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("x", right - 16, axisY - 13);
      ctx.fillText("y", axisX + 13, top + 12);

      if (s > 26) {
        const fs = clamp(s * 0.22, 8, 11);
        ctx.font = "500 " + fs + "px " + MONO;
        ctx.fillStyle = "#b0a691";
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        for (let x = -8; x <= 8; x += 4) {
          if (x === 0) continue;
          ctx.fillText(String(x), this.sx(x), axisY + 6);
        }
        ctx.textAlign = "right";
        ctx.textBaseline = "middle";
        for (let y = -4; y <= 4; y += 2) {
          if (y === 0) continue;
          ctx.fillText(String(y), axisX - 6, this.sy(y));
        }
        ctx.textAlign = "right";
        ctx.textBaseline = "top";
        ctx.fillText("0", axisX - 5, axisY + 5);
      }
    }

    drawBeams() {
      const ctx = this.ctx;
      for (const beam of this.beams) {
        const charging = beam.t < beam.delay;
        const fade = charging
          ? 1
          : Math.max(0, 1 - (beam.t - beam.delay) / (beam.life - beam.delay));
        const x1 = this.sx(beam.x1);
        const y1 = this.sy(beam.y1);
        const x2 = this.sx(beam.x2);
        const y2 = this.sy(beam.y2);

        ctx.save();
        ctx.strokeStyle = beam.color;
        if (charging) {
          ctx.globalAlpha = 0.5;
          ctx.lineWidth = 1.5;
          ctx.setLineDash([6, 7]);
          ctx.lineDashOffset = -beam.t * 70;
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.stroke();
          ctx.setLineDash([]);
        } else {
          ctx.globalAlpha = 0.14 * fade;
          ctx.lineWidth = 12;
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.stroke();
          ctx.globalAlpha = 0.9 * fade;
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.stroke();
          ctx.globalAlpha = 0.95 * fade;
          ctx.fillStyle = beam.color;
          ctx.beginPath();
          ctx.arc(x2, y2, 4.5, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    }

    drawPulses() {
      const ctx = this.ctx;
      for (const pulse of this.pulses) {
        const cx = this.sx(pulse.x);
        const cy = this.sy(pulse.y);
        const r = pulse.radius * this.scale;
        ctx.save();
        ctx.strokeStyle = pulse.color;
        ctx.globalAlpha = 0.9;
        ctx.lineWidth = 2;
        ctx.setLineDash([7, 7]);
        ctx.lineDashOffset = -pulse.t * 40;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 0.08;
        ctx.fillStyle = pulse.color;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fill();

        if (pulse.strong) {
          ctx.globalAlpha = 0.5;
          ctx.strokeStyle = "#c9a227";
          ctx.lineWidth = 1.5;
          ctx.setLineDash([3, 9]);
          ctx.beginPath();
          ctx.arc(cx, cy, r * 0.82, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
        }
        ctx.restore();
      }
    }

    drawProjectiles() {
      const ctx = this.ctx;
      for (const shot of this.projectiles) {
        const tail = shot.trail[shot.trail.length - 1];
        if (tail) {
          ctx.globalAlpha = 0.28;
          ctx.strokeStyle = shot.color;
          ctx.lineWidth = shot.r * this.scale * 1.1;
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(this.sx(tail.x), this.sy(tail.y));
          ctx.lineTo(this.sx(shot.x), this.sy(shot.y));
          ctx.stroke();
          ctx.lineCap = "butt";
        }
        for (let i = shot.trail.length - 1; i >= 0; i--) {
          const point = shot.trail[i];
          const a = 1 - i / shot.trail.length;
          ctx.globalAlpha = a * 0.35;
          ctx.fillStyle = shot.soft;
          ctx.beginPath();
          ctx.arc(this.sx(point.x), this.sy(point.y), shot.r * this.scale * 0.7, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;

        if (shot.wave && shot.trail.length > 2) {
          ctx.save();
          ctx.globalAlpha = 0.3;
          ctx.strokeStyle = shot.color;
          ctx.lineWidth = Math.max(1.5, shot.r * this.scale * 1.4);
          ctx.lineJoin = "round";
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(this.sx(shot.trail[shot.trail.length - 1].x), this.sy(shot.trail[shot.trail.length - 1].y));
          for (let i = shot.trail.length - 2; i >= 0; i--) {
            ctx.lineTo(this.sx(shot.trail[i].x), this.sy(shot.trail[i].y));
          }
          ctx.stroke();
          ctx.restore();
        }

        const x = this.sx(shot.x);
        const y = this.sy(shot.y);
        const r = shot.r * this.scale;
        ctx.fillStyle = shot.color;
        ctx.strokeStyle = "#fbf8f0";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = "#fbf8f0";
        ctx.font = "700 " + r * 1.05 + "px " + DISPLAY;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(shot.glyph || shot.symbol, x, y + r * 0.05);
      }
    }

    drawFighter(fighter) {
      const ctx = this.ctx;
      const x = this.sx(fighter.x);
      const y = this.sy(fighter.y);
      const r = BODY_R * this.scale;
      const char = fighter.char;

      // мягкая тень
      ctx.beginPath();
      ctx.ellipse(x, y + r * 0.92, r * 0.96, r * 0.32, 0, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(61, 51, 30, 0.10)";
      ctx.fill();

      // тело
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = char.soft;
      ctx.fill();
      ctx.strokeStyle = char.color;
      ctx.lineWidth = Math.max(2, r * 0.085);
      ctx.stroke();

      // символ
      let fontSize = r * 0.92;
      ctx.font = "700 " + fontSize + "px " + DISPLAY;
      const width = ctx.measureText(char.symbol).width;
      if (width > r * 1.55) {
        fontSize *= (r * 1.55) / width;
        ctx.font = "700 " + fontSize + "px " + DISPLAY;
      }
      ctx.fillStyle = char.color;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(char.symbol, x, y + r * 0.04);

      // вспышка от удара
      if (fighter.hitFlash > 0) {
        ctx.globalAlpha = (fighter.hitFlash / 0.18) * 0.65;
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      }

      // подпись
      ctx.font = "700 9px " + UI;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = char.color;
      ctx.globalAlpha = 0.85;
      ctx.fillText(
        fighter.isPlayer ? "ВЫ" : this.netRole ? "СОПЕРНИК" : "ИИ",
        x,
        y + r + 13
      );
      ctx.globalAlpha = 1;
    }

    drawParticles() {
      const ctx = this.ctx;
      for (const p of this.particles) {
        const a = 1 - p.t / p.life;
        ctx.globalAlpha = Math.max(0, a);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(this.sx(p.x), this.sy(p.y), Math.max(1, p.size * this.scale), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    drawNumbers() {
      const ctx = this.ctx;
      for (const number of this.numbers) {
        const a = 1 - number.t / number.life;
        const pop = number.t < 0.12 ? 0.7 + (number.t / 0.12) * 0.3 : 1;
        const x = this.sx(number.x);
        const y = this.sy(number.y) - number.t * 42;
        ctx.save();
        ctx.globalAlpha = Math.max(0, a);
        ctx.translate(x, y);
        ctx.scale(pop, pop);
        ctx.font = "700 19px " + MONO;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.lineWidth = 3.5;
        ctx.strokeStyle = "#f8f5ec";
        ctx.strokeText(number.text, 0, 0);
        ctx.fillStyle = number.color;
        ctx.fillText(number.text, 0, 0);
        ctx.restore();
      }
    }
  }

  window.Battle = Battle;
})();

/* ============================================================
   Math Battle — навигация и сборка страниц
   ============================================================ */

(function () {
  "use strict";

  const CHARACTERS = window.CHARACTERS;
  const getCharacter = window.getCharacter;

  /* ============================================================
     СЕКРЕТНЫЙ БОЕЦ
     Кодовое слово для «Бесконечности». Вводится с клавиатуры
     на странице выбора бойца. Регистр не важен, пробелы не нужны.
     Чтобы сменить слово — отредактируйте строку ниже.
     ============================================================ */
  const SECRET_WORD = "infinity".toLowerCase();
  const SECRET_STORAGE_KEY = "mathbattle.secretWord";

  const els = {
    pages: {
      home: document.querySelector('[data-page="home"]'),
      select: document.querySelector('[data-page="select"]'),
      online: document.querySelector('[data-page="online"]'),
      game: document.querySelector('[data-page="game"]'),
    },
    battleTitle: document.querySelector(".battlebar-title"),
    charGrid: document.getElementById("charGrid"),
    selectedName: document.getElementById("selectedName"),
    selectedSymbol: document.getElementById("selectedSymbol"),
    startBattleBtn: document.getElementById("startBattleBtn"),
    gameBack: document.getElementById("gameBack"),
    soundBtn: document.getElementById("soundBtn"),
    arena: document.getElementById("arena"),
    playerCard: document.getElementById("playerCard"),
    enemyCard: document.getElementById("enemyCard"),
    playerBadge: document.getElementById("playerBadge"),
    playerName: document.getElementById("playerName"),
    playerHp: document.getElementById("playerHp"),
    playerHpText: document.getElementById("playerHpText"),
    enemyBadge: document.getElementById("enemyBadge"),
    enemyName: document.getElementById("enemyName"),
    enemyHp: document.getElementById("enemyHp"),
    enemyHpText: document.getElementById("enemyHpText"),
    matchTimer: document.getElementById("matchTimer"),
    countdown: document.getElementById("countdown"),
    endOverlay: document.getElementById("endOverlay"),
    endKicker: document.getElementById("endKicker"),
    endTitle: document.getElementById("endTitle"),
    endSub: document.getElementById("endSub"),
    rematchBtn: document.getElementById("rematchBtn"),
    changeBtn: document.getElementById("changeBtn"),
    abilityBtn: document.getElementById("abilityBtn"),
    abilityName: document.getElementById("abilityName"),
    abilityDesc: document.getElementById("abilityDesc"),
    abilityCd: document.getElementById("abilityCd"),
  };

  const state = {
    selected: "sqrt2",
    battle: null,
    route: "home",
    secretUnlocked: false,
    keyBuffer: "",
    codeBuffer: "",
  };

  let toastTimer = 0;
  let pendingOnlineBattle = null;

  try {
    const saved = localStorage.getItem("mathbattle.character");
    const savedWord = localStorage.getItem(SECRET_STORAGE_KEY);
    state.secretUnlocked = savedWord === SECRET_WORD;
    if (saved && getCharacter(saved).id === saved) state.selected = saved;
    if (state.selected === "infinity" && !state.secretUnlocked) state.selected = "sqrt2";
  } catch (error) {
    /* localStorage может быть недоступен — не критично */
  }

  /* ------------------------------------------------------------
     Выбор бойца
     ------------------------------------------------------------ */

  function statRow(label, value, percent) {
    const width = Math.max(0, Math.min(100, percent));
    return (
      '<span class="stat">' +
        "<span>" + label + "</span>" +
        '<span class="stat-bar"><i style="width:' + width + '%"></i></span>' +
        "<b>" + value + "</b>" +
      "</span>"
    );
  }

  function buildCharacterCards() {
    els.charGrid.innerHTML = "";

    const roster = CHARACTERS.filter(function (char) {
      return !char.secret || state.secretUnlocked;
    });

    roster.forEach(function (char) {
      const card = document.createElement("button");
      card.type = "button";
      card.className = "char-card";
      if (char.secret) card.classList.add("char-card--secret");
      card.dataset.id = char.id;
      card.style.setProperty("--c", char.color);
      card.style.setProperty("--soft", char.soft);
      card.setAttribute("aria-pressed", "false");

      card.innerHTML =
        '<span class="char-check" aria-hidden="true">✓</span>' +
        '<span class="char-head">' +
          '<span class="char-symbol">' + char.symbol + "</span>" +
          '<span class="char-head-copy">' +
            (char.secret ? '<span class="char-secret-tag">секрет</span>' : "") +
            '<span class="char-role">' + char.role + "</span>" +
            '<span class="char-name">' + char.name + "</span>" +
          "</span>" +
        "</span>" +
        '<span class="char-desc">' + char.desc + "</span>" +
        '<span class="char-stats">' +
          statRow("HP", char.hp, Math.round((char.hp / 120) * 100)) +
          statRow("скорость", char.speed.toFixed(1), Math.round((char.speed / 6) * 100)) +
          statRow("кд", char.cooldown.toFixed(1) + " с", Math.round(((6 - char.cooldown) / 6) * 100)) +
        "</span>" +
        '<span class="char-ability">' +
          "<b>" + char.ability.name + "</b>" +
          "<span>" + char.ability.desc + "</span>" +
        "</span>";

      card.addEventListener("click", function () {
        selectCharacter(char.id);
      });

      els.charGrid.appendChild(card);
    });
  }

  function selectCharacter(id) {
    state.selected = id;
    try {
      localStorage.setItem("mathbattle.character", id);
    } catch (error) { /* noop */ }

    const char = getCharacter(id);

    document.querySelectorAll(".char-card").forEach(function (card) {
      const selected = card.dataset.id === id;
      card.classList.toggle("is-selected", selected);
      card.setAttribute("aria-pressed", selected ? "true" : "false");
    });

    els.selectedName.textContent = char.name;
    els.selectedSymbol.textContent = char.symbol;
    els.selectedSymbol.style.setProperty("--c", char.color);
  }

  /* ------------------------------------------------------------
     Секретный боец: ввод слова и появление карточки
     ------------------------------------------------------------ */

  function unlockSecret() {
    if (state.secretUnlocked) return;

    state.secretUnlocked = true;
    state.keyBuffer = "";
    state.codeBuffer = "";

    try {
      localStorage.setItem(SECRET_STORAGE_KEY, SECRET_WORD);
    } catch (error) { /* noop */ }

    buildCharacterCards();
    selectCharacter("infinity");
    showSecretToast();

    requestAnimationFrame(function () {
      const card = document.querySelector(".char-card--secret");
      if (!card) return;
      setTimeout(function () {
        card.scrollIntoView({ behavior: "smooth", block: "center" });
      }, 120);
    });
  }

  function showSecretToast() {
    const existing = document.querySelector(".secret-toast");
    if (existing) existing.remove();
    clearTimeout(toastTimer);

    const toast = document.createElement("div");
    toast.className = "secret-toast";
    toast.setAttribute("role", "status");
    toast.innerHTML =
      '<span class="secret-toast-symbol">∞</span>' +
      '<span>Секретный боец открыт</span>';
    document.body.appendChild(toast);

    requestAnimationFrame(function () {
      toast.classList.add("is-visible");
    });

    toastTimer = setTimeout(function () {
      toast.classList.remove("is-visible");
      setTimeout(function () { toast.remove(); }, 350);
    }, 3400);
  }

  function secretLetterFromCode(code) {
    const key = /^Key([A-Z])$/.exec(code);
    if (key) return key[1].toLowerCase();
    const digit = /^Digit([0-9])$/.exec(code);
    if (digit) return digit[1];
    return "";
  }

  function handleSecretTyping(event) {
    if (state.secretUnlocked || state.route !== "select") return;
    if (event.ctrlKey || event.metaKey || event.altKey || event.repeat) return;

    const target = event.target;
    if (
      target &&
      (target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.isContentEditable)
    ) return;

    const fromKey = event.key && event.key.length === 1 ? event.key.toLowerCase() : "";
    const fromCode = secretLetterFromCode(event.code || "");
    if (!fromKey && !fromCode) return;

    const limit = Math.max(24, SECRET_WORD.length * 2);
    if (fromKey) state.keyBuffer = (state.keyBuffer + fromKey).slice(-limit);
    if (fromCode) state.codeBuffer = (state.codeBuffer + fromCode).slice(-limit);

    if (
      state.keyBuffer.endsWith(SECRET_WORD) ||
      state.codeBuffer.endsWith(SECRET_WORD)
    ) {
      unlockSecret();
    }
  }

  /* ------------------------------------------------------------
     Бой
     ------------------------------------------------------------ */

  function beginBattle() {
    const onlineConfig = pendingOnlineBattle;
    pendingOnlineBattle = null;

    if (state.battle) {
      state.battle.stop();
      state.battle = null;
    }

    if (onlineConfig) {
      const battle = new window.Battle({
        canvas: els.arena,
        playerChar: getCharacter(onlineConfig.playerChar),
        enemyChar: getCharacter(onlineConfig.enemyChar),
        els: els,
        netRole: onlineConfig.role,
        netCallbacks: onlineConfig.netCallbacks,
        onExit: onlineConfig.onExit || function () {
          window.location.hash = "#online";
        },
      });
      state.battle = battle;
      els.battleTitle.textContent = "Сетевой матч · 1 × 1";
      battle.start();
      updateSoundButton();
      if (typeof onlineConfig.onReady === "function") onlineConfig.onReady(battle);
      return;
    }

    const playerChar = getCharacter(state.selected);
    const rivals = CHARACTERS.filter(function (char) {
      return char.id !== playerChar.id && !char.secret;
    });
    const enemyChar = rivals[Math.floor(Math.random() * rivals.length)];

    state.battle = new window.Battle({
      canvas: els.arena,
      playerChar: playerChar,
      enemyChar: enemyChar,
      els: els,
      onExit: function () {
        window.location.hash = "#select";
      },
    });

    els.battleTitle.textContent = "Матч · 1 × 1";
    state.battle.start();
    updateSoundButton();
  }

  function startOnlineBattle(config) {
    pendingOnlineBattle = config;
    if (window.location.hash === "#game") beginBattle();
    else window.location.hash = "#game";
  }

  window.MathBattleApp = {
    startOnlineBattle: startOnlineBattle,
    getBattle: function () { return state.battle; },
  };

  function updateSoundButton() {
    const enabled = state.battle ? state.battle.sound.enabled : true;
    els.soundBtn.textContent = enabled ? "Звук: вкл" : "Звук: выкл";
  }

  /* ------------------------------------------------------------
     Маршрутизация
     ------------------------------------------------------------ */

  function route() {
    const raw = (window.location.hash || "#home").replace(/^#/, "");
    const name = els.pages[raw] ? raw : "home";

    state.keyBuffer = "";
    state.codeBuffer = "";

    Object.keys(els.pages).forEach(function (key) {
      const page = els.pages[key];
      const active = key === name;
      page.hidden = !active;
      page.classList.toggle("is-active", active);
    });

    if (name !== "game" && state.battle) {
      state.battle.stop();
      state.battle = null;
    }

    if (name !== "game") pendingOnlineBattle = null;

    state.route = name;
    document.title =
      name === "home"
        ? "Math Battle — дуэль на координатной плоскости"
        : name === "select"
          ? "Выбор бойца — Math Battle"
          : name === "online"
            ? "Игра по сети — Math Battle"
            : "Бой — Math Battle";

    if (name === "game") beginBattle();
    if (name === "select") selectCharacter(state.selected);
    window.scrollTo(0, 0);

    if (window.MathBattleOnline && window.MathBattleOnline.onRoute) {
      window.MathBattleOnline.onRoute(name);
    }
  }

  /* ------------------------------------------------------------
     События
     ------------------------------------------------------------ */

  document.querySelectorAll('[data-action="play"]').forEach(function (button) {
    button.addEventListener("click", function () {
      window.location.hash = "#select";
    });
  });

  document.querySelectorAll('[data-action="online"]').forEach(function (button) {
    button.addEventListener("click", function () {
      window.location.hash = "#online";
    });
  });

  els.startBattleBtn.addEventListener("click", function () {
    pendingOnlineBattle = null;
    window.location.hash = "#game";
  });

  els.gameBack.addEventListener("click", function () {
    if (state.battle) state.battle.onExit();
    else window.location.hash = "#select";
  });

  els.soundBtn.addEventListener("click", function () {
    if (!state.battle) return;
    const sound = state.battle.sound;
    sound.enabled = !sound.enabled;
    if (sound.enabled) sound.unlock();
    updateSoundButton();
  });

  window.addEventListener("hashchange", route);
  window.addEventListener("keydown", handleSecretTyping);

  buildCharacterCards();
  selectCharacter(state.selected);

  if (!window.location.hash) window.location.replace("#home");
  route();
})();

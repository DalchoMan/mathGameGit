/* ============================================================
   Лобби и сетевая игра (host-authoritative).

   Транспорт: Supabase Realtime Broadcast, если он настроен в
   js/config.js. Иначе — BroadcastChannel для двух вкладок.
   ============================================================ */

(function () {
  "use strict";

  const CHARACTERS = window.CHARACTERS;
  const getCharacter = window.getCharacter;
  const ONLINE_CHARS = CHARACTERS.filter(function (char) { return !char.secret; });
  const ROOM_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

  const els = {
    setup: document.getElementById("onlineSetup"),
    lobby: document.getElementById("onlineLobby"),
    modeNote: document.getElementById("onlineModeNote"),
    error: document.getElementById("onlineError"),
    createBtn: document.getElementById("createRoomBtn"),
    joinForm: document.getElementById("joinRoomForm"),
    roomInput: document.getElementById("roomCodeInput"),
    roomCode: document.getElementById("roomCodeLabel"),
    roomMode: document.getElementById("roomModeLabel"),
    copyBtn: document.getElementById("copyInviteBtn"),
    leaveBtn: document.getElementById("leaveRoomBtn"),
    selfAvatar: document.getElementById("lobbySelfAvatar"),
    selfName: document.getElementById("lobbySelfName"),
    selfRole: document.getElementById("lobbySelfRole"),
    rivalAvatar: document.getElementById("lobbyRivalAvatar"),
    rivalName: document.getElementById("lobbyRivalName"),
    rivalRole: document.getElementById("lobbyRivalRole"),
    pickStatus: document.getElementById("lobbyPickStatus"),
    charGrid: document.getElementById("onlineCharGrid"),
    hint: document.getElementById("lobbyHint"),
    startBtn: document.getElementById("onlineStartBtn"),
  };

  const state = {
    transport: null,
    room: null,
    role: null,
    myChar: "sqrt2",
    hostChar: null,
    guestChar: null,
    guestPresent: false,
    guestId: null,
    starting: false,
    matchActive: false,
    battle: null,
    pendingSnapshot: null,
    lobbyTimer: 0,
    guestTimer: 0,
    watchTimer: 0,
    lastHostSeen: 0,
    lastGuestSeen: 0,
    autoJoinAttempted: false,
  };

  function validChar(id) {
    const found = ONLINE_CHARS.find(function (char) { return char.id === id; });
    return found ? found.id : null;
  }

  function defaultChar() {
    let saved = "sqrt2";
    try {
      const stored = localStorage.getItem("mathbattle.character");
      if (stored && getCharacter(stored).id === stored) saved = stored;
    } catch (error) { /* noop */ }
    return validChar(saved) || "sqrt2";
  }

  function randomRoomCode() {
    let code = "";
    for (let i = 0; i < 5; i++) {
      code += ROOM_ALPHABET[Math.floor(Math.random() * ROOM_ALPHABET.length)];
    }
    return code;
  }

  function normalizeRoom(value) {
    return String(value || "")
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "")
      .slice(0, 5);
  }

  /* ------------------------------------------------------------
     UI
     ------------------------------------------------------------ */

  function showError(message) {
    if (!message) {
      els.error.hidden = true;
      els.error.textContent = "";
      return;
    }
    els.error.textContent = message;
    els.error.hidden = false;
  }

  function showSetup() {
    els.setup.hidden = false;
    els.lobby.hidden = true;
    els.startBtn.disabled = true;
  }

  function showLobby() {
    els.setup.hidden = true;
    els.lobby.hidden = false;
  }

  function updateModeNote() {
    const configured = window.MathBattleNet.isConfigured();
    els.modeNote.textContent = configured
      ? "Онлайн через Supabase Realtime. Ссылку можно отправить другу на другой компьютер."
      : "Supabase пока не настроен: доступен локальный режим — две вкладки одного браузера. Для игры через интернет укажи url и anonKey в js/config.js.";
  }

  function renderCharGrid() {
    els.charGrid.innerHTML = "";

    ONLINE_CHARS.forEach(function (char) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "online-char";
      button.dataset.id = char.id;
      button.style.setProperty("--c", char.color);
      button.style.setProperty("--soft", char.soft);
      button.title = char.name;
      button.innerHTML =
        '<span class="online-char-symbol">' + char.symbol + "</span>" +
        "<small>" + char.name + "</small>";
      button.addEventListener("click", function () {
        pickChar(char.id);
      });
      els.charGrid.appendChild(button);
    });
  }

  function refreshLobby() {
    if (!state.role) return;

    const myChar = getCharacter(validChar(state.myChar) || "sqrt2");
    const rivalId = state.role === "host" ? state.guestChar : state.hostChar;
    const rivalChar = rivalId ? getCharacter(rivalId) : null;

    els.roomCode.textContent = state.room || "-----";
    els.roomMode.textContent = state.transport
      ? state.transport.mode === "supabase" && !state.transport.ready
        ? "подключение…"
        : state.transport.mode === "supabase"
          ? "supabase"
          : "локально"
      : "подключение…";

    els.selfAvatar.textContent = myChar.symbol;
    els.selfAvatar.style.setProperty("--c", myChar.color);
    els.selfAvatar.style.setProperty("--soft", myChar.soft);
    els.selfAvatar.classList.add("is-filled");
    els.selfName.textContent = myChar.name;
    els.selfRole.textContent = state.role === "host" ? "хост" : "гость";

    if (rivalChar) {
      els.rivalAvatar.textContent = rivalChar.symbol;
      els.rivalAvatar.style.setProperty("--c", rivalChar.color);
      els.rivalAvatar.style.setProperty("--soft", rivalChar.soft);
      els.rivalAvatar.classList.add("is-filled");
      els.rivalName.textContent = rivalChar.name;
      els.rivalRole.textContent = state.role === "host" ? "гость" : "хост";
    } else {
      els.rivalAvatar.textContent = "…";
      els.rivalAvatar.style.removeProperty("--c");
      els.rivalAvatar.style.removeProperty("--soft");
      els.rivalAvatar.classList.remove("is-filled");
      els.rivalName.textContent = state.role === "host" ? "Ожидание" : "Подключение";
      els.rivalRole.textContent = state.role === "host" ? "второй игрок" : "к хосту";
    }

    els.pickStatus.textContent = "Выбран: " + myChar.name;
    els.charGrid.querySelectorAll(".online-char").forEach(function (button) {
      button.classList.toggle("is-picked", button.dataset.id === myChar.id);
    });

    if (state.role === "host") {
      els.startBtn.textContent = "Начать битву";
      els.startBtn.disabled = !state.guestPresent || state.starting;
      if (state.starting) {
        els.hint.textContent = "Отправляем сопернику начало боя…";
      } else if (state.guestPresent) {
        els.hint.textContent = "Соперник в комнате. Выбери бойца и начинай.";
      } else {
        els.hint.textContent = "Ждём второго игрока… Скопируй ссылку и отправь другу.";
      }
    } else {
      els.startBtn.textContent = "Ждёт хоста";
      els.startBtn.disabled = true;
      els.hint.textContent = state.hostChar
        ? "Хост в комнате. Он начнёт битву, когда будет готов."
        : "Подключаемся к хосту…";
    }
  }

  /* ------------------------------------------------------------
     Сессия
     ------------------------------------------------------------ */

  function stopTimers() {
    clearInterval(state.lobbyTimer);
    clearInterval(state.guestTimer);
    clearInterval(state.watchTimer);
    state.lobbyTimer = 0;
    state.guestTimer = 0;
    state.watchTimer = 0;
  }

  function setRoomQuery(room) {
    try {
      const url = new URL(window.location.href);
      if (room) url.searchParams.set("room", room);
      else url.searchParams.delete("room");
      window.history.replaceState(null, "", url);
    } catch (error) {
      /* noop */
    }
  }

  function sendLobby() {
    if (!state.transport || state.role !== "host" || state.matchActive) return;
    state.transport.send({
      type: "lobby",
      hostChar: state.hostChar,
      guestChar: state.guestChar,
      guestPresent: state.guestPresent,
      starting: state.starting,
    });
  }

  function sendHello() {
    if (!state.transport || state.role !== "guest" || state.matchActive) return;
    state.transport.send({ type: "hello", char: state.myChar });
  }

  function startHostTimers() {
    clearInterval(state.lobbyTimer);
    clearInterval(state.watchTimer);
    state.lobbyTimer = setInterval(sendLobby, 800);
    state.watchTimer = setInterval(function () {
      if (!state.transport) return;
      if (state.matchActive && performance.now() - state.lastGuestSeen > 20000) {
        endByDisconnect("Связь с соперником потеряна.");
      } else if (
        !state.matchActive &&
        state.guestPresent &&
        performance.now() - state.lastGuestSeen > 20000
      ) {
        state.guestPresent = false;
        state.guestId = null;
        state.guestChar = null;
        sendLobby();
        refreshLobby();
      }
    }, 1000);
  }

  function startGuestTimer() {
    clearInterval(state.guestTimer);
    state.guestTimer = setInterval(function () {
      if (!state.transport) return;
      if (!state.matchActive) sendHello();
      if (performance.now() - state.lastHostSeen > 20000) {
        endByDisconnect(
          state.matchActive
            ? "Связь с хостом потеряна."
            : "Не удалось подключиться к хосту. Проверь код комнаты."
        );
      }
    }, 1000);
  }

  function connect(room, role) {
    closeSession(false);
    showError("");
    state.room = room;
    state.role = role;
    state.matchActive = false;
    state.starting = false;
    state.battle = null;
    state.guestPresent = false;
    state.guestId = null;
    state.hostChar = role === "host" ? state.myChar : null;
    state.guestChar = role === "guest" ? state.myChar : null;
    state.lastHostSeen = performance.now();
    state.lastGuestSeen = performance.now();
    state.autoJoinAttempted = true;

    setRoomQuery(room);
    showLobby();
    refreshLobby();

    window.MathBattleNet.create(room, handleMessage)
      .then(function (transport) {
        if (state.room !== room) {
          transport.close();
          return;
        }
        state.transport = transport;
        state.lastHostSeen = performance.now();
        state.lastGuestSeen = performance.now();
        refreshLobby();

        const connectTimer = setTimeout(function () {
          if (state.transport === transport && !transport.ready) {
            closeSession(false);
            showSetup();
            showError(
              "Не удалось подключиться к Supabase Realtime за 12 секунд. Проверь url, anonKey и интернет."
            );
          }
        }, 12000);

        if (transport.readyPromise) {
          transport.readyPromise.then(function (ready) {
            clearTimeout(connectTimer);
            if (state.transport !== transport) return;
            if (!ready) {
              closeSession(false);
              showSetup();
              showError(
                "Не удалось подключиться к Supabase Realtime. Проверь url, anonKey и интернет."
              );
              return;
            }
            refreshLobby();
          });
        } else {
          clearTimeout(connectTimer);
        }

        if (role === "host") {
          startHostTimers();
          sendLobby();
        } else {
          startGuestTimer();
          sendHello();
        }
      })
      .catch(function (error) {
        closeSession(false);
        showSetup();
        showError(
          "Не удалось подключиться: " +
            (error && error.message ? error.message : "неизвестная ошибка") +
            ". Проверь настройки Supabase в js/config.js."
        );
      });
  }

  function pickChar(id) {
    const valid = validChar(id);
    if (!valid || !state.transport || state.matchActive || state.starting) return;

    state.myChar = valid;
    try {
      localStorage.setItem("mathbattle.character", valid);
    } catch (error) { /* noop */ }

    if (state.role === "host") {
      state.hostChar = valid;
      sendLobby();
    } else {
      state.guestChar = valid;
      state.transport.send({ type: "pick", char: valid });
    }
    refreshLobby();
  }

  function createRoom() {
    if (state.transport) return;
    connect(randomRoomCode(), "host");
  }

  function joinRoomFromInput() {
    const room = normalizeRoom(els.roomInput.value);
    els.roomInput.value = room;
    if (room.length !== 5) {
      showError("Код комнаты состоит из пяти символов.");
      return;
    }
    connect(room, "guest");
  }

  /* ------------------------------------------------------------
     Матч
     ------------------------------------------------------------ */

  function startMatch(role, myCharId, rivalCharId) {
    if (state.matchActive) return;
    state.matchActive = true;
    state.starting = false;
    state.pendingSnapshot = null;
    state.battle = null;
    state.lastHostSeen = performance.now();
    state.lastGuestSeen = performance.now();
    clearInterval(state.lobbyTimer);
    state.lobbyTimer = 0;

    const config = {
      role: role,
      playerChar: myCharId,
      enemyChar: rivalCharId,
      netCallbacks: {
        onSnapshot: function (snapshot) {
          if (state.transport) {
            state.transport.send({ type: "snapshot", snapshot: snapshot });
          }
        },
        onInput: function (input) {
          if (state.transport) {
            state.transport.send({
              type: "input",
              left: input.left,
              right: input.right,
              up: input.up,
              down: input.down,
            });
          }
        },
        onAbility: function () {
          if (state.transport) state.transport.send({ type: "ability" });
        },
      },
      onReady: function (battle) {
        state.battle = battle;
        if (state.pendingSnapshot) {
          battle.applySnapshot(state.pendingSnapshot);
          state.pendingSnapshot = null;
        }
      },
      onExit: function () {
        exitToLobby();
      },
    };

    window.MathBattleApp.startOnlineBattle(config);
  }

  function startHostMatch() {
    if (state.role !== "host" || !state.transport || !state.guestPresent || state.starting) return;

    const hostChar = validChar(state.hostChar) || validChar(state.myChar) || "sqrt2";
    const guestChar = validChar(state.guestChar) || "sqrt2";
    state.starting = true;
    refreshLobby();
    sendLobby();

    const startMessage = { type: "start", hostChar: hostChar, guestChar: guestChar };
    state.transport.send(startMessage);
    setTimeout(function () {
      if (state.transport) state.transport.send(startMessage);
    }, 120);
    setTimeout(function () {
      if (state.transport) state.transport.send(startMessage);
    }, 280);

    startMatch("host", hostChar, guestChar);
  }

  function handleMessage(data, senderId) {
    if (!data || !data.type) return;

    if (state.role === "host") {
      if (data.type === "hello") {
        if (state.matchActive) return;
        state.guestPresent = true;
        state.guestId = senderId;
        state.lastGuestSeen = performance.now();
        const guestChar = validChar(data.char);
        if (guestChar) state.guestChar = guestChar;
        sendLobby();
        refreshLobby();
      } else if (data.type === "pick") {
        if (state.matchActive) return;
        const guestChar = validChar(data.char);
        if (guestChar) state.guestChar = guestChar;
        state.lastGuestSeen = performance.now();
        sendLobby();
        refreshLobby();
      } else if (data.type === "input") {
        if (!state.matchActive || !state.battle) return;
        if (state.guestId && senderId !== state.guestId) return;
        state.lastGuestSeen = performance.now();
        state.battle.setRemoteInput(data);
      } else if (data.type === "ability") {
        if (!state.matchActive || !state.battle) return;
        if (state.guestId && senderId !== state.guestId) return;
        state.lastGuestSeen = performance.now();
        if (state.battle.state === "fight") state.battle.queueRemoteAbility();
      } else if (data.type === "leave") {
        if (senderId !== state.guestId && state.guestId) return;
        if (state.matchActive) {
          endByDisconnect("Соперник вышел из матча.");
        } else {
          state.guestPresent = false;
          state.guestId = null;
          state.guestChar = null;
          sendLobby();
          refreshLobby();
        }
      }
      return;
    }

    if (state.role === "guest") {
      if (data.type === "lobby") {
        state.lastHostSeen = performance.now();
        const hostChar = validChar(data.hostChar);
        if (hostChar) state.hostChar = hostChar;
        state.starting = !!data.starting;
        refreshLobby();
      } else if (data.type === "start") {
        if (state.matchActive) return;
        const myChar = validChar(data.guestChar) || validChar(state.myChar) || "sqrt2";
        const rivalChar = validChar(data.hostChar) || validChar(state.hostChar) || "sqrt2";
        startMatch("guest", myChar, rivalChar);
      } else if (data.type === "snapshot") {
        state.lastHostSeen = performance.now();
        const snapshot = data.snapshot || data;
        if (!state.matchActive) {
          const myChar = (snapshot.guest && validChar(snapshot.guest.char)) || validChar(state.myChar) || "sqrt2";
          const rivalChar = (snapshot.host && validChar(snapshot.host.char)) || validChar(state.hostChar) || "sqrt2";
          state.pendingSnapshot = snapshot;
          startMatch("guest", myChar, rivalChar);
        } else if (state.battle) {
          state.battle.applySnapshot(snapshot);
        }
      } else if (data.type === "leave") {
        endByDisconnect("Хост закрыл комнату.");
      } else if (data.type === "roomFull") {
        endByDisconnect("Комната уже занята.");
      }
    }
  }

  /* ------------------------------------------------------------
     Выход
     ------------------------------------------------------------ */

  function closeSession(sendLeave) {
    stopTimers();
    if (state.transport) {
      if (sendLeave) {
        try {
          state.transport.send({ type: "leave" });
        } catch (error) { /* noop */ }
      }
      state.transport.close();
    }
    state.transport = null;
    state.room = null;
    state.role = null;
    state.guestPresent = false;
    state.guestId = null;
    state.hostChar = null;
    state.guestChar = null;
    state.starting = false;
    state.matchActive = false;
    state.battle = null;
    state.pendingSnapshot = null;
    state.autoJoinAttempted = false;
    setRoomQuery(null);
    showSetup();
  }

  function exitToLobby() {
    closeSession(true);
    if (window.location.hash !== "#online") window.location.hash = "#online";
  }

  function endByDisconnect(message) {
    closeSession(true);
    showError(message);
    if (window.location.hash !== "#online") window.location.hash = "#online";
  }

  /* ------------------------------------------------------------
     Маршрутизация и события
     ------------------------------------------------------------ */

  function onRoute(name) {
    if (name === "online") {
      updateModeNote();
      if (state.transport && state.matchActive) {
        closeSession(true);
      }
      if (!state.transport && !state.matchActive && !state.autoJoinAttempted) {
        let room = "";
        try {
          room = normalizeRoom(new URLSearchParams(window.location.search).get("room"));
        } catch (error) { /* noop */ }
        if (room.length === 5) {
          els.roomInput.value = room;
          connect(room, "guest");
        }
      }
      return;
    }

    if (name === "game") return;

    if (state.transport || state.matchActive) {
      closeSession(true);
    }
  }

  async function copyInvite() {
    if (!state.room) return;
    setRoomQuery(state.room);
    const url = window.location.href;
    try {
      await navigator.clipboard.writeText(url);
      const old = els.copyBtn.textContent;
      els.copyBtn.textContent = "Скопировано";
      setTimeout(function () { els.copyBtn.textContent = old; }, 1600);
    } catch (error) {
      window.prompt("Скопируй ссылку на комнату:", url);
    }
  }

  state.myChar = defaultChar();
  renderCharGrid();
  updateModeNote();
  showSetup();

  els.createBtn.addEventListener("click", createRoom);
  els.joinForm.addEventListener("submit", function (event) {
    event.preventDefault();
    joinRoomFromInput();
  });
  els.leaveBtn.addEventListener("click", function () {
    exitToLobby();
  });
  els.copyBtn.addEventListener("click", copyInvite);
  els.startBtn.addEventListener("click", startHostMatch);

  els.roomInput.addEventListener("input", function () {
    const pos = els.roomInput.selectionStart;
    els.roomInput.value = normalizeRoom(els.roomInput.value);
    els.roomInput.setSelectionRange(pos, pos);
    showError("");
  });

  window.addEventListener("beforeunload", function () {
    if (state.transport) {
      try {
        state.transport.send({ type: "leave" });
      } catch (error) { /* noop */ }
      state.transport.close();
    }
  });

  window.MathBattleOnline = {
    onRoute: onRoute,
  };
})();

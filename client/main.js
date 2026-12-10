(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const socket = typeof io === "function" ? io() : null;

  const state = {
    myId: null,
    room: null,
    card: null,
    reference: { monsters: [], categories: [] },
    phase: "welcome",
    round: 1,
    timerEnd: null,
    timerInterval: null,
    roleTimeout: null,
    errorTimeout: null,
    lastChatAt: 0,
    chatAllowed: false,
    notebook: [],
    currentQuestion: null,
    currentTurn: null,
    canAnswer: false,
    alive: true,
    token: null,
    code: null,
    partnerId: null,
    dateView: null,
    pendingClue: false,
    voteSummary: "",
    morningReceived: false,
    expectedAskerId: null,
  };

  const screens = [
    "welcome-screen",
    "login-screen",
    "lobby-screen",
    "characters-screen",
    "phase-screen",
    "date-screen",
    "bar-screen",
    "clue-screen",
    "vote-screen",
    "night-screen",
    "morning-screen",
    "ghost-screen",
    "game-over-screen",
  ];

  const $el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) {
      node.textContent = String(text);
    }
    return node;
  };

  const clear = (node) => {
    if (node) node.replaceChildren();
  };

  const safe = (value, fallback = "") =>
    value == null ? fallback : String(value);

  function setBodyState() {
    document.body.dataset.screen =
      screens.find((id) => $(id) && !$(id).hidden) || "";
    document.body.dataset.phase = state.phase || "";
  }

  function showScreen(id) {
    screens.forEach((screenId) => {
      const node = $(screenId);
      if (node) node.hidden = screenId !== id;
    });

    setBodyState();
    updateUtilityButtons();
    updateChatVisibility();
  }

  function showError(message) {
    const box = $("error-message");
    if (!box) return;

    box.textContent = safe(message, "Произошла ошибка.");
    box.hidden = false;

    clearTimeout(state.errorTimeout);
    state.errorTimeout = setTimeout(() => {
      box.hidden = true;
    }, 3000);
  }

  function hideError() {
    if ($("error-message")) $("error-message").hidden = true;
  }

  function emit(name, payload) {
    if (!socket || !socket.connected) {
      showError("Нет соединения с сервером.");
      return;
    }

    if (payload === undefined) socket.emit(name);
    else socket.emit(name, payload);
  }

  function players() {
    return Array.isArray(state.room?.players)
      ? state.room.players
      : [];
  }

  function alivePlayers() {
    return players().filter((player) => player.alive !== false);
  }

  function playerName(id) {
    return players().find((player) => player.id === id)?.nick || "Игрок";
  }

  function myPlayer() {
    return players().find((player) => player.id === state.myId);
  }

  function monsterCard() {
    return state.card?.monster || state.card?.cover || null;
  }

  function isHunter() {
    return state.card?.role === "hunter";
  }

  function addButton(
    container,
    label,
    callback,
    className = "option-button",
  ) {
    const node = $el("button", className, label);
    node.type = "button";
    node.addEventListener("click", callback);
    container.append(node);
    return node;
  }

  // --------------------------------------------------
  // БЛОКНОТ И СПРАВОЧНИК
  // --------------------------------------------------

  function updateUtilityButtons() {
    const tools = document.querySelector(".utility-actions");
    if (!tools) return;

    const visibleScreen = screens.find(
      (id) => $(id) && !$(id).hidden,
    );

    tools.hidden = !state.room || ["welcome-screen", "login-screen", "lobby-screen"].includes(visibleScreen);
    $("round-banner").hidden = !state.round || !state.card || ["lobby-screen", "game-over-screen"].includes(visibleScreen) || !state.alive;

  }

  // --------------------------------------------------
  // ЧАТ
  // --------------------------------------------------

  function updateChatVisibility() {
    const panel = $("phase-chat");
    if (!panel) return;

    const visibleScreen = screens.find(
      (id) => $(id) && !$(id).hidden,
    );

    const chatScreen =
      visibleScreen === "phase-screen" ||
      visibleScreen === "vote-screen";

    const canUseChat =
      state.chatAllowed &&
      state.alive &&
      ["discussion", "vote"].includes(state.phase);

    const destination = visibleScreen === "vote-screen" ? $("vote-screen") : $("phase-screen");
    if (destination && panel.parentElement !== destination) destination.append(panel);
    panel.hidden = !(chatScreen && canUseChat);

    const input = $("chat-input");
    if (input) input.disabled = !canUseChat;
  }

  function sendChat(event) {
    event.preventDefault();

    if (
      !state.chatAllowed ||
      !state.alive ||
      !["discussion", "vote"].includes(state.phase)
    ) {
      return;
    }

    const input = $("chat-input");
    if (!input) return;

    const text = input.value.trim().slice(0, 150);
    if (!text) return;

    const now = Date.now();

    if (now - state.lastChatAt < 3000) {
      showError("Писать в чат можно раз в 3 секунды.");
      return;
    }

    emit("chat", { text });

    state.lastChatAt = now;
    input.value = "";
  }

  function appendChatMessage(data = {}) {
    const container = $("chat-messages");

    if (!container) {
      console.error("Не найден элемент #chat-messages");
      return;
    }

    const item = $el(
      "div",
      `chat-message${data.fromId === state.myId ? " mine" : ""}`,
    );

    const nick = safe(data.nick, playerName(data.fromId));
    const message = safe(data.text);

    item.append(
      $el("strong", "", nick),
      $el("span", "", message),
    );

    container.append(item);
    container.scrollTop = container.scrollHeight;

    console.log("Новое сообщение чата:", data);
  }

  function renderDiscussion() {
    state.phase = "discussion";
    state.chatAllowed = true;

    $("phase-number").textContent = `РАУНД ${state.round}`;
    $("phase-message").textContent = "ВРЕМЯ ОБСУЖДЕНИЯ";

    showScreen("phase-screen");
  }

  // --------------------------------------------------
  // ТАЙМЕРЫ
  // --------------------------------------------------

  function startTimer(seconds, targetId = "timer") {
    stopTimer();

    const timer = $(targetId);
    if (!timer || !Number.isFinite(Number(seconds))) return;

    state.timerEnd =
      Date.now() + Math.max(0, Number(seconds)) * 1000;

    timer.hidden = false;

    const tick = () => {
      const left = Math.max(
        0,
        Math.ceil((state.timerEnd - Date.now()) / 1000),
      );

      timer.textContent = `ОСТАЛОСЬ: ${left}`;
      timer.classList.toggle("urgent", left <= 5);
      timer.classList.toggle("timer-danger", left <= 5);

      if (left <= 0) {
        clearInterval(state.timerInterval);
        state.timerInterval = null;
      }
    };

    state.timerInterval = setInterval(tick, 200);
    tick();
  }

  function stopTimer() {
    clearInterval(state.timerInterval);
    state.timerInterval = null;
    state.timerEnd = null;

    ["timer", "date-timer"].forEach((id) => {
      const node = $(id);
      if (node) {
        node.hidden = true;
        node.classList.remove("urgent", "timer-danger");
      }
    });
  }

  function stopRoleTimer() {
    clearTimeout(state.roleTimeout);
    state.roleTimeout = null;
  }

  function startRoleCardTimer() {
    stopRoleTimer();

    state.roleTimeout = setTimeout(() => {
      state.roleTimeout = null;
      if (state.phase !== "roles") return;

      showScreen("phase-screen");
      $("phase-number").textContent = `РАУНД ${state.round}`;
      $("phase-message").textContent = "Ожидаем начала игры...";
    }, 5000);
  }

  // --------------------------------------------------
  // СПРАВОЧНИК
  // --------------------------------------------------

  async function loadReference() {
    try {
      const response = await fetch("/api/reference", {
        cache: "no-store",
      });

      if (!response.ok) throw new Error(`HTTP ${response.status}`);

      const data = await response.json();

      state.reference = {
        monsters: Array.isArray(data.monsters) ? data.monsters : [],
        categories: Array.isArray(data.categories) ? data.categories : [],
      };

      if (
        state.card &&
        $("characters-screen") &&
        !$("characters-screen").hidden
      ) {
        renderRoleCard();
      }
    } catch (error) {
      console.error("Не удалось загрузить справочник", error);
      state.reference = { monsters: [], categories: [] };
    }
  }

  const avatars = ["vampire", "zombie", "werewolf", "siren", "gorgon", "succubus"];

  function monsterImage(monster) {
    return avatars.includes(monster.id) ? `assets/images/${monster.id}.webp` : "assets/images/monster-placeholder.svg";
  }

  function avatarImage(id) {
    if (!avatars.includes(id)) return $el("span", "avatar-placeholder", "?");
    const img = $el("img", "avatar-image");
    img.src = `assets/images/${id}.webp`;
    img.alt = "Аватар";
    return img;
  }

  function appendMonsterReference(container, monster, own = false) {
    const item = $el(
      "article",
      `reference-item${own ? " own-reference" : ""}`,
    );

    const image = $el("img", "reference-image");
    image.src = monsterImage(monster);
    image.alt = monster.name || "Монстр";
    image.onerror = () => {
      image.hidden = true;
    };

    const info = $el("div", "reference-description");
    info.append($el("strong", "", monster.name || monster.id));

    (monster.categories || []).forEach((id) => {
      const category = state.reference.categories.find(
        (entry) => entry.id === id,
      );

      if (category) {
        info.append(
          $el("p", "", `${category.name}: ${category.habit || ""}`),
        );
      }
    });

    item.append(image, info);
    container.append(item);
  }

  function closeModal(modal, restoreFocus = true) {
    if (!modal || modal.hidden) return;
    modal.hidden = true;
    if (restoreFocus) $(modal.id.replace("-modal", "-button"))?.focus();
  }

  function showModal(modal) {
    document.querySelectorAll(".modal:not([hidden])").forEach(other => closeModal(other, false));
    modal.hidden = false;
    modal.querySelector(".modal-close")?.focus();
  }

  function openReference() {
    const modal = $("reference-modal");
    const content = $("reference-content");
    if (!modal || !content) return;

    if (!modal.hidden) { closeModal(modal); return; }
    clear(content);

    const ownMonster = monsterCard();

    if (ownMonster) {
      content.append($el("h3", "", "ТВОЙ ПЕРСОНАЖ"));
      appendMonsterReference(content, ownMonster, true);
    }

    content.append($el("h3", "", "ОСТАЛЬНЫЕ ПЕРСОНАЖИ"));

    state.reference.monsters
      .filter((monster) => !ownMonster || monster.id !== ownMonster.id)
      .forEach((monster) => appendMonsterReference(content, monster));

    showModal(modal);
  }

  // --------------------------------------------------
  // БЛОКНОТ
  // --------------------------------------------------

  function addNotebookEntry(title, text) {
    if (!text) return;

    state.notebook.unshift({
      title: safe(title, "Запись"),
      text: safe(text),
    });
  }

  function openNotebook() {
    const modal = $("notebook-modal");
    const content = $("notebook-content");
    if (!modal || !content) return;

    if (!modal.hidden) { closeModal(modal); return; }
    clear(content);

    if (!state.notebook.length) {
      content.textContent = "Пока нет записей.";
    }

    state.notebook.forEach((entry) => {
      const item = $el("article", "reference-item");
      item.append(
        $el("strong", "", entry.title),
        $el("p", "", entry.text),
      );
      content.append(item);
    });

    showModal(modal);
  }

  // --------------------------------------------------
  // ВОЗВРАЩЕНИЕ В КОМНАТУ
  // --------------------------------------------------

  function saveToken(data) {
    if (!data?.token || !data?.code) return;

    state.token = data.token;
    state.code = data.code;

    sessionStorage.setItem("hotelToken", data.token);
    sessionStorage.setItem("hotelCode", data.code);
  }

  function tryRejoin() {
    const token = sessionStorage.getItem("hotelToken");
    const code = sessionStorage.getItem("hotelCode");

    if (token && code) {
      state.token = token;
      state.code = code;
      emit("rejoin", { code, token });
    }
  }
    // --------------------------------------------------
  // ВХОД
  // --------------------------------------------------

  function initLogin() {
    const savedNick =
      localStorage.getItem("monsterHotelNick") ||
      localStorage.getItem("hotel_nick") ||
      "";

    if ($("nick-input")) $("nick-input").value = savedNick;

    $("enter-button")?.addEventListener("click", () => {
      showScreen("login-screen");
    });

    $("create-room-button")?.addEventListener("click", () => {
      const nick = $("nick-input").value.trim().slice(0, 12);

      if (!nick) {
        showError("Сначала введи своё имя.");
        return;
      }

      localStorage.setItem("monsterHotelNick", nick);
      emit("create_room", { nick });
    });

    $("join-room-button")?.addEventListener("click", () => {
      const nick = $("nick-input").value.trim().slice(0, 12);
      const code = $("code-input").value.trim().toUpperCase();

      if (!nick) {
        showError("Сначала введи своё имя.");
        return;
      }

      if (!/^[A-HJ-NP-Z]{4}$/.test(code)) {
        showError("Код комнаты — четыре латинские буквы.");
        return;
      }

      localStorage.setItem("monsterHotelNick", nick);
      emit("join_room", { code, nick });
    });

    $("code-input")?.addEventListener("input", (event) => {
      event.target.value = event.target.value
        .toUpperCase()
        .replace(/[^A-HJ-NP-Z]/g, "")
        .slice(0, 4);
    });

    $("copy-code-button")?.addEventListener("click", async () => {
      try {
        if (navigator.clipboard && window.isSecureContext) await navigator.clipboard.writeText($("room-code").textContent);
      else { const field = $el("textarea"); field.value = $("room-code").textContent; document.body.append(field); field.select(); const copied = document.execCommand("copy"); field.remove(); if (!copied) throw new Error("copy"); }
        $("copy-code-button").textContent = "Скопировано!";
      } catch {
        showError("Не удалось скопировать код. Скопируй его вручную.");
      }
    });

    // Для теста разрешаем хосту запускать игру с 2 игроками.
    // Надпись в лобби при этом остаётся «4–8 игроков».
    $("start-game-button")?.addEventListener("click", () => {
      if (state.room?.hostId !== state.myId) return;

      if (players().length < 2) {
        showError("Для теста нужны минимум 2 игрока.");
        return;
      }

      emit("start_game");
    });

    $("leave-button")?.addEventListener("click", () => {
      emit("leave_room");
      sessionStorage.removeItem("hotelToken");
      sessionStorage.removeItem("hotelCode");
      location.reload();
    });

    document.querySelectorAll("[data-screen]").forEach((node) => {
      node.addEventListener("click", () => {
        showScreen(node.dataset.screen);
      });
    });
  }

  // --------------------------------------------------
  // ЛОББИ
  // --------------------------------------------------

  function renderLobby(data) {
    state.room = data;

    $("room-code").textContent = data.code || "----";

    const list = $("player-list");
    clear(list);

    const roomPlayers = Array.isArray(data.players) ? data.players : [];

    roomPlayers.forEach((player) => {
      const item = $el("div", "player-item");

      item.append(avatarImage(player.avatar), $el("span", "", `${player.nick || "Гость"}${player.id === state.myId ? " (вы)" : ""}${player.id === data.hostId ? " ★" : ""}`));

      list.append(item);
    });

    const count = $("player-count");
    if (count) {
      count.textContent = `Игроков: ${roomPlayers.length} из 4–8`;
    }

    const isHost = data.hostId === state.myId;
    const start = $("start-game-button");

    const choices = $("avatar-options");
    clear(choices);
    avatars.forEach(id => {
      const button = addButton(choices, "", () => emit("select_character", {characterId: id}), "avatar-choice");
      button.append(avatarImage(id));
      button.setAttribute("aria-label", `Аватар ${avatars.indexOf(id)+1}`);
      button.setAttribute("aria-pressed", String(myPlayer()?.avatar === id));
    });
    start.hidden = !isHost;
    $("host-wait").hidden = isHost;
    start.disabled = !isHost || roomPlayers.length < 2;

    if (!isHost) {
      start.textContent = "Ждём, пока хост начнёт игру";
    } else if (roomPlayers.length < 2) {
      start.textContent = "Нужно ещё 1 игрок для теста";
    } else if (roomPlayers.length < 4) {
      start.textContent = "Начать тестовую игру";
    } else {
      start.textContent = "Начать игру";
    }

    if (state.phase !== "lobby") resetGameUI();
    state.phase = "lobby";
    state.round = 0;
    state.chatAllowed = false;
    state.alive = true;

    showScreen("lobby-screen");
  }

  function resetGameUI() {
    state.card = null; state.notebook = []; state.dateView = null; state.pendingClue = false; state.voteSummary = ""; state.morningReceived = false; state.lastChatAt = 0;
    clear($("round-banner")); clear($("chat-messages")); clear($("vote-summary"));
    $("vote-summary").hidden = true; $("round-banner").hidden = true;
    stopTimer(); resetDateTurn();
  }

  function handleRoomUpdate(data = {}) {
    state.room = data;

    const self = players().find((player) => player.id === state.myId);

    if (self) {
      state.alive = self.alive !== false;
    }

    if (data.phase === "lobby") {
      renderLobby(data);
      return;
    }

    if (data.phase === "game_over" && state.phase === "game_over") {
      $("play-again-button").hidden = data.hostId !== state.myId;
      $("final-wait").hidden = data.hostId === state.myId;
    }
    if (!state.alive && !["game_over", "starting"].includes(state.phase)) {
      showGhostScreen();
      return;
    }

    updateChatVisibility();
  }

  // --------------------------------------------------
  // КАРТОЧКА ПЕРСОНАЖА
  // --------------------------------------------------

  function renderRoleCard() {
    if (!state.card) return;

    const monster = monsterCard();
    const grid = $("character-grid");
    clear(grid);

    if (monster && grid) {
      const card = $el("article", "character-card selected");
      const image = $el("img", "character-image");

      image.alt = monster.name || "Персонаж";
      image.src = monsterImage(monster);

      image.onerror = () => {
        image.hidden = true;
        card.classList.add("no-image");
      };

      card.append(image);

      grid.append(card);
    }

    $("selected-character-label").textContent =
      isHunter()
        ? `Ты охотник. Твоё прикрытие: ${monster?.name || "неизвестно"}`
        : `Ты — ${monster?.name || "монстр"}`;

    showScreen("characters-screen");
    // Карточка остаётся до следующей серверной фазы.
  }

  // --------------------------------------------------
  // НАЧАЛО РАУНДА
  // --------------------------------------------------

  function renderRoundStart(data = {}) {
    state.round = data.round || state.round;
    state.dateView = null; state.pendingClue = false; state.morningReceived = false;
    $("vote-summary").hidden = true;

    const banner = $("round-banner");
    if (!banner) return;

    clear(banner);
    banner.hidden = false;

    banner.append($el("h2", "", `РАУНД ${state.round}`));

    if (data.theme && data.word) {
      banner.append(
        $el("p", "", `${data.theme} — ${data.word}`),
      );

      addNotebookEntry(
        "Слово раунда",
        `${data.theme} — ${data.word}`,
      );

      updateUtilityButtons();
      return;
    }

    if (Array.isArray(data.themeOptions) && data.themeOptions.length) {
      banner.append(
        $el("p", "", "Возможные темы раунда:"),
      );

      const options = $el("div", "theme-options");

      data.themeOptions.forEach((theme) => {
        options.append($el("p", "theme-option", theme));
      });

      banner.append(options);
      updateUtilityButtons();
      return;
    }

    banner.append(
      $el("p", "", "Ожидаем данные раунда от сервера."),
    );

    updateUtilityButtons();
  }

  // --------------------------------------------------
  // ФАЗЫ
  // --------------------------------------------------

  function handlePhase(data = {}) {
    stopRoleTimer();

    if (data.name === "starting") { resetGameUI(); state.alive = true; }
    state.phase = data.name || state.phase;
    state.round = data.round ?? state.round;

    state.chatAllowed = ["discussion", "vote"].includes(state.phase);

    if (data.seconds != null) {
      const timerTarget = "timer";
      startTimer(data.seconds, timerTarget);
    } else {
      stopTimer();
    }

    setBodyState();

    if (!state.alive && !["starting", "lobby", "game_over"].includes(state.phase)) { showGhostScreen(); return; }
    if (state.phase === "lobby") { if (state.room) renderLobby(state.room); return; }
    if (state.phase === "roles") {
      if (state.card) renderRoleCard();
      return;
    }

    if (state.phase === "starting") {
      $("phase-number").textContent = `РАУНД ${state.round}`;
      $("phase-message").textContent = "Игра начинается";
      $("phase-message").classList.add("starting-message");
      showScreen("phase-screen");
      return;
    }

    $("phase-message").classList.remove("starting-message");

    if (state.phase === "dates") {
      $("phase-number").textContent = `РАУНД ${state.round}`;
      $("phase-message").textContent = "Подбираем пары...";
      showScreen(state.dateView || "phase-screen");
      return;
    }

    if (state.phase === "clues") {
      $("phase-number").textContent = `РАУНД ${state.round}`;
      $("phase-message").textContent = "Ожидаем улики...";
      showScreen(state.pendingClue ? "clue-screen" : "phase-screen");
      return;
    }

    if (state.phase === "discussion") {
      renderDiscussion();
      return;
    }

    if (state.phase === "vote") {
      renderVote();
      return;
    }

    if (state.phase === "night") {
      renderNight();
      return;
    }

    if (state.phase === "morning") {
      if (!state.morningReceived) $("morning-message").textContent = "Отель просыпается...";
      showScreen("morning-screen");
      return;
    }

    if (state.phase === "game_over") { stopTimer(); return; }
  }

  // --------------------------------------------------
  // СВИДАНИЕ
  // --------------------------------------------------

  function resetDateTurn() {
    state.currentQuestion = null;
    state.currentTurn = null;
    state.canAnswer = false;

    clear($("question-options"));

    const form = $("answer-form");
    const input = $("answer-input");

    if (form) form.hidden = true;

    if (input) {
      input.value = "";
      input.disabled = true;
    }

    if ($("blocked-message")) {
      $("blocked-message").hidden = true;
    }

    updateAnswerCounter();
  }

  function renderDate(data = {}) {
    if (!state.alive) return;
    state.dateView = data.bar ? "bar-screen" : "date-screen";
    if (data.bar) {
      renderBar();
      return;
    }

    state.partnerId = data.partnerId || null;
    state.expectedAskerId = data.firstAskerId || null;

    resetDateTurn();

    $("date-title").textContent = "Ваш столик";
    $("date-partner").textContent =
      `Партнёр: ${safe(data.partnerNick, playerName(data.partnerId))}`;

    const partner = players().find(p => p.id === data.partnerId);
    $("date-partner").prepend(avatarImage(partner?.avatar));
    clear($("date-feed"));
    $("date-round").textContent =
      `РАУНД ${state.round} · СВИДАНИЕ`;

    addDateFeed(
      data.firstAskerId === state.myId
        ? "Ты задаёшь первый вопрос."
        : "Ожидаем вопроса от партнёра.",
    );

    showScreen("date-screen");
  }

  function addDateFeed(text, author = "", silent = false) {
    const feed = $("date-feed");
    if (!feed) return;

    const item = $el(
      "div",
      `feed-item${silent ? " silent-answer" : ""}`,
    );

    if (author) {
      item.append($el("strong", "", `${author}: `));
    }

    item.append(document.createTextNode(text));
    feed.append(item);
    feed.scrollTop = feed.scrollHeight;
  }

  // --------------------------------------------------
  // БАР
  // --------------------------------------------------

  function renderBar() {
    const container = $("bar-players");
    clear(container);

    alivePlayers()
      .filter((player) => player.id !== state.myId)
      .forEach((player) => {
        addButton(container, player.nick || "Игрок", () => {
          emit("bar_pick", { targetId: player.id });

          container.querySelectorAll("button").forEach((button) => {
            button.disabled = true;
          });
        });
      });

    showScreen("bar-screen");
  }

  // --------------------------------------------------
  // ВОПРОСЫ И СМЕНА ХОДА
  // --------------------------------------------------

  function isMyTurn(turn) {
    if (turn === state.myId) return true;

    if (turn && typeof turn === "object") {
      const id = turn.playerId || turn.askerId || turn.id;
      if (id) return id === state.myId;
    }

    return state.expectedAskerId === state.myId;
  }

  function showWaitingForPartner() {
    clear($("question-options"));

    state.currentTurn = null;
    state.canAnswer = false;

    $("answer-form").hidden = true;
    $("answer-input").disabled = true;

    addDateFeed("Ожидаем вопроса партнёра.");
    showScreen("date-screen");
  }

  function renderQuestionOptions(data = {}) {
    const container = $("question-options");
    clear(container);

    state.currentTurn = data.turn;
    state.expectedAskerId = state.myId;
    state.canAnswer = false;

    $("answer-form").hidden = true;
    $("answer-input").disabled = true;

    if (!isMyTurn(data.turn)) {
      showWaitingForPartner();
      return;
    }

    const options = Array.isArray(data.options)
      ? data.options.slice(0, 3)
      : [];

    if (!options.length) {
      addDateFeed("Ожидаем варианты вопросов.");
      showScreen("date-screen");
      return;
    }

    addDateFeed("Выбери вопрос для партнёра.");

    options.forEach((option) => {
      addButton(container, option.text || "Вопрос", () => {
        if (!isMyTurn(state.currentTurn)) return;

        emit("pick_question", { id: option.id });

        container.querySelectorAll("button").forEach((button) => {
          button.disabled = true;
        });

        state.currentTurn = null;
        state.canAnswer = false;
      });
    });

    showScreen("date-screen");
  }
    function handleQuestion(data = {}) {
    state.currentQuestion = data;
    state.canAnswer = data.askerId !== state.myId;

    if (data.askerId === state.myId) {
      state.expectedAskerId = state.partnerId;
    } else {
      state.expectedAskerId = state.myId;
    }

    clear($("question-options"));

    addDateFeed(
      safe(data.text, "Вопрос"),
      data.askerId === state.myId
        ? "Ты спросил"
        : playerName(data.askerId),
    );

    const form = $("answer-form");
    const input = $("answer-input");
    if (!form || !input) return;

    if (state.canAnswer) {
      form.hidden = false;
      input.disabled = false;
      input.value = "";
      $("blocked-message").hidden = true;
      updateAnswerCounter();
    } else {
      form.hidden = true;
      input.disabled = true;
      addDateFeed("Ожидаем ответ партнёра.");
    }

    showScreen("date-screen");
  }

  function updateAnswerCounter() {
    if ($("answer-counter") && $("answer-input")) {
      $("answer-counter").textContent =
        `${$("answer-input").value.length} / 100`;
    }
  }

  function handleAnswerShown(data = {}) {
    const author =
      data.fromId === state.myId ? "Ты" : playerName(data.fromId);

    addDateFeed(
      safe(data.text, "Ответ отсутствует."),
      author,
      data.silent === true,
    );

    if (data.silent) {
      addDateFeed("Ответ не был услышан.", "Бармен", true);
    }

    addNotebookEntry(
      "Ответ на свидании",
      `${safe(data.text)}${data.silent ? " (не услышан)" : ""}`,
    );

    $("answer-form").hidden = true;
    $("answer-input").disabled = true;

    state.canAnswer = false;
    state.currentQuestion = null;
    state.currentTurn = null;

    showScreen("date-screen");
  }

  function handleBlocked(data = {}) {
    if (["discussion", "vote"].includes(state.phase)) { showError(data.reason || "Сообщение не принято"); return; }
    if (state.phase !== "dates" || !state.currentQuestion) return;
    state.canAnswer = state.currentQuestion.askerId !== state.myId;
    $("blocked-message").textContent = "Бармен закашлялся и не расслышал. Попробуй ответить иначе.";

    $("blocked-message").hidden = false;

    if (state.canAnswer && state.currentQuestion) {
      $("answer-form").hidden = false;
      $("answer-input").disabled = false;
    } else {
      $("answer-form").hidden = true;
      $("answer-input").disabled = true;
    }

    showScreen("date-screen");
  }

  // --------------------------------------------------
  // УЛИКИ О ПЕРСОНАЖЕ
  // --------------------------------------------------

   function handleClue(data = {}) {
    const text = safe(data.text, "Улика получена.");

    // Иконка лупы
    const icon = document.createElement("img");
    icon.src = "assets/images/lupa.webp";
    icon.alt = "";
    icon.className = "clue-icon";

    // Откуда улика — по-русски
    const sources = { date: "свидание", bar: "бармен", spy: "слежка" };
    const source = sources[data.source] || "неизвестно";

    clear($("clue-card"));

    $("clue-card").append(
      icon,                                   // ← вот этого не хватало
      $el("h2", "", "Новая улика о персонаже"),
      $el("p", "", text),
      $el("small", "", `Источник: ${source}`),
    );

    addNotebookEntry(`Улика: ${data.aboutNick || playerName(data.aboutId)} · раунд ${data.round || state.round}`, text);
    $("clue-card").prepend($el("p", "", `О ком: ${data.aboutNick || playerName(data.aboutId)}`));
    if (data.source === "date" && state.phase === "dates") state.pendingClue = true;
    if (!state.alive) return;
    if (state.phase === "clues" || (state.phase === "dates" && ["date", "bar"].includes(data.source))) showScreen("clue-screen");
    if (data.source === "spy" && state.phase === "night") $("night-message").textContent = `Улика: ${text}`;
  }

  // --------------------------------------------------
  // ГОЛОСОВАНИЕ
  // --------------------------------------------------

  function renderVote() {
    state.phase = "vote";
    state.chatAllowed = true;

    clear($("vote-players"));
    clear($("vote-results"));

    alivePlayers()
      .filter((player) => player.id !== state.myId)
      .forEach((player) => {
        addButton($("vote-players"), player.nick, () => {
          submitVote(player.id);
        });
      });

    $("skip-vote").disabled = false;
    $("skip-vote").onclick = () => submitVote("skip");

    showScreen("vote-screen");
  }

  function submitVote(targetId) {
    emit("vote", { targetId });

    $("vote-players")
      ?.querySelectorAll("button")
      .forEach((button) => {
        button.disabled = true;
      });

    $("skip-vote").disabled = true;
  }

  function renderVoteResult(data = {}) {
    clear($("vote-results"));

    (data.votes || []).forEach((vote) => {
      $("vote-results").append(
        $el(
          "p",
          "",
          `${playerName(vote.from)} → ${
            vote.to ? playerName(vote.to) : "Пропуск"
          }`,
        ),
      );
    });

    $("vote-results").append(
      $el(
        "h3",
        "",
        data.evictedId
          ? `Выселен: ${playerName(data.evictedId)}`
          : "Никто не выселен",
      ),
    );

    if (data.card) {
      $("vote-results").append(
        $el(
          "p",
          "",
          `Открытая карточка: ${
            data.card.monster?.name ||
            data.card.cover?.name ||
            data.card.role ||
            "неизвестно"
          }`,
        ),
      );
    }

    $("vote-summary").textContent = Array.from($("vote-results").children).map(n => n.textContent).join("\n");
    $("vote-summary").hidden = false;
    if (state.alive) showScreen("vote-screen");
  }

  // --------------------------------------------------
  // НОЧЬ
  // --------------------------------------------------

  function renderNight() {
    state.phase = "night";
    state.chatAllowed = false;

    $("night-message").textContent = "Отель спит";
    clear($("night-actions"));

    if (!isHunter() || !state.alive) {
      showScreen("night-screen");
      return;
    }

    const targets = alivePlayers().filter(
      (player) => player.id !== state.myId,
    );

    if (state.round % 2 === 0) {
      targets.forEach((player) => {
        addButton(
          $("night-actions"),
          `Следить: ${player.nick}`,
          () => {
            emit("spy", { targetId: player.id });

            $("night-actions")
              .querySelectorAll("button")
              .forEach((button) => {
                button.disabled = true;
              });
          },
        );
      });
    }
    {
      const targetLabel = $el("label", "", "Цель охоты");
      const target = $el("select", "game-select");

      targets.forEach((player) => {
        const option = $el("option", "", player.nick);
        option.value = player.id;
        target.append(option);
      });

      const monsterLabel = $el("label", "", "Какой это монстр?");
      const monster = $el("select", "game-select");

      state.reference.monsters.forEach((entry) => {
        const option = $el("option", "", entry.name || entry.id);
        option.value = entry.id;
        monster.append(option);
      });

      $("night-actions").append(
        targetLabel,
        target,
        monsterLabel,
        monster,
      );

      addButton($("night-actions"), "Отправить охоту", () => {
        if (!target.value || !monster.value) {
          showError("Выбери цель и монстра.");
          return;
        }

        emit("hunt", {
          targetId: target.value,
          monsterId: monster.value,
        });

        $("night-actions")
          .querySelectorAll("button")
          .forEach((button) => {
            button.disabled = true;
          });
      });
    }

    showScreen("night-screen");
  }

  // --------------------------------------------------
  // УТРО
  // --------------------------------------------------

  function handleMorning(data = {}) {
    state.morningReceived = true;
    const message = $("morning-message");
    clear(message);

    if (data.caughtId) {
      message.append(
        $el("p", "", `Ночью пойман игрок: ${playerName(data.caughtId)}.`),
      );
    } else {
      message.append($el("p", "", "Ночью никто не был пойман."));
    }

    if (data.attemptedId) {
      message.append(
        $el("p", "", `Цель охоты: ${playerName(data.attemptedId)}.`),
      );
    }

    if (data.card) {
      message.append(
        $el(
          "p",
          "",
          `Карточка: ${
            data.card.monster?.name ||
            data.card.cover?.name ||
            data.card.role ||
            "неизвестно"
          }`,
        ),
      );
    }

    if (state.alive) showScreen("morning-screen");
  }

  function handleAlibi(data = {}) {
    const text = `${safe(data.nick, "Игрок")} — не охотник (алиби).`;
    addNotebookEntry(`Алиби · раунд ${data.round || state.round}`, text);
    if (["night", "morning"].includes(state.phase)) $("morning-message").append($el("p", "", text));
  }

  // --------------------------------------------------
  // ПРИЗРАК
  // --------------------------------------------------

  function showGhostScreen() {
    state.chatAllowed = false;

    $("ghost-content").textContent =
      "Ты выбыл из игры и можешь наблюдать за ходом партии.";

    showScreen("ghost-screen");
  }

  // --------------------------------------------------
  // КОНЕЦ ИГРЫ
  // --------------------------------------------------

  function handleGameOver(data = {}) {
    state.phase = "game_over";
    $("vote-summary").hidden = true;
    state.chatAllowed = false;

    stopTimer();
    stopRoleTimer();

    clear($("game-over-result"));
    clear($("all-cards"));

    $("game-over-result").append(
      $el(
        "h2",
        "",
        data.winner === "monsters"
          ? "Победили монстры!"
          : "Победил охотник!",
      ),
    );

    if (data.reason) {
      $("game-over-result").append($el("p", "", data.reason));
    }

    Object.values(data.cards || {}).forEach((card) => {
      const identity =
        card.monster?.name ||
        card.cover?.name ||
        card.role ||
        "Роль неизвестна";

      $("all-cards").append(
        $el(
          "div",
          "player-item",
          `${card.nick || "Игрок"} — ${card.role === "hunter" ? "Охотник (прикрытие: " + identity + ")" : identity}`,
        ),
      );
    });

    if (data.themes?.length) {
      $("game-over-result").append(
        $el("p", "", `Темы: ${data.themes.join(", ")}`),
      );
    }

    $("play-again-button").hidden = state.room?.hostId !== state.myId;
    $("final-wait").hidden = state.room?.hostId === state.myId;
    showScreen("game-over-screen");
  }

  // --------------------------------------------------
  // SOCKET.IO
  // --------------------------------------------------

  function initSocket() {
    if (!socket) {
      showError("Socket.IO не загрузился. Проверь сервер.");
      return;
    }

    socket.on("connect", () => {
      state.myId = socket.id;
      hideError();
      tryRejoin();
    });

    socket.on("connect_error", () => {
      showError("Не удалось подключиться к серверу.");
    });

    socket.on("disconnect", () => {
      state.room = null;
      state.card = null;
      state.phase = "login";
      state.chatAllowed = false;

      resetDateTurn();
      stopTimer();
      stopRoleTimer();

      showScreen("login-screen");
      showError("Соединение с сервером потеряно.");
    });

    socket.on("error_msg", (message) => {
      showError(
        typeof message === "string" ? message : "Ошибка сервера.",
      );
    });

    socket.on("rejoin_failed", (message) => {
      sessionStorage.removeItem("hotelToken");
      sessionStorage.removeItem("hotelCode");

      showScreen("welcome-screen");
      showError(message || "Не удалось вернуться в комнату.");
    });

    socket.on("your_token", saveToken);
    socket.on("room_update", handleRoomUpdate);

    socket.on("your_card", (card) => {
      state.card = card;
      if (state.phase === "roles") renderRoleCard();
    });

    socket.on("phase", handlePhase);
    socket.on("round_start", renderRoundStart);
    socket.on("date_start", renderDate);
    socket.on("question_options", renderQuestionOptions);
    socket.on("question", handleQuestion);
    socket.on("answer_shown", handleAnswerShown);
    socket.on("blocked", handleBlocked);
    socket.on("clue", handleClue);

    socket.on("chat_message", (data) => {
      console.log("Получено chat_message:", data);
      appendChatMessage(data);
    });

    socket.on("vote_result", renderVoteResult);
    socket.on("morning", handleMorning);
    socket.on("alibi", handleAlibi);
    socket.on("game_over", handleGameOver);
  }

  // --------------------------------------------------
  // КНОПКИ И ФОРМЫ
  // --------------------------------------------------

  function initControls() {
    initLogin();

    $("chat-form")?.addEventListener("submit", sendChat);

    $("answer-input")?.addEventListener("input", updateAnswerCounter);

    $("answer-form")?.addEventListener("submit", (event) => {
      event.preventDefault();

      if (
        !state.canAnswer ||
        !state.currentQuestion ||
        state.currentQuestion.askerId === state.myId
      ) {
        return;
      }

      const text = $("answer-input").value.trim().slice(0, 100);
      if (!text) return;

      emit("answer", { text });

      state.canAnswer = false;
      $("answer-form").hidden = true;
      $("answer-input").disabled = true;
    });

    $("clue-continue")?.addEventListener("click", () => {
      if (state.phase === "dates" && state.dateView === "bar-screen") { $("bar-players").querySelectorAll("button").forEach(b => b.disabled = true); showScreen("bar-screen"); }
      else if (state.phase === "clues" || state.phase === "dates") showScreen("phase-screen");
    });

    $("morning-continue")?.addEventListener("click", () => {
      if (state.phase === "morning") { $("phase-message").textContent = "Ожидаем следующий раунд"; showScreen("phase-screen"); }
    });

    $("notebook-button")?.addEventListener("click", openNotebook);
    $("reference-button")?.addEventListener("click", openReference);

    document.querySelectorAll("[data-close]").forEach((node) => {
      node.addEventListener("click", () => {
        const modal = $(node.dataset.close);
        closeModal(modal);
      });
    });

    document.querySelectorAll(".modal").forEach(modal => {
      modal.addEventListener("click", event => {
        if (event.target === modal) closeModal(modal);
      });
    });
    document.addEventListener("keydown", event => {
      if (event.key === "Escape") {
        document.querySelectorAll(".modal:not([hidden])").forEach(modal => closeModal(modal));
      }
    });

    $("play-again-button")?.addEventListener("click", () => {
      if (state.room?.hostId === state.myId) emit("return_lobby");
    });
  }

  // --------------------------------------------------
  // ЗАПУСК
  // --------------------------------------------------

  async function init() {
    initControls();
    initSocket();
    showScreen("welcome-screen");
    await loadReference();
  }

  init();
})();
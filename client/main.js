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
    errorTimeout: null,
    chatAllowed: false,
    currentQuestion: null,
    currentClue: null,
    notebook: [],
    selectedMonsterId: null,
  };

  const SCREEN_IDS = [
    "welcome-screen",
    "login-screen",
    "lobby-screen",
    "characters-screen",
    "phase-screen",
    "night-screen",
  ];

  const phaseNames = {
    roles: "ТВОЯ КАРТОЧКА",
    dates: "ВРЕМЯ СВИДАНИЙ",
    clues: "ВРЕМЯ УЛИК",
    discussion: "ОБСУЖДЕНИЕ",
    vote: "ГОЛОСОВАНИЕ",
    night: "ОТЕЛЬ СПИТ",
    morning: "НАСТУПИЛО УТРО",
    game_over: "ИГРА ОКОНЧЕНА",
  };

  // --------------------------------------------------
  // БАЗОВЫЕ ФУНКЦИИ
  // --------------------------------------------------

  function showScreen(id) {
    SCREEN_IDS.forEach((screenId) => {
      const screen = $(screenId);
      if (screen) screen.hidden = screenId !== id;
    });
  }

  function showError(message) {
    const box = $("error-message");
    if (!box) return;

    box.textContent = String(message || "Произошла ошибка.");
    box.hidden = false;

    clearTimeout(state.errorTimeout);
    state.errorTimeout = setTimeout(() => {
      box.hidden = true;
    }, 3000);
  }

  function hideError() {
    const box = $("error-message");
    if (box) box.hidden = true;
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) {
      node.textContent = String(text);
    }
    return node;
  }

  function button(text, onClick, className = "game-button") {
    const node = el("button", className, text);
    node.type = "button";
    node.addEventListener("click", onClick);
    return node;
  }

  function emit(eventName, payload) {
    if (!socket || !socket.connected) {
      showError("Нет соединения с сервером.");
      return;
    }
    socket.emit(eventName, payload);
  }

  function safeText(value, fallback = "") {
    if (value === undefined || value === null) return fallback;
    return String(value);
  }

  function clear(node) {
    if (node) node.replaceChildren();
  }

  function getAlivePlayers() {
    return (state.room?.players || []).filter(
      (player) => player.alive !== false,
    );
  }

  function getPlayerName(id) {
    const player = (state.room?.players || []).find((item) => item.id === id);
    return player?.nick || "Игрок";
  }

  function getMyPlayer() {
    return (state.room?.players || []).find(
      (player) => player.id === state.myId,
    );
  }

  function getMonsterFromCard() {
    if (!state.card) return null;
    return state.card.monster || state.card.cover || null;
  }

  function imagePath(fileName) {
    return `assets/images/${fileName}`;
  }

  function makeImage(fileName, alt, className = "") {
    const img = el("img", className);
    img.src = imagePath(fileName);
    img.alt = alt || "";
    img.addEventListener("error", () => {
      img.hidden = true;
    });
    return img;
  }

  // --------------------------------------------------
  // ДОБАВЛЕНИЕ ИГРОВОЙ ОБЛАСТИ
  // --------------------------------------------------

  function ensureGameLayout() {
    const phaseScreen = $("phase-screen");
    if (!phaseScreen) return;

    if (!$("game-area")) {
      const area = el("div", "game-area");
      area.id = "game-area";

      const heading = el("h2", "game-heading");
      heading.id = "game-heading";

      const timer = el("div", "game-timer");
      timer.id = "game-timer";
      timer.hidden = true;

      const content = el("div", "game-content");
      content.id = "game-content";

      const actions = el("div", "game-actions");
      actions.id = "game-actions";

      const chat = createChatPanel();
      chat.id = "game-chat";

      area.append(heading, timer, content, actions, chat);
      phaseScreen.append(area);
    }

    if (!$("global-tools")) {
      const tools = el("div", "global-tools");
      tools.id = "global-tools";

      tools.append(
        button("Блокнот", openNotebook, "small-game-button"),
        button("Справочник", openReference, "small-game-button"),
      );

      document.querySelector(".app")?.append(tools);
    }

    if (!$("game-modal")) {
      const modal = el("div", "game-modal");
      modal.id = "game-modal";
      modal.hidden = true;

      const modalBox = el("div", "game-modal-box");
      const close = button("Закрыть", closeModal, "small-game-button");
      close.classList.add("modal-close");

      const title = el("h2", "modal-title");
      title.id = "modal-title";

      const body = el("div", "modal-body");
      body.id = "modal-body";

      modalBox.append(close, title, body);
      modal.append(modalBox);
      document.querySelector(".app")?.append(modal);

      modal.addEventListener("click", (event) => {
        if (event.target === modal) closeModal();
      });
    }
  }

  function createChatPanel() {
    const panel = el("section", "chat-panel game-chat-panel");

    const heading = el("h3", "chat-header", "ОБЩИЙ ЧАТ");
    const messages = el("div", "chat-messages");
    messages.id = "game-chat-messages";

    const form = el("form", "chat-form");
    const input = el("input");
    input.id = "game-chat-input";
    input.maxLength = 150;
    input.placeholder = "Сообщение...";
    input.autocomplete = "off";

    const send = el("button", "", "➤");
    send.type = "submit";

    form.append(input, send);
    form.addEventListener("submit", sendChatMessage);

    panel.append(heading, messages, form);
    return panel;
  }

  function setGameContent(title, message) {
    ensureGameLayout();

    $("game-heading").textContent = title || "";
    $("game-content").replaceChildren();

    if (message) {
      $("game-content").append(el("p", "game-message", message));
    }

    $("game-actions").replaceChildren();
    $("game-timer").hidden = true;
    $("game-chat").hidden = !state.chatAllowed;

    showScreen("phase-screen");
  }

  function addAction(node) {
    $("game-actions")?.append(node);
  }

  function addGameText(text, className = "game-message") {
    $("game-content")?.append(el("p", className, text));
  }

  function addGameButton(text, callback) {
    addAction(button(text, callback));
  }

  // --------------------------------------------------
  // ТАЙМЕР
  // --------------------------------------------------

  function stopTimer() {
    clearInterval(state.timerInterval);
    state.timerInterval = null;
    state.timerEnd = null;

    const timer = $("game-timer");
    if (timer) {
      timer.hidden = true;
      timer.classList.remove("timer-danger");
    }
  }

  function startTimer(seconds) {
    stopTimer();

    if (!Number.isFinite(Number(seconds))) return;

    const duration = Math.max(0, Number(seconds));
    state.timerEnd = Date.now() + duration * 1000;

    const timer = $("game-timer");
    timer.hidden = false;

    function update() {
      const remaining = Math.max(
        0,
        Math.ceil((state.timerEnd - Date.now()) / 1000),
      );

      timer.textContent = `ОСТАЛОСЬ: ${remaining}`;
      timer.classList.toggle("timer-danger", remaining <= 5);

      if (remaining <= 0) stopTimer();
    }

    update();
    state.timerInterval = setInterval(update, 200);
  }

  // --------------------------------------------------
  // СПРАВОЧНИК И БЛОКНОТ
  // --------------------------------------------------

  async function loadReference() {
    try {
      const response = await fetch("/api/reference");

      if (!response.ok) {
        throw new Error("Не удалось загрузить справочник.");
      }

      const data = await response.json();

      state.reference = {
        monsters: Array.isArray(data.monsters) ? data.monsters : [],
        categories: Array.isArray(data.categories) ? data.categories : [],
      };
    } catch (error) {
      console.error(error);
      showError("Не удалось загрузить справочник.");
    }
  }

  function openModal(title, content) {
    ensureGameLayout();

    $("modal-title").textContent = title;
    $("modal-body").replaceChildren(content);
    $("game-modal").hidden = false;
  }

  function closeModal() {
    const modal = $("game-modal");
    if (modal) modal.hidden = true;
  }

  function openNotebook() {
    const content = el("div", "notebook-list");

    if (!state.notebook.length) {
      content.append(el("p", "", "Пока у тебя нет записей."));
    } else {
      state.notebook.forEach((entry) => {
        const item = el("article", "notebook-entry");
        item.append(el("strong", "", entry.title), el("p", "", entry.text));
        content.append(item);
      });
    }

    openModal("БЛОКНОТ", content);
  }

  function addNotebookEntry(title, text) {
    state.notebook.unshift({
      title: safeText(title, "Запись"),
      text: safeText(text),
    });
  }

  function openReference() {
    const content = el("div", "reference-list");

    const monstersTitle = el("h3", "", "Монстры");
    content.append(monstersTitle);

    state.reference.monsters.forEach((monster) => {
      const item = el("article", "reference-item");
      item.append(
        makeImage(
          monster.sprite || `${monster.id}.png`,
          monster.name,
          "reference-image",
        ),
      );

      const info = el("div");
      info.append(el("strong", "", monster.name || monster.id));

      if (Array.isArray(monster.categories)) {
        info.append(el("p", "", `Категории: ${monster.categories.join(", ")}`));
      }

      item.append(info);
      content.append(item);
    });

    content.append(el("h3", "", "Категории"));

    state.reference.categories.forEach((category) => {
      const item = el("article", "reference-item");
      item.append(
        el("strong", "", category.name || category.id),
        el("p", "", category.habit || ""),
      );

      if (Array.isArray(category.clues)) {
        item.append(el("p", "", `Улики: ${category.clues.join("; ")}`));
      }

      content.append(item);
    });

    openModal("СПРАВОЧНИК", content);
  }

  // --------------------------------------------------
  // ВХОД И СОЗДАНИЕ КОМНАТЫ
  // --------------------------------------------------

  function getNick() {
    const input = $("nick-input");
    const nick = input.value.trim().slice(0, 12);

    if (!nick) {
      showError("Сначала введи своё имя.");
      input.focus();
      return null;
    }

    localStorage.setItem("hotel_nick", nick);
    return nick;
  }

  function initLogin() {
    const savedNick = localStorage.getItem("hotel_nick");
    if (savedNick && $("nick-input")) {
      $("nick-input").value = savedNick;
    }

    $("enter-button")?.addEventListener("click", () => {
      showScreen("login-screen");
    });

    $("create-room-button")?.addEventListener("click", () => {
      const nick = getNick();
      if (!nick) return;
      emit("create_room", { nick });
    });

    $("join-room-button")?.addEventListener("click", () => {
      const nick = getNick();
      if (!nick) return;

      const code = $("code-input").value.trim().toUpperCase();

      if (!/^[A-HJ-NP-Z]{4}$/.test(code)) {
        showError("Код комнаты — четыре латинские буквы.");
        return;
      }

      emit("join_room", { code, nick });
    });

    $("code-input")?.addEventListener("input", (event) => {
      event.target.value = event.target.value
        .toUpperCase()
        .replace(/[^A-HJ-NP-Z]/g, "")
        .slice(0, 4);
    });

    $("copy-code-button")?.addEventListener("click", async () => {
      const code = $("room-code")?.textContent || "";

      try {
        await navigator.clipboard.writeText(code);
        $("copy-code-button").textContent = "Скопировано!";
        setTimeout(() => {
          $("copy-code-button").textContent = "Копировать";
        }, 1500);
      } catch {
        showError("Не удалось скопировать код.");
      }
    });

    $("start-game-button")?.addEventListener("click", () => {
      if (state.room?.hostId !== state.myId) return;
      emit("start_game");
    });

    $("leave-button")?.addEventListener("click", () => {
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
    if (data.phase !== "lobby") return;

    state.phase = "lobby";
    stopTimer();

    $("room-code").textContent = data.code || "----";

    const list = $("player-list");
    clear(list);

    const players = Array.isArray(data.players) ? data.players : [];

    players.forEach((player) => {
      const item = el("div", "player-item");

      let name = player.nick || "Гость";
      if (player.id === state.myId) name += " (вы)";
      if (player.id === data.hostId) name += " ★";
      if (player.alive === false) name += " — выбыл";

      item.textContent = name;
      list.append(item);
    });

    const isHost = data.hostId === state.myId;
    const startButton = $("start-game-button");

    startButton.disabled = !isHost;
    startButton.textContent = isHost
      ? "Начать игру"
      : "Ждём, пока хост начнёт игру";

    let count = $("lobby-player-count");
    if (!count) {
      count = el("p", "lobby-player-count");
      count.id = "lobby-player-count";
      $("player-list").after(count);
    }

    count.textContent = `Игроков: ${players.length} из 4–8`;

    showScreen("lobby-screen");
  }

  // --------------------------------------------------
  // КАРТОЧКА РОЛИ
  // --------------------------------------------------

  function renderRoleCard() {
    if (!state.card) return;

    const monster = getMonsterFromCard();
    const grid = $("character-grid");
    if (!grid) return;

    clear(grid);

    if (monster) {
      const card = el("article", "character-card selected");
      const image = makeImage(
        monster.sprite || `${monster.id}.png`,
        monster.name,
      );
      const name = el("span", "", monster.name || "Персонаж");

      card.append(image, name);
      grid.append(card);
    }

    const label = $("selected-character-label");

    if (state.card.role === "hunter") {
      label.textContent = `Ты охотник. Твоё прикрытие: ${
        monster?.name || "неизвестно"
      }`;
    } else {
      label.textContent = monster?.name
        ? `Ты — ${monster.name}`
        : "Ты — монстр";
    }

    showScreen("characters-screen");
  }

  // --------------------------------------------------
  // СОБЫТИЕ PHASE
  // --------------------------------------------------

  function handlePhase(data = {}) {
    const name = data.name || "";
    state.phase = name;

    if (data.round) state.round = data.round;

    state.chatAllowed = name === "discussion" || name === "vote";

    if (name === "roles") {
      renderRoleCard();
    } else if (name === "night") {
      renderNight();
    } else if (name === "dates") {
      setGameContent("ВРЕМЯ СВИДАНИЙ", "Ожидаем начало свидания...");
    } else if (name === "clues") {
      setGameContent("ВРЕМЯ УЛИК", "Изучай улики и делай записи.");
    } else if (name === "discussion") {
      setGameContent("ОБСУЖДЕНИЕ", "Обсудите, кто может быть охотником.");
    } else if (name === "vote") {
      renderVote();
    } else if (name === "morning") {
      setGameContent("НАСТУПИЛО УТРО", "Отель просыпается...");
    } else if (name === "game_over") {
      setGameContent("ИГРА ОКОНЧЕНА", "Подводим итоги...");
    } else {
      setGameContent(phaseNames[name] || "ИГРА", "");
    }

    if (data.seconds !== undefined) {
      startTimer(data.seconds);
    }
  }

  // --------------------------------------------------
  // ROUND_START
  // --------------------------------------------------

  function handleRoundStart(data = {}) {
    if (data.round) state.round = data.round;

    const content = el("div", "round-info");
    content.append(el("h2", "", `РАУНД ${state.round}`));

    if (data.theme || data.word) {
      content.append(
        el("p", "", `Тема: ${safeText(data.theme, "—")}`),
        el("p", "", `Твоё слово: ${safeText(data.word, "—")}`),
      );

      addNotebookEntry(
        `Раунд ${state.round}`,
        `Тема: ${safeText(data.theme)}. Слово: ${safeText(data.word)}`,
      );
    } else if (Array.isArray(data.themeOptions)) {
      content.append(el("p", "", "Варианты темы:"));

      data.themeOptions.forEach((theme) => {
        content.append(el("div", "theme-option", theme));
      });
    }

    setGameContent(`РАУНД ${state.round}`, "");
    $("game-content").append(content);
  }

  // --------------------------------------------------
  // СВИДАНИЕ
  // --------------------------------------------------

  function handleDateStart(data = {}) {
    if (data.bar) {
      renderBar();
      return;
    }

    const partner = safeText(data.partnerNick, "Партнёр");
    setGameContent("СВИДАНИЕ", `Твой партнёр: ${partner}`);

    addNotebookEntry("Свидание", `Партнёр: ${partner}`);

    if (data.firstAskerId === state.myId) {
      addGameText("Ты задаёшь первый вопрос.");
    } else {
      addGameText("Ждём вопроса от партнёра.");
    }
  }

  // --------------------------------------------------
  // БАР
  // --------------------------------------------------

  function renderBar() {
    setGameContent("БАР ОТЕЛЯ", "Выбери живого гостя, чтобы получить улику.");

    getAlivePlayers()
      .filter((player) => player.id !== state.myId)
      .forEach((player) => {
        addGameButton(player.nick, () => {
          emit("bar_pick", { targetId: player.id });
        });
      });
  }

  // --------------------------------------------------
  // ВОПРОСЫ
  // --------------------------------------------------

  function handleQuestionOptions(data = {}) {
    setGameContent("ВЫБЕРИ ВОПРОС", "Выбери один из трёх вопросов.");

    const options = Array.isArray(data.options) ? data.options : [];

    options.forEach((option) => {
      addGameButton(option.text || "Вопрос", () => {
        emit("pick_question", { id: option.id });
      });
    });
  }

  function handleQuestion(data = {}) {
    state.currentQuestion = data;

    setGameContent("ВОПРОС", safeText(data.text, "Вопрос не найден."));

    if (data.askerId !== state.myId) {
      const form = el("form", "answer-form");
      const input = el("input");
      input.maxLength = 100;
      input.placeholder = "Твой ответ...";
      input.required = true;

      const counter = el("span", "answer-counter", "0 / 100");
      input.addEventListener("input", () => {
        counter.textContent = `${input.value.length} / 100`;
      });

      const submit = el("button", "game-button", "Ответить");
      submit.type = "submit";

      form.append(input, counter, submit);
      form.addEventListener("submit", (event) => {
        event.preventDefault();

        const text = input.value.trim().slice(0, 100);
        if (!text) return;

        emit("answer", { text });
        input.disabled = true;
        submit.disabled = true;
      });

      $("game-content").append(form);
    } else {
      addGameText("Ждём ответ партнёра.");
    }
  }

  function handleAnswerShown(data = {}) {
    const author = getPlayerName(data.fromId);
    const answer = safeText(data.text, "Ответ пуст.");

    setGameContent("ОТВЕТ", `${author}: ${answer}`);

    if (data.silent) {
      $("game-content").append(
        el("p", "silent-answer", "Ответ не был услышан."),
      );
    }

    addNotebookEntry(
      "Ответ на свидании",
      `${author}: ${answer}${data.silent ? " (не услышан)" : ""}`,
    );
  }

  function handleBlocked(data = {}) {
    const oldInput = $("game-content")?.querySelector(".answer-form input");
    const oldValue = oldInput?.value || "";

    setGameContent("ОТВЕТ НЕ ПРИНЯТ", "Бармен закашлялся и не расслышал.");

    const form = el("form", "answer-form");
    const input = el("input");
    input.maxLength = 100;
    input.value = oldValue;
    input.placeholder = "Попробуй ответить иначе...";
    input.required = true;

    const counter = el("span", "answer-counter");
    counter.textContent = `${input.value.length} / 100`;

    input.addEventListener("input", () => {
      counter.textContent = `${input.value.length} / 100`;
    });

    const submit = el("button", "game-button", "Отправить снова");
    submit.type = "submit";

    form.append(input, counter, submit);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const text = input.value.trim().slice(0, 100);
      if (text) emit("answer", { text });
    });

    $("game-content").append(form);
  }

  // --------------------------------------------------
  // УЛИКИ
  // --------------------------------------------------

  function handleClue(data = {}) {
    state.currentClue = data;

    const who = safeText(data.aboutNick, "Гость");
    const text = safeText(data.text, "Улика не найдена.");

    setGameContent("НОВАЯ УЛИКА", `${who}: ${text}`);

    const sourceNames = {
      date: "Свидание",
      bar: "Бар",
      spy: "Слежка",
    };

    addGameText(
      `Источник: ${sourceNames[data.source] || "Неизвестно"}`,
      "clue-source",
    );

    addAction(
      button("Записать в блокнот", () => {
        addNotebookEntry(`Улика: ${who}`, text);
        showError("Запись добавлена в блокнот.");
      }),
    );

    addNotebookEntry(`Улика: ${who}`, text);
  }

  // --------------------------------------------------
  // ЧАТ
  // --------------------------------------------------

  function sendChatMessage(event) {
    event.preventDefault();

    if (!state.chatAllowed) {
      showError("Чат доступен только во время обсуждения и голосования.");
      return;
    }

    const input = $("game-chat-input");
    const text = input.value.trim().slice(0, 150);

    if (!text) return;

    emit("chat", { text });
    input.value = "";
  }

  function appendChatMessage(data = {}) {
    if (!state.chatAllowed) return;

    const container = $("game-chat-messages");
    if (!container) return;

    const item = el(
      "div",
      `chat-message${data.fromId === state.myId ? " mine" : ""}`,
    );

    item.append(
      el("strong", "chat-author", data.nick || getPlayerName(data.fromId)),
      el("span", "chat-text", data.text || ""),
    );

    container.append(item);
    container.scrollTop = container.scrollHeight;
  }

  // --------------------------------------------------
  // ГОЛОСОВАНИЕ
  // --------------------------------------------------

  function renderVote() {
    state.chatAllowed = true;

    setGameContent("ГОЛОСОВАНИЕ", "Выбери игрока, которого хочешь исключить.");

    getAlivePlayers()
      .filter((player) => player.id !== state.myId)
      .forEach((player) => {
        addGameButton(player.nick, () => {
          emit("vote", { targetId: player.id });
        });
      });

    addGameButton("Пропустить голосование", () => {
      emit("vote", { targetId: "skip" });
    });

    $("game-chat").hidden = false;
  }

  function handleVoteResult(data = {}) {
    state.chatAllowed = false;

    const content = el("div", "vote-result");

    const votes = Array.isArray(data.votes) ? data.votes : [];

    content.append(el("h3", "", "РЕЗУЛЬТАТЫ ГОЛОСОВАНИЯ"));

    votes.forEach((vote) => {
      const from = getPlayerName(vote.from);
      const to = vote.to ? getPlayerName(vote.to) : "Пропуск";
      content.append(el("p", "", `${from} → ${to}`));
    });

    if (data.evictedId) {
      content.append(
        el(
          "p",
          "evicted-player",
          `Из отеля исключён: ${getPlayerName(data.evictedId)}`,
        ),
      );
    } else {
      content.append(el("p", "", "Никто не исключён."));
    }

    if (data.card) {
      content.append(el("p", "", `Карточка: ${JSON.stringify(data.card)}`));
    }

    setGameContent("ИТОГИ ГОЛОСОВАНИЯ", "");
    $("game-content").append(content);
  }

  // --------------------------------------------------
  // НОЧЬ / ОХОТНИК
  // --------------------------------------------------

  function renderNight() {
    state.phase = "night";
    state.chatAllowed = false;

    setGameContent("ОТЕЛЬ СПИТ", "Наступила ночь.");

    const monster = getMonsterFromCard();

    if (monster) {
      $("game-content").append(
        makeImage(
          monster.sprite || `${monster.id}.png`,
          monster.name,
          "night-role-image",
        ),
      );
    }

    if (state.card?.role !== "hunter") {
      addGameText("Оставайся в номере до утра.");
      return;
    }

    addGameText("Выбери действие.");

    const alive = getAlivePlayers().filter(
      (player) => player.id !== state.myId,
    );

    if (state.round % 2 === 0) {
      addGameText("В этот раунд можно следить за игроком вместо охоты.");

      alive.forEach((player) => {
        addGameButton(`Следить: ${player.nick}`, () => {
          emit("spy", { targetId: player.id });
        });
      });
    }

    const monsters = state.reference.monsters || [];

    if (!monsters.length) {
      addGameText("Список монстров пока не загружен.");
      return;
    }

    const targetLabel = el("label", "night-select-label", "Цель охоты");
    const targetSelect = el("select", "game-select");

    alive.forEach((player) => {
      const option = el("option", "", player.nick);
      option.value = player.id;
      targetSelect.append(option);
    });

    const monsterLabel = el("label", "night-select-label", "Монстр");
    const monsterSelect = el("select", "game-select");

    monsters.forEach((monster) => {
      const option = el("option", "", monster.name || monster.id);
      option.value = monster.id;
      monsterSelect.append(option);
    });

    $("game-content").append(
      targetLabel,
      targetSelect,
      monsterLabel,
      monsterSelect,
    );

    addGameButton("Отправить охоту", () => {
      if (!targetSelect.value || !monsterSelect.value) {
        showError("Выбери цель и монстра.");
        return;
      }

      emit("hunt", {
        targetId: targetSelect.value,
        monsterId: monsterSelect.value,
      });
    });
  }

  // --------------------------------------------------
  // УТРО И АЛИБИ
  // --------------------------------------------------

  function handleMorning(data = {}) {
    state.chatAllowed = false;

    setGameContent("НАСТУПИЛО УТРО", "");

    if (data.caughtId) {
      addGameText(
        `Охота удалась. Пойман игрок: ${getPlayerName(data.caughtId)}`,
      );
    } else {
      addGameText("Ночью никто не был пойман.");
    }

    if (data.attemptedId) {
      addGameText(`Цель охоты: ${getPlayerName(data.attemptedId)}`);
    }

    if (data.card) {
      addGameText(`Открытая карточка: ${JSON.stringify(data.card)}`);
    }

    if (data.caughtId) {
      addNotebookEntry(
        "Итоги ночи",
        `Пойман игрок: ${getPlayerName(data.caughtId)}`,
      );
    }
  }

  function handleAlibi(data = {}) {
    setGameContent(
      "АЛИБИ",
      `${safeText(data.nick, "Игрок")} получил возможность оправдаться.`,
    );
  }

  // --------------------------------------------------
  // ВЫБЫВШИЙ ИГРОК
  // --------------------------------------------------

  function checkGhostStatus() {
    const me = getMyPlayer();

    if (me && me.alive === false) {
      state.chatAllowed = false;
      setGameContent("ТЫ ПРИЗРАК ОТЕЛЯ", "Ты выбыл из игры.");
      addGameText("Теперь ты можешь наблюдать за ходом партии.");
      return true;
    }

    return false;
  }

  // --------------------------------------------------
  // ФИНАЛ
  // --------------------------------------------------

  function handleGameOver(data = {}) {
    state.phase = "game_over";
    state.chatAllowed = false;
    stopTimer();

    const winners = {
      monsters: "Победили монстры!",
      hunter: "Победил охотник!",
    };

    const content = el("div", "game-over-content");

    content.append(
      el("h2", "", winners[data.winner] || "Игра завершена."),
      el("p", "", safeText(data.reason, "")),
    );

    if (Array.isArray(data.cards)) {
      content.append(el("h3", "", "Карточки игроков"));

      data.cards.forEach((card) => {
        const item = el("article", "result-card");

        const name = card.nick || "Игрок";
        const role = card.role || "Роль неизвестна";
        const monster = card.monster?.name || card.cover?.name || "";

        item.append(
          el("strong", "", name),
          el("p", "", role),
          el("p", "", monster),
        );

        content.append(item);
      });
    }

    if (Array.isArray(data.themes)) {
      content.append(el("h3", "", "Темы партии"));
      data.themes.forEach((theme) => {
        content.append(el("p", "", safeText(theme)));
      });
    }

    setGameContent("ИГРА ОКОНЧЕНА", "");
    $("game-content").append(content);

    addGameButton("Вернуться в лобби", () => {
      location.reload();
    });
  }

  // --------------------------------------------------
  // ОБНОВЛЕНИЕ СОСТОЯНИЯ КОМНАТЫ
  // --------------------------------------------------

  function handleRoomUpdate(data = {}) {
    state.room = data;

    // Лобби показываем только тогда, когда сервер прямо сообщил phase=lobby.
    if (data.phase === "lobby") {
      renderLobby(data);
      return;
    }

    // Во время игры обновляем список игроков и состояние жив/выбыл,
    // но не перебрасываем игрока обратно в лобби.
    checkGhostStatus();
  }

  // --------------------------------------------------
  // ПОДКЛЮЧЕНИЕ SOCKET.IO
  // --------------------------------------------------

  function initSocket() {
    if (!socket) {
      showError("Socket.IO не загрузился. Проверь сервер.");
      return;
    }

    socket.on("connect", () => {
      state.myId = socket.id;
      hideError();
    });

    socket.on("connect_error", () => {
      showError("Не удалось подключиться к серверу.");
    });

    socket.on("disconnect", () => {
      state.room = null;
      state.card = null;
      state.phase = "login";
      state.chatAllowed = false;
      stopTimer();

      showScreen("login-screen");
      showError("Соединение с сервером потеряно.");
    });

    socket.on("error_msg", (message) => {
      showError(typeof message === "string" ? message : "Ошибка сервера.");
    });

    socket.on("room_update", handleRoomUpdate);

    socket.on("your_card", (card) => {
      state.card = card;
      renderRoleCard();
    });

    socket.on("phase", handlePhase);

    socket.on("round_start", handleRoundStart);

    socket.on("date_start", handleDateStart);

    socket.on("question_options", handleQuestionOptions);

    socket.on("question", handleQuestion);

    socket.on("answer_shown", handleAnswerShown);

    socket.on("blocked", handleBlocked);

    socket.on("clue", handleClue);

    socket.on("chat_message", (data = {}) => {
      appendChatMessage({
        fromId: data.fromId,
        nick: data.nick || getPlayerName(data.fromId),
        text: data.text,
      });
    });

    socket.on("vote_result", handleVoteResult);

    socket.on("morning", handleMorning);

    socket.on("alibi", handleAlibi);

    socket.on("game_over", handleGameOver);
  }

  // --------------------------------------------------
  // СТАРТ КЛИЕНТА
  // --------------------------------------------------

  async function init() {
    ensureGameLayout();
    initLogin();
    initSocket();

    await loadReference();

    showScreen("welcome-screen");
  }

  init();
})();

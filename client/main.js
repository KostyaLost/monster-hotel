(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const socket = typeof io === "function" ? io() : null;

  let myId = null;
  let room = null;
  let myCard = null;
  let round = 1;
  let currentScreen = null;

  const screens = [
    "welcome-screen",
    "login-screen",
    "lobby-screen",
    "characters-screen",
    "phase-screen",
    "night-screen",
  ];

  function showScreen(id) {
    currentScreen = id;
    screens.forEach((screenId) => {
      $(screenId).hidden = screenId !== id;
    });
  }

  function showError(message) {
    const box = $("error-message");
    box.textContent = message;
    box.hidden = false;
    clearTimeout(showError.timeout);
    showError.timeout = setTimeout(() => {
      box.hidden = true;
    }, 3500);
  }

  function hideError() {
    $("error-message").hidden = true;
  }

  // Если изображение ещё не добавлено, остаётся цветная заглушка.
  document.querySelectorAll(".image-placeholder img").forEach((img) => {
    img.addEventListener("error", () => {
      img.style.display = "none";
    });
  });

  // ГЛАВНЫЙ ЭКРАН
  $("enter-button").addEventListener("click", () => {
    showScreen("login-screen");
  });

  // ВХОД И СОЗДАНИЕ КОМНАТЫ
  function getNick() {
    const nick = $("nick-input").value.trim().slice(0, 12);

    if (!nick) {
      showError("Сначала введи своё имя.");
      $("nick-input").focus();
      return null;
    }

    return nick;
  }

  $("create-room-button").addEventListener("click", () => {
    if (!socket) {
      showError("Нет подключения к серверу.");
      return;
    }

    const nick = getNick();
    if (!nick) return;

    hideError();
    socket.emit("create_room", { nick });
  });

  $("join-room-button").addEventListener("click", () => {
    if (!socket) {
      showError("Нет подключения к серверу.");
      return;
    }

    const nick = getNick();
    if (!nick) return;

    const code = $("code-input").value.trim().toUpperCase();

    // Сервер генерирует коды из латиницы без I и O
    if (!/^[A-HJ-NP-Z]{4}$/.test(code)) {
      showError("Код комнаты — четыре латинские буквы.");
      return;
    }

    hideError();
    socket.emit("join_room", { code, nick });
  });

  $("code-input").addEventListener("input", (event) => {
    event.target.value = event.target.value
      .toUpperCase()
      .replace(/[^A-HJ-NP-Z]/g, "")
      .slice(0, 4);
  });

  // ЛОББИ
  function renderLobby(data) {
    $("room-code").textContent = data.code || "----";

    const list = $("player-list");
    list.replaceChildren();

    const players = Array.isArray(data.players) ? data.players : [];

    players.forEach((player) => {
      const item = document.createElement("div");
      item.className = "player-item";

      let name = player.nick || "Гость";

      if (player.id === myId) {
        name += " (вы)";
      }

      if (player.id === data.hostId) {
        name += " ★";
      }

      item.textContent = name;
      list.append(item);
    });

    // Начать может только хост, а хватает ли игроков, проверяет сервер
    const isHost = data.hostId === myId;
    $("start-game-button").disabled = !isHost;
    $("start-game-button").textContent = isHost ? "Начать игру" : "Ждём хоста";

    showScreen("lobby-screen");
  }

  $("copy-code-button").addEventListener("click", async () => {
    const code = $("room-code").textContent;

    try {
      await navigator.clipboard.writeText(code);
      $("copy-code-button").textContent = "Скопировано!";
      setTimeout(() => {
        $("copy-code-button").textContent = "Копировать";
      }, 1500);
    } catch {
      showError("Не удалось скопировать код. Скопируй его вручную.");
    }
  });

  $("start-game-button").addEventListener("click", () => {
    if ($("start-game-button").disabled || !socket) return;
    hideError();
    socket.emit("start_game");
  });

  // На сервере нет leave_room: при перезагрузке соединение закрывается,
  // и сервер сам убирает игрока из комнаты.
  $("leave-button").addEventListener("click", () => {
    location.reload();
  });

  // КАРТОЧКА ИГРОКА
  function cardMonster() {
    if (!myCard) return null;
    return myCard.monster || myCard.cover || null;
  }

  function renderCard() {
    const monster = cardMonster();
    const grid = $("character-grid");
    grid.replaceChildren();

    if (!monster) return;

    const item = document.createElement("div");
    item.className = "character-card selected";

    const img = document.createElement("img");
    img.src = `assets/images/${monster.id}.webp`;
    img.alt = monster.name;
    img.addEventListener("error", () => {
      img.style.display = "none";
    });

    const name = document.createElement("span");
    name.textContent = monster.name;

    item.append(img, name);
    grid.append(item);

    $("selected-character-label").textContent =
      myCard.role === "hunter"
        ? `Вы — охотник. Ваше прикрытие: ${monster.name}`
        : `Вы — ${monster.name}`;
  }

  // ИГРОВЫЕ ФАЗЫ
  function showPhase(message, number) {
    $("phase-message").textContent = message;
    $("phase-number").textContent = number || "ИГРА";
    showScreen("phase-screen");
  }

  function showNight(number) {
    $("night-number").textContent = `НОЧЬ ${number}`;

    const monster = cardMonster();
    if (monster) {
      const img = $("night-character-image");
      img.style.display = "";
      img.src = `assets/images/${monster.id}-full.webp`;
    }

    showScreen("night-screen");
  }

  function handlePhase(data) {
    const phaseName = data.name || "";

    if (phaseName === "roles") {
      renderCard();
      showScreen("characters-screen");
      return;
    }

    if (phaseName === "night") {
      showNight(round);
      return;
    }

    const phaseMessages = {
      dates: "ВРЕМЯ СВИДАНИЙ",
      clues: "ВРЕМЯ ИЗУЧАТЬ УЛИКИ",
      discussion: "ВРЕМЯ ОБСУЖДЕНИЯ",
      vote: "ВРЕМЯ ГОЛОСОВАНИЯ",
      morning: "НАСТУПИЛО УТРО",
      game_over: "ИГРА ОКОНЧЕНА",
    };

    const message = phaseMessages[phaseName] || "Следующий этап игры";

    showPhase(message, `РАУНД ${round}`);
  }

  // ЧАТ
  function nickById(id) {
    const player = room && room.players.find((p) => p.id === id);
    return player ? player.nick : null;
  }

  function addChatMessage(message, isMine = false) {
    const container = $("chat-messages");

    const empty = container.querySelector(".chat-empty");
    if (empty) empty.remove();

    const item = document.createElement("div");
    item.className = `chat-message${isMine ? " mine" : ""}`;

    const author = document.createElement("span");
    author.className = "chat-author";
    author.textContent = message.nick || "Гость";

    const text = document.createElement("span");
    text.textContent = message.text || "";

    item.append(author, text);
    container.append(item);
    container.scrollTop = container.scrollHeight;
  }

  $("chat-form").addEventListener("submit", (event) => {
    event.preventDefault();

    const input = $("chat-input");
    const text = input.value.trim();

    if (!text || !socket) return;

    socket.emit("chat", { text });
    input.value = "";
  });

  // СОБЫТИЯ СЕРВЕРА
  if (socket) {
    socket.on("connect", () => {
      myId = socket.id;
    });

    socket.on("connect_error", () => {
      showError("Не удалось подключиться к серверу.");
    });

    socket.on("disconnect", () => {
      // Сервер уже убрал нас из комнаты, начинаем заново
      room = null;
      myCard = null;
      round = 1;
      showScreen("login-screen");
      showError("Соединение с сервером потеряно.");
    });

    socket.on("error_msg", (message) => {
      showError(typeof message === "string" ? message : "Ошибка сервера.");
    });

    socket.on("room_update", (data) => {
      room = data;

      if (data.phase === "lobby") {
        renderLobby(data);
        return;
      }

      // Игра началась: из лобби все переходят к своим карточкам
      if (currentScreen === "lobby-screen") {
        renderCard();
        showScreen("characters-screen");
      }
    });

    socket.on("your_card", (card) => {
      myCard = card;
      renderCard();
    });

    socket.on("phase", handlePhase);

    socket.on("round_start", (data) => {
      if (data && data.round) {
        round = data.round;
        $("phase-number").textContent = `РАУНД ${round}`;
      }
    });

    socket.on("chat_message", ({ from, text } = {}) => {
      addChatMessage({ nick: nickById(from) || from, text }, from === myId);
    });
  } else {
    showError("Socket.IO не загрузился. Проверь сервер.");
  }

  // КНОПКИ НАЗАД
  document.querySelectorAll("[data-screen]").forEach((button) => {
    button.addEventListener("click", () => {
      showScreen(button.dataset.screen);
    });
  });

  // Начальный экран
  showScreen("welcome-screen");
})();
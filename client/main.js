(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const socket = typeof io === "function" ? io() : null;

  let myId = null;
  let room = null;
  let selectedCharacter = null;
  let timerInterval = null;
  let timerEnd = null;

  const screens = [
    "welcome-screen",
    "login-screen",
    "lobby-screen",
    "characters-screen",
    "phase-screen",
    "night-screen",
  ];

  function showScreen(id) {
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

    if (!/^[A-ZА-ЯЁ]{4}$/.test(code)) {
      showError("Код комнаты должен состоять из четырёх букв.");
      return;
    }

    hideError();
    socket.emit("join_room", { code, nick });
  });

  $("code-input").addEventListener("input", (event) => {
    event.target.value = event.target.value
      .toUpperCase()
      .replace(/[^A-ZА-ЯЁ]/g, "")
      .slice(0, 4);
  });

  // ЛОББИ
  function renderLobby(data) {
    room = data;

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

    $("start-game-button").disabled = players.length < 4 || players.length > 8;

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

  // ПЕРЕХОД К ВЫБОРУ ПЕРСОНАЖА
  $("start-game-button").addEventListener("click", () => {
    if ($("start-game-button").disabled) return;
    showScreen("characters-screen");
  });

  // ВЫБОР ПЕРСОНАЖА
  document.querySelectorAll(".character-card").forEach((card) => {
    card.addEventListener("click", () => {
      document.querySelectorAll(".character-card").forEach((item) => {
        item.classList.remove("selected");
      });

      card.classList.add("selected");
      selectedCharacter = card.dataset.character;

      const name = card.querySelector("span")?.textContent || "Персонаж";
      $("selected-character-label").textContent = `Выбран персонаж: ${name}`;
    });
  });

  // НАЧАЛО ИГРЫ
  $("begin-game-button").addEventListener("click", () => {
    if (!selectedCharacter) {
      showError("Сначала выбери персонажа.");
      return;
    }

    if (!socket) {
      showError("Нет подключения к серверу.");
      return;
    }

    // Событие выбора персонажа нужно поддержать на сервере,
    // если выбор должен сохраняться для всех игроков.
    socket.emit("select_character", {
      characterId: selectedCharacter,
    });

    socket.emit("start_game");
    showPhase("Подготовка к игре", "ИГРА НАЧИНАЕТСЯ");
  });

  // ИГРОВЫЕ ФАЗЫ
  function showPhase(message, number) {
    $("phase-message").textContent = message;
    $("phase-number").textContent = number || "ИГРА";
    showScreen("phase-screen");
  }

  function showNight(number, characterImage) {
    $("night-number").textContent = `НОЧЬ ${number || 1}`;

    if (characterImage) {
      $("night-character-image").src = characterImage;
      $("night-character-image").style.display = "block";
    }

    showScreen("night-screen");
  }

  function startTimer(seconds) {
    clearInterval(timerInterval);

    const end = Date.now() + Math.max(0, Number(seconds) || 0) * 1000;
    timerEnd = end;

    // Таймер можно будет добавить в макет, если он понадобится.
    timerInterval = setInterval(() => {
      const remaining = Math.max(0, Math.ceil((timerEnd - Date.now()) / 1000));

      if (remaining <= 0) {
        clearInterval(timerInterval);
      }
    }, 250);
  }

  function handlePhase(data) {
    const phaseName = data.name || "";
    const round = data.round || 1;

    startTimer(data.seconds);

    if (phaseName === "night") {
      showNight(round);
      return;
    }

    const phaseMessages = {
      roles: "Посмотрите свои карточки",
      dates: "ВРЕМЯ СВИДАНИЙ",
      clues: "ВРЕМЯ ИЗУЧАТЬ УЛИКИ",
      discussion: "ВРЕМЯ ОБСУЖДЕНИЯ",
      vote: "ВРЕМЯ ГОЛОСОВАНИЯ",
      morning: "НАСТУПИЛО УТРО",
      game_over: "ИГРА ОКОНЧЕНА",
    };

    const message = phaseMessages[phaseName] || "Следующий этап игры";
    const number = phaseName === "night" ? `НОЧЬ ${round}` : `РАУНД ${round}`;

    showPhase(message, number);
  }

  // ЧАТ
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

    socket.emit("chat_message", { text });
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

    socket.on("error_msg", (message) => {
      showError(typeof message === "string" ? message : "Ошибка сервера.");
    });

    socket.on("room_update", (data) => {
      renderLobby(data);
    });

    socket.on("your_card", (card) => {
      // Здесь можно будет вывести личную роль и данные персонажа.
      if (card && card.characterImage) {
        $("night-character-image").src = card.characterImage;
      }
    });

    socket.on("phase", handlePhase);

    socket.on("round_start", (data) => {
      if (data && data.round) {
        $("phase-number").textContent = `РАУНД ${data.round}`;
      }

      if (data && data.message) {
        $("phase-message").textContent = data.message;
      }
    });

    socket.on("chat_message", (message) => {
      addChatMessage(message, message.id === myId);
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

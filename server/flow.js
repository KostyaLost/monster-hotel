// Ход игры: фазы, таймеры и реакции на действия игроков.
// Здесь вызываются чистые функции из game.js, а результат рассылается через io.
// index.js только принимает события Socket.IO и передаёт их сюда.
//
// ВЕРСИЯ ДЛЯ ЭТАПА Н4+Н5: + пары, бар и ход свидания.
// После свиданий пока сразу следующий раунд (улики, церемония и ночь — неделя 2).

const config = require("./config");
const rooms = require("./rooms");
const g = require("./game");

function createFlow(io, data) {
  const { monsters, themes, questions } = data;
  const bannedList = g.buildBannedList(themes);

  // ---------- Помощники ----------

  const player = (room, id) => room.players.find((p) => p.id === id);
  const nickOf = (room, id) => (player(room, id) || {}).nick;
  const alivePlayers = (room) => room.players.filter((p) => p.alive);
  const toRoom = (room, event, payload) => io.to(room.code).emit(event, payload);
  const toPlayer = (id, event, payload) => io.to(id).emit(event, payload);
  const broadcastRoom = (room) => toRoom(room, "room_update", rooms.publicState(room));

  // Чистит текст игрока: строка, без пробелов по краям, не длиннее max
  function cleanText(text, max) {
    if (typeof text !== "string") return "";
    return text.trim().slice(0, max);
  }

  // Свидание, в котором участвует игрок
  const dateOf = (room, id) => room.dates.find((d) => d.a === id || d.b === id);
  const partnerOf = (date, id) => (date.a === id ? date.b : date.a);


  // ---------- Н2. Смена фаз ----------

  // Единственное место, где ставится таймер фазы
  function setPhase(room, name, seconds) {
    clearTimeout(room.timer);
    room.phase = name;
    toRoom(room, "phase", { name, seconds, round: room.round });
    room.timer = setTimeout(() => onPhaseEnd(room), seconds * 1000);
  }

  // Что делать, когда фаза закончилась (по таймеру или досрочно)
  function onPhaseEnd(room) {
    switch (room.phase) {
      case "roles":
        return startRound(room);
      case "dates":
        // Неделя 2: здесь будет startClues(room). Пока сразу следующий раунд.
        room.dates.forEach((d) => clearTimeout(d.timer));
        return startRound(room);
      default:
        return;
    }
  }

  // ---------- Старт игры ----------

  // Возвращает текст ошибки или null
  function startGame(room) {
    if (themes.length === 0 || questions.length < 3) {
      return "На сервере нет тем или вопросов (data/themes.json, data/questions.json)";
    }
    rooms.resetGameState(room);
    room.players = room.players.filter((p) => p.connected);
    if (room.players.length < config.MIN_PLAYERS) return `Нужно минимум ${config.MIN_PLAYERS} игрока`;
    room.players.forEach((p) => (p.alive = true));
    room.cards = g.assignRoles(room.players, monsters);
    room.hunterId = Object.keys(room.cards).find((id) => room.cards[id].role === "hunter");
    room.maxRounds = g.maxRoundsFor(room.players.length, config);

    setPhase(room, "roles", config.CARD_READ_TIME);
    broadcastRoom(room);
    for (const p of room.players) toPlayer(p.id, "your_card", room.cards[p.id]);
    return null;
  }

  // ---------- Н3. Раунд и тема вечера ----------

  function startRound(room) {
    if (room.round >= room.maxRounds) {
      return endGame(room, "hunter", "Рассвет: охотник так и не был раскрыт");
    }
    room.round++;

    const { theme, options } = g.pickTheme(themes, room.usedThemes, config.THEME_OPTIONS);
    room.usedThemes.add(theme.id);
    room.themeHistory.push(theme.name);
    room.theme = theme;
    room.themeOptions = options;

    const monsterIds = alivePlayers(room)
      .map((p) => p.id)
      .filter((id) => id !== room.hunterId);
    room.words = g.assignWords(monsterIds, theme.words);

    for (const p of alivePlayers(room)) {
      if (p.id === room.hunterId) {
        toPlayer(p.id, "round_start", { round: room.round, themeOptions: options });
      } else {
        toPlayer(p.id, "round_start", { round: room.round, theme: theme.name, word: room.words[p.id] });
      }
    }
    startDates(room);
  }

  // ---------- Н4. Пары и бар ----------

  function startDates(room) {
    const ids = alivePlayers(room).map((p) => p.id);
    const { pairs, barId, resetBar } = g.makePairs(ids, room.lastPairs, room.barHistory);

    if (resetBar) room.barHistory.clear();
    if (barId) room.barHistory.add(barId);
    room.barId = barId;
    room.barUsed = false;
    room.lastPairs = new Set(pairs.map(([a, b]) => g.pairKey(a, b)));

    room.dates = pairs.map(([a, b]) => ({
      a,
      b,
      turn: 0,
      askerId: g.pickRandom([a, b]),
      options: [],
      question: null,
      step: "pick",
      asked: new Set(),
      timer: null,
      done: false,
    }));

    for (const d of room.dates) {
      toPlayer(d.a, "date_start", { partnerId: d.b, partnerNick: nickOf(room, d.b), firstAskerId: d.askerId });
      toPlayer(d.b, "date_start", { partnerId: d.a, partnerNick: nickOf(room, d.a), firstAskerId: d.askerId });
    }
    if (barId) toPlayer(barId, "date_start", { bar: true });

    // Общий таймер фазы — страховка: свидания обычно заканчиваются раньше
    const total = config.DATE_TURNS * (config.QUESTION_PICK_TIME + config.ANSWER_TIME) + 5;
    setPhase(room, "dates", total);
    room.dates.forEach((d) => nextTurn(room, d));
  }

  // ---------- Н5. Ход свидания ----------

  function nextTurn(room, date) {
    clearTimeout(date.timer);
    if (date.turn >= config.DATE_TURNS) {
      date.done = true;
      // Все свидания закончились — переходим к уликам, не дожидаясь общего таймера
      if (room.phase === "dates" && room.dates.every((d) => d.done)) onPhaseEnd(room);
      return;
    }

    date.options = g.pickQuestions(questions, date.asked, 3);
    date.step = "pick";
    toPlayer(date.askerId, "question_options", {
      turn: date.turn,
      options: date.options.map((q) => ({ id: q.id, text: q.text })),
    });

    // Не выбрал вопрос вовремя — выбираем случайный
    date.timer = setTimeout(() => {
      if (date.step === "pick") askQuestion(room, date, g.pickRandom(date.options));
    }, config.QUESTION_PICK_TIME * 1000);
  }

  function askQuestion(room, date, question) {
    clearTimeout(date.timer);
    date.asked.add(question.id);
    date.question = question;
    date.step = "answer";
    const payload = { turn: date.turn, askerId: date.askerId, text: question.text };
    toPlayer(date.a, "question", payload);
    toPlayer(date.b, "question", payload);

    // Не ответил вовремя — «неловко молчит»
    date.timer = setTimeout(() => {
      if (date.step === "answer") showAnswer(room, date, "…неловко молчит", true);
    }, config.ANSWER_TIME * 1000);
  }

  function showAnswer(room, date, text, silent) {
    clearTimeout(date.timer);
    const responderId = partnerOf(date, date.askerId);
    const payload = { turn: date.turn, fromId: responderId, text, silent };
    toPlayer(date.a, "answer_shown", payload);
    toPlayer(date.b, "answer_shown", payload);

    date.step = "done";
    date.turn++;
    date.askerId = responderId; // теперь спрашивает тот, кто отвечал
    nextTurn(room, date);
  }

  function onPickQuestion(room, playerId, { id } = {}) {
    if (room.phase !== "dates") return;
    const date = dateOf(room, playerId);
    if (!date || date.step !== "pick" || date.askerId !== playerId) return;
    const question = date.options.find((q) => q.id === id);
    if (question) askQuestion(room, date, question);
  }

  function onAnswer(room, playerId, { text } = {}) {
    if (room.phase !== "dates") return;
    const date = dateOf(room, playerId);
    if (!date || date.step !== "answer" || date.askerId === playerId) return;

    const clean = cleanText(text, config.ANSWER_MAX_LENGTH);
    if (!clean) return;
    if (blockIfBanned(room, playerId, clean)) return;
    showAnswer(room, date, clean, false);
  }

  // Н9. Если в тексте запретное слово — сообщаем отправителю и считаем попытку
  function blockIfBanned(room, playerId, text) {
    if (!g.isBanned(text, bannedList)) return false;
    room.filterLog[playerId] = (room.filterLog[playerId] || 0) + 1;
    toPlayer(playerId, "blocked", { reason: "Бармен закашлялся и не расслышал" });
    return true;
  }


  // ---------- Конец игры ----------

  function endGame(room, winner, reason) {
    clearTimeout(room.timer);
    room.dates.forEach((d) => clearTimeout(d.timer));
    room.phase = "game_over";
    const cards = {};
    for (const p of room.players) cards[p.id] = { nick: p.nick, ...room.cards[p.id] };
    toRoom(room, "phase", { name: "game_over", seconds: 0, round: room.round });
    toRoom(room, "game_over", { winner, reason, hunterId: room.hunterId, cards, themes: room.themeHistory });
    broadcastRoom(room);
  }

  function onPlayerLeft(room) {
    broadcastRoom(room);
  }

  return { startGame, onPickQuestion, onAnswer, onPlayerLeft, broadcastRoom };
}

module.exports = { createFlow };

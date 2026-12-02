// Ход игры: фазы, таймеры и реакции на действия игроков.
// Здесь вызываются чистые функции из game.js, а результат рассылается через io.
// index.js только принимает события Socket.IO и передаёт их сюда.
//
// Фазы, таймеры, раунды и тема вечера.
// Свидания пока заглушка: фаза "dates" просто ждёт и начинается следующий раунд.

const config = require("./config");
const rooms = require("./rooms");
const g = require("./game");

function createFlow(io, data) {
  const { monsters, themes, questions } = data;

  // ---------- Помощники ----------

  const alivePlayers = (room) => room.players.filter((p) => p.alive);
  const toRoom = (room, event, payload) => io.to(room.code).emit(event, payload);
  const toPlayer = (id, event, payload) => io.to(id).emit(event, payload);
  const broadcastRoom = (room) => toRoom(room, "room_update", rooms.publicState(room));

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

  // Н4 будет здесь. Пока заглушка: фаза свиданий длится 10 секунд.
  function startDates(room) {
    setPhase(room, "dates", 10);
  }

  // ---------- Конец игры ----------

  function endGame(room, winner, reason) {
    clearTimeout(room.timer);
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

  return { startGame, onPlayerLeft, broadcastRoom };
}

module.exports = { createFlow };

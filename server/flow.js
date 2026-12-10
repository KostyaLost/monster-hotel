// Ход игры: фазы, таймеры и реакции на действия игроков.
// Здесь вызываются чистые функции из game.js, а результат рассылается через io.
// index.js только принимает события Socket.IO и передаёт их сюда.

const config = require("./config");
const rooms = require("./rooms");
const g = require("./game");

function createFlow(io, data) {
  const { monsters, categories, themes, questions } = data;
  const categoriesById = Object.fromEntries(categories.map((c) => [c.id, c]));
  const monstersById = Object.fromEntries(monsters.map((m) => [m.id, m]));
  const bannedList = g.buildBannedList(themes);

  // ---------- Помощники ----------

  const player = (room, id) => room.players.find((p) => p.id === id);
  const nickOf = (room, id) => (player(room, id) || {}).nick;
  const alivePlayers = (room) => room.players.filter((p) => p.alive);
  const isAlive = (room, id) => {
    const p = player(room, id);
    return Boolean(p && p.alive);
  };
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

  // ---------- Н10. Выбор персонажа (аватар) ----------

  // Только внешний вид: с видом монстра никак не связан, вид раздаётся тайно в startGame.
  // Разрешено в лобби и пока все читают карточки — чтобы успели те, кто выбирает после хоста.
  function onSelectCharacter(room, playerId, { characterId } = {}) {
    if (!["lobby", "starting", "roles"].includes(room.phase)) return;
    if (typeof characterId !== "string" || !/^[\w-]{1,30}$/.test(characterId)) return;
    const p = player(room, playerId);
    if (!p) return;
    p.avatar = characterId;
    broadcastRoom(room);
  }

  // ---------- Н2. Смена фаз ----------

  // Единственное место, где ставится таймер фазы
  function setPhase(room, name, seconds) {
    clearTimeout(room.timer);
    room.phase = name;
    room.phaseEndsAt = Date.now() + seconds * 1000;
    toRoom(room, "phase", { name, seconds, round: room.round });
    room.timer = setTimeout(() => onPhaseEnd(room), seconds * 1000);
  }

  // Что делать, когда фаза закончилась (по таймеру или досрочно)
  function onPhaseEnd(room) {
    switch (room.phase) {
      case "starting":
        return dealCards(room);
      case "roles":
        return startRound(room);
      case "dates":
        return startClues(room);
      case "clues":
        return setPhase(room, "discussion", config.DISCUSSION_TIME);
      case "discussion":
        room.votes = new Map();
        return setPhase(room, "vote", config.VOTE_TIME);
      case "vote":
        return finishVote(room);
      case "night":
        return finishNight(room);
      case "morning":
        return startRound(room);
      default:
        return; // lobby и game_over — ничего не делаем
    }
  }

  // ---------- Старт игры ----------

  // Возвращает текст ошибки или null
  function startGame(room) {
    if (themes.length === 0 || questions.length < 3) {
      return "На сервере нет тем или вопросов (data/themes.json, data/questions.json)";
    }
    rooms.resetGameState(room);
    // Новая партия: убираем тех, кто отключился в прошлой, остальные снова живы
    room.players = room.players.filter((p) => p.connected);
    if (room.players.length < config.MIN_PLAYERS) return `Нужно минимум ${config.MIN_PLAYERS} игрока`;
    room.players.forEach((p) => (p.alive = true));

    // Сначала отсчёт, карточки — после него (dealCards)
    setPhase(room, "starting", config.START_COUNTDOWN);
    broadcastRoom(room);
    return null;
  }

  // Раздача ролей после отсчёта
  function dealCards(room) {
    // Кто ушёл во время отсчёта и не ждёт возвращения — в игру не попадает
    room.players = room.players.filter((p) => p.connected || p.leaveTimer);
    room.cards = g.assignRoles(room.players, monsters);
    room.hunterId = Object.keys(room.cards).find((id) => room.cards[id].role === "hunter");
    room.maxRounds = g.maxRoundsFor(room.players.length, config);

    setPhase(room, "roles", config.CARD_READ_TIME);
    // Каждому — лично его карточку
    for (const p of room.players) toPlayer(p.id, "your_card", room.cards[p.id]);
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

  // ---------- Н6. Улики ----------

  function giveClue(room, toId, aboutId, source) {
    const key = `${toId}:${aboutId}`;
    const already = room.clueHistory[key] || [];
    const { categoryId, text } = g.pickClue(g.monsterOf(room.cards[aboutId]), already, categoriesById);
    if (categoryId) room.clueHistory[key] = [...already, categoryId];
    const clue = { aboutId, aboutNick: nickOf(room, aboutId), text, source, round: room.round };
    (room.clueLog[toId] = room.clueLog[toId] || []).push(clue);
    toPlayer(toId, "clue", clue);
  }

  function startClues(room) {
    room.dates.forEach((d) => clearTimeout(d.timer));
    for (const d of room.dates) {
      if (isAlive(room, d.a) && isAlive(room, d.b)) {
        giveClue(room, d.a, d.b, "date");
        giveClue(room, d.b, d.a, "date");
      }
    }
    setPhase(room, "clues", config.CLUE_TIME);
  }

  function onBarPick(room, playerId, { targetId } = {}) {
    if (room.phase !== "dates" || room.barId !== playerId || room.barUsed) return;
    if (targetId === playerId || !isAlive(room, targetId)) return;
    room.barUsed = true;
    giveClue(room, playerId, targetId, "bar");
  }

  // ---------- Н7. Церемония: чат и голосование ----------

  function onChat(room, playerId, { text } = {}) {
    if (room.phase !== "discussion" && room.phase !== "vote") return;
    const p = player(room, playerId);
    if (!p || !p.alive) return;

    const now = Date.now();
    if (now - p.lastChatAt < config.CHAT_COOLDOWN_MS) return;
    const clean = cleanText(text, config.CHAT_MAX_LENGTH);
    if (!clean) return;
    if (blockIfBanned(room, playerId, clean)) return;

    p.lastChatAt = now;
    // Видят все в комнате, включая выбывших (они только читают)
    toRoom(room, "chat_message", { fromId: playerId, nick: p.nick, text: clean });
  }

  function onVote(room, playerId, { targetId } = {}) {
    if (room.phase !== "vote" || !isAlive(room, playerId)) return;
    const valid = targetId === "skip" || (targetId !== playerId && isAlive(room, targetId));
    if (!valid) return;

    room.votes.set(playerId, targetId); // повторный голос заменяет прежний
    const everyoneVoted = alivePlayers(room).every((p) => room.votes.has(p.id));
    if (everyoneVoted) onPhaseEnd(room);
  }

  function finishVote(room) {
    const aliveIds = alivePlayers(room).map((p) => p.id);
    const evictedId = g.countVotes(room.votes, aliveIds);
    const votes = aliveIds.map((id) => {
      const to = room.votes.get(id);
      return { from: id, to: !to || to === "skip" ? null : to };
    });

    if (evictedId) player(room, evictedId).alive = false;
    toRoom(room, "vote_result", {
      votes,
      evictedId,
      card: evictedId ? room.cards[evictedId] : null,
    });
    broadcastRoom(room);

    if (finishIfWon(room)) return;
    room.night = { targetId: null, monsterId: null, spyUsed: false };
    setPhase(room, "night", config.NIGHT_TIME);
  }

  // ---------- Н8. Ночь и утро ----------

  function onHunt(room, playerId, { targetId, monsterId } = {}) {
    if (room.phase !== "night" || playerId !== room.hunterId || !isAlive(room, playerId)) return;
    if (targetId === playerId || !isAlive(room, targetId) || !monstersById[monsterId]) return;
    if (room.night.spyUsed) return; // за ночь — либо слежка, либо охота
    // До конца ночи выбор можно поменять
    room.night.targetId = targetId;
    room.night.monsterId = monsterId;
  }

  function onSpy(room, playerId, { targetId } = {}) {
    if (room.phase !== "night" || playerId !== room.hunterId || !isAlive(room, playerId)) return;
    if (room.round % config.SPY_EVERY !== 0 || room.night.spyUsed) return;
    if (room.night.targetId) return; // уже выбрал охоту — следить в эту ночь нельзя
    if (targetId === playerId || !isAlive(room, targetId)) return;
    room.night.spyUsed = true;
    giveClue(room, playerId, targetId, "spy");
  }

  function finishNight(room) {
    const { targetId, monsterId } = room.night;

    if (targetId && isAlive(room, targetId)) {
      const realMonster = g.monsterOf(room.cards[targetId]);
      if (realMonster.id === monsterId) {
        // Охотник угадал
        player(room, targetId).alive = false;
        toRoom(room, "morning", { caughtId: targetId, card: room.cards[targetId], attemptedId: null });
      } else {
        // Ошибся: все знают, к кому ломились, а жертва получает алиби
        toRoom(room, "morning", { caughtId: null, card: null, attemptedId: targetId });
        const candidates = alivePlayers(room).filter((p) => p.id !== targetId && p.id !== room.hunterId);
        // При малом числе игроков алиби не даём: оно сразу выдало бы охотника
        if (alivePlayers(room).length >= config.ALIBI_MIN_ALIVE && candidates.length > 0) {
          const alibi = g.pickRandom(candidates);
          const payload = { playerId: alibi.id, nick: alibi.nick, round: room.round };
          (room.alibiLog[targetId] = room.alibiLog[targetId] || []).push(payload);
          toPlayer(targetId, "alibi", payload);
        }
      }
    } else {
      toRoom(room, "morning", { caughtId: null, card: null, attemptedId: null });
    }

    room.night = { targetId: null, monsterId: null, spyUsed: false };
    broadcastRoom(room);
    if (finishIfWon(room)) return;
    setPhase(room, "morning", config.MORNING_TIME);
  }

  // ---------- Н9. Победа ----------

  // Если кто-то победил — заканчивает игру и возвращает true
  function finishIfWon(room) {
    const result = g.checkWin(room.players, room.hunterId);
    if (!result) return false;
    endGame(room, result.winner, result.reason);
    return true;
  }

  function endGame(room, winner, reason) {
    clearTimeout(room.timer);
    room.dates.forEach((d) => clearTimeout(d.timer));
    room.phase = "game_over";

    const cards = {};
    for (const p of room.players) cards[p.id] = { nick: p.nick, ...room.cards[p.id] };
    toRoom(room, "phase", { name: "game_over", seconds: 0, round: room.round });
    room.lastGameOver = {
      winner,
      reason,
      hunterId: room.hunterId,
      cards,
      themes: room.themeHistory,
      filterLog: room.filterLog,
    };
    toRoom(room, "game_over", room.lastGameOver);
    broadcastRoom(room);
  }

  // Игрок отключился во время игры (rooms.leaveRoom уже пометил его выбывшим)
  function onPlayerLeft(room) {
    broadcastRoom(room);
    if (room.phase === "lobby" || room.phase === "game_over") return;
    // Во время отсчёта ролей ещё нет — победу не проверяем, а если игроков стало мало, отменяем старт
    if (room.phase === "starting") {
      const staying = room.players.filter((p) => p.connected || p.leaveTimer);
      if (staying.length < config.MIN_PLAYERS) {
        clearTimeout(room.timer);
        room.players = staying;
        room.phase = "lobby";
        toRoom(room, "phase", { name: "lobby", seconds: 0, round: 0 });
        broadcastRoom(room);
      }
      return;
    }
    if (finishIfWon(room)) return;
    // Если ушёл тот, кого ждали в голосовании, — проверяем, не все ли уже проголосовали
    if (room.phase === "vote" && alivePlayers(room).every((p) => room.votes.has(p.id))) onPhaseEnd(room);
  }

  // ---------- Переподключение ----------

  // Игрок потерял связь (закрыл вкладку, перезагрузил страницу, пропал интернет).
  // Не выбывает сразу: ждём RECONNECT_TIME секунд, вдруг вернётся.
  function onDisconnect(room, playerId) {
    const p = player(room, playerId);
    if (!p) return;
    p.connected = false;
    broadcastRoom(room);
    clearTimeout(p.leaveTimer);
    p.leaveTimer = setTimeout(() => {
      p.leaveTimer = null;
      const left = rooms.leaveRoom(room.code, p.id); // теперь выбывает по-настоящему
      if (left) onPlayerLeft(left);
    }, config.RECONNECT_TIME * 1000);
  }

  // Игрок вернулся: присылаем ему всё, что нужно, чтобы показать текущий экран.
  function onRejoin(room, id) {
    const p = player(room, id);
    toPlayer(id, "your_token", { code: room.code, token: p.token });
    broadcastRoom(room);

    const card = room.cards[id];
    if (card) toPlayer(id, "your_card", card);
    const seconds = Math.max(0, Math.ceil((room.phaseEndsAt - Date.now()) / 1000));
    toPlayer(id, "phase", { name: room.phase, seconds, round: room.round });

    // Тема текущего раунда
    if (card && room.round > 0 && room.theme && p.alive) {
      if (id === room.hunterId) toPlayer(id, "round_start", { round: room.round, themeOptions: room.themeOptions });
      else toPlayer(id, "round_start", { round: room.round, theme: room.theme.name, word: room.words[id] });
    }

    // Блокнот: все улики и алиби, полученные раньше
    (room.clueLog[id] || []).forEach((c) => toPlayer(id, "clue", c));
    (room.alibiLog[id] || []).forEach((a) => toPlayer(id, "alibi", a));

    // Текущее свидание или бар
    if (room.phase === "dates") {
      const date = dateOf(room, id);
      if (date) {
        const partner = partnerOf(date, id);
        toPlayer(id, "date_start", { partnerId: partner, partnerNick: nickOf(room, partner), firstAskerId: date.askerId });
        if (date.step === "pick" && date.askerId === id) {
          toPlayer(id, "question_options", { turn: date.turn, options: date.options.map((q) => ({ id: q.id, text: q.text })) });
        }
        if (date.step === "answer") {
          toPlayer(id, "question", { turn: date.turn, askerId: date.askerId, text: date.question.text });
        }
      } else if (room.barId === id && !room.barUsed) {
        toPlayer(id, "date_start", { bar: true });
      }
    }

    if (room.phase === "game_over" && room.lastGameOver) toPlayer(id, "game_over", room.lastGameOver);
  }

    // После финала хост возвращает всех в лобби: новая партия, можно сменить аватар и позвать ещё игроков
  function returnToLobby(room, playerId) {
    if (room.phase !== "game_over" || room.hostId !== playerId) return;
    clearTimeout(room.timer);
    room.players = room.players.filter((p) => p.connected || p.leaveTimer);
    rooms.resetGameState(room);
    room.players.forEach((p) => (p.alive = true));
    room.phase = "lobby";
    toRoom(room, "phase", { name: "lobby", seconds: 0, round: 0 });
    broadcastRoom(room);
  }

  return {
    onDisconnect,
    onRejoin,
    startGame,
    onSelectCharacter,
    returnToLobby,
    onPickQuestion,
    onAnswer,
    onBarPick,
    onChat,
    onVote,
    onHunt,
    onSpy,
    onPlayerLeft,
    broadcastRoom,
  };
}

module.exports = { createFlow };

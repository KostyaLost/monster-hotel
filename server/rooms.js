// Хранилище комнат. Комнаты живут в памяти сервера, базы данных нет.

const crypto = require("crypto");
const config = require("./config");
const { generateRoomCode, pairKey } = require("./game");

const rooms = new Map(); // code -> room

// Новая комната. Поля игры заполняются при старте (см. resetGameState).
function createRoom(hostId, nick) {
  const code = generateRoomCode(new Set(rooms.keys()), config.ROOM_CODE_LENGTH);
  const room = {
    code,
    hostId,
    phase: "lobby",
    players: [newPlayer(hostId, nick)],
  };
  resetGameState(room);
  rooms.set(code, room);
  return room;
}

function newPlayer(id, nick) {
  // avatar — выбранный персонаж (только внешний вид, с видом монстра не связан)
  // token — секретный ключ игрока для возвращения после перезагрузки страницы
  return {
    id, nick, alive: true, connected: true, lastChatAt: 0, avatar: null,
    token: crypto.randomBytes(16).toString("hex"), leaveTimer: null,
  };
}

// Все поля, которые нужны во время игры.
// ВАЖНО: cards, theme, words, night и т. д. живут только на сервере.
function resetGameState(room) {
  room.cards = {}; // { playerId: карточка }
  room.hunterId = null;
  room.round = 0;
  room.maxRounds = 0;
  room.timer = null; // таймер текущей фазы
  room.usedThemes = new Set(); // id тем, которые уже были
  room.themeHistory = []; // названия тем по раундам (для финала)
  room.theme = null;
  room.themeOptions = [];
  room.words = {}; // { playerId: слово }
  room.dates = []; // свидания текущего раунда
  room.barId = null; // кто сейчас у бара
  room.barUsed = false; // взял ли он уже улику
  room.barHistory = new Set(); // кто уже сидел у бара
  room.lastPairs = new Set(); // пары прошлого раунда («id1:id2»)
  room.clueHistory = {}; // { "кто:проКого": [categoryId] }
  room.votes = new Map(); // { voterId: targetId | "skip" }
  room.night = { targetId: null, monsterId: null, spyUsed: false };
  room.filterLog = {}; // { playerId: сколько раз сработал фильтр }
  room.phaseEndsAt = 0; // когда закончится текущая фаза (для вернувшихся игроков)
  room.clueLog = {}; // { playerId: [улики, которые он получил] } — чтобы вернуть блокнот
  room.alibiLog = {}; // { playerId: [алиби] }
  room.lastGameOver = null; // итог игры — для тех, кто вернулся после финала
}

// Возвращает { room } при успехе или { error: "текст" }
function joinRoom(code, playerId, nick) {
  const room = rooms.get(code);
  if (!room) return { error: "Комната не найдена" };
  if (room.phase !== "lobby") return { error: "Игра уже началась" };
  if (room.players.length >= config.MAX_PLAYERS) return { error: "Комната заполнена" };
  if (room.players.some((p) => p.nick.toLowerCase() === nick.toLowerCase())) {
    return { error: "Такой ник уже занят" };
  }
  room.players.push(newPlayer(playerId, nick));
  return { room };
}

// Игрок ушёл.
// В лобби — просто убираем его. Во время игры — он выбывает (alive = false),
// но остаётся в списке, чтобы его карточку можно было показать в финале.
// Если в комнате не осталось подключённых игроков — комната удаляется.
// Возвращает комнату или null, если комнаты больше нет.
function leaveRoom(code, playerId) {
  const room = rooms.get(code);
  if (!room) return null;

  if (room.phase === "lobby" || room.phase === "game_over") {
    room.players = room.players.filter((p) => p.id !== playerId);
  } else {
    const p = room.players.find((x) => x.id === playerId);
    if (p) {
      p.alive = false;
      p.connected = false;
    }
  }

  if (!room.players.some((p) => p.connected)) {
    deleteRoom(room);
    return null;
  }
  if (room.hostId === playerId) {
    const next = room.players.find((p) => p.connected);
    room.hostId = next.id;
  }
  return room;
}

// Переподключение: у игрока новый socket.id. Переносим все его данные со старого id на новый.
function renameId(room, oldId, newId) {
  const ren = (x) => (x === oldId ? newId : x);
  const moveKey = (obj) => {
    if (obj && oldId in obj) {
      obj[newId] = obj[oldId];
      delete obj[oldId];
    }
  };

  room.players.forEach((p) => (p.id = ren(p.id)));
  room.hostId = ren(room.hostId);
  room.hunterId = ren(room.hunterId);
  room.barId = ren(room.barId);
  [room.cards, room.words, room.filterLog, room.clueLog, room.alibiLog].forEach(moveKey);

  room.barHistory = new Set([...room.barHistory].map(ren));
  room.lastPairs = new Set([...room.lastPairs].map((k) => pairKey(...k.split(":").map(ren))));
  room.clueHistory = Object.fromEntries(
    Object.entries(room.clueHistory).map(([k, v]) => [k.split(":").map(ren).join(":"), v])
  );
  room.votes = new Map([...room.votes].map(([k, v]) => [ren(k), ren(v)]));
  room.night.targetId = ren(room.night.targetId);
  room.dates.forEach((d) => {
    d.a = ren(d.a);
    d.b = ren(d.b);
    d.askerId = ren(d.askerId);
  });
}

function deleteRoom(room) {
  clearTimeout(room.timer);
  room.dates.forEach((d) => clearTimeout(d.timer));
  room.players.forEach((p) => clearTimeout(p.leaveTimer));
  rooms.delete(room.code);
}

// То, что можно показывать всем: без ролей, тем и улик
function publicState(room) {
  return {
    code: room.code,
    hostId: room.hostId,
    phase: room.phase,
    round: room.round,
    players: room.players.map((p) => ({
      id: p.id, nick: p.nick, alive: p.alive, avatar: p.avatar, connected: p.connected,
    })),
  };
}

function getRoom(code) {
  return rooms.get(code);
}

module.exports = { createRoom, joinRoom, leaveRoom, publicState, getRoom, resetGameState, renameId };

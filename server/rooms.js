// Хранилище комнат. Комнаты живут в памяти сервера, базы данных нет.

const config = require("./config");
const { generateRoomCode } = require("./game");

const rooms = new Map(); // code -> room

// Структура комнаты:
// {
//   code: "ABCD",
//   hostId: "socket-id",
//   phase: "lobby",              // дальше: roles, dates, clues, ...
//   players: [{ id, nick }],
//   cards: { [playerId]: card }, // ТОЛЬКО на сервере, клиентам целиком не отправляется
// }

function createRoom(hostId, nick) {
  const code = generateRoomCode(new Set(rooms.keys()), config.ROOM_CODE_LENGTH);
  const room = {
    code,
    hostId,
    phase: "lobby",
    players: [{ id: hostId, nick, alive: true }],
    cards: {},
  };
  rooms.set(code, room);
  return room;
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
  room.players.push({ id: playerId, nick, alive: true });
  return { room };
}

// Убирает игрока из комнаты. Если комната опустела — удаляет её.
// Если ушёл хост — хостом становится следующий игрок.
function leaveRoom(code, playerId) {
  const room = rooms.get(code);
  if (!room) return null;

  room.players = room.players.filter((p) => p.id !== playerId);
  if (room.players.length === 0) {
    rooms.delete(code);
    return null;
  }
  if (room.hostId === playerId) room.hostId = room.players[0].id;
  return room;
}

// То, что можно показывать всем: без ролей и карточек
function publicState(room) {
  return {
    code: room.code,
    hostId: room.hostId,
    phase: room.phase,
    players: room.players.map((p) => ({ id: p.id, nick: p.nick, alive: p.alive })),
  };
}

function getRoom(code) {
  return rooms.get(code);
}

module.exports = { createRoom, joinRoom, leaveRoom, publicState, getRoom };

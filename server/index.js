// Точка входа: HTTP-сервер, раздача клиента и обработка событий Socket.IO.
// Логики игры здесь минимум: проверяем запрос, вызываем функции из game.js
// и rooms.js, рассылаем результат.

const fs = require("fs");
const path = require("path");
const http = require("http");
const express = require("express");
const { Server } = require("socket.io");

const config = require("./config");
const rooms = require("./rooms");
const { assignRoles } = require("./game");
// Читает JSON из data/. Если файла нет — пустой массив и предупреждение.
function loadData(name) {
  const file = path.join(__dirname, "..", "data", name);
  if (!fs.existsSync(file)) {
    console.warn(`Нет файла data/${name}`);
    return [];
  }
  return JSON.parse(fs.readFileSync(file, "utf8"));
}
const monsters = loadData("monsters.json");
const categories = loadData("categories.json");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

// Отдаём файлы клиента из папки /client
app.use(express.static(path.join(__dirname, "..", "client")));
// Публичная справка для клиента: монстры и категории
app.get("/api/reference", (req, res) => {
  res.json({ monsters, categories });
});


// Проверка и очистка ника
function cleanNick(nick) {
  if (typeof nick !== "string") return null;
  const trimmed = nick.trim().slice(0, config.NICK_MAX_LENGTH);
  return trimmed.length > 0 ? trimmed : null;
}

// Разослать всем в комнате её публичное состояние
function broadcastRoom(room) {
  io.to(room.code).emit("room_update", rooms.publicState(room));
}

io.on("connection", (socket) => {
  console.log("Подключился:", socket.id);

  // Код комнаты, в которой сейчас этот игрок
  let currentCode = null;

  socket.on("create_room", ({ nick } = {}) => {
    const name = cleanNick(nick);
    if (!name) return socket.emit("error_msg", "Введите ник");
    if (currentCode) return socket.emit("error_msg", "Вы уже в комнате");

    const room = rooms.createRoom(socket.id, name);
    currentCode = room.code;
    socket.join(room.code); // комната Socket.IO = код комнаты
    broadcastRoom(room);
    console.log(`${name} создал комнату ${room.code}`);
  });

  socket.on("join_room", ({ code, nick } = {}) => {
    const name = cleanNick(nick);
    if (!name) return socket.emit("error_msg", "Введите ник");
    if (currentCode) return socket.emit("error_msg", "Вы уже в комнате");

    const roomCode = String(code || "").trim().toUpperCase();
    const result = rooms.joinRoom(roomCode, socket.id, name);
    if (result.error) return socket.emit("error_msg", result.error);

    currentCode = roomCode;
    socket.join(roomCode);
    broadcastRoom(result.room);
    console.log(`${name} зашёл в комнату ${roomCode}`);
  });

  socket.on("start_game", () => {
    const room = rooms.getRoom(currentCode);
    if (!room) return;
    if (room.hostId !== socket.id) return socket.emit("error_msg", "Начать игру может только хост");
    if (room.phase !== "lobby") return;
    if (room.players.length < config.MIN_PLAYERS) {
      return socket.emit("error_msg", `Нужно минимум ${config.MIN_PLAYERS} игрока`);
    }

    room.cards = assignRoles(room.players, monsters);
    room.phase = "roles";
    broadcastRoom(room);

    // Каждому — ЛИЧНО его карточку. io.to(socketId) отправляет одному игроку.
    for (const p of room.players) {
      io.to(p.id).emit("your_card", room.cards[p.id]);
    }
    console.log(`Игра в комнате ${room.code} началась`);

    // Следующий шаг: через config.CARD_READ_TIME секунд начать первый раунд
  });

  socket.on("disconnect", () => {
    console.log("Отключился:", socket.id);
    if (!currentCode) return;
    const room = rooms.leaveRoom(currentCode, socket.id);
    if (room) broadcastRoom(room);
  });
});

server.listen(config.PORT, () => {
  console.log(`Сервер запущен: http://localhost:${config.PORT}`);
});

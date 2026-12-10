// Точка входа: HTTP-сервер, раздача клиента и приём событий Socket.IO.
// Логики игры здесь нет: события проверяются и передаются в flow.js.

const fs = require("fs");
const path = require("path");
const http = require("http");
const express = require("express");
const { Server } = require("socket.io");

const config = require("./config");
const rooms = require("./rooms");
const { createFlow } = require("./flow");

// ---------- Данные из data/ ----------

// Читает JSON из data/. Если файла нет — пустой массив и предупреждение.
function loadData(name) {
  const file = path.join(__dirname, "..", "data", name);
  if (!fs.existsSync(file)) {
    console.warn(`⚠ Нет файла data/${name} — игра без него не запустится`);
    return [];
  }
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

const data = {
  monsters: loadData("monsters.json"),
  categories: loadData("categories.json"),
  themes: loadData("themes.json"),
  questions: loadData("questions.json"),
};

// Вопросы можно писать строками — превращаем в { id, text }
data.questions = data.questions.map((q, i) => (typeof q === "string" ? { id: "q" + (i + 1), text: q } : q));

// ---------- HTTP ----------

const app = express();
const server = http.createServer(app);
const io = new Server(server);
const flow = createFlow(io, data);

// Клиент раздаётся из client/. Папка data/ НЕ раздаётся: там темы и вопросы.
app.use(express.static(path.join(__dirname, "..", "client")));

// Отладочная страница сервера: http://localhost:3000/debug
app.use("/debug", express.static(path.join(__dirname, "..", "debug")));

// Публичная справка для клиента: монстры и категории (Н1)
app.get("/api/reference", (req, res) => {
  res.json({ monsters: data.monsters, categories: data.categories });
});

// ---------- Socket.IO ----------

function cleanNick(nick) {
  if (typeof nick !== "string") return null;
  const trimmed = nick.trim().slice(0, config.NICK_MAX_LENGTH);
  return trimmed.length > 0 ? trimmed : null;
}

io.on("connection", (socket) => {
  let currentCode = null; // код комнаты этого игрока

  // Комната игрока или null
  const myRoom = () => (currentCode ? rooms.getRoom(currentCode) : null);

  // Секретный токен для возвращения после перезагрузки. Клиент хранит его в sessionStorage.
  const sendToken = (room) => {
    const me = room.players.find((p) => p.id === socket.id);
    socket.emit("your_token", { code: room.code, token: me.token });
  };

  // Обёртка для игровых событий: находит комнату и передаёт данные в flow
  const gameEvent = (handler) => (payload) => {
    const room = myRoom();
    if (room) handler(room, socket.id, payload || {});
  };

  socket.on("create_room", ({ nick } = {}) => {
    const name = cleanNick(nick);
    if (!name) return socket.emit("error_msg", "Введите ник");
    if (currentCode) return socket.emit("error_msg", "Вы уже в комнате");

    const room = rooms.createRoom(socket.id, name);
    currentCode = room.code;
    socket.join(room.code); // комната Socket.IO = код комнаты
    sendToken(room);
    flow.broadcastRoom(room);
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
    sendToken(result.room);
    flow.broadcastRoom(result.room);
    console.log(`${name} зашёл в комнату ${roomCode}`);
  });

  socket.on("start_game", () => {
    const room = myRoom();
    if (!room) return;
    if (room.hostId !== socket.id) return socket.emit("error_msg", "Начать игру может только хост");
    if (room.phase !== "lobby" && room.phase !== "game_over") return;
    if (room.players.length < config.MIN_PLAYERS) {
      return socket.emit("error_msg", `Нужно минимум ${config.MIN_PLAYERS} игрока`);
    }
    const error = flow.startGame(room);
    if (error) return socket.emit("error_msg", error);
    console.log(`Игра в комнате ${room.code} началась`);
  });

  socket.on("select_character", gameEvent(flow.onSelectCharacter));
    socket.on("return_lobby", gameEvent(flow.returnToLobby));
  socket.on("pick_question", gameEvent(flow.onPickQuestion));
  socket.on("answer", gameEvent(flow.onAnswer));
  socket.on("bar_pick", gameEvent(flow.onBarPick));
  socket.on("chat", gameEvent(flow.onChat));
  socket.on("vote", gameEvent(flow.onVote));
  socket.on("hunt", gameEvent(flow.onHunt));
  socket.on("spy", gameEvent(flow.onSpy));

  // Вернуться в игру после перезагрузки страницы
  socket.on("rejoin", ({ code, token } = {}) => {
    if (currentCode) return;
    const room = rooms.getRoom(String(code || "").trim().toUpperCase());
    const p = room && typeof token === "string" && room.players.find((x) => x.token === token);
    if (!p || p.connected) return socket.emit("rejoin_failed", "Игра не найдена или время на возвращение вышло");

    clearTimeout(p.leaveTimer);
    p.leaveTimer = null;
    rooms.renameId(room, p.id, socket.id); // все данные игрока — на новое подключение
    p.connected = true;
    currentCode = room.code;
    socket.join(room.code);
    flow.onRejoin(room, socket.id);
    console.log(`${p.nick} вернулся в комнату ${room.code}`);
  });

  // Выйти из комнаты по кнопке «Выйти» — сразу, без ожидания
  socket.on("leave_room", () => {
    if (!currentCode) return;
    const room = rooms.leaveRoom(currentCode, socket.id);
    socket.leave(currentCode);
    currentCode = null;
    if (room) flow.onPlayerLeft(room);
  });

  // Потеря связи (закрыл вкладку, перезагрузил страницу) — ждём RECONNECT_TIME секунд
  socket.on("disconnect", () => {
    if (!currentCode) return;
    const room = rooms.getRoom(currentCode);
    if (room) flow.onDisconnect(room, socket.id);
  });
});

server.listen(config.PORT, () => {
  console.log(`Сервер запущен: http://localhost:${config.PORT}`);
});

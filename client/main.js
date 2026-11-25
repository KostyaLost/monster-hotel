// Временный тестовый клиент: вход, лобби, карточка роли.

const socket = io();
const $ = (id) => document.getElementById(id);

// Показать один экран, остальные скрыть
function show(screenId) {
  document.querySelectorAll(".screen").forEach((s) => s.classList.add("hidden"));
  $(screenId).classList.remove("hidden");
}

// --- Действия игрока -> сервер ---

$("btn-create").onclick = () => {
  socket.emit("create_room", { nick: $("nick").value });
};

$("btn-join").onclick = () => {
  socket.emit("join_room", { nick: $("nick").value, code: $("code").value });
};

$("btn-start").onclick = () => {
  socket.emit("start_game");
};

// --- События сервера -> экран ---

socket.on("error_msg", (text) => {
  $("error").textContent = text;
  setTimeout(() => ($("error").textContent = ""), 3000);
});

socket.on("room_update", (room) => {
  if (room.phase !== "lobby") return;
  show("screen-lobby");
  $("room-code").textContent = room.code;
  // textContent, а не innerHTML: ник может содержать HTML-теги
  $("players").replaceChildren(
    ...room.players.map((p) => {
      const li = document.createElement("li");
      li.textContent = p.nick + (p.id === room.hostId ? " (хост)" : "");
      return li;
    })
  );

  const iAmHost = room.hostId === socket.id;
  $("btn-start").classList.toggle("hidden", !iAmHost);
  $("wait-host").classList.toggle("hidden", iAmHost);
});

socket.on("your_card", (card) => {
  show("screen-card");
  if (card.role === "hunter") {
    $("card-title").textContent = "Ты охотник";
    $("card-text").textContent = `Твоё прикрытие: ${card.cover.name}. Не выдай себя!`;
  } else {
    $("card-title").textContent = `Ты ${card.monster.name}`;
    $("card-text").textContent = "Найди охотника, пока он не нашёл тебя.";
  }
});

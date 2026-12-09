// Проверка переподключения: игрок «перезагружает страницу» посреди игры и возвращается.
// Запуск: npm run rejoin

process.env.FAST = "1"; // таймеры по 1–3 с, ожидание возвращения — 3 с
process.env.PORT = "3997";
process.env.MIN_PLAYERS = "2";

const { io } = require("socket.io-client");
const URL = "http://localhost:3997";
let failed = 0;
const check = (name, ok) => {
  console.log(`${ok ? "✅" : "❌"} ${name}`);
  if (!ok) failed++;
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Бот, который сам отвечает на свидании, голосует «пропустить» и запоминает события
function bot(nick) {
  const s = io(URL, { forceNew: true });
  const b = { nick, s, events: {}, token: null, code: null, card: null };
  s.onAny((e, d) => (b.events[e] = (b.events[e] || []).concat([d])));
  s.on("your_token", (t) => Object.assign(b, t));
  s.on("your_card", (c) => (b.card = c));
  s.on("question_options", (o) => s.emit("pick_question", { id: o.options[0].id }));
  s.on("question", (q) => q.askerId !== s.id && s.emit("answer", { text: "ответ" }));
  s.on("phase", (p) => p.name === "vote" && s.emit("vote", { targetId: "skip" }));
  return b;
}

(async () => {
  require("../server/index.js");
  await wait(400);

  const A = bot("Аня");
  const B = bot("Боря");
  const C = bot("Вика");
  await wait(300);
  A.s.emit("create_room", { nick: A.nick });
  await wait(300);
  B.s.emit("join_room", { code: A.code, nick: B.nick });
  C.s.emit("join_room", { code: A.code, nick: C.nick });
  await wait(300);
  check("каждому пришёл токен", Boolean(A.token && B.token && C.token));
  A.s.emit("start_game");

  // Ждём начала свиданий
  for (let i = 0; i < 50 && !(B.events.phase || []).some((p) => p.name === "dates"); i++) await wait(100);
  const cardBefore = JSON.stringify(B.card);
  const oldId = B.s.id;

  // Боря «перезагружает страницу», Вика уходит насовсем
  B.s.disconnect();
  C.s.disconnect();
  await wait(500);

  const B2 = bot("Боря");
  await wait(300);
  B2.s.emit("rejoin", { code: B.code, token: B.token });
  await wait(500);

  check("вернувшемуся снова пришла его карточка", JSON.stringify(B2.card) === cardBefore);
  check("пришла текущая фаза с оставшимися секундами", (B2.events.phase || []).length > 0);
  check("пришла тема раунда", (B2.events.round_start || []).length > 0);
  const upd = (A.events.room_update || []).at(-1);
  const me = upd && upd.players.find((p) => p.id === B2.s.id);
  check("остальные видят его в игре под новым id", Boolean(me && me.alive && me.connected && !upd.players.some((p) => p.id === oldId)));

  // Чужой токен не пускает
  const X = bot("Хакер");
  await wait(300);
  X.s.emit("rejoin", { code: B.code, token: "неправильный" });
  await wait(300);
  check("с неправильным токеном — rejoin_failed", (X.events.rejoin_failed || []).length > 0);
  X.s.close();

  // Вика не вернулась: через 3 секунды (FAST) она выбывает
  await wait(3500);
  const upd2 = (A.events.room_update || []).at(-1);
  const vika = upd2.players.find((p) => p.nick === "Вика");
  check("не вернувшийся за отведённое время выбывает", Boolean(vika && !vika.alive) || Boolean((A.events.game_over || []).length));

  // Игра доходит до конца, и вернувшийся видит финал
  for (let i = 0; i < 300 && !(B2.events.game_over || []).length; i++) await wait(100);
  check("вернувшийся игрок получил финал игры", (B2.events.game_over || []).length > 0);

  console.log(failed === 0 ? "\n✅ Переподключение работает" : `\n❌ Ошибок: ${failed}`);
  process.exit(failed === 0 ? 0 : 1);
})();

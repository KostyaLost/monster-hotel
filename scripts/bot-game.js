// Автоматическая проверка сервера: боты проходят целые партии от лобби до финала.
// Запуск: npm run bots            (5 ботов, 3 партии)
//         npm run bots -- 4 10     (4 бота, 10 партий)
//
// Скрипт сам запускает сервер в ускоренном режиме (FAST=1) на порту 3999,
// поэтому основной сервер можно не останавливать.

process.env.FAST = "1";
process.env.PORT = "3999";
process.env.MIN_PLAYERS = "2";

const { io } = require("socket.io-client");
const { monsters } = { monsters: require("../data/monsters.json") };

const BOTS = Number(process.argv[2]) || 5;
const GAMES = Number(process.argv[3]) || 3;
const URL = "http://localhost:3999";

let problems = 0;
const fail = (msg) => {
  problems++;
  console.log("  ❌ " + msg);
};

function playOneGame(gameNo) {
  return new Promise((resolve) => {
    const bots = [];
    const stats = { phases: [], blocked: 0, clues: 0, dates: 0, answers: 0, bar: 0, alibi: 0, chats: 0 };
    let code = null;
    let finished = false;

    const timeout = setTimeout(() => {
      fail(`партия ${gameNo} не закончилась за 120 секунд (последняя фаза: ${stats.phases.at(-1)})`);
      done();
    }, 120000);

    function done(result) {
      if (finished) return;
      finished = true;
      clearTimeout(timeout);
      bots.forEach((b) => b.socket.close());
      resolve(result);
    }

    for (let i = 0; i < BOTS; i++) {
      const bot = { nick: `Бот${i + 1}`, socket: io(URL, { forceNew: true }), card: null, alive: true, players: [] };
      bots.push(bot);
      const s = bot.socket;

      s.on("error_msg", (m) => fail(`${bot.nick} получил ошибку: ${m}`));
      s.on("room_update", (r) => {
        bot.players = r.players;
        const me = r.players.find((p) => p.id === s.id);
        if (me) bot.alive = me.alive;
        if (i === 0 && !code) {
          code = r.code;
          bots.slice(1).forEach((b) => b.socket.emit("join_room", { code, nick: b.nick }));
        }
        if (i === 0 && r.phase === "lobby" && r.players.length === BOTS) s.emit("start_game");
      });

      s.on("your_card", (card) => (bot.card = card));

      s.on("round_start", (r) => {
        // Проверка тайны: охотник не должен знать тему, монстр должен
        if (bot.card.role === "hunter" && (r.theme || r.word)) fail("охотнику пришла настоящая тема!");
        if (bot.card.role === "monster" && (!r.theme || !r.word)) fail("монстру не пришли тема и слово");
        if (bot.card.role === "hunter" && (!r.themeOptions || r.themeOptions.length !== 3)) fail("у охотника нет 3 вариантов темы");
      });

      s.on("date_start", (d) => {
        stats.dates++;
        if (d.bar) {
          const target = bot.players.find((p) => p.alive && p.id !== s.id);
          if (target) s.emit("bar_pick", { targetId: target.id });
          stats.bar++;
        }
      });

      s.on("question_options", ({ options }) => {
        if (options.length !== 3) fail("пришло не 3 вопроса");
        s.emit("pick_question", { id: options[0].id });
      });

      s.on("question", (q) => {
        if (q.askerId === s.id) return;
        // Первый ответ первого бота — с запретным словом, чтобы проверить фильтр
        if (i === 0 && stats.blocked === 0) {
          s.emit("answer", { text: "Обожаю К л а д б и щ е ночью" });
          setTimeout(() => s.emit("answer", { text: `Ответ от ${bot.nick}` }), 100);
        } else {
          s.emit("answer", { text: `Ответ от ${bot.nick}` });
        }
      });

      s.on("blocked", () => stats.blocked++);
      s.on("answer_shown", () => i === 0 && stats.answers++);
      s.on("clue", (c) => {
        stats.clues++;
        if (!c.text || !c.aboutNick) fail("улика без текста или ника");
      });
      s.on("alibi", () => stats.alibi++);
      s.on("chat_message", () => i === 0 && stats.chats++);

      s.on("phase", ({ name, round }) => {
        if (i === 0) stats.phases.push(`${name}${round ? "#" + round : ""}`);
        const alive = bot.players.filter((p) => p.alive && p.id !== s.id);
        if (!bot.alive) return;

        if (name === "discussion") s.emit("chat", { text: `Я ${bot.nick}, я точно не охотник` });
        if (name === "vote") {
          // Половина голосует случайно, половина пропускает
          const target = Math.random() < 0.5 && alive.length ? alive[Math.floor(Math.random() * alive.length)].id : "skip";
          s.emit("vote", { targetId: target });
        }
        if (name === "night" && bot.card.role === "hunter" && alive.length) {
          const target = alive[Math.floor(Math.random() * alive.length)];
          // В чётные ночи охотник выбирает одно: слежка или охота
          if (round % 2 === 0 && Math.random() < 0.5) {
            s.emit("spy", { targetId: target.id });
            s.emit("hunt", { targetId: target.id, monsterId: monsters[0].id }); // должно быть отклонено
            stats.spies = (stats.spies || 0) + 1;
          } else {
            const guess = monsters[Math.floor(Math.random() * monsters.length)].id;
            s.emit("hunt", { targetId: target.id, monsterId: guess });
          }
        }
      });

      s.on("game_over", (r) => {
        if (i !== 0) return;
        console.log(`  Партия ${gameNo}: победили ${r.winner === "hunter" ? "ОХОТНИК" : "МОНСТРЫ"} — ${r.reason}`);
        console.log(`    фазы: ${stats.phases.join(" → ")}`);
        console.log(`    темы: ${r.themes.join(", ")}`);
        console.log(`    свиданий: ${stats.dates}, улик: ${stats.clues}, бар: ${stats.bar}, алиби: ${stats.alibi}, чат: ${stats.chats}, фильтр сработал: ${stats.blocked}`);
        if (stats.blocked === 0) fail("фильтр не сработал на «К л а д б и щ е»");
        if (stats.clues === 0) fail("не выдано ни одной улики");
        if (Object.keys(r.cards).length !== BOTS) fail("в финале не все карточки");
        setTimeout(() => done(r), 200);
      });
    }

    bots[0].socket.emit("create_room", { nick: bots[0].nick });
  });
}

(async () => {
  require("../server/index.js");
  await new Promise((r) => setTimeout(r, 500));
  console.log(`\nБотов: ${BOTS}, партий: ${GAMES}\n`);
  for (let n = 1; n <= GAMES; n++) await playOneGame(n);
  console.log(problems === 0 ? "\n✅ Все партии прошли без ошибок\n" : `\n❌ Проблем: ${problems}\n`);
  process.exit(problems === 0 ? 0 : 1);
})();

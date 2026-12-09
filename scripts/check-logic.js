// Проверка чистых функций из server/game.js без запуска сервера.
// Запуск: npm run check

const g = require("../server/game");
const themes = require("../data/themes.json");
const monsters = require("../data/monsters.json");
const categories = require("../data/categories.json");

let failed = 0;
function check(name, ok) {
  console.log(`${ok ? "✅" : "❌"} ${name}`);
  if (!ok) failed++;
}

// ---- Фильтр ----
const banned = g.buildBannedList(themes);
check("фильтр ловит «кладбище»", g.isBanned("люблю кладбище", banned));
check("фильтр ловит падеж «кладбищем»", g.isBanned("гулял за кладбищем", banned));
check("фильтр ловит «К л а д б и щ е»", g.isBanned("К л а д б и щ е", banned));
check("фильтр ловит латинскую k: «kладбище»", g.isBanned("kладбище", banned));
check("фильтр ловит «тема»", g.isBanned("а какая тема?", banned));
check("фильтр НЕ трогает «система»", !g.isBanned("сложная система", banned));
check("фильтр НЕ трогает обычный ответ", !g.isBanned("Там, где тихо, туман и старая ограда", banned));

// Личные слова тем не должны блокироваться фильтром, иначе их нельзя сказать
const blockedWords = themes.flatMap((t) => t.words.filter((w) => g.isBanned(w, banned)).map((w) => `${t.name}: ${w}`));
check(`ни одно личное слово не блокируется фильтром ${blockedWords.length ? "(" + blockedWords.join(", ") + ")" : ""}`, blockedWords.length === 0);

// ---- Голосование ----
const votes = new Map([["a", "c"], ["b", "c"], ["c", "skip"], ["d", "a"]]);
check("выселяется лидер голосования", g.countVotes(votes, ["a", "b", "c", "d"]) === "c");
check("ничья — никого", g.countVotes(new Map([["a", "c"], ["b", "d"]]), ["a", "b", "c", "d"]) === null);
check("пропусков не меньше — никого", g.countVotes(new Map([["a", "c"]]), ["a", "b", "c"]) === null);

// ---- Победа ----
const players = [{ id: "h", alive: true }, { id: "m1", alive: true }, { id: "m2", alive: true }];
check("игра продолжается", g.checkWin(players, "h") === null);
check("охотник выселен — монстры", g.checkWin([{ id: "h", alive: false }, ...players.slice(1)], "h").winner === "monsters");
check("остался 1 монстр — охотник", g.checkWin([players[0], players[1], { id: "m2", alive: false }], "h").winner === "hunter");

// ---- Пары ----
const { pairs, barId } = g.makePairs(["a", "b", "c", "d", "e"], new Set(), new Set());
check("5 игроков → 2 пары и 1 у бара", pairs.length === 2 && Boolean(barId));
const all = [...pairs.flat(), barId].sort().join("");
check("каждый игрок ровно в одном месте", all === "abcde");

// ---- Данные ----
const catIds = new Set(categories.map((c) => c.id));
const badCats = monsters.flatMap((m) => m.categories.filter((c) => !catIds.has(c)).map((c) => `${m.id}:${c}`));
check(`категории монстров есть в categories.json ${badCats.join(", ")}`, badCats.length === 0);
const fewCats = monsters.filter((m) => m.categories.length < 2).map((m) => m.id);
check(`у каждого монстра минимум 2 категории ${fewCats.join(", ")}`, fewCats.length === 0);
const sets = monsters.map((m) => [...m.categories].sort().join(","));
check("нет двух монстров с одинаковым набором категорий", new Set(sets).size === sets.length);

console.log(failed === 0 ? "\nВсё в порядке" : `\nОшибок: ${failed}`);
process.exit(failed === 0 ? 0 : 1);

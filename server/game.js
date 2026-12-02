// Чистая логика игры: здесь нет Socket.IO и сети.
// Функции принимают данные и возвращают результат,
// поэтому их легко проверять отдельно.

// ---------- Общие помощники ----------

// Случайный элемент массива
function pickRandom(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

// Перемешивание массива (алгоритм Фишера — Йетса), возвращает новый массив
function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Ключ пары: id по алфавиту, чтобы пары "a:b" и "b:a" совпадали
function pairKey(a, b) {
  return [a, b].sort().join(":");
}

// ---------- Комнаты и роли ----------

// Код комнаты из N заглавных букв, которого ещё нет среди existingCodes.
// Буквы I и O убраны, чтобы их не путали с 1 и 0.
function generateRoomCode(existingCodes, length) {
  const letters = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  let code;
  do {
    code = "";
    for (let i = 0; i < length; i++) code += pickRandom(letters);
  } while (existingCodes.has(code));
  return code;
}

// Раздача ролей. Возвращает { [playerId]: карточка }.
// Один игрок — охотник (у него вид-прикрытие), остальные — монстры.
// Виды выбираются случайно и могут повторяться.
function assignRoles(players, monsters) {
  const hunter = pickRandom(players);
  const cards = {};
  for (const p of players) {
    const monster = pickRandom(monsters);
    cards[p.id] =
      p.id === hunter.id ? { role: "hunter", cover: monster } : { role: "monster", monster };
  }
  return cards;
}

// Вид монстра по карточке: у монстра — его вид, у охотника — прикрытие
function monsterOf(card) {
  return card.role === "hunter" ? card.cover : card.monster;
}

// Сколько раундов до рассвета
function maxRoundsFor(playerCount, config) {
  return playerCount <= 5 ? config.MAX_ROUNDS_SMALL : config.MAX_ROUNDS_LARGE;
}

// ---------- Тема вечера ----------

// Выбрать тему из неиспользованных и варианты для охотника.
// Остальные варианты берутся из той же группы, а если там мало — любые.
// Возвращает { theme, options: [названия] }.
function pickTheme(themes, usedThemes, optionsCount) {
  let available = themes.filter((t) => !usedThemes.has(t.id));
  if (available.length === 0) available = themes; // темы кончились — по второму кругу

  const theme = pickRandom(available);
  const sameGroup = shuffle(themes.filter((t) => t.group === theme.group && t.id !== theme.id));
  const others = shuffle(themes.filter((t) => t.group !== theme.group));
  const decoys = [...sameGroup, ...others].slice(0, optionsCount - 1);

  return { theme, options: shuffle([theme, ...decoys]).map((t) => t.name) };
}

// Раздать монстрам личные слова темы, по возможности без повторов.
// Возвращает { [playerId]: слово }.
function assignWords(playerIds, words) {
  const shuffled = shuffle(words);
  const result = {};
  playerIds.forEach((id, i) => (result[id] = shuffled[i % shuffled.length]));
  return result;
}

// ---------- Пары и бар ----------

// Разбить игроков на пары. Если игроков нечётно — один идёт в бар
// (тот, кто там ещё не сидел). Пары прошлого раунда по возможности не повторяются.
// Возвращает { pairs: [[a, b], ...], barId, resetBar }.
// resetBar = true значит: в баре уже были все, историю бара нужно очистить.
function makePairs(playerIds, lastPairs, barHistory) {
  let best = null;
  for (let attempt = 0; attempt < 20; attempt++) {
    const order = shuffle(playerIds);
    let barId = null;
    let resetBar = false;

    if (order.length % 2 === 1) {
      barId = order.find((id) => !barHistory.has(id));
      if (!barId) {
        barId = order[0];
        resetBar = true;
      }
      order.splice(order.indexOf(barId), 1);
    }

    const pairs = [];
    for (let i = 0; i + 1 < order.length; i += 2) pairs.push([order[i], order[i + 1]]);

    best = { pairs, barId, resetBar };
    const repeats = pairs.some(([a, b]) => lastPairs.has(pairKey(a, b)));
    if (!repeats) return best;
  }
  return best; // за 20 попыток без повторов не вышло — берём последний вариант
}

// ---------- Свидания ----------

// N случайных вопросов, которые этой паре ещё не задавали
function pickQuestions(questions, askedIds, n) {
  let pool = questions.filter((q) => !askedIds.has(q.id));
  if (pool.length < n) pool = questions;
  return shuffle(pool).slice(0, n);
}

// ---------- Улики ----------

// Улика о монстре: случайная категория его вида, которую этот игрок
// про этого партнёра ещё не получал, и случайная фраза из неё.
// Возвращает { categoryId, text }.
function pickClue(monster, alreadyCategoryIds, categoriesById) {
  const valid = monster.categories.filter((c) => categoriesById[c]);
  let pool = valid.filter((c) => !alreadyCategoryIds.includes(c));
  if (pool.length === 0) pool = valid;
  if (pool.length === 0) return { categoryId: null, text: "Ничего необычного ты не заметил." };

  const categoryId = pickRandom(pool);
  return { categoryId, text: pickRandom(categoriesById[categoryId].clues) };
}

// ---------- Голосование и победа ----------

// votes — Map { voterId -> targetId | "skip" }, aliveIds — кто может голосовать.
// Не проголосовавшие считаются пропуском.
// Выселяется игрок с максимумом голосов, если он один такой
// и его голосов строго больше, чем пропусков. Иначе null.
function countVotes(votes, aliveIds) {
  const tally = {};
  let skips = 0;
  for (const id of aliveIds) {
    const target = votes.get(id);
    if (!target || target === "skip") skips++;
    else tally[target] = (tally[target] || 0) + 1;
  }

  let max = 0;
  let leaders = [];
  for (const [id, count] of Object.entries(tally)) {
    if (count > max) {
      max = count;
      leaders = [id];
    } else if (count === max) {
      leaders.push(id);
    }
  }
  return leaders.length === 1 && max > skips ? leaders[0] : null;
}

// Проверка победы. Возвращает { winner, reason } или null, если игра продолжается.
function checkWin(players, hunterId) {
  const hunter = players.find((p) => p.id === hunterId);
  if (!hunter || !hunter.alive) {
    return { winner: "monsters", reason: "Охотник раскрыт и выселен из отеля" };
  }
  const aliveMonsters = players.filter((p) => p.alive && p.id !== hunterId).length;
  if (aliveMonsters <= 1) {
    return { winner: "hunter", reason: "Монстров осталось слишком мало, чтобы выселить охотника" };
  }
  return null;
}

// ---------- Фильтр запретных слов ----------

// Похожие латинские буквы, которыми пытаются обойти фильтр
const LATIN_TO_CYRILLIC = { a: "а", e: "е", o: "о", p: "р", c: "с", x: "х", k: "к", y: "у", m: "м", t: "т", h: "н", b: "в" };

// Нижний регистр, ё → е, латиница → кириллица, всё кроме русских букв — в пробелы
function normalizeWords(text) {
  return text
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[a-z]/g, (ch) => LATIN_TO_CYRILLIC[ch] || ch)
    .replace(/[^а-я]+/g, " ")
    .trim();
}

// Собрать список запретных слов из всех тем (один раз при запуске сервера)
function buildBannedList(themes) {
  const extra = ["тема", "локация", "загадано", "загадали"];
  const words = [...themes.flatMap((t) => t.banned || []), ...extra];
  return [...new Set(words.map((w) => normalizeWords(w)).filter(Boolean))];
}

// Есть ли в тексте запретное слово.
// 1) Любое слово текста начинается с первых 5 букв запретного (ловит падежи: «кладбищем»).
// 2) Текст без пробелов содержит запретное слово целиком
//    (ловит «К л а д б и щ е»). Для коротких слов (< 5 букв) только пункт 1,
//    иначе «тема» находилась бы внутри «система».
function isBanned(text, bannedList) {
  const normalized = normalizeWords(text);
  if (!normalized) return false;
  const words = normalized.split(" ");
  const joined = words.join("");

  return bannedList.some((banned) => {
    const prefix = banned.slice(0, 5);
    if (words.some((w) => w.startsWith(prefix))) return true;
    const compact = banned.replace(/ /g, "");
    return compact.length >= 5 && joined.includes(compact);
  });
}

module.exports = {
  pickRandom,
  shuffle,
  pairKey,
  generateRoomCode,
  assignRoles,
  monsterOf,
  maxRoundsFor,
  pickTheme,
  assignWords,
  makePairs,
  pickQuestions,
  pickClue,
  countVotes,
  checkWin,
  normalizeWords,
  buildBannedList,
  isBanned,
};

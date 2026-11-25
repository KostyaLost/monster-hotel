// Чистая логика игры: здесь нет Socket.IO и сети.
// Функции принимают данные и возвращают результат,
// поэтому их легко проверять отдельно.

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

// Раздача ролей.
// players  — массив игроков [{ id, nick }]
// monsters — массив видов из data/monsters.json
// Возвращает объект { [playerId]: карточка }.
// Один игрок становится охотником, остальные — монстрами.
// Виды выбираются случайно и могут повторяться.
function assignRoles(players, monsters) {
  const hunter = pickRandom(players);
  const cards = {};

  for (const p of players) {
    const monster = pickRandom(monsters);
    if (p.id === hunter.id) {
      // У охотника вид монстра — это его прикрытие
      cards[p.id] = { role: "hunter", cover: monster };
    } else {
      cards[p.id] = { role: "monster", monster };
    }
  }
  return cards;
}

module.exports = { pickRandom, shuffle, generateRoomCode, assignRoles };

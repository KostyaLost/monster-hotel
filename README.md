# Отель свиданий для монстров

Мультиплеерная пиксельная веб-игра на 4–8 игроков. Правила — в документе «Отель свиданий для монстров — правила и механика», задачи команды — в «ТЗ команды».

## Запуск

```bash
npm install     # один раз и после изменений package.json
npm run dev     # сервер, перезапускается сам при сохранении файлов
```

Открыть http://localhost:3000. Для проверки на одном компьютере — несколько вкладок, часть в режиме инкогнито.

| Режим | Linux / macOS | Windows PowerShell |
| --- | --- | --- |
| играть вдвоём-втроём | `MIN_PLAYERS=2 npm run dev` | `$env:MIN_PLAYERS=2; npm run dev` |
| все таймеры по 1–3 секунды | `FAST=1 npm run dev` | `$env:FAST=1; npm run dev` |

## Структура

```
server/
  index.js    — запуск сервера, /api/reference, приём событий Socket.IO
  flow.js     — ход игры: фазы, таймеры, реакции на действия игроков (появится на этапе Н2)
  game.js     — чистая логика без сети: роли, темы, пары, улики, голоса, фильтр
  rooms.js    — комнаты: создание, вход, выход, публичное состояние
  config.js   — все таймеры и числа игры
client/       — интерфейс
data/         — монстры, категории, темы, вопросы
```

## Главное правило сервера

Сервер — единственный источник правды. Он проверяет каждое действие (та ли фаза, твой ли ход, жив ли игрок) и никогда не отправляет клиенту чужие роли, тему охотнику, чужие улики и выбор охотника. Папка `data/` не раздаётся браузеру.

## Данные в data/

```json
// monsters.json
{ "id": "vampire", "name": "Вампир", "categories": ["cannibals", "undead", "harm", "bloodsuckers", "cursed"], "sprite": "vampire.png" }
// categories.json
{ "id": "bloodsuckers", "name": "Кровососы", "clues": ["На воротнике капля крови", "..."], "habit": "..." }
// themes.json
{ "id": "graveyard", "name": "Кладбище", "group": "gloomy", "banned": ["кладбище", "погост"], "words": ["ограда", "туман", "..."] }
// questions.json
{ "id": "q1", "text": "Где ты провёл бы идеальную ночь?" }
```

Категории (id одинаковые в `monsters.json` и `categories.json`): `cannibals`, `undead`, `spirits`, `water`, `vengeful`, `harm`, `bloodsuckers`, `flesh_eaters`, `life_drainers`, `seducers`, `cursed`, `ancient`, `beasts`, `invisible`, `pranksters`. Можно добавлять новые, если каждая встречается хотя бы у двух монстров.

Правила для данных:
- `sprite` — имя файла картинки монстра, сама картинка лежит в `client/assets/images/monsters/` (сервер раздаёт браузеру только папку `client/`).
- Вопросы — объекты `{ "id", "text" }`. Строки без id сервер тоже примет, но id нужен, чтобы вопросы не повторялись на свидании.
- Запретные слова (`banned`) — не короче 5 букв: короткие («лес», «бор», «бал») блокируют обычные слова вроде «лестница», «борщ», «балкон».
- Личное слово темы (`words`) не должно начинаться так же, как запретное слово любой темы, иначе монстр не сможет его сказать.

`GET /api/reference` → `{ monsters, categories }` — публичная справка для клиента.

## События Socket.IO

Фазы: `lobby → roles → dates → clues → discussion → vote → night → morning → (dates…) → game_over`.

| Клиент → сервер | Сервер → клиент | Кому |
| --- | --- | --- |
| `create_room {nick}`, `join_room {code, nick}` | `room_update {code, hostId, phase, round, players: [{id, nick, alive}]}` | всей комнате |
| — | `error_msg "текст"` | одному |
| `start_game` (хост, в лобби или после финала) | `your_card {role: "monster", monster}` или `{role: "hunter", cover}` | лично |
| — | `phase {name, seconds, round}` | всей комнате |
| — | `round_start {round, theme, word}` или `{round, themeOptions: [3 названия]}` | лично |
| — | `date_start {partnerId, partnerNick, firstAskerId}` или `{bar: true}` | лично |
| — | `question_options {turn, options: [{id, text}]}` | только спрашивающему |
| `pick_question {id}` | `question {turn, askerId, text}` | обоим в паре |
| `answer {text}` (до 100 символов) | `answer_shown {turn, fromId, text, silent}` | обоим в паре |
| — | `blocked {reason}` | тому, кто написал запретное слово |
| `bar_pick {targetId}` | `clue {aboutId, aboutNick, text, source}` | лично |
| `chat {text}` (до 150 символов, раз в 3 с) | `chat_message {fromId, nick, text}` | всей комнате, пишут только живые |
| `vote {targetId \| "skip"}` | `vote_result {votes: [{from, to}], evictedId, card}` | всей комнате |
| `hunt {targetId, monsterId}`, `spy {targetId}` (чётные раунды) | `morning {caughtId, card, attemptedId}` | всей комнате |
| — | `alibi {playerId, nick}` | лично жертве неудачной охоты |
| — | `game_over {winner, reason, hunterId, cards, themes, filterLog}` | всей комнате |

`source` у улики: `"date"`, `"bar"`, `"spy"`. `winner`: `"monsters"` или `"hunter"`. В `vote_result` поле `to` равно `null`, если игрок пропустил голосование. В `game_over.cards` у каждого игрока есть `nick`.

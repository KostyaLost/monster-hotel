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

## Проверки

```bash
npm run check          # логика: фильтр, голосование, победа, пары, данные в data/
npm run bots           # 5 ботов проходят 3 партии от лобби до финала
npm run bots -- 8 5    # 8 ботов, 5 партий
npm run rejoin         # проверка переподключения после перезагрузки страницы
```

Перед каждым коммитом в `server/` или `data/` запускать обе.

## Структура

```
server/
  index.js    — запуск сервера, /api/reference, приём событий Socket.IO
  flow.js     — ход игры: фазы, таймеры, реакции на действия игроков
  game.js     — чистая логика без сети: роли, темы, пары, улики, голоса, фильтр
  rooms.js    — комнаты: создание, вход, выход, публичное состояние
  config.js   — все таймеры и числа игры
client/       — интерфейс
data/         — монстры, категории, темы, вопросы
scripts/      — проверки (check-logic.js, bot-game.js)
```

## Переподключение

Если игрок потерял связь (перезагрузил страницу, закрыл вкладку), он не выбывает сразу: сервер ждёт `RECONNECT_TIME` секунд (60). Вернуться можно событием `rejoin` с токеном из `your_token`. При возвращении у игрока новый `socket.id`, сервер переносит на него все данные, а остальные видят его в `room_update` уже под новым id. Кнопка «Выйти» должна слать `leave_room` — тогда игрок выходит сразу.

## Главное правило сервера

Сервер — единственный источник правды. Он проверяет каждое действие (та ли фаза, твой ли ход, жив ли игрок) и никогда не отправляет клиенту чужие роли, тему охотнику, чужие улики и выбор охотника. Папка `data/` не раздаётся браузеру.

## Данные в data/

```json
// monsters.json
{ "id": "vampire", "name": "Вампир", "categories": ["cannibals", "harm", "bloodsuckers", "cursed"], "sprite": "vampire.png" }
// categories.json
{ "id": "bloodsuckers", "name": "Кровососы", "clues": ["На воротнике капля крови", "..."], "habit": "..." }
// themes.json
{ "id": "graveyard", "name": "Кладбище", "group": "gloomy", "banned": ["кладбище", "погост"], "words": ["ограда", "туман", "..."] }
// questions.json
{ "id": "q1", "text": "Где ты провёл бы идеальную ночь?" }
```

Категории: `cannibals`, `spirits`, `water`, `vengeful`, `demons`, `harm`, `bloodsuckers`, `flesh_eaters`, `life_drainers`, `seducers`, `cursed`, `ancient`, `beasts`, `invisible`, `pranksters`, `deals`.

`GET /api/reference` → `{ monsters, categories }` — публичная справка для клиента.

## События Socket.IO

Фазы: `lobby → starting (отсчёт 5 с) → roles → dates → clues → discussion → vote → night → morning → (dates…) → game_over`.

| Клиент → сервер | Сервер → клиент | Кому |
| --- | --- | --- |
| `create_room {nick}`, `join_room {code, nick}` | `room_update {code, hostId, phase, round, players: [{id, nick, alive, avatar, connected}]}` | всей комнате |
| — | `error_msg "текст"` | одному |
| — | `your_token {code, token}` (после create/join/rejoin) | лично; клиент хранит в `sessionStorage` |
| `rejoin {code, token}` (после перезагрузки страницы) | всё для текущего экрана: `your_token`, `room_update`, `your_card`, `phase` (оставшиеся секунды), `round_start`, все прошлые `clue` и `alibi`, текущее свидание, `game_over` | лично |
| — | `rejoin_failed "текст"` (игра не найдена или время вышло) | лично; клиент очищает `sessionStorage` и показывает приветствие |
| `leave_room` (кнопка «Выйти») | `room_update` | всей комнате |
| `select_character {characterId}` (в лобби и в фазе `roles`; только внешний вид) | `room_update`, у игрока поле `avatar` | всей комнате |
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
| `hunt {targetId, monsterId}` или `spy {targetId}` (слежка — только в чётные раунды и вместо охоты) | `morning {caughtId, card, attemptedId}` | всей комнате |
| — | `alibi {playerId, nick}` | лично жертве неудачной охоты, только если живых ≥ 5 (`ALIBI_MIN_ALIVE` в config.js) |
| — | `game_over {winner, reason, hunterId, cards, themes, filterLog}` | всей комнате |

`source` у улики: `"date"`, `"bar"`, `"spy"`. `winner`: `"monsters"` или `"hunter"`. В `vote_result` поле `to` равно `null`, если игрок пропустил голосование. В `game_over.cards` у каждого игрока есть `nick`.

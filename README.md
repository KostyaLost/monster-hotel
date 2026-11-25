# Отель свиданий для монстров

Мультиплеерная пиксельная веб-игра на 4–8 игроков. Правила — в документе «Отель свиданий для монстров — правила и механика».

## Запуск

```bash
npm install     # один раз, ставит express и socket.io
npm start       # запуск сервера
```

Открыть http://localhost:3000. Для проверки на одном компьютере откройте несколько вкладок в режиме инкогнито.

Чтобы тестировать вдвоём-втроём, а не вчетвером:

```bash
MIN_PLAYERS=2 npm start              # Linux / macOS
set MIN_PLAYERS=2 && npm start       # Windows (cmd)
$env:MIN_PLAYERS=2; npm start        # Windows (PowerShell)
```

`npm run dev` перезапускает сервер сам при каждом сохранении файла.

## Структура

```
server/
  index.js    — запуск сервера и обработка событий Socket.IO
  rooms.js    — комнаты: создание, вход, выход, публичное состояние
  game.js     — чистая логика игры без сети (роли, пары, голоса...)
  config.js   — все таймеры и числа игры
client/       — интерфейс (сейчас временный тестовый)
data/         — JSON с монстрами, категориями, темами, вопросами
```

## События

Слева — что шлёт клиент, справа после стрелки — что отвечает сервер. Меняем только по договорённости всей команды.

```
create_room / join_room {code, nick}      → room_update {code, hostId, phase, players}
                                          → error_msg "текст"
start_game                                → your_card {role, monster | cover}
                                          → round_start {round, theme, word | themeOptions}
                                          → date_start {partnerId | bar: true, firstAsker}
                                          → question_options [3 вопроса]
pick_question {id}                        → question {text, askerId}
answer {text}                             → answer_shown {text} | blocked
                                          → clue {aboutId, text}
                                          → phase {name, endsAt}
chat {text}                               → chat_message {from, text}
vote {targetId | "skip"}                  → vote_result {votes, evicted, card}
hunt {targetId, monster} / spy {targetId} → morning {caught, card} / alibi {playerId}
                                          → game_over {winner, cards, themes}
```

Готово: `create_room`, `join_room`, `start_game`, `room_update`, `your_card`, `error_msg`.

## Главное правило сервера

Сервер — единственный источник правды. Чужие роли, улики, темы и выбор охотника никогда не отправляются клиенту, даже скрыто: их можно увидеть в DevTools.

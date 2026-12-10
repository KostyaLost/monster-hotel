// Все настраиваемые числа игры в одном месте.
// Меняем их после тестов, не трогая логику.
//
// Для отладки:
//   MIN_PLAYERS=2 npm run dev   — играть вдвоём-втроём
//   FAST=1 npm run dev          — все таймеры по 1–3 секунды (для проверки ботами)
// В PowerShell: $env:MIN_PLAYERS=2; $env:FAST=1; npm run dev

const FAST = process.env.FAST === "1";

module.exports = {
  PORT: process.env.PORT || 3000,

  MIN_PLAYERS: Number(process.env.MIN_PLAYERS) || 1,
  MAX_PLAYERS: 8,

  NICK_MAX_LENGTH: 12,
  ROOM_CODE_LENGTH: 4,

  // Таймеры фаз в секундах
  RECONNECT_TIME: FAST ? 3 : 60, // сколько секунд ждём игрока после потери связи
  START_COUNTDOWN: FAST ? 1 : 5, // отсчёт после «Старт», до раздачи карточек
  CARD_READ_TIME: FAST ? 1 : 20,
  QUESTION_PICK_TIME: FAST ? 1 : 15,
  ANSWER_TIME: FAST ? 1 : 30,
  CLUE_TIME: FAST ? 1 : 15,
  DISCUSSION_TIME: FAST ? 1 : 90,
  VOTE_TIME: FAST ? 2 : 30,
  NIGHT_TIME: FAST ? 2 : 30,
  MORNING_TIME: FAST ? 1 : 10,

  DATE_TURNS: 4, // ходов на свидании (по 2 вопроса на каждого)

  // Раунды до «рассвета» (тогда побеждает охотник)
  MAX_ROUNDS_SMALL: 4, // для 4–5 игроков
  MAX_ROUNDS_LARGE: 5, // для 6–8 игроков

  THEME_OPTIONS: 3, // сколько вариантов темы видит охотник
  SPY_EVERY: 2, // слежка доступна в раунды, кратные этому числу (2, 4, 6...)

  // Алиби после неудачной охоты — только если живых игроков не меньше этого числа.
  // При 4 живых алиби сразу выдаёт охотника: у жертвы остаётся один подозреваемый.
  ALIBI_MIN_ALIVE: 5,

  ANSWER_MAX_LENGTH: 100,
  CHAT_MAX_LENGTH: 150,
  CHAT_COOLDOWN_MS: FAST ? 0 : 3000,
};

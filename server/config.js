// Все настраиваемые числа игры в одном месте.
// Меняем их после тестов, не трогая логику.
// Я саня
module.exports = {
  PORT: process.env.PORT || 3000,

  // Для отладки в нескольких вкладках можно запустить так:
  //   MIN_PLAYERS=2 npm start
  MIN_PLAYERS: Number(process.env.MIN_PLAYERS) || 4,
  MAX_PLAYERS: 8,

  NICK_MAX_LENGTH: 12,
  ROOM_CODE_LENGTH: 4,

  // Таймеры фаз в секундах (пригодятся со следующего шага)
  CARD_READ_TIME: 20,
  QUESTION_PICK_TIME: 15,
  ANSWER_TIME: 30,
  DATE_TURNS: 4,
  CLUE_TIME: 15,
  DISCUSSION_TIME: 90,
  VOTE_TIME: 30,
  NIGHT_TIME: 30,
};

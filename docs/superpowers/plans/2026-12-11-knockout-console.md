# План: пульт «1K Knockout · 16 лучших»

Источник: референс-проект разработчика TouchDesigner `1K-Knockout-Web` (2026-12-10):
`src/engine.py`, `src/service.py`, `src/console.html`, `integration/state.py`, `docs/WEB_API.md`,
`docs/TD_INTEGRATION.md`, матрица состояний.

## Цель
Пульт оператора турнира на выбывание внутри нашего бэкенда (Fastify, порт 3001) с тем же
HTTP-контрактом, что ожидает TouchDesigner, чтобы TD подключался по URL `http://<IP>:3001/knockout`.

## Решения
- Движок переносится 1:1 (`engine.py` → `apps/backend/src/knockout/engine.ts`): фазы, команды,
  поля снимка, коды ошибок. Имена полей не меняются, потому что их читают сцены TD.
- BASE = `http://<IP>:3001/knockout`. Маршруты относительно BASE как в WEB_API.md:
  `GET /` (пульт), `GET /api/state`, `POST /api/action`, `POST /api/run-result`, `GET /preview.jpg`.
  Добавлено: `POST /api/preview` (TD может присылать JPEG кадра), `GET /api/td` (плоская таблица
  как в `integration/state.py`), `GET /api/contest` (блок `contest` из TD_INTEGRATION.md §3).
- Ключ `X-Console-Key` выдаётся странице при открытии. Сопряжение iPad не нужно: бэкенд слушает LAN,
  пульт открывается на iPad по тому же адресу.
- Финиш от TD принимается также на штатном `POST /api/run-result`: если `runSessionId` совпадает с
  выданной попыткой турнира, результат уходит в турнир и не трогает обычную очередь.
- OSC: при каждой новой ревизии отправляется `/treadmill/contestChanged tournamentId revision`
  (отключается `KNOCKOUT_OSC_NOTIFY=0`). Переключатель «Старт на дорожку» в пульте: при старте попытки
  отправляется штатный `/treadmill/runSession` с `runSessionId = attempt`, runType golden_km. По умолчанию выкл.
- Импорт CSV: формат референса (`firstName,lastName,division[,participantId,status]`) и формат площадки
  (`Фамилия;Имя[;Пол]`) с выбором зачёта в диалоге (мужской / женский забег).
- Сохранение в `data/knockout-session.json` (рядом с БД, `KNOCKOUT_DATA_PATH`), атомарная запись,
  восстановление прерванной попытки как в `service.py`.
- Для TD: `integration/touchdesigner/knockout/consoleServer.py` подменяет внутренний сервер
  референса опросом нашего URL; `state.py` разработчика TD работает без правок.

## Задачи
1. engine.ts + тесты (жеребьёвка 16 → 8 пар, полный проход пары, ничья, неявка, перебежка, CSV).
2. service.ts: ревизии, отсчёт, сохранение, run-result с дубликатами.
3. routes/knockout.ts + console.html (порт референса, импорт, переключатель дорожки, адрес для TD).
4. OSC contestChanged / runSession, перехват в /api/run-result.
5. TD-модуль и документация `docs/knockout-touchdesigner-ru.md`.
6. Проверка: тесты, ручной прогон пары через HTTP, скриншот пульта.

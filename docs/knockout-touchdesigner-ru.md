# 1K Knockout · 16 лучших — пульт и связь с TouchDesigner

Пульт — перенос референс-проекта разработчика TD `1K-Knockout-Web` (2026-12-10) в наш бэкенд.
Движок, фазы, команды и поля снимка совпадают 1:1 (`apps/backend/src/knockout/engine.ts` ← `src/engine.py`).

## Запуск

```
pnpm install && pnpm run build:shared
pnpm run dev            # или: pnpm run dev:backend
```

В терминале бэкенда появится блок «1K Knockout»:

```
Local:   http://127.0.0.1:3001/knockout/
Network: http://192.168.x.x:3001/knockout/   (TD: http://192.168.x.x:3001/knockout/api/state)
```

- Пульт оператора: `http://<IP>:3001/knockout/` (компьютер или iPad в той же сети).
- Через Vite тоже работает: `http://<IP>:5173/knockout/`.
- Кнопка «Подключение TD / iPad» в пульте показывает все адреса.

## Сценарий оператора

1. **Участники → CSV.** Один общий файл на мероприятие: `Фамилия;Имя;Пол` (Пол = М/Ж), можно заявить больше 16.
   Также принимается формат пульта TD `firstName,lastName,division[,participantId,status]` (`male`/`female`).
   Кнопка «Импорт из CSV» сразу открывает выбор файла; колонка пола обязательна.
   **В каждом зачёте должно остаться ровно 16 «Готов»**: лишним ставится «Резерв» или «Снят» (статус меняется
   выпадающим списком в строке). Пока не 16, пульт пишет, сколько убрать/добавить, и не даёт провести жеребьёвку.
   `KNOCKOUT_FIELD_SIZE` меняет размер (0 — поведение референса с отборочными забегами).
2. **Провести жеребьёвку** (бронза, отсчёт 15/30 с) → вкладка «Сетка»: 16 участников = 8 пар 1/8.
   Пары можно поменять местами, переставить, заменить резервистом. **Зафиксировать сетку.**
3. **Пульт → Очередь → «Вызвать»** любую пару 1/8 → она становится активной (`ready`).
4. **Старт** → `countdown` (15/30 с) → `running` → финиш (вручную или от TD) → «Подготовить второго» →
   старт второго → «Сравнить результаты» → «Показать K.O.» → «Показать победителя».
5. Следующая пара, затем 1/4, полуфиналы, бронза, финал, пьедестал, чемпионы.
   «Режим ожидания» и «Показать сетку» доступны как в референсе.

## Контракт для TouchDesigner (BASE = `http://<IP>:3001/knockout`)

| Метод и путь | Назначение |
|---|---|
| `GET BASE/api/state` | Полный снимок, как `GET /api/state` референса (`rev, phase, current, slot, attempt, since, countdown, overlay, roster, matches, activeParticipantId, nextParticipantId`) |
| `GET BASE/api/td` (`?format=tsv`) | Готовая таблица `integration/state.py`: `state, revision, consoleURL, round, division, matchId, runSessionId, startOrder, winnerId, activeParticipantId, nextParticipantId, overlay, runner1Id, runner1, runner1TimeMs, runner2…` |
| `GET BASE/api/contest` | Блок `contest` из TD_INTEGRATION.md §3 (`phase: pair_ready / attempt_issued / first_result / …`, `currentMatch.slots[]`, `nextMatch`, `podium`) |
| `POST BASE/api/action` | Команды пульта `{cmd, rev, …}` с заголовком `X-Console-Key` (ключ выдаётся странице пульта) |
| `POST BASE/api/run-result` | `{runSessionId, resultTime (сек), distance (м ≥ 1000)}`; повтор того же ID → `duplicate: true` |
| `POST /api/run-result` | Штатный финиш TD. Если `runSessionId` — попытка турнира, результат уходит в турнир, обычная очередь не затрагивается |
| `GET BASE/preview.jpg`, `POST BASE/api/preview` | Кадр большого экрана: TD присылает JPEG, пульт показывает его справа |

Зачёт для выбора картинок: `division` в таблице TD / `matches[].g` / `contest.currentMatch.gender` = `male` или `female`.

### Подключение проекта TD без правок сцен

`integration/touchdesigner/knockout/consoleServer.py` заменяет внутренний сервер референса:
положить в Text DAT `/consoleServer`, задать `BASE`, вызывать `live.tick()` из Execute DAT (Frame Start).
Script DAT с `integration/touchdesigner/knockout/state.py` (оригинал разработчика TD) работает как есть —
проверено на живом бэкенде.

### OSC

- `/treadmill/contestChanged tournamentId revision` — на каждое изменение (при `TD_ADAPTER=osc`, хост/порт
  `TD_OSC_HOST`/`TD_OSC_PORT`). Выключить: `KNOCKOUT_OSC_NOTIFY=0`.
- Переключатель «Старт на дорожку» (по умолчанию выкл.): при «Старт» бэкенд шлёт штатный
  `/treadmill/runSession runSessionId=attempt participantId firstName lastName "" 1 "Золотой километр" golden_km`.
  ExtRun меряет километр и отправляет финиш на `/api/run-result` — он засчитывается в пару.
  Перед включением на площадке проверить с разработчиком TD поведение `PollQueue` (сессии турнира нет в `entries`).

## Настройки

| Переменная | По умолчанию | |
|---|---|---|
| `KNOCKOUT_DATA_PATH` | `data/knockout-session.json` рядом с БД | Сохранение турнира, восстановление после перезапуска |
| `KNOCKOUT_CONSOLE_KEY` | случайный на запуск | Постоянный ключ команд, если нужен внешний клиент |
| `TD_CALLBACK_TOKEN` | — | Если задан, `BASE/api/run-result` и `BASE/api/preview` требуют `X-TD-Token` |

## Быстрая проверка без TD

```bash
A=$(curl -s localhost:3001/knockout/api/state | node -pe 'JSON.parse(require("fs").readFileSync(0)).attempt')
curl -s -X POST localhost:3001/api/run-result -H 'Content-Type: application/json' \
  -d "{\"runSessionId\":\"$A\",\"resultTime\":261.35,\"distance\":1000.2}"
curl -s 'localhost:3001/knockout/api/td?format=tsv'
```

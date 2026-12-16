# Выкладка проверенной версии на сервер магазина

Схема: сервер забирает из Git **конкретную версию** (тег), сверяет, что это именно она,
и разворачивает её **в новой папке рядом со старой**. Старая папка остаётся для отката.

Текущая версия: **0.12.0**, тег `v0.12.0`, что в неё вошло — см. `CHANGELOG.md`.

---

## 0. Как понять, какая версия «правильная»

| Признак | Где смотреть | Для 0.12.0 |
|---|---|---|
| Тег в Git | `git describe --tags` | `v0.12.0` |
| Коммит | `git rev-parse --short HEAD` | совпадает с `git rev-parse --short v0.12.0` и с коммитом тега на GitHub |
| Версия в манифесте | `node -p "require('./package.json').version"` | `0.12.0` |
| Версия работающего бэкенда | `GET http://<IP>:3001/api/version` | `{"version":"0.12.0"}` |
| Версия в шапке пульта | `http://<IP>:3001/knockout/` | `v0.12.0` рядом с «Пульт оператора» |
| Запись в журнале изменений | `CHANGELOG.md`, раздел `## [0.12.0]` | есть |

Номер версии хранится в корневом `package.json`; `apps/backend`, `apps/frontend`, `packages/shared` синхронизирует
скрипт `pnpm run release:*` (см. `docs/VERSIONING.md`). `apps/remote-*` — отдельный удалённый продукт со своей версией.

---

## 1. Перед выкладкой (вне часов работы магазина)

1. В админке (`/admin`) сделать **экспорт JSON** базы и сохранить файл вне папки проекта.
2. Записать путь старой папки, например `C:\Repos\treadmill-challenge`.
3. Убедиться, что установлены Node.js 20+ и pnpm 10.26 (`node -v`, `pnpm -v`).

## 2. Забрать версию в новую папку рядом

```bat
cd C:\Repos
git clone --branch v0.12.0 --depth 1 https://github.com/olegp306/treadmill-challenge.git treadmill-challenge-0.12.0
cd treadmill-challenge-0.12.0
git describe --tags
node -p "require('./package.json').version"
```

Обе команды должны вывести `v0.12.0` и `0.12.0`. Если нет — остановиться.

## 3. Установить и собрать

```bat
pnpm install --frozen-lockfile
pnpm run build:shared
pnpm run build:backend
```

## 4. Перенести данные из старой папки

Все данные лежат в `apps\backend` (относительно папки бэкенда):

| Что | Путь |
|---|---|
| База SQLite и фото финишей | `apps\backend\data\` |
| Состояние турнира 1K Knockout | `apps\backend\data\knockout-session.json` (появится после первого запуска пульта) |
| Почасовые резервные копии | `apps\backend\backup\` |
| Настройки окружения | `apps\backend\.env`, `apps\frontend\.env` (если есть) |

```bat
robocopy C:\Repos\treadmill-challenge\apps\backend\data   C:\Repos\treadmill-challenge-0.12.0\apps\backend\data   /E
robocopy C:\Repos\treadmill-challenge\apps\backend\backup C:\Repos\treadmill-challenge-0.12.0\apps\backend\backup /E
copy C:\Repos\treadmill-challenge\apps\backend\.env  C:\Repos\treadmill-challenge-0.12.0\apps\backend\.env
copy C:\Repos\treadmill-challenge\apps\frontend\.env C:\Repos\treadmill-challenge-0.12.0\apps\frontend\.env
```

(Копировать **после** остановки старой версии, чтобы база не изменилась во время копирования — см. шаг 5.)

## 5. Переключиться

1. Остановить старую версию: закрыть окно `start-app.bat` или в старой папке `pnpm run dev:stop`.
2. Выполнить шаг 4 (копирование данных).
3. Запустить новую: `C:\Repos\treadmill-challenge-0.12.0\start-app.bat`.
4. Обновить ярлык автозапуска (`shell:startup` или Планировщик задач) на `start-app.bat` новой папки.

## 6. Проверить

| Проверка | Ожидаемо |
|---|---|
| `http://<IP>:3001/api/version` | `0.12.0` |
| `http://<IP>:5173/` | киоск открывается, лидерборд на месте |
| `http://<IP>:5173/leaderboard/screen` | турнирная сетка для большого экрана (до фиксации сетки — логотип; демо: `?demo=1`) |
| `http://<IP>:3001/knockout/` | пульт 1K Knockout |
| `http://<IP>:3001/knockout/api/state` | JSON с `"fieldSize":16` |
| Обычный забег из очереди | результат сохраняется как раньше |

После этого дать разработчику TD адрес `http://<IP>:3001/knockout` (см. `docs/knockout-touchdesigner-ru.md`).


## Большой экран на Windows

Сетка 1K Knockout для иммерсивного экрана открывается по ссылке, отдельно ничего ставить не нужно: её отдаёт тот же фронт, что запускает `start-app.bat` (порт 5173).

| Что | Ссылка |
|---|---|
| Большой экран | `http://<IP>:5173/leaderboard/screen` |
| То же на самом ПК | `http://localhost:5173/leaderboard/screen` |
| Проверка без пульта | `http://<IP>:5173/leaderboard/screen?demo=1` |
| Без брендинга (нет «AMAZING RED», заголовок просто «Турнирная сетка») | `http://<IP>:5173/leaderboard/screen?clean=1` (или `/leaderboard/screen/clean`) |

Параметры: `?g=female` / `?g=male` закрепить зачёт, `?crop=screen` если экран — только зона 3840×1680, `?crop=16x9` для трансляции, `?guides=1` показать зоны кропа. `?clean=1` убирает брендинг, сочетается с остальными параметрами.

Открыть на весь экран без рамок браузера (на ПК, подключённом к экрану):

```bat
start msedge --kiosk "http://<IP>:5173/leaderboard/screen" --edge-kiosk-type=fullscreen
:: или Chrome
start chrome --kiosk "http://<IP>:5173/leaderboard/screen"
```

Выйти из киоска: `Alt+F4`. Если экран открывается с другого ПК, при первом запуске `start-app.bat` разрешите Node.js доступ в сеть в окне брандмауэра Windows (или откройте входящий TCP 5173 и 3001). В Windows отключите сон и заставку на ПК экрана. Масштаб Windows (125 %, 150 %) на качество не влияет: страница сама подстраивается под размер окна.

## 7. Откат

1. Остановить новую версию (`pnpm run dev:stop` в новой папке).
2. Если новая версия успела записать данные, которые нужно сохранить, — скопировать `apps\backend\data` обратно.
3. Запустить старую папку `C:\Repos\treadmill-challenge\start-app.bat` и вернуть ярлык автозапуска.

Старую папку удалять только после одного-двух успешных дней работы новой версии.

---

## Выпуск следующей версии (для разработчика)

1. Все изменения слиты в `main`.
2. `pnpm run release:patch|minor|major`, раздел в `CHANGELOG.md`, коммит «Release X.Y.Z».
3. Тег: `git tag -a vX.Y.Z -m "vX.Y.Z" && git push origin vX.Y.Z`.
4. В этом документе обновить «Текущая версия» и таблицу раздела 0.

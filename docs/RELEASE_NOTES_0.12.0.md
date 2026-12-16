# Release notes 0.12.0 — большой экран без брендинга

Ссылки: [PR #23](https://github.com/olegp306/treadmill-challenge/pull/23) · [изменения v0.11.2…v0.12.0](https://github.com/olegp306/treadmill-challenge/compare/v0.11.2...v0.12.0)

Новая возможность поверх 0.11.2, без изменений API.

## Что изменилось

- **Большой экран без брендинга:** `/leaderboard/screen?clean=1` (то же по пути `/leaderboard/screen/clean`). Нет «AMAZING RED» наверху, место под ним остаётся пустым, сетка не сдвигается. Во второй строке по центру только «Турнирная сетка», без «1K Knockout /». Сцена «Турнир завершён» тоже без логотипа и без «1K Knockout /».
- Остальные параметры (`?g=`, `?crop=`, `?demo=`, `?guides=`) работают вместе с `?clean=1`.
- Старая ссылка `/leaderboard/screen` без параметра выглядит как раньше.

## Для TouchDesigner

API и поля не менялись.

## Проверка

- Скриншоты в демо-режиме, обе ссылки; локальный запуск проверен Олегом.
- `pnpm --filter backend test`: 41/41.

Обновление на площадке — по [docs/deploy-release-ru.md](deploy-release-ru.md), тег `v0.12.0`.

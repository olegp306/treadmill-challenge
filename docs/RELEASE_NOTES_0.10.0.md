# Release notes 0.10.0 — 1K Knockout: «Сейчас бежит», дашборды iPad и сайта, финал мероприятия

Ссылки: [PR #11](https://github.com/olegp306/treadmill-challenge/pull/11) · [PR #12](https://github.com/olegp306/treadmill-challenge/pull/12) · [PR #13](https://github.com/olegp306/treadmill-challenge/pull/13) · [релиз v0.10.0](https://github.com/olegp306/treadmill-challenge/releases/tag/v0.10.0) · [изменения v0.9.0…v0.10.0](https://github.com/olegp306/treadmill-challenge/compare/v0.9.0...v0.10.0)

## Что нового

- **Большой экран** (`/leaderboard/screen`): виджет «Сейчас бежит» по Figma, ячейки сетки строго по макету, весь контент в красной зоне 3840×1680. Финальные сцены «Победитель / Победительница» и «Турнир завершён». Логотип AMAZING RED скрывается тремя быстрыми нажатиями.
- **Дашборд для iPad** (`/leaderboard/knockout`) и **публичный сайт** (`/knockout`): рабочий режим (Ж / М / Очередь, «Сейчас бежит», очередь пар) и финальный режим (только сетки). Переключаются сами по кнопке пульта.
- **Пульт: карточка «Финал мероприятия»**: «Победитель среди мужчин», «Победитель среди женщин», «Idle завершения ивента».

## Для TouchDesigner

Новые поля `finale`, `eventMode`, `racesFinished` и чемпионы (`championMale*`, `championFemale*`) в `BASE/api/td`, подробности — [docs/knockout-touchdesigner-ru.md](knockout-touchdesigner-ru.md#финал-мероприятия-что-делать-в-td-с-0100). Старые поля и команды не менялись.

## Проверка

- `pnpm --filter backend test`: 38/38, `vite build` проходит.
- Playwright: все 30 пар до чемпионов, затем три кнопки финала.

Обновление на площадке — как раньше, по [docs/deploy-release-ru.md](deploy-release-ru.md), тег `v0.10.0`.

# Release notes 0.11.1 — большой экран по новому макету, iPad: красный DNF и длинные фамилии

Ссылки: [PR #19](https://github.com/olegp306/treadmill-challenge/pull/19) · [PR #20](https://github.com/olegp306/treadmill-challenge/pull/20) · [релиз v0.11.1](https://github.com/olegp306/treadmill-challenge/releases/tag/v0.11.1) · [изменения v0.11.0…v0.11.1](https://github.com/olegp306/treadmill-challenge/compare/v0.11.0...v0.11.1)

Мелкие правки оформления поверх 0.11.0, без изменений API и сценариев.

## Что изменилось

- **Большой экран** (`/leaderboard/screen`) сверен с обновлённым макетом Figma: сетка сдвинута внутрь (отступ от краёв 257 px), все ячейки одной ширины 264 (время видно во всех стадиях), ячейки 1/2 в одном ряду с финалом, линии 2 px, разрядка подписей по макету.
- **iPad-дашборд** (`/leaderboard/knockout`): неявка красным «DNF» вместо «н/я» в сетке, виджете и очереди; убран зазор между многоточием и инициалом у длинной двойной фамилии; метки колонок подняты, чтобы на них не наезжала метка «Сейчас / пара N».

## Для TouchDesigner

API и поля не менялись.

## Проверка

- `pnpm --filter backend test`: 40/40, `vite build` frontend и remote-frontend проходят.
- Сквозной прогон через API на живом бэкенде: 30 пар до чемпионов, выбывание, Idle во время забега, финал. Большой экран и iPad на живых данных без ошибок.

Обновление на площадке — по [docs/deploy-release-ru.md](deploy-release-ru.md), тег `v0.11.1`.

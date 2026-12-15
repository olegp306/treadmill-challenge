# Release notes 0.11.0 — правки для трансляции, iPad-дашборд, шрифт Proxima Nova

Ссылки: [PR #14](https://github.com/olegp306/treadmill-challenge/pull/14) · [PR #15](https://github.com/olegp306/treadmill-challenge/pull/15) · [PR #16](https://github.com/olegp306/treadmill-challenge/pull/16) · [релиз v0.11.0](https://github.com/olegp306/treadmill-challenge/releases/tag/v0.11.0) · [изменения v0.10.0…v0.11.0](https://github.com/olegp306/treadmill-challenge/compare/v0.10.0...v0.11.0)

## Что нового

- **Большой экран** (`/leaderboard/screen`): виджет очереди виден всё время забегов («Сейчас бежит» во время пары, «Далее» между парами). Фамилии с инициалом, длинные прокручиваются бегущей строкой, правая половина сетки зеркальная, неявка красным «DNF». Типографика ближе к Figma.
- **Дашборд для iPad** (`/leaderboard/knockout`): верхние вкладки и «На главную» снова нажимаются. Имена «Фамилия И.», время целыми секундами, длинные имена не вылезают из виджета.
- **Шрифт Proxima Nova** подключён из лицензионного комплекта вместо заглушки Oswald на всех экранах.

## Для TouchDesigner

API и поля не менялись.

## Проверка

- `pnpm --filter backend test`: 38/38, `vite build` frontend и remote-frontend проходят.
- Playwright: демо-сцены большого экрана и iPad-дашборда без ошибок, Proxima Nova загружается.

Обновление на площадке — как раньше, по [docs/deploy-release-ru.md](deploy-release-ru.md), тег `v0.11.0`.

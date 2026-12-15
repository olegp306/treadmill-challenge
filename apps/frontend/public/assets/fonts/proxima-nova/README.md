# Proxima Nova (лицензионные файлы)

Proxima Nova — коммерческий шрифт. Здесь лежат woff2, сконвертированные из лицензионного комплекта (декабрь 2026). Не заменяйте их файлами из npm-пакетов или зеркал.

`@font-face` объявлены один раз в `apps/frontend/src/styles/proximaNova.css`, этот файл подключается из `apps/frontend/src/index.css`. Remote-frontend импортирует тот же `index.css` и берёт `public` из `apps/frontend/public`, поэтому отдельной копии в `apps/remote-frontend/public` нет.

| Файл | font-weight | font-style | Исходник |
| --- | --- | --- | --- |
| `ProximaNova-Regular.woff2` | 400 | normal | `proximanova_regular.ttf` |
| `ProximaNova-Bold.woff2` | 700 | normal | `proximanova_bold.otf` |
| `ProximaNova-BoldItalic.woff2` | 700 | italic | `proximanova_boldit.otf` |
| `ProximaNova-ExtraBold.woff2` | 800 | normal | `proximanova_extrabold.otf` |
| `ProximaNova-Black.woff2` | 900 | normal | `proximanova_black.otf` |
| `ProximaNova-BlackItalic.woff2` | 900 | italic | `proximanova_blackit.otf` |

Чего нет в комплекте:

- **Medium (500) и Semibold (600).** Не объявлены, браузер сам подставляет ближайшее: 500 рисуется Regular, 600 рисуется Bold.
- **Light (300)** прислан, но без кириллицы, поэтому не подключён. 300 рисуется Regular.
- `proximanova_black.ttf` тоже без кириллицы, вместо него взят `proximanova_black.otf`.

Конвертация (fontTools + brotli):

```py
from fontTools.ttLib import TTFont
f = TTFont('proximanova_regular.ttf'); f.flavor = 'woff2'; f.save('ProximaNova-Regular.woff2')
```

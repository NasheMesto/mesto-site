# Графика сайта nashemesto.com

Инвентаризация на 3 декабря 2026 (ветка `main`, коммит `5af1777`). Ссылок на макеты в коде нет, всё лежит прямо в репо. У Места есть учётки Figma и Canva: если макеты существуют, они там.

## Логотип и знак
- **Текстовый логотип** «MESTO» в шапке — это просто текст в `#header .logo`, стиль в `assets/css/main.css` (около строки 3600). Картинки-логотипа у основного сайта нет.
- **Курица** (`images/mesto-chicken-icon.svg`, 370 КБ) — фавикон всех страниц и картинка на `cheesecake.html`. Внутри SVG не вектор, а встроенный PNG, поэтому файл тяжёлый. Исходника в векторе в репо нет. Смысл знака — в AGENTS.md, раздел «Знак MESTO — курица».
- **Логотип Dreams** — `assets/dreams/dreams-logo-v3.webp` (используется). Старые версии `dreams-logo-clean.webp` (3 МБ) и `dreams-logo-poster.png` нигде не подключены.

## Шрифты (`assets/webfonts/`, `assets/dreams/`)
- **Cabinet Grotesk** (regular, medium, bold, extrabold, black; woff2) — основной шрифт сайта.
- **Font Awesome 5** (solid, regular, brands) — иконки соцсетей и интерфейса, из шаблона Massively.
- **Grenze Gotisch** semibold — только Halloween Ball (`halloween-ball.css`).
- **Pattaya** и **Noto Sans Thai** — только страница Dreams (тайская версия), лицензии OFL лежат рядом.
- **Source Sans Pro** указан в `event-promos.css` и `friend-card.css`, но нигде не подключён: браузер подставляет системный шрифт. Это мелкий баг.

## Цвета
Единой палитры нет, у каждой страницы свои переменные.
- Основа (Massively): тёмный `#212931`, серый `#717981`, светлый `#e2e2e2`, акцент голубой `#18bfef`.
- Dreams: фон `#171819`, текст `#f7f5ef`.
- Донаты: `--donation-*` (коралловый `#ef5c43`, лайм `#dceb71`, бумага `#f3f0e8`, тёмно-синий `#172233`).
- Билеты и события: `--ticket-*` в трёх вариантах (зелёный `#293d32`, фиолетовый `#342449`, бордовый `#4b2432`), бумага `#f6f4ed`.
- Чизкейк: `--caramel #c9762f`, `--green #3f9b5a`.

## Картинки (`images/`, 43 МБ)
- Корень `images/`: фото еды, событий, сада, `hero.jpg`, `bg.jpg`, `overlay.png` (текстура шаблона), `pic01–09.jpg` (демо шаблона для `elements.html`, `generic.html`).
- Подпапки по страницам: `cheesecake/`, `donation/` (QR-коды для оплаты), `friend-card/`, `halloween-ball/`, `scary-house-photos/`.
- Dreams (`assets/dreams/`, 17 МБ): логотип, световые эффекты `lights/`, превью для соцсетей.
- Многие фото по 1–7 МБ без сжатия (`garden_table.png` 6,8 МБ).

## Превью для соцсетей (og:image)
Есть только у `donation.html`, страницы Dreams и Scary House. У главной, меню, событий, визита и остальных превью нет.

## Не подключено нигде (около 15 МБ)
`images/1x1-*.jpg` (6 файлов), `images/party2.jpg`, `images/visit-garden.jpg`, `images/pic05–07.jpg`, `images/halloween-ball/dndracula-1.jpg`, `assets/dreams/dreams-logo-clean.webp`, `dreams-logo-poster.png`, `share-preview-v2.png`.

## Прочее
- `assets/sass/` устарел: в нём нет Cabinet Grotesk, `main.css` правят руками. Из SASS не собирать, иначе правки потеряются.
- Пиксельные спрайты чизкейка рисуются кодом в `<canvas>`, картинок у них нет.
- Внешние сервисы, которые встраиваются на страницы: Google Maps, Instagram, Telegram, YouTube, Todo.Today, manager.nashemesto.com, Stripe, Google Tag Manager, Buy Me a Coffee, menu.ps.me.

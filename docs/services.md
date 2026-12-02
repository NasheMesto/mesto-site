# Сервисы вокруг сайта

Как сайт связан с остальным хозяйством Места, без внутренних подробностей: репозиторий публичный. Доступы, настройки и ссылки на внутренние документы лежат в Vault Стасика (заметка «Сайт: инфраструктура и сервисы»).

## Хостинг и домен
- GitHub Pages из ветки `main`, корень. Домен `nashemesto.com` в Cloudflare (регистратор и DNS), основные записи DNS-only.
- `manager.nashemesto.com` — кабинет команды и продажа билетов (см. `tools/TICKETS.md`).

## Аналитика
- Google Analytics и Tag Manager не подключены.
- На страницах стоит тег Google Ads, на `visit.html` ещё пиксель OpenAI Ads (`assets/js/openai-ads.js`).

## Карточки в Google Maps
У Места три карточки: само Место (кафе), Rope Park и Gift & Art Shop. На сайт ссылается только основная.
Часы на сайте: каждый день 16:00–23:30. Если меняются часы, править и сайт (`index.html`, `visit.html`), и карточки Google.

## Меню
Кнопка меню ведёт на QR-меню кассы Poster (`menu.ps.me`), цены на сайте не дублируются. Доставка — страница Места на `delivery-kpg.com`.

## События, билеты, донаты
- Расписание приходит из канала Места на todo.today (`tools/SCHEDULE.md`).
- Билеты продаёт manager, оплата через Stripe (`tools/TICKETS.md`).
- Донаты: Buy Me a Coffee, PromptPay, крипто-QR на `donation.html`.

## Соцсети
Instagram `@nashemesto.kpg`, Telegram-чат `Nashemesto_kpg` и канал `news_nashemesto`, X `@Mesto_Phangan`, YouTube `@NASHEMESTO`, группа в Facebook, WhatsApp. В старых материалах встречается прежний Instagram `@nashemesto.kohphangan`.

## Тексты и графика вне репо
Исходные тексты сайта, манифест, ТЗ на новый сайт и логотипы в PNG лежат в Google Drive Места; брендбук и макеты — в Figma (`figma.md`). Canva пустая.

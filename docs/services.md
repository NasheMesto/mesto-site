# Сервисы вокруг сайта

Как сайт связан с остальным хозяйством Места, без внутренних подробностей: репозиторий публичный. Доступы, настройки и ссылки на внутренние документы лежат в Vault Стасика (заметка «Сайт: инфраструктура и сервисы»).

## Хостинг и домен
- GitHub Pages из ветки `main`, корень. Домен `nashemesto.com` в Cloudflare (регистратор и DNS), основные записи DNS-only.
- `manager.nashemesto.com` — кабинет команды и продажа билетов (см. `tools/TICKETS.md`).
- `dreams.nashemesto.com` — живая рисовалка Dreams, отдельный сервис на Coolify, код в ветке `codex/dreams-live-canvas` (см. `dreams-live.md`).

## Аналитика
- Посещения считает Cloudflare Web Analytics (с 3 декабря 2026, PR #3): скрипт `beacon.min.js` перед `</body>` на каждой странице. Новую страницу без него статистика не увидит. Смотреть: Cloudflare → Web Analytics → nashemesto.com.
- Google Analytics и Tag Manager не подключены.
- На страницах стоит тег Google Ads, на `visit.html` ещё пиксель OpenAI Ads (`assets/js/openai-ads.js`).

## Карточки в Google Maps
У Места три карточки: само Место (кафе), Rope Park и Gift & Art Shop. На сайт ссылается только основная.
Часы работы меняются: по сезону и от того, хватает ли персонала. На 3 декабря 2026 Место открывается в 18:00, а сайт пишет 16:00–23:30 (скоро, вероятно, снова будет 16:00). Когда часы меняются, править и сайт (`index.html`, `visit.html`, зона Лу), и карточки Google (их ведёт Стасик).

## Меню
Кнопка меню ведёт на QR-меню кассы Poster (`menu.ps.me`), цены на сайте не дублируются. Доставка — страница Места на `delivery-kpg.com`.

## События, билеты, донаты
- Расписание приходит из канала Места на todo.today (`tools/SCHEDULE.md`).
- Билеты продаёт manager, оплата через Stripe (`tools/TICKETS.md`). Для Dreams страница получает тариф и время сервера из события виджета `mesto:tickets-updated`. Конец онлайн-продаж задаётся у конкретного тарифа в кабинете. Общий срок события ограничивает и ручную выдачу.
- Донаты: Buy Me a Coffee, PromptPay, крипто-QR на `donation.html`.

## Соцсети
Instagram `@nashemesto.kpg`, Telegram-чат `Nashemesto_kpg` и канал `news_nashemesto`, X `@Mesto_Phangan`, YouTube `@NASHEMESTO`, группа в Facebook, WhatsApp. В старых материалах встречается прежний Instagram `@nashemesto.kohphangan`.

## Тексты и графика вне репо
Исходные тексты сайта, манифест, ТЗ на новый сайт и логотипы в PNG лежат в Google Drive Места; брендбук и макеты — в Figma (`figma.md`). Canva пустая.

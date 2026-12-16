# Dreams · отдельный сервис для показа

Рабочая версия опубликована 16.12.2026: https://dreams.nashemesto.com/ . HTTPS проверен, HTTP перенаправляет на HTTPS. При запуске подтверждены world=event, testMode=false, unlimited=true, cooldown=0 и пустая история.

## Coolify

Создать отдельное приложение Dreams в проекте Места, с этим каталогом как корнем. Способ сборки — Dockerfile (файл `/Dockerfile`, порт `4317`) или Docker Compose (файл `/compose.yml`, публичный сервис `dreams`, внутренний порт `4317`). Не изменять ресурс билетов и его тома.

Для быстрого показа нужен отдельный HTTPS-адрес: новый поддомен или временный адрес, который выдаёт ваша панель. Поддомен `dreams.nashemesto.com` настроен в Cloudflare: запись A → 167.160.177.142, DNS only, TTL Auto (300 секунд). Сертификат HTTPS выпускает Coolify/Let’s Encrypt. Прокси должен пропускать SSE без буферизации и передавать исходный Host.

Переменные: `HOST=0.0.0.0`, `PORT=4317`.

Песочница для команды: `DREAMS_WORLD=sandbox`, `DREAMS_TEST_MODE=1`. Рисование без ограничения времени и ожидания, журнал в `/app/data/sandbox/events.jsonl`. Общий экран и видео помечены «ТЕСТ»; имена файлов начинаются с `TEST-`.

Для ивента создать **другое приложение и отдельный постоянный том**: `DREAMS_WORLD=event`, `DREAMS_TEST_MODE=0`. Журнал в `/app/data/event/events.jsonl`, видео `EVENT-…`. Не переключать публичную песочницу в режим ивента: она должна остаться доступной команде по своей ссылке. Не копировать тестовый журнал в event. В обоих мирах рисование теперь без таймера и кулдауна; разделение относится к рисункам, журналам и видеозаписям.

В Docker Compose по умолчанию запускается sandbox. В Dockerfile без переменных — event. Для локального запуска есть отдельные `Start-Dreams-Test.cmd` и `Start-Dreams.cmd`.

Опубликованная песочница (15.12.2026): https://tyvziu5wu0q1ksbdgavri9nt.167.160.177.142.sslip.io/ ; экран `/wall`, просмотр журнала `/replay`. Coolify: приложение Dreams, ветка `codex/dreams-live-canvas`, base directory `/dreams-live`, порт 4317, отдельный том `tyvziu5wu0q1ksbdgavri9nt-dreams-data`. Приложение ивента опубликовано: **Dreams Event**, UUID `vm7sa6poty2uvdbjxtzu4kqg`, отдельный том `vm7sa6poty2uvdbjxtzu4kqg-dreams-event-data` смонтирован в `/app/data`. Репозиторий NasheMesto/mesto-site, ветка `codex/dreams-live-canvas`, base directory `/dreams-live`, Dockerfile `/Dockerfile`, порт 4317. Переменные `DREAMS_WORLD=event`, `DREAMS_TEST_MODE=0`; опубликован код `1e7a5b5`. Проверены HTTPS, редирект с HTTP, рабочая страница, общий экран с кнопкой «Записать ивент», нулевой журнал нового мира и независимость песочницы.

Добавить отдельное постоянное хранилище `/app/data`; пользователь контейнера node имеет UID 1000. В Compose том объявлен автоматически. Данные и секреты билетного приложения не подключать.

После запуска проверить `/api/health`, затем открыть страницу участника на двух устройствах и `/wall` на экране; убедиться, что новые штрихи синхронизируются. `/replay` показывает журнал. Запись видео запускается в браузере компьютера экрана.

## Проверка контейнера

Если Docker установлен локально: `docker build -t dreams-live .`. Для пробы привязать контейнерный порт 4317 только к локальному адресу хоста и подключить отдельный том к `/app/data`. Docker в текущей среде ещё не проверялся.

## NFC-метка

На метку записать URL `https://dreams.nashemesto.com/` обычной записью URL/URI (NDEF). На iPhone: NFC Tools от wakdev → Write → Add a record → URL/URI → указать ссылку → Write → поднести метку. Проверить повторным сканированием с закрытым приложением. Сам чип записывается физически на iPhone; серверная публикация не записывает NFC удалённо.

Инструкция производителя: https://www.wakdev.com/en/knowledge-base/how-to-guides/how-to-write-a-link-url-on-an-nfc-chip.html

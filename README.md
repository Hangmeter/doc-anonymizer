# doc-anonymizer

Проект для подготовки обезличенных копий документов перед внешним анализом. Исходный документ и словарь соответствий остаются внутри доверенного контура. Предложенные замены проверяет пользователь.

## С чего начать

1. [AGENTS.md](AGENTS.md) — назначение, граница работы с данными и правила для агентов.
2. [CODING_GUIDELINES.md](CODING_GUIDELINES.md) — стек, целевая структура и проверки.
3. [doc/STATUS.md](doc/STATUS.md) — что есть в репозитории и чего ещё нет.
4. [Шаблон задачи](.github/ISSUE_TEMPLATE/codex_task.md) и [шаблон PR](.github/pull_request_template.md) — постановка и приёмка работы.

## Запуск каркаса

Нужен Docker с Compose v2. Скопируйте `.env.example` в `.env` и укажите непустой локальный пароль в `DB_PASSWORD`. Ключ LLM не нужен.

```sh
cp -n .env.example .env
# Заполните DB_PASSWORD в .env перед запуском.
docker compose config --quiet
docker compose up --build -d
curl -fsS --retry 10 --retry-connrefused --retry-delay 1 http://127.0.0.1:3000/api/health
```

Откройте [стартовый экран](http://127.0.0.1:3000/). Если порт занят, задайте `APP_PORT` в `.env` и подставьте его в URL. При доступной базе API возвращает `{"status":"ok"}`, иначе HTTP 503. PostgreSQL не публикует порт на хосте.

Для проверки с чистым томом используйте новое имя Compose-проекта (`docker compose -p <имя>`) и свободный `APP_PORT`. Остановка: `docker compose down` (том сохраняется).

## Тесты без БД

```sh
cd backend
npm ci
npm test
```

Загрузки документов, обезличивания и интеграции с LLM пока нет. [Черновик интерфейса](drafts/index.html) остаётся референсом.

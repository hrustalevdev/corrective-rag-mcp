# Проверка на Mac

Краткий путь от чистого клонирования до ответа по базе знаний. Node.js на Mac не нужен: приложение и ChromaDB работают в Docker.

Есть два пути. **A** использует нативную Ollama и рекомендуется для интерактивной проверки на Apple Silicon. **B** запускает полный Compose на CPU и подходит, чтобы проверить сам запуск, но работает заметно медленнее.

## Что понадобится

- macOS и запущенный Docker Desktop с Linux-контейнерами;
- Git;
- около 10 ГБ свободного места: образы, модели и данные ChromaDB;
- доступ к Docker Hub и реестру моделей Ollama на время первого запуска.

Проверь Docker:

```bash
docker version
docker compose version
```

## Путь A: нативная Ollama (рекомендуется)

На Apple Silicon контейнер Ollama в Docker не получает доступ к Metal GPU. Нативная Ollama работает на GPU, поэтому индексация и ответы быстрее.

1. Установи [Ollama для macOS](https://ollama.com/download) и запусти приложение. Проверь версию:

```bash
ollama --version
```

2. Скачай модели и убедись, что они есть:

```bash
ollama pull bge-m3
ollama pull llama3.1:8b
ollama list
```

3. Склонируй проект и создай `.env`:

```bash
git clone https://github.com/hrustalevdev/corrective-rag-mcp.git
cd corrective-rag-mcp
cp .env.example .env
```

В `.env` укажи адрес нативной Ollama, доступный из контейнера, и отдельную коллекцию:

```dotenv
OLLAMA_BASE_URL=http://host.docker.internal:11434
OLLAMA_MODEL=llama3.1:8b
OLLAMA_EMBEDDING_MODEL=bge-m3
CHROMA_COLLECTION=rag_mac_check
```

`localhost` внутри app означает сам контейнер, поэтому для нативной Ollama нужен `host.docker.internal`.

4. Запусти ChromaDB и app во внешнем режиме:

```bash
docker compose -f docker-compose.yml -f docker-compose.external.yml up -d --build chromadb app
docker compose -f docker-compose.yml -f docker-compose.external.yml ps
```

Ожидается: `chromadb` в состоянии `healthy`, `app` запущен. Контейнеры Ollama и загрузки моделей в этом режиме не запускаются.

5. Подготовь подключение MCP. Для проверки самостоятельного выбора инструментов используй отдельную пустую папку, а не каталог репозитория:

```bash
mkdir -p ~/rag-check-client
cp mcp-config-external-example.json ~/rag-check-client/.mcp.json
```

В `~/rag-check-client/.mcp.json` замени оба пути `/ABSOLUTE/PATH/TO/corrective-rag-mcp/...` на абсолютные пути к своей копии проекта. При необходимости добавь коллекцию в `env`:

```json
"env": {
  "CHROMA_COLLECTION": "rag_mac_check"
}
```

Открой `~/rag-check-client` в VSCode, доверь папку, разреши сервер `rag-knowledge-base` и включи его инструменты. Если сервер не появился, перезагрузи окно и проверь вывод MCP.

6. В новом чате попроси проиндексировать демо-документы. Индексация не запускается автоматически:

> Проиндексируй /app/sample_docs

Для настройки можно назвать инструмент явно. Дождись завершения: ожидается 26 файлов и 767 чанков. Затем проверь `index_status` — статус `ready`.

7. Задай вопросы **без имён инструментов**, чтобы проверить самостоятельный выбор MCP:

- «На каком порту работает внутренний API Void Protocol?»
- «Сколько минут аудио записано на Resonance Beacon и на каком языке?»
- «Какие показатели резонанса зафиксировали сенсоры в передаче Петры Солис?»

Ожидаемые ответы: **51847**, **37 минут** на неизвестном языке, **0,8847**.

8. Проверь поиск без генерации и обработку ошибок:

- `find_relevant_docs("dragon abilities", 5)` — чанки с источниками и score;
- `index_folder("/app/no-such-dir")` — ошибка `isError`, прежний индекс не уничтожен;
- `find_relevant_docs` с `top_k: 0` — ошибка валидации аргумента.

9. Переподключи MCP-сервер в VSCode или перезапусти окно. `index_status` снова должен показать `ready`, 26 файлов и прежнее число чанков без переиндексации.

10. Останови сервисы, сохранив данные:

```bash
docker compose -f docker-compose.yml -f docker-compose.external.yml stop app chromadb
```

## Путь B: полный Compose на CPU

Этот путь ближе к команде `docker compose up` из задания, но на Apple Silicon модели работают на CPU.

```bash
git clone https://github.com/hrustalevdev/corrective-rag-mcp.git
cd corrective-rag-mcp
docker compose up --build
```

Первый запуск скачивает модели (несколько ГБ) и собирает образ. Дождись, пока `ollama-models` завершится с кодом 0, а `app` запустится. Проверь состояние во втором терминале:

```bash
docker compose ps
```

Ожидается `chromadb` в состоянии `healthy`, `ollama` и `app` запущены, `ollama-models` завершён с кодом 0.

Если нативная Ollama уже занимает порт 11434, останови её перед этим запуском. Полный режим использует адрес `http://ollama:11434` внутри Compose.

Дальше подключение MCP и проверки те же, что в пути A, но используется `mcp-config-example.json` без внешнего Compose-файла. На CPU индексация и ответы могут занять существенно больше времени; если клиент прерывает запрос по таймауту, вернись к пути A.

`.env` для полного режима не обязателен: адреса заданы внутри Compose. Если файл есть, задай в нём отдельную коллекцию, например `CHROMA_COLLECTION=rag_mac_check`.

Остановка полного режима сохраняет данные:

```bash
docker compose down
```

## Что показывает успешную проверку

| Проверка | Ожидание |
|---|---|
| Сервисы | `chromadb` healthy, `app` запущен |
| Инструменты MCP | `index_folder`, `index_status`, `find_relevant_docs`, `ask_question` |
| Индексация | 26 файлов / 767 чанков, статус `ready` |
| Поиск | чанки с источниками и score, без генерации |
| Ответ про порт | 51847 |
| Ответ про Resonance Beacon | 37 минут, язык не определён |
| Ответ про Петру Солис | 0,8847 |
| Неверный путь | ошибка `isError`, индекс сохраняется |
| Неверный `top_k` | ошибка валидации аргумента |
| Перезапуск клиента | индекс восстановлен без переиндексации |

Источники ответа возвращаются в результате `ask_question` и в ленте вызовов MCP. Итоговый текст клиента может не показывать имя файла — это ограничение отображения клиента, а не инструмента.

## Если что-то не так

| Симптом | Что проверить |
|---|---|
| Сервер MCP не появился в VSCode | JSON и абсолютные пути, Docker Desktop, доверие папке, вывод MCP |
| Ответ агента без MCP | Открой пустую папку, а не репозиторий: иначе агент может прочитать `sample_docs` напрямую |
| Ollama недоступна из контейнера | `host.docker.internal:11434`, запущена ли Ollama, firewall |
| Порт 11434 занят | Останови нативную Ollama перед полным Compose |
| `chromadb` не становится healthy | Логи `docker compose logs chromadb`, свободен ли порт 8000 |
| Модели не скачались | Логи `ollama-models`, сеть и свободное место, повторный `docker compose up ollama-models` |
| Индексация или ответ очень долгие | Это ожидаемо на CPU; используй путь A |
| Старые данные в коллекции | Задай новое `CHROMA_COLLECTION` до запуска |

## Ориентиры

- проверочные факты и их источники: [README, раздел «Проверочные факты»](../README.md#проверочные-факты);
- автоматические проверки: 76 тестов, `npx vitest run`;
- последний успешный CI для опубликованного коммита: [запуск 47615832271](https://github.com/hrustalevdev/corrective-rag-mcp/actions/runs/47615832271);
- подробные режимы и ограничения: [README, Docker Compose](../README.md#быстрый-старт-docker-compose), [ARCHITECTURE](../ARCHITECTURE.md#режимы-развёртывания).

## Состояние проверки

Внешний режим проверен с удалённой Ollama в сохранённом прогоне и повторён из чистой копии на Mac: запуск сервисов, индексация, ответы по фактам, ошибка пути и восстановление индекса. Нативная установка Ollama на Mac и полный Compose на CPU в сохранённых прогонах не выполнялись; команды для них основаны на документации Ollama, Docker и конфигурации проекта. Подробности — в [findings](findings.md#mac-сценарий-с-внешней-ollama--2026-12-06) и [проверке из чистой копии](findings.md#проверка-на-mac-из-чистой-копии--2026-12-06).

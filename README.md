# corrective-rag-mcp

MCP-сервер, превращающий локальную папку с документами в поисковую базу знаний. Использует Corrective RAG pipeline (LangGraph) с локальной LLM через Ollama.

## Архитектура

[ARCHITECTURE.md](ARCHITECTURE.md) описывает стек, модули, потоки данных, конфигурацию и технические решения. Правила разработки — в [CONTRIBUTING.md](CONTRIBUTING.md), общие инструкции для агентов — в [AGENTS.md](AGENTS.md).

## Требования

- Для контейнерного сценария сдачи: Git, Docker с Compose и VSCode с GitHub Copilot. Node.js и npm на хосте не требуются. Модели могут работать в полном Compose либо во внешней Ollama — выбери режим ниже.
- Для локальной разработки: Node.js 24+, ChromaDB и [Ollama](https://ollama.com) на этой или удалённой машине. На этом Mac используется удалённый сервер — см. [CONTRIBUTING.md](CONTRIBUTING.md#локальная-разработка).

## Быстрый старт (локально)

```bash
# 1. Установить зависимости
npm ci

# 2. При первом запуске создать .env (существующий файл не перезаписывать)
cp .env.example .env

# 3. Запустить ChromaDB
docker compose up -d chromadb

# 4. На машине с Ollama скачать модели, если они ещё не установлены
ollama pull llama3.1:8b
ollama pull bge-m3

# 5. Запустить сервер в MCP Inspector
npm run dev
```

> **Apple Silicon:** для Ollama выбирай нативную установку или удалённый сервер. По [официальной FAQ Ollama](https://docs.ollama.com/faq#how-do-i-use-ollama-with-gpu-acceleration-in-docker), контейнер Ollama в Docker Desktop на macOS не получает GPU-ускорение. В [нашем эксперименте на M1 Pro](docs/findings.md#замер-эмбеддингов-на-m1-pro) обработка эмбеддингов занимала 340 с в Docker против 20,7 с нативно (около 16×); это результат конкретной модели и окружения, а не универсальная оценка скорости.

## Быстрый старт (Docker Compose)

**На Mac** для интерактивной проверки используй [краткую инструкцию](docs/mac-check.md): нативная Ollama и внешний Compose. Полный Compose на Apple Silicon работает на CPU и подходит для проверки запуска, но индексация и ответы занимают заметно больше времени.

| Режим | Где работают модели | Команда / конфиг MCP |
|---|---|---|
| Полный Compose | Ollama внутри контейнера; CPU по умолчанию | `docker compose up --build`; [mcp-config-example.json](mcp-config-example.json) |
| Полный + NVIDIA GPU | Ollama внутри контейнера с GPU | `docker compose -f docker-compose.yml -f docker-compose.gpu.yml up --build`; [mcp-config-example.json](mcp-config-example.json) |
| Mac / внешняя Ollama | Нативная Ollama на Mac либо готовый сервер в сети | Два Compose-файла, команда ниже; [mcp-config-external-example.json](mcp-config-external-example.json) |

### Сценарий 1: полный Compose

```bash
docker compose up --build
```

В Compose описаны четыре сервиса, включая одноразовую загрузку моделей:

| Сервис | Роль |
|---|---|
| `chromadb` | векторное хранилище, данные в volume `chroma_data` |
| `ollama` | локальная LLM и эмбеддинги |
| `ollama-models` | one-shot job: скачивает `bge-m3` и `llama3.1:8b` |
| `app` | MCP-сервер (stdio), демо-документы смонтированы в `/app/sample_docs` |

Первый запуск скачивает модели (несколько ГБ) и строит образ — это занимает время. Этот режим соответствует полному Docker-развёртыванию из задания. App стартует после успешного healthcheck ChromaDB (`/api/v2/heartbeat`) и завершения `ollama-models` с кодом 0; если любой `pull` не удался, задача завершается с ненулевым кодом и приложение не запускается с неполным набором моделей. По умолчанию Compose не запрашивает GPU: даже на Windows/Linux наличие видеокарты само по себе не включает ускорение контейнера. Если нативная Ollama уже занимает порт 11434, останови её перед запуском полного режима.

**Опционально: NVIDIA GPU.** На Windows 11 или Linux с актуальным драйвером NVIDIA и Docker Desktop на WSL 2 проверь `docker run --rm --gpus all nvidia/cuda:12.0-base nvidia-smi`, затем запусти `docker compose -f docker-compose.yml -f docker-compose.gpu.yml up --build`. Этот профиль только резервирует GPU для Ollama и не заменяет базовый прогон; MCP-клиент использует обычный [mcp-config-example.json](mcp-config-example.json), потому что app GPU не требует. Полная пошаговая инструкция приёмочного прогона на Windows 11 — [docs/windows-11-full-check.md](docs/windows-11-full-check.md).

### Сценарий 2: Mac с внешней Ollama

**Почему отдельный сценарий:** Linux-контейнер Ollama в Docker Desktop на Mac не имеет доступа к Metal GPU; нативная Ollama или удалённый сервер позволяют использовать поддерживаемое ускорение вне этого контейнера. Источник — [FAQ Ollama: GPU acceleration in Docker](https://docs.ollama.com/faq#how-do-i-use-ollama-with-gpu-acceleration-in-docker); наш сравнительный замер и его ограничения находятся в [findings](docs/findings.md#замер-эмбеддингов-на-m1-pro).

Требования: работающая внешняя Ollama с уже установленными `llama3.1:8b` и `bge-m3`, доступная из Docker; актуальный Docker Compose с поддержкой `!override` ([правила объединения файлов](https://docs.docker.com/reference/compose-file/merge/#replace-value)). В этом режиме контейнеры Ollama и загрузки моделей отключены; запускаются только app и ChromaDB. На этом Mac модели не скачивай — используй удалённый сервер.

1. Создай `.env` из `.env.example`, только если его ещё нет. Существующий файл сохрани.
2. Укажи адрес Ollama, достижимый **из контейнера**, и названия имеющихся моделей:

```dotenv
# Нативная Ollama на том же Mac:
OLLAMA_BASE_URL=http://host.docker.internal:11434
# Для удалённой Ollama вместо этого укажи http://<адрес-сервера>:11434
OLLAMA_MODEL=llama3.1:8b
OLLAMA_EMBEDDING_MODEL=bge-m3
# Отдельная коллекция для проверки; не индексируй рабочую базу:
CHROMA_COLLECTION=rag_mac_acceptance
```

`localhost` внутри app означает сам контейнер, поэтому адрес `http://localhost:11434` для внешней Ollama не подходит. Если сервер недоступен из контейнера, проверь прослушиваемый интерфейс и firewall; настройка сервера описана в [FAQ Ollama](https://docs.ollama.com/faq#how-do-i-configure-ollama-server). Модели заранее устанавливаются на машине Ollama, а не автоматически этим Compose.

3. На машине Ollama выполни `ollama list` и убедись, что обе модели есть. Для удалённого сервера проверяй его список, а не список локальной установки.
4. Из корня проекта запусти:

```bash
docker compose -f docker-compose.yml -f docker-compose.external.yml config --services
# Ожидаются только chromadb и app.
docker compose -f docker-compose.yml -f docker-compose.external.yml up -d --build chromadb app
docker compose -f docker-compose.yml -f docker-compose.external.yml ps
```

5. Дождись, пока ChromaDB перейдёт в состояние `healthy` (app стартует от этого условия и при необходимости повторяет восстановление индекса до пяти раз). Подключи Copilot по инструкции ниже с **внешним** MCP-конфигом; оба абсолютных пути должны указывать на эту копию проекта. Затем проверь статус, индексирование `/app/sample_docs`, поиск и вопрос по проверочному факту. Успешный запуск контейнеров сам по себе не подтверждает доступность моделей — это проверяют реальные вызовы инструментов.

Для остановки используй те же два Compose-файла и `stop app chromadb`. Эта команда сохраняет данные; `down -v` для рабочей базы не используй. Не запускай стандартный `docker compose up` и профиль bundled-ollama в Mac-сценарии: они предназначены для контейнерной Ollama.

Для разработки исходников вместо контейнерного app можно поднять только ChromaDB и запускать MCP-сервер локально:

```bash
docker compose up -d chromadb
# Адрес нативной или удалённой Ollama задаётся в .env
npm run dev
```

Приложение использует stdio: `docker compose up` само по себе не предоставляет сетевой MCP-адрес. Для сдачи подключай IDE к контейнерному процессу по инструкции ниже.

## Подключение к IDE

### VSCode с GitHub Copilot после Docker Compose

1. В полном режиме дождись завершения `ollama-models` с кодом 0 и запуска ChromaDB и app. Во внешнем режиме должны работать только ChromaDB и app, а модели — на указанном сервере. Оставь Compose работающим; при запуске без `-d` используй второй терминал или VSCode.
2. Открой клонированную папку проекта в VSCode с GitHub Copilot.
3. Скопируй [`mcp-config-example.json`](mcp-config-example.json) для полного режима или [`mcp-config-external-example.json`](mcp-config-external-example.json) для внешней Ollama в `.mcp.json` в корне проекта. В массиве `args` замени пути-заглушки на абсолютные пути к своим Compose-файлам. Во внешнем режиме нужны оба файла в указанном порядке. На Windows можно использовать `C:/projects/corrective-rag-mcp/docker-compose.yml`. Пробелы в пути допустимы: путь является отдельным элементом массива, дополнительные кавычки внутри строки не нужны.
4. Открой настройки MCP в Copilot, разреши запуск доверенного сервера `rag-knowledge-base` и включи его инструменты для чата агента. Убедись, что доступны `index_folder`, `index_status`, `find_relevant_docs` и `ask_question`.
5. Проверь `index_status`, затем попроси проиндексировать `/app/sample_docs`. На новой коллекции статус сначала пустой; после индексации должны появиться 26 файлов и ненулевое число чанков.
6. Открой новый чат агента и спроси: «На каком порту работает внутренний API Void Protocol?» Не указывай имя инструмента. Проверь, что Copilot сам обращается к MCP, отвечает **51847** и указывает документ-источник.

Для проверки именно MCP удобно открыть отдельную пустую рабочую папку и положить в неё только настроенный `.mcp.json` с абсолютными путями к исходному проекту. Демо-документы туда не копируй: они доступны серверу внутри контейнера. В открытом репозитории Copilot может найти ответ прямым чтением sample_docs вместо обращения к MCP — правильное число в таком ответе не подтверждает работу RAG. В ленте чата проверь вызовы `index_status` / `ask_question`; подтверждай отдельные вызовы по запросу клиента. Источники проверяй в результате ask_question и отдельно в итоговом ответе агента.

Это portable-конфиг с корневым `mcpServers` для native Copilot. Если установленный VSCode использует editor-managed файл `.vscode/mcp.json`, создай его через интерфейс добавления MCP-сервера: у этого формата корневой ключ `servers`; перенеси туда определение `rag-knowledge-base` с `type`, `command` и `args`. Расположение и формат зависят от версии клиента — см. [официальную справку VSCode](https://github.com/microsoft/vscode-docs/blob/main/docs/agents/reference/mcp-configuration.md). Проверка в самом Copilot обязательна: наличие файла не подтверждает доступность инструментов агенту.

Файл `.mcp.json` содержит локальные абсолютные пути и исключён из Git; в репозитории хранятся переносимые примеры. Для отдельной приёмочной коллекции можно добавить в определение сервера `"env": {"CHROMA_COLLECTION": "rag_mac_acceptance"}` — Docker Compose прочитает это значение при запуске клиентского процесса.

Конфиг запускает команду:

```bash
docker compose -f /absolute/path/to/docker-compose.yml run --rm --no-deps -T app
```

IDE обменивается JSON-RPC с отдельным контейнерным процессом через stdin/stdout. Он использует образ, сеть, переменные и демо-документы сервиса app. Уже запущенный через `up` app не является сетевым endpoint и не подключается через терминал с его логами. `--no-deps` требует заранее запущенных сервисов и не запускает загрузку моделей повторно; `-T` отключает TTY, `--rm` удаляет завершившийся одноразовый контейнер. Одновременно индексируй базу только из одной сессии MCP; после переиндексации из другого процесса переподключи клиент для восстановления BM25.

Перед запуском контейнерного конфига нужны собранный образ приложения и работающие сервисы. Команда не выполняет индексацию автоматически. Данные ChromaDB сохраняются между запусками; пустой индекс ожидается только для новой коллекции. Для независимого приёмочного прогона выбери отдельное имя коллекции через `CHROMA_COLLECTION` до запуска Compose и клиента; рабочие volumes не удаляй.

### Локальный stdio-процесс для разработки

Собери проект (`npm run build`), затем добавь в настройки MCP-клиента:

```json
{
  "mcpServers": {
    "rag-knowledge-base": {
      "command": "node",
      "args": ["/path/to/corrective-rag-mcp/dist/index.js"],
      "env": {
        "OLLAMA_BASE_URL": "http://localhost:11434",
        "OLLAMA_MODEL": "llama3.1:8b",
        "OLLAMA_EMBEDDING_MODEL": "bge-m3",
        "OLLAMA_TEMPERATURE": "0",
        "OLLAMA_NUM_CTX": "8192",
        "OLLAMA_NUM_PREDICT": "1024",
        "CHROMA_URL": "http://localhost:8000",
        "CHROMA_COLLECTION": "rag_documents",
        "MIN_RELEVANT_CHUNKS": "2",
        "MAX_RETRIEVE_RETRIES": "2"
      }
    }
  }
}
```

В этом варианте на хосте нужны Node.js, `npm ci` и локальная сборка. Схема примера — `mcpServers`; адаптируй её к формату выбранного клиента. Готовый контейнерный конфиг для сдачи находится в [`mcp-config-example.json`](mcp-config-example.json).

## Инструменты MCP

| Инструмент | Что делает | Статус |
|-----------|-----------|--------|
| `index_folder(folder_path, glob?)` | Индексирует файлы в папке (.md, .txt, .py, .js, .ts, .json, .yaml); `glob` фильтрует файлы (по умолчанию `**/*`) | ✅ |
| `index_status()` | Возвращает статистику индекса: файлы, чанки, время последней индексации | ✅ |
| `find_relevant_docs(query, top_k)` | Гибридный поиск BM25 + вектор + RRF, без генерации ответа | ✅ |
| `ask_question(question)` | Полный Corrective RAG pipeline: rewrite → retrieve → grade → generate | ✅ |

Индекс хранится в ChromaDB. При старте сервер восстанавливает in-memory BM25-индекс из ChromaDB, поэтому после перезапуска база знаний остаётся доступной. Если `glob` не находит ни одного поддерживаемого файла, `index_folder` возвращает ошибку и не затирает существующий индекс.

### Формат ответов

**`ask_question`:**
```json
{
  "answer": "Dragons can use fire breath...",
  "sources": ["sample_docs/docs/abilities.md"],
  "chunks_used": 3,
  "retries": 0
}
```

**`find_relevant_docs`:**
```json
{
  "chunks": [
    { "content": "...", "source": "file.md", "score": 0.033, "rank": 1 }
  ],
  "total": 5
}
```

При ошибке внешних сервисов инструменты возвращают `isError: true` и JSON `{ "status": "error", "error": "..." }` вместо исключения.

## Демо-документы

В `sample_docs/` — документация фэнтезийной игры (767 чанков, 26 файлов, 534 КБ): механики, классы, предметы, лор, исходный код игровых систем. Включает документы на русском языке для проверки поиска по кириллице.

```bash
# Проверочная сессия через MCP Inspector
npm run dev
# → index_status()                              — пустой индекс
# → index_folder("./sample_docs")               — дождаться завершения индексации
# → index_status()                              — статистика (файлы, чанки)
# → ask_question("What is Kedraxis?")           — ответ с источниками
# → find_relevant_docs("dragon abilities", 5)   — список чанков без генерации
```

## Проверочные факты

Эти факты существуют только в `sample_docs/` и не встречаются в публичных источниках. По ним проверяется, что RAG читает именно эту базу знаний.

| Факт | Значение | Источник |
|---|---|---|
| Порт внутреннего API | **51847** | `docs/game-design-document.md`, `docs/api-reference.md` |
| Таймаут неактивной сессии | **1 847 секунд** (~30.8 мин) | `docs/game-design-document.md` |
| Docking ID станции New Amora | **NASD-1847** | `docs/game-design-document.md` |
| Лимит API-запросов | **1 337 запросов/мин** | `docs/api-reference.md` |
| Длительность аудиозаписи в Resonance Beacon | **37 минут** на неизвестном языке | `config/quests-database.json` |
| Передача Петры Солис | дата **2301-05-14**, резонанс **0.8847** | `config/items-database.json` |
| Система и планета | **Kedraxis System**, колония **Kedraxis-7** | `config/world-config.yaml` |
| Ability Kinetic Pulse (Void Warden) | **120** kinetic урона, **+3.7 VRE**, **18 м**, **1.8** выстр./с | `docs/abilities-reference.md` |

Примеры вопросов агенту:

- «На каком порту работает внутренний API Void Protocol?»
- «Через сколько секунд истекает неактивная сессия и с чем связано это число?»
- «Сколько минут аудио записано на Resonance Beacon и на каком языке?»
- «Какие показатели резонанса зафиксировали сенсоры в передаче Петры Солис?»
- «Сколько урона наносит Kinetic Pulse и сколько VRE он генерирует?»

## Конфигурация

Создай `.env` из `.env.example` и укажи адреса Ollama и ChromaDB. Для удалённой Ollama нужен `OLLAMA_BASE_URL=http://<адрес-сервера>:11434`; модели устанавливаются на сервере Ollama.

Полная таблица переменных, проверки и реальные значения по умолчанию находятся в [ARCHITECTURE.md](ARCHITECTURE.md#переменные-окружения). Большинство переменных обязательны: примеры из `.env.example` не являются встроенными значениями по умолчанию.

## Разработка

Порядок локальной работы, проверки, правила Git и документации — в [CONTRIBUTING.md](CONTRIBUTING.md).

```bash
npm run test        # тесты (vitest watch)
npx vitest run      # тесты одним прогоном (76 тестов)
npm run check       # biome lint + format
npm run build       # компиляция TypeScript
npm run dev         # MCP Inspector
```

CI (`.github/workflows/ci.yml`) выполняет Biome, `tsc`, тесты и сборку Docker-образа.

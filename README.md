# corrective-rag-mcp

MCP-сервер, превращающий локальную папку с документами в поисковую базу знаний. Использует Corrective RAG pipeline (LangGraph) с локальной LLM через Ollama.

## Архитектура

[ARCHITECTURE.md](ARCHITECTURE.md) описывает стек, модули, потоки данных, конфигурацию и технические решения. Правила разработки — в [CONTRIBUTING.md](CONTRIBUTING.md), общие инструкции для агентов — в [AGENTS.md](AGENTS.md).

## Требования

- Node.js 24+
- [Ollama](https://ollama.com) на этой или удалённой машине; для разработки на этом Mac используется удалённый сервер — см. [CONTRIBUTING.md](CONTRIBUTING.md#локальная-разработка)
- ChromaDB (через Docker или нативно)

## Быстрый старт (локально)

```bash
# 1. Установить зависимости
npm install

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

> **Apple Silicon (M1/M2/M3):** используй нативный Ollama, не Docker. Ollama в Docker на Mac работает без Metal GPU — скорость эмбеддингов ~16× ниже (~384 vs ~6300 tok/s).

## Быстрый старт (Docker Compose)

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

Первый запуск скачивает модели (несколько ГБ) и строит образ — это занимает время. На Apple Silicon Ollama внутри Docker работает на CPU. Для разработки можно поднять только ChromaDB и запускать MCP-сервер локально, подключая нативную или удалённую Ollama:

```bash
docker compose up -d chromadb
# Адрес нативной или удалённой Ollama задаётся в .env
npm run dev
```

Приложение использует stdio: `docker compose up` само по себе не предоставляет сетевой MCP-адрес. Ниже описано подключение IDE к локально собранному процессу.

## Подключение к IDE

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

Готовый пример — [`mcp-config-example.json`](mcp-config-example.json) (VSCode Copilot / Claude Desktop).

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

В `sample_docs/` — документация фэнтезийной игры (~750 чанков, 26 файлов, 534 КБ): механики, классы, предметы, лор, исходный код игровых систем. Включает документы на русском языке для проверки поиска по кириллице.

```bash
# Проверочная сессия через MCP Inspector
npm run dev
# → index_status()                              — пустой индекс
# → index_folder("./sample_docs")               — индексация (~20с на Apple M1)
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
npx vitest run      # тесты одним прогоном (69 тестов)
npm run check       # biome lint + format
npm run build       # компиляция TypeScript
npm run dev         # MCP Inspector
```

CI (`.github/workflows/ci.yml`) выполняет Biome, `tsc`, тесты и сборку Docker-образа.

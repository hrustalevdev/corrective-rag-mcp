# Corrective RAG MCP — Живой план реализации

> **Для агентов:** читайте этот файл в начале каждой итерации. Он содержит полное состояние проекта, что уже сделано и что делать дальше. После завершения итерации — обновляйте этот файл.

---

## Цель проекта

MCP-сервер на Node.js/TypeScript, превращающий локальную папку с документами в базу знаний с поиском. Использует Corrective RAG (LangGraph) с локальной LLM через Ollama.

## Технологический стек

| Роль | Технология |
|------|-----------|
| MCP-сервер | `@modelcontextprotocol/sdk` (TypeScript SDK, stdio transport) |
| Граф / оркестрация | `@langchain/langgraph` |
| LLM (Ollama) | `@langchain/ollama` |
| Векторное хранилище | клиент `chromadb` → сервис ChromaDB в Docker |
| BM25 | `MiniSearch` (BM25+, Unicode-токенайзер) |
| Тесты | `vitest` |
| Docker | Dockerfile + docker-compose.yml (server + chromadb + ollama) |

## Структура файлов (финальная)

```
corrective-rag-mcp/
├── src/
│   ├── index.ts              ← точка входа; восстанавливает индекс из ChromaDB
│   ├── server.ts             ← регистрирует 4 инструмента
│   ├── config.ts             ← конфиг из переменных окружения
│   ├── tools/
│   │   ├── index-folder.ts
│   │   ├── ask-question.ts
│   │   ├── find-relevant.ts
│   │   └── index-status.ts
│   ├── indexer/
│   │   ├── indexer.ts        ← индексация, restoreIndex(), состояние
│   │   ├── loaders.ts        ← загрузка файлов + glob-фильтр
│   │   ├── chunker.ts        ← разбиение текста/кода на чанки
│   │   └── __tests__/
│   ├── retriever/
│   │   ├── hybrid.ts         ← гибридный поиск + RRF fusion
│   │   ├── bm25.ts           ← BM25-ретривер
│   │   ├── vector.ts         ← ChromaDB + восстановление чанков
│   │   └── __tests__/
│   ├── rag/
│   │   ├── state.ts          ← состояние LangGraph (8 полей)
│   │   ├── nodes.ts          ← узлы графа
│   │   ├── graph.ts          ← сборка графа, createGraph()
│   │   ├── prompts.ts        ← промпты (EN → ответ на языке пользователя)
│   │   └── __tests__/
│   ├── progress/
│   │   ├── tracker.ts        ← ProgressTracker
│   │   └── __tests__/
│   └── __tests__/
│       └── server.e2e.test.ts ← e2e по протоколу MCP (InMemoryTransport)
├── sample_docs/              ← демо-документы (26 файлов, 534 КБ)
├── scripts/
│   └── test-indexer.ts       ← живой тест индексации
├── docs/
│   ├── PLAN.md               ← этот файл
│   ├── TASK.md               ← исходное задание
│   └── report/               ← технические заметки
├── .github/workflows/ci.yml
├── Dockerfile
├── .dockerignore
├── docker-compose.yml        ← app + chromadb + ollama + pull моделей
├── .env.example
├── mcp-config-example.json
├── README.md
├── ARCHITECTURE.md
└── REPORT.md
```

## 4 MCP-инструмента

| Инструмент | Описание |
|------|-------------|
| `index_folder` | Сканирует папку, разбивает документы на чанки, создаёт эмбеддинги, сохраняет в ChromaDB |
| `ask_question` | Запускает полный граф Corrective RAG (LangGraph), возвращает ответ + источники |
| `find_relevant_docs` | Гибридный поиск BM25 + vector + RRF, возвращает чанки без генерации |
| `index_status` | Статистика: количество файлов, чанков, время последней индексации |

## Граф LangGraph (Corrective RAG)

```
Запрос пользователя
  → rewrite_query (LLM переформулирует запрос)
  → retrieve (BM25 + vector + RRF)
  → grade_chunks (LLM оценивает каждый чанк: релевантен/нерелевантен)
  → [достаточно релевантных] → generate_answer → ГОТОВО
  → [мало релевантных, retry < 2] → broaden_query → retrieve → ...
  → [retry >= 2] → generate_answer с тем, что есть → ГОТОВО
```

## Конфигурация (переменные окружения)

```
OLLAMA_BASE_URL=http://localhost:11434  (или http://ollama:11434 в Docker)
OLLAMA_MODEL=llama3.1:8b               (рекомендуется ≥7B; 3B-модели не справляются с grading)
OLLAMA_EMBEDDING_MODEL=bge-m3           (мультиязычная; nomic-embed-text не поддерживает кириллицу)
OLLAMA_TEMPERATURE=0                    (детерминированные ответы)
OLLAMA_NUM_CTX=8192                     (критично для RAG: дефолтные 2048 не вмещают 5 чанков + промпт)
OLLAMA_NUM_PREDICT=1024                 (макс. длина ответа)
CHROMA_URL=http://localhost:8000        (или http://chromadb:8000 в Docker)
CHROMA_COLLECTION=rag_documents
MIN_RELEVANT_CHUNKS=2
MAX_RETRIEVE_RETRIES=2
```

---

## Итерации

### ✅ Итерация 0: Анализ и планирование
Статус: **ГОТОВО**
- Проект был пустой, `src/index.ts` содержал заглушку
- `sample_docs/` содержит демо-документы (фэнтези-игра)
- Создан этот план

---

### ✅ Итерация 1: Каркас + скелет MCP

**Цель:** MCP-сервер запускается, 4 инструмента видны в MCP Inspector, возвращают заглушки.

**Статус:** ГОТОВО

**Что было сделано:**
- Обновлён `package.json`: скрипты `build/start/dev/test`, установлены зависимости
- `tsconfig.json`: target ES2022, module commonjs, strict
- `src/config.ts` — конфиг из env (Ollama URL/модель, Chroma URL, параметры RAG)
- `src/server.ts` — McpServer с 4 инструментами через `registerTool` (v2 API), подробные описания на английском
- `src/index.ts` — запуск через StdioServerTransport (без console.log в stdout)
- `src/tools/index-folder.ts` — заглушка
- `src/tools/ask-question.ts` — заглушка
- `src/tools/find-relevant.ts` — заглушка
- `src/tools/index-status.ts` — заглушка

**Установленные зависимости:**
```
@modelcontextprotocol/sdk@^1.29.0  zod@^4.4.3
tsx@^4.22.4  vitest@^4.1.9  @types/node@^26.0.0  typescript@^5.5.3
@modelcontextprotocol/inspector@^0.22.0
```

**Ключевые выводы:**
- MCP SDK v2: используйте `server.registerTool(name, { description, inputSchema: z.object({...}) }, callback)`. Метод `server.tool()` устарел и показывает предупреждение в Inspector.
- stdio transport: stdout строго для JSON-RPC. Любой `console.log` в stdout ломает протокол. Используйте только `console.error` для отладки (пишет в stderr, виден в Inspector).
- MCP Inspector v0.22.0: хранит настройки соединения в localStorage браузера. При проблемах — очистить localStorage / открыть в режиме инкогнито. Запуск: `npm run dev` → открыть URL из вывода в браузере → Transport=STDIO, Command=tsx, Arguments=src/index.ts.
- Имя сервера `rag-knowledge-base` (не `corrective-rag-mcp`) — описывает, что он делает, а не как реализован.
- Описания инструментов на английском — агенты Copilot/Claude лучше работают с английским.

**Проверено:** `npm run build` — чистая сборка. MCP Inspector: все 4 инструмента видны, `index_status` успешно вызывается.

---

### ✅ Итерация 2: Индексатор документов

**Цель:** `index_folder` и `index_status` полностью работают.

**Статус:** ГОТОВО

**Что было сделано:**
- `src/indexer/loaders.ts` — рекурсивный обход папки, чтение файлов по расширению (.md/.txt/.py/.js/.ts/.json/.yaml)
- `src/indexer/chunker.ts` — `RecursiveCharacterTextSplitter` с `fromLanguage` для markdown/js/python; `.ts` → `'js'` (TypeScript нет в списке поддерживаемых, JS-сплиттеры совместимы)
- `src/indexer/indexer.ts` — координирует load→chunk→embed→store; статус в памяти; `indexedChunks[]` для BM25 в Итерации 3
- `src/retriever/vector.ts` — клиент ChromaDB + `OllamaEmbeddings`; батчи по 50 чанков; `resetCollection()` при переиндексации
- Обновлён `src/tools/index-folder.ts`
- Обновлён `src/tools/index-status.ts`

**Установленные зависимости:**
```
@langchain/core @langchain/textsplitters @langchain/ollama chromadb
```

**Ключевые выводы:**
- `@langchain/textsplitters` v1.0.1 не поддерживает `'ts'` как язык в `fromLanguage()`. Решение: `.ts`-файлы разбиваются как `'js'` — сплиттеры совместимы, некритично для наших целей.
- `index_folder` требует запущенных сервисов: ChromaDB (`http://localhost:8000`) и Ollama (`http://localhost:11434`) с моделью эмбеддингов.
- `indexedChunks` экспортируется из `indexer.ts` как массив в памяти — BM25Retriever в Итерации 3 будет использовать его напрямую.
- Русскоязычные документы: сплиттер и эмбеддинги работают корректно. BM25 в Итерации 3 требует внимания — без стемминга/лемматизации качество для русского будет ниже (токены «дракон»/«дракона» — разные).
- `@langchain/community` (нужен для BM25) — намеренно не установлен, установить в Итерации 3.

**Проверено:** `npm run build` — чистая сборка. Функциональная проверка требует запущенных ChromaDB и Ollama.

---

### ✅ Итерация 2.5: Biome (форматирование + линтинг)

**Цель:** настроить форматирование и линтинг, привести весь существующий код в соответствие.

**Статус:** ГОТОВО

**Что было сделано:**
- Установлен `@biomejs/biome` v2.5.1
- `biome.json`: пробелы/2, lineWidth 100, одинарные кавычки, точки с запятой, висячие запятые, organizeImports
- Скрипты в `package.json`: `check`, `lint`, `format`
- Весь код в `src/` приведён в соответствие: `biome check --write --unsafe src` — 0 замечаний
- `npm run build` — чисто

**Важно:** начиная с Итерации 3, весь новый код должен сразу следовать этим правилам. Встроенные модули Node.js импортируются с префиксом `node:` (`node:fs`, `node:path`).

---

### ✅ Итерация 2.7: Прогресс индексации + замер производительности

**Цель:** подтвердить, что всё работает вживую, замерить скорость эмбеддингов, принять архитектурные решения (Docker vs нативный Ollama, выбор модели).

**Статус:** ГОТОВО

**Что было сделано:**

- `src/progress.ts` — класс `ProgressTracker`, один инстанс на вызов инструмента, жизненный цикл совпадает с запросом
  - `measureBatch(fn, { totalBatches })` — HOF: оборачивает `fn`, замеряет время, логирует батч + MCP-нотификация
  - `onDone(totalChunks)` — итоговая строка со средним tok/s
  - `onError(err)` — лог ошибки с количеством завершённых батчей
  - Все внутренние типы (`_BatchProgress`, `_RawBatchMeta`) и приватные поля скрыты — наружу торчат только 3 публичных метода
- `src/retriever/vector.ts` — `addChunks(chunks, tracker?)`:
  ```typescript
  const embedFn = emb.embedDocuments.bind(emb);
  const embed = tracker?.measureBatch(embedFn, { totalBatches }) ?? embedFn;
  // тело цикла не знает о существовании tracker
  ```
- `src/indexer/indexer.ts` — принимает `tracker?: ProgressTracker`, передаёт в `addChunks`, вызывает `onDone`/`onError`
- `src/tools/index-folder.ts` — принимает и передаёт `tracker`
- `src/server.ts` — `new ProgressTracker(ctx)` создаётся на каждый вызов `index_folder`

**Формат вывода:**
```
[indexer] batch 2/10 | 50 chunks | 1234ms | ~6500 tok/s   ← stderr + MCP notify (одно сообщение)
[indexer] done: 213 chunks, 4.1s total, avg ~6800 tok/s
[indexer] failed after 2/10 batches: connect ECONNREFUSED  ← при ошибке
```

**Архитектурные решения:**
- `ProgressTracker` — отдельный модуль, не привязан к домену индексатора. Позже перенесён в `src/progress/tracker.ts` (тест: `src/progress/__tests__/tracker.test.ts`).
- Жизненный цикл: новый инстанс на вызов инструмента → данные не утекают между вызовами, `reset()` не нужен
- В Итерации 4 (`ask_question`) добавить `onRagStep()` в этот же класс

**Живое тестирование (ГОТОВО):**

`npm run test:index` — скрипт `scripts/test-indexer.ts`, проверяет доступность сервисов и запускает индексацию с `ProgressTracker`.

Результаты на MacBook M1 Pro, модель `nomic-embed-text` (137M, F16), 754 чанка / 24 файла:

| Окружение | Холодный старт (батч 1) | Стабильный батч | avg tok/s | Всего |
|---|---|---|---|---|
| Ollama в Docker | 43 199мс | 12–31с | ~384 tok/s | 340с (5.7 мин) |
| Нативный Ollama | 3 307мс | 1–1.5с | ~6 297 tok/s | 20.7с |

**Разница: нативный ~в 16× быстрее.**

**Почему Docker медленный на Mac:** Docker работает через Linux VM без доступа к Metal/Neural Engine — только CPU. На Linux/Windows с NVIDIA GPU через `--gpus all` скорость Docker близка к нативной.

**Решение:** на Mac нужен нативный Ollama. На Linux/Windows с GPU — Docker работает нормально.

---

### ✅ Итерация 3: Гибридный поиск (BM25 + Vector + RRF)

**Цель:** `find_relevant_docs` работает (BM25 + vector + RRF).

**Статус:** ГОТОВО

**Что было сделано:**
- `src/retriever/bm25.ts` — класс `BM25Index` на основе MiniSearch (BM25+, Unicode-токенайзер `[\p{L}\p{N}]+`, параметры k=1.5/b=0.75/d=0.5). Методы: `update(chunks)`, `search(query, topK)`, `reset()`. Singleton `bm25`. Заменил самописную реализацию со сломанной токенизацией кириллицы.
- `src/retriever/hybrid.ts` — `hybridSearch(query, topK)` запускает BM25 и vector параллельно через `Promise.all`, объединяет через приватный хелпер `_rrfFusion()` (RRF_K=60, `fetchK = topK * 2`).
- `src/tools/find-relevant.ts` — реализован: вызывает `hybridSearch`, возвращает `{ chunks: [{content, source, score, rank}], total }`.
- `vitest.config.ts` — добавлено исключение `dist/` из тестов (был баг до этой итерации).
- Новые тесты: `src/retriever/__tests__/bm25.test.ts` (9 тестов, включая кириллицу).

**Ключевые выводы:**
- `@langchain/community` для BM25 не понадобился — MiniSearch проще, лучше тестируется, поддерживает Unicode.
- `_rrfFusion` — приватный хелпер в `hybrid.ts` (конвенция: `// HELPERS` + префикс `_`), не экспортируется и не тестируется отдельно.
- `hybridSearch` использует `fetchK = topK * 2` для обоих источников перед слиянием — чтобы RRF мог рассмотреть больше кандидатов.
- `find_relevant_docs` требует запущенных ChromaDB и Ollama (через `hybridSearch` → `queryChunks`). Часть с BM25 работает без них.

**Всего тестов:** 37 (28 предыдущих + 9 новых), `npx vitest run` — всё зелёное.

**Проверено:**
- `find_relevant_docs("dragon fire abilities", 5)` — возвращает релевантные чанки на английском.
- `find_relevant_docs("дракон", 5)` — возвращает релевантные чанки на русском; чанки с точным совпадением по BM25 получают score ~0.033 (двойной буст RRF), остальные ~0.016 (только vector).

---

### ❌ Итерация 3.5: Фильтрация коротких чанков — ОТМЕНЕНА

**Статус:** НЕ БУДЕТ СДЕЛАНО

**Проблема была в том, что:** при индексации `sample_docs` в индекс попадают артефакты markdown-сплиттера (`"---"`, `"## Part IV: Technology"`).

**Почему не делаем:**
- Порог длины (например, 50 символов) — магическое число без обоснования.
- Слишком низкий: мусор остаётся; слишком высокий: обрезает легитимные короткие чанки (однострочные конфиги, YAML-значения, короткие заголовки с содержимым).
- Подбор правильного порога требует замеров на реальных данных.
- `gradeChunks` уже отфильтровывает мусор семантически — надёжнее, чем фильтр по длине.

---

### ✅ Итерация 4: LangGraph Corrective RAG

**Цель:** `ask_question` работает с полным графом.

**Статус:** ГОТОВО

**Что было сделано:**
- `src/rag/state.ts` — `Annotation.Root` с полями: query, rewrittenQuery, chunks, relevantChunks, answer, retryCount, sources
- `src/rag/nodes.ts` — фабрика `createNodes(llm: ChatOllama)`; узлы: rewriteQuery, retrieve, gradeChunks (параллельно через Promise.all), generateAnswer (fallback на все чанки), broadenQuery
- `src/rag/graph.ts` — `StateGraph` с условными переходами через `shouldContinue`; singleton `compiledGraph`; `createGraph(llm?)` для тестов
- `src/tools/ask-question.ts` — вызывает `compiledGraph.invoke({ query })`, возвращает `{ answer, sources, chunks_used, retries }`
- Тесты: `src/rag/__tests__/nodes.test.ts` (7 тестов), `src/rag/__tests__/graph.test.ts` (4 теста) — +11 всего, теперь 48

**Ключевые выводы:**
- Промпты на английском — llama3.1:8b надёжно следует инструкциям на EN; 3B-модели (qwen2.5:3b, phi3) проваливались на gradeChunks даже после тюнинга промптов
- `gradeChunks` использует `Promise.all` — параллельные вызовы LLM, задержка равна одному вызову
- `shouldContinue` экспортируется (не `_`-хелпер) — нужен для юнит-тестирования роутинга
- `createGraph(llm?, tracker?)` — singleton убран, граф создаётся на каждый вызов (нужно для инжекции tracker в узлы)
- `gradeChunks` парсит ответ через `.startsWith('yes')` — надёжно для локальной LLM

---

### ✅ Итерация 5: Тесты (unit, чистые модули)

**Цель:** покрыть тестами чистые модули без внешних зависимостей.

**Статус:** ГОТОВО (unit-тесты) / интеграционные и e2e — после Итерации 4

**Что было сделано:**

Структура: тесты живут в `__tests__/` рядом со своим модулем (конвенция сообщества Jest/Vitest).

- `src/indexer/__tests__/loaders.test.ts` — 11 тестов:
  - Валидация: несуществующая папка, файл вместо папки
  - Основные случаи: пустая папка, чтение поддерживаемых расширений, пропуск неподдерживаемых, метаданные, рекурсия
  - Граничные случаи: файлы без расширения (`README`), скрытые файлы (`.gitignore`), нечитаемые файлы

- `src/indexer/__tests__/chunker.test.ts` — 7 тестов:
  - Основные случаи: непустой контент, пустой контент, метаданные, последовательные индексы, непустые чанки
  - Граничные случаи: контент только из пробелов → пустой массив; очень длинное слово без пробелов → без падения

- `src/__tests__/progress.test.ts` — 10 тестов:
  - `measureBatch`: результат, передача аргументов, счётчик батчей, распространение исключений, пустой массив без деления на ноль
  - `onDone`: счётчик чанков, avg 0 tok/s без батчей
  - `onError`: сообщение, не-Error значения, счётчик батчей, без счётчика без батчей

**Всего:** 28 тестов, 3 файла, `npx vitest run` — всё зелёное.

---

### ✅ Итерация 5.5: Улучшения после базовой версии

**Статус:** ГОТОВО

**Что было сделано:**

- **ChromaDB 1.0.0** — два breaking changes в `src/retriever/vector.ts`: `path` → `host`/`port`/`ssl`; `embeddingFunction: null`. Подробности — [`docs/report/chromadb-1.0.0.md`](report/chromadb-1.0.0.md)
- **bge-m3** — смена модели эмбеддингов с `nomic-embed-text` (768d) на `bge-m3` (1024d, 100+ языков). При смене модели требуется переиндексация. Подробности — [`docs/report/model-selection.md`](report/model-selection.md)
- **llama3.1:8b** — `qwen2.5:3b` и `phi3` проваливались на `gradeChunks` даже после тюнинга промптов; переход на удалённый ПК с RTX 3070 Ti. Подробности — [`docs/report/model-selection.md`](report/model-selection.md)
- **Параметры Ollama в env** — `OLLAMA_TEMPERATURE=0`, `OLLAMA_NUM_CTX=8192`, `OLLAMA_NUM_PREDICT=1024`
- **Мультиязычные промпты** — `src/rag/prompts.ts`: запрос → EN для поиска, ответ на языке пользователя. Подробности — [`docs/report/multilingual-rag.md`](report/multilingual-rag.md)
- **Прогресс для ask_question** — `ProgressTracker.wrapLlmCall` + `notifyRagStep`; `createGraph(llm?, tracker?)` на каждый вызов (singleton убран). Все 5 узлов отправляют MCP progress notifications с таймингами/tok·с
- **Описания инструментов** — явные императивы (`Call this FIRST`, `ALWAYS use`, `you MUST`). Подробности — [`docs/report/multilingual-rag.md`](report/multilingual-rag.md)
- **domain_summary** — был добавлен (`src/indexer/summarizer.ts`), затем откачен: агент не использует его для автозапуска RAG, поэтому цена (вызов LLM на каждой индексации) не оправдана

**Всего тестов:** 55 (6 файлов)

---

### ✅ Итерация 6: Docker + CI + функциональные фиксы + документация

**Цель:** `docker compose up` запускает всё одной командой; закрыть все критерии ТЗ.

**Статус:** ГОТОВО

**Что было сделано:**

- `Dockerfile` — multi-stage (build → runtime), `node:22-alpine`, non-root пользователь, только production-зависимости
- `docker-compose.yml` — сервисы `chromadb` (1.0.0, volume), `ollama`, `ollama-models` (one-shot pull `bge-m3` + `llama3.1:8b`), `app` (stdio, `stdin_open`, `depends_on: service_completed_successfully`); `sample_docs` смонтированы read-only; `host.docker.internal` для нативного Ollama
- `.dockerignore` — контекст сборки без node_modules/dist/docs
- `.github/workflows/ci.yml` — `biome ci`, `tsc`, `vitest run`, `docker build`
- **`restoreIndex()`** (`src/indexer/indexer.ts`) — при старте читает чанки из ChromaDB и перестраивает BM25; метаданные индексации (папка, glob, время) пишутся в metadata коллекции. ChromaDB — единственный источник истины
- **glob-параметр** `index_folder` (`src/indexer/loaders.ts`) — минимальный матчер `**`, `*`, `?`, `{a,b}` без новой зависимости; 4 теста
- **Защита от затирания индекса** — пустой результат glob или неверный путь возвращают ошибку; BM25 сбрасывается только если хранилище уже было очищено
- **`chunksUsed`** в состоянии графа — `ask_question` больше не возвращает `chunks_used: 0` при fallback на все чанки
- **Обработка ошибок** в `ask_question` и `find_relevant_docs` — `isError: true` + JSON с сообщением вместо исключения
- **e2e-тест** (`src/__tests__/server.e2e.test.ts`) — `Client` + `InMemoryTransport`, проверка `listTools` и вызова всех 4 инструментов по протоколу MCP (доменный слой замокан, сеть не нужна)
- `README.md` — Docker-раздел, раздел «Проверочные факты», актуальный счётчик тестов
- `REPORT.md` — полный отчёт: история, проблемы/решения, примеры промптов, отклонения от ТЗ

**Всего тестов:** 69 (8 файлов), `npx vitest run` — всё зелёное.

**Контрольный срез 2026-12-05:** проверены реальные MCP-вызовы через stdio с локальной ChromaDB и удалённой Ollama на Windows 11 (`bge-m3`, `llama3.1:8b`). В отдельной тестовой коллекции проиндексированы 26 файлов / 767 чанков за ~151 с; после перезапуска индекс восстановлен, гибридный поиск и ответ на вопрос о порте API вернули проверочный факт **51847** с источником. Первый LLM-вызов занял ~137 с, последующая генерация — ~1 с. Полный Docker-стек и сборка Docker-образа в этой проверке не запускались.

**Ключевые выводы:**
- ChromaDB как источник истины + восстановление BM25 при старте дешевле (и надёжнее), чем персистентность BM25 на диск: одна база, нет рассинхронизации.
- `InMemoryTransport` из MCP SDK позволяет тестировать протокол без сети и без запуска Ollama/Chroma — e2e остаётся быстрым и детерминированным.
- `docker compose config` — обязательная проверка синтаксиса перед коммитом; `depends_on` с условиями требует Compose v2.
- На Apple Silicon Ollama в Docker остаётся медленным (CPU); README объясняет, как подключить нативный Ollama из контейнера.

---

## Заметки по реализации

### Почему ChromaDB — отдельный сервис (не in-process)
В Python ChromaDB может работать embedded. В Node.js — только HTTP-клиент. Для Docker-развёртывания это чисто — ChromaDB как отдельный контейнер.

### Почему BM25 перестраивается из ChromaDB при старте
ChromaDB — персистентный источник истины, BM25 — производный in-memory индекс. Вместо сериализации MiniSearch на диск сервер при старте читает чанки из ChromaDB (`getAllChunks()`) и вызывает `bm25.update()`. Это исключает рассинхронизацию двух хранилищ и не требует отдельного volume. Метаданные индексации (папка, glob, время, количество файлов) сохраняются в metadata коллекции ChromaDB.

### Glob-фильтр без новой зависимости
`index_folder` принимает необязательный `glob`. Матчер в `loaders.ts` поддерживает `**`, `*`, `?` и `{a,b}` — этого достаточно для фильтрации файлов; тянуть `minimatch` ради 30 строк не стали. Покрыт 4 тестами в `loaders.test.ts`.

### Формат ответа `ask_question`
```json
{
  "answer": "Dragons can use ...",
  "sources": ["sample_docs/docs/abilities-reference.md", "..."],
  "chunks_used": 3,
  "retries": 0
}
```

### Формат ответа `find_relevant_docs`
```json
{
  "chunks": [
    { "content": "...", "source": "file.md", "score": 0.87, "rank": 1 }
  ],
  "total": 5
}
```

# CLAUDE.md

Этот файл содержит инструкции для Claude Code (claude.ai/code) при работе с кодом в этом репозитории.

## Команды

```bash
npm run dev          # Запустить MCP-сервер в MCP Inspector (требует .env файл)
npm run build        # Скомпилировать TypeScript → dist/
npm run start        # Запустить скомпилированный сервер (требует .env файл)
npm run test         # Запустить все тесты (vitest watch mode)
npx vitest run       # Запустить все тесты один раз
npx vitest run src/indexer/__tests__/chunker.test.ts  # Запустить один тестовый файл
npm run check        # Biome lint + format (применяет исправления)
npm run lint         # Только Biome lint
npm run format       # Только Biome format
npm run test:index   # Живой тест индексации против реальных Ollama + ChromaDB
docker compose up --build  # Полный стек: app + ChromaDB + Ollama + модели
npx biome ci src     # Проверка стиля без изменений (как в CI)
```

## Поддержка документации

**Вы ОБЯЗАНЫ обновлять документацию перед завершением любой задачи.** Устаревшая документация хуже, чем её отсутствие — она вводит в заблуждение будущих агентов и разработчиков.

**Правило владения:** каждый факт должен жить ровно в одном файле. Все остальные файлы ссылаются на него. Никогда не дублируйте контент — вместо этого добавляйте ссылку с описанием.

| Что изменилось | Что обновить |
|---|---|
| Добавлен или изменён модуль | Таблица модулей в `CLAUDE.md` + диаграмма в `ARCHITECTURE.md`, если изменился поток |
| Завершена итерация | `docs/PLAN.md` — отметить ✅, заполнить «Ключевые выводы», описать следующую итерацию |
| Принято неочевидное техническое решение | `docs/report/<topic>.md` (создать при необходимости) + ссылка из `docs/PLAN.md` |
| Изменены переменные окружения или конфиг | Только таблица конфигурации в `README.md` (единственный источник истины для конфига) |
| Добавлены или изменены тесты | Запустить `npx vitest run`, обновить счётчик тестов в сводке итерации `docs/PLAN.md` |
| Изменена архитектура системы / поток данных | Диаграммы в `ARCHITECTURE.md` — НЕ добавлять диаграммы или описания потоков в README или CLAUDE.md |
| Изменены требования или шаги быстрого старта | Только `README.md` — НЕ дублировать в CLAUDE.md или PLAN.md |
| Функциональность отменена или откачена | Отметить в `docs/PLAN.md` как CANCELLED + обновить файлы `docs/report/`, описывающие её как активную |

## Архитектура

Это **MCP-сервер на Node.js/TypeScript**, реализующий пайплайн Corrective RAG. Он предоставляет 4 инструмента MCP-клиентам (Claude, Copilot и др.) через stdio transport.

Системные диаграммы (поток запросов, граф RAG, гибридный поиск, пайплайн индексации, схема состояния) — см. [ARCHITECTURE.md](ARCHITECTURE.md).

### Ответственность модулей

| Модуль | Роль |
|--------|------|
| `src/server.ts` | Регистрирует все 4 MCP-инструмента с описаниями + Zod-схемами входных данных |
| `src/config.ts` | Парсит весь конфиг из переменных окружения через Zod; единственный экспорт `config` |
| `src/tools/` | Тонкие обработчики — вызывают доменные модули, форматируют MCP-ответ |
| `src/indexer/indexer.ts` | Координирует load→chunk→embed→store; хранит состояние в памяти; `restoreIndex()` перестраивает BM25 из ChromaDB при старте |
| `src/indexer/loaders.ts` | Рекурсивный обход папки, чтение поддерживаемых расширений файлов, glob-фильтр (`**`, `*`, `?`, `{a,b}`) |
| `src/indexer/chunker.ts` | `RecursiveCharacterTextSplitter` с учитывающим язык разбиением |
| `src/retriever/vector.ts` | Клиент ChromaDB + OllamaEmbeddings; singleton-инстансы, батчи по 50; чтение всех чанков и metadata коллекции для восстановления |
| `src/retriever/bm25.ts` | Класс `BM25Index` (MiniSearch, BM25+ k=1.5/b=0.75, Unicode-токенайзер); singleton `bm25` |
| `src/retriever/hybrid.ts` | `hybridSearch()` — BM25 + vector параллельно, объединение через приватный `_rrfFusion()` (RRF_K=60) |
| `src/rag/state.ts` | `Annotation.Root` — состояние LangGraph с 8 полями |
| `src/rag/nodes.ts` | Фабрика `createNodes(llm, tracker?)` — 5 узлов RAG (rewriteQuery, retrieve, gradeChunks, generateAnswer, broadenQuery); отправляет MCP progress notifications |
| `src/rag/graph.ts` | Сборка `StateGraph`; роутер `shouldContinue`; `createGraph(llm?, tracker?)` на каждый вызов |
| `src/rag/prompts.ts` | Все промпты LLM: rewriteQuery, gradeChunk, generateAnswer, broadenQuery |
| `src/progress/tracker.ts` | `ProgressTracker` — измеряет батчи эмбеддингов + шаги RAG; отправляет MCP progress notifications |

История итераций и текущее состояние — в `docs/PLAN.md`. `ARCHITECTURE.md` содержит Mermaid-диаграммы (для людей/GitHub). Обоснование решений — в `docs/report/`.

### Конвенции кода

- **stdout свят** — MCP использует stdio transport. Никогда не используйте `console.log` в продакшн-коде; используйте `console.error` для отладочного вывода (идёт в stderr, виден в MCP Inspector).
- **Встроенные модули Node.js** используются с префиксом `node:` (`node:fs`, `node:path`).
- **Приватные хелперы** размещаются под комментарием `// HELPERS` с префиксом `_` (например, `_getClient()`).
- **Biome** обеспечивает единый стиль: отступ 2 пробела, одинарные кавычки, точки с запятой, висячие запятые, ширина строки 100. Запускайте `npm run check` перед коммитом.
- **`ProgressTracker`** — создавайте один инстанс на вызов инструмента в `server.ts`, передавайте вниз по цепочке вызовов. Жизненный цикл на вызов означает, что сброс не нужен.
- **MCP SDK**: используйте `server.registerTool()` (v2 API). Устаревший `server.tool()` вызывает предупреждения в MCP Inspector.

### Дизайн узлов RAG

- **`createNodes(llm: ChatOllama, tracker?)`** — фабрика, инжектирует LLM и опциональный tracker; позволяет юнит-тестировать с фейковой LLM
- **`gradeChunks`** — все вызовы LLM через `Promise.all` (параллельно, задержка равна задержке одного вызова)
- **`shouldContinue`** — экспортируется (не `_`-хелпер), чтобы можно было юнит-тестировать напрямую
- **`createGraph(llm?, tracker?)`** — создаёт граф на каждый вызов (без singleton); tracker инжектируется для MCP progress notifications
- Промпты на **английском** — llama3.1:8b надёжно следует инструкциям на английском; понимает русскоязычный контент и отвечает на языке запроса пользователя

### Тесты

Тесты живут в подпапках `__tests__/` рядом со своими модулями (конвенция Vitest). Только чистые модули — без внешних зависимостей. E2e-тест протокола — `src/__tests__/server.e2e.test.ts` (`Client` + `InMemoryTransport`, доменный слой замокан). Запустите `npx vitest run`, чтобы увидеть текущие результаты.

## Навигация

| Нужно | Читать |
|------|------|
| Требования (Node.js, Ollama, ChromaDB), быстрый старт, таблица конфигурации, подключение MCP | `README.md` |
| Полное состояние проекта, история итераций, архитектурные решения | `docs/PLAN.md` |
| Breaking changes ChromaDB 1.0.0 | `docs/report/chromadb-1.0.0.md` |
| Обоснование выбора LLM / модели эмбеддингов | `docs/report/model-selection.md` |
| Мультиязычные промпты, конвенции описаний инструментов | `docs/report/multilingual-rag.md` |
| Визуальные архитектурные диаграммы | `ARCHITECTURE.md` |
| Исходные требования задания | `docs/TASK.md` |

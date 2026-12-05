# REPORT — история создания Corrective RAG MCP

> Живой документ: решения и наблюдения фиксировались по ходу разработки, а не восстанавливались в конце.

## 1. Что получилось

MCP-сервер `rag-knowledge-base` на Node.js/TypeScript, который индексирует локальную папку с документами и отвечает на вопросы по ней. Внутри — Corrective RAG на LangGraph: переформулировка запроса → гибридный поиск (BM25 + вектор + RRF) → LLM-оценка релевантности чанков → генерация ответа с источниками. Если релевантных чанков мало, запрос расширяется и поиск повторяется.

Итоговые характеристики:

| Параметр | Значение |
|---|---|
| MCP-инструменты | 4 (`index_folder`, `index_status`, `find_relevant_docs`, `ask_question`) |
| Демо-база | 26 файлов, 534 КБ, ~750 чанков, включая русскоязычные документы |
| Тесты | 69 (8 файлов): unit + e2e по протоколу MCP |
| Инфраструктура | Dockerfile, docker-compose.yml (app + ChromaDB + Ollama + pull моделей), GitHub Actions |
| Локальные модели | `llama3.1:8b` (LLM), `bge-m3` (эмбеддинги) |

## 2. Отклонения от исходного задания и почему

| В задании | В проекте | Причина |
|---|---|---|
| Python + FastMCP | Node.js + TypeScript, официальный `@modelcontextprotocol/sdk` | Официальный SDK даёт типизированные `registerTool`, Zod-схемы и stdio-транспорт из коробки; вся команда проекта — JS/TS. Функционально требования MCP выполнены полностью. |
| ChromaDB in-process | ChromaDB как отдельный HTTP-сервис | В Node.js клиент ChromaDB работает только по HTTP — embedded-режима нет. Для Docker-развёртывания отдельный контейнер даже чище. |
| `EnsembleRetriever` + `rank_bm25` | MiniSearch (BM25+) + собственный RRF | `rank_bm25`/`EnsembleRetriever` — Python-библиотеки. MiniSearch даёт Unicode-токенизацию (критично для кириллицы), BM25+ и предсказуемо тестируется. RRF — 30 строк, полностью покрыт логикой гибридного поиска. |
| Малая LLM 3B (Phi-3 mini / Qwen2.5-3B) | `llama3.1:8b` | 3B-модели стабильно проваливали шаг `gradeChunks`. Подробности — [`docs/report/model-selection.md`](docs/report/model-selection.md). |
| `nomic-embed-text` (доп. задание) | `bge-m3` | Мультиязычные эмбеддинги: русский запрос → английский документ. Переключение через `OLLAMA_EMBEDDING_MODEL`. |

## 3. Как велась разработка

Проект разрабатывался итерациями, каждая итерация фиксировалась в [`docs/PLAN.md`](docs/PLAN.md): цель → что сделано → ключевые выводы → проверка. Такой формат позволял агенту с чистым контекстом продолжать работу без пересказа всей истории.

Инструменты и модели:

- **Claude Code** — основная среда разработки: написание модулей, рефакторинг, прогон тестов, работа с git.
- **OpenCode** — вторая среда; использовалась для анализа проекта, документации и доработок (включая финальную итерацию с Docker/CI).
- **Модели**: Claude (Sonnet/Opus) для кода и архитектуры; DeepSeek для анализа и правок документации.
- **Плагин Superpowers** — планирование и spec-документы для крупных изменений (`docs/superpowers/`, в git не входят).
- **MCP Inspector** — ручная проверка инструментов и прогресс-нотификаций.
- **Ollama** — локальный инференс без платных API.

Практика, которая хорошо себя показала: сначала писать spec/план, затем реализацию, затем прогонять `npm run build` + `npx vitest run` + `npx biome check`, и только после этого обновлять документацию. Несколько раз это поймало расхождения (например, устаревшую сигнатуру `createNodes` в диаграмме и счётчик тестов в README).

## 4. Ключевые проблемы и решения

### 4.1. MCP stdio: stdout свят

Любой `console.log` в stdout ломает JSON-RPC. Правило зафиксировано в [AGENTS.md](AGENTS.md): только `console.error` для отладки. Прогресс индексации и шаги RAG уходят в stderr и в MCP progress notifications.

### 4.2. Регистрация инструментов MCP

Устаревший `server.tool()` выдаёт предупреждение в Inspector. Перешли на `server.registerTool(name, { description, inputSchema }, handler)` с Zod-схемами. Описания инструментов — на английском, с явными императивами (`Call this FIRST`, `ALWAYS use`).

### 4.3. Хранилище: ChromaDB 1.0.0 сломала клиент

Два breaking change: `path` → `host/port/ssl` и обязательный `embeddingFunction: null`, потому что дефолтная функция эмбеддингов вынесена в отдельный пакет. Разбор — [`docs/report/chromadb-1.0.0.md`](docs/report/chromadb-1.0.0.md).

### 4.4. BM25 и кириллица

Первая самописная реализация BM25 использовала `split(/\s+/)`: «дракон» и «дракона» становились разными токенами, знаки препинания прилипали к словам. Заменили на MiniSearch с Unicode-токенайзером `[\p{L}\p{N}]+` и BM25+ (k=1.5, b=0.75). Тесты на кириллицу — в `src/retriever/__tests__/bm25.test.ts`.

### 4.5. 3B-модели не справляются с grading

`qwen2.5:3b` и `phi3` оценивали почти все чанки как `no` даже при явном совпадении темы. Граф уходил в retry, `ask_question` возвращал `chunks_used: 0`. Упрощение промпта помогало незначительно — ограничение модели. Переход на `llama3.1:8b` (RTX 3070 Ti) решил проблему. Вывод: качество Corrective RAG упирается в способность модели следовать бинарной инструкции, а не в размер контекста.

### 4.6. `num_ctx` критичен для RAG

Дефолт llama3.1 — 2048 токенов. Пять чанков по ~250 токенов + инструкции не вмещаются, ответы обрезаются. `OLLAMA_NUM_CTX=8192` вынесен в конфиг.

### 4.7. Docker vs нативный Ollama на Apple Silicon

Замер на M1 Pro: Ollama в Docker — ~384 tok/s, нативный — ~6300 tok/s (16×). Docker на macOS не имеет доступа к Metal. Решение: на Mac — нативный Ollama; на Linux/Windows с GPU — Docker. Замеры и таблица — в `docs/PLAN.md` (Итерация 2.7).

### 4.8. Мультиязычный поиск

Русский запрос не находил английские документы по BM25. Решение: `rewriteQuery` и `broadenQuery` переводят запрос в английский, `generateAnswer` получает исходный вопрос и отвечает на его языке. Отдельная проблема — модели добавляли preamble («Here is the rewritten query:»), который уходил в поиск; явный запрет в промпте устранил это. Разбор — [`docs/report/multilingual-rag.md`](docs/report/multilingual-rag.md).

### 4.9. Индекс «терялся» после перезапуска

ChromaDB хранит векторы на диске, а BM25-индекс жил только в памяти. После рестарта `index_status` показывал 0 чанков, а гибридный поиск молча деградировал до векторного. Решение: при старте сервер читает чанки из ChromaDB и перестраивает BM25; метаданные индексации (папка, glob, время) сохраняются в metadata коллекции.

### 4.10. Агент не вызывал RAG

Описания с условием («if the question relates to it») давали агенту лазейку ответить из своих знаний. Заменили на безусловные императивы. В использовавшейся конфигурации Claude Code наблюдалась отложенная загрузка инструментов без нужного контекста; тогда применялась дополнительная инструкция для этого клиента. Это наблюдение учебной сессии, а не универсальное свойство текущих версий клиентов. Общие правила проекта теперь находятся в [AGENTS.md](AGENTS.md).

## 5. Промпты: удачный и неудачный примеры

### 5.1. Удачный: `gradeChunk`

Итерация промпта:

```
You are a retrieval filter.

Question:
{query}

Document:
{content}

Answer YES if the document contains:
- the same entities,
- the same faction names,
- the same terminology,
- the same concepts,
- information from the same fictional world,
- or information that could help understand the question.

Answer NO only if the document is completely unrelated.

Reply with a single word: yes or no.
```

Почему работает:

- Роль + один бинарный вопрос, без цепочки рассуждений.
- Список критериев YES снимает неопределённость «тематически близко, но не тот раздел».
- Явное «Answer NO only if completely unrelated» борется с избыточной строгостью маленьких моделей.
- Ответ одним словом парсится через `startsWith('yes')` — устойчиво к «Yes.», «YES!», «yes, because...».

Что пробовали до этого: «Is this chunk relevant to the question? Answer yes or no.» — 3B-модель отвечала `no` почти всегда; добавление few-shot примеров удлиняло промпт и не помогало.

### 5.2. Неудачный: `domain_summary` как сигнал агенту

Идея: после индексации сэмплировать 15 чанков, получить у LLM одно предложение о тематике базы и возвращать его в `index_status` — чтобы агент понимал, о чём база, и сам запускал RAG.

Почему не сработало:

- Агент не использовал `domain_summary` для решения о вызове `ask_question` — решает описание инструмента, а не содержимое ответа.
- Цена — дополнительный LLM-вызов на каждой индексации (и задержка, и риск ошибки).
- Случайная выборка 15 чанков на 26 файлах часто давала нерепрезентативное описание.

Фича была реализована (`src/indexer/summarizer.ts`) и откачена. Вывод: сигналы для агента должны жить в описаниях инструментов, а не в данных, которые агент может не прочитать. Историю сохранили в `docs/report/multilingual-rag.md` как отрицательный результат.

### 5.3. Удачный: `rewriteQuery` с запретом preamble

```
Rewrite the following query into English to optimize retrieval from an English-language knowledge base.
Improve clarity, expand abbreviations, and use specific domain terms.
Return ONLY the rewritten query in English. Do not include any explanation, prefix, or quotes.
Original query: {query}
```

Без последней строки llama3.1 добавляла «Here is the rewritten query: ...», и этот мусор попадал в BM25, ухудшая выдачу. Строка с явным запретом + пример поведения решила проблему.

## 6. Проверка

- `npx vitest run` — 69 тестов, 8 файлов, все зелёные.
- `npm run build` — чистая компиляция TypeScript.
- `npx biome ci src` — 0 замечаний.
- `docker compose config` — валидный конфиг; CI собирает Docker-образ.
- Ручная сессия в MCP Inspector: `index_status` → `index_folder("./sample_docs")` → `index_status` → `ask_question` → `find_relevant_docs`.
- Проверочные факты (порт 51847, таймаут 1847 с, 37 минут аудио и др.) выписаны в README и находятся в демо-базе.

## 7. Ограничения и что дальше

- **Нет стемминга для русского в BM25.** Unicode-токенизация решает половину проблемы, но «дракон»/«дракона» всё ещё разные токены. Морфологический стеммер — следующий шаг.
- **Нет инкрементальной индексации.** `index_folder` полностью пересоздаёт коллекцию. Для больших баз нужен diff по mtime/hash.
- **Нет реранкера.** После RRF можно добавить cross-encoder или LLM-rerank, но на локальной модели это дорого по времени.
- **Фильтрация коротких чанков отменена осознанно** — порог по длине не имеет обоснования, `gradeChunks` отбрасывает мусор семантически.
- **`find_relevant_docs` без LLM-фильтра** — возвращает top-K как есть; для исследования базы это ожидаемо.
- **Claude Code deferred tools** — ограничение клиента, не сервера.

## 8. Ссылки

| Документ | Содержание |
|---|---|
| [`docs/PLAN.md`](docs/PLAN.md) | Полная история итераций, замеры, принятые решения |
| [`ARCHITECTURE.md`](ARCHITECTURE.md) | Диаграммы потока запросов, графа, гибридного поиска, индексации |
| [`docs/report/model-selection.md`](docs/report/model-selection.md) | Выбор LLM и модели эмбеддингов |
| [`docs/report/multilingual-rag.md`](docs/report/multilingual-rag.md) | Мультиязычные промпты, описания инструментов, `domain_summary` |
| [`docs/report/chromadb-1.0.0.md`](docs/report/chromadb-1.0.0.md) | Breaking changes ChromaDB 1.0.0 |

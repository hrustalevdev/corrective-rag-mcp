# Архитектура

Node.js/TypeScript MCP-сервер, реализующий пайплайн Corrective RAG. Предоставляет 4 инструмента MCP-клиентам (Claude, Copilot и др.) через stdio transport.

Описания модулей и конвенции кода — в `CLAUDE.md`. Требования и конфигурация — в `README.md`.

## Поток запросов

Как запрос MCP-клиента маршрутизируется через слои сервера к доменным модулям и внешним сервисам.

```mermaid
flowchart TD
    Client["🖥️ MCP Client\n(Claude / Copilot)"] -->|"stdio JSON-RPC"| Index["src/index.ts\nStdioServerTransport"]
    Index --> Server["src/server.ts\nregisterTool × 4"]

    Server -->|"index_folder"| IF["src/tools/index-folder.ts"]
    Server -->|"index_status"| IS["src/tools/index-status.ts"]
    Server -->|"find_relevant_docs"| FR["src/tools/find-relevant.ts"]
    Server -->|"ask_question"| AQ["src/tools/ask-question.ts"]

    IF --> Indexer["src/indexer/indexer.ts"]
    IS --> Indexer
    FR --> Hybrid["src/retriever/hybrid.ts"]
    AQ --> Graph["src/rag/graph.ts\ncreateGraph()"]

    Indexer --> Loaders["src/indexer/loaders.ts"]
    Indexer --> Chunker["src/indexer/chunker.ts"]
    Indexer --> Vector["src/retriever/vector.ts"]

    Hybrid --> BM25["src/retriever/bm25.ts\nMiniSearch BM25+"]
    Hybrid --> Vector

    Graph --> Nodes["src/rag/nodes.ts\ncreateNodes(llm, tracker?)"]
    Nodes --> Hybrid
    Nodes --> Ollama["🤖 Ollama\nLLM + embeddings"]
    Vector --> ChromaDB["🗄️ ChromaDB\nвекторное хранилище"]
    Vector --> Ollama
```

## Граф Corrective RAG

Конечный автомат LangGraph внутри `ask_question`: узлы, условные переходы и логика роутинга повторных попыток.

```mermaid
flowchart TD
    START([START]) --> RW["rewriteQuery\nLLM переформулирует запрос"]
    RW --> RT["retrieve\nhybridSearch top-5"]
    RT --> GR["gradeChunks\nLLM × N параллельно\nyes / no на каждый чанк"]
    GR --> SC{"shouldContinue"}

    SC -->|"enough ≥ MIN\nИЛИ retries исчерпаны"| GEN["generateAnswer\nLLM по релевантным чанкам\n(fallback: все чанки)"]
    SC -->|"мало + retries остались"| BQ["broadenQuery\nLLM расширяет запрос\nretryCount++"]

    BQ --> RT
    GEN --> END([END])
```

**Логика роутинга (`shouldContinue`):**

```mermaid
flowchart LR
    A{"relevantChunks.length\n≥ MIN_RELEVANT_CHUNKS?"} -->|да| GEN[generateAnswer]
    A -->|нет| B{"retryCount\n≥ MAX_RETRIEVE_RETRIES?"}
    B -->|да — лимит исчерпан| GEN
    B -->|нет — можно повторить| BRO[broadenQuery]
```

## Гибридный поиск

Как результаты BM25 и векторного поиска объединяются через RRF fusion в `hybridSearch()`.

```mermaid
flowchart LR
    Q[query] --> BM25["BM25Index\nMiniSearch, Unicode-токенайзер\nBM25+ k=1.5 / b=0.75"]
    Q --> VEC["ChromaDB\nOllamaEmbeddings\nbge-m3"]
    BM25 -->|"top fetchK"| RRF["RRF Fusion\n1/(k+rank), k=60"]
    VEC -->|"top fetchK"| RRF
    RRF -->|"top K"| OUT[ранжированные чанки]
```

`fetchK = topK × 2` — каждый ретривер возвращает больше кандидатов, RRF выбирает лучшие.

## Пайплайн индексации

Последовательность операций во время `index_folder`: load → chunk → embed (батчами по 50) → store.

```mermaid
sequenceDiagram
    participant Tool as index_folder
    participant Idx as indexer.ts
    participant Ldr as loaders.ts
    participant Chk as chunker.ts
    participant Vec as vector.ts
    participant Ollama as Ollama
    participant Chroma as ChromaDB

    Tool->>Idx: indexFolder(path, tracker)
    Idx->>Ldr: loadFolder(path)
    Ldr-->>Idx: LoadedDoc[]
    Idx->>Chk: chunkDocument(doc) × N
    Chk-->>Idx: Chunk[]
    Idx->>Vec: addChunks(chunks, tracker)
    Vec->>Ollama: embedDocuments (batches of 50)
    Ollama-->>Vec: embeddings[]
    Vec->>Chroma: upsert vectors
    Idx->>Idx: bm25.update(chunks)
    Idx->>Chroma: setCollectionMetadata(folder, glob, time)
    Idx-->>Tool: { files, chunks, duration }
```

## Восстановление индекса при старте

ChromaDB хранит векторы на диске, BM25 — в памяти. Чтобы после перезапуска сервер видел ранее проиндексированную базу, `src/index.ts` до подключения транспорта вызывает `restoreIndex()`.

```mermaid
flowchart TD
    START([старт сервера]) --> RI["restoreIndex()"]
    RI --> CNT{"ChromaDB:\ncount > 0?"}
    CNT -->|нет| EMPTY["status = empty\n(пустая база)"]
    CNT -->|да| GET["getAllChunks()\nпостранично из ChromaDB"]
    GET --> UPD["bm25.update(chunks)"]
    UPD --> META["status = ready\n+ metadata коллекции"]
    META --> CONNECT["StdioServerTransport"]
    EMPTY --> CONNECT
    CNT -->|"ChromaDB недоступна"| SKIP["restore skipped\n(лог в stderr, сервер стартует)"]
    SKIP --> CONNECT
```

## Форма состояния (LangGraph)

Форма `RagState`, передаваемая между узлами графа; `RelevantChunk` и `HybridResult` — основные типы данных.

```mermaid
classDiagram
    class RagState {
        +string query
        +string rewrittenQuery
        +HybridResult[] chunks
        +RelevantChunk[] relevantChunks
        +string answer
        +number chunksUsed
        +number retryCount
        +string[] sources
    }
    class RelevantChunk {
        +string content
        +string source
    }
    class HybridResult {
        +string content
        +Record~string~ metadata
        +number score
        +number rank
    }
    RagState --> RelevantChunk : relevantChunks
    RagState --> HybridResult : chunks
```

## Обоснование решений

Подробные заметки о неочевидных решениях — в `docs/report/`:

| Файл | Что описывает |
|------|---------------|
| [chromadb-1.0.0.md](docs/report/chromadb-1.0.0.md) | Два breaking changes в ChromaDB 1.0.0 (`path` → `host/port/ssl`, `embeddingFunction: null`) |
| [model-selection.md](docs/report/model-selection.md) | Почему llama3.1:8b (3B-модели не справляются с gradeChunks), почему bge-m3 (мультиязычные эмбеддинги), почему numCtx критичен для RAG |
| [multilingual-rag.md](docs/report/multilingual-rag.md) | Мультиязычные промпты (переформулировка на EN → ответ на языке пользователя), конвенции описаний инструментов для агента |

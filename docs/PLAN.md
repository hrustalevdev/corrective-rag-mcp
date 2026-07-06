# Corrective RAG MCP — Living Implementation Plan

> **For agents:** Read this file at the start of each iteration. It contains the full project state, what has been done, and what to do next. After completing an iteration — update this file.

---

## Project Goal

An MCP server in Node.js/TypeScript that turns a local folder of documents into a searchable knowledge base. Uses Corrective RAG (LangGraph) with a local LLM via Ollama.

## Tech Stack

| Role | Technology |
|------|-----------|
| MCP server | `@modelcontextprotocol/sdk` (TypeScript SDK, stdio transport) |
| Graph / orchestration | `@langchain/langgraph` |
| LLM (Ollama) | `@langchain/ollama` |
| Vector store | `chromadb` client → ChromaDB service in Docker |
| BM25 | `MiniSearch` (BM25+, Unicode tokenizer) |
| Tests | `vitest` |
| Docker | Dockerfile + docker-compose.yml (server + chromadb + ollama) |

## File Structure (final)

```
corrective-rag-mcp/
├── src/
│   ├── index.ts              ← entry point, starts MCP server
│   ├── server.ts             ← registers 4 tools
│   ├── config.ts             ← config from env vars
│   ├── tools/
│   │   ├── index-folder.ts
│   │   ├── ask-question.ts
│   │   ├── find-relevant.ts
│   │   └── index-status.ts
│   ├── indexer/
│   │   ├── indexer.ts        ← coordinates indexing, holds state
│   │   ├── loaders.ts        ← file loading by extension
│   │   └── chunker.ts        ← text/code chunking
│   ├── retriever/
│   │   ├── hybrid.ts         ← hybrid search + RRF fusion
│   │   ├── bm25.ts           ← BM25 retriever
│   │   └── vector.ts         ← vector retriever (ChromaDB)
│   └── rag/
│       ├── state.ts          ← LangGraph state (Annotation.Root)
│       ├── nodes.ts          ← graph nodes
│       ├── graph.ts          ← graph assembly, exports createGraph()
│       └── prompts.ts        ← prompts (EN queries → answer in user's language)
├── sample_docs/              ← demo documents (fantasy game)
│   ├── docs/     ← .md files
│   ├── notes/    ← .txt files
│   ├── config/   ← .yaml, .json files
│   └── src/      ← .js, .ts, .py files
├── docs/
│   ├── PLAN.md               ← this file
│   ├── TASK.md               ← original assignment
│   └── report/               ← raw material for REPORT.md
│       ├── chromadb-1.0.0.md
│       ├── model-selection.md
│       └── multilingual-rag.md
├── docker-compose.yml
├── Dockerfile
├── .env.example
├── mcp-config-example.json   ← example config for VSCode Copilot
├── README.md
├── ARCHITECTURE.md
└── REPORT.md
```

## 4 MCP Tools

| Tool | Description |
|------|-------------|
| `index_folder` | Scans folder, chunks documents, creates embeddings, stores in ChromaDB |
| `ask_question` | Runs full Corrective RAG graph (LangGraph), returns answer + sources |
| `find_relevant_docs` | Hybrid BM25 + vector + RRF search, returns chunks without generation |
| `index_status` | Statistics: file count, chunk count, last indexing time |

## LangGraph Graph (Corrective RAG)

```
User Query
  → rewrite_query (LLM reformulates query)
  → retrieve (BM25 + vector + RRF)
  → grade_chunks (LLM grades each chunk: relevant/irrelevant)
  → [enough relevant] → generate_answer → DONE
  → [too few relevant, retry < 2] → broaden_query → retrieve → ...
  → [retry >= 2] → generate_answer with best available → DONE
```

## Configuration (env vars)

```
OLLAMA_BASE_URL=http://localhost:11434  (or http://ollama:11434 in Docker)
OLLAMA_MODEL=llama3.1:8b               (recommended ≥7B; 3B models fail at grading)
OLLAMA_EMBEDDING_MODEL=bge-m3           (multilingual; nomic-embed-text doesn't support Cyrillic)
OLLAMA_TEMPERATURE=0                    (deterministic answers)
OLLAMA_NUM_CTX=8192                     (critical for RAG: default 2048 can't fit 5 chunks + prompt)
OLLAMA_NUM_PREDICT=1024                 (max answer length)
CHROMA_URL=http://localhost:8000        (or http://chromadb:8000 in Docker)
CHROMA_COLLECTION=rag_documents
MIN_RELEVANT_CHUNKS=2
MAX_RETRIEVE_RETRIES=2
```

---

## Iterations

### ✅ Iteration 0: Analysis and Planning
Status: **DONE**
- Project was empty, `src/index.ts` contained a stub
- `sample_docs/` contains demo documents (fantasy game)
- This plan was created

---

### ✅ Iteration 1: Scaffolding + MCP skeleton

**Goal:** MCP server starts, 4 tools visible in MCP Inspector, return stubs.

**Status:** DONE

**What was done:**
- `package.json` updated: scripts `build/start/dev/test`, dependencies installed
- `tsconfig.json`: target ES2022, module commonjs, strict
- `src/config.ts` — config from env (Ollama URL/model, Chroma URL, RAG params)
- `src/server.ts` — McpServer with 4 tools via `registerTool` (v2 API), detailed English descriptions
- `src/index.ts` — started via StdioServerTransport (no console.log to stdout)
- `src/tools/index-folder.ts` — stub
- `src/tools/ask-question.ts` — stub
- `src/tools/find-relevant.ts` — stub
- `src/tools/index-status.ts` — stub

**Installed dependencies:**
```
@modelcontextprotocol/sdk@^1.29.0  zod@^4.4.3
tsx@^4.22.4  vitest@^4.1.9  @types/node@^26.0.0  typescript@^5.5.3
@modelcontextprotocol/inspector@^0.22.0
```

**Key insights:**
- MCP SDK v2: use `server.registerTool(name, { description, inputSchema: z.object({...}) }, callback)`. The `server.tool()` method is deprecated and shows a warning in Inspector.
- stdio transport: stdout is strictly for JSON-RPC. Any `console.log` to stdout breaks the protocol. Use only `console.error` for debug (writes to stderr, visible in Inspector).
- MCP Inspector v0.22.0: stores connection settings in browser localStorage. On issues — clear localStorage / open in incognito. Launch: `npm run dev` → open URL from output in browser → Transport=STDIO, Command=tsx, Arguments=src/index.ts.
- Server name `rag-knowledge-base` (not `corrective-rag-mcp`) — describes what it does, not how it's implemented.
- Tool descriptions in English — Copilot/Claude agents work better with English.

**Verified:** `npm run build` — clean build. MCP Inspector: all 4 tools visible, `index_status` calls successfully.

---

### ✅ Iteration 2: Document Indexer

**Goal:** `index_folder` and `index_status` fully working.

**Status:** DONE

**What was done:**
- `src/indexer/loaders.ts` — recursive folder traversal, file reading by extension (.md/.txt/.py/.js/.ts/.json/.yaml)
- `src/indexer/chunker.ts` — `RecursiveCharacterTextSplitter` with `fromLanguage` for markdown/js/python; `.ts` → `'js'` (TypeScript not in supported list, JS splitters are compatible)
- `src/indexer/indexer.ts` — coordinates load→chunk→embed→store; in-memory status; `indexedChunks[]` for BM25 in Iteration 3
- `src/retriever/vector.ts` — ChromaDB client + `OllamaEmbeddings`; batching at 50 chunks; `resetCollection()` on re-indexing
- Updated `src/tools/index-folder.ts`
- Updated `src/tools/index-status.ts`

**Installed dependencies:**
```
@langchain/core @langchain/textsplitters @langchain/ollama chromadb
```

**Key insights:**
- `@langchain/textsplitters` v1.0.1 does not support `'ts'` as a language in `fromLanguage()`. Fix: `.ts` files are chunked as `'js'` — splitters are compatible, non-critical for our goals.
- `index_folder` requires running services: ChromaDB (`http://localhost:8000`) and Ollama (`http://localhost:11434`) with the embedding model.
- `indexedChunks` is exported from `indexer.ts` as an in-memory array — BM25Retriever in Iteration 3 will use it directly.
- Russian-language documents: splitter and embeddings work correctly. BM25 in Iteration 3 needs attention — without stemming/lemmatization, quality for Russian will be lower (tokens "дракон"/"дракона" are different).
- `@langchain/community` (needed for BM25) — intentionally not installed, install in Iteration 3.

**Verified:** `npm run build` — clean build. Functional check requires running ChromaDB and Ollama.

---

### ✅ Iteration 2.5: Biome (formatting + linting)

**Goal:** Configure formatting and linting, bring all existing code into compliance.

**Status:** DONE

**What was done:**
- Installed `@biomejs/biome` v2.5.1
- `biome.json`: spaces/2, lineWidth 100, single quotes, semicolons, trailingCommas, organizeImports
- Scripts in `package.json`: `check`, `lint`, `format`
- All code in `src/` brought into compliance: `biome check --write --unsafe src` — 0 issues
- `npm run build` — clean

**Important:** starting from Iteration 3, all new code must immediately follow these rules. Node.js built-ins must be imported with `node:` prefix (`node:fs`, `node:path`).

---

### ✅ Iteration 2.7: Indexing Progress + Performance Measurement

**Goal:** Confirm everything works live, measure embedding speed, make architectural decisions (Docker vs native Ollama, model choice).

**Status:** DONE

**What was done:**

- `src/progress.ts` — `ProgressTracker` class, one instance per tool call, lifecycle matches the request
  - `measureBatch(fn, { totalBatches })` — HOF: wraps `fn`, measures time, logs batch + MCP notification
  - `onDone(totalChunks)` — summary line with avg tok/s
  - `onError(err)` — error log with completed batch count
  - All internal types (`_BatchProgress`, `_RawBatchMeta`) and private fields are hidden — only 3 public methods exposed
- `src/retriever/vector.ts` — `addChunks(chunks, tracker?)`:
  ```typescript
  const embedFn = emb.embedDocuments.bind(emb);
  const embed = tracker?.measureBatch(embedFn, { totalBatches }) ?? embedFn;
  // loop body is unaware of tracker
  ```
- `src/indexer/indexer.ts` — accepts `tracker?: ProgressTracker`, passes to `addChunks`, calls `onDone`/`onError`
- `src/tools/index-folder.ts` — accepts and passes `tracker`
- `src/server.ts` — `new ProgressTracker(ctx)` created per `index_folder` call

**Output format:**
```
[indexer] batch 2/10 | 50 chunks | 1234ms | ~6500 tok/s   ← stderr + MCP notify (one message)
[indexer] done: 213 chunks, 4.1s total, avg ~6800 tok/s
[indexer] failed after 2/10 batches: connect ECONNREFUSED  ← on error
```

**Architectural decisions:**
- `ProgressTracker` — separate module, not tied to indexer domain. Later moved to `src/progress/tracker.ts` (test: `src/progress/__tests__/tracker.test.ts`).
- Lifecycle: new instance per tool call → data doesn't leak between calls, no `reset()` needed
- In Iteration 4 (`ask_question`), add `onRagStep()` to the same class

**Live testing (DONE):**

`npm run test:index` — script `scripts/test-indexer.ts`, checks service availability and runs indexing with `ProgressTracker`.

Results on MacBook M1 Pro, model `nomic-embed-text` (137M, F16), 754 chunks / 24 files:

| Environment | Cold start (batch 1) | Stable batch | avg tok/s | Total |
|---|---|---|---|---|
| Ollama in Docker | 43 199ms | 12–31s | ~384 tok/s | 340s (5.7 min) |
| Native Ollama | 3 307ms | 1–1.5s | ~6 297 tok/s | 20.7s |

**Difference: native is ~16× faster.**

**Why Docker is slow on Mac:** Docker runs through a Linux VM without Metal/Neural Engine access — CPU only. On Linux/Windows with NVIDIA GPU via `--gpus all`, Docker speed is close to native.

**Decision:** on Mac, native Ollama is required. On Linux/Windows with GPU — Docker works fine.

---

### ✅ Iteration 3: Hybrid Search (BM25 + Vector + RRF)

**Goal:** `find_relevant_docs` works (BM25 + vector + RRF).

**Status:** DONE

**What was done:**
- `src/retriever/bm25.ts` — `BM25Index` class based on MiniSearch (BM25+, Unicode tokenizer `[\p{L}\p{N}]+`, params k=1.5/b=0.75/d=0.5). Methods: `update(chunks)`, `search(query, topK)`, `reset()`. Singleton `bm25`. Replaced a custom implementation with broken Cyrillic tokenization.
- `src/retriever/hybrid.ts` — `hybridSearch(query, topK)` runs BM25 and vector in parallel via `Promise.all`, merges via private helper `_rrfFusion()` (RRF_K=60, `fetchK = topK * 2`).
- `src/tools/find-relevant.ts` — implemented: calls `hybridSearch`, returns `{ chunks: [{content, source, score, rank}], total }`.
- `vitest.config.ts` — added to exclude `dist/` from tests (was a bug before this iteration).
- New tests: `src/retriever/__tests__/bm25.test.ts` (9 tests, including Cyrillic).

**Key insights:**
- `@langchain/community` for BM25 was not needed — MiniSearch is simpler, better testable, supports Unicode.
- `_rrfFusion` — private helper in `hybrid.ts` (convention: `// HELPERS` + `_` prefix), not exported and not tested separately.
- `hybridSearch` uses `fetchK = topK * 2` for both sources before merging — so RRF can consider more candidates.
- `find_relevant_docs` requires running ChromaDB and Ollama (via `hybridSearch` → `queryChunks`). BM25 part works without them.

**Total tests:** 37 (28 previous + 9 new), `npx vitest run` — all green.

**Verified:**
- `find_relevant_docs("dragon fire abilities", 5)` — returns relevant chunks in English.
- `find_relevant_docs("дракон", 5)` — returns relevant chunks in Russian; chunks with exact BM25 match get score ~0.033 (double RRF boost), others ~0.016 (vector only).

---

### ❌ Iteration 3.5: Short Chunk Filtering — CANCELLED

**Status:** WON'T DO

**Problem was:** Indexing `sample_docs` puts markdown splitter artifacts into the index (`"---"`, `"## Part IV: Technology"`).

**Why not doing it:**
- Length threshold (e.g. 50 chars) — magic number without justification.
- Too low: garbage stays; too high: cuts legitimate short chunks (single-line configs, YAML values, short headings with content).
- Finding the right threshold requires measurement on real data.
- `gradeChunks` already filters garbage semantically — more reliable than a length filter.

---

### ✅ Iteration 4: LangGraph Corrective RAG

**Goal:** `ask_question` works with the full graph.

**Status:** DONE

**What was done:**
- `src/rag/state.ts` — `Annotation.Root` with fields: query, rewrittenQuery, chunks, relevantChunks, answer, retryCount, sources
- `src/rag/nodes.ts` — `createNodes(llm: ChatOllama)` factory; nodes: rewriteQuery, retrieve, gradeChunks (Promise.all parallel), generateAnswer (fallback to all chunks), broadenQuery
- `src/rag/graph.ts` — `StateGraph` with conditional transitions via `shouldContinue`; singleton `compiledGraph`; `createGraph(llm?)` for tests
- `src/tools/ask-question.ts` — calls `compiledGraph.invoke({ query })`, returns `{ answer, sources, chunks_used, retries }`
- Tests: `src/rag/__tests__/nodes.test.ts` (7 tests), `src/rag/__tests__/graph.test.ts` (4 tests) — +11 total, now 48

**Key insights:**
- Prompts in English — llama3.1:8b reliably follows EN instructions; 3B models (qwen2.5:3b, phi3) failed at gradeChunks even after prompt tuning
- `gradeChunks` uses `Promise.all` — parallel LLM calls, latency equals a single call
- `shouldContinue` is exported (not a `_`-helper) — needed for unit-testing routing
- `createGraph(llm?, tracker?)` — singleton removed, graph created per-call (needed for injecting tracker into nodes)
- `gradeChunks` parses response via `.startsWith('yes')` — reliable for local LLM

---

### ✅ Iteration 5: Tests (unit, pure modules)

**Goal:** Cover pure modules with no external dependencies with tests.

**Status:** DONE (unit tests) / integration and e2e — after Iteration 4

**What was done:**

Structure: tests live in `__tests__/` next to their module (Jest/Vitest community convention).

- `src/indexer/__tests__/loaders.test.ts` — 11 tests:
  - Validation: non-existent folder, file instead of folder
  - Main cases: empty folder, reading supported extensions, skipping unsupported, metadata, recursion
  - Edge cases: files without extension (`README`), hidden files (`.gitignore`), unreadable files

- `src/indexer/__tests__/chunker.test.ts` — 7 tests:
  - Main cases: non-empty content, empty content, metadata, sequential indices, non-empty chunks
  - Edge cases: whitespace-only content → empty array; very long word without spaces → no crash

- `src/__tests__/progress.test.ts` — 10 tests:
  - `measureBatch`: result, argument passing, batch counter, exception propagation, empty array without division by zero
  - `onDone`: chunk counter, avg 0 tok/s without batches
  - `onError`: message, non-Error values, batch counter, no counter without batches

**Total:** 28 tests, 3 files, `npx vitest run` — all green.

---

### ✅ Iteration 5.5: Post-baseline Improvements

**Status:** DONE

**What was done:**

- **ChromaDB 1.0.0** — two breaking changes in `src/retriever/vector.ts`: `path` → `host`/`port`/`ssl`; `embeddingFunction: null`. Details — [`docs/report/chromadb-1.0.0.md`](report/chromadb-1.0.0.md)
- **bge-m3** — switched embedding model from `nomic-embed-text` (768d) to `bge-m3` (1024d, 100+ languages). Re-indexing required on model change. Details — [`docs/report/model-selection.md`](report/model-selection.md)
- **llama3.1:8b** — `qwen2.5:3b` and `phi3` failed at `gradeChunks` even after prompt tuning; switched to remote PC with RTX 3070 Ti. Details — [`docs/report/model-selection.md`](report/model-selection.md)
- **Ollama params in env** — `OLLAMA_TEMPERATURE=0`, `OLLAMA_NUM_CTX=8192`, `OLLAMA_NUM_PREDICT=1024`
- **Multilingual prompts** — `src/rag/prompts.ts`: query → EN for search, answer in user's language. Details — [`docs/report/multilingual-rag.md`](report/multilingual-rag.md)
- **Progress for ask_question** — `ProgressTracker.wrapLlmCall` + `notifyRagStep`; `createGraph(llm?, tracker?)` per-call (singleton removed). All 5 nodes send MCP progress notifications with timing/tok/s
- **Tool descriptions** — explicit imperatives (`Call this FIRST`, `ALWAYS use`, `you MUST`). Details — [`docs/report/multilingual-rag.md`](report/multilingual-rag.md)
- **domain_summary** — was added (`src/indexer/summarizer.ts`), then reverted: the agent doesn't use it for auto-launching RAG, so the cost (LLM call on every indexing) isn't justified

**Total tests:** 55 (6 files)

---

### 🔲 Iteration 6: Docker + CI + Documentation

**Goal:** `docker compose up` starts everything with one command.

**Status:** NOT STARTED

**Files to create:**
- `Dockerfile`
- `docker-compose.yml` — services: app, chromadb, ollama
- `.github/workflows/ci.yml` — lint + tests
- `mcp-config-example.json` — VSCode Copilot / Claude Desktop MCP connection config

**Already exist (update if needed):**
- `README.md`, `ARCHITECTURE.md` — main documentation
- `.env.example` — already up to date
- `REPORT.md` — generate from `docs/PLAN.md` + `docs/report/` as final artifact

---

## Implementation Notes

### Why ChromaDB as a separate service (not in-process)
In Python, ChromaDB can run embedded. In Node.js, only HTTP client. For Docker deployment this is clean — ChromaDB as a separate container.

### `ask_question` response format
```json
{
  "answer": "Dragons can use ...",
  "sources": ["sample_docs/docs/abilities-reference.md", "..."],
  "chunks_used": 3,
  "retries": 0
}
```

### `find_relevant_docs` response format
```json
{
  "chunks": [
    { "content": "...", "source": "file.md", "score": 0.87, "rank": 1 }
  ],
  "total": 5
}
```

# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm run dev          # Run MCP server in MCP Inspector (requires .env file)
npm run build        # Compile TypeScript → dist/
npm run start        # Run compiled server (requires .env file)
npm run test         # Run all tests (vitest watch mode)
npx vitest run       # Run all tests once
npx vitest run src/indexer/__tests__/chunker.test.ts  # Run a single test file
npm run check        # Biome lint + format (writes fixes)
npm run lint         # Biome lint only
npm run format       # Biome format only
npm run test:index   # Live indexing test against real Ollama + ChromaDB
```

## Documentation maintenance

**You MUST update documentation before stopping work on any task.** Outdated docs are worse than no docs — they mislead future agents and developers.

**Ownership rule:** each piece of information lives in exactly one file. All other files link to it. Never duplicate content — add a link with a description instead.

| What changed | What to update |
|---|---|
| Added or modified a module | Module table in `CLAUDE.md` + diagram in `ARCHITECTURE.md` if the flow changed |
| Completed an iteration | `docs/PLAN.md` — mark ✅, fill "Key insights", describe next iteration |
| Made a non-obvious technical decision | `docs/report/<topic>.md` (create if needed) + link from `docs/PLAN.md` |
| Changed env vars or config | `README.md` config table only (single source of truth for config) |
| Added or changed tests | Run `npx vitest run`, update test count in `docs/PLAN.md` iteration summary |
| Changed system architecture / data flow | `ARCHITECTURE.md` diagrams — do NOT add diagrams or flow descriptions to README or CLAUDE.md |
| Changed requirements or quick start steps | `README.md` only — do NOT duplicate in CLAUDE.md or PLAN.md |
| Feature reverted or cancelled | Mark in `docs/PLAN.md` as CANCELLED + update any `docs/report/` file that describes it as active |

## Architecture

This is a **Node.js/TypeScript MCP server** implementing a Corrective RAG pipeline. It exposes 4 tools to MCP clients (Claude, Copilot, etc.) via stdio transport.

For system diagrams (request flow, RAG graph, hybrid search, indexing pipeline, state schema) — see [ARCHITECTURE.md](ARCHITECTURE.md).

### Module responsibilities

| Module | Role |
|--------|------|
| `src/server.ts` | Registers all 4 MCP tools with descriptions + Zod input schemas |
| `src/config.ts` | Parses all config from env vars via Zod; single `config` export |
| `src/tools/` | Thin handlers — call domain modules, format MCP response |
| `src/indexer/indexer.ts` | Coordinates load→chunk→embed→store; holds in-memory state |
| `src/indexer/loaders.ts` | Recursive folder scan, reads supported file extensions |
| `src/indexer/chunker.ts` | `RecursiveCharacterTextSplitter` with language-aware splitting |
| `src/retriever/vector.ts` | ChromaDB client + OllamaEmbeddings; singleton instances, batched at 50 |
| `src/retriever/bm25.ts` | `BM25Index` class (MiniSearch, BM25+ k=1.5/b=0.75, Unicode tokenizer); singleton `bm25` |
| `src/retriever/hybrid.ts` | `hybridSearch()` — BM25 + vector in parallel, merged via private `_rrfFusion()` (RRF_K=60) |
| `src/rag/state.ts` | `Annotation.Root` — LangGraph state with 7 fields |
| `src/rag/nodes.ts` | `createNodes(llm, tracker?)` factory — 5 RAG nodes (rewriteQuery, retrieve, gradeChunks, generateAnswer, broadenQuery); sends MCP progress notifications |
| `src/rag/graph.ts` | `StateGraph` assembly; `shouldContinue` router; `createGraph(llm?, tracker?)` per-call |
| `src/rag/prompts.ts` | All LLM prompts: rewriteQuery, gradeChunk, generateAnswer, broadenQuery |
| `src/progress/tracker.ts` | `ProgressTracker` — measures embedding batches + RAG steps; sends MCP progress notifications |

See `docs/PLAN.md` for iteration history and current state. `ARCHITECTURE.md` contains Mermaid diagrams (humans/GitHub). Decision rationale lives in `docs/report/`.

### Code conventions

- **stdout is sacred** — MCP uses stdio transport. Never `console.log` in production code; use `console.error` for debug output (goes to stderr, visible in MCP Inspector).
- **Node.js built-ins** use `node:` prefix (`node:fs`, `node:path`).
- **Private helpers** go under a `// HELPERS` comment with `_` prefix (e.g. `_getClient()`).
- **Biome** enforces style: 2-space indent, single quotes, semicolons, trailing commas, line width 100. Run `npm run check` before committing.
- **`ProgressTracker`** — create one instance per tool call in `server.ts`, pass it down the call chain. Per-call lifecycle means no reset needed.
- **MCP SDK**: use `server.registerTool()` (v2 API). The older `server.tool()` is deprecated and triggers warnings in MCP Inspector.

### RAG nodes design

- **`createNodes(llm: ChatOllama, tracker?)`** — factory, injects LLM and optional tracker; enables unit testing with fake LLM
- **`gradeChunks`** — all LLM calls via `Promise.all` (parallel, latency = single call)
- **`shouldContinue`** — exported (not a `_`-helper) so it can be unit-tested directly
- **`createGraph(llm?, tracker?)`** — creates graph per call (no singleton); tracker is injected for MCP progress notifications
- Prompts in **English** — llama3.1:8b follows EN instructions reliably; understands Russian content and responds in the user's query language

### Tests

Tests live in `__tests__/` subdirectories next to their modules (Vitest convention). Pure modules only — no external dependencies. Run `npx vitest run` to see current results.

## Navigation

| Need | Read |
|------|------|
| Requirements (Node.js, Ollama, ChromaDB), quick start, config table, MCP connection | `README.md` |
| Full project state, iteration history, architectural decisions | `docs/PLAN.md` |
| ChromaDB 1.0.0 breaking changes | `docs/report/chromadb-1.0.0.md` |
| LLM / embedding model selection rationale | `docs/report/model-selection.md` |
| Multilingual prompts, tool description conventions | `docs/report/multilingual-rag.md` |
| Visual architecture diagrams | `ARCHITECTURE.md` |
| Original assignment requirements | `docs/TASK.md` |


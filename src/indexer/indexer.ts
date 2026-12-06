import type { ProgressTracker } from '../progress/tracker.js';
import { bm25 } from '../retriever/bm25.js';
import {
  addChunks,
  getAllChunks,
  getCollectionStats,
  resetCollection,
  setCollectionMetadata,
} from '../retriever/vector.js';
import { type Chunk, chunkDocument } from './chunker.js';
import { loadFilesFromFolder } from './loaders.js';

export type IndexStatus = 'empty' | 'indexing' | 'ready' | 'error';

export interface IndexerState {
  status: IndexStatus;
  indexedFiles: number;
  indexedChunks: number;
  lastIndexedAt: string | null;
  folderPath: string | null;
  globPattern: string | null;
  error?: string;
}

const state: IndexerState = {
  status: 'empty',
  indexedFiles: 0,
  indexedChunks: 0,
  lastIndexedAt: null,
  folderPath: null,
  globPattern: null,
};

const RESTORE_ATTEMPTS = 5;
const RESTORE_RETRY_DELAY_MS = 500;

export async function indexFolder(
  folderPath: string,
  tracker?: ProgressTracker,
  globPattern = '**/*',
): Promise<IndexerState> {
  state.status = 'indexing';
  state.error = undefined;

  let storeTouched = false;

  try {
    const docs = loadFilesFromFolder(folderPath, globPattern);
    if (docs.length === 0) {
      throw new Error(`No supported files found in "${folderPath}" matching "${globPattern}"`);
    }

    const allChunks: Chunk[] = [];
    for (const doc of docs) {
      const chunks = await chunkDocument(doc);
      allChunks.push(...chunks);
    }

    await resetCollection();
    storeTouched = true;
    await addChunks(allChunks, tracker);
    bm25.update(allChunks);
    tracker?.onDone(allChunks.length);

    state.indexedFiles = docs.length;
    state.indexedChunks = allChunks.length;
    state.lastIndexedAt = new Date().toISOString();
    state.folderPath = folderPath;
    state.globPattern = globPattern;
    state.status = 'ready';

    await _persistIndexMetadata();
  } catch (err) {
    tracker?.onError(err);
    state.status = 'error';
    state.error = err instanceof Error ? err.message : String(err);
    // Only drop the in-memory index if the persistent store was already reset;
    // a bad path or glob must not destroy a previously indexed knowledge base.
    if (storeTouched) {
      state.indexedFiles = 0;
      state.indexedChunks = 0;
      bm25.reset();
    }
  }

  return { ...state };
}

/**
 * Rebuilds the in-memory BM25 index and status from ChromaDB after a restart.
 * ChromaDB is the single source of truth: without this, a restarted server
 * reports an empty index while the vectors are still on disk.
 *
 * Retries briefly because the app process can start before ChromaDB accepts
 * connections, for example with `docker compose run --no-deps`.
 */
export async function restoreIndex(): Promise<void> {
  for (let attempt = 1; attempt <= RESTORE_ATTEMPTS; attempt++) {
    try {
      await _restoreIndexOnce();
      return;
    } catch (err) {
      const message = _errorMessage(err);

      if (attempt === RESTORE_ATTEMPTS) {
        console.error(`[indexer] restore skipped after ${attempt} attempts: ${message}`);
        return;
      }

      console.error(
        `[indexer] restore attempt ${attempt}/${RESTORE_ATTEMPTS} failed: ${message}; retrying in ${RESTORE_RETRY_DELAY_MS} ms`,
      );
      await _sleep(RESTORE_RETRY_DELAY_MS);
    }
  }
}

export function getStatus(): IndexerState {
  return { ...state };
}

// HELPERS

async function _restoreIndexOnce(): Promise<void> {
  const stats = await getCollectionStats();
  if (stats.count === 0) return;

  const chunks = await getAllChunks();
  if (chunks.length === 0) return;

  bm25.update(chunks);
  state.indexedChunks = chunks.length;
  state.indexedFiles = new Set(chunks.map((c) => c.metadata.source)).size;
  state.lastIndexedAt = (stats.metadata.last_indexed_at as string | undefined) ?? null;
  state.folderPath = (stats.metadata.folder as string | undefined) ?? null;
  state.globPattern = (stats.metadata.glob_pattern as string | undefined) ?? null;
  state.status = 'ready';

  console.error(`[indexer] restored ${chunks.length} chunks from ChromaDB`);
}

function _sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function _errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

async function _persistIndexMetadata(): Promise<void> {
  try {
    await setCollectionMetadata({
      folder: state.folderPath ?? '',
      glob_pattern: state.globPattern ?? '**/*',
      last_indexed_at: state.lastIndexedAt ?? '',
      indexed_files: state.indexedFiles,
      indexed_chunks: state.indexedChunks,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[indexer] failed to persist metadata: ${message}`);
  }
}

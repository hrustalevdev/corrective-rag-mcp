import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../retriever/vector.js', () => ({
  resetCollection: vi.fn(async () => {}),
  addChunks: vi.fn(async () => {}),
  getAllChunks: vi.fn(async () => []),
  getCollectionStats: vi.fn(async () => ({ count: 0, metadata: {} })),
  setCollectionMetadata: vi.fn(async () => {}),
}));

import { bm25 } from '../../retriever/bm25.js';
import {
  addChunks,
  getAllChunks,
  getCollectionStats,
  resetCollection,
} from '../../retriever/vector.js';
import { getStatus, indexFolder, restoreIndex } from '../indexer.js';

const _tmpDir = () => mkdtempSync(join(tmpdir(), 'rag-indexer-test-'));

describe('indexFolder', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('reports an error for a missing folder without touching the store', async () => {
    const result = await indexFolder('/nonexistent/abc123xyz');

    expect(result.status).toBe('error');
    expect(result.error).toContain('Folder not found');
    expect(resetCollection).not.toHaveBeenCalled();
    expect(addChunks).not.toHaveBeenCalled();
  });

  it('reports an error when the glob matches no supported files', async () => {
    const dir = _tmpDir();
    writeFileSync(join(dir, 'notes.txt'), 'plain text');

    const result = await indexFolder(dir, undefined, '**/*.md');

    expect(result.status).toBe('error');
    expect(result.error).toContain('No supported files found');
    expect(resetCollection).not.toHaveBeenCalled();
  });

  it('indexes matching files and stores metadata', async () => {
    const dir = _tmpDir();
    writeFileSync(join(dir, 'doc.md'), '# Dragon lore\n\nDragons breathe fire.');

    const result = await indexFolder(dir);

    expect(result.status).toBe('ready');
    expect(result.indexedFiles).toBe(1);
    expect(result.indexedChunks).toBeGreaterThan(0);
    expect(result.globPattern).toBe('**/*');
    expect(resetCollection).toHaveBeenCalledOnce();
    expect(addChunks).toHaveBeenCalledOnce();
  });
});

describe('restoreIndex', () => {
  beforeEach(() => {
    vi.mocked(getCollectionStats).mockReset();
    vi.mocked(getAllChunks).mockReset();
    vi.mocked(getCollectionStats).mockResolvedValue({ count: 0, metadata: {} });
    vi.mocked(getAllChunks).mockResolvedValue([]);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('rebuilds BM25 and status from ChromaDB', async () => {
    vi.mocked(getCollectionStats).mockResolvedValue({
      count: 2,
      metadata: {
        folder: '/docs',
        glob_pattern: '**/*.md',
        last_indexed_at: '2026-01-01T00:00:00.000Z',
      },
    });
    vi.mocked(getAllChunks).mockResolvedValue([
      {
        content: 'Dragons breathe fire.',
        metadata: { source: '/docs/a.md', extension: '.md', chunkIndex: 0 },
      },
      {
        content: 'Wardens use kinetic pulses.',
        metadata: { source: '/docs/b.md', extension: '.md', chunkIndex: 0 },
      },
    ]);

    await restoreIndex();
    const status = getStatus();

    expect(status.status).toBe('ready');
    expect(status.indexedChunks).toBe(2);
    expect(status.indexedFiles).toBe(2);
    expect(status.folderPath).toBe('/docs');
    expect(status.lastIndexedAt).toBe('2026-01-01T00:00:00.000Z');
    expect(bm25.search('dragons', 5)[0].content).toBe('Dragons breathe fire.');
  });

  it('retries restore when ChromaDB is not ready yet', async () => {
    vi.useFakeTimers();
    vi.mocked(getCollectionStats)
      .mockRejectedValueOnce(new Error('ECONNREFUSED'))
      .mockResolvedValue({ count: 1, metadata: { folder: '/docs' } });
    vi.mocked(getAllChunks).mockResolvedValue([
      {
        content: 'Wardens use kinetic pulses.',
        metadata: { source: '/docs/b.md', extension: '.md', chunkIndex: 0 },
      },
    ]);

    const restore = restoreIndex();
    await vi.runAllTimersAsync();
    await restore;

    expect(getCollectionStats).toHaveBeenCalledTimes(2);
    expect(getStatus().status).toBe('ready');
    expect(getStatus().indexedChunks).toBe(1);
  });

  it('keeps the server startable when ChromaDB stays unavailable', async () => {
    vi.useFakeTimers();
    vi.mocked(getCollectionStats).mockRejectedValue(new Error('ECONNREFUSED'));

    const restore = restoreIndex();
    await vi.runAllTimersAsync();
    await expect(restore).resolves.toBeUndefined();

    expect(getCollectionStats).toHaveBeenCalledTimes(5);
  });
});

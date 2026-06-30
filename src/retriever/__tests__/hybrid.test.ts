import { describe, expect, it, vi } from 'vitest';

vi.mock('../vector.js', () => ({ queryChunks: vi.fn() }));
vi.mock('../../indexer/indexer.js', () => ({ indexedChunks: [] }));

import type { BM25Result } from '../bm25.js';
import { rrfFusion } from '../hybrid.js';
import type { VectorResult } from '../vector.js';

const _bm25 = (content: string): BM25Result => ({
  content,
  metadata: { source: 'test.md', extension: '.md', chunkIndex: 0 },
  score: 1,
});

const _vector = (content: string): VectorResult => ({
  content,
  metadata: { source: 'test.md', extension: '.md', chunkIndex: 0 },
  distance: 0.1,
});

describe('rrfFusion', () => {
  it('returns empty array for empty inputs', () => {
    expect(rrfFusion([], [], 5)).toEqual([]);
  });

  it('returns items from BM25-only list', () => {
    const results = rrfFusion([_bm25('dragon fire')], [], 5);
    expect(results).toHaveLength(1);
    expect(results[0].content).toBe('dragon fire');
  });

  it('returns items from vector-only list', () => {
    const results = rrfFusion([], [_vector('dragon fire')], 5);
    expect(results).toHaveLength(1);
    expect(results[0].content).toBe('dragon fire');
  });

  it('gives higher score to item appearing in both lists', () => {
    const shared = 'dragons breathe fire';
    const onlyBm25 = 'only in bm25';
    const results = rrfFusion([_bm25(shared), _bm25(onlyBm25)], [_vector(shared)], 5);
    const sharedScore = results.find((r) => r.content === shared)!.score;
    const uniqueScore = results.find((r) => r.content === onlyBm25)!.score;
    expect(sharedScore).toBeGreaterThan(uniqueScore);
  });

  it('respects topK limit', () => {
    const bm25Results = Array.from({ length: 5 }, (_, i) => _bm25(`doc ${i}`));
    expect(rrfFusion(bm25Results, [], 3)).toHaveLength(3);
  });

  it('assigns rank starting from 1', () => {
    const results = rrfFusion([_bm25('a'), _bm25('b')], [], 5);
    expect(results[0].rank).toBe(1);
    expect(results[1].rank).toBe(2);
  });

  it('deduplicates items appearing in both lists', () => {
    const content = 'shared chunk';
    const results = rrfFusion([_bm25(content)], [_vector(content)], 5);
    expect(results.filter((r) => r.content === content)).toHaveLength(1);
  });
});

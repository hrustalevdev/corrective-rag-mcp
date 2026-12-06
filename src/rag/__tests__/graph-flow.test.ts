import type { ChatOllama } from '@langchain/ollama';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { HybridResult } from '../../retriever/hybrid.js';

vi.mock('../../config.js', () => ({
  config: {
    rag: { minRelevantChunks: 2, maxRetrieveRetries: 2 },
    ollama: {
      model: 'test-model',
      baseUrl: 'http://localhost:11434',
      temperature: 0,
      numCtx: 8192,
      numPredict: 1024,
    },
    chroma: { url: 'http://localhost:8000', collection: 'test' },
  },
}));
vi.mock('../../retriever/hybrid.js', () => ({ hybridSearch: vi.fn() }));

import { hybridSearch } from '../../retriever/hybrid.js';
import { createGraph } from '../graph.js';

const _chunk = (content: string, source: string): HybridResult => ({
  content,
  metadata: { source, extension: '.md', chunkIndex: 0 },
  score: 0.5,
  rank: 1,
});

/**
 * Routes prompts by their fixed prefix and grades a chunk as yes only when
 * its content is in relevantContents. No network or real model is involved.
 */
function _mockLlm(relevantContents: Set<string>) {
  const invoke = vi.fn(async (prompt: string) => {
    if (prompt.includes('You are a retrieval filter')) {
      const document = prompt
        .slice(prompt.indexOf('Document:') + 'Document:'.length, prompt.indexOf('Answer YES'))
        .trim();
      return { content: relevantContents.has(document) ? 'yes' : 'no' };
    }
    if (prompt.includes('Create a broader version')) {
      return { content: 'broader query' };
    }
    if (prompt.includes('Answer the following question using ONLY')) {
      return { content: 'mock answer' };
    }
    return { content: 'rewritten query' };
  });

  return { llm: { invoke } as unknown as ChatOllama, invoke };
}

const _callsMatching = (invoke: ReturnType<typeof vi.fn>, marker: string) =>
  invoke.mock.calls.filter(([prompt]) => (prompt as string).includes(marker));

describe('compiled graph', () => {
  beforeEach(() => {
    vi.mocked(hybridSearch).mockReset();
  });

  it('answers without broadening when enough chunks are relevant', async () => {
    const { llm, invoke } = _mockLlm(new Set(['relevant one', 'relevant two']));
    vi.mocked(hybridSearch).mockResolvedValue([
      _chunk('relevant one', 'a.md'),
      _chunk('relevant two', 'b.md'),
    ]);

    const result = await createGraph(llm).invoke({ query: 'dragon abilities' });

    expect(hybridSearch).toHaveBeenCalledOnce();
    expect(result.retryCount).toBe(0);
    expect(result.relevantChunks).toHaveLength(2);
    expect(result.chunksUsed).toBe(2);
    expect(result.sources).toEqual(['a.md', 'b.md']);
    expect(result.answer).toBe('mock answer');
    expect(_callsMatching(invoke, 'Create a broader version')).toHaveLength(0);

    const generateCalls = _callsMatching(invoke, 'Answer the following question using ONLY');
    expect(generateCalls).toHaveLength(1);
    expect(generateCalls[0][0]).toContain('dragon abilities');
  });

  it('broadens once and succeeds on the next retrieval', async () => {
    const { llm, invoke } = _mockLlm(new Set(['relevant one', 'relevant two']));
    vi.mocked(hybridSearch)
      .mockResolvedValueOnce([_chunk('partially relevant', 'first.md')])
      .mockResolvedValueOnce([_chunk('relevant one', 'b.md'), _chunk('relevant two', 'c.md')]);

    const result = await createGraph(llm).invoke({ query: 'dragon abilities' });

    expect(hybridSearch).toHaveBeenCalledTimes(2);
    expect(_callsMatching(invoke, 'Create a broader version')).toHaveLength(1);
    expect(result.retryCount).toBe(1);
    expect(result.relevantChunks.map((chunk) => chunk.content)).toEqual([
      'relevant one',
      'relevant two',
    ]);
    // The first attempt's chunk must not leak into the final context.
    expect(result.sources).toEqual(['b.md', 'c.md']);
    expect(result.chunksUsed).toBe(2);
    expect(result.answer).toBe('mock answer');
  });

  it('stops after the retry limit and generates from the last retrieval', async () => {
    const { llm, invoke } = _mockLlm(new Set());
    vi.mocked(hybridSearch).mockResolvedValue([_chunk('unrelated', 'last.md')]);

    const result = await createGraph(llm).invoke({ query: 'dragon abilities' });

    expect(hybridSearch).toHaveBeenCalledTimes(3);
    expect(_callsMatching(invoke, 'Create a broader version')).toHaveLength(2);
    expect(result.retryCount).toBe(2);
    expect(result.relevantChunks).toHaveLength(0);
    expect(result.chunksUsed).toBe(1);
    expect(result.sources).toEqual(['last.md']);
    expect(result.answer).toBe('mock answer');
  });
});

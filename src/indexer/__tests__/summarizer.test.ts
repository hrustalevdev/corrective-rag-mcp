import type { ChatOllama } from '@langchain/ollama';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../config.js', () => ({
  config: {
    ollama: {
      baseUrl: 'http://localhost:11434',
      model: 'test-model',
      embeddingModel: 'test-embed',
      temperature: 0,
      numCtx: 8192,
      numPredict: 1024,
    },
  },
}));

import type { Chunk } from '../chunker.js';
import { generateDomainSummary } from '../summarizer.js';

const makeChunks = (n: number): Chunk[] =>
  Array.from({ length: n }, (_, i) => ({
    content: `chunk content number ${i}`,
    metadata: { source: 'file.md', extension: '.md', chunkIndex: i },
  }));

describe('generateDomainSummary', () => {
  it('returns trimmed LLM response', async () => {
    const fakeLlm = {
      invoke: vi.fn().mockResolvedValue({ content: '  A sci-fi game universe.  ' }),
    };
    const result = await generateDomainSummary(makeChunks(3), fakeLlm as unknown as ChatOllama);
    expect(result).toBe('A sci-fi game universe.');
  });

  it('samples at most 15 chunks when corpus is larger', async () => {
    const fakeLlm = { invoke: vi.fn().mockResolvedValue({ content: 'summary' }) };
    await generateDomainSummary(makeChunks(30), fakeLlm as unknown as ChatOllama);
    const prompt = fakeLlm.invoke.mock.calls[0][0] as string;
    const excerptCount = (prompt.match(/\[\d+\]/g) ?? []).length;
    expect(excerptCount).toBeLessThanOrEqual(15);
  });

  it('uses all chunks when corpus is smaller than sample size', async () => {
    const fakeLlm = { invoke: vi.fn().mockResolvedValue({ content: 'summary' }) };
    await generateDomainSummary(makeChunks(5), fakeLlm as unknown as ChatOllama);
    const prompt = fakeLlm.invoke.mock.calls[0][0] as string;
    const excerptCount = (prompt.match(/\[\d+\]/g) ?? []).length;
    expect(excerptCount).toBe(5);
  });

  it('returns empty string when LLM fails', async () => {
    const fakeLlm = { invoke: vi.fn().mockRejectedValue(new Error('LLM unavailable')) };
    const result = await generateDomainSummary(makeChunks(3), fakeLlm as unknown as ChatOllama);
    expect(result).toBe('');
  });

  it('returns empty string when chunks array is empty', async () => {
    const fakeLlm = { invoke: vi.fn() };
    const result = await generateDomainSummary([], fakeLlm as unknown as ChatOllama);
    expect(result).toBe('');
    expect(fakeLlm.invoke).not.toHaveBeenCalled();
  });
});

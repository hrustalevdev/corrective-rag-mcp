import { ChatOllama } from '@langchain/ollama';
import { config } from '../config.js';
import { prompts } from '../rag/prompts.js';
import type { Chunk } from './chunker.js';

const SUMMARY_SAMPLE_SIZE = 15;
const EXCERPT_MAX_CHARS = 300;

export async function generateDomainSummary(chunks: Chunk[], llm?: ChatOllama): Promise<string> {
  if (chunks.length === 0) return '';

  try {
    const model =
      llm ??
      new ChatOllama({
        baseUrl: config.ollama.baseUrl,
        model: config.ollama.model,
        temperature: config.ollama.temperature,
        numCtx: config.ollama.numCtx,
        numPredict: config.ollama.numPredict,
      });

    const sample = _sampleChunks(chunks, SUMMARY_SAMPLE_SIZE);
    const excerpts = sample.map((c) => c.content.slice(0, EXCERPT_MAX_CHARS));
    const result = await model.invoke(prompts.domainSummary(excerpts));
    return (result.content as string).trim();
  } catch (err) {
    console.error('[summarizer] failed to generate domain summary:', err);
    return '';
  }
}

// HELPERS

function _sampleChunks(chunks: Chunk[], n: number): Chunk[] {
  if (chunks.length <= n) return chunks;
  const indices = new Set<number>();
  while (indices.size < n) {
    indices.add(Math.floor(Math.random() * chunks.length));
  }
  return [...indices].map((i) => chunks[i]);
}

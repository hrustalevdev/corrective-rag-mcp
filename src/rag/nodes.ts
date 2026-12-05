import type { ChatOllama } from '@langchain/ollama';
import type { ProgressTracker } from '../progress/tracker.js';
import type { HybridResult } from '../retriever/hybrid.js';
import { hybridSearch } from '../retriever/hybrid.js';
import { prompts } from './prompts.js';
import type { RagStateType, RelevantChunk } from './state.js';

const RETRIEVE_TOP_K = 5;

export function createNodes(llm: ChatOllama, tracker?: ProgressTracker) {
  async function rewriteQuery(state: RagStateType): Promise<Partial<RagStateType>> {
    tracker?.notifyRagStep('Rewriting query...');
    const { result, durationMs, tokensPerSec } = await _callLlm(prompts.rewriteQuery(state.query));
    const rewrittenQuery = (result.content as string).trim();
    tracker?.notifyRagStep(
      `Query rewritten (${durationMs}ms, ~${tokensPerSec} tok/s): "${rewrittenQuery}"`,
    );
    return { rewrittenQuery };
  }

  async function retrieve(state: RagStateType): Promise<Partial<RagStateType>> {
    const attempt = state.retryCount + 1;
    tracker?.notifyRagStep(`Retrieving documents (attempt ${attempt})...`);
    const query = state.rewrittenQuery || state.query;
    const chunks = await hybridSearch(query, RETRIEVE_TOP_K);
    tracker?.notifyRagStep(`Found ${chunks.length} chunks`);
    return { chunks };
  }

  async function gradeChunks(state: RagStateType): Promise<Partial<RagStateType>> {
    const query = state.rewrittenQuery || state.query;
    tracker?.notifyRagStep(`Grading ${state.chunks.length} chunks...`);
    const grades = await Promise.all(
      state.chunks.map(async (chunk: HybridResult) => {
        const { result, tokensPerSec } = await _callLlm(prompts.gradeChunk(query, chunk.content));
        const answer = (result.content as string).trim().toLowerCase();
        const relevant = answer.startsWith('yes');
        console.error(`[gradeChunks] raw="${answer.slice(0, 80)}" relevant=${relevant}`);
        return { chunk, relevant, tokensPerSec };
      }),
    );
    const relevantChunks: RelevantChunk[] = grades
      .filter((g) => g.relevant)
      .map((g) => ({
        content: g.chunk.content,
        source: (g.chunk.metadata.source as string) ?? '',
      }));
    const avgTps =
      grades.length > 0
        ? Math.round(grades.reduce((sum, g) => sum + g.tokensPerSec, 0) / grades.length)
        : 0;
    tracker?.notifyRagStep(
      `Relevant: ${relevantChunks.length}/${grades.length} chunks (~${avgTps} tok/s avg)`,
    );
    return { relevantChunks };
  }

  async function generateAnswer(state: RagStateType): Promise<Partial<RagStateType>> {
    const chunksToUse: Array<{ content: string; source: string }> =
      state.relevantChunks.length > 0
        ? state.relevantChunks
        : state.chunks.map((c: HybridResult) => ({
            content: c.content,
            source: (c.metadata.source as string) ?? '',
          }));
    tracker?.notifyRagStep(`Generating answer from ${chunksToUse.length} chunks...`);
    const sources = [...new Set(chunksToUse.map((c) => c.source))];
    const context = chunksToUse.map((c) => `Source: ${c.source}\n${c.content}`).join('\n\n---\n\n');
    const { result, durationMs, tokensPerSec } = await _callLlm(
      prompts.generateAnswer(state.query, context),
    );
    tracker?.notifyRagStep(`Answer ready (${durationMs}ms, ~${tokensPerSec} tok/s)`);
    return { answer: (result.content as string).trim(), sources, chunksUsed: chunksToUse.length };
  }

  async function broadenQuery(state: RagStateType): Promise<Partial<RagStateType>> {
    const currentQuery = state.rewrittenQuery || state.query;
    tracker?.notifyRagStep(`Broadening query (retry ${state.retryCount + 1})...`);
    const { result, durationMs, tokensPerSec } = await _callLlm(prompts.broadenQuery(currentQuery));
    const rewrittenQuery = (result.content as string).trim();
    tracker?.notifyRagStep(
      `Query broadened (${durationMs}ms, ~${tokensPerSec} tok/s): "${rewrittenQuery}"`,
    );
    return { rewrittenQuery, retryCount: state.retryCount + 1 };
  }

  // HELPERS
  async function _callLlm(prompt: string) {
    if (!tracker) {
      const result = await llm.invoke(prompt);
      return { result, durationMs: 0, tokensPerSec: 0 };
    }
    return tracker.wrapLlmCall(() => llm.invoke(prompt));
  }

  return { rewriteQuery, retrieve, gradeChunks, generateAnswer, broadenQuery };
}

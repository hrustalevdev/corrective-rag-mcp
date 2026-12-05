import type { ProgressTracker } from '../progress/tracker.js';
import { createGraph } from '../rag/graph.js';

type ToolResult = { isError?: boolean; content: Array<{ type: 'text'; text: string }> };

export async function handleAskQuestion(
  question: string,
  tracker?: ProgressTracker,
): Promise<ToolResult> {
  try {
    const graph = createGraph(undefined, tracker);
    const result = await graph.invoke({ query: question });

    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            answer: result.answer,
            sources: result.sources,
            chunks_used: result.chunksUsed,
            retries: result.retryCount,
          }),
        },
      ],
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[ask_question] failed:', message);

    return {
      isError: true,
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            status: 'error',
            error: `Failed to answer the question: ${message}. Check that Ollama and ChromaDB are running and the folder is indexed.`,
          }),
        },
      ],
    };
  }
}

import type { ProgressTracker } from '../progress/tracker.js';
import { createGraph } from '../rag/graph.js';

export async function handleAskQuestion(
  question: string,
  tracker?: ProgressTracker,
): Promise<{ content: Array<{ type: 'text'; text: string }> }> {
  const graph = createGraph(undefined, tracker);
  const result = await graph.invoke({ query: question });

  return {
    content: [
      {
        type: 'text',
        text: JSON.stringify({
          answer: result.answer,
          sources: result.sources,
          chunks_used: result.relevantChunks.length,
          retries: result.retryCount,
        }),
      },
    ],
  };
}

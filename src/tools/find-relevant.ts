import { hybridSearch } from '../retriever/hybrid.js';

type ToolResult = { isError?: boolean; content: Array<{ type: 'text'; text: string }> };

export async function handleFindRelevantDocs(query: string, topK: number): Promise<ToolResult> {
  try {
    const chunks = await hybridSearch(query, topK);

    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            chunks: chunks.map((c) => ({
              content: c.content,
              source: c.metadata.source,
              score: Math.round(c.score * 1000) / 1000,
              rank: c.rank,
            })),
            total: chunks.length,
          }),
        },
      ],
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[find_relevant_docs] failed:', message);

    return {
      isError: true,
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            status: 'error',
            error: `Search failed: ${message}. Check that Ollama and ChromaDB are running.`,
          }),
        },
      ],
    };
  }
}

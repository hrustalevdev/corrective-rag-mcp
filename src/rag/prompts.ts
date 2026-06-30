export const prompts = {
  rewriteQuery: (query: string) =>
    `Rewrite the following user query to improve retrieval from a knowledge base.
Return ONLY the rewritten query, nothing else.
Original query: ${query}`,

  gradeChunk: (query: string, content: string) =>
    `You are a retrieval filter.

Question:
${query}

Document:
${content}

Answer YES if the document contains:
- the same entities,
- the same faction names,
- the same terminology,
- the same concepts,
- information from the same fictional world,
- or information that could help understand the question.

Answer NO only if the document is completely unrelated.

Output only:
yes
or
no`,

  generateAnswer: (query: string, context: string) =>
    `Answer the following question using ONLY the provided context chunks.
If the context does not contain sufficient information, say "I don't have enough information in the knowledge base to answer this question."

Question: ${query}

Context:
${context}`,

  broadenQuery: (query: string) =>
    `The following search query returned insufficient relevant results from a knowledge base.
Create a broader version using synonyms, related terms, or more general language.
Return ONLY the new query, nothing else.
Original query: ${query}`,
};

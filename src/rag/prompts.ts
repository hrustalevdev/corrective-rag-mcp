export const prompts = {
  rewriteQuery: (query: string) =>
    `Rewrite the following query into English to optimize retrieval from an English-language knowledge base.
Improve clarity, expand abbreviations, and use specific domain terms.
Return ONLY the rewritten query in English. Do not include any explanation, prefix, or quotes.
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

Reply with a single word: yes or no.`,

  generateAnswer: (originalQuery: string, context: string) =>
    `Answer the following question using ONLY the provided context chunks.
Respond in the same language as the question.
Do not invent information not present in the context.
When referencing specific information, mention the source filename.
If the context does not contain sufficient information, say so in the same language as the question.

Question: ${originalQuery}

Context:
${context}`,

  broadenQuery: (query: string) =>
    `The following search query returned insufficient relevant results from an English-language knowledge base.
Create a broader version in English using synonyms, related terms, or more general language.
Return ONLY the new query in English. Do not include any explanation, prefix, or quotes.
Original query: ${query}`,
};

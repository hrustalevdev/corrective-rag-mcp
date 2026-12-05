import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { restoreIndex } from './indexer/indexer.js';
import { createServer } from './server.js';

async function main() {
  // Rebuild the BM25 index from ChromaDB so a restarted server sees the
  // knowledge base that was indexed in a previous run.
  await restoreIndex();

  const server = createServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});

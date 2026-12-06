import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../indexer/indexer.js', () => ({
  indexFolder: vi.fn(async (folder: string, _tracker?: unknown, glob = '**/*') => ({
    status: 'ready',
    indexedFiles: 2,
    indexedChunks: 10,
    lastIndexedAt: '2026-01-01T00:00:00.000Z',
    folderPath: folder,
    globPattern: glob,
  })),
  getStatus: vi.fn(() => ({
    status: 'ready',
    indexedFiles: 2,
    indexedChunks: 10,
    lastIndexedAt: '2026-01-01T00:00:00.000Z',
    folderPath: 'sample_docs',
    globPattern: '**/*',
  })),
  restoreIndex: vi.fn(),
}));

vi.mock('../retriever/hybrid.js', () => ({
  hybridSearch: vi.fn(async () => [
    {
      content: 'Dragons breathe fire.',
      metadata: { source: 'abilities.md', extension: '.md', chunkIndex: 0 },
      score: 0.0328,
      rank: 1,
    },
  ]),
}));

vi.mock('../rag/graph.js', () => ({
  createGraph: vi.fn(() => ({
    invoke: async () => ({
      answer: 'Dragons breathe fire.',
      sources: ['abilities.md'],
      chunksUsed: 1,
      retryCount: 0,
    }),
  })),
}));

import { createGraph } from '../rag/graph.js';
import { hybridSearch } from '../retriever/hybrid.js';
import { createServer } from '../server.js';

type ToolCallResult = Awaited<ReturnType<Client['callTool']>>;

function _json(result: ToolCallResult): Record<string, unknown> {
  const [block] = result.content as Array<{ type: string; text: string }>;
  return JSON.parse(block.text);
}

async function _connect() {
  const server = createServer();
  const client = new Client({ name: 'e2e-test-client', version: '1.0.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

  return { server, client };
}

describe('MCP server (e2e over stdio-compatible transport)', () => {
  it('publishes all four tools with descriptions', async () => {
    const { server, client } = await _connect();

    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name).sort();

    expect(names).toEqual(['ask_question', 'find_relevant_docs', 'index_folder', 'index_status']);
    for (const tool of tools) {
      expect(tool.description?.length ?? 0).toBeGreaterThan(40);
    }

    await client.close();
    await server.close();
  });

  it('index_folder returns indexing statistics and accepts a glob', async () => {
    const { server, client } = await _connect();

    const result = _json(
      await client.callTool({
        name: 'index_folder',
        arguments: { folder_path: 'sample_docs', glob: '**/*.md' },
      }),
    );

    expect(result.status).toBe('success');
    expect(result.indexed_chunks).toBe(10);
    expect(result.glob).toBe('**/*.md');

    await client.close();
    await server.close();
  });

  it('index_status reports the current index', async () => {
    const { server, client } = await _connect();

    const result = _json(await client.callTool({ name: 'index_status', arguments: {} }));

    expect(result.status).toBe('ready');
    expect(result.indexed_chunks).toBe(10);
    expect(result.folder).toBe('sample_docs');

    await client.close();
    await server.close();
  });

  it('find_relevant_docs returns ranked chunks without an answer', async () => {
    const { server, client } = await _connect();

    const result = _json(
      await client.callTool({
        name: 'find_relevant_docs',
        arguments: { query: 'dragon fire', top_k: 5 },
      }),
    );

    expect(result.total).toBe(1);
    const chunks = result.chunks as Array<Record<string, unknown>>;
    expect(chunks[0].source).toBe('abilities.md');
    expect(result.answer).toBeUndefined();

    await client.close();
    await server.close();
  });

  it('ask_question returns an answer with sources and chunk count', async () => {
    const { server, client } = await _connect();

    const result = _json(
      await client.callTool({
        name: 'ask_question',
        arguments: { question: 'What do dragons breathe?' },
      }),
    );

    expect(result.answer).toBe('Dragons breathe fire.');
    expect(result.sources).toEqual(['abilities.md']);
    expect(result.chunks_used).toBe(1);
    expect(result.retries).toBe(0);

    await client.close();
    await server.close();
  });

  it('rejects invalid arguments before calling the tools', async () => {
    const { server, client } = await _connect();
    const _rejects = async (name: string, args: Record<string, unknown>) => {
      const result = await client.callTool({ name, arguments: args });
      expect(result.isError).toBe(true);
      expect(String((result.content as Array<{ text: string }>)[0].text)).toContain(
        'Invalid arguments',
      );
    };

    await _rejects('find_relevant_docs', { query: 'dragon', top_k: 0 });
    await _rejects('find_relevant_docs', { query: 'dragon', top_k: 21 });
    await _rejects('find_relevant_docs', { query: '', top_k: 5 });
    await _rejects('index_folder', { folder_path: '' });
    await _rejects('ask_question', { question: '' });

    await client.close();
    await server.close();
  });

  it('returns an error result when the search backend fails', async () => {
    vi.mocked(hybridSearch).mockRejectedValueOnce(new Error('fetch failed'));
    const { server, client } = await _connect();

    const result = _json(
      await client.callTool({
        name: 'find_relevant_docs',
        arguments: { query: 'dragon fire', top_k: 5 },
      }),
    );

    expect(result.status).toBe('error');
    expect(String(result.error)).toContain('Search failed');

    await client.close();
    await server.close();
  });

  it('returns an error result when answer generation fails', async () => {
    vi.mocked(createGraph).mockReturnValueOnce({
      invoke: async () => {
        throw new Error('fetch failed');
      },
    } as unknown as ReturnType<typeof createGraph>);
    const { server, client } = await _connect();

    const result = _json(
      await client.callTool({
        name: 'ask_question',
        arguments: { question: 'What do dragons breathe?' },
      }),
    );

    expect(result.status).toBe('error');
    expect(String(result.error)).toContain('Failed to answer the question');

    await client.close();
    await server.close();
  });
});

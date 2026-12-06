import { OllamaEmbeddings } from '@langchain/ollama';
import { ChromaClient, type Collection } from 'chromadb';
import { config } from '../config.js';
import type { Chunk } from '../indexer/chunker.js';
import type { ProgressTracker } from '../progress/tracker.js';

const BATCH_SIZE = 50;
// The LangChain caller retries 6 times by default (about 90 s against a dead
// server), which exceeds the 60 s MCP client timeout. Two retries keep
// transient failures covered while returning a tool error in seconds.
const EMBEDDING_MAX_RETRIES = 2;

let chromaClient: ChromaClient | null = null;
let activeCollection: Collection | null = null;
let embedder: OllamaEmbeddings | null = null;

export async function resetCollection(): Promise<void> {
  const client = _getClient();

  try {
    await client.deleteCollection({ name: config.chroma.collection });
  } catch {
    // collection may not exist yet
  }

  activeCollection = await client.createCollection({
    name: config.chroma.collection,
    embeddingFunction: null,
  });
}

export async function addChunks(chunks: Chunk[], tracker?: ProgressTracker): Promise<void> {
  const collection = await _getCollection();
  const emb = _getEmbedder();
  const totalBatches = Math.ceil(chunks.length / BATCH_SIZE);
  const embedFn = emb.embedDocuments.bind(emb);
  const embed = tracker?.measureBatch(embedFn, { totalBatches }) ?? embedFn;

  for (let i = 0; i < chunks.length; i += BATCH_SIZE) {
    const batch = chunks.slice(i, i + BATCH_SIZE);
    const contents = batch.map((c) => c.content);
    const vectors = await embed(contents);
    const ids = batch.map((c) => `${c.metadata.source}::${c.metadata.chunkIndex}`);

    await collection.add({
      ids,
      embeddings: vectors,
      documents: contents,
      metadatas: batch.map((c) => c.metadata as Record<string, string | number>),
    });
  }
}

/** Reads every stored chunk back from ChromaDB (used to rebuild the in-memory BM25 index). */
export async function getAllChunks(): Promise<Chunk[]> {
  const collection = await _getCollection();
  const pageSize = 500;
  const chunks: Chunk[] = [];

  for (let offset = 0; ; offset += pageSize) {
    const page = await collection.get({
      limit: pageSize,
      offset,
      include: ['documents', 'metadatas'],
    });

    const documents = page.documents ?? [];
    if (documents.length === 0) break;

    documents.forEach((document, i) => {
      if (!document) return;
      const metadata = (page.metadatas?.[i] ?? {}) as Record<string, string | number>;
      chunks.push({
        content: document,
        metadata: {
          source: String(metadata.source ?? ''),
          extension: String(metadata.extension ?? ''),
          chunkIndex: Number(metadata.chunkIndex ?? 0),
        },
      });
    });

    if (documents.length < pageSize) break;
  }

  return chunks;
}

export interface CollectionStats {
  count: number;
  metadata: Record<string, unknown>;
}

export async function getCollectionStats(): Promise<CollectionStats> {
  const collection = await _getCollection();
  const count = await collection.count();
  return { count, metadata: { ...(collection.metadata ?? {}) } };
}

export async function setCollectionMetadata(
  metadata: Record<string, string | number | boolean>,
): Promise<void> {
  const collection = await _getCollection();
  await collection.modify({ metadata });
}

export interface VectorResult {
  content: string;
  metadata: Record<string, string | number>;
  distance: number;
}

export async function queryChunks(query: string, topK: number): Promise<VectorResult[]> {
  const collection = await _getCollection();
  const queryVector = await _getEmbedder().embedQuery(query);

  const results = await collection.query({
    queryEmbeddings: [queryVector],
    nResults: topK,
  });

  const docs = results.documents[0] ?? [];
  const metadatas = results.metadatas[0] ?? [];
  const distances = results.distances?.[0] ?? [];

  return docs.map((doc, i) => ({
    content: doc ?? '',
    metadata: (metadatas[i] ?? {}) as Record<string, string | number>,
    distance: distances[i] ?? 0,
  }));
}

// HELPERS

function _getClient(): ChromaClient {
  if (!chromaClient) {
    const { hostname, port, protocol } = new URL(config.chroma.url);

    chromaClient = new ChromaClient({
      host: hostname,
      port: Number(port || (protocol === 'https:' ? 443 : 80)),
      ssl: protocol === 'https:',
    });
  }

  return chromaClient;
}

function _getEmbedder(): OllamaEmbeddings {
  if (!embedder) {
    embedder = new OllamaEmbeddings({
      model: config.ollama.embeddingModel,
      baseUrl: config.ollama.baseUrl,
      maxRetries: EMBEDDING_MAX_RETRIES,
    });
  }

  return embedder;
}

async function _getCollection(): Promise<Collection> {
  if (!activeCollection) {
    activeCollection = await _getClient().getOrCreateCollection({
      name: config.chroma.collection,
      embeddingFunction: null,
    });
  }

  return activeCollection;
}

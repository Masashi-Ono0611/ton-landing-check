import { clean, type Answer } from './errors.ts';
import { grab } from './get.ts';

/** The size and the length limit of an open embedding model, from the files that its maker published with it. */
type Config = { hidden_size?: number; n_embd?: number; d_model?: number; n_positions?: number; max_position_embeddings?: number; model_type?: string };
/** Models that people name without their maker. */
const SHORT: [RegExp, string][] = [
  [/\bnomic-embed-text-v1\.5\b/i, 'nomic-ai/nomic-embed-text-v1.5'], [/\bbge-m3\b/i, 'BAAI/bge-m3'], [/\bbge-(small|base|large)-en-v1\.5\b/i, 'BAAI/bge-$1-en-v1.5'], [/\ball-MiniLM-L6-v2\b/i, 'sentence-transformers/all-MiniLM-L6-v2'], [/\ball-mpnet-base-v2\b/i, 'sentence-transformers/all-mpnet-base-v2'], [/\be5-(small|base|large)-v2\b(?<!multilingual-e5-\w+-v2)/i, 'intfloat/e5-$1-v2'], [/\bmultilingual-e5-(small|base|large)\b/i, 'intfloat/multilingual-e5-$1'], [/\bgte-(small|base|large)\b/i, 'thenlper/gte-$1'], [/\bmxbai-embed-large-v1\b/i, 'mixedbread-ai/mxbai-embed-large-v1'],
];
export function modelIn(text: string): string | null {
  if (!/\b(?:dimension\w*|vector size|context|max(?:imum)?|tokens?|sequence|length|size|how (?:long|many|big))\b/i.test(text)) return null;
  const full = /(?<![\w/.])([A-Za-z0-9][\w.-]{1,40}\/[A-Za-z0-9][\w.-]{2,80}?)(?=[\s,;:?!)"'’]|\.?(?:\s|$))/.exec(text)?.[1]; if (full && /embed|bge|e5|gte|minilm|mpnet|sentence|jina|arctic/i.test(full)) return full;
  for (const [r, id] of SHORT) { const m = r.exec(text); if (m) return id.replace('$1', (m[1] ?? '').toLowerCase()); }
  return null;
}
export async function modelFacts(id: string, get = async <T>(file: string): Promise<T | null> => { const r = await grab(`https://huggingface.co/${id}/raw/main/${file}`, {}, 8, 2).catch(() => null); if (!r?.ok) return null; return JSON.parse(await r.text()) as T; }): Promise<Answer | null> {
  const [c, s, pool] = await Promise.all([get<Config>('config.json').catch(() => null), get<{ max_seq_length?: number }>('sentence_bert_config.json').catch(() => null), get<{ word_embedding_dimension?: number }>('1_Pooling/config.json').catch(() => null)]); if (!c) return null;
  // A last layer of the kind "Dense" can make the vector shorter than the network is wide.
  const last = (await get<{ type?: string; path?: string }[]>('modules.json').catch(() => null))?.filter((m) => /Dense$/.test(m.type ?? '') && /^[\w-]{1,40}$/.test(m.path ?? '')).at(-1), dense = last ? await get<{ out_features?: number }>(`${last.path}/config.json`).catch(() => null) : null; if (last && !dense?.out_features) return null;
  const dims = dense?.out_features ?? pool?.word_embedding_dimension ?? c.hidden_size ?? c.n_embd ?? c.d_model ?? null, long = c.n_positions ?? (c.max_position_embeddings ? (/roberta|mpnet/i.test(c.model_type ?? '') ? c.max_position_embeddings - 2 : c.max_position_embeddings) : null), cut = s?.max_seq_length ?? null; if (!dims) return null;
  const limit = cut !== null && long !== null ? Math.min(cut, long) : cut ?? long;
  return { status: 'model_facts', model: id, dimensions: dims, max_tokens: limit, embedding: null, embeddings: null, source: `https://huggingface.co/${id} (config.json and sentence_bert_config.json)`, as_of: new Date().toISOString(),
    answer: `${clean(id, 120)} gives vectors with ${dims} dimensions${limit ? `, and reads up to ${limit.toLocaleString('en-US')} tokens${cut && long && long !== cut ? ` (the limit in its sentence-transformers settings; its network has places for ${long.toLocaleString('en-US')})` : ''}. Longer text is cut off` : ''}. This is from the files that the maker published with the model on Hugging Face. ${/nomic-embed-text-v1\.5|mxbai|text-embedding-3/i.test(id) ? 'It was trained so that its vectors can also be cut to fewer dimensions, with some loss.' : ''}`.trim() };
}

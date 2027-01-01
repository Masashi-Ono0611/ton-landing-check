import type { Ai } from './reader.ts';

/*
 * The paid plan bills each use of a language model above 10,000 neurons a day, and everybody can call this service without a key.
 * So one counter for the whole service adds up the neurons of the day, and no model is started when the day has used its share. 100,000 neurons are 0.99 USD above the free part.
 */
export const DAILY = 100_000;
/** One day (UTC) with a higher limit, which the owner allowed: the last day of the hackathon. The day after has the usual limit again, without a new version. */
const MORE: Record<string, number> = { '2027-01-01': 200_000 };
export const limit = (now: number): number => { const day = new Date(now).toISOString().slice(0, 10); return Object.hasOwn(MORE, day) ? MORE[day]! : DAILY; };
/** Neurons for a million tokens, in and out, from https://developers.cloudflare.com/workers-ai/platform/pricing/ (read on 30 December 2026). */
const PRICE: Record<string, [number, number]> = { '@cf/openai/gpt-oss-20b': [18182, 27273], '@cf/openai/gpt-oss-120b': [31818, 68182], '@cf/meta/llama-4-scout-17b-16e-instruct': [24545, 77273] };
/** Set aside before each call: the largest text with the longest answer of the large model. It stays booked for a reply that does not say what it used. */
export const RESERVE = 800;
/** A sound file of 3 MB, the most that we read, at a very low quality can last 50 minutes. */
const SOUND = 2500;
/** One batch of short texts costs less than this (1,075 neurons for a million tokens). */
const VECTORS = 20;
type Usage = { usage?: { prompt_tokens?: number; completion_tokens?: number } };

export function cost(model: string, reply: unknown): number {
  if (model === '@cf/baai/bge-m3') return VECTORS;
  // Sound is billed by its length: 46.63 neurons for a minute.
  const sound = (reply as { transcription_info?: { duration?: number } } | null)?.transcription_info?.duration;
  if (model === '@cf/openai/whisper-large-v3-turbo' && typeof sound === 'number') return Math.ceil(sound / 60 * 46.63);
  const u = (reply as Usage | null)?.usage, p = PRICE[model];
  return p && u?.prompt_tokens && u.completion_tokens !== undefined ? Math.ceil((u.prompt_tokens * p[0] + u.completion_tokens * p[1]) / 1e6) : RESERVE;
}

/** Books neurons on the counter, or gives some back, and returns the sum of the day. */
export type Book = (neurons: number) => Promise<number>;
/** The word "neurons" in the error is what the reader knows as "the allowance is used up". */
export const metered = (ai: Ai | undefined, book: Book, now: () => number = Date.now): Ai | undefined => ai && {
  async run(model, input) {
    // Set aside first, so that many calls at the same time cannot pass the limit together. When the later correction fails, too much stays booked and never too little.
    const settle = (n: number) => book(n).catch((e) => console.error('budget', String(e)));
    const held = model === '@cf/openai/whisper-large-v3-turbo' ? SOUND : RESERVE;
    // The limit is read before the booking: at midnight the sum of the old day must not meet the limit of the new one.
    const most = limit(now());
    if (await book(held) > most) { await settle(-held); throw new Error('our own limit of neurons for the day is reached'); }
    let reply: unknown;
    try { reply = await ai.run(model, input); } catch (e) { await settle(-held); throw e; }
    await settle(cost(model, reply) - held);
    return reply;
  },
};

export type Sums = { get(key: string): Promise<unknown>; put(key: string, value: unknown): Promise<void> };
/** Only today is kept. The Durable Object lets no other request in between the read and the write. */
export async function add(store: Sums, neurons: number, now = Date.now()): Promise<number> {
  const day = new Date(now).toISOString().slice(0, 10), have = (await store.get('neurons')) as { day: string; sum: number } | undefined, before = have?.day === day ? have.sum : 0;
  // A correction can come after midnight, when its booking is gone.
  const sum = Math.max(0, before + neurons);
  if (neurons) await store.put('neurons', { day, sum });
  return sum;
}

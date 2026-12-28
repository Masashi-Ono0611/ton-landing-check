/** The caller sent something we cannot check. Maps to HTTP 400. */
export class InputError extends Error {}
/** A source failed or returned something unusable. Maps to HTTP 502. */
export class UpstreamError extends Error {}
export type Answer = Record<string, unknown> & { status: string; answer: string };
/** Text from somebody else, safe to put in one line of an answer. */
export const clean = (s: string, max = 80) => { const t = s.replace(/[\p{C}\s]+/gu, ' ').trim(); return t.length > max ? `${t.slice(0, max - 1)}…` : t; };

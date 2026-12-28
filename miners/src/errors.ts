/** The caller sent something we cannot answer. Maps to HTTP 400. */
export class InputError extends Error {}
/** A chain node failed or returned something unusable. Maps to HTTP 502. */
export class UpstreamError extends Error {}

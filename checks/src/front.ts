/** Fields of an intent that take text. Many clients read only the fields of the intent, and then an answer in our own field "answer" never reaches them. */
const TEXT: Record<string, [string, 'list' | 'text']> = { '/fare': ['rules', 'list'], '/returns': ['conditions', 'list'], '/shipment': ['summary', 'text'] };
/** The answer comes first: a reader that cuts a long reply must not lose it. */
export function front(body: unknown, path = ''): unknown {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return body; const { answer, ...rest } = body as Record<string, unknown>; if (typeof answer !== 'string' || !answer) return body;
  const spot = Object.hasOwn(TEXT, path) ? TEXT[path]! : null; if (spot) rest[spot[0]] = spot[1] === 'text' ? answer : [answer, ...(Array.isArray(rest[spot[0]]) ? rest[spot[0]] as unknown[] : [])];
  return { answer, ...rest };
}

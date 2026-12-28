import { createHash } from 'node:crypto';
import type { Cell } from '@ton/core';
import { units } from './num';

const KEYS = Object.fromEntries(['wallet', 'site', 'storage', 'dns_next_resolver'].map((n) => [BigInt(`0x${createHash('sha256').update(n).digest('hex')}`).toString(), n]));

/**
 * A TON message says what it wants in its first 32 bits. These numbers are from the token and NFT standards (TEP-62, TEP-74)
 * and from the source of Telemint, the contract behind Telegram usernames, +888 numbers and gifts.
 */
export function actionOf(body: Cell): string | null {
  const s = body.beginParse();
  if (s.remainingBits < 32) return s.remainingBits === 0 ? 'a plain payment' : null;
  const op = s.loadUint(32);
  try {
    if (op === 0) {
      const text = s.loadStringTail().replace(/[^\p{L}\p{N}\p{P}\p{S} ]/gu, ' ').trim();
      // Spam and scam offers come this way. Do not pass their links on to an agent.
      if (/https?:|www\.|@\w{3}|t\.me|[a-z0-9-]\.[a-z]{2,}\b/i.test(text)) return 'a payment with a comment that holds a link or a handle (not shown, because such comments are often scams)';
      if (!text) return 'a plain payment';
      // A short note such as an order number is useful. A sentence is somebody else's words inside our answer, and a phone number or an email address is somebody's private data.
      return text.length <= 32 && text.split(/\s+/).length <= 3 && !/@|^\+|\d[\d\s().-]*[\s().-][\d\s().-]*\d{3}/.test(text) ? `a payment with a comment that its sender wrote: "${text}"` : 'a payment with a comment (not shown, because its sender can write anything there)';
    }
    if (op === 0x4637289a || op === 0x4637289b) return 'an order to issue an item';
    if (op === 0x299a3e15) return 'the creation of an item by its collection';
    if (op === 0x557cea20) return 'the refund of an outbid offer';
    if (op === 0x370fec51) return 'the money of a finished auction';
    if (op === 0x38127de1) return 'news of a new bid';
    if (op === 0xa43227e1) return 'a returned bid';
    if (op === 0xa37a0983) return 'a confirmation';
    if (op === 0xd53276db) return 'the return of unused coins';
    if (op === 0x4ed14b65) return 'a request to put an expired .ton name up for auction';
    s.skip(64); // query id, part of every message below
    if (op === 0x5fcc3d14) return `an NFT transfer to ${s.loadAddress()}`;
    if (op === 0x05138d91) return 'a notice to the new owner of an NFT';
    if (op === 0x0f8a7ea5) return `a token transfer to ${s.skip(4 + 8 * s.preloadUint(4)).loadAddress()}`;
    if (op === 0x178d4519) return 'a credit to a token wallet';
    if (op === 0x7362d09c) return 'a token deposit notice';
    if (op === 0x595f07bc) return 'a token burn';
    if (op === 0x371638ae) return 'the end of an auction by the owner';
    if (op === 0x487a8e81) {
      const c = s.loadRef().beginParse();
      c.loadMaybeAddress();
      const [low, high] = [c.loadCoins(), c.loadCoins()];
      return `the start of an auction from ${units(low, 9)} GRAM${high ? `, with an instant sale at ${units(high, 9)} GRAM` : ''}`;
    }
    if (op === 0x4eb1f0f9) {
      const key = KEYS[s.loadUintBig(256).toString()] ?? null;
      return `${s.remainingRefs ? 'a change' : 'the removal'} of ${key ? `the ${key} record` : 'another record'} in TON DNS`;
    }
  } catch {
    return null; // the number matches but the rest does not
  }
  return null;
}

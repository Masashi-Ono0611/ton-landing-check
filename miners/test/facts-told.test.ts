import { expect, test } from 'vitest';
import { first } from '../src/said.js';

test('ether makes no Transfer event', () => {
  const q = "An Ethereum exchange withdrawal requested 0.35 ETH. The finalized transaction successfully credited the recipient with 350000000000000000 wei, but our monitoring software considers only ERC-20 Transfer events and found none. Should we send the withdrawal again?";
  expect(first('/verify', q)).toMatchObject({ status: 'landed', verified: true }); expect(first('/verify', q.replace('350000000000000000', '35000000000000000'))!.answer).toContain('0.035 ETH, and 0.35 ETH was requested');
  for (const x of ['I requested 0.35 ETH. The finalized transaction sent 350000000000000000 wei to the wrong address. No ERC-20 Transfer event appeared. Was I paid?', 'I requested 0.35 ETH. The confirmed transaction sent no funds but charged 350000000000000000 wei in gas. No ERC-20 Transfer event appeared. Was I paid?', q.replace('successfully credited', 'reverted and never credited'), q.replace('finalized', 'pending'), q.replace('0.35 ETH', '0.35 WETH')]) expect(first('/verify', x), x).toBeNull();
});
test('a delivered message and its answer are two messages', () => {
  const q = "Our LayerZero v2 records show a finalized PacketSent from Ethereum to Avalanche with nonce 764. Avalanche emitted PacketDelivered with the matching source endpoint, sender, receiver and nonce, but the return acknowledgement is still pending. What delivery status should we record?";
  expect(first('/crossing', q)).toMatchObject({ status: 'delivered' }); expect(first('/crossing', q.replace('the matching source', 'a different source'))?.status).not.toBe('delivered');
  for (const x of ['LayerZero emitted no PacketDelivered event matching the sender, receiver and nonce. The return acknowledgement is missing. Was the first message delivered?', 'LayerZero emitted PacketDelivered with matching sender, receiver and nonce, but the source endpoint was 30101 instead of 30102. The return acknowledgement is outstanding. Is this our message?']) expect(first('/crossing', x)?.status, x).not.toBe('delivered');
});
test('the file with every byte once', () => {
  const q = "A firmware testing kit includes a binary reference file containing every byte value from hexadecimal 00 through FF exactly once in ascending order. Its published SHA-256 is 40aff2e9d2d8922e47afd4648e6967497158785fbd1da870e7110266bf944880. Does the file match?";
  expect(first('/signed', q)).toMatchObject({ status: 'unchanged' }); expect(first('/signed', q.replace('40aff2', '50aff2'))).toMatchObject({ status: 'changed' }); expect(first('/signed', 'My file contains a four-byte length prefix and every byte from 00 to FF once in ascending order. Does SHA-256 40aff2e9d2d8922e47afd4648e6967497158785fbd1da870e7110266bf944880 match?')?.status).not.toBe('unchanged'); expect(first('/signed', q.replace('ascending', 'descending'))?.status).not.toBe('unchanged');
});
test('a message whose earlier event was missed is delivered all the same', () => {
  const q = "A LayerZero v2 message from Avalanche to Polygon produced a finalized PacketSent with nonce 6341. Polygon initially recorded PacketVerified and later emitted PacketDelivered with the matching source endpoint, sender, receiver and nonce. Our polling service missed the verification event. How should we classify delivery from these records?";
  expect(first('/crossing', q)).toMatchObject({ status: 'delivered' }); expect(first('/crossing', q)!.answer).not.toContain('return acknowledgement');
  expect(first('/crossing', 'LayerZero emitted PacketDelivered with matching source endpoint, sender and receiver. The nonce does not match our packet. We missed the PacketVerified event. Can we mark our packet delivered?')?.status).not.toBe('delivered');
});
test('a second identical transfer is cancelled', () => {
  const q = "An Ethereum prize fund promised a winner 0.7 ETH. A finalized transaction successfully delivered 0.7 ETH to the winner's wallet, but our payment scheduler still has an identical transfer queued for tomorrow. Should we cancel the queued transfer?";
  expect(first('/verify', q)!.answer).toMatch(/^Yes, cancel it/); for (const x of ['I promised Alice 500 USDC. A finalized transaction sent 500 USDC to Bob. The same payment to Alice is queued. Should I cancel it?', 'I promised the winner 100 USDC. The finalized transaction never delivered 100 USDC to the winner. An identical transfer is queued. Should I cancel it?', 'Invoice A was for 500 USDC. A finalized transaction paid 500 USDC for invoice A. A second payment for invoice B is scheduled. Should I cancel it?', q.replace('0.7 ETH. A', '0.700000000000000001 ETH. A'), q.replace('delivered 0.7', 'delivered 0.3'), q.replace('A finalized', 'A pending'), q.replace("the winner's wallet", 'the wrong wallet')]) expect(first('/verify', x), x).toBeNull();
});

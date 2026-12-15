import { describe, expect, it } from 'vitest';

import { PiRpcFrameReassembler } from './piRpcFrameReassembler';

const chunk = (bytes: Buffer, index: number, count: number, over: Record<string, unknown> = {}) => ({
  type: 'rpc_chunk', chunkId: 'rpc-1', index, count, byteLength: bytes.length, data: bytes.toString('base64'), ...over,
});

describe('PiRpcFrameReassembler', () => {
  const json = Buffer.from(JSON.stringify({ type: 'response', data: 'é'.repeat(10) }));
  const [a, b] = [json.subarray(0, 7), json.subarray(7)]; // splits inside the 2-byte `é`

  it('reassembles chunks into the original object, including multi-byte splits', () => {
    const reassembler = new PiRpcFrameReassembler();
    expect(reassembler.push(chunk(a, 0, 2, { byteLength: json.length }))).toBeUndefined();
    expect(reassembler.push(chunk(b, 1, 2, { byteLength: json.length }))).toEqual(JSON.parse(json.toString()));
  });

  it.each([
    ['interleaved frame', (r: PiRpcFrameReassembler) => { r.push(chunk(a, 0, 2, { byteLength: json.length })); r.push({ type: 'agent_end' }); }],
    ['out-of-order index', (r: PiRpcFrameReassembler) => r.push(chunk(b, 1, 2, { byteLength: json.length }))],
    ['non-base64 data', (r: PiRpcFrameReassembler) => r.push(chunk(a, 0, 2, { data: 'not base64!' }))],
    ['length mismatch', (r: PiRpcFrameReassembler) => { r.push(chunk(a, 0, 2, { byteLength: json.length + 1 })); r.push(chunk(b, 1, 2, { byteLength: json.length + 1 })); }],
    ['invalid UTF-8', (r: PiRpcFrameReassembler) => { const bad = Buffer.from([0xff, 0xfe]); r.push(chunk(bad, 0, 2, { byteLength: 4 })); r.push(chunk(bad, 1, 2, { byteLength: 4 })); }],
  ])('rejects %s', (_name, run) => {
    expect(() => run(new PiRpcFrameReassembler())).toThrow();
  });

  it('forgets a failed run so the next valid frame is accepted', () => {
    const reassembler = new PiRpcFrameReassembler();
    expect(() => { reassembler.push(chunk(a, 0, 2, { byteLength: json.length })); reassembler.push({ type: 'x' }); }).toThrow();
    expect(reassembler.push({ type: 'agent_end' })).toEqual({ type: 'agent_end' });
  });
});

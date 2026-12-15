/**
 * Reassembles oh-my-pi RPC protocol v2 `rpc_chunk` frames into the logical frame they carry.
 *
 * Contract source: oh-my-pi packages/coding-agent/src/modes/rpc/rpc-frame.ts (`RpcFrameDecoder`,
 * `encodeChunkedRpcFrames`) @ 6dd75fd. A logical frame larger than the 1 MiB physical-frame limit is
 * sent as an uninterrupted run of chunks `{ type, chunkId, index, count, byteLength, data }` whose
 * base64 `data` segments concatenate to the UTF-8 JSON of the original object.
 */

/**
 * Largest logical frame the sender delivers intact (OMP `MAX_RPC_REASSEMBLED_BYTES`, advertised as
 * `maxReassembledFrameBytes` in the `ready` frame). The sender replaces anything larger with a
 * transport-limit error, so a chunk run declaring more can only be corrupt.
 */
const MAX_REASSEMBLED_BYTES = 64 * 1024 * 1024;
/** Largest base64-decoded payload of one chunk (OMP `RPC_CHUNK_PAYLOAD_BYTES`). */
const MAX_CHUNK_PAYLOAD_BYTES = 256 * 1024;
const MAX_CHUNK_ID_LENGTH = 128;
const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

type PendingChunks = {
  chunkId: string;
  count: number;
  byteLength: number;
  nextIndex: number;
  chunks: Buffer[];
  receivedBytes: number;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function decodeChunkData(data: unknown): Buffer {
  if (typeof data !== 'string' || data.length === 0 || !BASE64.test(data)) throw new Error('invalid rpc chunk data');
  return Buffer.from(data, 'base64');
}

export class PiRpcFrameReassembler {
  private pending: PendingChunks | null = null;

  /** A chunk run is open: the next frame must be its continuation. */
  get hasPendingChunks(): boolean {
    return this.pending !== null;
  }

  /**
   * Feed one parsed physical frame. Returns the logical frame, or `undefined` while chunks are still
   * outstanding. Throws (and discards partial state) on any malformed, interleaved or oversized chunk.
   */
  push(value: unknown): Record<string, unknown> | undefined {
    try {
      return this.accept(value);
    } catch (error) {
      this.pending = null;
      throw error;
    }
  }

  private accept(value: unknown): Record<string, unknown> | undefined {
    const frame = asRecord(value);
    if (!frame) throw new Error('rpc frame must be an object');
    if (frame.type !== 'rpc_chunk') {
      if (this.pending) throw new Error('rpc chunk sequence interrupted');
      return frame;
    }

    const { chunkId, index, count, byteLength } = frame;
    if (
      typeof chunkId !== 'string' || chunkId.length === 0 || chunkId.length > MAX_CHUNK_ID_LENGTH
      || !Number.isSafeInteger(index) || !Number.isSafeInteger(count) || !Number.isSafeInteger(byteLength)
      || (index as number) < 0 || (count as number) < 2 || (index as number) >= (count as number)
      || (count as number) > Math.ceil(MAX_REASSEMBLED_BYTES / MAX_CHUNK_PAYLOAD_BYTES)
      || (byteLength as number) <= 0 || (byteLength as number) > MAX_REASSEMBLED_BYTES
    ) throw new Error('invalid rpc chunk metadata');

    const bytes = decodeChunkData(frame.data);
    if (bytes.byteLength > MAX_CHUNK_PAYLOAD_BYTES) throw new Error('rpc chunk payload exceeds the transport limit');

    if (!this.pending) {
      if (index !== 0) throw new Error('rpc chunk sequence must start at index 0');
      this.pending = {
        chunkId, count: count as number, byteLength: byteLength as number, nextIndex: 0, chunks: [], receivedBytes: 0,
      };
    }
    const pending = this.pending;
    if (
      pending.chunkId !== chunkId || pending.count !== count
      || pending.byteLength !== byteLength || pending.nextIndex !== index
    ) throw new Error('rpc chunk sequence mismatch');

    pending.chunks.push(bytes);
    pending.receivedBytes += bytes.byteLength;
    pending.nextIndex += 1;
    if (pending.receivedBytes > pending.byteLength) throw new Error('rpc chunk sequence exceeds declared length');
    if (pending.nextIndex < pending.count) return undefined;
    if (pending.receivedBytes !== pending.byteLength) throw new Error('rpc chunk sequence length mismatch');

    this.pending = null;
    const logical = asRecord(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(pending.chunks))));
    if (!logical) throw new Error('rpc frame must be an object');
    return logical;
  }
}

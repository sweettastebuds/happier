import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Fake `omp --mode rpc` child: the external process boundary only. Frame shapes follow oh-my-pi
 * packages/coding-agent/src/modes/rpc (rpc-mode.ts, rpc-frame.ts @ 6dd75fd): a `ready` frame first,
 * `negotiate_protocol` switching to v2, and responses over the 1 MiB physical-frame limit either
 * chunked into `rpc_chunk` frames (v2) or replaced by a transport-limit error response (v1).
 *
 * Controlled by env: OMP_FAKE_LOG (jsonl command/spawn log), OMP_FAKE_PROTOCOLS (`1` or `1,2`),
 * OMP_FAKE_MODEL_COUNT (size of the `get_available_models` catalog).
 */
export function writeFakeOmpRpcChild(dir: string): string {
  const script = join(dir, 'fake-omp-rpc.cjs');
  writeFileSync(script, `
const readline = require('node:readline');
const fs = require('node:fs');
const MAX_FRAME_BYTES = 1024 * 1024;
const CHUNK_BYTES = 256 * 1024;
const protocols = (process.env.OMP_FAKE_PROTOCOLS || '1,2').split(',').map(Number);
const modelCount = Number(process.env.OMP_FAKE_MODEL_COUNT || 1);
let version = 1;
const write = (line) => process.stdout.write(line + '\\n');
const log = (entry) => fs.appendFileSync(process.env.OMP_FAKE_LOG, JSON.stringify(entry) + '\\n');
log({ kind: 'spawn', argv: process.argv.slice(2) });
const send = (frame) => {
  const json = JSON.stringify(frame);
  if (Buffer.byteLength(json) + 1 <= MAX_FRAME_BYTES) return write(json);
  if (version !== 2) {
    return write(JSON.stringify({ id: frame.id, type: 'response', command: frame.command, success: false, error: 'RPC response exceeded the transport limit' }));
  }
  const bytes = Buffer.from(json);
  const count = Math.ceil(bytes.length / CHUNK_BYTES);
  for (let index = 0; index < count; index++) {
    write(JSON.stringify({ type: 'rpc_chunk', chunkId: 'rpc-1', index, count, byteLength: bytes.length,
      data: bytes.subarray(index * CHUNK_BYTES, (index + 1) * CHUNK_BYTES).toString('base64') }));
  }
};
write(JSON.stringify({ type: 'ready', protocolVersion: 1, supportedProtocolVersions: protocols,
  maxFrameBytes: MAX_FRAME_BYTES, maxReassembledFrameBytes: 64 * 1024 * 1024 }));
readline.createInterface({ input: process.stdin }).on('line', (line) => {
  let command;
  try { command = JSON.parse(line); } catch { return; }
  log({ kind: 'command', command });
  const ok = (data) => send({ id: command.id, type: 'response', command: command.type, success: true, ...(data === undefined ? {} : { data }) });
  switch (command.type) {
    case 'negotiate_protocol':
      if (command.protocolVersion === 2 && protocols.includes(2)) { ok({ protocolVersion: 2 }); version = 2; }
      else send({ id: command.id, type: 'response', command: command.type, success: false, error: 'Unsupported RPC protocol version' });
      break;
    case 'get_state': ok({ sessionId: 'omp-session-1', sessionFile: '/tmp/omp-session-1.jsonl', isStreaming: false, isCompacting: false,
      thinkingLevel: 'medium', model: { id: 'model-0', provider: 'prov-0', name: 'Model 0' } }); break;
    case 'get_available_models': ok({ models: Array.from({ length: modelCount }, (_, i) => ({
      id: 'model-' + i, provider: 'prov-' + (i % 35), name: 'Model ' + i + ' ' + 'x'.repeat(150), reasoning: i % 2 === 0 })) }); break;
    case 'get_available_commands': ok({ commands: [] }); break;
    default: ok({}); break;
  }
});
`, 'utf8');
  return script;
}

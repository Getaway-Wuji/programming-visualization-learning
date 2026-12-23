import type { Response } from './kotlin-protocol.js';
import { encoder } from './kotlin-protocol.js';
export type Block = { kind: string; parts: (string | Block)[] };
export function kotlinSource(b: Block): string {
  return b.parts.map((p) => (typeof p === 'string' ? p : kotlinSource(p))).join('');
}
export function kotlinEdit(source: string, result: Response, last?: Block) {
  if (result.analysis.status !== 'mapped')
    return { source, block: last, synced: false, reason: result.analysis.reason };
  const bytes = encoder.encode(source);
  const piece = (l: number, r: number) =>
    new TextDecoder('utf8', { fatal: true }).decode(bytes.slice(l, r));
  function make(kind: string, id: number | null, l: number, r: number): Block {
    const parts: (string | Block)[] = [];
    for (const n of result.nodeMap
      .filter((n) => n.parentId === id)
      .sort((a, b) => a.byteRange.start - b.byteRange.start)) {
      const { start, end } = n.byteRange;
      if (start < l || end > r) throw Error('E_PROTOCOL_INVALID');
      parts.push(piece(l, start), make(n.kind, n.id, start, end));
      l = end;
    }
    parts.push(piece(l, r));
    return { kind, parts };
  }
  const block = make('document', null, 0, bytes.length);
  return { source, block, synced: true, reason: '' };
}

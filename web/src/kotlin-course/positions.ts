import { position } from '../engine/kotlin-protocol';
import type { Diagnostic } from '../engine/kotlin-player';
export function kotlinPositions(source: string) {
  const map = new Map<number, { line: number; offset: number }>();
  let line = 1,
    offset = 0,
    byte = 0;
  const encoder = new TextEncoder();
  for (const char of source) {
    map.set(byte, { line, offset });
    byte += encoder.encode(char).length;
    offset += char.length;
    if (char === '\n') line++;
  }
  map.set(byte, { line, offset });
  return map;
}
export function explainKotlin(d: Diagnostic, source: string) {
  const pos = d.byteRange ? position(source, d.byteRange) : null;
  return (
    (pos ? '第 ' + pos.line + ' 行，第 ' + pos.column + ' 列 · ' : '') +
    d.reason +
    ' ' +
    d.nextInput
  );
}

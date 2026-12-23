import { goEditorRange, type GoDiagnostic } from '../engine/go-protocol';
export function goPositions(source: string) {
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
export function explainGo(d: GoDiagnostic, source: string) {
  const pos = d.range ? goEditorRange(source, d.range) : null;
  return (
    (pos ? '第 ' + pos.line + ' 行，第 ' + pos.column + ' 列 · ' : '') + d.message + ' ' + d.hint
  );
}
export const decode = (v: number[]) => new TextDecoder().decode(new Uint8Array(v));

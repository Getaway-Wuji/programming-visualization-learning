import type { C6Object, C6Node, C6Result } from '../../engine/c6-types';

// Only follow direct, unambiguous writes. Never infer use from an equal value.
// For boundaries where the loop never runs, check the same print site against
// the other groups, which must actually consume and print the updated object.
export function contribution(
  packet: C6Result,
  source: string,
  kind: 'for' | 'while' | 'if' | 'array',
) {
  const bytes = new TextEncoder().encode(source),
    decoder = new TextDecoder();
  const nodes = new Map(packet.nodeMap.map((n) => [n.nodeId, n]));
  const live = new Map<string, C6Object>();
  const inputs = new Set<string>();
  const offsets = new Set<number>();
  const directArray = new Set<string>();
  const writes = new Map<string, C6Node>();
  const conditions = new Map<string, C6Node>();
  const outputs: string[] = [];
  let array = '',
    arrayName = '',
    loopPrint = false,
    linked = false,
    tests = 0,
    comparison = '';
  const code = (n: C6Node) =>
    decoder
      .decode(bytes.subarray(n.byteRange.start, n.byteRange.end))
      .replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, ' ')
      .trim();
  const inside = (n: C6Node, parent: C6Node) =>
    n.byteRange.start >= parent.byteRange.start && n.byteRange.end <= parent.byteRange.end;
  const resolve = (name: string) => {
    const found = [...live.values()].filter((x) => x.name === name);
    return found.length === 1 ? found[0]?.id : undefined;
  };
  for (const s of packet.trace?.steps ?? []) {
    const node = nodes.get(s.nodeId);
    if (!node) return null;
    if (s.kind === 'condition' && node.kind === 'expression') comparison = code(node);
    if (s.kind === 'condition' && node.kind === kind) {
      tests++;
      conditions.set(node.nodeId, node);
      if ((comparison.match(/[A-Za-z_]\w*/g) ?? []).some((k) => inputs.has(resolve(k) ?? '')))
        linked = true;
    }
    for (const c of s.changes) {
      if (c.op === 'record' && c.table === 'objects') {
        if (c.after && 'alive' in c.after && c.after.alive) live.set(c.id, c.after);
        else live.delete(c.id);
      }
      if (c.op === 'cell') {
        if (s.kind === 'input.read') {
          if (kind === 'array' && inputs.size) {
            const target = live.get(c.objectId);
            if (
              !target ||
              target.typeName !== 'int[4]' ||
              (array && array !== target.id) ||
              offsets.has(c.byteOffset)
            )
              return null;
            array = target.id;
            arrayName = target.name;
            offsets.add(c.byteOffset);
          }
          inputs.add(c.objectId);
        }
        if (c.objectId === array && s.kind !== 'input.read') return null;
        writes.set(c.objectId, node);
        if (kind === 'array' && arrayName) {
          const rhs = code(node).split('=').at(-1)?.trim() ?? '';
          if (
            rhs.startsWith(arrayName + '[') &&
            /^[a-zA-Z_]\w*\[\s*\w+\s*\]$/.test(rhs) &&
            resolve(arrayName) === array
          )
            directArray.add(c.objectId);
          else directArray.delete(c.objectId);
        }
      }
      if (c.op === 'output' && c.append.trim()) {
        const call = code(node);
        const args =
          /^printf\s*\(\s*"(?:[^"\\]|\\.)*"\s*,(.+)\)$/s
            .exec(call)?.[1]
            ?.split(',')
            .map((t) => t.trim()) ?? [];
        if (kind === 'if') {
          if ([...conditions.values()].some((n) => inside(node, n))) loopPrint = true;
        }
        for (const arg of args) {
          const id = resolve(arg);
          if (!id) {
            if (kind !== 'if') return null;
            continue;
          }
          const last = writes.get(id);
          if (kind === 'array' && !directArray.has(id)) return null;
          if (last && [...conditions.values()].some((n) => inside(last, n))) {
            // A formula overwriting a discarded accumulator outside the loop has no such edge.
            if (kind === 'if' || !/[/%]/.test(code(last))) loopPrint = true;
          }
          outputs.push(arg);
        }
      }
    }
  }
  if (kind === 'array')
    return array && offsets.size && outputs.length === 1
      ? { used: true, bound: true, site: outputs[0] }
      : null;
  if (!tests || conditions.size !== 1) return null;
  return { used: loopPrint, bound: linked, site: outputs.join(',') };
}

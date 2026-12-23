import type { C6Object, C6Result } from '../../engine/c6-types';

// Count actual input writes, not calls or whitespace.
export function readCount(packet: C6Result) {
  let count = 0;
  for (const s of packet.trace?.steps ?? [])
    if (s.kind === 'input.read') {
      for (const c of s.changes) if (c.op === 'cell') count++;
    }
  return count;
}

function fields(text: string) {
  let depth = 0,
    start = 0;
  const parts: string[] = [];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '(') depth++;
    if (text[i] === ')') depth--;
    if (text[i] === ',' && depth === 0) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  return [...parts, text.slice(start)];
}
interface Cell {
  value: unknown;
  origin: string;
}

// Track only copies we can resolve against live object identities. Unknown
// expressions erase evidence. Equal numeric values do not imply a dependency.
export function gradeEvidence(packet: C6Result, source: string, size: number) {
  const nodes = new Map(packet.nodeMap.map((n) => [n.nodeId, n]));
  const types = new Map(packet.types.map((t) => [t.name, t]));
  const text = new TextEncoder().encode(source),
    decoder = new TextDecoder();
  const live = new Map<string, C6Object>(),
    memory = new Map<string, Map<number, Cell>>();
  const active = new Map<string, { start: number; end: number; args: string[] }>();
  const calls = new Map<string, string>();
  const returned = new Map<number, { end: number; origin: string }>();
  const loops = new Map<string, { start: number; end: number; reads: number }>();
  let frame: string | null = null,
    read = 0,
    printed = 0;
  let loop = false,
    array = false,
    records = false,
    average = false;
  const add = (obj: C6Object) => {
    if (obj.alive) {
      live.set(obj.id, obj);
      if (!memory.has(obj.id)) memory.set(obj.id, new Map());
    } else live.delete(obj.id);
  };
  for (const obj of packet.trace?.initialState.objects ?? []) add(obj);
  function direct(expr: string): string {
    const key = expr.replace(/^[\s(]+|[\s)]+$/g, '');
    if (key.startsWith('@') && /^@\w+$/.test(key)) return key.slice(1);
    const match = /^([a-zA-Z_]\w*)(?:\[\s*(\d+)\s*\])?$/.exec(key);
    if (!match) return '';
    const candidates = [...live.values()].filter(
      (o) => o.name === match[1] && (o.frameId === frame || !o.frameId),
    );
    if (candidates.length !== 1) return '';
    const obj = candidates[0];
    return (
      memory.get(obj.id)?.get(Number(match[2] ?? 0) * (obj.byteLength / obj.length))?.origin ?? ''
    );
  }
  function inspect(obj: C6Object, cells: Map<number, Cell>) {
    const t = types.get(obj.typeName);
    if (t?.kind !== 'array' || obj.length < size) return;
    const element = types.get(t.elementType ?? '');
    if (element?.kind === 'struct') {
      const slots = element.fields.filter((f) => f.typeName === 'int');
      for (const score of slots) {
        const indices = [...cells].flatMap(([offset, cell]) =>
          offset % element.byteSize === score.byteOffset && cell.origin.startsWith('score')
            ? [{ offset: offset - score.byteOffset, id: Number(cell.origin.slice(5)) }]
            : [],
        );
        if (new Set(indices.map((i) => i.id)).size !== size) continue;
        if (
          slots.some(
            (id) =>
              id !== score &&
              indices.every((i) => cells.get(i.offset + id.byteOffset)?.value === i.id),
          )
        )
          records = true;
      }
    } else if (
      new Set([...cells.values()].map((c) => c.origin).filter((o) => o.startsWith('score')))
        .size === size
    )
      array = true;
  }
  for (const step of packet.trace?.steps ?? []) {
    const node = nodes.get(step.nodeId);
    if (!node) continue;
    const { start, end } = node.byteRange;
    if (
      step.kind === 'condition' &&
      ['for', 'while', 'do-while'].includes(node.kind) &&
      !loops.has(node.nodeId)
    )
      loops.set(node.nodeId, { start, end, reads: 0 });
    if (step.kind === 'input.read' && read > 0)
      for (const region of loops.values()) {
        const inside = (span: { start: number; end: number }) =>
          region.start <= span.start && span.end <= region.end;
        if ((inside(node.byteRange) || [...active.values()].some(inside)) && ++region.reads >= 2)
          loop = true;
      }
    let code = '';
    if (
      step.kind === 'control.jump' ||
      step.kind === 'function.enter' ||
      step.changes.some((c) => c.op === 'cell' || c.op === 'output')
    ) {
      let from = start;
      for (const [at, span] of returned) {
        if (at < from || span.end > end || (at === start && step.kind === 'function.enter'))
          continue;
        code += decoder.decode(text.subarray(from, at)) + '@' + (span.origin || 'unknown');
        from = span.end;
      }
      code += decoder.decode(text.subarray(from, end));
      code = code.replace(/"(?:\\.|[^"\\])*"|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (v) =>
        v.startsWith('/') ? ' ' : v,
      );
    }
    if (node.kind === 'return' && frame && step.kind === 'control.jump') {
      const expr = code.replace(/^return\b/, '').replace(/;$/, '');
      calls.set(frame, expr.includes('/') ? 'quotient' : direct(expr));
    }
    if (step.kind === 'function.return' && frame) {
      const origin = calls.get(frame);
      active.delete(frame);
      returned.set(start, {
        end,
        origin: origin === 'quotient' ? 'mean' : (origin ?? ''),
      });
    }
    for (const c of step.changes) {
      if (
        step.kind === 'function.enter' &&
        c.op === 'record' &&
        c.table === 'frames' &&
        !c.before
      ) {
        const args = fields(code.slice(code.indexOf('(') + 1, code.lastIndexOf(')'))).map(direct);
        active.set(c.id, { start, end, args });
      }
      if (c.op === 'record' && c.table === 'objects') {
        if (c.after && 'alive' in c.after) add(c.after);
        else live.delete(c.id);
      }
      if (c.op === 'cell') {
        let origin = '';
        if (step.kind === 'input.read') origin = ++read === 1 ? 'size' : 'score' + (read - 1);
        else if (node.kind === 'parameter' && frame) {
          const from = active.get(frame)?.args.shift();
          if (from && from !== 'quotient') origin = from;
        } else if (node.kind === 'assignment' || node.kind === 'declaration') {
          const eq = code.indexOf('=');
          if (eq >= 0) {
            const expr = code.slice(eq + 1);
            origin = expr.includes('/') ? 'quotient' : direct(expr);
          }
        }
        const cells = memory.get(c.objectId),
          obj = live.get(c.objectId);
        if (cells && obj) {
          cells.set(c.byteOffset, { origin, value: c.after });
          if (!records || !array) inspect(obj, cells);
        }
      }
      if (c.op === 'output') {
        const format = /^printf\s*\(\s*"((?:\\.|[^"\\])*)"\s*,([\s\S]+)\)$/.exec(code);
        if (format) {
          const args = fields(format[2]);
          const tokens = format[1]
            .replace(/\\[nt]/g, ' ')
            .trim()
            .split(/\s+/);
          let index = 0;
          for (const token of tokens) {
            if (token === '%d' && printed === 2 && direct(args[index] ?? '') === 'mean')
              average = true;
            if (token.includes('%')) index++;
            printed++;
          }
        } else printed += c.append.match(/\d+/g)?.length ?? 0;
      }
      if (c.op === 'control') frame = c.after.activeFrameId;
    }
  }
  return { loop, array, average, records };
}

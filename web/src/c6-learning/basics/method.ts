import type { C6Object, C6Result } from '../../engine/c6-types';

function withoutComments(code: string) {
  return code.replace(
    /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g,
    (token) => (token.startsWith('/') ? ' ' : token),
  );
}

// A conservative explanation of an accepted EXEC trace, never a judge or a
// learning event. Follow direct argument, assignment and printf positions only.
// Do not infer a dependency by matching two equal integers.
export function methodEvidence(
  packet: C6Result,
  source: string,
  unit: 'C02' | 'C09' | 'C10',
  reverse = false,
) {
  const text = new TextEncoder().encode(source);
  const decoder = new TextDecoder();
  const nodes = new Map(packet.nodeMap.map((n) => [n.nodeId, n]));
  const live = new Map<string, C6Object>();
  const values = new Map<string, string>();
  const pointers = new Map<string, string>();
  const inputs: string[] = [];
  const targets = new Set<string>();
  const writes = new Set<string>();
  const revisions = new Map<
    string,
    { object: string; previous?: string; from: string; step: number }
  >();
  let firstPrint = Infinity;
  const returned: { start: number; end: number; origin: string }[] = [];
  const calls: { id: string; fn: string; args: string[]; bound: number; origin: string }[] = [];
  const printed: string[] = [];
  let frame: string | null = null;
  let reads = 0;
  function direct(expr: string): string {
    // C6 spans can end at the final operand before closing grouping
    // parentheses. Only a single resolved operand is eligible below.
    const name = expr.replace(/^[\s(]+|[\s)]+$/g, '');
    if (name.startsWith('@')) return name.slice(1);
    const deref = name.startsWith('*');
    const identifier = deref ? name.slice(1).trim() : name;
    const objs = [...live.values()].filter((o) => o.frameId === frame && o.name === identifier);
    if (objs.length !== 1) return '';
    const key = deref ? pointers.get(objs[0].id) : objs[0].id;
    return key ? (values.get(key) ?? '') : '';
  }
  function args(expr: string) {
    return expr
      .slice(expr.indexOf('(') + 1, expr.lastIndexOf(')'))
      .split(',')
      .map(direct);
  }
  for (const step of packet.trace?.steps ?? []) {
    const node = nodes.get(step.nodeId);
    if (!node) return false;
    const { start, end } = node.byteRange;
    if (calls.length > 2) return false;
    let code = '';
    if (
      step.changes.some((c) => c.op === 'cell' || c.op === 'output') ||
      step.kind === 'function.enter'
    ) {
      let from = start;
      for (const span of returned) {
        if (span.start < from || span.end > end) continue;
        code += decoder.decode(text.subarray(from, span.start)) + '@' + span.origin;
        from = span.end;
      }
      code += decoder.decode(text.subarray(from, end));
      code = withoutComments(code);
    }
    for (const c of step.changes) {
      if (c.op === 'record' && c.table === 'objects') {
        if (c.after && 'alive' in c.after && c.after.alive) live.set(c.id, c.after);
        else live.delete(c.id);
      }
      if (
        c.op === 'record' &&
        c.table === 'frames' &&
        !c.before &&
        c.after &&
        'functionName' in c.after &&
        c.after.parentFrameId
      ) {
        const inputs = args(code);
        const pair = inputs.slice().sort().join(',');
        calls.push({
          id: c.id,
          fn: c.after.functionNodeId,
          args: inputs,
          bound: 0,
          origin: pair === 'in1,in2' ? 'first' : pair === 'in3,in4' ? 'second' : '',
        });
      }
      if (c.op === 'control') frame = c.after.activeFrameId;
      if (c.op === 'cell') {
        let value = '';
        if (
          c.after &&
          typeof c.after === 'object' &&
          'objectId' in c.after &&
          c.after.objectId &&
          c.after.byteOffset === 0
        ) {
          pointers.set(c.objectId, c.after.objectId);
          if (node.kind === 'parameter') targets.add(c.after.objectId);
        } else pointers.delete(c.objectId);
        if (step.kind === 'input.read') {
          inputs.push(c.objectId);
          value = 'in' + ++reads;
        } else if (node.kind === 'parameter') {
          const call = calls.find((x) => x.id === frame);
          if (call) value = call.args[call.bound++];
        } else if (node.kind === 'declaration' || node.kind === 'assignment') {
          const match = /^\*?\s*[a-zA-Z_]\w*\s*=\s*([^=]+)$/.exec(code);
          if (match) value = direct(match[1]);
        }
        if (unit === 'C10' && step.kind !== 'input.read' && inputs.includes(c.objectId)) {
          const side = inputs.indexOf(c.objectId);
          if (
            calls.length !== 1 ||
            frame !== calls[0].id ||
            !targets.has(c.objectId) ||
            !code.startsWith('*') ||
            writes.has(c.objectId) ||
            value !== (side === 0 ? 'in2' : 'in1')
          )
            return false;
          writes.add(c.objectId);
          value = side === 0 ? 'left' : 'right';
        }
        if (unit === 'C02') {
          const version = 'write' + revisions.size;
          revisions.set(version, {
            object: c.objectId,
            previous: values.get(c.objectId),
            from: value,
            step: step.seq,
          });
          value = version;
        }
        values.set(c.objectId, value);
      }
      if (
        c.op === 'record' &&
        c.table === 'frames' &&
        !c.after &&
        step.kind === 'function.return'
      ) {
        const call = calls.find((x) => x.id === c.id);
        if (!call || call.bound !== 2) return false;
        returned.push({ start, end, origin: call.origin });
        returned.sort((a, b) => a.start - b.start);
      }
      if (c.op === 'output' && c.append) {
        if (unit === 'C10' && (writes.size !== 2 || returned.length !== 1)) return false;
        if (/^\s+$/.test(c.append)) continue;
        const match = /^printf\s*\(\s*"((?:%d| |\\n)+)"\s*,(.+)\)$/s.exec(code);
        if (!match) return false;
        const slots = match[1].match(/%d/g)?.length;
        const positions = match[2].split(',').map(direct);
        if (slots !== positions.length) return false;
        firstPrint = Math.min(firstPrint, step.seq);
        printed.push(...positions);
      }
    }
  }
  if (unit === 'C02') {
    if (calls.length || printed.length !== 2) return false;
    if (reverse) printed.reverse();
    // Follow only the two values actually printed. The first must have
    // escaped to another object before the second replaced that exact write.
    const saved = new Map<string, number>();
    let old = revisions.get(printed[0]);
    while (old) {
      const parent = revisions.get(old.from);
      if (parent && parent.object !== old.object) saved.set(old.from, old.step);
      old = parent;
    }
    let newer = revisions.get(printed[1]);
    while (newer) {
      if (
        newer.previous &&
        (saved.get(newer.previous) ?? Infinity) < newer.step &&
        newer.step < firstPrint
      )
        return true;
      newer = revisions.get(newer.from);
    }
    return false;
  }
  if (unit === 'C10')
    return (
      reads === 2 &&
      calls.length === 1 &&
      targets.size === 2 &&
      writes.size === 2 &&
      printed.join(',') === 'left,right'
    );
  return (
    reads === 4 &&
    calls.length === 2 &&
    calls[0].fn === calls[1].fn &&
    printed.join(',') === 'first,second'
  );
}

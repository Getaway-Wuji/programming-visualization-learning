import type { AdvancedStep } from '../engine/advanced-protocol';
import type { Step } from '../short-course/catalog';

export function inspectCpp(step: Step, steps: AdvancedStep[], count: number, firstInput?: number) {
  const reads = steps.filter((s) => s.kind === 'input.read');
  const conditions = steps.filter((s) => s.kind === 'condition');
  if (step.unit === 0)
    return {
      cursor: conditions[0]?.seq,
      observation:
        reads.length === 2 && conditions.length
          ? undefined
          : '请用标准流读取两个整数，再执行条件判断。',
    };
  if (step.unit !== 2) {
    let unchanged = 0;
    const arrays = new Map<string, Set<number>>();
    for (const s of steps) {
      // Same-value writes still advance the engine's array-write counter.
      if (
        (s.kind === 'input.read' || s.kind === 'value.write') &&
        !s.changes.some((c) => c.op === 'cell') &&
        s.changes.some((c) => c.op === 'counters' && c.after.arrayWrites > c.before.arrayWrites)
      )
        unchanged++;
      for (const c of s.changes) {
        if (
          c.op === 'record' &&
          c.after &&
          'length' in c.after &&
          c.after.length > 1 &&
          !arrays.has(c.id)
        )
          arrays.set(c.id, new Set());
        if (c.op === 'cell' && (s.kind === 'input.read' || s.kind === 'value.write'))
          arrays.get(c.objectId)?.add(c.byteOffset);
      }
    }
    const loop = new Set(conditions.map((s) => s.nodeId)).size < conditions.length;
    return {
      cursor: conditions.at(-1)?.seq,
      observation:
        reads.length === count &&
        (loop || (count === 2 && conditions.length > 0)) &&
        Array.from(arrays.values()).some((a) => a.size + unchanged >= count - 1)
          ? undefined
          : '请读完这组数，用循环把每一项写入固定数组的不同位置。',
    };
  }
  const original = reads[0]?.changes.find((c) => c.op === 'cell');
  // On a read equal to the initial value, the trace has no cell delta.
  const value = original?.after ?? firstInput;
  const calls: {
    id: string;
    aliases: string[];
    copies: string[];
    copy?: number;
    write?: number;
  }[] = [];
  let copied = false,
    cursor: number | undefined;
  for (const s of steps) {
    if (s.kind === 'function.enter') {
      const added = s.changes.flatMap((c) => (c.op === 'record' && c.after ? [c.after] : []));
      const frame = added.find((r) => 'functionName' in r);
      if (frame)
        calls.push({
          id: frame.id,
          aliases: added.flatMap((r) => ('aliases' in r ? r.aliases.map((a) => a.objectId) : [])),
          copies: added.flatMap((r) =>
            'cells' in r && r.cells[0] && (value === undefined || r.cells[0].value === value)
              ? [r.id]
              : [],
          ),
        });
    }
    const active = calls.at(-1);
    if (!active) continue;
    if (s.kind === 'value.write')
      for (const c of s.changes) {
        if (c.op !== 'cell' || c.before === c.after) continue;
        if (active.copies.includes(c.objectId)) active.copy = s.seq;
        if (
          reads.length === 1 &&
          (original
            ? c.objectId === original.objectId
            : value === undefined || c.before === value) &&
          active.aliases.includes(c.objectId)
        )
          active.write = s.seq;
      }
    if (
      s.kind === 'function.return' &&
      s.changes.some((c) => c.op === 'record' && c.id === active.id && !c.after)
    ) {
      if (
        active.write &&
        s.seq < steps.length &&
        (copied || (step.level !== 1 && step.level !== 4))
      )
        cursor = active.write;
      if (active.copy) copied = true;
      calls.pop();
    }
  }
  return {
    cursor,
    observation: cursor
      ? undefined
      : step.level === 4 && !copied
        ? '先在传值调用里修改独立形参，返回后再调用引用函数。'
        : '请通过引用形参写回读入的原对象，返回后再输出。核对别名与写入编号。',
  };
}

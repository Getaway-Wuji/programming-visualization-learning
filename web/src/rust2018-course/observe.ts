import type { RustStep, RustObject, RustBinding } from '../engine/rust2018-protocol';
import type { Step } from '../short-course/catalog';

export function inspectRust(step: Step, steps: RustStep[]) {
  const label = steps
    .filter((s) => s.event === 'input')[1]
    ?.changes.find((c) => c.component === 'objects')?.id;
  const objects = new Map<number, RustObject>(),
    bindings = new Map<number, RustBinding>();
  const cloned = new Set<number>(),
    input = new Set<number>(),
    owners = new Map<number, number>(),
    passed = new Map<number, number>(),
    returned = new Set<number>();
  const loans = new Map<number, { id: number; write?: number }>();
  let copied: number | undefined,
    array: number | undefined,
    clone: number | undefined,
    borrow: number | undefined,
    handoff: number | undefined;
  for (const s of steps) {
    for (const c of s.changes) {
      if (c.component === 'objects' && c.after) {
        const o = c.after;
        if (s.event === 'input') input.add(o.id);
        if (
          s.event === 'clone' &&
          o.kind === 'string' &&
          Array.from(input).some((id) => objects.get(id)?.text === o.text)
        )
          cloned.add(o.id);
        if (
          cloned.has(o.id) &&
          s.event === 'assign' &&
          o.kind === 'string' &&
          o.text !== c.before?.text
        )
          clone = s.seq;
        if (
          o.kind === 'array' &&
          s.event === 'array-write' &&
          c.before?.kind === 'array' &&
          o.items[0] !== c.before.items[0]
        ) {
          const before = c.before;
          if (
            Array.from(objects.values()).some(
              (a) =>
                a.kind === 'array' &&
                a.alive &&
                a.id !== o.id &&
                a.items.length === before.items.length &&
                a.items.every((v, i) => v === before.items[i]),
            )
          )
            array = s.seq;
        }
        objects.set(o.id, o);
      }
      if (c.component === 'loans') {
        if (c.after?.mutable) loans.set(c.after.targetBindingId, { id: c.id });
        else if (c.before) {
          const loan = loans.get(c.before.targetBindingId);
          if (loan?.id === c.id && loan.write) borrow = loan.write;
          loans.delete(c.before.targetBindingId);
        }
      }
      if (c.component === 'bindings') {
        const b = c.after;
        if (!b) {
          bindings.delete(c.id);
          continue;
        }
        if (
          b.value.kind === 'i32' &&
          c.before?.value.kind === 'i32' &&
          b.value.value !== c.before.value.value
        ) {
          const old = c.before.value.value;
          if (
            Array.from(bindings.values()).some(
              (v) => v.id !== b.id && v.value.kind === 'i32' && v.value.value === old,
            )
          )
            copied = s.seq;
          const loan = loans.get(b.id);
          if (loan) loan.write = s.seq;
        }
        if (b.value.kind === 'string-object') {
          const id = b.value.objectId;
          if (b.status === 'moved' && id === label && !owners.has(id)) owners.set(id, b.frameId);
          if (s.event === 'call' && owners.has(id) && owners.get(id) !== b.frameId)
            passed.set(id, b.frameId);
          if (b.status === 'moved' && passed.get(id) === b.frameId) returned.add(id);
          if (returned.has(id) && b.status === 'live' && owners.get(id) === b.frameId)
            handoff = s.seq;
        }
        bindings.set(b.id, b);
      }
    }
  }
  const result = (cursor: number | undefined, hint: string) => ({
    cursor,
    observation: cursor && input.size ? undefined : hint,
  });
  if (step.unit === 0)
    return step.level < 3
      ? result(copied, '请复制整数，再调整副本，保留原绑定。')
      : result(array, '请让两个相同内容的数组同时有效，再改其中一份的第一项。');
  if (step.unit === 1)
    return step.level === 1
      ? result(steps.find((s) => s.event === 'move')?.seq, '看移动前后两个名字的状态。')
      : result(clone, '用 clone 建立独立的标签对象，再给副本追加标记。');
  if (step.unit === 3 && !handoff)
    return result(
      undefined,
      '核对第二行标签的对象编号，将标签按值传给函数，在调用方接住返回的同一个 String。',
    );
  return result(
    borrow,
    '未观察到可变借用期间的整数写入和借用结束。请在函数内通过引用更新调用者的值。',
  );
}

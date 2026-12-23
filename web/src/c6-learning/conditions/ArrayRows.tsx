import type { C6Object, C6Result, C6Step } from '../../engine/c6-types';
import { c6ValueText } from '../presentation';

function integerArray(o: C6Object) {
  return o.storage !== 'literal' && o.typeName === 'int[' + o.length + ']';
}

export function arrayWrites(packet: C6Result) {
  const arrays = new Map(
    packet.trace?.initialState.objects.filter(integerArray).map((o) => [o.id, o]),
  );
  const entries: { cursor: number; label: string }[] = [];
  for (const step of packet.trace?.steps ?? []) {
    for (const change of step.changes) {
      if (
        change.op === 'record' &&
        change.table === 'objects' &&
        change.after &&
        'cells' in change.after &&
        integerArray(change.after)
      )
        arrays.set(change.id, change.after);
      if (change.op !== 'cell') continue;
      const array = arrays.get(change.objectId);
      if (!array) continue;
      const index = change.byteOffset / (array.byteLength / array.length);
      const label = array.name + '[' + index + '] ← ' + c6ValueText(change.after, []);
      entries.push({ cursor: step.seq, label });
      if (entries.length === 12) return entries;
    }
  }
  return entries;
}

export function ArrayRows({
  objects,
  step,
  count,
}: {
  objects: C6Object[];
  step?: C6Step;
  count?: number;
}) {
  return (
    <>
      {objects
        .filter((o) => o.alive && integerArray(o))
        .map((array) => (
          <div key={array.id} data-testid="array-view">
            <strong>
              {array.name} · 容量 {array.length}
            </strong>
            {count !== undefined && (
              <div>
                题目有效数量 {count} · 末项下标 {count - 1}
              </div>
            )}
            <div className="array-row">
              {Array.from({ length: array.length }, (_, i) => {
                const offset = i * (array.byteLength / array.length);
                const changed = step?.changes.some(
                  (c) => c.op === 'cell' && c.objectId === array.id && c.byteOffset === offset,
                );
                const cell = array.cells.find((c) => c.byteOffset === offset);
                const value = cell ? cell.value : array.zeroInitialized ? 0 : null;
                return (
                  <span key={i} data-written={!!changed}>
                    <small>下标 {i}</small>
                    <b>{value == null ? '未写入' : c6ValueText(value, objects)}</b>
                    {changed && <small>本步写入</small>}
                  </span>
                );
              })}
            </div>
          </div>
        ))}
    </>
  );
}

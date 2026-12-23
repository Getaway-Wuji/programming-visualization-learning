import { useMemo } from 'react';
import { createSourceIndex } from '../../player/source-location';
import type { C6Result, C6Node } from '../../engine/c6-types';

function inside(node: C6Node, parent: C6Node) {
  return (
    node.byteRange.start >= parent.byteRange.start && node.byteRange.end <= parent.byteRange.end
  );
}

// A comparison and its controlling statement are distinct STEP events. Use
// the next executed node for the edge. An incomplete prefix has no guessed exit.
export function decisionHistory(packet: C6Result, source: string) {
  const steps = packet.trace?.steps ?? [];
  const nodes = new Map(packet.nodeMap.map((n) => [n.nodeId, n]));
  const locations = createSourceIndex(source);
  const branches = new Map<string, string>();
  const decisions = [];
  const names = new Map(packet.trace?.initialState.objects.map((o) => [o.id, o.name]));
  const writes: { at: number; label: string }[] = [];
  for (const [i, s] of steps.entries()) {
    for (const c of s.changes) {
      if (c.op === 'record' && c.table === 'objects' && c.after && 'name' in c.after)
        names.set(c.id, c.after.name);
      if (c.op === 'cell' && typeof c.after === 'number')
        writes.push({ at: i + 1, label: (names.get(c.objectId) ?? c.objectId) + ' ← ' + c.after });
    }
    if (s.kind !== 'condition') continue;
    const control = nodes.get(s.nodeId);
    if (!control || !['if', 'for', 'while'].includes(control.kind)) continue;
    const next = steps[i + 1];
    const target = next && nodes.get(next.nodeId);
    let edge = '未确认去向';
    if (target && next.kind !== 'error') {
      if (control.kind === 'if') {
        if (inside(target, control)) {
          const key = control.nodeId + '/' + target.nodeId;
          let arm = branches.get(key);
          if (!arm) {
            const span = locations.range({
              start: control.byteRange.start,
              end: target.byteRange.start,
            });
            const prefix =
              span && source.slice(span.utf16Range.start, span.utf16Range.end).trimEnd();
            arm = '未确认去向';
            // Resolve only direct arms. The executed node must start a real
            // statement, and the text between statements must be unambiguous.
            if (
              prefix &&
              !/\/[/*]/.test(prefix) &&
              !/\b(if|for|while|switch)\b/.test(prefix.slice(2))
            ) {
              const block = next.kind === 'scope.enter' && target.kind === 'block';
              const statement = packet.nodeMap.some(
                (n) =>
                  (n.kind === 'expression-statement' || n.kind === 'return') &&
                  n.byteRange.start === target.byteRange.start &&
                  inside(target, n) &&
                  inside(n, control),
              );
              if (block || statement) {
                if (/\belse$/.test(prefix)) arm = '不成立 → 进入 else';
                else if (prefix.endsWith(')')) arm = '成立 → 进入 if';
              }
            }
            branches.set(key, arm);
          }
          edge = arm;
        } else edge = '不成立 → 跳过 if';
      } else if ((target === control && next.kind === 'scope.exit') || !inside(target, control))
        edge = '不成立 → 结束循环';
      else if (target !== control) edge = '成立 → 继续循环';
    }
    decisions.push({
      at: i + 1,
      kind: control.kind,
      node: control,
      edge,
      writeIndex: writes.length,
    });
  }
  return { decisions, writes };
}

export function Flow({
  packet,
  source,
  cursor,
  jump,
}: {
  packet: C6Result;
  source: string;
  cursor: number;
  jump: (to: number) => void;
}) {
  const { decisions, writes } = useMemo(() => decisionHistory(packet, source), [packet, source]);
  if (!decisions.length) return null;
  const index = decisions.findLastIndex((d) => d.at <= cursor);
  const current = decisions[index],
    next = decisions[index + 1];
  const changes = writes.slice(current?.writeIndex ?? 0, next?.writeIndex).slice(0, 8);
  return (
    <div className="condition-flow">
      <div className="condition-controls">
        <label>
          定位判断{' '}
          <select
            aria-label="定位判断"
            value={current?.at ?? ''}
            onChange={(e) => jump(Number(e.target.value))}
          >
            <option value="">起点</option>
            {decisions.map(
              (d, i) =>
                (decisions.length < 100 ||
                  i === 0 ||
                  i === decisions.length - 1 ||
                  Math.abs(i - index) < 10) && (
                  <option key={d.at} value={d.at}>
                    第 {i + 1} 次 · {d.kind} · 步 {d.at}
                  </option>
                ),
            )}
          </select>
        </label>
        {decisions.length >= 100 && <span>仅列出首尾和附近判断，可拖动进度查阅。</span>}
        <button onClick={() => jump(decisions[decisions.length - 1].at)}>最后一次判断</button>
      </div>
      <strong data-testid="decision-path">
        {current ? current.kind + ' 判断 → ' + current.edge : '初始化 → 等待判断'}
      </strong>
      {changes.length > 0 && (
        <div className="condition-controls">
          <span>本段写入</span>
          {changes.map((w, i) => (
            <button key={i} aria-pressed={cursor === w.at} onClick={() => jump(w.at)}>
              步 {w.at} · {w.label}
            </button>
          ))}
        </div>
      )}
      <div className="condition-controls">
        <button disabled={index < 0} onClick={() => jump(current.at - 1)}>
          退到本次判断前
        </button>
        <button disabled={!next} onClick={() => jump(next.at)}>
          下次判断
        </button>
      </div>
    </div>
  );
}

import { useState } from 'react';
import type { C6State, C6Result, C6Frame } from '../../engine/c6-types';
import { c6ValueText } from '../presentation';

export function callsIn(packet: C6Result) {
  const parameters = new Set(
    packet.nodeMap.filter((n) => n.kind === 'parameter').map((n) => n.nodeId),
  );
  const calls = new Map<
    string,
    { frame: C6Frame; start: number; bound: number; ret?: number; exit?: number; value?: string }
  >();
  let active: string | null = null;
  for (const step of packet.trace?.steps ?? []) {
    for (const c of step.changes) {
      if (
        c.op === 'record' &&
        c.table === 'frames' &&
        !c.before &&
        c.after &&
        'functionName' in c.after &&
        c.after.parentFrameId
      )
        calls.set(c.id, { frame: c.after, start: step.seq, bound: step.seq });
      if (c.op === 'control') active = c.after.activeFrameId;
      const call = active && calls.get(active);
      if (call && c.op === 'cell' && parameters.has(step.nodeId)) call.bound = step.seq;
      if (
        call &&
        step.kind === 'control.jump' &&
        c.op === 'control' &&
        packet.nodeMap.find((n) => n.nodeId === step.nodeId)?.kind === 'return'
      ) {
        call.ret = step.seq;
        call.value = c.after.returnValue === null ? '' : c6ValueText(c.after.returnValue, []);
      }
      if (c.op === 'record' && c.table === 'frames' && !c.after) {
        const end = calls.get(c.id);
        if (end) end.exit = step.seq;
      }
    }
  }
  return { calls: [...calls.values()], parameters };
}

export function CallFrames({
  history,
  state,
  jump,
  cursor,
}: {
  history: ReturnType<typeof callsIn>;
  state: C6State;
  jump: (to: number) => void;
  cursor: number;
}) {
  const [selected, choose] = useState<{ cursor: number; id: string }>();
  const current = state.control.activeFrameId;
  const id = selected?.cursor === cursor ? selected.id : current;
  const objects = state.objects.filter((o) => o.alive && o.frameId === id && id);
  const relations = state.objects.flatMap((o) => {
    if (!o.alive) return [];
    const pointer = o.cells[0]?.value;
    if (!pointer || typeof pointer !== 'object' || !('objectId' in pointer) || !pointer.objectId)
      return [];
    const target = state.objects.find((t) => t.id === pointer.objectId);
    if (!target) return [];
    return [
      <div key={o.id}>
        {o.name}（{o.id}）指向 {target.name}（{target.id}） · {c6ValueText(pointer, state.objects)}{' '}
        ·{' '}
        {!target.alive
          ? '对象已失效'
          : pointer.byteOffset === target.byteLength
            ? '末尾后一位，不可解引用'
            : '对象存活'}
      </div>,
    ];
  });
  return (
    <section aria-label="调用与返回" className="basics-frames">
      <h3>调用与返回</h3>
      <p className="muted">
        f 是本次运行的调用编号，o 是变量所在对象的编号。同名变量可以属于不同的调用。
      </p>
      {history.calls.length === 0 && <p>没有观察到自定义函数调用。</p>}
      {history.calls.slice(0, 8).map(({ frame, start, bound, ret, exit, value }) => (
        <div key={frame.id} className="condition-controls">
          <strong>
            {frame.functionName} · {frame.id}
          </strong>
          <button onClick={() => jump(start)} aria-pressed={cursor === start}>
            进入
          </button>
          {bound > start && (
            <button onClick={() => jump(bound)} aria-pressed={cursor === bound}>
              形参就绪
            </button>
          )}
          {ret !== undefined && (
            <button onClick={() => jump(ret)} aria-pressed={cursor === ret}>
              返回前 {value}
            </button>
          )}
          {exit !== undefined && (
            <button onClick={() => jump(exit)} aria-pressed={cursor === exit}>
              已退出
            </button>
          )}
        </div>
      ))}
      {history.calls.length > 8 && <p>仅列出前 8 次，可拖动进度查看其余调用。</p>}
      <div className="condition-controls">
        第 {cursor} 步 · {current ? '执行 ' + current : '当前无执行帧'}
        {state.frames.map((f) => (
          <button
            key={f.id}
            aria-pressed={id === f.id}
            onClick={() => choose({ cursor, id: f.id })}
          >
            {f.functionName} · {f.id}
          </button>
        ))}
      </div>
      {id && (
        <div>
          正在观察 {id} · {objects.length ? '' : '暂无存活的局部对象'}
          {objects.map((o) => (
            <div key={o.id}>
              {history.parameters.has(o.declarationNodeId) ? '形参' : '局部'} {o.name} ={' '}
              {c6ValueText(o.cells[0]?.value ?? null, state.objects)} · {o.id}
            </div>
          ))}
        </div>
      )}
      {relations.length > 0 && <div data-testid="pointer-relations">{relations}</div>}
    </section>
  );
}

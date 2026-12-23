import { useMemo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { kotlinPositions } from './positions';
import type { Response as KotlinResult, Request as KotlinRequest } from '../engine/kotlin-protocol';
import type { KotlinPlayer } from '../engine/kotlin-player';

export interface Run {
  response: KotlinResult;
  request: KotlinRequest;
  doc: string;
  input: string;
  player: KotlinPlayer;
  output: string;
}
const actions: Record<string, string> = {
  'scope-enter': '进入语句组',
  'scope-exit': '离开语句组',
  declare: '声明变量',
  assign: '更新变量',
  start: '开始',
  arithmetic: '计算',
  'short-circuit': '短路判断',
  'safe-call': '安全调用',
  elvis: '选择备用值',
  template: '组合字符串',
  'list-create': '创建列表',
  'list-read': '读取列表元素',
  'list-write': '写入列表元素',
  iteration: '新一轮迭代',
  resume: '返回调用处',
  error: '运行停止',
  value: '求值',
  'block-end': '结束语句组',
  branch: '判断条件',
  loop: '循环',
  jump: '跳转',
  call: '调用方法',
  return: '返回',
  input: '读取一行',
  parse: '转为整数',
  output: '输出',
  release: '释放变量',
  end: '程序结束',
};
export function Player({
  run,
  title,
  note,
  locate,
}: {
  run: Run;
  title: string;
  note: string;
  locate: (start: number, end: number) => void;
}) {
  const { response, request, player } = run;
  const steps = response.replay!.steps;
  const [cursor, set] = useState(0);
  const [playing, play] = useState(false);
  const [delay, speed] = useState(450);
  const [message, report] = useState('');
  const [stop, breakAt] = useState<number | null>(null);
  const step = steps[cursor - 1];
  const nodes = response.nodeMap;
  const range = step && nodes[step.nodeId - 1]?.byteRange;
  const positions = useMemo(() => kotlinPositions(request.source), [request.source]);
  const state = player.state;
  const breakLines = useMemo(
    () =>
      Array.from(
        new Set(
          steps
            .map((s) => positions.get(nodes[s.nodeId - 1]?.byteRange.start)?.line)
            .filter((n): n is number => !!n),
        ),
      ),
    [steps, nodes, positions],
  );
  const line = useCallback(
    (i: number) => positions.get(nodes[steps[i]?.nodeId - 1]?.byteRange.start)?.line,
    [positions, nodes, steps],
  );
  const attempt = useRef(0);
  const text = (id: number) => {
    const r = nodes[id - 1].byteRange;
    return request.source.slice(positions.get(r.start)?.offset, positions.get(r.end)?.offset);
  };
  // A pending image belongs to a single visit to this step, even after undo/redo.
  const visit = useRef(0);
  useLayoutEffect(
    () => () => {
      visit.current++;
    },
    [player, note, cursor, playing],
  );
  useEffect(() => {
    const leave = () => {
      visit.current++;
    };
    document.addEventListener('visibilitychange', leave);
    window.addEventListener('pagehide', leave);
    return () => {
      document.removeEventListener('visibilitychange', leave);
      window.removeEventListener('pagehide', leave);
    };
  }, []);
  function seek(n: number) {
    visit.current++;
    play(false);
    player.seek(n);
    set(n);
  }
  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => {
      if (player.cursor >= steps.length) {
        play(false);
        return;
      }
      player.seek(player.cursor + 1);
      set(player.cursor);
      if (player.cursor >= steps.length || line(player.cursor) === stop) play(false);
    }, delay);
    return () => clearInterval(timer);
  }, [playing, delay, player, steps, stop, line]);
  async function download(format: 'png' | 'zip' | 'json' | 'md') {
    const requested = visit.current,
      job = ++attempt.current;
    if (playing) {
      report('导出未完成。请先暂停播放，再导出当前步骤。');
      return;
    }
    report('');
    try {
      const { exportKotlinSnapshot } = await import('./snapshot');
      await exportKotlinSnapshot(
        format,
        response,
        request,
        run.input,
        note,
        cursor,
        title,
        run.doc,
        () =>
          job === attempt.current &&
          !playing &&
          requested === visit.current &&
          player.cursor === cursor,
      );
      if (job === attempt.current) report('已生成 ' + format.toUpperCase());
    } catch {
      if (job === attempt.current) report('导出未完成。请暂停播放，确认步骤和代码后重试。');
    }
  }
  type Cell = {
    id: number;
    name: string;
    rebind: boolean;
    write: boolean;
    type: string;
    value: unknown;
    data: number[] | string;
    mutable: boolean;
  };
  function value(raw: unknown) {
    if (raw === null || typeof raw !== 'object') return String(raw);
    const id = (raw as { ref: number }).ref,
      obj = state['o' + id] as unknown as Cell;
    if (!obj) return JSON.stringify(raw);
    if (typeof obj.data === 'string') return JSON.stringify(obj.data);
    return (
      <>
        列表 #{id} · {obj.mutable ? '对象可改' : '只读对象'}
        <span className="kotlin-array">
          {obj.data.map((x, i) => (
            <span key={i}>
              [{i}] {x}
            </span>
          ))}
        </span>
      </>
    );
  }
  const rows = Object.entries(state) as unknown as [string, Cell][];
  return (
    <section aria-label="执行轨迹" data-testid="kotlin-trace">
      <div className="kotlin-tools">
        <button disabled={!cursor} onClick={() => seek(cursor - 1)}>
          上一步
        </button>
        <button
          disabled={!steps.length}
          onClick={() => {
            if (cursor === steps.length) seek(0);
            play(!playing);
          }}
        >
          {playing ? '暂停' : cursor === steps.length ? '重播' : '播放'}
        </button>
        <button disabled={cursor === steps.length} onClick={() => seek(cursor + 1)}>
          下一步
        </button>
        <button onClick={() => seek(steps.length)}>到最后一步</button>
        <select aria-label="播放速度" value={delay} onChange={(e) => speed(+e.target.value)}>
          <option value={1000}>慢速</option>
          <option value={450}>常速</option>
          <option value={120}>快速</option>
        </select>
      </div>
      <input
        type="range"
        aria-label="步骤"
        min={0}
        max={steps.length}
        value={cursor}
        onChange={(e) => seek(+e.target.value)}
      />
      <p>
        第 {cursor} / {steps.length} 步 · {step ? (actions[step.event] ?? '计算') : '准备开始'}
      </p>
      {step?.skipped.map((id) => (
        <p key={id}>
          跳过 <code>{text(id)}</code>
        </p>
      ))}
      {range && (
        <button className="kotlin-source" onClick={() => locate(range.start, range.end)}>
          第 {positions.get(range.start)?.line} 行 ·
          {request.source.slice(
            positions.get(range.start)?.offset,
            positions.get(range.end)?.offset,
          )}
        </button>
      )}
      <label>
        断点{' '}
        <select
          aria-label="断点"
          value={stop ?? ''}
          onChange={(e) => breakAt(+e.target.value || null)}
        >
          <option value="">无</option>
          {breakLines.map((n) => (
            <option key={n} value={n}>
              第 {n} 行
            </option>
          ))}
        </select>
      </label>
      {step?.changes.map((c) => {
        if (!c.path.startsWith('o') || !c.before[0] || !c.after[0]) return null;
        const a = c.before[0] as unknown as Cell,
          b = c.after[0] as unknown as Cell;
        return (
          Array.isArray(b.data) &&
          b.data.map(
            (x, i) =>
              x !== a.data[i] && (
                <p key={i} className="kotlin-change">
                  列表 #{b.id} 的 [{i}] 从 {a.data[i]} 改为 {x}
                </p>
              ),
          )
        );
      })}
      <h3>变量与列表</h3>
      {rows.map(
        ([key, v]) =>
          key.startsWith('b') && (
            <div key={key} className="kotlin-variable">
              <code>
                {v.rebind ? 'var' : 'val'} {v.name} · {v.type}
              </code>
              <span>
                {v.rebind ? '可重绑' : '不可重绑'}
                {v.type.includes('List') && (v.write ? ' · 可写元素' : ' · 只读视图')}
              </span>
              <strong>{value(v.value)}</strong>
            </div>
          ),
      )}
      {rows.map(([key, v]) => /^f\d+$/.test(key) && <p key={key}>函数 {v.name}</p>)}
      {rows.map(
        ([key, v]) => key.endsWith('.result') && <p key={key}>表达式的值 {value(v.value)}</p>,
      )}
      <p>
        已读入 {String(state.inputCursor)} 字节 · 剩余{' '}
        {JSON.stringify(
          new TextDecoder().decode(
            new TextEncoder().encode(run.input).slice(Number(state.inputCursor)),
          ),
        )}
      </p>
      <h3>到这一步的输出</h3>
      <pre>{String(state.stdout) || '尚无输出'}</pre>
      <div className="kotlin-tools">
        导出当前步{' '}
        {(['json', 'md', 'png', 'zip'] as const).map((format) => (
          <button key={format} onClick={() => void download(format)}>
            {format.toUpperCase()}
          </button>
        ))}
      </div>
      <span role="status">{message}</span>
    </section>
  );
}

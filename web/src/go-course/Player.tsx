import { useMemo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { goPositions, decode } from './positions';
import type { GoResult, GoRequest } from '../engine/go-protocol';
import type { GoPlayer } from '../engine/go-player';

export interface Run {
  response: GoResult;
  request: GoRequest;
  doc: string;
  input: string;
  player: GoPlayer;
}
const actions: Record<string, string> = {
  'scope-enter': '进入语句组',
  'scope-exit': '离开语句组',
  declare: '声明变量',
  assign: '更新变量',
  alloc: '创建数组',
  'read-index': '读取元素',
  'write-index': '写入元素',
  length: '取数组长度',
  unary: '计算',
  binary: '计算表达式',
  convert: '转换类型',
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
  const step = steps[cursor - 1],
    range = step?.range;
  const positions = useMemo(() => goPositions(request.source), [request.source]);
  const state = player.state;
  const changes =
    step?.changes.filter((c) => c.component === 'objects' && c.before && c.after) ?? [];
  const line = useCallback(
    (i: number) => positions.get(steps[i]?.range[0])?.line,
    [positions, steps],
  );
  // A pending image belongs to a single visit to this step, even after undo/redo.
  const visit = useRef(0);
  useLayoutEffect(
    () => () => {
      visit.current++;
    },
    [player, note, cursor, playing],
  );
  function seek(n: number) {
    visit.current++;
    play(false);
    player.seek(n);
    set(n);
  }
  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => {
      player.forward();
      set(player.cursor);
      if (player.cursor >= steps.length || line(player.cursor) === stop) play(false);
    }, delay);
    return () => clearInterval(timer);
  }, [playing, delay, player, steps, stop, line]);
  async function download(format: 'png' | 'zip' | 'json' | 'md') {
    const requested = visit.current;
    try {
      const { exportGoSnapshot } = await import('./snapshot');
      await exportGoSnapshot(
        format,
        response,
        request,
        run.input,
        note,
        cursor,
        title,
        run.doc,
        () => !playing && requested === visit.current && player.cursor === cursor,
      );
      report('已生成 ' + format.toUpperCase());
    } catch {
      report('导出未完成。请暂停播放，确认步骤和代码后重试。');
    }
  }
  function value(raw: unknown) {
    if (raw === null || typeof raw !== 'object') return String(raw);
    const v = raw as {
      bytes?: number[];
      hex?: string;
      object?: number;
      backing?: number;
      offset: number;
      len: number;
      cap: number;
    };
    if (v.bytes) return v.hex ?? JSON.stringify(decode(v.bytes));
    const id = v.object ?? v.backing;
    if (!id) return '空切片 nil';
    const data = state.objects[id]?.data ?? [];
    const cells = v.object ? data : data.slice(v.offset, v.offset + v.len);
    return (
      <>
        {v.object ? '数组 ' : '共享数组 '}
        {id}
        {!v.object && ' · 起点 ' + v.offset + ' · 长度 ' + v.len + ' · 容量 ' + v.cap}
        <span className="go-array">
          {cells.map((x, i) => (
            <span key={i}>
              [{i}] <strong>{x}</strong>
            </span>
          ))}
        </span>
      </>
    );
  }
  return (
    <section aria-label="执行轨迹" data-testid="go-trace">
      <div className="go-tools">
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
        第 {cursor} / {steps.length} 步 ·{' '}
        {step
          ? ((
              {
                ...actions,
                read: '读入整数',
                write: '写入',
                bind: '绑定变量',
                enter: '进入作用域',
                leave: '离开作用域',
                test: '检查循环条件',
                evaluate: '先保存右边的值',
                append: '追加元素',
                done: '程序结束',
                iteration: '开始新一轮',
                select: '选择分支',
                resume: '继续调用处',
                returnValues: '计算返回值',
                leaveLoop: '离开循环',
                shortCircuit: '跳过后半个条件',
                error: '运行停止',
              } as Record<string, string>
            )[step.kind] ?? '计算')
          : '准备开始'}
      </p>
      {range && (
        <button className="go-source" onClick={() => locate(range[0], range[1])}>
          第 {positions.get(range[0])?.line} 行 ·
          {request.source.slice(positions.get(range[0])?.offset, positions.get(range[1])?.offset)}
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
          {Array.from(new Set(steps.map((_, i) => line(i)))).map((n) => (
            <option key={n} value={n}>
              第 {n} 行
            </option>
          ))}
        </select>
      </label>
      {changes.map((c) => {
        const a = c.before as { data: number[] },
          b = c.after as { data: number[] };
        return b.data.map(
          (x, i) =>
            x !== a.data[i] && (
              <p key={c.key + ':' + i} className="go-change">
                数组 {c.key} 的 [{i}] 从 {a.data[i]} 改为 {x}
              </p>
            ),
        );
      })}
      <h3>变量、数组与切片</h3>
      {Object.values(state.bindings).map((v) => (
        <div className="go-variable" key={v.id}>
          <code>
            {v.name} · {v.type}
          </code>
          <strong>{value(v.value)}</strong>
        </div>
      ))}
      {state.frames.map((frame) => (
        <p key={frame.id}>
          函数 {frame.name}
          {frame.pending.length > 0 && (
            <>
              {' '}
              · 待写入{' '}
              {frame.pending.map((v, i) => (
                <span key={i}>{value(v)} </span>
              ))}
            </>
          )}
        </p>
      ))}
      <p>已读入 {state.inputCursor} 字节</p>
      <h3>到这一步的输出</h3>
      <pre>{decode(state.outputBytes) || '尚无输出'}</pre>
      <div className="go-tools">
        导出当前步{' '}
        {(['json', 'md', 'png', 'zip'] as const).map((format) => (
          <button key={format} disabled={playing} onClick={() => void download(format)}>
            {format.toUpperCase()}
          </button>
        ))}
      </div>
      <span role="status">{message}</span>
    </section>
  );
}

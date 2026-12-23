import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  csharpPositions,
  type CsharpResponse,
  type CsharpRequest,
} from '../engine/csharp-protocol';
import type { Binding } from '../engine/csharp-client';
import type { CsharpPlayer } from '../engine/csharp-player';

export interface Run {
  response: CsharpResponse;
  request: CsharpRequest;
  binding: Binding;
  input: string;
  player: CsharpPlayer;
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
  const steps = response.replay!.trace.steps;
  const [cursor, set] = useState(0);
  const [playing, play] = useState(false);
  const [delay, speed] = useState(450);
  const [message, report] = useState('');
  const step = steps[cursor - 1],
    range = response.nodeMap[step?.nodeId - 1]?.byteRange;
  const positions = csharpPositions(request.source);
  const state = player.state;
  const change = step?.changes.find(([key]) => /^arrays\.\d+\.\d+$/.test(key));
  // Returning to the same cursor or note must not revive a pending snapshot.
  const visit = useRef(0);
  const latestExport = useRef(0);
  useLayoutEffect(
    () => () => {
      visit.current++;
    },
    [run, title, note, cursor, playing],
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
      player.seek(Math.min(steps.length, player.cursor + 1));
      set(player.cursor);
      if (player.cursor >= steps.length) play(false);
    }, delay);
    return () => clearInterval(timer);
  }, [playing, delay, player, steps]);
  async function download(format: 'png' | 'zip' | 'json' | 'md') {
    const requested = visit.current;
    const attempt = ++latestExport.current;
    if (playing) {
      report('导出未完成。请先暂停播放，再导出当前步骤。');
      return;
    }
    report('正在生成 ' + format.toUpperCase());
    try {
      const { exportCsharpSnapshot } = await import('./snapshot');
      await exportCsharpSnapshot(
        format,
        response,
        request,
        run.binding,
        run.input,
        note,
        cursor,
        title,
        run.binding.document,
        () => requested === visit.current && player.cursor === cursor && !document.hidden,
      );
      if (attempt === latestExport.current) report('已生成 ' + format.toUpperCase());
    } catch {
      if (attempt === latestExport.current)
        report('导出未完成。请暂停播放，确认当前步骤和笔记后重试。');
    }
  }
  const value = (v: { type: string; value: unknown }) =>
    v.type === 'int[]' && v.value !== null ? '→ 数组 ' + String(v.value) : JSON.stringify(v.value);
  return (
    <section aria-label="执行轨迹" data-testid="cs-trace">
      <div className="cs-tools">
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
        第 {cursor} / {steps.length} 步 · {step ? actions[step.event] : '准备开始'}
      </p>
      {range && (
        <button className="cs-source" onClick={() => locate(range.start, range.end)}>
          第 {positions.get(range.start)?.line} 行 ·
          {request.source.slice(
            positions.get(range.start)?.offset,
            positions.get(range.end)?.offset,
          )}
        </button>
      )}
      {change && (
        <p className="cs-change">
          数组 {change[0].split('.')[1]} 的 [{change[0].split('.')[2]}] 从 {String(change[1])} 改为{' '}
          {String(change[2])}
        </p>
      )}
      <h3>变量与数组</h3>
      {Object.entries(state.slots).map(([id, v]) => (
        <div className="cs-variable" key={id}>
          <code>
            {v.type} {v.name}
          </code>
          <strong>{v.assigned ? value(v) : '还未赋值'}</strong>
        </div>
      ))}
      {Object.entries(state.arrays).map(([id, a]) => (
        <div key={id}>
          数组 {id}
          <div className="cs-array">
            {a.map((n, i) => (
              <span key={i} className={change?.[0] === 'arrays.' + id + '.' + i ? 'cs-change' : ''}>
                [{i}] <strong>{n}</strong>
              </span>
            ))}
          </div>
        </div>
      ))}
      {Object.values(state.temps)
        .slice(-4)
        .map((v, i) => (
          <p className="muted" key={i}>
            中间值 · {v.type} {value(v)}
          </p>
        ))}
      <p>
        方法层数 {Object.keys(state.frames).length} · 已读入 {state.inputOffset} 字节
      </p>
      <h3>到这一步的输出</h3>
      <pre>{state.output || '尚无输出'}</pre>
      <div className="cs-tools">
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

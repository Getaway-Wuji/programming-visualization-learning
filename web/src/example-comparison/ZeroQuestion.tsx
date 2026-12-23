import { useMemo, useState } from 'react';
import type { ExamplePairController } from './controller';
import { createSourceIndex } from '../player/source-location';
import '../visual-lab/questions.css';

type Lane = ReturnType<ExamplePairController['getSnapshot']>['lanes'][number];
type Write = {
  step: number;
  before: number;
  after: number;
  kind: '读入' | '同值写入' | '改值写入';
  line: number;
  code: string;
};

export function zeroWrites({ result, request, spec }: Pick<Lane, 'result' | 'request' | 'spec'>) {
  if (!result?.trace || result.terminal.status !== 'completed' || !request) return null;
  const source = request.source;
  const index = createSourceIndex(source);
  const lines = new Map(result.nodeMap.map((n) => [n.nodeId, index.range(n.byteRange)]));
  const events: Write[] = [];
  let output = '';
  for (const step of result.trace.steps) {
    for (const change of step.changes) {
      if (change.op === 'output') output += change.append;
      if (change.op !== 'counters') continue;
      const before = change.before.arrayWrites,
        after = change.after.arrayWrites;
      if (after === before) continue;
      const span = lines.get(step.nodeId);
      if (
        after !== before + 1 ||
        !span ||
        (step.kind !== 'input.read' && step.kind !== 'value.write')
      )
        return null;
      // The two fixed solutions each write one array slot at a time. An unchanged
      // slot has a counter increment but no changed cell in the reversible delta.
      const changed = step.changes.some((c) => c.op === 'cell' && c.before !== c.after);
      events.push({
        step: step.seq,
        before,
        after,
        kind: step.kind === 'input.read' ? '读入' : changed ? '改值写入' : '同值写入',
        line: span.start.line,
        code: source.slice(span.utf16Range.start, span.utf16Range.end),
      });
    }
  }
  const inputs = events.filter((w) => w.kind === '读入').length;
  const same = events.filter((w) => w.kind === '同值写入').length;
  if (!inputs || events.at(-1)?.after !== events.length) return null;
  return { title: spec.title, output: output.trim(), events, inputs, same, total: events.length };
}
type Writes = NonNullable<ReturnType<typeof zeroWrites>>;

function useWrites({ result, request, spec }: Lane) {
  return useMemo(() => zeroWrites({ result, request, spec }), [result, request, spec]);
}

function WriteList({
  data,
  side,
  seek,
  cursor,
}: {
  data: Writes;
  side: string;
  seek: (step: number) => void;
  cursor: number;
}) {
  const [which, setWhich] = useState(() =>
    Math.max(
      0,
      data.events.findIndex((w) => w.kind !== '读入'),
    ),
  );
  const event = data.events[which];
  return (
    <div className="probe-side">
      <strong>
        {side} · {data.title} · 共 <span data-testid="write-total">{data.total}</span> 次
      </strong>
      <p>
        读入 {data.inputs} 次，后续写入 {data.total - data.inputs} 次，其中同值写入{' '}
        <span data-testid="write-same">{data.same}</span> 次。
      </p>
      <div className="probe-actions">
        <select
          aria-label={side + '数组写入'}
          value={which}
          onChange={(e) => setWhich(Number(e.target.value))}
        >
          {data.events.map((w, i) => (
            <option value={i} key={w.step}>
              第 {w.step} 步 · {w.kind}
            </option>
          ))}
        </select>
        <button
          className="button button-small"
          aria-pressed={event.step === cursor}
          onClick={() => seek(event.step)}
        >
          定位{side}写入
        </button>
      </div>
      <p>
        第 {event.line} 行 <code>{event.code}</code>
      </p>
      <p>
        这一步的数组写入计数 {event.before} → {event.after}
      </p>
    </div>
  );
}
export function ZeroQuestion({
  lanes,
  seek,
  cursor,
}: {
  lanes: Lane[];
  seek: (n: number) => void;
  cursor: number;
}) {
  const [open, show] = useState(true);
  const [guess, predict] = useState('');
  const [answer, reveal] = useState<string>();
  const [left, right] = lanes;
  const a = useWrites(left);
  const b = useWrites(right);
  if (!a || !b) return null;
  if (!open)
    return (
      <button className="button button-small experiment-open" onClick={() => show(true)}>
        对照数组写入
      </button>
    );
  const expected = a.total === b.total ? '一样多' : a.total < b.total ? '左侧更少' : '右侧更少';
  return (
    <section className="trace-question" aria-label="对照数组写入">
      <div className="probe-actions">
        <strong>同一组输入，谁写数组的次数更少？</strong>
        <button className="text-link" onClick={() => show(false)}>
          隐藏问答
        </button>
      </div>
      {answer === undefined ? (
        <>
          <p>
            左侧用{a.title}，右侧用{b.title}。读入每个数也要写入数组。
          </p>
          <div className="probe-actions">
            <select
              aria-label="预测数组写入"
              value={guess}
              onChange={(e) => predict(e.target.value)}
            >
              <option value="">先猜一猜</option>
              <option>左侧更少</option>
              <option>一样多</option>
              <option>右侧更少</option>
            </select>
            <button
              className="button button-primary button-small"
              disabled={!guess}
              onClick={() => reveal(guess)}
            >
              验证写入次数
            </button>
            <button className="text-link" onClick={() => reveal('')}>
              跳过预测
            </button>
          </div>
        </>
      ) : (
        <>
          <p role="status">
            {answer && (answer === expected ? '猜对了。' : '你猜的是“' + answer + '”。')}本次
            {expected}。两边都输出 <strong data-testid="zero-output">{a.output}</strong>。
          </p>
          <p>
            读入时写入初值。后来即使写回相同的值，数组看起来没变，计数也会加一。定位一侧时，两边共用游标，可能处在不同阶段。
          </p>
          <div className="probe-pair">
            <WriteList side="左侧" data={a} seek={seek} cursor={cursor} />
            <WriteList side="右侧" data={b} seek={seek} cursor={cursor} />
          </div>
          <button
            className="text-link"
            onClick={() => {
              reveal(undefined);
              predict('');
              seek(0);
            }}
          >
            重新预测
          </button>
        </>
      )}
    </section>
  );
}

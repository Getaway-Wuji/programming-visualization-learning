import { useMemo, useState } from 'react';
import type { AdvancedResult } from '../engine/advanced-protocol';
import { firstPass } from './observations';
import './questions.css';

export function BubbleQuestion({
  result,
  source,
  seek,
  cursor,
}: {
  result: AdvancedResult;
  source: string;
  seek: (cursor: number) => void;
  cursor: number;
}) {
  const pass = useMemo(() => firstPass(result, source), [result, source]);
  const [show, setShow] = useState(true);
  const [guess, setGuess] = useState('');
  const [answer, setAnswer] = useState<string>();
  if (!show)
    return (
      <button className="button button-small experiment-open" onClick={() => setShow(true)}>
        首轮预测
      </button>
    );
  if (!pass) return <p>本次没有一轮完整的相邻比较。换两个以上的数再试。</p>;
  const { at, values, swaps, last } = pass;
  const right = values.length - 1;
  const drop = values.findIndex(
    (x, i) => i > 0 && x !== null && values[i - 1] !== null && values[i - 1]! > x,
  );
  function reveal(choice: string) {
    setAnswer(choice);
    seek(at);
  }
  return (
    <section className="trace-question" aria-label="首轮预测">
      <div className="probe-actions">
        <strong>从左向右比一轮，能保证最大值到达哪个下标？</strong>
        <button className="text-link" onClick={() => setShow(false)}>
          隐藏问答
        </button>
      </div>
      {answer === undefined ? (
        <>
          <div className="probe-actions">
            <button className="button button-small" onClick={() => seek(last)}>
              停在首轮最后一次比较
            </button>
            <select
              aria-label="预测最大值的下标"
              value={guess}
              onChange={(e) => setGuess(e.target.value)}
            >
              <option value="">选下标</option>
              {values.map((_, i) => (
                <option key={i} value={i}>
                  {i}
                </option>
              ))}
            </select>
            <button
              className="button button-small button-primary"
              disabled={!guess}
              onClick={() => reveal(guess)}
            >
              验证第一轮
            </button>
            <button className="text-link" onClick={() => reveal('')}>
              跳过预测
            </button>
          </div>
        </>
      ) : (
        <>
          <p role="status">
            {answer && (Number(answer) === right ? '猜对了。' : '你选了下标 ' + answer + '。')}
            从左向右比较，较大值留在右边。首轮结束时，下标 {right} 上是 {values[right]}。
            {drop > 0
              ? '看下标 ' +
                (drop - 1) +
                ' 和 ' +
                drop +
                '，' +
                values[drop - 1] +
                ' 仍在 ' +
                values[drop] +
                ' 前面，前面还没排好。'
              : !swaps.length
                ? '这一轮没有交换，原序列已有序。'
                : right === 1
                  ? '只有两个数，这次比较就排好了。'
                  : '这次恰好排好了。换一组数，首轮只保证末尾的位置确定。'}
          </p>
          <p>
            第一轮结果 <strong data-testid="pass-result">{values.join(' ')}</strong> · 交换{' '}
            {swaps.length} 次
          </p>
          <div className="probe-actions">
            {swaps.length > 0 && (
              <button
                className="button button-small"
                aria-pressed={cursor === swaps[0].end}
                onClick={() => seek(swaps[0].end)}
              >
                回看第一次交换
              </button>
            )}
            <button
              className="button button-small"
              aria-pressed={cursor === at}
              onClick={() => seek(at)}
            >
              回到首轮末尾
            </button>
            <button
              className="text-link"
              onClick={() => {
                setAnswer(undefined);
                setGuess('');
                seek(last);
              }}
            >
              重新预测
            </button>
          </div>
        </>
      )}
    </section>
  );
}

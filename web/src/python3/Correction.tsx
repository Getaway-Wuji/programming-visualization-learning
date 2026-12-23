import { useEffect, useState } from 'react';
import { PythonExecutionClient } from '../engine/python3-client';
import type { PythonResponse } from '../engine/python3-types';
import { createSourceIndex } from '../player/source-location';
import { firstDifference, outputNode } from '../practice/difference';
import { Difference } from '../practice/Correction';
import { recordedOutput } from '../practice/output-policy';

// Authored public examples, independent of the four judge cases.
export const examples: Record<string, readonly (readonly [string, string])[]> = {
  greeting: [
    ['林 𠮷\n', '你好，林 𠮷\n'],
    ['\n', '你好，\n'],
    ['小禾\n', '你好，小禾\n'],
  ],
  'floor-pair': [['37\n6\n', '6\n1\n']],
  'short-circuit': [['25\n4\n', '6\n']],
  'true-division': [['16\n7\n', '11.5\n']],
  'code-point': [['林𠮷 A\n1\n', '𠮷\n']],
  'list-alias': [['17\n23\n', '23\n']],
  'slice-copy': [['15\n42\n', '42\n15\n']],
  'nested-if': [['18\n1\n', 'reserved\n']],
  'while-odd-sum': [['13\n', '49\n']],
  'range-sum': [['2\n12\n3\n', '26\n']],
  'function-return': [['17\n11\n', '6\n7\n']],
  'stdin-lines': [['43\n8\n', '35\n']],
};
export function PythonCorrection({
  response,
  source,
  id,
  locate,
}: {
  response: PythonResponse;
  source: string;
  id: string;
  locate: (start: number, end: number) => void;
}) {
  const result = response.result;
  const [index, select] = useState(0);
  const samples = examples[id.replace(/^py3\.practice\./u, '')];
  const [demo, setDemo] = useState<PythonResponse | 'failed' | null>(null);
  const sample = samples?.[index];
  const complete =
    result.kind === 'judge' &&
    result.status === 'failed' &&
    result.cases.some((c) => !c.stdoutMatches && c.packet.terminal.status === 'completed');
  useEffect(() => {
    if (!complete || !sample) return;
    const engine = new PythonExecutionClient();
    let current = true;
    void engine.run(source, sample[0], response.sourceRevision).then(
      (value) => {
        if (current) setDemo(value);
      },
      () => {
        if (current) setDemo('failed');
      },
    );
    return () => {
      current = false;
      engine.invalidate();
    };
  }, [complete, sample, source, response]);
  if (result.kind !== 'judge' || result.status === 'passed') return null;
  if (result.status === 'incomplete' && !result.diagnostic)
    return <p>检查未完成。先查看资源限制或取消原因，再重新提交。</p>;
  const failed = result.cases.find(
    (c) => c.packet.terminal.status !== 'completed' || !c.stdoutMatches || !c.observationMatches,
  );
  const fault = result.diagnostic ?? failed?.packet.terminal.diagnostic;
  if (fault) {
    const pos = createSourceIndex(source).range(fault.byteRange);
    return (
      <div role="alert">
        <p>
          {failed ? '执行出错' : '代码检查未通过'} · {fault.code}
          。先核对这个位置前后的符号、缩进和变量。
        </p>
        {pos && (
          <button type="button" onClick={() => locate(pos.utf16Range.start, pos.utf16Range.end)}>
            定位诊断第 {pos.start.line} 行
          </button>
        )}
      </div>
    );
  }
  if (failed?.stdoutMatches && !failed.observationMatches)
    return (
      <p>
        输出相同，仍需满足题目的操作要求。
        {id === 'py3.practice.greeting'
          ? '检查读入的名字是否用 + 拼进了实际打印的字符串。'
          : '对照题目所需操作检查回放。'}
      </p>
    );
  if (!complete || !sample) return <p>未提供可公开对照的输入。请核对当前判题组的回放。</p>;
  const run = demo && demo !== 'failed' && demo.result.kind === 'run' ? demo.result.packet : null;
  const actual = recordedOutput(run?.trace ?? null);
  const diff = firstDifference(sample[1], actual, 'python');
  const node = outputNode(run?.trace?.steps ?? [], diff?.offset ?? null);
  const range =
    demo && demo !== 'failed' ? demo.nodeMap.find((n) => n.nodeId === node)?.byteRange : undefined;
  return (
    <section aria-label="公开示例对照">
      <h3>输出不符 · 用公开示例检查</h3>
      <p>另跑当前代码，示例不计分。空格、标点和换行都要一致。</p>
      {samples.length > 1 && (
        <div className="python-actions">
          {samples.map(([input], i) => (
            <button
              key={input}
              type="button"
              aria-pressed={i === index}
              disabled={i === index}
              onClick={() => {
                setDemo(null);
                select(i);
              }}
            >
              {input === '\n' ? '空行' : input}
            </button>
          ))}
        </div>
      )}
      <p>示例输入</p>
      <pre>{sample[0] === '\n' ? '（空行）' : sample[0]}</pre>
      {!demo ? (
        <p role="status">正在试跑…</p>
      ) : !run || run.terminal.status !== 'completed' ? (
        <p role="alert">示例未能正常运行，请核对读入和执行提示后重试。</p>
      ) : (
        <>
          <p>预期输出</p>
          <pre>{sample[1]}</pre>
          <p>实际输出</p>
          <pre>{actual || '（无输出）'}</pre>
          {diff ? (
            <Difference
              source={source}
              range={range}
              diff={diff}
              locate={(r) => {
                const pos = createSourceIndex(source).range(r);
                if (pos) locate(pos.utf16Range.start, pos.utf16Range.end);
              }}
            />
          ) : (
            <p>这一例相同。回到未通过的组，检查不同输入下的输出。</p>
          )}
        </>
      )}
    </section>
  );
}

import { useState } from 'react';
import { normalizedOutput, outputsMatch } from '../../practice/output-policy';
import { activity, type Task } from './lesson';
import type { Attempt } from './execution';
import { Playback } from './Playback';

export type Prediction = '1' | '0' | 'skip' | null;
export type Assistance = 'hint' | 'answer' | 'unknown' | 'skip' | null;

export function Results({
  help,
  task,
  result,
  source,
  previous,
  locate,
  prediction,
  assistance,
  restored,
  blank,
}: {
  help: (level: number) => Promise<boolean>;
  task: Task;
  result: Attempt;
  source: string;
  previous: { input: string; actual: string; expected: string } | null;
  locate: (from: number, to: number) => void;
  prediction: Prediction;
  assistance: Assistance;
  restored: boolean;
  blank: boolean;
}) {
  const { checks, verdict } = result;
  const compare = verdict === 'comparison';
  const passed = verdict === 'passed';
  const [selected, select] = useState(compare ? 1 : checks.length - 1);
  const current = checks[selected],
    last = checks[checks.length - 1];
  const original =
    compare &&
    source === activity('score').start &&
    checks.every((check) => check.expected !== null && outputsMatch(check.actual, check.expected));
  const mismatch = last.expected !== null && !outputsMatch(last.actual, last.expected);
  return (
    <div className="condition-results">
      <strong role="status" data-testid="condition-verdict">
        {compare
          ? '三次运行的实际输出'
          : verdict === 'trial'
            ? '试跑结果'
            : passed
              ? checks.length + ' 组检查全部通过'
              : '第 ' + checks.length + ' 组未通过'}
      </strong>
      {original && (
        <p>
          {prediction === '0'
            ? '你猜的是 0，实际输出 1。'
            : prediction === '1'
              ? '预测正确，实际输出 1。'
              : '60 分时输出 1。'}
          <code>&gt;=</code> 包含相等，60 分刚好及格。
        </p>
      )}
      {compare && !original && (
        <p>
          原例的结果为 0、1、1。
          {checks.every((c, i) => outputsMatch(c.actual, ['0', '0', '1'][i]))
            ? '现在只有 60 分变为 0。严格大于会漏掉刚好达标的人。'
            : '对照下面的实际输出，看看哪一项变了。'}
        </p>
      )}
      {verdict === 'failed' && last.packet.terminal.status === 'completed' && (
        <div role="alert" className="condition-failure">
          输入 {last.input}，预期 {normalizedOutput(last.expected ?? '')}，实际{' '}
          {last.actual ? JSON.stringify(normalizedOutput(last.actual)) : '无输出'}。
          {last.packet.terminal.returnValue !== 0 && '请让 main 返回 0。'}
          {mismatch && task === 'cash' && last.input === '100' && (
            <p>刚好 100 元也要减 10 元。请比较 99、100 和 101 三笔的实付金额。</p>
          )}
          {mismatch && task === 'cash' && Number(last.input) > 100 && (
            <p>这笔也满了 100 元。试试相邻的金额，检查每笔满额订单是否都减了 10 元。</p>
          )}
          {mismatch && task === 'age' && last.input === '6' && (
            <p>正好 6 岁也免费。回到判断前，看看条件有没有把 6 排除在外。</p>
          )}
          {mismatch && task === 'gap' && <p>用 69、70、71 再试一次，检查刚到达分数线的情况。</p>}
        </div>
      )}
      {verdict === 'failed' && task === 'gap' && source === activity(task).start && (
        <p>下划线是留给你填的空位。请把两个下划线一起换成比较符。</p>
      )}
      {passed && previous && (
        <p>
          已修正上次的输入 {previous.input}，原输出{' '}
          {JSON.stringify(normalizedOutput(previous.actual))}，这次符合预期{' '}
          {normalizedOutput(previous.expected)}。
        </p>
      )}
      {passed && task === 'cash' && (
        <div className="condition-complete">
          <p>
            {assistance === 'answer'
              ? '已查看本题参考解。'
              : assistance === 'hint'
                ? '已查看本题提示。'
                : assistance === 'skip' || prediction === 'skip'
                  ? '本次跳过预测，仅记录检查结果。'
                  : restored
                    ? '本次从草稿恢复。'
                    : assistance === 'unknown'
                      ? '求助情况未知。'
                      : null}
          </p>
          {!blank && <p>独立作答未验证。</p>}
          <p>检查只覆盖本次测试的订单。能否独立运用，还要换一道题试试。</p>
          <p>换个场景想一想，行李不超过 20 千克免费。正好 20 千克，该收费吗？</p>
        </div>
      )}
      {checks.length > 1 && (
        <div className="condition-cases" role="group" aria-label="选择输入回放">
          {checks.map((item, i) => (
            <button key={item.input} aria-pressed={i === selected} onClick={() => select(i)}>
              {item.input} →{' '}
              <strong>
                {item.packet.terminal.status === 'completed'
                  ? normalizedOutput(item.actual) || '空'
                  : '停止'}
              </strong>
            </button>
          ))}
        </div>
      )}
      <Playback
        guide={{ topic: task, similar: '/c6/basics/C05/loan', help }}
        sample={activity(task)
          .tests.find(([value]) => String(value) === current.input)?.[1]
          .toString()}
        key={current.packet.identity.runId}
        check={current}
        source={source}
        locate={locate}
      />
    </div>
  );
}

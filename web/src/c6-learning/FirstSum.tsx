import { Link } from 'react-router';
import { Icon } from '../components/Icon';
import { C6Player } from '../engine/c6-player';
import { useLearning } from '../learning/react';
import { C6Boundary } from './CoursePages';
import { useActivity } from './conditions/use-activity';
import { c6ValueText } from './presentation';
import type { Check } from './conditions/execution';
import './conditions/conditions.css';
import './first-sum.css';

function assignments(left: string, right: string) {
  return [`int left = ${left};`, `int right = ${right};`, 'int total = left + right;'];
}

function program(left: string, right: string) {
  return `#include <stdio.h>
int main(void)
{
    ${assignments(left, right).join('\n    ')}
    printf("sum=%d\\n", total);
    return 0;
}`;
}

const sum = {
  id: 'c.hands-on.sum.v1',
  node: 'node.c6.s1.1',
  start: program('6', '9'),
  expected: null,
};

export default function FirstSum() {
  const { state } = useLearning();
  return (
    <C6Boundary>
      <Experiment key={state.snapshot?.meta.generation} />
    </C6Boundary>
  );
}

function Experiment() {
  const a = useActivity(sum);
  const left = /int left = ([^;]*);/.exec(a.source)?.[1] ?? '';
  const right = /int right = ([^;]*);/.exec(a.source)?.[1] ?? '';
  const canonical = program(left, right) === a.source;
  const amount = /^(0|[1-9]\d{0,2})$/;
  const valid = canonical && amount.test(left) && amount.test(right);
  const check = a.result?.checks[0];
  return (
    <article className="conditions first-sum">
      <div className="condition-breadcrumb">
        <Link to="/">返回首页</Link> <Icon name="chevron" /> C 语言 · 第一次实验
      </div>
      <h1>两笔开销，一共多少？</h1>
      <p>
        {!valid ? (
          '先填好两笔金额，再猜一共要花多少钱。'
        ) : (
          <>
            {left === '6' && right === '9'
              ? '早餐 6 元，午餐 9 元。'
              : `第一笔 ${left} 元，第二笔 ${right} 元。`}
            {check ? '对照下方结果，看看总数和猜想是否一致。' : '先猜总数，再点「运行」核对。'}
          </>
        )}
      </p>
      <div className="condition-grid">
        <section>
          <h2>改一改金额</h2>
          <p id="sum-instructions">left 和 right 各记一笔钱。每笔填 0～999 的整数。</p>
          <div className="sum-amounts">
            <label>
              第一笔 · left
              <span>
                <input
                  maxLength={12}
                  inputMode="numeric"
                  aria-describedby={valid ? 'sum-instructions' : 'sum-error'}
                  aria-invalid={!canonical || !amount.test(left)}
                  value={left}
                  onChange={(e) => a.edit(program(e.target.value.replace(/;/g, '；'), right), '')}
                />
                <span aria-hidden="true">元</span>
              </span>
            </label>
            <label>
              第二笔 · right
              <span>
                <input
                  maxLength={12}
                  inputMode="numeric"
                  aria-describedby={valid ? 'sum-instructions' : 'sum-error'}
                  aria-invalid={!canonical || !amount.test(right)}
                  value={right}
                  onChange={(e) => a.edit(program(left, e.target.value.replace(/;/g, '；')), '')}
                />
                <span aria-hidden="true">元</span>
              </span>
            </label>
          </div>
          {!valid && (
            <p id="sum-error" role="alert">
              {canonical
                ? '每笔填 0～999 的整数，开头不要多写 0。'
                : '草稿格式有变，请恢复示例后再试。'}
            </p>
          )}
          <div className="condition-controls">
            <button
              className="button button-primary"
              disabled={!valid || a.busy}
              onClick={() => void a.run(false)}
            >
              <Icon name="play" />
              {a.busy ? '运行中…' : '运行'}
            </button>
            {a.busy && <button onClick={a.cancel}>取消</button>}
            <button disabled={!valid || a.saving || !a.writable} onClick={() => void a.save()}>
              保存草稿
            </button>
            <button onClick={() => a.edit(sum.start, '')}>恢复示例</button>
          </div>
          <div role="status">
            {a.saved ||
              (a.writable
                ? a.dirty
                  ? '金额有改动，尚未保存。'
                  : ''
                : '本机暂时不能保存，仍可运行。')}
          </div>
          {a.saveError && <p role="alert">{a.saveError}</p>}
          {a.error && <p role="alert">{a.error} 请重新点「运行」。</p>}
        </section>
        <section className="sum-output">
          <h2>运行结果</h2>
          {check ? (
            <SumResult check={check} />
          ) : (
            <>
              {valid && (
                <pre className="sum-screen">
                  <span>{a.busy ? '正在运行的 C 代码' : '待运行的 C 代码'}</span>
                  <code>{assignments(left, right).join('\n')}</code>
                </pre>
              )}
              <p role="status">
                {a.busy
                  ? '正在用 C 计算…'
                  : valid
                    ? '运行后，在这里对照两笔金额和总数。'
                    : '填好两笔金额后就可以运行。'}
              </p>
            </>
          )}
          {check && (
            <p>
              {left === '6' && right === '9'
                ? '把第二笔从 9 改成 12，再运行。哪个变量没变？'
                : left === '6' && right === '12'
                  ? '现在换个场景。书店买笔记本，食堂买点心。自己定两笔价格，先心算，再改两个数试试。'
                  : '对照两笔新价格，结果和你心算的一样吗？'}
            </p>
          )}
        </section>
      </div>
      <details>
        <summary>查看完整的 C 代码</summary>
        <p>
          int 表示整数。total 记下 left + right 的和。printf 把这个数显示在 sum=
          后面。其余几行负责启动和结束程序。
        </p>
        <pre>{a.source}</pre>
      </details>
      <footer>
        <Link to="/c6/basics/C01">下一课 · 输出与换行</Link>
        <Link className="text-link" to="/lessons/lesson.c6.s1.1">
          读教材 1.1 的加法例子
        </Link>
      </footer>
    </article>
  );
}

function SumResult({ check }: { check: Check }) {
  const { packet } = check;
  const output =
    packet.trace?.steps.findIndex((s) => s.changes.some((c) => c.op === 'output')) ?? -1;
  if (output < 0 || packet.terminal.status !== 'completed')
    return <p role="alert">没有得到完整结果，请恢复示例再运行。</p>;
  const state = new C6Player(packet).seek(output + 1);
  return (
    <div data-testid="sum-result" role="status">
      <pre className="sum-screen">
        <span>程序输出</span>
        <samp>{check.actual}</samp>
      </pre>
      <p>sum 后面的数字是总金额。输出时，三个变量分别是</p>
      <div className="sum-variables">
        {state.objects
          .filter((o) => o.alive && o.storage !== 'literal')
          .map((o) => (
            <code key={o.name}>
              {o.name} = {c6ValueText(o.cells[0]?.value ?? null, state.objects)}
            </code>
          ))}
      </div>
    </div>
  );
}

import { useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { CodeEditor, type CodeEditorHandle } from '../../components/CodeEditor';
import { useLearning } from '../../learning/react';
import { Difference } from '../../practice/Correction';
import { firstDifference, outputNode } from '../../practice/difference';
import { createSourceIndex } from '../../player/source-location';
import { C6Boundary } from '../CoursePages';
import { Playback } from '../conditions/Playback';
import { ActivityStatus } from '../ActivityStatus';
import { useActivity } from '../conditions/use-activity';
import { contentVersion } from '../conditions/lesson';
import type { Check } from '../conditions/execution';
import { remedy, validate } from './practice';
import { methodEvidence } from './method';
import { topics, isUnit, copy, draftId, lessons, path, steps, type Unit } from './lessons';
import '../conditions/conditions.css';
import './basics.css';

export default function BasicsPage() {
  const { state } = useLearning();
  const { unit, stage = '1' } = useParams();
  const index = state.c6?.index;
  return (
    <C6Boundary>
      {isUnit(unit) &&
      Object.hasOwn(lessons[unit], stage) &&
      index?.packageRef.version === contentVersion ? (
        <Lesson
          key={[unit, stage, state.snapshot?.meta.generation].join('.')}
          unit={unit}
          stage={stage}
        />
      ) : (
        <p role="alert">
          没有找到对应版本的活动。<Link to="/courses">返回 C 目录</Link>
        </p>
      )}
    </C6Boundary>
  );
}

type Snapshot = {
  input: string;
  source: string;
  actual: string;
  writes: string[];
  issue: string | null;
};
function capture(source: string, check: Check): Snapshot {
  const { packet } = check;
  const index = createSourceIndex(source);
  const nodes = new Map(packet.nodeMap.map((n) => [n.nodeId, n.byteRange]));
  const writes: string[] = [];
  for (const step of packet.trace?.steps ?? []) {
    const byte = nodes.get(step.nodeId);
    const range = byte && index.range(byte);
    if (!range) continue;
    const text = source.slice(range.utf16Range.start, range.utf16Range.end);
    for (const change of step.changes) {
      if (change.op === 'cell' && typeof change.after === 'number')
        writes.push(text + ' → ' + change.after);
      if (writes.length === 8) break;
    }
    if (writes.length === 8) break;
  }
  return { input: check.input, source, actual: check.actual, writes, issue: packet.terminal.code };
}
function priorHint(generation: string | undefined, unit: string, stage: string) {
  try {
    const value = sessionStorage.getItem(
      'c.help.' + generation + '.' + unit + '.' + (stage === 'repeat' ? '5' : stage),
    );
    return value === '参考解' ? 4 : value === '提示' ? 1 : 0;
  } catch {
    return 0;
  }
}
function Lesson({ unit, stage }: { unit: Unit; stage: string }) {
  const { state } = useLearning();
  const output = unit === 'C01';
  const spec = lessons[unit][stage];
  const [base, reference] = topics[unit];
  const { practice } = spec;
  const initial = practice?.initial ?? '';
  const draft = state.c6?.rows?.drafts.find((row) => row.documentId === draftId('C02', '5'));
  const start = stage === 'repeat' && draft ? draft.source : spec.start;
  const work = useActivity(
    {
      id: draftId(unit, stage),
      node: 'node.c6.s' + reference,
      practice,
      start,
      expected: spec.choices ? null : spec.expected,
    },
    spec.answer,
    priorHint(state.snapshot?.meta.generation, unit, stage),
  );
  const { source, result } = work;
  const [selected, select] = useState<{ id: string; index: number }>();
  const active =
    result && result.id === selected?.id
      ? selected.index
      : result?.verdict === 'failed'
        ? result.checks.length - 1
        : 0;
  const check = result?.checks[active];
  const trial = result?.verdict === 'trial';
  const issue = practice && validate(practice, work.input);
  const hint = check && remedy(check.packet.terminal.code);
  const [prior, keep] = useState<Snapshot | null>(null);
  const [guess, predict] = useState<string>();
  const [level, reveal] = useState(0);
  const [answer, setAnswer] = useState(false);
  const [guessOriginal, track] = useState(!work.restored);
  const [fromDraft, setFromDraft] = useState(work.restored);
  const editor = useRef<CodeEditorHandle>(null);
  const feedback = useRef<HTMLHeadingElement>(null);
  const sizeOK = new TextEncoder().encode(source).length <= 32768;
  const helpKey =
    'c.help.' +
    state.snapshot?.meta.generation +
    '.' +
    unit +
    '.' +
    (stage === 'repeat' ? '5' : stage);
  const [help, mark] = useState(() => {
    try {
      return state.snapshot ? sessionStorage.getItem(helpKey) : '未知';
    } catch {
      return '未知';
    }
  });
  function note(value: string) {
    const next = help === '参考解' || (help === '提示' && value === '跳过预测') ? help : value;
    mark(next);
    try {
      sessionStorage.setItem(helpKey, next);
    } catch {
      /* Retain only in this lesson. */
    }
  }
  function change(text: string | undefined, value?: string) {
    if (
      check &&
      stage !== '5' &&
      stage !== 'repeat' &&
      (!prior || stage === '1' || stage === '2' || check.packet.terminal.code)
    )
      keep(capture(source, check));
    track(false);
    work.edit(text, value);
  }
  function edit(text: string) {
    change(text);
  }
  function changeInput(value: string) {
    change(undefined, value);
  }
  function compare(text: string) {
    if (
      work.dirty &&
      ![copy(10), copy(10, true), copy(14), copy(14, true)].includes(source) &&
      !window.confirm('将替换当前改稿。要先留一份，请取消后保存草稿。继续吗？')
    )
      return;
    edit(text);
  }
  function reset() {
    if (
      (source !== start || work.input !== initial) &&
      !window.confirm('替换编辑区的代码？已保存的草稿仍会保留。')
    )
      return;
    if (source !== start || work.input !== initial) work.edit(start, initial);
    else if (work.busy) work.cancel();
    setFromDraft(false);
    keep(null);
    predict(undefined);
    track(true);
  }
  function locate(a: number, b: number) {
    editor.current?.select(a, b);
  }
  const focus = spec.focus ? source.indexOf(spec.focus) : -1;
  const pending = !!spec.choices && !guess && !fromDraft;
  const id = stage === 'repeat' ? '5' : stage;
  const next =
    stage === '2' && output
      ? path('C01', 'line')
      : stage === 'line'
        ? path('C01', '3')
        : Number(stage) < 5
          ? path(unit, String(Number(stage) + 1))
          : undefined;

  const current = check && capture(source, check);
  const diff =
    check && check.expected !== null && check.packet.terminal.status === 'completed'
      ? firstDifference(check.expected, check.actual, 'c')
      : null;
  const node = outputNode(check?.packet.trace?.steps ?? [], diff?.offset ?? null);
  const range = check?.packet.nodeMap.find((n) => n.nodeId === node)?.byteRange;
  const calls =
    check?.packet.trace?.steps.filter((s) => s.changes.some((c) => c.op === 'output' && c.append))
      .length ?? 0;
  const matched = result?.verdict === 'passed';
  const original = source === spec.start;
  const originalGuess =
    guessOriginal &&
    original &&
    guess &&
    guess !== '跳过' &&
    check?.actual === (spec.expected ? spec.expected + '\n' : '');
  const discrepancy = result?.verdict === 'failed' && active === result.checks.length - 1;
  const reading = unit === 'C03';
  const intro = output || unit === 'C02';
  return (
    <article className="conditions basics">
      <div className="condition-breadcrumb">
        <Link to="/courses">C 语言目录</Link>
        <span>
          / {unit} · {base}
        </span>
        <Link to={'/lessons/lesson.c6.s' + reference}>教材 {reference}</Link>
      </div>
      {unit === 'C05' ? (
        <nav aria-label="课堂步骤" className="condition-nav">
          <Link to="/c6/conditions">条件判断</Link>
          <Link to={path('C05', 'loan')}>借书</Link>
          <Link to={path('C05', 'bus')}>班车</Link>
        </nav>
      ) : (
        <nav aria-label="课堂步骤" className="condition-nav">
          {steps.map((label, i) => (
            <Link
              key={label}
              to={path(unit, String(i + 1))}
              aria-current={id === String(i + 1) ? 'step' : undefined}
            >
              {label}
            </Link>
          ))}
        </nav>
      )}
      <h1>{spec.title}</h1>
      <p>{spec.goal}</p>
      {unit === 'C06' && stage === '1' && (
        <p>for 从 i = 1 起步。每次先判断，成立才累加，接着 i++ 加一，再判断。</p>
      )}
      {stage === '2' && intro && (
        <p className="muted">
          请先运行，再点「定位修改处」。对照修改前后的输出，各说一个变化和一个不变的地方。
        </p>
      )}
      {pending ? (
        <section className="basics-predict">
          <pre>
            {unit === 'C09'
              ? source
              : source
                  .split('\n')
                  .slice(2, -2)
                  .map((l) => l.trim())
                  .join('\n')}
          </pre>
          {unit === 'C02' && <p>两个 %d 依次显示 a 和 b 的整数值，中间留一个空格。</p>}
          <div className="condition-controls">
            {[...spec.choices!, '跳过'].map((choice) => (
              <button
                key={choice}
                onClick={() => {
                  predict(choice);
                  if (choice === '跳过') note('跳过预测');
                  void work.run(true);
                }}
              >
                {choice}
              </button>
            ))}
          </div>
          {unit !== 'C09' && (
            <details>
              <summary>完整源程序</summary>
              <pre>{source}</pre>
            </details>
          )}
        </section>
      ) : (
        <div className="condition-grid">
          <section>
            <div className="condition-heading">
              <h2>{work.restored ? '已恢复的程序' : start ? '修改程序' : '从空白写起'}</h2>
              {focus >= 0 && (
                <button onClick={() => locate(focus, focus + spec.focus!.length)}>
                  定位修改处
                </button>
              )}
            </div>
            <CodeEditor label="动手课 C 源码" value={source} ref={editor} onChange={edit} />
            {practice && (
              <div className="basics-input">
                <label>
                  试跑输入
                  <input
                    aria-label="试跑输入"
                    maxLength={256}
                    value={work.input}
                    onChange={(e) => changeInput(e.target.value)}
                    spellCheck={false}
                  />
                </label>
                <button
                  disabled={!!issue || work.busy || !sizeOK || !source.trim()}
                  onClick={() => void work.run(false)}
                >
                  试跑
                </button>
                {unit === 'C03' && stage === '5' && !work.input && (
                  <button
                    disabled={work.busy || !sizeOK || !source.trim()}
                    onClick={() => void work.run(false)}
                  >
                    单独试验空输入
                  </button>
                )}
                <div className="muted">
                  {practice.label}。本课每次 scanf 只读一个整数。
                  {practice.bounds.length > 1 && '输入用空格分隔，代码分次读取。'}
                </div>
                {issue ? (
                  <div role="alert">{issue}</div>
                ) : (
                  !work.input.trim() && <div role="status">空输入会原样试跑，不补 0。</div>
                )}
                {stage === '2' && (
                  <div className="condition-controls">
                    换输入
                    {practice.cases.map(([input]) => (
                      <button key={input} onClick={() => changeInput(input)}>
                        {input}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            <div className="condition-controls">
              <button
                className="button button-primary"
                disabled={work.busy || !sizeOK || !source.trim()}
                onClick={() => void work.run(true)}
              >
                {work.busy ? '执行中…' : practice ? '检查固定组' : '运行检查'}
              </button>
              {work.busy && <button onClick={work.cancel}>取消</button>}
              <button
                disabled={!sizeOK || work.saving || !work.writable}
                onClick={() => void work.save()}
              >
                保存草稿
              </button>
              <button
                disabled={!spec.choices && source === start && work.input === initial}
                onClick={reset}
              >
                {spec.choices ? '重新预测' : start ? '恢复起始稿' : '清空编辑区'}
              </button>
              {check && (
                <button className="condition-jump" onClick={() => feedback.current?.focus()}>
                  查看结果 ↓
                </button>
              )}
            </div>
            {!sizeOK && <p role="alert">请把源码缩短至 32768 字节以内。</p>}
            {practice && (
              <div className="muted">
                固定组使用题目数据，保留你的试跑输入。只核对输出和正常返回 0，不计教材成绩。
              </div>
            )}
            {work.error && <p role="alert">{work.error}</p>}
            {work.saveError && <p role="alert">{work.saveError}</p>}
            <p className="muted" role="status">
              {work.dirty ? '已修改，尚未保存。' : work.saved}
              {!work.writable && '暂时无法保存，请先复制代码。'}
            </p>
            {stage === '1' && (
              <details>
                <summary>读懂完整程序</summary>
                <p>
                  第一行让程序可以使用 printf。main
                  是起点，大括号圈住执行的语句，分号表示一句结束。return 0 表示正常结束。
                </p>
                <p>
                  {spec.explain ??
                    (output
                      ? '双引号里的文字会照写。\\n 代表一次换行，写在字符串内。'
                      : '等号把右边算出的值写给左边的变量。int 表示整数。printf 用每个 %d 显示一个整数。')}
                </p>
                <pre>{source}</pre>
              </details>
            )}
            <div className="condition-controls">
              <button
                disabled={work.recording}
                onClick={async () => {
                  if (level < 3 && !(await work.help(level + 1))) return;
                  note('提示');
                  reveal(level === 3 ? 0 : level + 1);
                }}
              >
                {level === 3 ? '收起提示' : '查看第 ' + (level + 1) + ' 层提示'}
              </button>
              {spec.answer && (
                <button
                  disabled={work.recording}
                  onClick={async () => {
                    if (!answer && !(await work.help(4))) return;
                    setAnswer(!answer);
                    note('参考解');
                  }}
                >
                  {answer ? '收起参考解' : '查看参考解'}
                </button>
              )}
            </div>
            {spec.hints.slice(0, level).map((h, i) => (
              <p key={h}>
                {i + 1}. {h}
              </p>
            ))}
            {stage !== '1' && spec.start && (
              <details>
                <summary>查看完整起始稿</summary>
                <pre>{spec.start}</pre>
              </details>
            )}
            {answer && <pre>{spec.answer}</pre>}
            <ActivityStatus work={work} />
            {help && (
              <p className="muted">
                {help === '未知'
                  ? '求助情况未知。'
                  : help === '跳过预测'
                    ? '本页签跳过了预测。'
                    : '本页签已查看' + help + '。'}
              </p>
            )}
            {stage === 'repeat' && draft && (
              <details>
                <summary>第一稿 · 已保存的源码</summary>
                <pre>{draft.source}</pre>
              </details>
            )}
          </section>
          <section className="condition-results">
            <h2 ref={feedback} tabIndex={-1}>
              检查结果
            </h2>
            {guess && <p>原题预测 · {guess}</p>}
            {prior && (
              <details open={intro}>
                <summary>
                  改动前 · {prior.input && '输入 ' + prior.input + ' · '}
                  {prior.issue ?? JSON.stringify(prior.actual.slice(0, 60))}
                </summary>
                <pre>{prior.source}</pre>
                {prior.writes.length > 0 && <pre>{prior.writes.join('\n')}</pre>}
              </details>
            )}
            {!check ? (
              <p>
                {work.busy
                  ? '正在运行…'
                  : practice
                    ? '试跑只看当前输入。检查固定组会在首次不符时停下。'
                    : '运行后查看输出和每一步的变化。无需输入，程序应正常返回 0。'}
              </p>
            ) : (
              <>
                {practice && (
                  <div className="basics-checks">
                    {trial ? (
                      '自由试跑 · 未检查固定组'
                    ) : (
                      <>
                        <strong>
                          {matched
                            ? '全部 ' + result.checks.length + ' 组输出相符'
                            : result.verdict === 'failed'
                              ? '第 ' + result.checks.length + ' 组未通过'
                              : '原题对照'}
                        </strong>
                        {result.checks.length > 1 && (
                          <div className="condition-controls">
                            查看输入
                            {result.checks.map((item, i) => (
                              <button
                                key={i}
                                aria-pressed={active === i}
                                onClick={() => select({ id: result.id, index: i })}
                              >
                                {item.input}
                                {i === result.checks.length - 1 && result.verdict === 'failed'
                                  ? ' · 未通过'
                                  : ''}
                              </button>
                            ))}
                          </div>
                        )}
                      </>
                    )}
                    <p>本次输入 · {check.input.trim() || '（空）'}</p>
                  </div>
                )}
                <strong role="status" data-testid="basics-verdict">
                  {check.packet.terminal.status !== 'completed'
                    ? '程序未正常结束'
                    : trial
                      ? '试跑输出'
                      : spec.choices
                        ? originalGuess
                          ? guess === spec.choices[0]
                            ? '与预测一致'
                            : '与预测不同'
                          : '本稿实际结果'
                        : !discrepancy
                          ? '输出相符'
                          : diff || (check.expected === '' && !!check.actual)
                            ? '输出不同'
                            : '请检查返回值和终止状态'}
                </strong>
                <pre aria-label="本次实际输出">{check.actual || '（无输出）'}</pre>
                {unit === 'C08' && stage === '1' && (
                  <Link to={path('C08', 'bounds')}>试试三格数组的边界 →</Link>
                )}
                {diff && (
                  <>
                    <p>预期输出</p>
                    <pre>{check.expected || '（无输出）'}</pre>
                    <Difference
                      source={source}
                      range={range}
                      diff={diff}
                      locate={(r) => {
                        const pos = createSourceIndex(source).range(r);
                        if (pos) locate(pos.utf16Range.start, pos.utf16Range.end);
                      }}
                    />
                  </>
                )}
                {output && stage === 'change' && (
                  <p>
                    观察到 {calls} 次非空输出。{calls === 2 ? '次数符合要求。' : '目标是两次。'}
                  </p>
                )}
                {check.expected === '' && check.actual !== '' && !diff && (
                  <p>本组要求完全没有输出，请去掉多余的换行或空白。</p>
                )}
                {hint && !intro && <p role="alert">{hint}</p>}
                {unit === 'C09' && stage === '5' && matched && (
                  <p data-testid="method">
                    {result.checks.every((item) => methodEvidence(item.packet, source, unit))
                      ? '各组均观察到同一函数接收两对输入，两次返回分别送到对应输出列。'
                      : '函数用法未验证。请用同一函数处理两对输入，把返回值直接打印，或先存到变量再打印。复杂表达式需自行核对。'}
                  </p>
                )}
                {!intro && check.packet.terminal.status === 'completed' && (
                  <p>
                    {unit === 'C06' && stage === '4'
                      ? '哪一次判断之后不再累加？回看上一次写入，核对最后加进去的数。'
                      : spec.question}
                  </p>
                )}
                {(unit === 'C06' || unit === 'C07') && stage === '5' && (
                  <p>
                    本组实际执行了{' '}
                    {check.packet.trace?.steps.filter(
                      (s) =>
                        s.kind === 'condition' &&
                        check.packet.nodeMap.some(
                          (n) =>
                            n.nodeId === s.nodeId && n.kind === (unit === 'C06' ? 'for' : 'while'),
                        ),
                    ).length ?? 0}{' '}
                    次 {unit === 'C06' ? 'for' : 'while'} 判断。请结合回放复核过程。
                  </p>
                )}
                {current && current.writes.length > 0 && (
                  <details open={intro || unit === 'C03' || unit === 'C04'}>
                    <summary>实际写入 · 最多显示前 8 次</summary>
                    <pre>{current.writes.join('\n')}</pre>
                  </details>
                )}
                {unit === 'C10' && (stage === '4' || stage === '5') && matched && (
                  <p data-testid="method">
                    {result.checks.every((item) => methodEvidence(item.packet, source, unit))
                      ? '各组都观察到函数经指针交叉写回两个输入对象，再按原变量顺序输出。'
                      : '交换方法未验证。请在函数内通过指针把两个旧值分别写回对方，同分也要写入。返回后再打印原变量。复杂表达式需自行核对。'}
                  </p>
                )}
                {unit === 'C02' && (
                  <p>
                    {stage === '4'
                      ? '先找到写入，再看第一次读取。'
                      : '核对赋值右边读的是哪个变量。相同数字也能直接写出，复制来源需对照源码和写入步骤确认。'}
                  </p>
                )}
                {matched && stage === '4' && (
                  <p>
                    {prior &&
                    prior.input === check.input &&
                    (prior.issue || prior.actual !== check.actual)
                      ? '对照修前记录，指出哪一步改变了结果。'
                      : '本稿达到预期，尚未核对修前错误。'}
                  </p>
                )}
                {unit === 'C02' && id === '5' && matched && (
                  <p data-testid="method">
                    {methodEvidence(check.packet, source, unit)
                      ? '观察到从原变量复制旧值，再改写原变量，最后按旧、新顺序输出。'
                      : '复制方法未验证。请在改号前把原变量的值赋给另一个变量，避免把两个编号直接写成常量。'}
                  </p>
                )}
                {(id === '5' || !spec.start) && (
                  <p>
                    {work.restored
                      ? '本次从草稿恢复。'
                      : stage === 'repeat' && draft
                        ? '本次沿用已保存的第一稿。'
                        : ''}
                    {work.submitted?.outcome === 'blank'
                      ? '仅依据本站操作，无法核实外部帮助。'
                      : '独立完成情况未验证。'}
                  </p>
                )}
                {intro && <p>{spec.question}</p>}
                {unit === 'C02' && stage === '1' && (
                  <>
                    <p>
                      在原稿里，b 只取一次 a 当时的值。之后写入 a 不会改写 b。把初值换成
                      14，比较下面两种写法。
                    </p>
                    <div className="condition-controls">
                      <button onClick={() => compare(copy(10, true))}>对照 · b 直接写 10</button>
                      <button onClick={() => compare(copy(14, true))}>固定值稿 · 改成 14</button>
                      <button onClick={() => compare(copy(14))}>复制稿 · 改成 14</button>
                    </div>
                  </>
                )}
                <Playback
                  guide={{
                    topic: unit + '/' + stage,
                    similar: path(
                      unit,
                      unit === 'C05'
                        ? stage === 'loan'
                          ? 'bus'
                          : 'loan'
                        : stage === 'change'
                          ? '5'
                          : 'change',
                    ),
                    help: async (value) => {
                      if (!(await work.help(value))) return false;
                      note('提示');
                      return true;
                    },
                  }}
                  sample={practice?.cases.find(([value]) => value === check.input)?.[1]}
                  emptyInput={!!practice}
                  count={practice?.counted ? Number(check.input.trim().split(/\s+/)[0]) : undefined}
                  key={result.id + active}
                  frames={unit === 'C09' || unit === 'C10'}
                  pointers={unit === 'C10'}
                  check={check}
                  source={source}
                  locate={locate}
                  events
                />
              </>
            )}
          </section>
        </div>
      )}
      <footer>
        {intro && (
          <Link to={output ? '/c6/start' : path('C01')}>
            {output ? '首次实验 · 试算两笔开销' : '回顾输出与换行'}
          </Link>
        )}
        {reading && <Link to={path('C02')}>先修 · 变量与值复制</Link>}
        {unit === 'C06' && (
          <>
            <Link to="/c6/conditions">先修 · 条件判断</Link>
            <Link to="/lessons/lesson.c6.s5.3.3">教材 5.3.3 · 递增</Link>
          </>
        )}
        {unit === 'C06' && <Link to={path('C07')}>下一课 · while 倒计时</Link>}
        {unit === 'C07' && (
          <>
            <Link to={path('C06')}>先修 · for 循环</Link>
            <Link to={path('C08')}>下一课 · 数组与下标</Link>
          </>
        )}
        {unit === 'C08' && (
          <>
            <Link to={path('C03')}>先修 · 读入</Link>
            <Link to="/c6/conditions">条件判断</Link>
            <Link to={path('C06')}>for 循环</Link>
            <Link to="/lessons/lesson.c6.s10.1.4">教材 10.1.4 · 数组边界</Link>
            {stage === 'bounds' && <Link to={path('C08', '2')}>下一步 · 修改第二格</Link>}
            <Link to={path('C09')}>下一课 · 函数与返回</Link>
          </>
        )}
        {unit === 'C09' && (
          <>
            <Link to={path('C02')}>先修 · 值复制</Link>
            <Link to={path('C04')}>减法</Link>
            <Link to="/c6/conditions">条件判断</Link>
            {stage === '5' && <Link to={path(unit, 'change')}>换个规则 · 电梯</Link>}
            {stage !== 'fact' && <Link to={path(unit, 'fact')}>延伸 · 阶乘</Link>}
            {stage === 'fact' && <Link to={path(unit, 'missing')}>试试缺少基例的版本</Link>}
            <Link to="/lessons/lesson.c6.s9.3.1">教材 9.3.1 · 演示递归</Link>
            <Link to={path('C10')}>下一课 · 指针与写回</Link>
          </>
        )}
        {unit === 'C10' && (
          <>
            <Link to={path('C02')}>先修 · 值复制</Link>
            <Link to={path('C03')}>取地址</Link>
            <Link to={path('C09')}>函数与返回</Link>
            {stage === '1' && <Link to={path(unit, 'copy')}>对照 · 普通副本</Link>}
            {stage === 'copy' && <Link to={path(unit, '2')}>下一步 · 改指向</Link>}
            {stage !== 'expired' && <Link to={path(unit, 'expired')}>地址何时失效？</Link>}
            <Link to="/lessons/lesson.c6.s9.7.3">教材 9.7.3 · 函数间通信</Link>
            <Link to="/lessons/lesson.c6.s10.5">教材 10.5 · 指针操作</Link>
          </>
        )}
        {unit === 'C05' && <Link to={path('C06')}>下一课 · for 循环</Link>}
        {unit === 'C04' && <Link to={path('C03')}>先修 · 读入一个整数</Link>}
        {next && (
          <Link to={next}>{output && stage === '2' ? '下一步 · 自己写一行' : '下一步 →'}</Link>
        )}
        {stage === '5' && unit === 'C02' && (
          <Link to={path(unit, 'repeat')}>保存第一稿后，换成 41 和 6 →</Link>
        )}
        {unit === 'C02' && stage === 'change' && (
          <Link to={path(unit, 'stock')}>学完减法后，从空白重做库存快照</Link>
        )}
        {unit === 'C04' && stage === '5' && (
          <Link to={path('C02', 'stock')}>用减法重做库存快照</Link>
        )}
        {id === '5' && unit !== 'C09' && <Link to={path(unit, 'change')}>换个规则再做</Link>}
        {output ? (
          <Link to={path('C02')}>变量与值复制 →</Link>
        ) : unit === 'C02' ? (
          <>
            <Link to={path('C03')}>读入一个整数 →</Link>
            <Link to="/lessons/lesson.c6.s3.4.1">教材 3.4.1 · int 类型</Link>
          </>
        ) : reading ? (
          <>
            <Link to="/lessons/lesson.c6.s8.6.2">教材 8.6.2 · 数字输入</Link>
            <Link to="/practice/exercise.c6.s2.1">单独提交教材 2.1 练习</Link>
            <Link to={path('C04')}>整数运算 →</Link>
          </>
        ) : (
          unit === 'C04' && <Link to="/c6/conditions">下一课 · 60 分算及格吗？</Link>
        )}
      </footer>
      {(id === '5' || stage === 'change') && (
        <p className="muted">
          {unit === 'C10'
            ? '成绩单 · 试用指针函数调整两项分数。'
            : unit === 'C09'
              ? '成绩单 · 把求平均分的过程写成函数。'
              : unit === 'C07'
                ? '猜数 · 试着限制剩余尝试次数。'
                : unit === 'C08'
                  ? '成绩单 · 用数组保留每个人的分数。'
                  : unit === 'C06'
                    ? '成绩单 · 用循环逐人统计。教材 6.5.1 练习另要求两倍和。'
                    : reading
                      ? '成绩单 · 试着读入一位同学的成绩。'
                      : unit === 'C04'
                        ? '收银台 · 算出优惠前的原价。'
                        : output
                          ? '自由热身 · 把匿名编号和成绩分两行排好。'
                          : '自由热身 · 用两个整数变量保存匿名编号和分数，再分别打印到两行。'}
          可以在<Link to="/custom-code">C 工作台</Link>里试写。
          {(unit === 'C01' || unit === 'C02') && (
            <>
              正式作品把编号和成绩放在同一行，例如 1 60。可先学
              <Link to="/c6/basics/C03">读入整数</Link>。
            </>
          )}
          {unit === 'C04' && <Link to="/c6/projects/P02.1">校园收银单 · 算完原价再试优惠</Link>}
          {unit === 'C07' && <Link to="/c6/projects/P03.1">有限次猜数 · 命中就停</Link>}
          {unit !== 'C04' && unit !== 'C07' && (
            <Link
              to={
                '/c6/projects/P01.' +
                { C01: 1, C02: 1, C03: 1, C05: 2, C06: 3, C08: 4, C09: 5, C10: 6 }[unit]
              }
            >
              打开成绩管理作品
            </Link>
          )}
        </p>
      )}
    </article>
  );
}

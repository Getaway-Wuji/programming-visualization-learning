import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { CodeEditor, type CodeEditorHandle } from '../components/CodeEditor';
import { useLearning } from '../learning/react';
import { useUnsavedChanges } from '../workbench/use-unsaved-changes';
import { practiceName } from '../learning/practice-names';
import { firstDifference } from '../practice/difference';
import {
  routeSteps,
  shortRoutes,
  summary,
  type Draft,
  type Experiment,
  type Step,
  type Language,
} from './catalog';
import type { Task } from './lessons';
import './studio.css';

export function StudioLinks({ language, drafts }: { language: Language; drafts?: Draft[] }) {
  const route = shortRoutes[language];
  const steps = routeSteps(language);
  return (
    <section className="studio-index" aria-label="分步动手">
      <h2>分步动手</h2>
      <p>从预测到独立编程，任选一步开始。这里单独存稿，不计教材进度和奖励。</p>
      {route.units.map((unit, i) => (
        <div key={unit}>
          <strong>{unit}</strong>
          {steps
            .filter((s) => s.unit === i)
            .map((s) => (
              <Link key={s.id} to={s.path} aria-label={s.title}>
                {s.title.split(' · ')[1]}
              </Link>
            ))}
        </div>
      ))}
      <div>
        <Link to={steps[15].path}>{steps[15].title}</Link>
      </div>
      {drafts?.some((d) => d.experiment) && (
        <details open>
          <summary>动手记录与复习</summary>
          {steps.map((s) => {
            const exp = drafts.find((d) => d.documentId === s.id)?.experiment;
            return exp ? (
              <p key={s.id}>
                <Link to={s.path}>{s.title}</Link> · {summary(s, exp)}
                {exp.failedCase > 0 ? ' · 上次出错在第 ' + exp.failedCase + ' 组' : ''}
              </p>
            ) : null;
          })}
        </details>
      )}
    </section>
  );
}
export interface Run {
  output: string;
  fault?: string;
  observation?: string;
  end: number;
  cursor?: number;
  accept?: () => void;
  mismatch?: string;
  replay: (cursor: number, seek: (n: number) => void) => ReactNode;
}
interface Props {
  step: Step;
  template?: string;
  task: Task;
  draft?: Draft;
  epoch: number;
  writable: boolean;
  database?: {
    dirty: boolean;
    changed: boolean;
    reset: () => void;
    preview: (input: string) => ReactNode;
  };
  execute: (
    source: string,
    input: string,
    revision: string,
    group: number,
    locate: (start: number, end: number) => void,
  ) => Promise<Run>;
  cancel: () => void;
  save: (text: string, exp: Experiment, revision: number | null) => Promise<Draft>;
}
function errorText(e: unknown) {
  const code = e instanceof Error ? e.message : '';
  switch (code) {
    case 'S_REVISION_CONFLICT':
      return '另一页面更新了草稿。请复制当前修改后重新打开。';
    case 'E_DEADLINE':
      return '运行超时，试试更小的输入。';
    case 'E_CANCELLED':
      return '已取消。';
    case 'E_MODULE_LOAD':
    case 'E_WORKER_FAILURE':
      return '执行环境暂不可用，检查连接后重试。';
    case 'E_SOURCE_LIMIT':
    case 'E_INPUT_LIMIT':
      return '代码或输入超过运行限制。';
    default:
      return '请检查输入和本机存储空间后重试。' + code;
  }
}
type Trial = Run & { input: string; want?: string; problem?: string };
const visible = (s: string) => JSON.stringify(s);
function predictionText(guess: string, output: string) {
  if (!guess) return '已跳过预测';
  const d = firstDifference(guess.replace(/\n$/u, ''), output.replace(/\n$/u, ''), 'python');
  return d
    ? '第 ' +
        d.position +
        ' 个字符不同，预测 ' +
        visible(d.expected ?? '已结束') +
        '，实际 ' +
        visible(d.actual ?? '已结束') +
        '。'
    : '预测与输出一致。';
}
export function Studio({
  step,
  task,
  template,
  database,
  draft,
  execute,
  cancel,
  save,
  writable,
  epoch,
}: Props) {
  const { service } = useLearning();
  const { language, level, unit } = step,
    route = shortRoutes[language],
    steps = routeSteps(language);
  const next = steps[steps.findIndex((s) => s.id === step.id) + 1] ?? steps[route.variant * 5 + 4];
  const [initial] = useState<Experiment>(() => ({
    input: task.input ?? task.checks[0][0],
    prediction: '',
    help: 0,
    result: 'none',
    failedCase: 0,
  }));
  const [source, setSource] = useState(draft?.source ?? task.source);
  const [exp, setExp] = useState(draft?.experiment ?? initial);
  const [saved, setSaved] = useState(draft);
  const [trials, setTrials] = useState<Trial[]>([]);
  const [index, select] = useState(0),
    [cursor, seek] = useState(0);
  const [busy, setBusy] = useState(''),
    [saving, setSaving] = useState(false),
    [error, setError] = useState('');
  const [showTemplate, toggleTemplate] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const editor = useRef<CodeEditorHandle>(null);
  const token = useRef(0);
  const invalidate = useCallback(() => {
    token.current++;
    cancel();
  }, [cancel]);
  useEffect(() => {
    const off = service.subscribeSessionInvalidation(invalidate);
    return () => {
      off();
      invalidate();
    };
  }, [service, invalidate]);
  const dirty =
    database?.dirty ||
    source !== (saved?.source ?? task.source) ||
    JSON.stringify(exp) !== JSON.stringify(saved?.experiment ?? initial);
  useUnsavedChanges(dirty);
  function change(text: string, patch: Partial<Experiment> = {}) {
    invalidate();
    setBusy('');
    setTrials([]);
    setError('');
    // A paste may still be queued in React when the input field fires.
    setSource(Object.keys(patch).length ? (editor.current?.text() ?? text) : text);
    setExp((old) => ({ ...old, ...patch, result: old.result === 'none' ? 'none' : 'changed' }));
  }
  async function store(data: Experiment) {
    if (!writable) return;
    setSaving(true);
    setError('');
    try {
      const d = await save(source, data, saved?.revision ?? null);
      if (service.getState().sessionEpoch === epoch) setSaved(d);
    } catch (e) {
      setError('尚未保存。' + errorText(e));
    } finally {
      setSaving(false);
    }
  }
  function assist() {
    const data = {
      ...exp,
      help: exp.help + 1,
      result: exp.result === 'passed' ? ('changed' as const) : exp.result,
    };
    setExp(data);
    setShowHelp(true);
    void store(data);
  }
  const trial = trials[index];
  function choose(rows: Trial[], i: number) {
    select(i);
    seek(rows[i].end);
  }
  async function run(check: boolean) {
    const key = ++token.current,
      revision = crypto.randomUUID();
    const current = () => key === token.current && service.getState().sessionEpoch === epoch;
    setTrials([]);
    setError('');
    const cases = check && level !== 1 ? task.checks : [[exp.input, undefined] as const];
    const results: Trial[] = [];
    try {
      for (const [input, want] of cases) {
        setBusy(check ? '核查 ' + (results.length + 1) + ' / ' + cases.length : '试运行中');
        const r = await execute(
          source,
          input,
          revision,
          want === undefined ? -1 : results.length,
          (start, end) => editor.current?.select(start, end),
        );
        if (!current()) return;
        if (!check) r.accept?.();
        const diff = want !== undefined ? firstDifference(want, r.output, 'python') : null;
        const problem =
          r.fault ??
          (diff ? r.mismatch : undefined) ??
          (diff
            ? '第 ' +
              diff.position +
              ' 个字符不同，预期 ' +
              visible(diff.expected ?? '已结束') +
              '，实际 ' +
              visible(diff.actual ?? '已结束') +
              '。'
            : check && level !== 1
              ? r.observation
              : undefined);
        results.push({ ...r, input, want, problem });
        if (problem) break;
      }
      const failed = results.findIndex((r) => r.problem);
      setTrials(results);
      choose(results, failed < 0 ? 0 : failed);
      if (check) {
        const data: Experiment = {
          ...exp,
          result: failed < 0 ? 'passed' : 'failed',
          failedCase: level === 1 ? 0 : failed < 0 ? exp.failedCase : failed + 1,
        };
        setExp(data);
        await store(data);
      }
    } catch (e) {
      if (current()) setError(errorText(e));
    } finally {
      if (current()) setBusy('');
    }
  }
  const locked = !!busy || saving;
  const historical = !!database && trial && cursor !== trial.end;
  return (
    <>
      <header className="python-title">
        <div>
          <small>
            {route.name} · {step.title}
          </small>
          <h1 tabIndex={-1}>{task.title}</h1>
        </div>
        <Link to={'/' + language}>返回课程目录</Link>
      </header>
      <div className="python-work-grid studio-work">
        <aside className="python-sheet python-task">
          <p>{task.goal}</p>
          {database && (
            <>
              <p>books 的 id 是书号，stock 是库存。loans 的 rid 是借阅编号，book 是书号。</p>
              <button
                className="button button-small mysql-jump"
                onClick={() => editor.current?.focus()}
              >
                去写 SQL
              </button>
              {database.preview(exp.input)}
            </>
          )}
          {task.observe && (
            <details>
              <summary>怎样核对这一步？</summary>
              <p>{task.observe}</p>
            </details>
          )}
          {language === 'python' && unit === 2 && (
            <details>
              <summary>如何核对切片来源？</summary>
              <p>
                核查能看到两个名字共享写入，也能看到写入前有等值的切片副本。轨迹没有标出副本来自哪张表。回到切片前，找出代码里方括号左边的名字，再核对它的列表编号是否和被改的表相同。
              </p>
            </details>
          )}
          {template && (
            <>
              <div className="python-actions">
                <button
                  disabled={locked}
                  aria-expanded={showTemplate}
                  onClick={() => {
                    if (!showTemplate && !exp.help) {
                      const data = {
                        ...exp,
                        help: 1,
                        result: exp.result === 'passed' ? ('changed' as const) : exp.result,
                      };
                      setExp(data);
                      void store(data);
                    }
                    toggleTemplate(!showTemplate);
                  }}
                >
                  {showTemplate ? '收起入口模板' : '查看入口模板（记求助）'}
                </button>
              </div>
              {showTemplate && (
                <div>
                  <p>
                    程序从 main 方法开始。在它的大括号内，用 in.nextInt() 读整数。public class Main
                    是单文件入口。
                  </p>
                  <pre>{template}</pre>
                  <div className="python-actions">
                    {!source ? (
                      <button
                        disabled={locked}
                        onClick={() => {
                          change(template);
                          toggleTemplate(false);
                        }}
                      >
                        填入空白编辑器
                      </button>
                    ) : source === template ? (
                      <button
                        disabled={locked}
                        onClick={() => {
                          change('');
                          toggleTemplate(false);
                        }}
                      >
                        退出模板，返回空白
                      </button>
                    ) : (
                      <p>保留当前代码。需使用模板时，请先自行清空编辑器。</p>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
          {level === 1 && (
            <label className="python-stdin">
              <span>对照当前输入 {visible(exp.input)}，末尾换行可省略。</span>
              <br />
              我的预测（可跳过）
              <textarea
                rows={2}
                maxLength={256}
                value={exp.prediction}
                onChange={(e) => change(source, { prediction: e.target.value })}
              />
            </label>
          )}
          <div className="python-actions">
            {exp.help > 0 && (
              <button onClick={() => setShowHelp(!showHelp)}>
                {showHelp ? '收起提示' : '回看提示'}
              </button>
            )}
            {exp.help < task.hints.length && (
              <button disabled={locked} onClick={assist}>
                提示 {exp.help + 1} / 3
              </button>
            )}
          </div>
          {showHelp && task.hints.slice(0, exp.help).map((h) => <p key={h}>{h}</p>)}
          {level !== 1 && (
            <details>
              <summary>输入与输出示例</summary>
              <p>先读输入，再看输出。引号标出边界，{'\\n'} 表示换行。</p>
              <pre>
                {task.checks
                  .slice(0, 2)
                  .map(([i, o]) => visible(i) + ' → ' + visible(o))
                  .join('\n')}
              </pre>
            </details>
          )}
          <p>
            <Link to={next.path}>
              {level ? '下一步' : '独立变式'} · {next.title}
            </Link>
          </p>
          <details>
            <summary>回顾与教材练习</summary>
            <p>教材题另存草稿，按原题判分。</p>
            {route.topics[unit === 3 ? route.variant : unit].map((id, i) => (
              <p key={id}>
                <Link to={'/' + language + '/practice/' + id}>
                  教材题 ·{' '}
                  {practiceName(id, route.units[unit === 3 ? route.variant : unit] + ' ' + (i + 1))}
                </Link>
              </p>
            ))}
            <Link to={'/' + language + '/review'}>复盘与错题</Link>
          </details>
        </aside>
        <div className="python-work">
          <section className="python-sheet">
            <div className="python-actions">
              <button
                className="button button-primary"
                disabled={locked || historical}
                onClick={() => void run(false)}
              >
                {database ? '运行 SQL' : '运行代码'}
              </button>
              <button disabled={locked || historical} onClick={() => void run(true)}>
                {level === 1 ? '对照预测' : '核查任务'}
              </button>
              {busy && (
                <button
                  onClick={() => {
                    invalidate();
                    setBusy('');
                    setError('已取消。');
                  }}
                >
                  取消
                </button>
              )}
              <button
                disabled={locked || !writable || (!dirty && !!saved)}
                onClick={() => void store(exp)}
              >
                保存草稿
              </button>
            </div>
            {historical && <p>回放只移动观察位置。回到末步再运行，保存的是试跑库的当前状态。</p>}
            <p role="status" data-testid="experiment-status">
              {busy || summary(step, exp)} ·{' '}
              {saving
                ? '保存中'
                : !writable
                  ? '档案只读，仅临时试验'
                  : dirty
                    ? '尚未保存'
                    : saved
                      ? '已保存到本机'
                      : '起始稿'}
            </p>
            {error && <p role="alert">{error}</p>}
            <CodeEditor
              label={route.name + ' 代码'}
              dialect={language}
              ref={editor}
              value={source}
              onChange={(text) => change(text)}
            />
            <label className="python-stdin">
              {database
                ? '试跑库初始数据 · 前三个数依次是 1、2、3 号书的库存（0 至 9），后面是最多六笔借阅的书号。'
                : '运行输入'}
              <textarea
                aria-label="运行输入"
                spellCheck={false}
                rows={3}
                disabled={database?.changed}
                value={exp.input}
                onChange={(e) => change(source, { input: e.target.value })}
              />
            </label>
            {language === 'python' && unit === 0 && (
              <div className="python-actions">
                <button onClick={() => change(source, { input: '\n' })}>试一行空行</button>
                <button onClick={() => change(source, { input: '' })}>试无输入</button>
                <span>
                  {exp.input === ''
                    ? '没有输入（EOF）'
                    : exp.input === '\n'
                      ? '一个空行'
                      : '保留首尾空格'}
                </span>
              </div>
            )}
            {database ? (
              <>
                <p>
                  运行 SQL 会更新试跑库，核查在独立副本进行。保存、求助和核查保留
                  SQL、初始数据及当前库，含未结束的事务。请用虚构数据。
                </p>
                {database.changed && (
                  <button
                    disabled={locked || historical}
                    onClick={() => {
                      if (
                        window.confirm(
                          '恢复初始数据会丢弃试跑库中的更改和未结束事务，保留 SQL。确认重置吗？',
                        )
                      ) {
                        database.reset();
                        change(source);
                      }
                    }}
                  >
                    重置试跑库并保留 SQL
                  </button>
                )}
              </>
            ) : (
              <small>
                {level === 1
                  ? '运行和对照都用当前输入。'
                  : '运行用上方输入。核查用 ' + task.checks.length + ' 组任务数据。'}
                保存、求助和核查会在本机保留代码、输入与记录。请用虚构数据。
              </small>
            )}
          </section>
          {trial && (
            <section className="python-sheet" data-testid="trial">
              <h2>
                {level === 1 ? '预测与执行' : trial.want === undefined ? '试运行' : '任务核查'} · 第{' '}
                {index + 1} 组
              </h2>
              {trials.length > 1 && (
                <div className="python-actions">
                  {trials.map((r, i) => (
                    <button key={i} aria-pressed={i === index} onClick={() => choose(trials, i)}>
                      {i + 1} {r.problem ? '未通过' : '通过'}
                    </button>
                  ))}
                </div>
              )}
              {trial.problem && <p role="alert">{trial.problem}</p>}
              <p>
                输入 {visible(trial.input)}
                {trial.want !== undefined && ' · 预期 ' + visible(trial.want)}
              </p>
              {level === 1 && (
                <p role="status">
                  我的预测 {visible(exp.prediction)} ·{' '}
                  {trial.fault
                    ? '程序报错，无法对照。'
                    : predictionText(exp.prediction, trial.output)}
                </p>
              )}
              <pre data-testid="trial-output">{trial.output || '（无输出）'}</pre>
              {trial.cursor !== undefined && (
                <button onClick={() => seek(trial.cursor!)}>定位关键一步</button>
              )}
            </section>
          )}
          {trial && !trial.problem && exp.result === 'passed' && (
            <Link to={next.path}>接着练 · {next.title}</Link>
          )}
          {trial?.replay(cursor, seek)}
          {exp.failedCase > 0 && (
            <p>
              上次出错的第 {exp.failedCase} 组 · 输入{' '}
              {visible(task.checks[exp.failedCase - 1]?.[0] ?? '')}。
              {exp.result === 'passed' ? '本稿已重新通过。' : '修正后再核查。'}
            </p>
          )}
        </div>
      </div>
    </>
  );
}

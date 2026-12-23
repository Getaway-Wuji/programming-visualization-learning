import { ExecutionButton } from '../components/ExecutionButton';
import { revealCode } from '../workbench/reveal-code';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { useLearning } from '../learning/react';
import { useUnsavedChanges } from '../workbench/use-unsaved-changes';
import { CsharpPlayer } from '../engine/csharp-player';
import {
  csharpPositions,
  explainCsharp,
  type CsharpRequest,
  type CsharpResponse,
} from '../engine/csharp-protocol';
import type { CsharpDraftInput, CsharpDraft } from '../storage/csharp-course';
import { createClient } from './runtime';
import { Player, type Run } from './Player';
import { Stages } from './CoursePage';
import { useBook, Links, Help, practicePath, examplePath, type Book } from './book';
import { csharpExercise, csharpFreeDocument } from './records';
import { csharpPackageRef, type CsharpLesson, type Stage } from './identities';
const Blocks = lazy(() => import('./Blocks'));
const fallback = 'using System;\nint a = 2;\nint b = 3;\nConsole.WriteLine("合计" + (a + b));';
const reasons: Record<string, string> = {
  comment: '注释',
  array: '数组',
  namespace: '命名空间',
  method: '附加方法',
  var: 'var 类型推断',
  checked: '溢出检查',
  for: 'for 循环',
  jump: '跳转或返回',
  conditional: '条件表达式',
  null: '空引用',
};
export default function Workbench() {
  const { lessonId, profileId } = useParams();
  const [params] = useSearchParams();
  const id = profileId ? csharpExercise(profileId)?.lesson : lessonId;
  const { resource, loading } = useBook(id);
  const { state, service } = useLearning();
  const step = params.get('step');
  const doc = profileId ?? (id ? id + (step ? '.' + step.toLowerCase() : '') : csharpFreeDocument);
  const [result, set] = useState<{ doc: string; draft: CsharpDraft | null; failed?: boolean }>();
  const epoch = state.sessionEpoch;
  useEffect(() => {
    let live = true;
    void service.readCsharpDraft(doc, epoch).then(
      (draft) => {
        if (live) set({ doc, draft });
      },
      () => {
        if (live) set({ doc, draft: null, failed: true });
      },
    );
    return () => {
      live = false;
    };
  }, [service, doc, epoch]);
  if (!resource) return loading;
  const { lesson, book } = resource;
  const stage = (lesson?.path ?? lesson?.project?.steps)?.find((a) => a.id === step);
  if (
    ((profileId || lessonId) && !lesson?.example) ||
    (profileId && profileId !== lesson?.exercise?.id) ||
    (step && (!stage || stage.exercise || profileId))
  )
    return (
      <>
        <Links />
        <p role="alert">找不到这个活动，请从目录重新进入。</p>
      </>
    );
  if (!result || result.doc !== doc) return <p>正在读取草稿…</p>;
  return (
    <Editor
      key={doc}
      {...result}
      book={book}
      lesson={lesson}
      stage={stage}
      practice={!!profileId}
    />
  );
}
function Editor({
  doc,
  draft,
  failed,
  book,
  lesson,
  stage,
  practice,
}: {
  doc: string;
  draft: CsharpDraft | null;
  failed?: boolean;
  book: Book;
  lesson?: CsharpLesson;
  stage?: Stage;
  practice: boolean;
}) {
  const { state, service } = useLearning();
  const exercise = practice ? lesson?.exercise : undefined;
  const example = lesson?.example;
  const stages = lesson?.path ?? lesson?.project?.steps;
  const position = stage && stages ? stages.indexOf(stage) : -1;
  const title = exercise?.title ?? (stage ? stage.task : example?.title) ?? '自由编程';
  const source = exercise?.starter ?? stage?.starter ?? example?.source ?? fallback;
  const input = exercise?.sample.input ?? stage?.input ?? example?.sample.input ?? '';
  const [form, set] = useState<CsharpDraftInput>(
    () =>
      draft ?? {
        source,
        input,
        note: '',
        sync: 'code',
        entry: null,
        sourceRevision: crypto.randomUUID(),
        assistance: 'independent',
      },
  );
  const [saved, remember] = useState(draft);
  const [client] = useState(createClient);
  const [busy, wait] = useState(false);
  const [saving, pending] = useState(false);
  const [message, tell] = useState('');
  const [info, report] = useState('');
  const [analysis, blocks] = useState<CsharpResponse | null>(null);
  const [changed, mark] = useState(false);
  const [run, show] = useState<Run | null>(null);
  const [result, display] = useState<CsharpResponse>();
  const editor = useRef<HTMLTextAreaElement>(null);
  const sequence = useRef(0);
  const epoch = state.sessionEpoch;
  const generation = state.snapshot?.meta.generation ?? 'temporary';
  const dirty =
    form.source !== (saved?.source ?? source) ||
    form.input !== (saved?.input ?? input) ||
    form.note !== (saved?.note ?? '');
  useUnsavedChanges(dirty || changed);
  useEffect(
    () => () => {
      sequence.current++;
      client.invalidate();
    },
    [client, epoch, generation],
  );
  useEffect(
    () =>
      service.subscribeArchiveChanges(() => {
        sequence.current++;
        client.invalidate();
        display(undefined);
        show(null);
        wait(false);
        tell('另一页面更新了本地记录。请重新运行当前代码。');
      }),
    [client, service],
  );
  function invalidate() {
    resetRun(false);
  }
  function resetRun(review: boolean) {
    sequence.current++;
    client.invalidate();
    // Revisiting another case uses the same submission. Keep its case buttons
    // mounted for keyboard users, but discard the old player immediately.
    if (!review) display(undefined);
    show(null);
    wait(false);
    tell('');
  }
  function update(change: Partial<CsharpDraftInput>) {
    invalidate();
    report('');
    set((prev) => ({
      ...prev,
      ...change,
      ...(change.source !== undefined
        ? {
            sync: change.sync ?? 'code',
            entry: change.entry ?? null,
            sourceRevision: crypto.randomUUID(),
          }
        : {}),
    }));
  }
  function locate(a: number, b: number) {
    const map = csharpPositions(form.source);
    const element = editor.current;
    if (element) revealCode(element, map.get(a)?.offset ?? 0, map.get(b)?.offset ?? 0);
  }
  async function save(force = false) {
    pending(true);
    report('');
    try {
      const { source, input, assistance, entry, sync, note, sourceRevision } = form;
      const revision = force
        ? (await service.readCsharpDraft(doc, epoch))?.revision
        : saved?.revision;
      const next = await service.saveCsharpDraft(
        doc,
        { source, input, assistance, entry, sync, note, sourceRevision },
        revision ?? null,
        epoch,
      );
      remember(next);
      report('草稿和笔记已保存');
    } catch (e) {
      report(
        (e as { code?: string }).code === 'S_REVISION_CONFLICT'
          ? '另一页面已保存新版本。当前修改已保留。'
          : '保存失败，当前内容仍在。请检查存储空间后重试。',
      );
    } finally {
      pending(false);
    }
  }
  async function act(mode: 'execute' | 'judge' | 'analyze', group?: number, proposal?: string) {
    resetRun(group !== undefined);
    const seq = sequence.current;
    const binding = {
      packageRef: csharpPackageRef,
      document: doc,
      generation,
      epoch: String(epoch),
    } as const;
    const common = {
      language: 'csharp',
      edition: '9',
      version: '1.0.0',
      runId: crypto.randomUUID(),
      source: proposal ?? form.source,
      sourceRevision: proposal === undefined ? form.sourceRevision : crypto.randomUUID(),
    } as const;
    const req: CsharpRequest =
      mode === 'judge'
        ? { ...common, operation: mode, profile: doc, reviewCase: group ?? 0 }
        : mode === 'execute'
          ? { ...common, operation: mode, input: form.input }
          : { ...common, operation: mode };
    wait(true);
    try {
      const response = await client.run(req, binding);
      if (seq !== sequence.current) return;
      if (mode === 'analyze') {
        const e = response.edit;
        if (!e?.mappable) {
          tell(
            response.diagnostic
              ? explainCsharp(response.diagnostic, common.source)
              : '这段程序含' +
                  (reasons[e?.reason ?? ''] ?? '无法转换的写法') +
                  '，请在代码区编辑。原代码已保留。',
          );
          return;
        }
        if (proposal === undefined) {
          blocks(response);
          return;
        }
        if (e.entry !== analysis?.edit?.entry) {
          tell('入口发生了改变，请保留原来的程序入口。');
          return;
        }
        blocks(null);
        mark(false);
        update({ source: proposal, entry: e.entry, sync: 'blocks' });
        return;
      }
      const actual =
        req.operation === 'judge' && response.replay
          ? client.judgeInput(doc, group ?? 0)
          : form.input;
      if (response.replay)
        show({
          response,
          request: req,
          binding,
          input: actual,
          player: new CsharpPlayer(response, actual),
        });
      display(response);
      if (group === undefined && response.judgement?.complete && state.capabilities.learning) {
        try {
          await service.recordCsharpJudge(doc, response, epoch, req, binding, form.assistance);
          if (seq === sequence.current) tell('本次判题已保存');
        } catch {
          if (seq === sequence.current) tell('判题记录未保存。当前代码仍在，请重新提交。');
        }
      }
    } catch {
      if (seq === sequence.current) tell('运行未完成，请检查连接、代码长度和循环，再重试。');
    } finally {
      if (seq === sequence.current) wait(false);
    }
  }
  const judge = result?.judgement;
  const selected = judge?.cases.find((entry) => entry.index === judge.reviewCase);
  const diagnostic = result?.diagnostic ?? result?.replay?.terminal.diagnostic;
  const output = result?.replay?.trace.steps
    .flatMap((step) => step.changes.filter((x) => x[0] === 'output'))
    .at(-1)?.[2];
  const helpId = exercise?.id ?? stage?.id;
  return (
    <div className="cs-page">
      <Links lesson={lesson} />
      <h1 tabIndex={-1}>{title}</h1>
      {exercise ? (
        <section className="cs-brief">
          <p>
            {exercise.goal}。{exercise.operations}
          </p>
          <p>
            <strong>输入 </strong>
            {exercise.inputRule}
          </p>
          <p>
            <strong>输出 </strong>
            {exercise.outputRule}
          </p>
          <details>
            <summary>公开样例与 {exercise.groups} 组检查要求</summary>
            <p>{exercise.policy}</p>输入<pre>{exercise.sample.input}</pre>输出
            <pre>{exercise.sample.stdout}</pre>
          </details>
        </section>
      ) : example ? (
        stage ? (
          <p>
            {lesson?.project ? lesson.project.title + ' · ' : ''}第 {position + 1} 步 ·{' '}
            {stage.level ?? ['预测', '修改', '补全', '调错', '独立练习'][position]}。
            {position === 0
              ? '先把猜想记在「学习笔记与预测」中，再运行核对。'
              : position === 3
                ? '先运行找出差异，再用上一步回看出错前的值。'
                : stage.input
                  ? '核对试运行输入，再运行并对照输出。'
                  : '运行后，逐步查看每个值的变化。'}
          </p>
        ) : (
          <p>
            {example.inputRule} {example.observe}
          </p>
        )
      ) : (
        <p>
          可以用顶层语句或 Program 类的 Main 方法。用 Console.ReadLine()
          读取一行，Console.WriteLine() 输出一行。
        </p>
      )}
      {helpId && (
        <Help
          key={helpId}
          id={helpId}
          book={book}
          assisted={(level) =>
            set((prev) => ({
              ...prev,
              assistance: prev.assistance === 'solution' ? 'solution' : level,
            }))
          }
        />
      )}
      <div className="cs-columns">
        <section className="cs-sheet">
          <div className="cs-tools">
            <h2>程序.cs</h2>
            {!analysis && (
              <button onClick={() => void act('analyze')} disabled={busy}>
                转为积木
              </button>
            )}
            <button
              disabled={busy || !!analysis}
              onClick={() => {
                if (!dirty || confirm('用起始代码和输入替换当前内容？')) update({ source, input });
              }}
            >
              还原起稿
            </button>
          </div>
          {analysis ? (
            <Suspense fallback={<p>正在打开积木…</p>}>
              <Blocks
                analysis={analysis}
                source={form.source}
                dirty={mark}
                busy={busy}
                close={() => {
                  if (!changed || confirm('放弃积木改动，保留原代码？')) {
                    invalidate();
                    blocks(null);
                    mark(false);
                  }
                }}
                apply={(code) => act('analyze', undefined, code)}
              />
            </Suspense>
          ) : (
            <>
              <textarea
                ref={editor}
                aria-label="C# 代码"
                className="cs-code"
                value={form.source}
                onChange={(e) => update({ source: e.target.value })}
                spellCheck={false}
                autoCapitalize="off"
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && e.ctrlKey) {
                    e.preventDefault();
                    void act('execute');
                  }
                }}
              />
              <label>
                试运行输入 · 每行一项
                <textarea
                  aria-label="试运行输入"
                  rows={Math.min(6, Math.max(2, form.input.split('\n').length))}
                  value={form.input}
                  onChange={(e) => update({ input: e.target.value })}
                />
              </label>
            </>
          )}
          <div className="cs-tools">
            {!analysis && (
              <>
                <ExecutionButton
                  busy={busy}
                  className="button button-primary"
                  onClick={() => void act('execute')}
                >
                  运行
                </ExecutionButton>
                {exercise && (
                  <ExecutionButton
                    busy={busy}
                    className="button button-primary"
                    onClick={() => void act('judge')}
                  >
                    提交判题
                  </ExecutionButton>
                )}
              </>
            )}
            {busy && <button onClick={invalidate}>取消运行</button>}
            <ExecutionButton
              busy={saving}
              disabled={!!analysis || !state.capabilities.learning}
              onClick={() => void save()}
            >
              保存草稿
            </ExecutionButton>
            {dirty && <small>有未保存修改</small>}
          </div>
          {info && (
            <p role="status">
              {info}
              {info.includes('另一页面') && (
                <button
                  onClick={() => {
                    if (confirm('用本页内容覆盖刚保存的版本？')) void save(true);
                  }}
                >
                  确认覆盖
                </button>
              )}
            </p>
          )}
          {(failed || !state.capabilities.learning) && (
            <p role="alert">当前无法读取本地草稿，请先保留代码再重试。</p>
          )}
          <details>
            <summary>学习笔记与预测</summary>
            <textarea
              aria-label="学习笔记"
              rows={4}
              value={form.note}
              onChange={(e) => {
                set({ ...form, note: e.target.value });
                report('');
              }}
              placeholder="写下你的预测，和草稿一起保存。"
            />
          </details>
        </section>
        <section className="cs-sheet" aria-label="运行与判题">
          <h2>运行与判题</h2>
          <div role="status" aria-atomic="true">
            {busy ? (
              '运行中…'
            ) : judge ? (
              <>
                {' '}
                <h3>
                  {judge.passed
                    ? judge.cases.length + ' 组全部通过'
                    : judge.complete
                      ? '还有未通过的检查'
                      : '检查未完成'}
                </h3>
                {selected && (
                  <span>
                    当前复盘第 {selected.index + 1} 组 · {selected.passed ? '通过' : '未通过'}
                  </span>
                )}
              </>
            ) : result && !diagnostic ? (
              result.replay?.terminal.status === 'completed' ? (
                '运行完成，请查看最终输出。'
              ) : (
                '运行停止，请检查代码与输入。'
              )
            ) : null}
          </div>
          {message && <p role="status">{message}</p>}
          {!result && !busy && !message && (
            <p>点运行或按 Ctrl + Enter，在这里查看输出，再逐步观察每个值的变化。</p>
          )}
          {!busy && diagnostic && (
            <p role="alert">
              {explainCsharp(diagnostic, form.source)} <code>{diagnostic.code}</code>{' '}
              <button onClick={() => locate(diagnostic.byteRange.start, diagnostic.byteRange.end)}>
                定位代码
              </button>
            </p>
          )}
          {judge && (
            <>
              <div className="cs-tools">
                {judge.cases.map((g) => (
                  <ExecutionButton
                    busy={busy}
                    key={g.index}
                    aria-pressed={judge.reviewCase === g.index}
                    onClick={() => void act('judge', g.index)}
                  >
                    复盘第 {g.index + 1} 组 ·{' '}
                    {g.passed
                      ? '通过'
                      : g.reason === 'goal-unmet'
                        ? '检查操作'
                        : g.reason === 'wrong-output'
                          ? '输出不符'
                          : '运行出错'}
                  </ExecutionButton>
                ))}
              </div>
              {run && (
                <>
                  <p>第 {judge.reviewCase + 1} 组输入</p>
                  <pre>{run.input}</pre>
                </>
              )}
            </>
          )}
          {run ? (
            <>
              <h3>
                {result?.replay?.terminal.status === 'completed' ? '最终输出' : '停止前的输出'}
              </h3>
              <pre data-testid="cs-output">{typeof output === 'string' ? output : '没有输出'}</pre>
              <Player
                key={run.request.runId}
                run={run}
                title={title}
                note={form.note}
                locate={locate}
              />
            </>
          ) : (
            result && <p>没有可回放的步骤。</p>
          )}
        </section>
      </div>
      {lesson?.exercise && (
        <div className="cs-tools">
          <Link to={practice ? examplePath(lesson.lesson) : practicePath(lesson.exercise.id)}>
            {practice ? '回到示例' : '去练习 · ' + lesson.exercise.title}
          </Link>
        </div>
      )}
      {lesson && <Stages lesson={lesson} />}
      <details>
        <summary>哪些 C# 代码可以运行或转成积木？</summary>
        <p>
          {book.scope} 支持 int、bool、string、一维 int
          数组、条件、循环和部分静态方法。金额请用整数分。
        </p>
        <p>
          积木保留顶层或无参 Main 入口，支持显式声明、赋值、表达式、if、while 和 Console
          读写。命名空间、额外方法、注释、数组与 for 等请用代码编辑。
        </p>
      </details>
    </div>
  );
}

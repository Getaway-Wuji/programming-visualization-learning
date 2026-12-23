import { ExecutionButton } from '../components/ExecutionButton';
import { revealCode } from '../workbench/reveal-code';
import { stageStart } from './stages';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { useLearning } from '../learning/react';
import { useUnsavedChanges } from '../workbench/use-unsaved-changes';
import { goPositions, explainGo, decode } from './positions';
import { GoClient, acceptedGoExecution } from '../engine/go-client';
import type { GoResult } from '../engine/go-protocol';
import { goPackageRef } from './records';
import type { GoDraftInput, GoDraft } from '../storage/go-course';

import { Player, type Run } from './Player';
import { Stages } from './CoursePage';
import { useBook, Links, Help, practicePath, examplePath, type Book } from './book';
import { goExercise, goFreeDocument } from './records';
import { type GoLesson, type Stage } from './identities';
const Blocks = lazy(() => import('./Blocks'));
const fallback =
  'package main\n\nimport "fmt"\n\nfunc main() {\n    seconds := 9\n    seconds = seconds + 3\n    fmt.Println(seconds)\n}\n';
export default function Workbench() {
  const { lessonId, profileId } = useParams();
  const [params] = useSearchParams();
  const id = profileId ? goExercise(profileId)?.lesson : lessonId;
  const { resource, loading } = useBook(id);
  const { state, service } = useLearning();
  const step = params.get('step');
  const doc = profileId ?? (id ? id + (step ? '.' + step.toLowerCase() : '') : goFreeDocument);
  const [result, set] = useState<{ doc: string; draft: GoDraft | null; failed?: boolean }>();
  const epoch = state.sessionEpoch;
  useEffect(() => {
    let live = true;
    void service.readGoDraft(doc, epoch).then(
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
  const stage = lesson?.path?.find((a) => a.id === step);
  if (
    ((profileId || lessonId) && !lesson?.example) ||
    (profileId && profileId !== lesson?.exercise?.id) ||
    (step && (!stage || profileId))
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
      key={doc + ':' + epoch}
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
  draft: GoDraft | null;
  failed?: boolean;
  book: Book;
  lesson?: GoLesson;
  stage?: Stage;
  practice: boolean;
}) {
  const { state, service } = useLearning();
  const exercise = practice ? lesson?.exercise : undefined;
  const example = lesson?.example;
  const title =
    exercise?.title ?? (stage ? stage.stage + ' · ' + lesson?.title : example?.title) ?? '自由编程';
  const start = stage && stageStart(stage);
  const source = exercise?.starter ?? start?.source ?? example?.source ?? fallback;
  const input = exercise?.samples[0].input ?? start?.input ?? example?.cases[0].input ?? '';
  const [form, set] = useState<GoDraftInput>(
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
  const [{ client, bind }] = useState(() => {
    let identity = {
      sourceRevision: form.sourceRevision,
      inputRevision: crypto.randomUUID(),
      course: goPackageRef.id,
      route: doc,
      epoch: state.sessionEpoch,
      clearGeneration: state.snapshot?.meta.generation ?? 'temporary',
    };
    return {
      client: new GoClient(() => identity),
      bind: (next: Partial<typeof identity>) => {
        identity = { ...identity, ...next };
      },
    };
  });
  const [busy, wait] = useState(false);
  const [saving, pending] = useState(false);
  const [message, tell] = useState('');
  const [info, report] = useState('');
  const [analysis, blocks] = useState<GoResult | null>(null);
  const [changed, mark] = useState(false);
  const [run, show] = useState<Run | null>(null);
  const [result, display] = useState<GoResult>();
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
      client.cancel();
    },
    [client, epoch, generation],
  );
  useEffect(
    () =>
      service.subscribeArchiveChanges(() => {
        sequence.current++;
        client.cancel();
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
    client.cancel();
    // Revisiting another case uses the same submission. Keep its case buttons
    // mounted for keyboard users, but discard the old player immediately.
    if (!review) display(undefined);
    show(null);
    wait(false);
    tell('');
  }
  function update(change: Partial<GoDraftInput>) {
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
    const map = goPositions(form.source);
    const element = editor.current;
    if (element) revealCode(element, map.get(a)?.offset ?? 0, map.get(b)?.offset ?? 0);
  }
  async function save(force = false) {
    pending(true);
    report('');
    try {
      const { source, input, assistance, entry, sync, note, sourceRevision } = form;
      const revision = force ? (await service.readGoDraft(doc, epoch))?.revision : saved?.revision;
      const next = await service.saveGoDraft(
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
    const code = proposal ?? form.source;
    bind({
      epoch,
      clearGeneration: generation,
      sourceRevision: proposal === undefined ? form.sourceRevision : crypto.randomUUID(),
      inputRevision: crypto.randomUUID(),
    });
    wait(true);
    try {
      const response = await (mode === 'analyze'
        ? client.analyze(code)
        : mode === 'judge'
          ? client.judge(code, exercise!.profile, group)
          : client.run(code, form.input));
      if (seq !== sequence.current) return;
      if (mode === 'analyze') {
        const e = response.analysis;
        if (!e?.mappable) {
          tell(
            response.diagnostic
              ? explainGo(response.diagnostic, code)
              : (e?.reason ?? '这种写法请在代码区编辑。原代码已保留。'),
          );
          return;
        }
        if (proposal === undefined) {
          blocks(response);
          return;
        }
        blocks(null);
        mark(false);
        update({ source: proposal, entry: 'main', sync: 'blocks' });
        return;
      }
      const receipt = acceptedGoExecution(response);
      if (!receipt) return;
      if (receipt.player && response.replay)
        show({
          response,
          request: receipt.request,
          doc,
          input: decode(response.replay.initial.inputBytes),
          player: receipt.player,
        });
      display(response);
      if (group === undefined && response.judgement?.complete && state.capabilities.learning) {
        try {
          await service.recordGoJudge(doc, response, epoch, form.assistance);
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
  const diagnostic = result?.diagnostic ?? judge?.cases[judge.reviewCase]?.diagnostic;
  const output = result?.replay ? decode(result.replay.terminal.outputBytes) : '';
  const helpId = exercise?.id;
  return (
    <div className="go-page">
      <Links lesson={lesson} />
      <h1 tabIndex={-1}>{title}</h1>
      {exercise ? (
        <section className="go-brief">
          <p>
            {exercise.prompt} {exercise.operation}
          </p>
          <p>
            <strong>输入 </strong>
            {exercise.inputFormat}
          </p>
          <p>
            <strong>输出 </strong>
            {exercise.outputFormat}
          </p>
          <details>
            <summary>公开样例与 {exercise.caseCount + exercise.supplementCount} 组检查要求</summary>
            <p>提交后检查输出、输入是否读完和本题要求的操作。试运行只使用你填写的输入。</p>
            {exercise.samples.map((sample, i) => (
              <div key={i}>
                输入<pre>{sample.input}</pre>输出<pre>{sample.stdout}</pre>
              </div>
            ))}
          </details>
        </section>
      ) : example ? (
        stage ? (
          <section className="go-sheet">
            <p>{stage.task}</p>
            <p>{stage.evidence}</p>
            <details>
              <summary>做完后核对</summary>
              <p>{stage.check}</p>
            </details>
            <Link to={'/go/lesson/' + stage.returnTo}>回到课文</Link>
            {lesson?.exercise && (
              <>
                {' '}
                · <Link to={practicePath(lesson.exercise.id)}>去独立判题</Link>
              </>
            )}
          </section>
        ) : (
          <p>{lesson?.goal}</p>
        )
      ) : (
        <p>从 main 开始。用 fmt.Scan(&amp;n) 读一个整数，fmt.Println(n) 输出它。</p>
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
      <div className="go-columns">
        <section className="go-sheet">
          <div className="go-tools">
            <h2>程序.go</h2>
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
                aria-label="Go 代码"
                className="go-code"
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
                试运行输入 · 用空格或换行分隔整数
                <textarea
                  aria-label="试运行输入"
                  rows={Math.min(6, Math.max(2, form.input.split('\n').length))}
                  value={form.input}
                  onChange={(e) => update({ input: e.target.value })}
                />
              </label>
            </>
          )}
          <div className="go-tools">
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
        <section className="go-sheet" aria-label="运行与判题">
          <h2>运行与判题</h2>
          <div role="status" aria-atomic="true">
            {busy ? (
              '运行中…'
            ) : judge ? (
              <>
                {' '}
                <h3>
                  {judge.passed
                    ? judge.cases.length + judge.supplement.length + ' 组全部通过'
                    : judge.complete
                      ? '还有未通过的检查'
                      : '检查未完成'}
                </h3>
                {selected && (
                  <span>
                    当前复盘第 {selected.index + 1} 组 ·{' '}
                    {selected.status !== 'completed'
                      ? '运行未完成'
                      : !selected.matched
                        ? '输出或读入不符'
                        : judge.missing.some((feature) => !selected.features.includes(feature))
                          ? '检查操作'
                          : '通过'}
                  </span>
                )}
              </>
            ) : result && !diagnostic ? (
              result.status === 'completed' ? (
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
              {explainGo(diagnostic, form.source)} <code>{diagnostic.code}</code>{' '}
              {diagnostic.range && (
                <button onClick={() => locate(diagnostic.range!.start, diagnostic.range!.end)}>
                  定位代码
                </button>
              )}
            </p>
          )}
          {judge && (
            <>
              <div className="go-tools">
                {judge.missing.length > 0 && (
                  <p role="alert">
                    {[...judge.cases, ...judge.supplement].every((g) => g.matched)
                      ? '输出相符，但还没有完成指定操作。'
                      : '还需检查操作。'}
                    {exercise?.prompt}
                  </p>
                )}
                {judge.supplement.length > 0 && (
                  <p>
                    补充边界检查 · {judge.supplement.every((g) => g.matched) ? '通过' : '未通过'}
                    （只复盘原有各组）
                  </p>
                )}
                {judge.cases.map((g) => (
                  <ExecutionButton
                    busy={busy}
                    key={g.index}
                    aria-pressed={judge.reviewCase === g.index}
                    onClick={() => void act('judge', g.index)}
                  >
                    复盘第 {g.index + 1} 组 ·{' '}
                    {g.status !== 'completed'
                      ? '运行未完成'
                      : !g.matched
                        ? '输出或读入不符'
                        : judge.missing.some((k) => !g.features.includes(k))
                          ? '检查操作'
                          : '通过'}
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
              <h3>{result?.status === 'completed' ? '最终输出' : '停止前的输出'}</h3>
              <pre data-testid="go-output">{output || '没有输出'}</pre>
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
        <div className="go-tools">
          <Link to={practice ? examplePath(lesson.lesson) : practicePath(lesson.exercise.id)}>
            {practice ? '回到示例' : '去练习 · ' + lesson.exercise.title}
          </Link>
        </div>
      )}
      {lesson && <Stages lesson={lesson} />}
      <details>
        <summary>哪些 Go 代码可以运行或转成积木？</summary>
        <p>{book.scope}</p>
        <p>
          积木支持 main 中的简单整数声明、赋值、比较、条件、for 循环和
          fmt.Println。注释、数组、切片、多目标赋值请留在代码区。
        </p>
      </details>
    </div>
  );
}

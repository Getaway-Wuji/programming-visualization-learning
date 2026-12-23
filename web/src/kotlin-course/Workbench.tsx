import { ExecutionButton } from '../components/ExecutionButton';
import { revealCode } from '../workbench/reveal-code';
import { stageStart } from './stages';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { useLearning } from '../learning/react';
import { useUnsavedChanges } from '../workbench/use-unsaved-changes';
import { kotlinPositions, explainKotlin } from './positions';
import { KotlinClient, acceptedKotlinExecution } from '../engine/kotlin-client';
import type { Response as KotlinResult } from '../engine/kotlin-protocol';
import { KotlinPlayer } from '../engine/kotlin-player';
import { feedback, actualInput } from './cases';
import type { KotlinDraftInput, KotlinDraft } from '../storage/kotlin-course';

import { Player, type Run } from './Player';
import { Stages } from './CoursePage';
import { useBook, Links, Help, practicePath, examplePath, type Book } from './book';
import { kotlinExercise, kotlinFreeDocument } from './records';
import { type KotlinLesson, type Stage } from './identities';
const Blocks = lazy(() => import('./Blocks'));
const fallback = 'fun main() {\n    val s = readlnOrNull()\n    println(s?.length ?: -1)\n}\n';
export default function Workbench() {
  const { lessonId, profileId } = useParams();
  const [params] = useSearchParams();
  const id = profileId ? kotlinExercise(profileId)?.lesson : lessonId;
  const { resource, loading } = useBook(id);
  const { state, service } = useLearning();
  const step = params.get('step');
  const doc = step ? 'kotlin.stage.' + step : (profileId ?? id ?? kotlinFreeDocument);
  const [result, set] = useState<{ doc: string; draft: KotlinDraft | null; failed?: boolean }>();
  const epoch = state.sessionEpoch;
  useEffect(() => {
    let live = true;
    void service.readKotlinDraft(doc, epoch).then(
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
    ((profileId || lessonId) && !lesson?.demo) ||
    (profileId && profileId !== lesson?.practice?.id) ||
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
  draft: KotlinDraft | null;
  failed?: boolean;
  book: Book;
  lesson?: KotlinLesson;
  stage?: Stage;
  practice: boolean;
}) {
  const { state, service } = useLearning();
  const exercise = practice || stage?.ref.startsWith('KJ') ? lesson?.practice : undefined;
  const example = lesson?.demo;
  const title = stage
    ? stage.path + ' · ' + stage.level
    : (exercise?.title ?? example?.title ?? '自由编程');
  const start = stage && lesson ? stageStart(stage, lesson) : undefined;
  const source = start?.source ?? exercise?.starter ?? example?.source ?? fallback;
  const input = start?.input ?? exercise?.input ?? example?.input ?? '';
  const [form, set] = useState<KotlinDraftInput>(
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
  const [client] = useState(() => new KotlinClient(doc));
  const [busy, wait] = useState(false);
  const [saving, pending] = useState(false);
  const [message, tell] = useState('');
  const [info, report] = useState('');
  const [analysis, blocks] = useState<KotlinResult | null>(null);
  const [changed, mark] = useState(false);
  const [run, show] = useState<Run | null>(null);
  const [result, display] = useState<KotlinResult>();
  const editor = useRef<HTMLTextAreaElement>(null);
  const sequence = useRef(0);
  const epoch = state.sessionEpoch;
  const generation = state.snapshot?.meta.generation ?? 'temporary';
  const dirty =
    form.assistance !== (saved?.assistance ?? 'independent') ||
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
  function update(change: Partial<KotlinDraftInput>) {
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
    const map = kotlinPositions(form.source);
    const element = editor.current;
    if (element) revealCode(element, map.get(a)?.offset ?? 0, map.get(b)?.offset ?? 0);
  }
  async function save(force = false) {
    pending(true);
    report('');
    try {
      const { source, input, assistance, entry, sync, note, sourceRevision } = form;
      const revision = force
        ? (await service.readKotlinDraft(doc, epoch))?.revision
        : saved?.revision;
      const next = await service.saveKotlinDraft(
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
    const revision = proposal === undefined ? form.sourceRevision : crypto.randomUUID();
    wait(true);
    try {
      const response = await (mode === 'analyze'
        ? client.analyze(code, revision)
        : mode === 'judge'
          ? client.judge(code, exercise!.id, group, revision)
          : client.run(code, form.input, revision));
      if (seq !== sequence.current) return;
      if (mode === 'analyze') {
        const e = response.analysis;
        if (e.status !== 'mapped') {
          tell(
            response.diagnostic
              ? explainKotlin(response.diagnostic, code)
              : e.reason + ' 积木未同步，原代码已保留。',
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
      const receipt = acceptedKotlinExecution(response);
      if (!receipt) return;
      if (response.replay) {
        const player = new KotlinPlayer(response.replay);
        const output = String(player.seek(response.replay.steps.length).stdout);
        player.seek(0);
        show({
          response,
          request: receipt.request,
          doc,
          input: actualInput(receipt.request),
          player,
          output,
        });
      }
      display(response);
      if (
        group === undefined &&
        response.judgement &&
        response.status !== 'limited' &&
        !response.judgement.unrun.length &&
        state.capabilities.learning
      ) {
        try {
          await service.recordKotlinJudge(exercise!.id, response, epoch, form.assistance);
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
  const diagnostic = judge ? judge.cases[judge.reviewCase]?.diagnostic : result?.diagnostic;
  const output = run?.output;
  const helpId = exercise?.id;
  return (
    <div className="kotlin-page">
      <Links lesson={lesson} />
      <h1 tabIndex={-1}>{title}</h1>
      {stage && (
        <section className="kotlin-sheet">
          <p>{stage.action}</p>
          {stage.id === 'KT41' && (
            <p>依次试 A 和 -1、B 和 0、C 和 2、只有书名 D。书名和天数各占一行。</p>
          )}
          {stage.id === 'KT21' && <p>依次输入 -1、0、1，比较选中的分支。</p>}
          <details>
            <summary>做完后核对</summary>
            <p>{stage.check}</p>
          </details>
          <Link to={'/kotlin/lesson/' + stage.returnTo}>回到课文</Link>
        </section>
      )}
      {exercise ? (
        <section>
          {stage && <h2>{exercise.title}</h2>}
          <p>{exercise.task}</p>
          <details>
            <summary>公开样例与 {exercise.caseCount} 组检查要求</summary>
            <p>提交时分别检查输出、读到的位置和题目要求的操作。试运行只使用你填写的输入。</p>
            输入<pre>{exercise.input || '无输入行'}</pre>输出<pre>{exercise.stdout}</pre>
          </details>
        </section>
      ) : example ? (
        <p>{example.observe}</p>
      ) : (
        <p>
          在 main 中用 readlnOrNull() 读一行，用 println 输出。试试没有输入和只按一次回车的区别。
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
      <div className="kotlin-columns">
        <section className="kotlin-sheet">
          <div className="kotlin-tools">
            <h2>程序.kt</h2>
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
                aria-label="Kotlin 代码"
                className="kotlin-code"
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
                试运行输入 · 每项一行，留空表示无行，按一次回车表示一行空串
                <textarea
                  aria-label="试运行输入"
                  rows={Math.min(6, Math.max(2, form.input.split('\n').length))}
                  value={form.input}
                  onChange={(e) => update({ input: e.target.value })}
                />
              </label>
            </>
          )}
          <div className="kotlin-tools">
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
                const note = e.target.value;
                set((prev) => ({ ...prev, note }));
                report('');
              }}
              placeholder="写下你的预测，和草稿一起保存。"
            />
          </details>
        </section>
        <section className="kotlin-sheet" aria-label="运行与判题">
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
                    : judge.unrun.length
                      ? '检查未完成'
                      : '还有未通过的检查'}
                </h3>
                {selected && (
                  <span>
                    当前复盘第 {selected.index + 1} 组 · {selected.passed ? '通过' : '未通过'}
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
              {explainKotlin(diagnostic, form.source)} <code>{diagnostic.code}</code>{' '}
              {diagnostic.byteRange && (
                <button
                  onClick={() => locate(diagnostic.byteRange!.start, diagnostic.byteRange!.end)}
                >
                  定位代码
                </button>
              )}
            </p>
          )}
          {judge && (
            <>
              {!!judge.unrun.length && (
                <p>未运行第 {judge.unrun.map((i) => i + 1).join('、')} 组。本次不计成绩。</p>
              )}
              {judge.cases.map((g) => (
                <div key={g.index} className="kotlin-row">
                  <ExecutionButton
                    busy={busy}
                    aria-pressed={judge.reviewCase === g.index}

                    onClick={() => void act('judge', g.index)}
                  >
                    复盘第 {g.index + 1} 组 · {g.passed ? '通过' : '未通过'}
                  </ExecutionButton>
                  {(!g.passed || judge.reviewCase === g.index) && <p>{feedback(judge, g.index)}</p>}
                </div>
              ))}
              {run && (
                <>
                  <p>第 {judge.reviewCase + 1} 组输入</p>
                  <pre>
                    {run.input === '' ? '没有输入行' : run.input === '\n' ? '一行空串' : run.input}
                  </pre>
                </>
              )}
            </>
          )}
          {run ? (
            <>
              <h3>{result?.status === 'completed' ? '最终输出' : '停止前的输出'}</h3>
              <pre data-testid="kotlin-output">{output || '没有输出'}</pre>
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
      {lesson?.practice && (
        <div className="kotlin-tools">
          <Link to={practice ? examplePath(lesson.id) : practicePath(lesson.practice.id)}>
            {practice ? '回到示例' : '去练习 · ' + lesson.practice.title}
          </Link>
        </div>
      )}
      {lesson && <Stages lesson={lesson} />}
      <details>
        <summary>哪些 Kotlin 代码可以运行或转成积木？</summary>
        <p>{book.scope}</p>
        <p>
          积木支持 main
          中可精确转换的声明、输出、条件和空值表达式。列表、when、注释等写法请留在代码区。{' '}
        </p>
      </details>
    </div>
  );
}

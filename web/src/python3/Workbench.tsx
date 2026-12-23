import { ExecutionButton } from '../components/ExecutionButton';
import { lessonLink } from '../short-course/catalog';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { useLearning } from '../learning/react';
import { PythonExecutionClient } from '../engine/python3-client';
import type { PythonPacket, PythonResponse } from '../engine/python3-types';
import type { PythonDraft } from '../storage/python3-course';
import { useUnsavedChanges } from '../workbench/use-unsaved-changes';
import { CodeEditor, type CodeEditorHandle } from '../components/CodeEditor';
import type { PythonActivity, PythonExample } from './content-types';
import { PythonLoadState, PythonNavigation } from './CoursePage';
import { pythonExercise, pythonFreeDocument } from './identities';
import { loadPythonArticle } from './repository';
import { usePythonResource } from './use-resource';
import { PythonBlocks } from './PythonBlocks';
import { pythonBlocks } from './blocks';
import { TraceView } from './TraceView';
import { Hints } from '../practice/Correction';
import { PythonCorrection } from './Correction';
import { PythonSnapshotPanel } from './SnapshotPanel';

type Exercise = Extract<PythonActivity, { kind: 'rust-judge' }>;
type Example = Extract<PythonExample, { status: 'runnable-required' }>;
const freeSource = 'total = 0\nfor i in range(4):\n    total = total + i\n    print(total)\n';
interface Target {
  id: string;
  title: string;
  initial: string;
  exercise?: Exercise;
  example?: Example;
  sourceUrl?: string;
  lessonPath?: string;
  lessonId?: string;
}
type Mapping = { revision: string; initial: ReturnType<typeof pythonBlocks> };
type LiveResult = { response: PythonResponse; source: string; revision: string; token: number };
const message = (error: unknown) => {
  const code = error instanceof Error ? error.message : '';
  if (code === 'S_REVISION_CONFLICT')
    return '另一页面更新了草稿或档案。当前代码仍在编辑器，可核对后再保存。';
  if (code === 'S_GENERATION_STALE') return '本地档案已变化，请重新打开工作台。';
  if (code === 'E_DEADLINE') return '运行超过时间限制，可以缩小输入后重试。';
  if (code === 'E_SOURCE_LIMIT' || code === 'E_INPUT_LIMIT') return '代码或输入超过当前运行额度。';
  if (code === 'E_MODULE_LOAD' || code === 'E_WORKER_FAILURE')
    return '执行环境未能加载。代码已保留，请检查连接后重新提交。';
  if (code === 'E_CANCELLED') return '已取消当前操作。';
  return '操作未完成' + (code ? ' · ' + code : '') + '。';
};

function Editor({
  target,
  draft,
  epoch,
  writable,
  latestPass,
}: {
  target: Target;
  draft: PythonDraft | null;
  epoch: number;
  writable: boolean;
  latestPass: boolean;
}) {
  const { service, state } = useLearning();
  const [engine] = useState(() => new PythonExecutionClient());
  const [source, setSource] = useState(draft?.source ?? target.initial);
  const [revision, setRevision] = useState(() => crypto.randomUUID());
  const [input, setInput] = useState(target.example?.cases[0]?.input ?? '');
  const [savedDraft, setSavedDraft] = useState(draft);
  const [busy, setBusy] = useState('');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [result, setResult] = useState<LiveResult | null>(null);
  const [judgeRetry, setJudgeRetry] = useState(false);
  const [caseIndex, selectCase] = useState(0);
  const [cursor, seek] = useState(0);
  const [mapping, setMapping] = useState<Mapping | null>(null);
  const [blockDirty, setBlockDirty] = useState(false);
  const [showBlocks, setShowBlocks] = useState(false);
  const [showSnapshot, setShowSnapshot] = useState(false);
  const operation = useRef(0);
  const editor = useRef<CodeEditorHandle>(null);
  const sourceRef = useRef(source);
  const dirty = source !== (savedDraft?.source ?? target.initial);
  useUnsavedChanges(dirty || blockDirty);
  const abort = useCallback(() => {
    operation.current++;
    engine.invalidate();
  }, [engine]);
  useEffect(() => {
    const unsubscribe = service.subscribeSessionInvalidation(abort);
    return () => {
      unsubscribe();
      abort();
    };
  }, [abort, service]);

  const changeSource = (text: string) => {
    abort();
    sourceRef.current = text;
    setSource(text);
    setRevision(crypto.randomUUID());
    setBusy('');
    setError('');
    setNotice('');
    setResult(null);
    setMapping(null);
    setShowSnapshot(false);
    setJudgeRetry(false);
    setShowBlocks(false);
    setBlockDirty(false);
  };
  const changeInput = (text: string) => {
    abort();
    setSource(sourceRef.current);
    setInput(text);
    setResult(null);
    setBusy('');
    setJudgeRetry(false);
    setNotice('');
    setError('');
  };
  const stillCurrent = (token: number) =>
    operation.current === token && service.getState().sessionEpoch === epoch;

  async function record(live: LiveResult, token: number) {
    if (!target.exercise || !writable || !stillCurrent(token)) return;
    try {
      const saved = await service.recordPythonJudge(target.id, live.response, epoch, live.revision);
      if (stillCurrent(token)) {
        setJudgeRetry(false);
        setNotice(saved ? '判题结果已保存到本机。' : '这次判题未完成，学习记录保持原状态。');
      }
    } catch (cause) {
      if (stillCurrent(token)) {
        setError('判题结果尚未保存。' + message(cause));
        setJudgeRetry(true);
      }
    }
  }
  async function execute(judge: boolean) {
    const token = ++operation.current;
    setBusy(judge ? '正在判题' : '正在运行');
    setResult(null);
    setError('');
    setNotice('');
    setJudgeRetry(false);
    try {
      const response = await (judge
        ? engine.judge(source, target.id, revision)
        : engine.run(source, input, revision));
      if (!stillCurrent(token)) return;
      const live = { response, source, revision, token };
      const first =
        response.result.kind === 'judge'
          ? Math.max(
              0,
              response.result.cases.findIndex(
                (c) =>
                  c.packet.terminal.status !== 'completed' ||
                  !c.stdoutMatches ||
                  !c.observationMatches,
              ),
            )
          : 0;
      selectCase(first);
      seek(
        response.result.kind === 'run'
          ? response.result.packet.terminal.cursor
          : response.result.kind === 'judge'
            ? (response.result.cases[first]?.packet.terminal.cursor ?? 0)
            : 0,
      );
      setResult(live);
      if (judge) await record(live, token);
    } catch (cause) {
      if (stillCurrent(token)) setError(message(cause));
    } finally {
      if (stillCurrent(token)) setBusy('');
    }
  }
  async function analyze(text = source, apply = false) {
    const token = ++operation.current;
    const nextRevision = apply ? crypto.randomUUID() : revision;
    setBusy('正在核对积木');
    setResult(null);
    setJudgeRetry(false);
    setError('');
    setNotice('');
    try {
      const response = await engine.analyze(text, target.id, nextRevision);
      if (!stillCurrent(token)) return;
      const edit = response.result;
      if (edit.kind !== 'edit' || edit.status !== 'mapped') {
        const label =
          edit.kind === 'edit'
            ? (edit.diagnostic?.code ?? '当前程序含暂不支持往返的语法或注释')
            : '编辑结果无效';
        if (apply) throw Error(label);
        setMapping(null);
        setNotice(label + '。代码原稿已保留。');
        return;
      }
      const initial = pythonBlocks(text, edit.blockMap);
      if (apply) {
        sourceRef.current = text;
        setSource(text);
        setRevision(nextRevision);
        setBlockDirty(false);
      }
      setMapping({ revision: nextRevision, initial });
      setShowBlocks(true);
    } catch (cause) {
      if (stillCurrent(token)) setError(message(cause));
      if (apply) throw cause;
    } finally {
      if (stillCurrent(token)) setBusy('');
    }
  }
  async function save(replace = false) {
    const copy = source;
    setSaving(true);
    setError('');
    try {
      const known = replace
        ? (await service.readPythonCourse(epoch)).drafts.find((row) => row.documentId === target.id)
        : savedDraft;
      const saved = await service.savePythonDraft(target.id, copy, known?.revision ?? null, epoch);
      if (service.getState().sessionEpoch !== epoch) return;
      setSavedDraft(saved);
      setNotice(
        sourceRef.current === copy ? '草稿已保存到本机。' : '先前版本已保存，编辑器还有新修改。',
      );
    } catch (cause) {
      setError(message(cause));
    } finally {
      setSaving(false);
    }
  }
  const evaluation = result?.response.result;
  const packet: PythonPacket | undefined =
    evaluation?.kind === 'run'
      ? evaluation.packet
      : evaluation?.kind === 'judge'
        ? evaluation.cases[caseIndex]?.packet
        : undefined;
  const isExercise = !!target.exercise;
  const short = lessonLink('python', target.id);
  return (
    <>
      <header className="python-title">
        <div>
          <h1 tabIndex={-1}>{target.title}</h1>
        </div>
        {target.lessonPath && <Link to={target.lessonPath}>回到课程小节</Link>}
      </header>
      <div
        className={
          target.exercise || target.example ? 'python-work-grid' : 'python-work-grid python-solo'
        }
      >
        {(target.exercise || target.example) && (
          <aside className="python-sheet python-task">
            <h2>{target.exercise ? '题目' : '示例输入'}</h2>
            {target.exercise && (
              <>
                <p>{target.exercise.task}</p>
                {short && (
                  <p>
                    <Link to={short.path}>分步动手 · {short.title}</Link>（单独存稿）
                  </p>
                )}
                <p className="muted">{target.exercise.observation}</p>
                <p>提交使用四组固定测试。运行代码时读取「运行输入」里的内容。</p>
                <Hints
                  title="解题提示"
                  id={state.snapshot?.meta.generation + '.' + target.id}
                  hints={
                    target.id === 'py3.practice.greeting'
                      ? [
                          '名字前面是哪三个字符？',
                          '看第三个字符是中文逗号还是英文逗号。',
                          "相近写法：print('早安，' + who)",
                          ...target.exercise.hints,
                        ]
                      : ['对照题目，哪个值来自输入？', ...target.exercise.hints]
                  }
                  answer={
                    target.id === 'py3.practice.greeting'
                      ? "name = input()\nprint('你好，' + name)"
                      : undefined
                  }
                />
                {latestPass && <p role="status">此题已通过并保存在本机。</p>}
              </>
            )}
            {target.example?.cases.map((item) => (
              <p key={item.name}>
                <button type="button" onClick={() => changeInput(item.input)}>
                  {item.name}
                </button>
              </p>
            ))}
          </aside>
        )}
        <div className="python-work">
          <section className="python-sheet">
            <div className="python-actions">
              <ExecutionButton
                busy={!!busy}
                type="button"
                className="button button-primary"
                disabled={blockDirty}
                onClick={() => void execute(false)}
              >
                运行代码
              </ExecutionButton>
              {isExercise && (
                <ExecutionButton
                  busy={!!busy}
                  type="button"
                  disabled={blockDirty}
                  onClick={() => void execute(true)}
                >
                  提交判题
                </ExecutionButton>
              )}
              {busy && (
                <button
                  type="button"
                  onClick={() => {
                    abort();
                    setBusy('');
                    setError('已取消当前操作。');
                  }}
                >
                  取消
                </button>
              )}
              {!target.example && (
                <button
                  type="button"
                  disabled={saving || !writable || !dirty}
                  onClick={() => void save()}
                >
                  保存草稿
                </button>
              )}
            </div>
            <p className="muted" role="status" aria-label="编辑保存状态">
              {target.example
                ? '只读示例'
                : saving
                  ? '正在保存草稿…'
                  : dirty
                    ? '有未保存的修改'
                    : savedDraft
                      ? '草稿已保存到此浏览器'
                      : '当前文档，修改后可保存草稿'}
            </p>
            <div className="python-editor-tabs">
              <button
                type="button"
                aria-pressed={!showBlocks}
                disabled={blockDirty}
                onClick={() => setShowBlocks(false)}
              >
                代码
              </button>
              <button
                type="button"
                aria-pressed={showBlocks}
                disabled={!!busy}
                onClick={() => {
                  if (mapping?.revision === revision) setShowBlocks(true);
                  else void analyze();
                }}
              >
                积木
              </button>
            </div>
            {showBlocks && mapping?.revision === revision ? (
              <PythonBlocks
                initial={mapping.initial}
                disabled={!!busy || !!target.example}
                apply={(text) => analyze(text, true)}
                onDirty={setBlockDirty}
              />
            ) : (
              <CodeEditor
                ref={editor}
                label="Python 代码"
                dialect="python"
                value={source}
                readOnly={!!target.example}
                onChange={changeSource}
              />
            )}
            {blockDirty && (
              <p role="status">
                有积木修改尚未应用到代码。
                <button
                  type="button"
                  onClick={() => {
                    setMapping(null);
                    setShowBlocks(false);
                    setBlockDirty(false);
                  }}
                >
                  丢弃积木修改
                </button>
              </p>
            )}
            {!target.example && <small>草稿保留代码，试运行输入仅本次使用。</small>}
            <label className="python-stdin">
              运行输入
              <textarea
                aria-label="运行输入"
                spellCheck={false}
                value={input}
                onChange={(event) => changeInput(event.target.value)}
              />
            </label>
            {!writable && !target.example && (
              <p className="muted">当前只能临时运行，草稿和判题记录需要可写的本地档案。</p>
            )}
            {(busy || notice) && <p role="status">{busy || notice}</p>}
            {error && <p role="alert">{error}</p>}
            {error.includes('另一页面') && dirty && writable && (
              <button
                type="button"
                disabled={saving}
                onClick={() => {
                  if (window.confirm('用当前编辑器里的代码替换本地已保存的草稿？')) void save(true);
                }}
              >
                以当前代码保存
              </button>
            )}
          </section>
          {evaluation?.kind === 'judge' && (
            <section className="python-sheet" aria-label="判题结果">
              <h2>判题结果</h2>
              <p role="status">
                {evaluation.status === 'passed'
                  ? '四组全部通过'
                  : evaluation.status === 'failed'
                    ? evaluation.cases.length === 4 &&
                      evaluation.cases.every(
                        (c) =>
                          !c.stdoutMatches ||
                          !c.observationMatches ||
                          c.packet.terminal.status !== 'completed',
                      )
                      ? '四组均未通过'
                      : evaluation.cases.length
                        ? '部分测试未通过'
                        : '代码检查未通过'
                    : '判题未完成'}
                {evaluation.diagnostic && ' · ' + evaluation.diagnostic.code}
              </p>
              {target.id === 'py3.practice.nested-if' && evaluation.status === 'failed' && (
                <p>
                  {evaluation.cases[2]?.boundary &&
                    '第 3 组还检查库存大于 1 的情形。复盘显示原组。'}
                  另试两行输入，第一行填 2，第二行填 1。库存增加时，预留标志的含义变了吗？
                </p>
              )}
              <div className="python-actions">
                {evaluation.cases.map((item, index) => (
                  <button
                    type="button"
                    key={item.caseKey}
                    aria-pressed={caseIndex === index}
                    onClick={() => {
                      selectCase(index);
                      seek(item.packet.terminal.cursor);
                    }}
                  >
                    第 {item.caseKey} 组 ·{' '}
                    {item.packet.terminal.status === 'completed' &&
                    item.stdoutMatches &&
                    item.observationMatches
                      ? '通过'
                      : '未通过'}
                  </button>
                ))}
              </div>
              {evaluation.status === 'passed' && short && (
                <p>
                  <Link to={short.path}>
                    接着练 ·{' '}
                    {target.id === 'py3.practice.greeting' ? '用库存判断能不能借书' : short.title}
                  </Link>
                  （分步课单独存稿）
                </p>
              )}
              {target.id === 'py3.practice.greeting' && evaluation.status === 'failed' && (
                <p>注意区分中文全角逗号「，」和英文半角逗号「,」。</p>
              )}
              {result && (
                <PythonCorrection
                  key={result.response.runId}
                  response={result.response}
                  source={source}
                  id={target.id}
                  locate={(a, b) => {
                    setShowBlocks(false);
                    requestAnimationFrame(() => {
                      if (editor.current?.text() === source) editor.current.select(a, b);
                    });
                  }}
                />
              )}
              {judgeRetry && result && (
                <button type="button" onClick={() => void record(result, operation.current)}>
                  重试保存结果
                </button>
              )}
              <p>
                <Link to="/python/review">查看本地复盘记录</Link>
              </p>
            </section>
          )}
          {packet && result && (
            <TraceView
              key={result.response.runId + '-' + caseIndex}
              packet={packet}
              response={result.response}
              source={result.source}
              cursor={cursor}
              seek={seek}
              playingAllowed={!busy && !showSnapshot}
              playbackRate={state.snapshot?.settings.playbackRate ?? 1}
            />
          )}
          {packet?.trace && result && (
            <PythonSnapshotPanel
              key={result.response.runId + ':' + caseIndex + ':' + cursor}
              packet={packet}
              response={result.response}
              cursor={cursor}
              caseIndex={caseIndex}
              origin={{
                title: target.title,
                documentId: target.id,
                lessonId: target.lessonId,
                sourceUrl: target.sourceUrl,
              }}
              isCurrent={() => stillCurrent(result.token)}
              onPreview={setShowSnapshot}
            />
          )}
        </div>
      </div>
    </>
  );
}

function Session({ target }: { target: Target }) {
  const { service, state } = useLearning();
  const readDrafts = useCallback((epoch: number) => service.readPythonCourse(epoch), [service]);
  const ready = (state.snapshot?.meta.dbVersion ?? 0) >= 11 && state.recovery?.writable !== false;
  const epoch = state.sessionEpoch;
  const { value, failed, retry } = usePythonResource(
    ready && !target.example ? epoch : -1,
    readDrafts,
  );
  if (ready && !target.example && !value)
    return failed ? (
      <p role="alert">
        本地 Python 档案暂时无法读取。 <button onClick={retry}>重试</button>
      </p>
    ) : (
      <p role="status">正在读取本地 Python 草稿…</p>
    );
  if (!ready && state.status === 'loading') return <p role="status">正在读取本地档案…</p>;
  return (
    <Editor
      key={epoch + ':' + target.id}
      target={target}
      draft={value?.drafts.find((row) => row.documentId === target.id) ?? null}
      epoch={epoch}
      writable={ready}
      latestPass={
        !!state.snapshot?.progress.some(
          (p) => p.eventType === 'exercise.passed' && p.subjectRef.id === target.id,
        )
      }
    />
  );
}

function CourseTarget({
  order,
  section,
  exerciseId,
}: {
  order: number;
  section?: string;
  exerciseId?: string;
}) {
  const { value, failed, retry } = usePythonResource(order, loadPythonArticle);
  if (!value) return <PythonLoadState failed={failed} retry={retry} />;
  const node = value.nodes.find((item) =>
    exerciseId ? item.questionId === exerciseId : item.platformRef.id === section,
  );
  const example = value.examples.find((item) => item.id === node?.exampleId);
  const exercise = value.activities.find((item) => item.id === node?.activityId);
  if (
    !node ||
    example?.status !== 'runnable-required' ||
    (exerciseId && exercise?.kind !== 'rust-judge')
  )
    return <p role="alert">找不到该可运行示例或练习。</p>;
  return (
    <Session
      target={{
        id: exerciseId ?? node.platformRef.id,
        title: exerciseId && exercise?.kind === 'rust-judge' ? exercise.title : node.titleDisplay,
        initial: exerciseId ? 'pass\n' : example.source,
        ...(exerciseId && exercise?.kind === 'rust-judge' ? { exercise } : { example }),
        sourceUrl: node.sourceRef + (node.anchor ? '#' + encodeURIComponent(node.anchor) : ''),
        lessonId: node.platformRef.id,
        lessonPath: '/python/article/' + order + '/' + node.platformRef.id,
      }}
    />
  );
}

export default function PythonWorkbench() {
  const { exerciseId, order, section } = useParams();
  const exercise = exerciseId ? pythonExercise(exerciseId) : null;
  return (
    <section className="python-screen">
      <PythonNavigation />
      {exerciseId && !exercise ? (
        <p role="alert">找不到这道 Python 练习。</p>
      ) : exercise || order ? (
        <CourseTarget
          order={exercise?.articleOrder ?? Number(order)}
          section={section}
          exerciseId={exerciseId}
        />
      ) : (
        <Session target={{ id: pythonFreeDocument, title: 'Python 工作台', initial: freeSource }} />
      )}
    </section>
  );
}

import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { useLearning } from '../../learning/react';
import { useUnsavedChanges } from '../../workbench/use-unsaved-changes';
import { assistance, tracked, evidenceOf, type TopicRecord } from '../evidence';
import { activityProof } from '../activity-proof';
import { LessonRunner, type Attempt, type FixedActivity } from './execution';
import { activity, contentVersion, documentId, type Task } from './lesson';

export function issue(error: unknown) {
  const code = error instanceof Error ? error.message : '';
  switch (code) {
    case 'E_DEADLINE':
      return 'E_DEADLINE · 超过 1 秒截止时间，未能及时取得并核验完整回包。本次没有可回放的结果，不能确认是否已达到步数上限。请检查循环条件和更新语句，修正后重跑。运行中可点“取消”。';
    case 'E_CANCELLED':
      return '本次已取消。可以重新运行。';
    case 'E_GROUP_LIMIT':
      return '本组超过执行资源上限。请缩短循环或减少输出。';
    case 'E_INPUT':
      return '试跑输入超出范围，请修改后再试。';
    default:
      return '本次未能完成，请检查代码或重新加载引擎后再试。' + code;
  }
}

export function useActivity(
  task: Task | FixedActivity,
  reference?: string,
  priorHelp = 0,
  skipped = false,
) {
  const { service, state } = useLearning();
  const fixed = typeof task !== 'string';
  const id = fixed ? task.id : documentId(task);
  const spec = fixed ? { start: task.start, input: task.practice?.initial ?? '' } : activity(task);
  const [draft] = useState(() => state.c6?.rows?.drafts.find((d) => d.documentId === id));
  const revision = useRef(draft?.revision ?? 0);
  const [source, setSource] = useState(draft?.source ?? spec.start);
  const [input, setInput] = useState(draft?.input ?? spec.input);
  const [sourceRevision, setRevision] = useState<string>(
    () => draft?.sourceRevision ?? crypto.randomUUID(),
  );
  const [runner] = useState(() => new LessonRunner());
  const [result, setResult] = useState<Attempt | null>(null);
  const [previous, setPrevious] = useState<{
    input: string;
    actual: string;
    expected: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [saved, setSaved] = useState(draft ? '已恢复本机草稿，运行结果请重新验证。' : '');
  const [recordError, setRecordError] = useState('');
  const [recording, setRecording] = useState(false);
  const rows = evidenceOf(state.c6?.rows?.drafts);
  const topic = rows.find((r) => r.task === id);
  const history = assistance(rows, id);
  const localHelp = useRef(priorHelp);
  const [submitted, showSubmitted] = useState<TopicRecord['latest']>(null);
  const problem = '学习记录未保存。可先保存草稿，检查本机空间后重试。';
  async function help(level: number) {
    if (!tracked(id)) return true;
    if (history >= level) return true;
    setRecording(true);
    try {
      await service.recordC6Activity({ task: id, help: level }, state.sessionEpoch, () => true);
      localHelp.current = Math.max(level, localHelp.current);
      setRecordError('');
      return true;
    } catch {
      setRecordError('求助记录未保存。请检查本机空间后再点提示或参考解。');
      return false;
    } finally {
      setRecording(false);
    }
  }
  const noteTemplate = useEffectEvent(() => {
    if (id === 'c.hands-on.C02.change.v1' && !history)
      void service
        .recordC6Activity({ task: id, help: 1 }, state.sessionEpoch, () => true)
        .catch(() => setRecordError(problem));
  });
  useEffect(() => {
    noteTemplate();
  }, []);
  const sequence = useRef(0);
  const edits = useRef(0);
  useUnsavedChanges(dirty);
  useEffect(() => {
    const stop = () => {
      sequence.current++;
      runner.invalidate();
    };
    const unsubscribe = service.subscribeSessionInvalidation(stop);
    return () => {
      unsubscribe();
      stop();
    };
  }, [runner, service]);
  function invalidate(message = '') {
    sequence.current++;
    runner.invalidate();
    setBusy(false);
    setError(message);
    setResult(null);
    showSubmitted(null);
    setRecordError('');
  }
  function edit(text: string | undefined, value?: string) {
    invalidate();
    edits.current++;
    // A trial input event may arrive before React commits a CodeMirror paste.
    // Only replace fields edited by this event. Resets still replace both.
    if (text !== undefined) setSource(text);
    if (value !== undefined) setInput(value);
    setRevision(crypto.randomUUID());
    setSaved('');
    setSaveError('');
    setDirty(true);
  }
  async function run(submit: boolean) {
    invalidate();
    const token = sequence.current;
    const current = () =>
      sequence.current === token && service.getState().sessionEpoch === state.sessionEpoch;
    setBusy(true);
    try {
      const attempt = await runner.run(task, source, sourceRevision, submit ? null : input);
      if (current()) {
        if (submit && tracked(id) && attempt.verdict !== 'comparison') {
          try {
            const event = await activityProof(
              attempt,
              source,
              sourceRevision,
              spec.start,
              reference,
              !!draft,
              localHelp.current,
            );
            if (!current()) return;
            if (skipped && event.fact?.outcome === 'blank') event.fact.outcome = 'skipped';
            await service.recordC6Activity(event, state.sessionEpoch, current);
            if (!current()) return;
            const latest = evidenceOf(service.getState().c6?.rows?.drafts).find(
              (r) => r.task === id,
            )?.latest;
            if (latest?.id === attempt.id) showSubmitted(latest);
          } catch {
            if (current()) setRecordError(problem);
          }
        }
        if (!current()) return;
        setResult(attempt);
        const last = attempt.checks.at(-1);
        if (
          attempt.verdict === 'failed' &&
          last?.expected &&
          last.packet.terminal.status === 'completed'
        ) {
          setPrevious({ input: last.input, actual: last.actual, expected: last.expected });
        }
      }
    } catch (e) {
      if (current()) setError(issue(e));
    } finally {
      if (current()) setBusy(false);
    }
  }
  const startExample = useEffectEvent(() => {
    if (task === 'score' && !draft && !edits.current) void run(true);
  });
  useEffect(() => {
    startExample();
  }, []);
  async function save() {
    if (saving) return;
    const captured = edits.current;
    setSaving(true);
    setSaveError('');
    try {
      await service.saveC6Draft(
        {
          documentId: id,
          nodeRef: { id: fixed ? task.node : 'node.c6.s7.1', version: contentVersion },
          exerciseRef: null,
          sourceRevision,
          source,
          input,
        },
        revision.current,
        state.sessionEpoch,
      );
      const updated = service.getState().c6?.rows?.drafts.find((d) => d.documentId === id);
      if (!updated || updated.sourceRevision !== sourceRevision) throw Error('conflict');
      revision.current = updated.revision;
      if (edits.current === captured) {
        setDirty(false);
        setSaved('草稿已保存到本机。');
      }
    } catch (e) {
      setSaveError(
        e && typeof e === 'object' && 'code' in e && e.code === 'S_REVISION_CONFLICT'
          ? '另一页面已修改此稿。当前代码未保存，请先复制代码再刷新。'
          : '草稿未保存。请检查浏览器的存储权限和可用空间，再试一次。',
      );
    } finally {
      setSaving(false);
    }
  }
  return {
    source,
    input,
    edit,
    run,
    save,
    dirty,
    help,
    recording,
    recordError,
    history,
    template:
      (id.includes('.C02.stock.') || id.includes('.C02.change.')) &&
      rows.some((r) => r.task.includes('.C02.change.')),
    topic,
    submitted,
    restored: !!draft,
    busy,
    error,
    result,
    previous,
    saving,
    saveError,
    saved,
    writable: !!state.snapshot && !state.temporary && state.status === 'ready',
    cancel: () => invalidate('本次已取消。可以重新运行。'),
  };
}

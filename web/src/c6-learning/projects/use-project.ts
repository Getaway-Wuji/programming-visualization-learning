import { useEffect, useRef, useState } from 'react';
import { useLearning } from '../../learning/react';
import { useUnsavedChanges } from '../../workbench/use-unsaved-changes';
import { engineBuild } from '../../generated/c6-teaching/engine-build';
import { LessonRunner, type Attempt } from '../conditions/execution';
import { contentVersion } from '../conditions/lesson';
import { issue } from '../conditions/use-activity';
import { topics, type Unit } from '../basics/lessons';
import { stageKey, maxVersions, type Version, type Report } from './archive';
import { inputProblem, evidence, type Stage } from './tasks';
import { compareDraft } from './independent';
import { readCount } from './observations';

export function useProject(task: Stage, prior?: Stage) {
  const { state, service } = useLearning();
  const id = stageKey(task.id);
  const find = (key: string) => state.c6?.rows?.drafts.find((d) => d.documentId === key);
  const [existing] = useState(() => find(id));
  const previous = prior && find(stageKey(prior.id));
  const revision = useRef(existing?.revision ?? 0);
  const [current, set] = useState<Version>(() => ({
    source: existing?.source ?? '',
    input: existing?.input ?? task.cases[0][0],
    title: existing?.project?.title ?? task.title,
    sourceRevision: existing?.sourceRevision ?? crypto.randomUUID(),
    hints: existing?.project?.hints ?? 0,
    starter: existing?.project?.starter ?? false,
    origin: existing?.project?.origin ?? null,
    ...(existing?.project
      ? Object.hasOwn(existing.project, 'inheritedHints')
        ? { inheritedHints: existing.project.inheritedHints }
        : {}
      : { inheritedHints: 0 }),
    report: existing?.project?.report ?? null,
    at: existing?.updatedAt ?? new Date().toISOString(),
  }));
  const [history, store] = useState(existing?.project?.history ?? []);
  const [result, show] = useState<{ attempt: Attempt; note: string; problemAt: number } | null>(
    null,
  );
  const [busy, runState] = useState(false);
  const [saving, saveState] = useState(false);
  const [error, warn] = useState('');
  const [failure, fail] = useState('');
  const [dirty, mark] = useState(false);
  const [runner] = useState(() => new LessonRunner());
  const token = useRef(0),
    edits = useRef(0),
    savingNow = useRef(false);
  useUnsavedChanges(dirty);
  useEffect(() => {
    const stop = () => {
      token.current++;
      runner.invalidate();
    };
    const off = service.subscribeSessionInvalidation(stop);
    return () => {
      off();
      stop();
    };
  }, [runner, service]);
  function reset() {
    token.current++;
    runner.invalidate();
    runState(false);
    show(null);
    warn('');
  }
  function update(change: Partial<Version>, invalidate = false) {
    if (invalidate) {
      reset();
      if (
        current.report?.outcome === 'passed' &&
        !history.some((v) => v.sourceRevision === current.sourceRevision) &&
        history.length < maxVersions
      )
        store((list) => [current, ...list].slice(0, maxVersions));
    }
    edits.current++;
    mark(true);
    fail('');
    set((v) => ({
      ...v,
      ...change,
      ...(invalidate
        ? {
            sourceRevision: crypto.randomUUID(),
            report: null,
            inheritedHints: change.inheritedHints ?? v.inheritedHints ?? ('unknown' as const),
          }
        : {}),
      at: new Date().toISOString(),
    }));
  }
  function checkpoint() {
    if (history.length >= maxVersions) return;
    store([current, ...history]);
    update({});
  }
  function restore(v: Version, priorId = task.id) {
    if (current.source && history.length >= maxVersions) {
      fail('请先导出或移除一个旧版，为当前稿留一份副本。');
      return;
    }
    update(
      {
        source: v.source,
        origin: priorId + ':' + v.sourceRevision,
        hints: priorId === task.id ? v.hints : 0,
        starter: v.starter,
        inheritedHints:
          typeof v.inheritedHints !== 'number'
            ? 'unknown'
            : priorId === task.id
              ? v.inheritedHints
              : Math.max(v.hints, v.inheritedHints),
        ...(priorId === task.id ? { input: v.input, title: v.title } : {}),
      },
      true,
    );
    if (current.source) store([current, ...history]);
  }
  function inherit() {
    if (!previous?.project || !prior) return;
    restore(
      {
        ...previous.project,
        source: previous.source,
        input: previous.input,
        sourceRevision: previous.sourceRevision,
        at: previous.updatedAt,
      },
      prior.id,
    );
  }
  async function save() {
    if (savingNow.current) return;
    const captured = edits.current;
    savingNow.current = true;
    saveState(true);
    fail('');
    try {
      if (existing && !existing.project) throw Error('collision');
      const {
        source,
        input,
        sourceRevision,
        title,
        hints,
        inheritedHints,
        report,
        starter,
        origin,
      } = current;
      const notes = {
        title,
        hints,
        ...(inheritedHints === undefined ? {} : { inheritedHints }),
        report,
        starter,
        origin,
      };
      await service.saveC6Draft(
        {
          documentId: id,
          source,
          input,
          sourceRevision,
          nodeRef: {
            id: 'node.c6.s' + topics[task.prerequisite[0] as Unit][1],
            version: contentVersion,
          },
          exerciseRef: null,
          project: { ...notes, history },
        },
        revision.current,
        state.sessionEpoch,
      );
      const saved = service.getState().c6?.rows?.drafts.find((d) => d.documentId === id);
      if (!saved || saved.sourceRevision !== sourceRevision) throw Error('collision');
      revision.current = saved.revision;
      if (edits.current === captured) mark(false);
    } catch (e) {
      const drafts = service.getState().c6?.rows?.drafts ?? [];
      const full =
        drafts.filter((d) => !d.evidence).length >= 64 && !drafts.some((d) => d.documentId === id);
      fail(
        full
          ? '当前稿未保存。C 课程的 64 份草稿已满。请先导出，再到新标签页展开“管理已保存草稿”，腾出一个位置后回到这里点“保存草稿”。'
          : e instanceof Error && 'code' in e && e.code === 'S_QUOTA'
            ? '当前稿未保存，存储空间不足。请先导出，清理不再需要的草稿后重试。'
            : e instanceof Error &&
                (e.message === 'collision' || ('code' in e && e.code === 'S_REVISION_CONFLICT'))
              ? '另一页面或同名草稿已占用。当前稿未保存，请先导出再刷新。'
              : '当前稿未保存，请检查存储权限、草稿数量及容量，导出后重试。',
      );
    } finally {
      saveState(false);
      savingNow.current = false;
    }
  }
  useEffect(() => {
    if (!dirty || saving || failure) return;
    const timer = setTimeout(() => void save(), current.report ? 0 : 350);
    return () => clearTimeout(timer);
  });
  async function run(submit: boolean) {
    reset();
    const { input, source, sourceRevision } = current;
    const problem = inputProblem(task, input);
    if (problem || !source.trim()) {
      warn(problem || '先在编辑区写下你的 C 程序。');
      return;
    }
    const mine = token.current;
    runState(true);
    try {
      const attempt = await runner.run(
        {
          id,
          node: task.id,
          start: '',
          expected: '',
          practice: { initial: input, cases: task.cases.map(([i, o]) => [i, o]) },
        },
        source,
        sourceRevision,
        submit ? null : input,
      );
      if (mine !== token.current || state.sessionEpoch !== service.getState().sessionEpoch) return;
      const notes =
        submit && attempt.verdict === 'passed'
          ? attempt.checks.map((c) => evidence(task, c, source))
          : [];
      const problemAt = notes.findIndex(Boolean);
      const note = notes[problemAt] ?? '';
      show({ attempt, note, problemAt });
      if (submit) {
        const report: Report = {
          ...(task.id === 'P02.2' || task.id === 'P03.2'
            ? { comparison: compareDraft(source, previous) }
            : {}),
          at: new Date().toISOString(),
          hints: current.hints,
          engine: engineBuild.wasmSha256,
          sourceHash: attempt.checks[0].packet.identity.sourceSha256,
          outcome:
            attempt.verdict === 'failed' || note.startsWith('应读')
              ? 'failed'
              : note
                ? 'unverified'
                : 'passed',
          groups: attempt.checks.map((c) => ({
            input: c.input,
            reads: readCount(c.packet),
            request: c.requestHash,
            result: c.resultHash,
          })),
        };
        update({ report, inheritedHints: current.inheritedHints ?? 'unknown' });
      }
    } catch (e) {
      if (token.current === mine) warn(issue(e));
    } finally {
      if (token.current === mine) runState(false);
    }
  }
  return {
    current,
    result,
    history,
    existing,
    busy,
    dirty,
    saving,
    error,
    failure,
    run,
    update,
    save,
    checkpoint,
    restore,
    inherit,
    canInherit: !!previous?.project && !!previous.source,
    cancel() {
      reset();
      warn('已取消，请重新运行。');
    },
    remove(i: number) {
      store(history.filter((_, j) => j !== i));
      update({});
    },
  };
}

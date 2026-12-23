import { useCallback, useState } from 'react';
import { useParams } from 'react-router';
import { PythonExecutionClient } from '../engine/python3-client';
import { PythonPlayer } from '../engine/python3-player';
import type { PythonTrace } from '../engine/python3-types';
import { useLearning } from '../learning/react';
import { Studio, type Run } from '../short-course/Studio';
import { routeSteps, type Step } from '../short-course/catalog';
import { pythonTasks } from '../short-course/python';
import { PythonNavigation } from './CoursePage';
import { TraceView } from './TraceView';
import { usePythonResource } from './use-resource';

function observation(step: Step, trace: PythonTrace) {
  const { steps } = trace;
  const count = steps.filter((s) => s.kind === 'input-read').length;
  if (step.unit === 0) return count === 1 ? undefined : '请读取一行输入。';
  if (step.unit !== 2)
    return count === 2 && steps.some((s) => s.kind === 'if-test')
      ? undefined
      : '请读两行整数并实际执行条件分支。';
  if (count !== (step.level <= 2 ? 0 : step.level === 5 ? 3 : 2)) return '核对题目需要的输入行数。';
  const player = new PythonPlayer(trace);
  const copies = new Map<number, number>();
  for (const [i, s] of steps.entries()) {
    if (s.kind === 'list-slice' && s.value?.kind === 'list-ref') copies.set(s.value.objectId, i);
    if (s.kind !== 'list-write') continue;
    const slot = s.changes.find((change) => change.op === 'slot');
    if (!slot || slot.index !== (step.level === 2 || step.level === 5 ? 0 : 1)) continue;
    const before = player.seek(i).state;
    const refs = Object.values(before.globals).flatMap((v) =>
      v.kind === 'list-ref' ? [v.objectId] : [],
    );
    if (
      refs.filter((id) => id === slot.objectId).length >= 2 &&
      refs.some(
        (id) =>
          id !== slot.objectId &&
          copies.has(id) &&
          JSON.stringify(before.objects['o' + id]) ===
            JSON.stringify(before.objects['o' + slot.objectId]),
      )
    )
      return;
  }
  return '检查写入这一步：两个名字要指向同一张表，切片副本应已保留原值。';
}
export default function ShortCourse() {
  const { slug } = useParams(),
    { service, state } = useLearning();
  const epoch = state.sessionEpoch;
  const ready = (state.snapshot?.meta.dbVersion ?? 0) >= 11 && state.recovery?.writable !== false;
  const read = useCallback((key: number) => service.readPythonCourse(key), [service]);
  const { value, failed, retry } = usePythonResource(ready ? epoch : -1, read);
  const [engine] = useState(() => new PythonExecutionClient());
  const cancel = useCallback(() => engine.invalidate(), [engine]);
  const steps = routeSteps('python'),
    index = steps.findIndex((s) => s.slug === slug),
    step = steps[index];
  if (!step) return <p role="alert">未找到这一步。</p>;
  if (ready && !value && failed) return <button onClick={retry}>重试读取草稿</button>;
  if ((ready && !value) || state.status === 'loading')
    return <p role="status">正在读取分步草稿…</p>;
  async function execute(source: string, input: string, revision: string): Promise<Run> {
    const response = await engine.run(source, input, revision);
    if (response.result.kind !== 'run') throw Error('E_INVALID_RESULT');
    const { packet } = response.result;
    const { trace, terminal } = packet;
    const end = terminal.cursor;
    const fault = terminal.diagnostic?.code;
    const key =
      trace?.steps.findIndex(
        (s) =>
          s.kind === (step.unit === 2 ? 'list-write' : step.unit === 0 ? 'input-read' : 'if-test'),
      ) ?? -1;
    return {
      end,
      cursor: key < 0 ? undefined : key + 1,
      output: trace ? new PythonPlayer(trace).seek(end).state.output : '',
      observation: trace ? observation(step, trace) : undefined,
      fault:
        fault === 'E_PY_EOF'
          ? '输入已耗尽（E_PY_EOF）。空行需按一次回车。'
          : terminal.status === 'completed' && trace
            ? undefined
            : (fault ?? terminal.status),
      replay: (cursor, seek) => (
        <TraceView
          key={response.runId}
          {...{ packet, response, source, cursor, seek }}
          playingAllowed
          playbackRate={state.snapshot?.settings.playbackRate ?? 1}
        />
      ),
    };
  }
  return (
    <section className="python-screen">
      <PythonNavigation />
      <Studio
        key={epoch + step.id}
        {...{ epoch, step, cancel, execute }}
        task={pythonTasks[index]}
        writable={ready}
        draft={value?.drafts.find((d) => d.documentId === step.id)}
        save={(source, data, revision) =>
          service.savePythonDraft(step.id, source, revision, epoch, data)
        }
      />
    </section>
  );
}

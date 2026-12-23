import { useCallback, useState } from 'react';
import { useParams } from 'react-router';
import { JavaExecutionClient } from '../engine/java-client';
import { JavaPlayer } from '../engine/java-player';
import type { JavaTrace, JavaFrame } from '../engine/java-types';
import { useLearning } from '../learning/react';
import { Studio, type Run } from '../short-course/Studio';
import { routeSteps, type Step } from '../short-course/catalog';
import { javaTasks, scaffold } from '../short-course/java';
import { JavaNavigation } from './CoursePage';
import { TraceView } from './TraceView';
import { useJavaResource } from './use-resource';

const refs = (frame: JavaFrame) =>
  Object.values(frame.bindings).flatMap((v) => (v.kind === 'ref' ? [v.objectId] : []));
function observation(step: Step, trace: JavaTrace) {
  const { steps } = trace;
  const reads = steps.filter((s) => s.kind === 'input-read');
  if (step.unit === 1) {
    if (!reads.length || !steps.some((s) => s.kind === 'while-test' || s.kind === 'for-test'))
      return '用循环处理输入。即使没有进入循环，也要检查上界。';
    if (
      step.level === 5 &&
      reads[0].value?.kind === 'int' &&
      reads.length !== reads[0].value.value + 1
    )
      return '核对实际读取的成绩个数。';
    return;
  }
  if (step.unit !== 2) {
    if (reads.length !== (step.level === 0 ? 2 : 1) || !steps.some((s) => s.kind === 'branch'))
      return '核对读入次数，并用条件分支作判断。';
    return;
  }
  const player = new JavaPlayer(trace);
  const rebind = step.level >= 4 || step.level === 1;
  if (reads.length !== (rebind ? 2 : 1)) return '请按题目指定的个数读取整数。';
  for (const [i, s] of steps.entries()) {
    const field = s.changes.find((c) => c.op === 'field');
    if (!field) continue;
    const before = player.seek(i).state;
    const ids = refs(before.frames[0]).filter(
      (id) => before.objects['o' + String(id).padStart(4, '0')]?.kind === 'instance',
    );
    const original = field.objectId;
    const aliases = ids.filter((id) => id === original).length;
    if (
      step.level === 2 &&
      aliases &&
      ids.some((id) => id !== original) &&
      field.after.kind === 'int' &&
      reads[0].value?.kind === 'int' &&
      field.after.value === reads[0].value.value
    )
      return;
    if (aliases < 2) continue;
    if (step.level === 3) return;
    if (!rebind || before.frames.length < 2) continue;
    const frame = before.frames.at(-1)!;
    const parameters = steps
      .slice(0, i)
      .flatMap((x) => x.changes)
      .find((c) => c.op === 'frame' && c.after?.id === frame.id);
    if (parameters?.op !== 'frame' || !parameters.after) continue;
    const shared = Object.entries(parameters.after.bindings)
      .filter(([, v]) => v.kind === 'ref' && v.objectId === original)
      .map(([name]) => name);
    if (!shared.length) continue;
    const [x, y] = reads.map((r) => (r.value?.kind === 'int' ? r.value.value : null));
    if (field.after.kind !== 'int' || field.after.value !== x) continue;
    let replacement: number | undefined;
    for (const next of steps.slice(i + 1)) {
      if (next.changes.some((c) => c.op === 'frame' && c.before?.id === frame.id)) break;
      for (const c of next.changes) {
        if (
          c.op === 'binding' &&
          c.frameId === frame.id &&
          shared.includes(c.name) &&
          c.before?.kind === 'ref' &&
          c.before.objectId === original &&
          c.after?.kind === 'ref' &&
          c.after.objectId !== original
        )
          replacement = c.after.objectId;
        if (
          c.op === 'field' &&
          c.objectId === replacement &&
          c.after.kind === 'int' &&
          c.after.value === y
        )
          return;
      }
    }
  }
  return rebind
    ? '在调用帧里依次核对共享对象的字段写入、形参的编号变化和新对象的写入。'
    : step.level === 2
      ? '写入时需要两个不同的对象编号。'
      : '写入时需要两个名字指向同一个对象。';
}
export default function ShortCourse() {
  const { slug } = useParams(),
    { service, state } = useLearning();
  const epoch = state.sessionEpoch;
  const ready = (state.snapshot?.meta.dbVersion ?? 0) >= 12 && state.recovery?.writable !== false;
  const read = useCallback((key: number) => service.readJavaCourse(key), [service]);
  const { value, failed, retry } = useJavaResource(ready ? epoch : -1, read);
  const [engine] = useState(() => new JavaExecutionClient());
  const cancel = useCallback(() => engine.invalidate(), [engine]);
  const steps = routeSteps('java'),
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
      (step.unit === 2 && (step.level === 2 || step.level === 3)
        ? trace?.steps.findLastIndex((s) => s.kind === 'object-write')
        : trace?.steps.findIndex((s) =>
            step.unit === 2
              ? s.changes.some(
                  (c) =>
                    c.op === 'binding' &&
                    c.before?.kind === 'ref' &&
                    c.after?.kind === 'ref' &&
                    c.before.objectId !== c.after.objectId,
                )
              : step.unit === 1
                ? s.kind.endsWith('-test')
                : s.kind === 'branch',
          )) ?? -1;
    return {
      end,
      cursor: key < 0 ? undefined : key + 1,
      output: trace ? new JavaPlayer(trace).seek(end).state.output : '',
      observation: trace && terminal.status === 'completed' ? observation(step, trace) : undefined,
      fault: terminal.status === 'completed' && trace ? undefined : (fault ?? terminal.status),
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
    <section className="python-screen java-screen">
      <JavaNavigation />
      <Studio
        key={epoch + step.id}
        {...{ epoch, step, cancel, execute }}
        template={scaffold}
        task={javaTasks[index]}
        writable={ready}
        draft={value?.drafts.find((d) => d.documentId === step.id)}
        save={(source, data, revision) =>
          service.saveJavaDraft(step.id, source, revision, epoch, data)
        }
      />
    </section>
  );
}

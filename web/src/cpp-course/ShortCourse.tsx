import { useCallback, useState } from 'react';
import { useParams } from 'react-router';
import { CppCourseClient } from '../engine/cpp-course-client';
import { useLearning } from '../learning/react';
import { Studio, type Run } from '../short-course/Studio';
import { routeSteps } from '../short-course/catalog';
import { cppTasks } from '../short-course/cpp';
import { CppNav } from './CoursePage';
import { CppTrace } from './Trace';
import { useJavaResource } from '../java/use-resource';
import { inspectCpp } from './observe';
export default function ShortCourse() {
  const { slug } = useParams(),
    { service, state } = useLearning();
  const epoch = state.sessionEpoch;
  const ready = (state.snapshot?.meta.dbVersion ?? 0) >= 13 && state.recovery?.writable !== false;
  const read = useCallback((key: number) => service.readCppCourse(key), [service]);
  const { value, failed, retry } = useJavaResource(ready ? epoch : -1, read);
  const [engine] = useState(() => new CppCourseClient());
  const cancel = useCallback(() => engine.invalidate(), [engine]);
  const steps = routeSteps('cpp'),
    index = steps.findIndex((s) => s.slug === slug),
    step = steps[index];
  if (!step) return <p role="alert">未找到这一步。</p>;
  if (ready && !value && failed) return <button onClick={retry}>重试读取草稿</button>;
  if ((ready && !value) || state.status === 'loading')
    return <p role="status">正在读取分步草稿…</p>;
  async function execute(source: string, input: string, revision: string): Promise<Run> {
    const tokens = input.trim() ? input.trim().split(/\s+/u) : [];
    if (
      tokens.length > 30 ||
      tokens.some((t) => !/^[+-]?\d+$/u.test(t) || Math.abs(Number(t)) > 999)
    )
      throw Error('请输入最多 30 个 −999 至 999 的整数，以空格分隔。');
    const response = await engine.run(
      source,
      { kind: 'integers', values: tokens.map(Number) },
      revision,
    );
    const packet = response.replay;
    const steps = packet?.trace?.steps ?? [];
    return {
      ...inspectCpp(step, steps, tokens.length, Number(tokens[0])),
      end: packet?.terminal.cursor ?? 0,
      output: steps
        .flatMap((s) => s.changes.map((c) => (c.op === 'output' ? c.append : '')))
        .join(''),
      fault:
        response.status === 'completed' && packet?.trace
          ? undefined
          : (response.diagnostic?.code ?? packet?.terminal.code ?? response.status),
      replay: (cursor, seek) =>
        packet && (
          <CppTrace
            key={packet.identity.runId}
            {...{ packet, source, cursor, seek }}
            playbackRate={state.snapshot?.settings.playbackRate ?? 1}
          />
        ),
    };
  }
  return (
    <section className="python-screen cpp-screen">
      <CppNav />
      <Studio
        key={epoch + step.id}
        {...{ epoch, step, cancel, execute }}

        task={{
          ...cppTasks[index],
          observe:
            step.unit === 2
              ? '定位写入，比较调用帧、对象编号与别名。传值时核对独立形参的初值、写入和返回，引用时核对别名写入原对象。同值写入可能没有差值，需用调用行确认实参来源。'
              : step.unit === 0
                ? '对照两次输入与判断步骤，看哪个分支写入了结果。'
                : '核查循环判断和数组写入。同值写入只留计数。请沿下标对照每次比较，确认边界来自这组数据。',
        }}
        writable={ready}
        draft={value?.drafts.find((d) => d.documentId === step.id)}
        save={(source, data, revision) =>
          service.saveCppDraft(step.id, source, revision, epoch, data)
        }
      />
    </section>
  );
}

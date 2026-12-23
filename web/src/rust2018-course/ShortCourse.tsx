import { useCallback, useState } from 'react';
import { useParams } from 'react-router';
import { Rust2018Client } from '../engine/rust2018-client';
import { useLearning } from '../learning/react';
import { Studio, type Run } from '../short-course/Studio';
import { routeSteps } from '../short-course/catalog';
import { rustTasks } from '../short-course/rust';
import { RustNav } from './CoursePage';
import { RustTrace } from './Trace';
import { useJavaResource } from '../java/use-resource';
import { inspectRust } from './observe';
import { rustSourcePositions } from './source';
export default function ShortCourse() {
  const { slug } = useParams(),
    { service, state } = useLearning();
  const epoch = state.sessionEpoch;
  const ready = (state.snapshot?.meta.dbVersion ?? 0) >= 14 && state.recovery?.writable !== false;
  const read = useCallback((key: number) => service.readRustCourse(key), [service]);
  const { value, failed, retry } = useJavaResource(ready ? epoch : -1, read);
  const [engine] = useState(() => new Rust2018Client());
  const cancel = useCallback(() => engine.invalidate(), [engine]);
  const steps = routeSteps('rust'),
    index = steps.findIndex((s) => s.slug === slug),
    step = steps[index];
  if (!step) return <p role="alert">未找到这一步。</p>;
  if (ready && !value && failed) return <button onClick={retry}>重试读取草稿</button>;
  if ((ready && !value) || state.status === 'loading')
    return <p role="status">正在读取分步草稿…</p>;
  async function execute(source: string, input: string, revision: string): Promise<Run> {
    const response = await engine.run(source, input, revision);
    const packet = response.replay,
      diag = response.diagnostic ?? packet?.terminal.diagnostic;
    const pos = diag && rustSourcePositions(source).get(diag.byteRange.start);
    const steps = packet?.trace.steps ?? [];
    const problem = diag
      ? diag.code +
        (pos
          ? ' · 第 ' +
            pos.line +
            ' 行第 ' +
            pos.column +
            ' 列 · ' +
            source.split(/\r\n?|\n/)[pos.line - 1].trim()
          : '') +
        (diag.code === 'E_MOVED'
          ? '。旧绑定已移动。回看交出所有权的一行，判断是否需要保留原件。'
          : '') +
        (packet ? '' : ' 静态检查未通过，没有可回放的执行。')
      : response.status;
    return {
      ...inspectRust(step, steps),
      output:
        steps
          .flatMap((s) => s.changes.flatMap((c) => (c.component === 'output' ? [c.after] : [])))
          .at(-1) ?? '',
      fault: response.status === 'completed' && packet ? undefined : problem,
      end: packet?.terminal.cursor ?? 0,
      replay: (cursor, seek) =>
        packet && (
          <RustTrace
            key={response.identity.runId}
            {...{ response, source, cursor, seek }}
            playbackRate={state.snapshot?.settings.playbackRate ?? 1}
          />
        ),
    };
  }
  return (
    <section className="python-screen rust-screen">
      <RustNav />
      <Studio
        key={epoch + step.id}
        {...{ epoch, step, cancel, execute }}

        task={{
          ...rustTasks[index],
          observe:
            step.unit === 0
              ? '先比较两个绑定，核对写入前后的数值或数组编号。轨迹能看到同值对象和写入，复制的来源还需对照赋值行。'
              : step.unit === 1
                ? '看 move 后失效的旧绑定，再看 clone 是否产生新编号。若出现静态诊断，请按行列检查源码。'
                : '定位到写入时查看活动借用，前进到返回后看目标绑定。课内只演示调用实参借用，不涵盖通用生命周期分析或 Cargo。',
        }}
        writable={ready}
        draft={value?.drafts.find((d) => d.documentId === step.id)}
        save={(source, data, revision) =>
          service.saveRustDraft(step.id, source, revision, epoch, data)
        }
      />
    </section>
  );
}

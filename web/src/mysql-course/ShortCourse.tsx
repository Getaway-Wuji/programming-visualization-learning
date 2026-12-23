import { useCallback, useState } from 'react';
import { useParams } from 'react-router';
import { MysqlClient } from '../engine/mysql-client';
import { initialMysqlState, mysqlEqual } from '../engine/mysql-data';
import { MysqlPlayer } from '../engine/mysql-player';
import type { MysqlSession } from '../engine/mysql-types';
import type { MysqlDraft } from '../storage/mysql-course';
import { useLearning } from '../learning/react';
import { useJavaResource } from '../java/use-resource';
import { Studio, type Run } from '../short-course/Studio';
import { routeSteps, type Step } from '../short-course/catalog';
import { library, mysqlTasks } from '../short-course/mysql';
import { MysqlNav } from './CoursePage';
import { MysqlTrace } from './Trace';
import { MysqlDatabaseTables, MysqlResultTable } from './Tables';
import { mysqlSourcePositions } from './source';
import { inspectQuery, resultRows } from './observe';

const countScope =
  '轨迹能看出连接、分组与聚合，不能确认你数了哪一列。定位分组这一步，检查 COUNT 括号里的内容，再对照无人借阅的书。';
const transactionScope = '回放后退只改变观察位置。ROLLBACK 才撤销未提交的写入，COMMIT 会保留它。';
const observe = [
  '先看 books 表里各行的顺序，再定位筛选或投影，比较哪些行和列出现在结果中。',
  countScope,
  transactionScope +
    '试试仅运行开启事务和写入两句，保存并刷新，再单独运行 ROLLBACK。核查副本不改试跑库。',
  transactionScope + countScope,
];

export default function ShortCourse() {
  const { slug } = useParams(),
    { state, service } = useLearning();
  const epoch = state.sessionEpoch;
  const ready = (state.snapshot?.meta.dbVersion ?? 0) >= 15 && state.recovery?.writable !== false;
  const read = useCallback((key: number) => service.readMysqlCourse(key), [service]);
  const { value, failed, retry } = useJavaResource(ready ? epoch : -1, read);
  const steps = routeSteps('mysql'),
    index = steps.findIndex((s) => s.slug === slug),
    step = steps[index];
  if (!step) return <p role="alert">未找到这一步。</p>;
  if (ready && !value && failed) return <button onClick={retry}>重试读取草稿</button>;
  if ((ready && !value) || state.status === 'loading') return <p role="status">正在恢复试跑库…</p>;
  return (
    <section className="python-screen mysql-screen">
      <MysqlNav />
      <Library
        key={epoch + step.id}
        {...{ index, step, ready, epoch }}
        draft={value?.drafts.find((d) => d.documentId === step.id)}
      />
    </section>
  );
}
function Library({
  step,
  index,
  draft,
  ready,
  epoch,
}: {
  step: Step;
  index: number;
  draft?: MysqlDraft;
  ready: boolean;
  epoch: number;
}) {
  const { service, state } = useLearning();
  const task = mysqlTasks[index];
  const [client] = useState(() => new MysqlClient());
  const cancel = useCallback(() => client.invalidate(), [client]);
  // Only a changed trial session overrides the editable initial data.
  const [live, setLive] = useState<MysqlSession | null>(() => {
    if (!draft?.experiment) return null;
    try {
      return mysqlEqual(library(draft.experiment.input), draft.session) ? null : draft.session;
    } catch {
      return draft.session;
    }
  });
  const [saved, setSaved] = useState(live);
  const preview = (input: string) => {
    try {
      return (
        <div role="region" aria-label="试跑库">
          <MysqlDatabaseTables
            compact
            state={initialMysqlState(live ?? library(input))}
            historical={false}
          />
        </div>
      );
    } catch {
      return <p role="alert">先填三个库存数，之后可加借阅书号。</p>;
    }
  };
  async function execute(
    source: string,
    input: string,
    revision: string,
    group: number,
    locate: (start: number, end: number) => void,
  ): Promise<Run> {
    const seed = library(input),
      check = group >= 0;
    const response = await client.run(source, check || !live ? seed : live, revision);
    const packet = response.replay;
    const player = packet && new MysqlPlayer(packet);
    const end = player?.length ?? 0;
    const final = player?.seek(end);
    const positions = mysqlSourcePositions(source);
    const diag = response.diagnostic ?? packet?.terminal.diagnostic;
    const pos = diag && positions.get(diag.byteRange.start);
    const fault =
      response.status === 'completed' && final
        ? undefined
        : (diag?.code ?? response.status) +
          (pos ? ' · 第 ' + pos.line + ' 行第 ' + pos.column + ' 列' : '');
    const count = step.unit === 1 || step.unit === 3;
    const problem =
      check && final && !fault ? inspectQuery(step, response, final, group) : undefined;
    return {
      accept: () => {
        if (final) setLive(mysqlEqual(seed, final.session) ? null : final.session);
      },
      end,
      output: final ? resultRows(final.result) : '',
      fault,
      observation: problem,
      mismatch: count
        ? (problem ?? '对照实际行数和分组。COUNT(*) 会把未匹配的占位行也算一次，检查右表非空编号。')
        : undefined,
      cursor: packet?.trace.steps.find((s) =>
        step.unit >= 2
          ? s.event === 'insert' || s.event === 'update'
          : step.unit === 1
            ? s.event === 'join'
            : s.event === 'filter' || s.event === 'project',
      )?.seq,
      replay: (cursor, seek) => {
        if (!player) return null;
        const view = player.seek(cursor);
        return (
          <div className="mysql-replay" key={response.identity.runId}>
            <h2>
              {check ? '核查副本' : '本次运行'} · 第 {cursor} 步
            </h2>
            <MysqlResultTable result={view.result} />
            <MysqlTrace
              {...{ response, source, cursor, seek }}
              playbackRate={state.snapshot?.settings.playbackRate ?? 1}
              exporting={false}
              locate={(range) => {
                const start = positions.get(range.start),
                  stop = positions.get(range.end);
                if (start && stop) {
                  locate(start.utf16Offset, stop.utf16Offset);
                }
              }}
            />
            <MysqlDatabaseTables state={view} historical={cursor !== end} />
          </div>
        );
      },
    };
  }
  return (
    <Studio
      {...{ epoch, step, cancel, execute, draft }}
      writable={ready}
      task={{
        ...task,
        observe: observe[step.unit],
      }}
      database={{
        preview,
        changed: !!live,
        dirty: !mysqlEqual(saved, live),
        reset: () => setLive(null),
      }}
      save={async (source, experiment, revision) => {
        const record = await service.saveMysqlDraft(
          step.id,
          { source, session: live ?? library(experiment.input) },
          revision,
          epoch,
          experiment,
        );
        setSaved(live);
        return record;
      }}
    />
  );
}

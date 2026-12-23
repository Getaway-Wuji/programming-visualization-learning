import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useLearning } from '../learning/react';
import { useReviews } from '../review-scheduler/react';
import { reviewGroups } from '../review-scheduler/model';
import { engineBuild } from '../generated/c6-teaching/engine-build';
import { assistance, evidenceOf, type ResultFact } from './evidence';
import { factName, helpText } from './ActivityStatus';
import { copy, draftId, isUnit, lessons, path, topics, type Unit } from './basics/lessons';
import { activity, isTask } from './conditions/lesson';
import { LessonRunner } from './conditions/execution';
import { activityProof } from './activity-proof';
import { c6IndependentHref } from './independent';

function label(id: string) {
  const [, , unit, stage] = id.split('.');
  if (stage === 'why') return { name: '解释变量复制', to: '/notebook?explain=copy' };
  if (unit === 'C05' && isTask(stage))
    return { name: activity(stage).title, to: '/c6/conditions/' + stage };
  return {
    name: isUnit(unit) ? (lessons[unit][stage]?.title ?? id) : id,
    to: isUnit(unit) ? path(unit, stage) : '/courses',
  };
}
function Explain() {
  const [query] = useSearchParams();
  const { service, state } = useLearning();
  const [runner] = useState(() => new LessonRunner());
  const [choice, choose] = useState('');
  const [why, setWhy] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => () => runner.invalidate(), [runner]);
  const source = copy(13),
    id = draftId('C02', 'why');
  async function check() {
    const revision = crypto.randomUUID();
    setBusy(true);
    try {
      const a = await runner.run(
        { id, start: source, node: 'node.c6.s3.2', expected: '20 13' },
        source,
        revision,
        null,
      );
      if (a.verdict !== 'passed') throw Error();
      const event = await activityProof(a, source, revision, source, undefined, false, 0, [
        choice,
        why,
      ]);
      await service.recordC6Activity(event, state.sessionEpoch, () => true);
      setMessage(
        '实际输出 ' +
          a.checks[0].actual.trim() +
          '。' +
          (event.fact?.outcome === 'reason' ? '预测和理由都对。' : '再试一次。') +
          '赋值时 b 取到 13，之后只改写了 a。',
      );
    } catch {
      setMessage('未能完成核验或保存，请重试。');
    } finally {
      setBusy(false);
    }
  }
  return (
    <details open={query.get('explain') === 'copy'}>
      <summary>解释一步 · 改写 a 后，b 会跟着变吗？</summary>
      <pre className="c6-source-read">{source}</pre>
      <div className="c6-action-row">
        <label>
          先猜输出{' '}
          <select
            value={choice}
            disabled={busy}
            onChange={(e) => {
              choose(e.target.value);
              setMessage('');
            }}
          >
            <option value="">请选择</option>
            <option>13 20</option>
            <option>20 13</option>
            <option>20 20</option>
          </select>
        </label>
        <label>
          再选理由{' '}
          <select
            value={why}
            disabled={busy}
            onChange={(e) => {
              setWhy(e.target.value);
              setMessage('');
            }}
          >
            <option value="">请选择</option>
            <option value="alias">两个名字指向同一位置</option>
            <option value="copy">赋值时复制当时的值</option>
            <option value="later">打印时才给 b 赋值</option>
          </select>
        </label>
        <button disabled={busy || !choice || !why} onClick={check}>
          运行并核对理由
        </button>
      </div>
      <p role="status">{message}</p>
    </details>
  );
}
function historyName(f: ResultFact, task: string) {
  return factName(f, task).replace('本次独立写出', '曾独立写出');
}
function Fact({ value, task }: { value: ResultFact; task: string }) {
  const { state } = useLearning();
  const historical =
    value.generation !== state.snapshot?.meta.generation || value.engine !== engineBuild.wasmSha256;
  return (
    <div>
      {value.day} · {historical ? '备份或旧版记录，未重新验证' : historyName(value, task)}
      {value.help ? ' · ' + helpText(value.help) : ''}
      <details>
        <summary>{value.groups} 组 · 查看依据</summary>
        <p>
          题目 {task} · 稿件 {value.source.slice(0, 12)} · 运行 {value.id.slice(0, 8)} · 引擎{' '}
          {value.engine.slice(0, 12)} · 结果摘要 {value.digest.slice(0, 12)}
        </p>
      </details>
    </div>
  );
}
export function EvidencePanel({ mistake }: { mistake?: string }) {
  const { state } = useLearning();
  const { state: plan } = useReviews();
  const [skip, setSkip] = useState(0);
  const drafts = state.c6?.rows?.drafts ?? [];
  const rows = evidenceOf(drafts);
  const failed = rows.filter((r) => r.latest?.outcome === 'failed').reverse();
  const due =
    plan.today && plan.status === 'ready'
      ? reviewGroups(plan.rows, plan.today).due.find((r) => r.packageRef.id === 'content.c.primer6')
      : undefined;
  const focus = rows.at(-1)?.task.split('.')[2];
  const unit = focus && isUnit(focus) ? focus : 'C05';
  const next =
    unit === 'C02'
      ? 'stock'
      : unit === 'C05'
        ? rows.some((r) => r.task === draftId(unit, 'loan'))
          ? 'bus'
          : 'loan'
        : 'change';
  const todo = [
    ...failed.map((r) => ({ ...label(r.task), reason: '上次检查没通过，先修这一题' })),
    ...(mistake
      ? [{ name: '重做教材错题', to: c6IndependentHref(mistake), reason: '最近一次判题未通过' }]
      : []),
    ...(due
      ? [
          {
            name: '复习到期内容',
            to:
              due.kind === 'exercise'
                ? c6IndependentHref(due.subjectRef.id)
                : '/lessons/' + due.lessonRef.id,
            reason: '今天的复习卡已到期',
          },
        ]
      : []),
    ...drafts
      .filter((d) => d.project && d.project.report?.outcome !== 'passed')
      .slice(-1)
      .map((d) => ({
        name: d.project!.title,
        to: '/c6/projects/' + d.documentId.slice(-5),
        reason: '这个作品阶段还需检查',
      })),
    {
      ...label(draftId(unit, next)),
      reason: rows.some((r) => r.task === draftId(unit, next))
        ? '再试这道变式'
        : '换个规则，试试能否自己写出来',
    },
    { ...label(draftId('C02', 'why')), reason: '先猜，再用运行结果核对理由' },
  ];
  const tip = todo[skip % todo.length];
  return (
    <section className="c6-section activity-evidence" data-testid="evidence-panel">
      <h2>动手课 · 下一步</h2>
      <div className="c6-action-row">
        <Link className="text-link" to={tip.to}>
          {tip.name} →
        </Link>
        <span>{tip.reason}</span>
        <button onClick={() => setSkip(skip + 1)}>换一项</button>
      </div>
      <Explain key={state.snapshot?.meta.generation} />
      {failed.length > 0 && (
        <p>
          动手课待修正 {failed.length} 题{' '}
          {failed.map((r) => (
            <Link className="text-link" key={r.task} to={label(r.task).to}>
              {label(r.task).name}{' '}
            </Link>
          ))}
        </p>
      )}
      <details>
        <summary>查看十课学习依据 · {rows.filter((r) => r.latest).length} 项有检查记录</summary>
        <p>
          阅读、教材判题和动手课分开记录。独立写出表示从空白开始、未使用站内帮助且通过本题检查。本站无法核实外部帮助。新场景程序仅验证这一题，实际迁移还需另测。
        </p>
        {(Object.keys(topics) as Unit[]).sort().map((u) => {
          const [title, ref] = topics[u],
            lesson = 'lesson.c6.s' + ref;
          const own = rows.filter((r) => r.task.split('.')[2] === u);
          const read = state.projection?.lessons.some((l) => l.id === lesson && l.completed);
          const exam = state.projection?.exercises.some(
            (e) => e.id === 'exercise.c6.s' + ref && e.passed,
          );
          const primary = draftId(u, u === 'C05' ? 'cash' : '5');
          const alt = draftId(u, u === 'C05' ? 'loan' : u === 'C02' ? 'stock' : 'change');
          const proved = own.filter(
            (r) =>
              r.first?.generation === state.snapshot?.meta.generation &&
              r.first?.engine === engineBuild.wasmSha256,
          );
          return (
            <details key={u}>
              <summary>
                {u} · {title} · {read ? '已读' : state.projection ? '未读完' : '阅读待确认'}
                {exam ? ' · 教材题通过' : ''} ·{' '}
                {proved.length
                  ? proved.map((r) => historyName(r.first!, r.task)).join('、')
                  : '独立与应用未验证'}
              </summary>
              <div className="c6-action-row">
                <Link to={'/lessons/' + lesson}>教材 {ref}</Link>
                {exam && <Link to={'/practice/exercise.c6.s' + ref}>教材判题</Link>}
                <Link to={label(primary).to}>独立题</Link>
                <Link to={label(alt).to}>换场景</Link>
              </div>
              {own.length === 0 && <p>解释、独立作答和迁移未验证。</p>}
              {own.map((r) => (
                <div className="evidence-record" key={r.task}>
                  <Link className="text-link" to={label(r.task).to}>
                    {label(r.task).name}
                  </Link>{' '}
                  {helpText(assistance(rows, r.task))}
                  {r.helpAt && ' · ' + new Date(r.helpAt).toLocaleDateString('zh-CN')}
                  {r.first && r.first.id !== r.latest?.id && <Fact value={r.first} task={r.task} />}
                  {r.latest ? <Fact value={r.latest} task={r.task} /> : <p>尚无检查结果</p>}
                </div>
              ))}
              {drafts
                .filter(
                  (d) =>
                    d.documentId.startsWith('c.hands-on.' + u + '.') &&
                    !own.some((r) => r.task === d.documentId),
                )
                .map((d) => (
                  <p key={d.documentId}>
                    <Link to={label(d.documentId).to}>{label(d.documentId).name}</Link> ·
                    仅有草稿，独立未验证
                  </p>
                ))}
            </details>
          );
        })}
      </details>
      <details>
        <summary>作品阶段与检查记录</summary>
        {drafts
          .filter((d) => d.project)
          .map((d) => (
            <p key={d.documentId}>
              <Link className="text-link" to={'/c6/projects/' + d.documentId.slice(-5)}>
                {d.documentId.slice(-5)} · {d.project!.title}
              </Link>{' '}
              {d.project!.report?.outcome === 'passed'
                ? '曾通过检查'
                : d.project!.report?.outcome === 'failed'
                  ? '上次未通过'
                  : '待核验'}{' '}
              · 独立未验证
            </p>
          ))}
        <Link to="/c6/projects/P01.1">打开成绩单第一关</Link>
      </details>
    </section>
  );
}

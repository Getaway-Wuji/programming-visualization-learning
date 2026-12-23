import { useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { CodeEditor, type CodeEditorHandle } from '../../components/CodeEditor';
import { useLearning } from '../../learning/react';
import { C6Boundary } from '../CoursePages';
import { contentVersion } from '../conditions/lesson';
import { Playback } from '../conditions/Playback';
import { projects, route, type Stage } from './tasks';
import { maxVersions, type Version } from './archive';
import { readCount } from './observations';
import { useProject } from './use-project';
import '../conditions/conditions.css';
import './projects.css';
import { RecordRows } from './RecordRows';

const skeleton = '#include <stdio.h>\n\nint main(void) {\n    \n    return 0;\n}\n';
function status(v: Version) {
  return (
    (v.report
      ? { passed: '曾通过', failed: '未通过', unverified: '方法待确认' }[v.report.outcome]
      : '尚未验收') +
    ' · ' +
    (v.hints
      ? '提示 ' + v.hints + ' 级'
      : v.inheritedHints === undefined
        ? '旧版未记检查时的提示'
        : '本稿未开提示') +
    (typeof v.inheritedHints !== 'number'
      ? ' · 历史帮助未知'
      : v.inheritedHints
        ? ' · 前稿提示 ' + v.inheritedHints + ' 级'
        : '') +
    (v.starter ? ' · 用过空框架' : '') +
    (v.origin ? ' · 来自 ' + v.origin.split(':')[0] : '')
  );
}
function download(name: string, body: string) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([body], { type: 'text/plain;charset=utf-8' }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
export default function ProjectsPage() {
  const { state } = useLearning(),
    { stage } = useParams();
  const project = projects.find((p) => p.stages.some((s) => s.id === stage));
  return (
    <C6Boundary>
      {project && state.c6?.index?.packageRef.version === contentVersion ? (
        <Studio
          key={stage}
          name={project.name}
          stages={project.stages}
          index={project.stages.findIndex((t) => t.id === stage)}
        />
      ) : (
        <p role="alert">
          没有找到对应版本的作品。<Link to="/courses">返回 C 目录</Link>
        </p>
      )}
    </C6Boundary>
  );
}
function Studio({ name, stages, index }: { name: string; stages: Stage[]; index: number }) {
  const task = stages[index],
    prior = stages[index - 1],
    next = stages[index + 1];
  const work = useProject(task, prior);
  const { current: v, history, result } = work;
  const editor = useRef<CodeEditorHandle>(null);
  const writing = useRef<HTMLDivElement>(null);
  function showEditor() {
    writing.current?.scrollIntoView({ behavior: 'instant', block: 'center' });
  }
  const feedback = useRef<HTMLElement>(null);
  const [selected, choose] = useState(-1);
  const check = result?.attempt.checks.at(selected === -1 ? result.problemAt : selected);
  const sample = task.cases[0];
  const warm = task.warmup;
  const [revealed, reveal] = useState(false);
  const summary =
    result?.attempt.verdict === 'trial'
      ? '试跑结果'
      : result?.attempt.verdict === 'failed'
        ? '这组没有通过'
        : result?.note
          ? result.note.startsWith('应读')
            ? '输出相符，读数不符'
            : '输出相符，操作待核对'
          : '本阶段检查通过';
  const first = history[0];
  const variant = task.id === 'P02.2' || task.id === 'P03.2';
  const comparison = v.report?.comparison;
  const filename = task.id + '-' + v.sourceRevision.slice(0, 8);
  return (
    <article className="conditions project-studio">
      <div className="condition-breadcrumb">
        <Link to="/courses">C 课程目录</Link> / {name} · 第 {index + 1} 阶段，共 {stages.length}{' '}
        阶段
      </div>
      <nav aria-label="作品阶段">
        {stages.map((s, i) => (
          <Link
            key={s.id}
            to={route(s.id)}
            aria-label={i + 1 + ' ' + s.title}
            aria-current={i === index ? 'step' : undefined}
          >
            {i + 1}
            <span> {s.title}</span>
          </Link>
        ))}
      </nav>
      <div className="project-heading">
        <h1>{task.title}</h1>
        <button
          className="project-jump"
          onClick={() => {
            editor.current?.focus();
            showEditor();
          }}
        >
          去写代码
        </button>
      </div>
      <p>{task.goal}</p>
      <div className="project-example">
        <div>
          <strong>输入</strong>
          <pre>{sample[0]}</pre>
        </div>
        <div>
          <strong>应输出</strong>
          <pre>{sample[1]}</pre>
        </div>
      </div>
      <p>{task.contract} 数字之间留一个空格。这里每次 scanf 读一个数。</p>
      {warm && (
        <details className="project-warm">
          <summary>先学一招 · {warm[0]}</summary>
          <p>{warm[1]}</p>
          <button onClick={() => reveal(!revealed)}>核对想法</button>
          {revealed && (
            <p>
              {warm[2]}。{warm[3]}
            </p>
          )}
        </details>
      )}
      <div className="condition-grid">
        <section>
          <div className="condition-controls">
            <h2>{!v.source && task.id.slice(0, 3) !== 'P01' ? '独立试写' : '我的 C 程序'}</h2>
            {work.canInherit && <button onClick={work.inherit}>从上一阶段续写</button>}
            {!v.source && (
              <button onClick={() => work.update({ source: skeleton, starter: true }, true)}>
                使用空框架
              </button>
            )}
          </div>
          {prior && !work.canInherit && !v.source && (
            <p className="muted">
              可以从空白开始，或先<Link to={route(prior.id)}>保存上一阶段的稿件</Link>。
            </p>
          )}
          <div ref={writing}>
            <CodeEditor
              label="作品 C 源码"
              ref={editor}
              value={v.source}
              onChange={(source) => work.update({ source }, true)}
            />
          </div>
          <label className="project-input">
            试跑输入
            <textarea
              rows={1}
              maxLength={256}
              value={v.input}
              onChange={(e) => work.update({ input: e.target.value }, true)}
            />
          </label>
          <div className="condition-controls">
            <button
              disabled={work.busy}
              onClick={() => {
                choose(-1);
                void work.run(false);
              }}
            >
              试跑
            </button>
            <button
              disabled={work.busy}
              className="button button-primary"
              onClick={() => {
                choose(-1);
                void work.run(true);
              }}
            >
              检查本阶段
            </button>
            {work.busy && <button onClick={work.cancel}>取消</button>}
            <button disabled={work.saving} onClick={() => void work.save()}>
              保存草稿
            </button>
          </div>
          <div role="status">
            {work.saving
              ? '保存中…'
              : work.dirty
                ? '尚未保存'
                : work.existing || v.report || v.source
                  ? '已保存到本机'
                  : '编辑后自动保存到本机'}
          </div>
          {work.failure && (
            <p role="alert">
              {work.failure}{' '}
              <Link
                target="_blank"
                rel="noopener"
                to="/c6/program/teach.c6.ch01.welcome?node=c6.ch01"
              >
                在新标签页管理已保存草稿
              </Link>
            </p>
          )}
          {work.error && <p role="alert">{work.error}</p>}
          <button
            className="project-jump"
            onClick={() => {
              const target = feedback.current;
              if (!target) return;
              target.focus({ preventScroll: true });
              target.scrollIntoView({ block: 'start', behavior: 'instant' });
            }}
          >
            查看反馈和提示
          </button>
          <div className="condition-controls">
            <label>
              本阶段稿名
              <input
                maxLength={48}
                value={v.title}
                onChange={(e) => work.update({ title: e.target.value })}
              />
            </label>
            <button disabled={!v.source || history.length >= maxVersions} onClick={work.checkpoint}>
              另存版本
            </button>
          </div>
          <details className="project-history">
            <summary>
              回看与恢复 · {history.length} / {maxVersions} 版
            </summary>
            <p>
              {status(v)}
              。恢复时保留当前稿，检查结果需重跑。版本存满后，请先导出并移除不再需要的副本。
            </p>
            {first && (
              <p>
                与最近副本相比，{first.source === v.source ? '源码相同' : '源码有修改'}，
                {first.input === v.input ? '输入相同' : '输入有修改'}。
              </p>
            )}
            {history.map((h, i) => (
              <details key={h.at + i}>
                <summary>
                  {h.title} · {new Date(h.at).toLocaleString('zh-CN')}
                </summary>
                <p>{status(h)}</p>
                <pre>{h.source}</pre>
                <p>
                  输入 <code>{h.input}</code>
                </p>
                <div className="condition-controls">
                  <button onClick={() => work.restore(h)}>恢复这一版</button>
                  <button
                    onClick={() => download(task.id + '-' + h.sourceRevision + '.c', h.source)}
                  >
                    带走副本
                  </button>
                  <button
                    onClick={() => {
                      if (window.confirm('移除这份历史副本？当前编辑稿会保留。')) work.remove(i);
                    }}
                  >
                    移除副本
                  </button>
                </div>
              </details>
            ))}
          </details>
          <div className="condition-controls">
            <button onClick={() => download(filename + '.c', v.source)}>导出源码</button>
            <button
              onClick={() =>
                download(
                  filename + '.json',
                  JSON.stringify({ stage: task.id, version: 1, current: v, history }, null, 2),
                )
              }
            >
              导出作品记录
            </button>
          </div>
          <p className="muted">
            作品记录含本阶段源码、输入、版本和帮助记录。恢复整份档案请用本地备份。
          </p>
        </section>
        <section className="condition-results" ref={feedback} tabIndex={-1}>
          <h2 aria-live="polite">
            {work.busy ? '正在运行…' : result ? summary : '验收前先试一组'}
          </h2>
          {!result && (
            <>
              <p>{task.fault}</p>
              {variant && <p>可以自己重写，也可以修改原稿再检查。两版分开保存。</p>}
              <p className="muted">
                试跑使用左侧或上方输入。检查会另跑 {task.cases.length}{' '}
                组，核对实际读数、输出及本阶段要求。有限样例通过只代表本次检查，不计教材进度。
              </p>
              {(work.existing || v.origin) && <p>{status(v)}。请重新检查当前稿。</p>}
            </>
          )}
          {result && check && (
            <>
              <p role="status">已运行 {result.attempt.checks.length} 组</p>
              {result.note && (
                <p role="alert">
                  第 {result.problemAt + 1} 组 · {result.note}{' '}
                  {result.note.startsWith('应读')
                    ? '修改读入逻辑后再试。'
                    : '其他写法可能超出当前轨迹识别范围，可以修改后重新检查。'}
                </p>
              )}
              <div className="condition-controls">
                {result.attempt.checks.map((c, i) => (
                  <button key={i} aria-pressed={c === check} onClick={() => choose(i)}>
                    第 {i + 1} 组
                  </button>
                ))}
              </div>
              <p>
                输入 <code>{check.input}</code> · 实际读入 {readCount(check.packet)} 个数
              </p>
              <div className="project-example">
                {check.expected !== null && (
                  <div>
                    应输出<pre>{check.expected}</pre>
                  </div>
                )}
                <div>
                  实际输出<pre>{check.actual || '（空）'}</pre>
                </div>
              </div>
              {result.attempt.verdict === 'failed' && (
                <p role="alert">{task.fault} 请检查首次不同的位置、空格和换行，修改后再试。</p>
              )}
              {variant && result.attempt.verdict === 'passed' && !result.note && (
                <p className="project-compare">
                  {comparison?.change === 'same'
                    ? '和保存过的原稿相同，忽略排版和注释。未确认改稿。'
                    : comparison
                      ? '和保存的原稿有差异。'
                      : '没有可对照的原稿。'}
                  {task.id === 'P03.2'
                    ? '四次输入由题面拦截。通过合法样例无法证明程序内部也限制了三次。'
                    : '本次只核对新规则下的行为。'}
                  不能据此认定独立完成。
                </p>
              )}
              {result.attempt.verdict === 'passed' && !result.note && (
                <p>
                  {next ? (
                    work.dirty ? (
                      <span>保存本稿后可到下一阶段续写。</span>
                    ) : (
                      <Link to={route(next.id)}>进入下一阶段 · {next.title}</Link>
                    )
                  ) : variant ? (
                    '换一组边界输入试跑，回看决定结果的那一步。'
                  ) : (
                    '最后一关已核对。试着向同伴解释每一步，再换一组输入检验。'
                  )}
                </p>
              )}
            </>
          )}
          <div className="condition-controls">
            <Link
              to={
                task.prerequisite[0] === 'C05'
                  ? '/c6/conditions'
                  : '/c6/basics/' + task.prerequisite[0]
              }
            >
              先修 · {task.prerequisite[1]}
            </Link>
            {v.hints < 3 && (
              <button onClick={() => work.update({ hints: v.hints + 1 })}>
                提示 {v.hints + 1} / 3
              </button>
            )}
          </div>
          {task.hints.slice(0, v.hints).map((h) => (
            <p key={h}>{h}</p>
          ))}
          {result && check && (
            <Playback
              guide={{
                topic: task.id,
                similar: task.id.startsWith('P03')
                  ? '/c6/basics/C07/change'
                  : task.id.startsWith('P02')
                    ? '/c6/basics/C04/change'
                    : '/c6/basics/C08/change',
                help: (level) => {
                  if (level > v.hints) work.update({ hints: level });
                  return true;
                },
              }}
              key={result.attempt.id + selected}
              detail={(state) => (
                <>
                  <p>
                    已经读到{' '}
                    <code>{check.input.slice(0, state.control.inputCursor) || '（尚未读入）'}</code>
                  </p>
                  {task.id === 'P01.7' && <RecordRows state={state} packet={check.packet} />}
                </>
              )}
              source={v.source}
              check={check}
              locate={(a, b) => {
                editor.current?.select(a, b);
                showEditor();
              }}
              events
              frames={task.id === 'P01.5'}
            />
          )}
        </section>
      </div>
    </article>
  );
}

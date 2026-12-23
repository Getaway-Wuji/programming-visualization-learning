import { useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { CodeEditor, type CodeEditorHandle } from '../../components/CodeEditor';
import { C6Boundary } from '../CoursePages';
import { useLearning } from '../../learning/react';
import {
  activity,
  cashExample,
  contentVersion,
  isTask,
  lessonId,
  type Task,
  validInput,
} from './lesson';
import { ActivityStatus } from '../ActivityStatus';
import { useActivity } from './use-activity';
import { Results, type Assistance, type Prediction } from './Results';
import './conditions.css';

const root = '/c6/conditions';
const steps = [
  ['score', '观察与修改'],
  ['gap', '补全'],
  ['age', '修错'],
  ['cash', '独立题'],
] as const;
const path = (step: Task) => root + '?step=' + step;

export default function ConditionsPage() {
  const { state } = useLearning();
  const index = state.c6?.index;
  return (
    <C6Boundary>
      {index?.packageRef.version === contentVersion &&
      index.lessons.some((l) => l[0] === lessonId) ? (
        <Lesson
          key={state.snapshot?.meta.generation}
          generation={state.snapshot?.meta.generation}
        />
      ) : (
        <div role="alert">
          课程版本不匹配。<Link to="/courses">返回课程目录</Link>
        </div>
      )}
    </C6Boundary>
  );
}

// A negative flag survives a refresh in this tab. It cannot confer a pass.
// Positive evidence (including the prediction) lives only in this mounted lesson.
function Lesson({ generation }: { generation?: string }) {
  const { activity: id } = useParams();
  const [params, setParams] = useSearchParams();
  const task = id ?? params.get('step');
  const [prediction, setPrediction] = useState<Prediction>(null);
  const key = 'c.hands-on.C05.v1.help.' + generation;
  const [help, setHelp] = useState<Assistance>(() => {
    if (!generation) return 'unknown';
    try {
      const stored = sessionStorage.getItem(key);
      if (stored === null || stored === 'hint' || stored === 'answer' || stored === 'skip')
        return stored;
    } catch {
      /* No independent label when help history cannot be read. */
    }
    return 'unknown';
  });
  function note(value: 'skip' | 'hint' | 'answer') {
    const next = help === 'answer' || (help === 'hint' && value === 'skip') ? help : value;
    setHelp(next);
    if (generation)
      try {
        sessionStorage.setItem(key, next);
      } catch {
        /* Still guided in memory. */
      }
  }
  function predict(value: Prediction) {
    if (value === 'skip') note('skip');
    setPrediction(value);
    setParams({ step: 'score' });
  }
  if (task !== null && !isTask(task))
    return (
      <div role="alert">
        这个活动不存在。<Link to={root}>回到条件判断</Link>
      </div>
    );
  return (
    <article className="conditions">
      <div className="condition-breadcrumb">
        <Link to="/courses">C 语言目录</Link>
        <span>/</span>条件判断<Link to={'/lessons/' + lessonId}>教材 7.1 · if 语句</Link>
      </div>
      {!task ? (
        <PredictionScreen predict={predict} />
      ) : (
        <>
          <nav aria-label="课堂步骤" className="condition-nav">
            <Link to={root}>预测</Link>
            {steps.map(([code, label]) => (
              <Link key={code} to={path(code)} aria-current={task === code ? 'step' : undefined}>
                {label}
              </Link>
            ))}
          </nav>
          <Workspace key={task} task={task} prediction={prediction} assistance={help} note={note} />
        </>
      )}
    </article>
  );
}

function PredictionScreen({ predict }: { predict: (value: Prediction) => void }) {
  return (
    <>
      <div className="condition-question">
        <div>
          <h1>60 分算及格吗？</h1>
          <p>这次考试，60 分就及格。小林正好考了 60 分。</p>
          <p>
            如果程序用 <strong>1</strong> 表示及格，<strong>0</strong>{' '}
            表示不及格，你猜它会输出什么？
          </p>
          <div className="condition-choices">
            <button onClick={() => predict('1')}>
              <b>1</b> 及格
            </button>
            <button onClick={() => predict('0')}>
              <b>0</b> 不及格
            </button>
          </div>
          <button className="condition-skip" onClick={() => predict('skip')}>
            我想先看运行 →
          </button>
        </div>
        <figure aria-label="成绩在分数线上的位置">
          <figcaption>小林的成绩</figcaption>
          <strong>
            60 <small>分</small>
          </strong>
          <svg viewBox="0 0 320 82" aria-hidden="true">
            <path d="M 16 34 H 304" stroke="currentColor" opacity=".5" />
            {[56, 160, 264].map((x, i) => (
              <g key={x}>
                <path d={'M ' + x + ' 29 v 10'} stroke="currentColor" />
                <text x={x} y="63" textAnchor="middle" fill="currentColor">
                  {59 + i}
                </text>
              </g>
            ))}
            <path d="M160 1 V34" stroke="var(--p05-accent)" strokeWidth="2" />
            <circle cx="160" cy="34" r="6" fill="var(--p05-accent)" />
          </svg>
          <span>及格线 60 分</span>
        </figure>
      </div>
      <div className="condition-intro">
        <h2>从一分之差开始</h2>
        <p>接下来你会改一行 C 代码，试试 59、60 和 61 分，再用相同的方法检查免费票和购物减免。</p>
        <details>
          <summary>第一次读 C 程序？</summary>
          <p>
            <code>int score</code> 声明一个整数变量。<code>scanf</code> 读入分数，
            <code>&amp;score</code> 指明存放位置。<code>if</code>{' '}
            判断条件，成立时执行第一段，否则执行 <code>else</code> 后的一段。<code>printf</code>{' '}
            把结果写到输出区。
          </p>
        </details>
      </div>
    </>
  );
}

function Workspace({
  task,
  prediction,
  assistance,
  note,
}: {
  task: Task;
  prediction: Prediction;
  assistance: Assistance;
  note: (value: 'hint' | 'answer') => void;
}) {
  const spec = activity(task),
    work = useActivity(
      task,
      task === 'cash' ? cashExample : undefined,
      task === 'cash' ? (assistance === 'answer' ? 4 : assistance === 'hint' ? 1 : 0) : 0,
      task === 'cash' && assistance === 'skip',
    );
  const { source, input, result } = work;
  const valid = validInput(task, input);
  const tooLarge = new TextEncoder().encode(source).length > 32768;
  const editor = useRef<CodeEditorHandle>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const runHeading = useRef<HTMLHeadingElement>(null);
  const [hints, setHints] = useState(0);
  const [answer, showAnswer] = useState(false);
  const next = steps[steps.findIndex(([code]) => code === task) + 1];
  const score = task === 'score';
  useEffect(() => {
    title.current?.focus();
  }, []);
  function locate(from: number, to: number) {
    editor.current?.select(from, to);
  }
  function restore() {
    if (
      source !== spec.start &&
      !window.confirm('要替换编辑区里的代码吗？本机已保存的草稿仍会保留。')
    )
      return;
    work.edit(spec.start, spec.input);
    editor.current?.focus();
  }
  return (
    <>
      <h1 ref={title} tabIndex={-1}>
        {spec.title}
      </h1>
      <p>{spec.prompt}</p>
      <div className="condition-grid">
        <section aria-label="代码与提示">
          <div className="condition-heading">
            <h2>编写 C 程序</h2>
            <button onClick={restore} disabled={source === spec.start && input === spec.input}>
              {task === 'cash' ? '清空编辑区' : '恢复起始稿'}
            </button>
          </div>
          <CodeEditor
            label="课堂 C 源码"
            value={source}
            ref={editor}
            onChange={(text) => work.edit(text)}
          />
          {tooLarge && <p role="alert">源码超过 32768 字节，请缩短后再试。</p>}
          <div className="condition-controls">
            <button disabled={work.saving || tooLarge} onClick={work.save}>
              {work.saving ? '保存中…' : '保存草稿'}
            </button>
            <span role="status">{work.dirty ? '有未保存的修改' : work.saved}</span>
            <button
              className="condition-jump"
              onClick={() => {
                runHeading.current?.focus();
                runHeading.current?.scrollIntoView({ block: 'center' });
              }}
            >
              查看运行 ↓
            </button>
          </div>
          {!work.writable && !work.saving && <p>本机档案暂不可写，可先运行。离开前请复制代码。</p>}
          {work.saveError && <p role="alert">{work.saveError}</p>}
          {score ? (
            <details>
              <summary>怎样看懂这段代码？</summary>
              <p>
                读入的整数保存在 score 中。先点“回到判断前”，再逐步前进。条件成立时执行 if
                下面的一段，不成立时走 else。输出 1 表示及格，0 表示不及格。
              </p>
            </details>
          ) : (
            <>
              {task === 'cash' && (
                <p className="muted">
                  请自己写一份程序。需要时可以查看提示或参考解。离开前记得保存草稿。
                </p>
              )}
              <div className="condition-controls">
                <button
                  disabled={work.recording}
                  onClick={async () => {
                    if (hints < 3 && !(await work.help(hints + 1))) return;
                    if (task === 'cash') note('hint');
                    setHints(hints === 3 ? 0 : hints + 1);
                  }}
                >
                  {hints === 3 ? '收起提示' : '查看第 ' + (hints + 1) + ' 层提示'}
                </button>
                {task === 'cash' && (
                  <button
                    aria-expanded={answer}
                    disabled={work.recording}
                    onClick={async () => {
                      if (!answer && !(await work.help(4))) return;
                      note('answer');
                      showAnswer(!answer);
                    }}
                  >
                    {answer ? '收起参考解' : '查看参考解'}
                  </button>
                )}
              </div>
              <div aria-live="polite">
                {spec.hints.slice(0, hints).map((hint, i) => (
                  <p key={hint}>
                    {i + 1}. {hint}
                  </p>
                ))}
              </div>
              <ActivityStatus work={work} />
              {answer && (
                <pre tabIndex={0} aria-label="参考解">
                  <code>{cashExample}</code>
                </pre>
              )}
            </>
          )}
        </section>
        <section aria-label="试跑与回放">
          <h2 tabIndex={-1} ref={runHeading}>
            运行与检查
          </h2>
          <label>
            试跑输入（0～{spec.maximum} {spec.unit}）
            <input
              aria-label="试跑输入"
              inputMode="numeric"
              value={input}
              maxLength={16}
              onChange={(e) => work.edit(undefined, e.target.value)}
              aria-invalid={!valid}
            />
          </label>
          {!valid && <p role="alert">请输入 0 到 {spec.maximum} 的整数。</p>}
          <div className="condition-controls">
            {work.busy ? (
              <>
                <button onClick={work.cancel}>取消</button>
                <span role="status">正在运行…</span>
              </>
            ) : (
              <>
                <button
                  onClick={() => work.run(false)}
                  disabled={tooLarge || !valid || !source.trim()}
                >
                  试跑
                </button>
                <button
                  className="button button-primary"
                  onClick={() => work.run(true)}
                  disabled={tooLarge || !source.trim()}
                >
                  {score ? '对照三次运行' : '提交检查'}
                </button>
              </>
            )}
          </div>
          <p className="muted">
            {score
              ? '对照使用 59、60、61 分。选择一组结果查看回放。'
              : task === 'cash'
                ? '提交时先检查固定订单，再从不同金额段抽查。试跑只用上面的输入。'
                : '提交使用固定测试，试跑只用上面的输入。'}
          </p>
          {work.error && <p role="alert">{work.error}</p>}
          {result && (
            <Results
              key={result.id}
              help={async (level) => {
                if (!(await work.help(level))) return false;
                if (task === 'cash') note('hint');
                return true;
              }}
              {...{ task, result, source, locate, prediction, assistance }}
              previous={work.previous}
              blank={work.submitted?.outcome === 'blank'}
              restored={work.restored}
            />
          )}
        </section>
      </div>
      <footer>
        <Link to={root}>重新预测</Link>
        <Link to="/c6/basics/C04">先修 · 整数运算</Link>
        {task === 'cash' && (
          <>
            <Link to="/c6/basics/C05/loan">换个情境 · 借书</Link>
            <Link to="/c6/basics/C05/bus">稍后再做 · 班车</Link>
            <Link to="/c6/projects/P01.2">成绩管理 · 判断及格</Link>
            <Link to="/c6/projects/P02.1">校园收银单 · 改用单价和数量</Link>
          </>
        )}
        <Link to="/c6/basics/C06">下一课 · for 循环</Link>
        {next ? (
          <Link className="button button-secondary" to={path(next[0])}>
            下一步 · {activity(next[0]).title} →
          </Link>
        ) : (
          <Link className="button button-secondary" to={'/lessons/' + lessonId}>
            返回教材 7.1
          </Link>
        )}
      </footer>
    </>
  );
}

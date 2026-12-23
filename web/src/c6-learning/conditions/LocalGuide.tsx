import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import type { SourceRange } from '../../player/source-location';
import type { C6State } from '../../engine/c6-types';
import { c6ValueText } from '../presentation';
import type { Check } from './execution';
import { inspectRun, type Guide } from './guide';

interface Props {
  guide: Guide;
  check: Check;
  source: string;
  sample?: string;
  state?: C6State;
  cursor: number;
  variables?: string[];
  line?: number;
  rangeAt: (n: number) => SourceRange | null | undefined;
  locate: (from: number, to: number) => void;
  jump: (to: number) => void;
}
export function LocalGuide(props: Props) {
  const [level, set] = useState(0);
  const [pending, wait] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const { guide, jump, cursor } = props;
  async function next() {
    wait(true);
    try {
      if (await guide.help(level + 1)) set(level + 1);
    } finally {
      wait(false);
    }
  }
  return (
    <div className="local-guide">
      <button
        ref={toggle}
        aria-expanded={!!level}
        disabled={pending}
        onClick={() => {
          if (level) {
            set(0);
            toggle.current?.focus();
          } else {
            jump(cursor);
            void next();
          }
        }}
      >
        {level ? '关闭调试提示' : '一步步调试'} · 本地规则
      </button>
      {level > 0 && <Questions {...props} level={level} next={next} pending={pending} />}
    </div>
  );
}

function Questions({
  check,
  guide,
  source,
  sample,
  state,
  cursor,
  line,
  rangeAt,
  locate,
  variables,
  jump,
  level,
  pending,
  next,
}: Props & { level: number; pending: boolean; next: () => void }) {
  const { advice, decisions } = useMemo(
    () => inspectRun(check, source, guide.topic, sample),
    [check, source, guide.topic, sample],
  );
  const [view, show] = useState<'why' | 'change'>();
  const steps = check.packet.trace?.steps ?? [];
  const decision = decisions.findLast((d) => d.at <= cursor);
  const entered = decision && cursor > decision.at && rangeAt(decision.at + 1);
  const fragment = entered && source.slice(entered.utf16Range.start, entered.utf16Range.end);
  const step = steps[cursor - 1];
  const cells = step?.changes.filter((c) => c.op === 'cell') ?? [];
  const recent = steps.findLast((s) => s.seq < cursor && s.changes.some((c) => c.op === 'cell'));
  const objects = state?.objects ?? [];
  return (
    <div data-guide={advice.kind}>
      <div aria-live="polite">
        <p>
          <strong>{advice.ask}</strong>
        </p>
        {level >= 2 && (
          <>
            <p>{advice.observe}</p>
            <div className="condition-controls">
              {advice.stops.map(([at, name]) => (
                <button key={name} aria-pressed={at === cursor} onClick={() => jump(at)}>
                  {name} · 步 {at}
                </button>
              ))}
            </div>
            {state && (
              <p data-testid="guide-cursor">
                第 {cursor} 步{line ? ' · 第 ' + line + ' 行' : ''} ·{' '}
                {variables?.length
                  ? variables.slice(0, 6).join('，') + (variables.length > 6 ? ' 等' : '')
                  : '当前没有可见变量'}
              </p>
            )}
          </>
        )}
        {level >= 3 && <p>{advice.tryNext}</p>}
      </div>
      {level < 3 && (
        <button disabled={pending} onClick={next}>
          {level === 1 ? '带我看这一步' : '接下来试什么？'}
        </button>
      )}
      {level >= 2 && state && (
        <>
          <div className="condition-controls">
            <button aria-pressed={view === 'why'} onClick={() => show('why')}>
              为什么进入这里？
            </button>
            <button aria-pressed={view === 'change'} onClick={() => show('change')}>
              哪个值刚变了？
            </button>
          </div>
          {view && (
            <div role="status">
              第 {cursor} 步 ·{' '}
              {view === 'why' ? (
                decision ? (
                  <>
                    最近的 {decision.kind} 判断在第 {decision.at} 步。
                    {cursor === decision.at ? '再走一步看去向。' : decision.edge + '。'}
                    {entered && fragment && (
                      <button
                        className="condition-line"
                        onClick={() => locate(entered.utf16Range.start, entered.utf16Range.end)}
                      >
                        紧接一步 · 第 {entered.start.line} 行第 {entered.start.column} 列{' '}
                        <code>{fragment.length > 96 ? fragment.slice(0, 96) + '…' : fragment}</code>
                      </button>
                    )}
                    <div className="condition-controls">
                      <button onClick={() => jump(decision.at)}>回看判断</button>
                      {decision.at < steps.length && (
                        <button onClick={() => jump(decision.at + 1)}>看紧接的一步</button>
                      )}
                    </div>
                  </>
                ) : (
                  '此前没有可定位的条件判断。先检查调用位置和上一条语句。'
                )
              ) : (
                <>
                  {!cells.length &&
                    (step?.kind === 'input.read' ? '这次读取没有写入。' : '这一步没有变量写入。')}
                  {cells.slice(0, 6).map((c) => (
                    <p key={c.objectId + '-' + c.byteOffset}>
                      {objects.find((o) => o.id === c.objectId)?.name}（{c.objectId} +{' '}
                      {c.byteOffset} 字节）
                      {c6ValueText(c.before, objects)} → {c6ValueText(c.after, objects)}
                    </p>
                  ))}
                  {cells.length > 6 && <p>共 {cells.length} 处写入，只列前六处。</p>}
                  {recent && (
                    <button onClick={() => jump(recent.seq)}>上一次写入 · 步 {recent.seq}</button>
                  )}
                </>
              )}
            </div>
          )}
        </>
      )}
      <p>
        <Link to={guide.similar}>给我相似题 →</Link>
      </p>
    </div>
  );
}

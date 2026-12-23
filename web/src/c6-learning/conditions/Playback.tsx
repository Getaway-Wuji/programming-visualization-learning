import { useEffect, useMemo, useState } from 'react';
import { ArrayRows, arrayWrites } from './ArrayRows';
import { Flow } from './Flow';
import { LocalGuide } from './LocalGuide';
import type { Guide } from './guide';
import { CallFrames, callsIn } from '../basics/CallFrames';
import { C6Player } from '../../engine/c6-player';
import type { C6Result } from '../../engine/c6-types';
import { createSourceIndex } from '../../player/source-location';
import { DiagnosticPanel } from '../../diagnostics/DiagnosticPanel';
import { terminalDiagnostics } from '../PracticeFeedback';
import { c6ValueText } from '../presentation';
import type { Check } from './execution';

// STEP positions are post-step. The comparison and the if are distinct events.
// Describe a branch only once execution reaches its body, never from an input guess.
export function replayLocations(packet: C6Result, source: string) {
  const index = createSourceIndex(source);
  const nodes = new Map(packet.nodeMap.map((n) => [n.nodeId, n]));
  const lines = source.split('\n');
  const marks = (packet.trace?.steps ?? []).map((step) => {
    const node = nodes.get(step.nodeId);
    const range = node && node.kind !== 'translation-unit' ? index.range(node.byteRange) : null;
    return {
      kind: step.kind,
      node,
      range,
      line: range ? lines[range.start.line - 1]?.trim() : null,
    };
  });
  const before = marks.findIndex((m) => m.kind === 'condition');
  return { marks, before };
}

// Labels must stay attached to the same objects even when seeking before a declaration.
function eventLinks(packet: C6Result) {
  const links: { cursor: number; label: string }[] = [];
  const names = new Map(packet.trace?.initialState.objects.map((o) => [o.id, o.name]));
  for (const [i, step] of (packet.trace?.steps ?? []).entries()) {
    for (const change of step.changes) {
      if (
        change.op === 'record' &&
        change.table === 'objects' &&
        change.after &&
        'name' in change.after
      )
        names.set(change.after.id, change.after.name);
      if (change.op === 'output')
        links.push({ cursor: i + 1, label: '输出 ' + JSON.stringify(change.append.slice(0, 24)) });
      if (change.op === 'cell')
        links.push({
          cursor: i + 1,
          label:
            (names.get(change.objectId) ?? change.objectId) + ' ← ' + c6ValueText(change.after, []),
        });
      if (links.length === 12) return links;
    }
  }
  return links;
}
export function Playback({
  guide,
  sample,
  check,
  source,
  locate,
  events = false,
  frames = false,
  pointers = false,
  emptyInput = false,
  count,
  detail,
}: {
  guide: Guide;
  sample?: string;
  check: Check;
  source: string;
  events?: boolean;
  frames?: boolean;
  pointers?: boolean;
  emptyInput?: boolean;
  count?: number;
  detail?: (state: import('../../engine/c6-types').C6State) => import('react').ReactNode;
  locate: (from: number, to: number) => void;
}) {
  const { packet } = check;
  const history = useMemo(() => (frames ? callsIn(packet) : null), [frames, packet]);
  const { marks, before } = useMemo(() => replayLocations(packet, source), [packet, source]);
  const links = useMemo(() => (events ? eventLinks(packet) : []), [events, packet]);
  const arrayEvents = useMemo(() => (events ? arrayWrites(packet) : []), [events, packet]);
  const total = marks.length;
  const [cursor, setCursor] = useState(total);
  const [playing, setPlaying] = useState(false);
  const player = useMemo(() => (packet.trace ? new C6Player(packet) : null), [packet]);
  const state = player?.seek(cursor);
  const mark = marks[cursor - 1];
  const target = cursor === before ? marks[before] : mark;
  const position = target?.range;
  const ended = cursor === total;
  useEffect(() => {
    if (!playing || ended) return;
    const timer = setTimeout(() => setCursor(cursor + 1), 600);
    return () => clearTimeout(timer);
  }, [cursor, playing, ended]);
  function jump(to: number) {
    setPlaying(false);
    setCursor(to);
  }
  const done = marks.slice(0, cursor);
  const decision = done.findLastIndex((m) => m.kind === 'condition' && m.node?.kind === 'if');
  const branch = decision < 0 ? null : done[decision + 1];
  const conditional = decision < 0 ? null : done[decision]?.node;
  const body =
    branch?.range &&
    conditional &&
    branch.range.byteRange.start >= conditional.byteRange.start &&
    branch.range.byteRange.end <= conditional.byteRange.end
      ? branch
      : null;
  const branchLine = body?.range?.start.line;
  const variables = state?.objects
    .filter((o) => o.alive && o.storage !== 'literal')
    .map(
      (o) =>
        (frames && o.frameId ? o.frameId + ' · ' : '') +
        o.name +
        ' = ' +
        (o.length > 1 || o.cells.length > 1
          ? o.typeName
          : c6ValueText(o.cells[0]?.value ?? null, state.objects)),
    );
  return (
    <div className="condition-playback">
      {packet.terminal.code && (
        <>
          <p role="alert">
            {packet.terminal.status === 'limited' ? '执行达到资源上限' : '程序停止'} ·{' '}
            {packet.terminal.code}
          </p>
          <DiagnosticPanel
            onLocateSource={(bytes) => {
              const pos = createSourceIndex(source).range(bytes)?.utf16Range;
              if (pos) locate(pos.start, pos.end);
            }}
            diagnostics={terminalDiagnostics(packet.terminal, source)}
            source={{ text: source, language: 'c' }}
          />
        </>
      )}
      <LocalGuide
        {...{ guide, sample, check, source, state, cursor, jump, variables }}
        line={mark?.range?.start.line}
        rangeAt={(n) => marks[n - 1]?.range}
        locate={locate}
      />
      {state && (
        <>
          <h3>
            执行回放 · {check.input ? '输入 ' + check.input : emptyInput ? '输入为空' : '无需输入'}
          </h3>
          {before >= 0 && <Flow source={source} packet={packet} cursor={cursor} jump={jump} />}
          {arrayEvents.length > 0 && (
            <div className="condition-controls">
              <span>定位数组写入 · 前 12 次</span>
              {arrayEvents.map((item, i) => (
                <button
                  key={i}
                  aria-pressed={item.cursor === cursor}
                  onClick={() => jump(item.cursor)}
                >
                  步 {item.cursor} · {item.label}
                </button>
              ))}
            </div>
          )}
          {history && <CallFrames history={history} state={state} cursor={cursor} jump={jump} />}
          {events && (pointers || (!frames && before < 0)) && !arrayEvents.length && (
            <div className="condition-controls">
              {links.map((event, i) => (
                <button
                  key={i}
                  aria-pressed={cursor === event.cursor}
                  onClick={() => jump(event.cursor)}
                >
                  第 {event.cursor} 步 · {event.label}
                </button>
              ))}
            </div>
          )}
          <div className="condition-controls">
            {before >= 0 && <button onClick={() => jump(before)}>回到判断前</button>}
            <button disabled={!cursor} onClick={() => jump(cursor - 1)}>
              上一步
            </button>
            <button disabled={ended} onClick={() => jump(cursor + 1)}>
              下一步
            </button>
            <button
              onClick={() => {
                if (ended) setCursor(0);
                setPlaying(ended || !playing);
              }}
            >
              {ended ? '重播' : playing ? '暂停' : '播放'}
            </button>
          </div>
          <div className="condition-scrub">
            <button disabled={!cursor} onClick={() => jump(0)}>
              回到开头
            </button>
            <input
              aria-label="回放进度"
              type="range"
              min={0}
              max={total}
              value={cursor}
              onChange={(e) => jump(Number(e.target.value))}
            />
            <button disabled={ended} onClick={() => jump(total)}>
              到最后一步
            </button>
          </div>
          <div aria-live="polite" data-testid="condition-state">
            <p>
              第 {cursor} / {total} 步 ·{' '}
              {!cursor
                ? '初始状态'
                : ended
                  ? packet.terminal.status === 'completed'
                    ? '执行结束'
                    : '执行已停止'
                  : cursor === before
                    ? '即将判断'
                    : mark?.kind === 'condition'
                      ? '正在判断'
                      : position
                        ? '第 ' + position.start.line + ' 行'
                        : '程序环境'}
            </p>
            {position && (
              <button
                className="condition-line"
                onClick={() => locate(position.utf16Range.start, position.utf16Range.end)}
              >
                定位第 {position.start.line} 行 <code>{target.line}</code>
              </button>
            )}
            {events && (
              <ArrayRows
                objects={state.objects}
                step={packet.trace?.steps[cursor - 1]}
                count={count}
              />
            )}
            {detail?.(state)}
            <dl>
              <dt>变量</dt>
              <dd>{variables?.join('，') || '暂无'}</dd>
              {marks.some((m) => m.kind === 'condition' && m.node?.kind === 'if') && (
                <>
                  <dt>分支</dt>
                  <dd data-testid="condition-branch">
                    {cursor <= before
                      ? '尚未判断'
                      : branchLine
                        ? '已进入第 ' + branchLine + ' 行 · ' + body?.line
                        : decision >= 0
                          ? '判断已执行，未观察到分支入口'
                          : '尚未进入分支'}
                  </dd>
                </>
              )}
              <dt>当前输出</dt>
              <dd>
                <pre aria-label="当前输出">{state.output || '（暂无输出）'}</pre>
              </dd>
            </dl>
          </div>
        </>
      )}
    </div>
  );
}

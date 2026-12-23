import { useEffect, useMemo, useRef, useState } from 'react';
import {
  acceptedAdvancedRequest,
  AdvancedExecutionClient,
  advancedRequest,
} from '../engine/advanced-client';
import type { AdvancedResult } from '../engine/advanced-protocol';
import { followPack, packTrace, type Pack, type BagCell } from './observations';
import './questions.css';

function xy(c: { row: number; col: number }) {
  return '(' + c.row + ', ' + c.col + ')';
}

function SourceCell({
  pack,
  cell,
  choose,
  title,
}: {
  pack: Pack;
  cell: BagCell;
  choose: (c: BagCell) => void;
  title: string;
}) {
  const candidate = cell.candidate;
  const path = followPack(pack, cell);
  const taken = path.filter((c) => c.took);
  return (
    <div className="probe-side" data-mode={title}>
      <strong>
        {title} · {xy(cell)} = <span data-testid="cell-value">{cell.value}</span>
      </strong>
      {cell.row === 0 ? (
        <p>第 0 行还没有物品，整行都是初始值。</p>
      ) : (
        <>
          <p>
            不取，沿用上一行的 {cell.inherited}。
            {candidate ? (
              <>
                取一件，从{candidate.row === cell.row ? '本行' : '上一行'} {xy(candidate)} 读到{' '}
                {candidate.base}，加 {pack.prices[cell.row - 1]} 得 {candidate.value}。
                {cell.took ? '程序写入候选值。' : '候选值没有更大，保留原值。'}
              </>
            ) : (
              <>
                重量 {pack.weights[cell.row - 1]} 超过容量 {cell.col}，没有计算候选值。
              </>
            )}
          </p>
          <div className="probe-path">
            回溯
            {path.map((point, i) => (
              <span key={xy(point)}>
                {i > 0 ? ' → ' : ''}
                <button className="text-link" onClick={() => choose(point)}>
                  {xy(point)}
                </button>
              </span>
            ))}
          </div>
          <p>
            {taken.length
              ? '依次取' + taken.map((c) => '第 ' + c.row + ' 种').join('、') + '。'
              : '这一格不取物品。'}
          </p>
        </>
      )}
      <p>
        本组最终输出 <strong data-testid="bag-output">{pack.output}</strong>
      </p>
    </div>
  );
}

export function BagQuestion({
  result,
  source,
  otherSource,
  unlimited,
  seek,
  cursor,
}: {
  result: AdvancedResult;
  source: string;
  otherSource: string;
  unlimited: boolean;
  seek: (n: number) => void;
  cursor: number;
}) {
  const pack = useMemo(() => packTrace(result, source), [result, source]);
  const [client] = useState(() => new AdvancedExecutionClient());
  const generation = useRef(0);
  const [other, update] = useState<Pack | null>(null);
  const [busy, wait] = useState(false);
  const [error, fail] = useState('');
  const [open, show] = useState(true);
  const [row, setRow] = useState(pack?.weights.length ? 1 : 0);
  const [col, setCol] = useState(Math.min(pack?.capacity ?? 0, 4));
  const [guess, predict] = useState('');
  const [verified, check] = useState(false);
  useEffect(
    () => () => {
      generation.current++;
      client.invalidate();
    },
    [client],
  );
  function cancel() {
    generation.current++;
    client.invalidate();
    wait(false);
  }
  async function compare(skip = false) {
    if (skip) predict('');
    check(true);
    if (!pack) return;
    seek(pack.cells[row][col].end);
    if (other || busy) return;
    const token = ++generation.current;
    wait(true);
    fail('');
    try {
      const original = acceptedAdvancedRequest(result);
      if (!original || original.language !== 'cpp' || original.source !== source) throw Error();
      const peer = await client.execute(advancedRequest(otherSource, 'cpp', original.input));
      if (token !== generation.current) return;
      const projection = packTrace(peer, otherSource);
      if (!projection) throw Error();
      update(projection);
    } catch {
      if (token === generation.current) fail('另一种背包未取得完整轨迹。可以重新对照。');
    } finally {
      if (token === generation.current) wait(false);
    }
  }
  if (!pack) return <p>没有完整的状态表，无法核对来源。</p>;
  if (!open)
    return (
      <button className="button button-small experiment-open" onClick={() => show(true)}>
        对照两种背包
      </button>
    );
  const here = pack.cells[row][col];
  const peer = other?.cells[row][col];
  function choose(next: BagCell) {
    setRow(next.row);
    setCol(next.col);
    if (pack && verified) seek(pack.cells[next.row][next.col].end);
  }
  const candidate = here.candidate;
  const rowLabel = unlimited ? '完全背包' : '0-1 背包';
  return (
    <section className="trace-question" aria-label="背包取值实验">
      <div className="probe-actions">
        <strong>同一批物品，哪种背包允许重复取？</strong>
        <button
          className="text-link"
          onClick={() => {
            cancel();
            show(false);
          }}
        >
          隐藏问答
        </button>
      </div>
      <div className="probe-actions">
        <label>
          行{' '}
          <select
            aria-label="查看物品行"
            value={row}
            onChange={(e) => choose(pack.cells[Number(e.target.value)][col])}
          >
            {pack.cells.map((_, i) => (
              <option value={i} key={i}>
                {i === 0 ? '无物品' : '前 ' + i + ' 种'}
              </option>
            ))}
          </select>
        </label>
        <label>
          容量{' '}
          <select
            aria-label="查看容量列"
            value={col}
            onChange={(e) => choose(pack.cells[row][Number(e.target.value)])}
          >
            {pack.cells[row].map((c) => (
              <option key={c.col}>{c.col}</option>
            ))}
          </select>
        </label>
        {pack.weights.length > 0 && (
          <button className="text-link" onClick={() => choose(pack.cells.at(-1)![pack.capacity])}>
            选右下角
          </button>
        )}
      </div>
      {row > 0 && (
        <p>
          第 {row} 种重 {pack.weights[row - 1]}，价值 {pack.prices[row - 1]}。
          {pack.capacity < 4 ? '表格只到容量 ' + pack.capacity + '。' : ''}
        </p>
      )}
      {!verified && (
        <div className="probe-actions">
          <select
            aria-label="预测可重复取的背包"
            value={guess}
            onChange={(e) => predict(e.target.value)}
          >
            <option value="">先猜一猜</option>
            <option>0-1 背包</option>
            <option>完全背包</option>
          </select>
          <button
            className="button button-primary button-small"
            disabled={!guess}
            onClick={() => void compare()}
          >
            验证两种背包
          </button>
          <button className="text-link" onClick={() => void compare(true)}>
            跳过预测
          </button>
        </div>
      )}
      {busy && (
        <div role="status">
          正用相同输入运行另一种背包…{' '}
          <button className="text-link" onClick={cancel}>
            取消对照
          </button>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      {verified && !busy && !other && (
        <button className="button button-small" onClick={() => void compare()}>
          重新对照
        </button>
      )}
      {verified && other && peer && (
        <>
          <p role="status">
            {guess && (guess === '完全背包' ? '猜对了。' : '再看候选值的来源。')}
            完全背包可以重复拿同一种。0-1 背包一件只能拿一次。
            {!pack.weights.length
              ? '本次没有物品，只有初始行。'
              : row === 0
                ? '选有物品的一行，查看取值过程。'
                : '点回溯中的格子，两边一起换格。'}
          </p>
          <div className="probe-pair">
            <SourceCell title={rowLabel} pack={pack} cell={here} choose={choose} />
            <SourceCell
              title={unlimited ? '0-1 背包' : '完全背包'}
              pack={other}
              cell={peer}
              choose={choose}
            />
          </div>
          <div className="probe-actions">
            {row > 0 && (
              <>
                <button
                  className="button button-small"
                  aria-pressed={cursor === here.initial}
                  onClick={() => seek(here.initial)}
                >
                  看沿用值
                </button>
                {candidate && (
                  <button
                    className="button button-small"
                    aria-pressed={cursor === candidate.at}
                    onClick={() => seek(candidate.at)}
                  >
                    看候选值
                  </button>
                )}
                <button
                  className="button button-small"
                  aria-pressed={cursor === here.end}
                  onClick={() => seek(here.end)}
                >
                  看本格结果
                </button>
              </>
            )}
            <button
              className="text-link"
              onClick={() => {
                check(false);
                predict('');
                seek(pack.cells[0][0].initial);
              }}
            >
              重新预测
            </button>
          </div>
          <p data-testid="pack-stage" role="status">
            {rowLabel}回放 · 第 {cursor} 步 ·{' '}
            {cursor === here.end
              ? '本格结果 ' + here.value
              : cursor === candidate?.at
                ? '候选值 ' + candidate.value
                : cursor === here.initial
                  ? '沿用值 ' + here.inherited
                  : row === 0
                    ? '初始行的值都是 0'
                    : '可点取值按钮定位当前格'}
          </p>
        </>
      )}
    </section>
  );
}

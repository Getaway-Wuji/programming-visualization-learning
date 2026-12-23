import {
  projectAdvancedStep,
  type AdvancedResult,
  type AdvancedState,
} from '../engine/advanced-protocol';
import { createSourceIndex } from '../player/source-location';
import { teachingSwapGroups, teachingStartCursor } from './stops';
import { array, scalar } from './StateView';

function fragments(result: AdvancedResult, source: string) {
  const index = createSourceIndex(source);
  return new Map(
    result.nodeMap.map((node) => {
      const span = index.range(node.byteRange)?.utf16Range;
      return [node.nodeId, span ? source.slice(span.start, span.end).replace(/\s/g, '') : ''];
    }),
  );
}

export function firstPass(result: AdvancedResult, source: string) {
  if (!result.trace || result.terminal.status !== 'completed') return null;
  const code = fragments(result, source);
  const start = teachingStartCursor(source, result);
  let state = result.trace.initialState;
  const comparisons: number[] = [];
  for (const step of result.trace.steps) {
    state = projectAdvancedStep(state, step, result.types);
    if (step.seq <= start || step.kind !== 'condition') continue;
    const expr = code.get(step.nodeId);
    if (expr === 'a[j]>a[j+1]') comparisons.push(step.seq);
    if (expr === 'changed==0') {
      const n = scalar(state, 'n');
      if (!comparisons.length || comparisons.length !== n - 1) return null;
      const swaps = teachingSwapGroups(source, result).filter(
        (g) => g.start >= start && g.end < step.seq,
      );
      return {
        at: step.seq,
        last: comparisons[comparisons.length - 1],
        values: array(state, 'a', n),
        swaps,
      };
    }
  }
  return null;
}

export type BagCell = {
  row: number;
  col: number;
  value: number;
  inherited: number;
  initial: number;
  end: number;
  candidate?: { at: number; value: number; row: number; col: number; base: number };
  took: boolean;
};
export function packTrace(result: AdvancedResult, source: string) {
  if (!result.trace || result.terminal.status !== 'completed') return null;
  const code = fragments(result, source),
    start = teachingStartCursor(source, result);
  let state: AdvancedState = result.trace.initialState;
  let current: BagCell | undefined;
  const cells: BagCell[][] = [];
  let weights: (number | null)[] = [],
    prices: (number | null)[] = [];
  let cols = 0;
  for (const step of result.trace.steps) {
    state = projectAdvancedStep(state, step, result.types);
    if (step.seq < start) continue;
    if (step.seq === start) {
      cols = scalar(state, 'cols');
      weights = array(state, 'weight', scalar(state, 'n'));
      prices = array(state, 'value', weights.length);
      cells.push(
        array(state, 'dp', cols).map((v, col) => ({
          row: 0,
          col,
          value: v!,
          inherited: v!,
          initial: start,
          end: start,
          took: false,
        })),
      );
      continue;
    }
    const text = code.get(step.nodeId);
    if (step.kind === 'value.write' && text === 'dp[i*cols+j]=dp[(i-1)*cols+j];') {
      const row = scalar(state, 'i'),
        col = scalar(state, 'j');
      const value = array(state, 'dp')[row * cols + col];
      if (value == null) return null;
      current = {
        row,
        col,
        value,
        inherited: value,
        initial: step.seq,
        end: step.seq,
        took: false,
      };
      cells[row] ??= [];
      cells[row][col] = current;
    } else if (current && step.kind === 'value.initialize' && text?.startsWith('intcandidate=')) {
      // Read the actual candidate and the referenced cell. The source selects
      // the row. No recurrence or branch is evaluated by this projection.
      const row =
        text === 'intcandidate=dp[i*cols+j-weight[i-1]]+value[i-1];'
          ? current.row
          : text === 'intcandidate=dp[(i-1)*cols+j-weight[i-1]]+value[i-1];'
            ? current.row - 1
            : -1;
      const weight = weights[current.row - 1];
      if (weight == null || row < 0) return null;
      const col = current.col - weight;
      const base = array(state, 'dp')[row * cols + col];
      if (base == null) return null;
      current.candidate = { row, col, base, value: scalar(state, 'candidate'), at: step.seq };
    } else if (
      current &&
      step.kind === 'condition' &&
      (text === 'j>=weight[i-1]' || text === 'candidate>dp[i*cols+j]')
    ) {
      current.end = step.seq;
    } else if (current && step.kind === 'value.write' && text === 'dp[i*cols+j]=candidate;') {
      const value = array(state, 'dp')[current.row * cols + current.col];
      if (value == null) return null;
      current.value = value;
      current.took = true;
      current.end = step.seq;
    }
  }
  if (!cols || cells.length !== weights.length + 1 || cells.flat().length !== cols * cells.length)
    return null;
  return { cells, weights, prices, capacity: cols - 1, output: state.output.trim() };
}
export type Pack = NonNullable<ReturnType<typeof packTrace>>;
export function followPack(pack: Pack, cell: BagCell) {
  const path = [cell];
  while (cell.row > 0) {
    const from =
      cell.took && cell.candidate ? cell.candidate : { row: cell.row - 1, col: cell.col };
    cell = pack.cells[from.row][from.col];
    path.push(cell);
  }
  return path;
}

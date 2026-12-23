import { C6Player } from '../../engine/c6-player';
import { createSourceIndex } from '../../player/source-location';
import { normalizedOutput, outputsMatch } from '../../practice/output-policy';
import { decisionHistory } from './Flow';
import type { Check } from './execution';

export interface Guide {
  topic: string;
  similar: string;
  help: (level: number) => boolean | Promise<boolean>;
}

type Advice = {
  kind: string;
  ask: string;
  observe: string;
  tryNext: string;
  stops: [number, string][];
};

// Stops always use the post-step cursor in the selected packet. A sample can
// guide a trial with identical input, but never changes its verdict.
export function inspectRun(check: Check, source: string, topic: string, sample?: string) {
  const { packet, actual, input } = check;
  const { terminal, trace } = packet;
  const steps = trace?.steps ?? [];
  const { decisions } = decisionHistory(packet, source);
  const index = createSourceIndex(source);
  const failure = terminal.byteRange && index.range(terminal.byteRange);
  const at = failure ? '第 ' + failure.start.line + ' 行' : '诊断所指的操作';
  const expected = check.expected ?? sample;
  const mismatch =
    terminal.status === 'completed' && expected !== undefined && !outputsMatch(actual, expected);
  const last = decisions.at(-1);
  const tail = steps.length;
  const reads = steps.filter((s) => s.kind === 'input.read');
  const missed = reads.find((s) => !s.changes.some((c) => c.op === 'cell'));
  const stops: Advice['stops'] = tail ? [[tail, '查看停止前的状态']] : [];
  function advice(): Advice {
    if (terminal.code === 'E_POINTER_BOUNDS')
      return {
        kind: 'bounds',
        ask: '从下标 0 开始数，最后一个能读写的位置在哪里？',
        observe: '对照' + at + '和停止前的对象。检查下标、实际容量和已经填好的数量。',
        tryNext: '先用最后一个有效下标重跑，再检查循环有没有多走一格。',
        stops,
      };
    if (missed && (terminal.code === 'E_UNINITIALIZED' || reads.length > 1))
      return {
        kind: 'input',
        ask: '这次读取拿到了新的整数吗？',
        observe:
          '第 ' +
          (reads.indexOf(missed) + 1) +
          ' 次读取没有写入。' +
          (terminal.code === 'E_UNINITIALIZED'
            ? '程序在随后读取未赋值的值时才停止。对照' + at + '，检查它和读入目标是否相同。'
            : '已赋过值的变量可能还留着旧值。比较这一步前后，别只看打印结果。'),
        tryNext: '核对输入个数。试着先检查 scanf 的返回值，再决定是否使用读入目标。',
        stops: [[missed.seq, '看没有写入的读取']],
      };
    if (terminal.code === 'E_UNINITIALIZED')
      return {
        kind: 'init',
        ask: '第一次取值之前，谁给这个位置写过值？',
        observe: '查看' + at + '。从停止前往回找，区分声明、赋值和读取。',
        tryNext: '把第一次有效赋值放到读取前，再用原输入检查。',
        stops,
      };
    if (
      mismatch &&
      expected !== undefined &&
      normalizedOutput(actual).replace(/\s/g, '') === normalizedOutput(expected).replace(/\s/g, '')
    ) {
      const output = steps.find((s) => s.kind === 'output.append');
      return {
        kind: 'format',
        ask: '文字相同，空格和换行也在同一个位置吗？',
        observe: '从第一次输出开始，逐步比对原始输出。留意一行在哪里结束。',
        tryNext: '只改第一处不同的空白，再看两行是否对齐。打印次数可以不同。',
        stops: output ? [[output.seq, '看第一次输出']] : [],
      };
    }
    const boundary = new Map([
      ['age', 6],
      ['score', 60],
      ['cash', 100],
      ['gap', 70],
      ['C05/loan', 14],
      ['C05/bus', 36],
    ]).get(topic);
    const branch = decisions.find((d) => d.kind === 'if');
    if (mismatch && branch && boundary !== undefined && Number(input) === boundary)
      return {
        kind: 'boundary',
        ask: '刚好到 ' + boundary + ' 时，按题意应该走哪一边？',
        observe: '看这一次判断和紧接着执行的语句。相等时进了哪一边？输出是在那里决定的吗？',
        tryNext:
          '试 ' +
          (boundary - 1) +
          '、' +
          boundary +
          '、' +
          (boundary + 1) +
          '。先核对临界值属于哪一组，再检查比较和两边的输出。',
        stops: [
          [branch.at, '看判断'],
          [branch.at + 1, '看判断后一步'],
        ],
      };
    if (trace && last && decisions.length >= 2 && ['while', 'for'].includes(last.kind)) {
      const previous = decisions[decisions.length - 2];
      const range = index.range(last.node.byteRange)?.utf16Range;
      if (previous.node === last.node && range && previous.edge.includes('继续循环')) {
        const loop = source.slice(range.start, range.end);
        const player = new C6Player(packet);
        function scalar(name: string, cursor: number) {
          const matches = player
            .seek(cursor)
            .objects.filter((o) => o.alive && o.name === name && o.length === 1);
          const value = matches[0]?.cells[0]?.value;
          return matches.length === 1 && typeof value === 'number'
            ? { id: matches[0].id, value }
            : null;
        }
        if (
          mismatch &&
          topic === 'C06/4' &&
          last.kind === 'for' &&
          last.edge.includes('结束循环') &&
          /\bi\b/.test(loop.split(';')[1] ?? '')
        ) {
          const before = scalar('i', previous.at);
          const end = scalar('i', last.at);
          if (
            before &&
            end &&
            before.id === end.id &&
            end.value === Number(input) &&
            before.value === end.value - 1
          )
            return {
              kind: 'loop',
              ask: '最后一次执行循环体时，i 是多少？',
              observe: '看 i = ' + end.value + ' 时的比较。程序结束了循环，这一项已经加进去了吗？',
              tryNext: '用上界 1 试一次。先核对起点和每次实际加的项，再决定是否要改终点条件。',
              stops: [
                [previous.at + 1, '看最后一次进入循环体'],
                [last.at, '看最后的比较'],
              ],
            };
        }
        if (last.kind === 'while' && /^while\s*\([^)]*\bn\b/.test(loop)) {
          const first = decisions.find((d) => d.node === last.node)!;
          const second = decisions.find((d) => d.node === last.node && d.at > first.at)!;
          const a = scalar('n', first.at),
            b = scalar('n', second.at);
          if (a && b && a.id === b.id && a.value === b.value)
            return {
              kind: 'counter',
              ask: '相邻两次判断时，n 变了吗？还有什么能让循环停下？',
              observe:
                '这两次 n 都是 ' +
                a.value +
                '。' +
                (last.edge.includes('结束循环')
                  ? '这次循环已经退出。'
                  : '仅凭这两步不能断定循环不会结束。') +
                '再看看条件里其他量的写入。',
              tryNext:
                '先用很小的输入，跟踪每个退出条件。做倒计时时，检查打印后剩余秒数有没有减少。',
              stops: [
                [first.at, '看第一次判断'],
                [second.at, '看第二次判断'],
                [last.at, '看末次判断'],
              ],
            };
        }
      }
    }
    if (topic.startsWith('C10/')) {
      const enter = steps.findIndex((s) => s.kind === 'function.enter');
      const exit = steps.findIndex((s) => s.kind === 'function.return');
      if (enter >= 0 && exit > enter) {
        const inside = steps.slice(enter + 1, exit);
        const targets = new Set(
          inside.flatMap((s) =>
            s.changes.flatMap((c) =>
              c.op === 'cell' && c.after && typeof c.after === 'object' && 'objectId' in c.after
                ? [c.after.objectId]
                : [],
            ),
          ),
        );
        const local = inside.find(
          (s) =>
            s.kind === 'value.write' &&
            s.changes.some(
              (c) =>
                c.op === 'cell' && c.after && typeof c.after === 'object' && 'objectId' in c.after,
            ),
        );
        if (
          local &&
          !inside.some((s) => s.changes.some((c) => c.op === 'cell' && targets.has(c.objectId)))
        )
          return {
            kind: 'pointer',
            ask: '交换的是地址，还是地址里存的分数？',
            observe: '这一步写入的是指针值。对照对象编号，检查返回后调用者的两个分数。',
            tryNext: '让两队分数不同。先保留一边的旧值，再尝试通过指针写到目标对象。',
            stops: [
              [local.seq, '看指针写入'],
              [exit + 1, '看函数返回'],
            ],
          };
      }
    }
    return {
      kind: 'check',
      ask: '你原本希望看到什么？实际从哪里开始不同？',
      observe: !tail
        ? '没有可回放的步骤。' +
          (failure ? '先看' + at + '的诊断。' : '没有可核对的源码位置，无法判定原因。')
        : missed
          ? '有一次读取没有写入。检查返回值之后执行了哪条语句。'
          : '仅凭结果无法判定原因。退到输出或停止之前，对照你的预测。',
      tryNext: '只改一个地方，再用相同输入核对。能运行后再试一个相邻的例子。',
      stops: missed ? [[missed.seq, '看读取']] : last ? [[last.at, '看最近的判断']] : [],
    };
  }
  return { advice: advice(), decisions };
}

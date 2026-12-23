import type { Stage } from './tasks';

// Draft comparison is descriptive only. Keep whitespace inside literals and
// token boundaries, ignore formatting and comments. It cannot prove authorship.
export function comparable(source: string) {
  return JSON.stringify(
    (
      source.match(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\/\*[\s\S]*?\*\/|\/\/[^\n]*|\w+|[^\s]/g) ??
      []
    ).filter((t) => !t.startsWith('//') && !t.startsWith('/*')),
  );
}
export function compareDraft(
  source: string,
  previous:
    | {
        source: string;
        sourceRevision: string;
        project?: { history: { source: string; sourceRevision: string }[] };
      }
    | undefined,
) {
  if (!previous?.project || !previous.source) return null;
  const normalized = comparable(source);
  const match = [previous, ...previous.project.history].find(
    (v) => comparable(v.source) === normalized,
  );
  return {
    revision: (match ?? previous).sourceRevision,
    change: match ? ('same' as const) : ('different' as const),
  };
}

function price(values: number[]) {
  return values.length === 2 && values.every((n) => n <= 100)
    ? ''
    : '请依次填写单价和数量，两项都取 0 到 100 的整数。';
}
function guesses(limit: number) {
  return ([target, m, ...values]: number[]) => {
    if (target < 1 || target > 99) return '目标应在 1 到 99 之间。';
    if (!m || m > limit) return '本题允许 1 到 ' + limit + ' 次猜测。请先修改次数。';
    if (values.length !== m) return '次数必须与提供的猜测个数一致，即使命中也要给齐整组输入。';
    return values.some((n) => n < 1 || n > 99)
      ? '每个猜测都应在 1 到 99 之间，命中后的数也要检查。'
      : '';
  };
}
const priceRule = '输入单价（整数元）和数量，均为 0 到 100 的整数。总价最高 10000 元。';
const guessRule =
  '先读目标和次数，再逐个读猜测。每次偏小输出 low，偏大输出 high。命中输出 hit 和已猜次数，立刻停止读数。耗尽才另写 miss 和次数。每条占一行。';
const sample =
  '先给齐整组输入，目标和每个猜测都在 1 到 99 之间。这里用预先给定的序列做实验，没有随机数或实时输入。';
export const shop: Stage[] = [
  {
    id: 'P02.1',
    title: '满 100 减 10',
    goal: '为校园小店算一笔实付金额。单价乘数量满 100 元就减 10 元，只减一次。只输出应付的整数元数。',
    contract: priceRule,
    fault: '33 元买 3 件付 99 元。再试 60 元买 3 件，能领几次优惠？',
    prerequisite: ['C04', '整数运算'],
    hints: [
      '顾客买了几件？优惠看单价还是整笔金额？',
      '试跑 25 4，先看乘法算出了多少，再回到判断前。',
      '先读两项，算原价，再判断一次能否领券。最后只打印处理后的金额。',
    ],
    validate: price,
    cases: [
      ['25 4', '90'],
      ['12 3', '36'],
      ['33 3', '99'],
      ['12 0', '0'],
      ['13 8', '94'],
      ['63 3', '179'],
      ['0 100', '0'],
      ['100 100', '9990'],
      ['100 1', '90'],
    ],
  },
  {
    id: 'P02.2',
    title: '满 80 减 5',
    goal: '小店换了优惠券。把整笔订单改成满 80 元减 5 元，仍只减一次。输出实付整数元。',
    contract: priceRule,
    fault: '79 元原价结账。试一试 80 元和 81 元，实付还相差 1 元吗？',
    prerequisite: ['C05', '条件判断'],
    hints: [
      '要改的是哪两个数？',
      '试跑 20 4，比较原价和应付金额。',
      '核对优惠的起点和金额，再检查大额订单只走一次减免。',
    ],
    validate: price,
    cases: [
      ['20 4', '75'],
      ['79 1', '79'],
      ['9 9', '76'],
      ['100 0', '0'],
      ['0 100', '0'],
      ['63 3', '184'],
      ['25 4', '95'],
      ['100 100', '9995'],
    ],
  },
];
export const guess: Stage[] = [
  {
    id: 'P03.1',
    title: '最多猜五次',
    goal: '给一次猜数挑战做记录。次数为 1 到 5。' + guessRule,
    contract: sample,
    fault: '第一猜就中时只输出 hit 1。后面即使还有数字，程序也不能再读。',
    prerequisite: ['C07', '循环与停止'],
    hints: [
      '哪两种情况会结束游戏？',
      '把目标放在第一猜，回到输出前，数一数读过几个整数。',
      '先取目标和次数，再每轮只取一个猜测。记录这是第几次，命中后离开程序，只有耗尽才报失败。',
    ],
    validate: guesses(5),
    cases: [
      ['7 3 3 9 7', 'low\nhigh\nhit 3'],
      ['99 4 99 82 51 6', 'hit 1', 3],
      ['1 1 1', 'hit 1'],
      ['7 5 6 5 8 8 1', 'low\nlow\nhigh\nhigh\nlow\nmiss 5'],
      ['7 4 3 9 5 7', 'low\nhigh\nlow\nhit 4'],
      ['7 3 5 7 1', 'low\nhit 2', 4],
      ['90 5 89 91 72 20 90', 'low\nhigh\nlow\nlow\nhit 5'],
      ['12 1 11', 'low\nmiss 1'],
    ],
  },
  {
    id: 'P03.2',
    title: '三次挑战',
    goal: '把挑战缩短为 1 到 3 次。' + guessRule,
    contract: sample + ' 四次及以上在运行前拒绝。',
    fault: '只给两次机会时，第二次没猜中就该报 miss 2，不能等第三次。',
    prerequisite: ['C07', '循环与停止'],
    hints: [
      '最多三次和必须三次有什么区别？',
      '试跑 7 3 5 7 1，看第三个猜测是否被读走。',
      '用本局给的次数限制循环，每次命中都要立即停止。只有完全用尽次数才报告失败。',
    ],
    validate: guesses(3),
    cases: [
      ['7 3 1 8 9', 'low\nhigh\nhigh\nmiss 3'],
      ['7 3 5 7 1', 'low\nhit 2', 4],
      ['1 1 1', 'hit 1'],
      ['7 3 3 9 7', 'low\nhigh\nhit 3'],
      ['99 3 99 1 99', 'hit 1', 3],
      ['6 2 2 1', 'low\nlow\nmiss 2'],
      ['12 1 11', 'low\nmiss 1'],
    ],
  },
];

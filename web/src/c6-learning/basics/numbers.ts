import type { Activity } from './lessons';
import { program, type Practice } from './practice';

const scan = 'int n;\nscanf("%d", &n);\n';
const echo = program(scan + 'printf("n=%d\\n", n);');
const integer = (initial: string, cases: Practice['cases']): Practice => ({
  label: '一个整数（−999～999）',
  bounds: [[-999, 999]],
  observeEmpty: true,
  initial,
  cases,
});
const pair = 'int price, count;\nscanf("%d", &price);\nscanf("%d", &count);\n';
const cost = (initial: string, cases: Practice['cases']): Practice => ({
  label: '单价和数量（各 0～100）',
  bounds: [
    [0, 100],
    [0, 100],
  ],
  initial,
  cases,
});

export const reading: Record<string, Activity> = {
  '1': {
    title: '输入 −9，会印出什么？',
    goal: '会用变量后，试试从键盘给它一个值。scanf 用 %d 读一个整数，&n 告诉它存到哪里。printf 取出 n 的值。',
    start: echo,
    expected: 'n=-9',
    choices: ['n=-9', 'n=9', '-9'],
    practice: integer('-9', [['-9', 'n=-9']]),
    explain: '& 取变量的地址。每次 scanf 只读一个整数。空输入不会给 n 填上 0。',
    question: '点 n ← -9 再退一步。写入前，n 里有数吗？试着清空输入再试跑。',
    hints: [
      '负号也会读进去吗？',
      '看输出前的 n 和引号里的前缀。',
      '如果输入 8，格式串里的 %d 就会显示 8。',
    ],
  },
  '2': {
    title: '只换输入，保留代码',
    goal: '依次试跑 0、1、123。每次都应该显示 n= 和当次的整数。再用固定组一起检查。',
    start: echo,
    expected: 'n=0',
    practice: integer('0', [
      ['0', 'n=0'],
      ['1', 'n=1'],
      ['123', 'n=123'],
    ]),
    question: '三次的 n 在哪一步变成了不同的数？如果一直是 −9，检查打印的参数。',
    hints: [
      '这次要动输入还是程序？',
      '点试跑输入旁的数字，再点试跑。',
      '例如改成 8 后，程序应读到 8。',
    ],
  },
  '3': {
    title: '把读到的数印出来',
    goal: '保留读入行，只替换打印语句里的注释。输出 n= 和读到的整数，先用 17 试跑。',
    start: program(scan + 'printf("n=%d\\n", /* 填一个值 */);'),
    focus: '/* 填一个值 */',
    expected: 'n=17',
    practice: integer('17', [
      ['17', 'n=17'],
      ['-3', 'n=-3'],
    ]),
    question: '换成负数再读。哪一项应该随输入改变？',
    hints: ['输出时需要值还是位置？', '看上一行把整数交给了谁。', '若读到 day，打印时用 day。'],
  },
  '4': {
    title: '为什么读不到号码？',
    goal: '先运行错稿。找到读入目标，修好后让 23 和 0 都能原样显示在 n= 后面。',
    start: program('int n = 0;\nscanf("%d", n);\nprintf("n=%d\\n", n);'),
    focus: 'scanf("%d", n);',
    expected: 'n=23',
    practice: integer('23', [
      ['23', 'n=23'],
      ['0', 'n=0'],
    ]),
    question: '只打印初值也能碰巧答对 0。哪一次运行证明读入改变了 n？',
    hints: [
      '读入时程序怎么知道把数放在哪？',
      '看 scanf 的第二个参数。',
      '存到 day 的位置时写 &day。',
    ],
  },
  '5': {
    title: '给座位贴上号码',
    goal: '空白起稿。读入 1～99 的整数，输出 seat= 紧接原号，不加空格。换一张票也要能用。',
    start: '',
    expected: 'seat=7',
    practice: {
      initial: '7',
      label: '座位号（1～99）',
      bounds: [[1, 99]],
      cases: [
        ['7', 'seat=7'],
        ['1', 'seat=1'],
        ['10', 'seat=10'],
        ['58', 'seat=58'],
        ['99', 'seat=99'],
      ],
    },
    question: '换票后什么保持不变？找出拿到新票号的变量。',
    hints: [
      '哪一部分要跟着票号变？',
      '停到读取后，看哪个变量拿到了票号。',
      '读日期时传入 &day，打印时用 day 的值。',
    ],
    answer: program(scan + 'printf("seat=%d\\n", n);'),
  },
  change: {
    title: '房号在前，楼号在后',
    goal: '先读楼号（1～12），再读房号（1～999）。输入 4 302 时应显示 room=302 building=4。每个整数单独读一次。',
    start: '',
    expected: 'room=302 building=4',
    practice: {
      initial: '4 302',
      label: '楼号和房号',
      bounds: [
        [1, 12],
        [1, 999],
      ],
      cases: [
        ['4 302', 'room=302 building=4'],
        ['3 19', 'room=19 building=3'],
        ['1 1', 'room=1 building=1'],
        ['12 999', 'room=999 building=12'],
      ],
    },
    question: '两数相同能查出顺序写反吗？',
    hints: ['哪个数先读，哪个先印？', '对照两次写入和两处标签。', '先读年再读月，也可以先打印月。'],
  },
};

export const arithmetic: Record<string, Activity> = {
  '1': {
    title: '17 件货，每箱 5 件',
    goal: '只看非负整数和正除数。/ 求整箱数，% 求剩余件数。猜一猜，先印整箱数再印余件，会是哪两个数？',
    start: program('int n = 17;\nprintf("%d %d\\n", n / 5, n % 5);'),
    expected: '3 2',
    choices: ['3 2', '3 3', '2 3'],
    explain: '整数相除时舍去小数部分。余数要比每箱件数小，除数不能为 0。',
    question: '用 5 × 整箱数 + 余件数核对总数。换成 20 件时，哪个数会归零？',
    hints: ['能装满第四箱吗？', '从总数里扣掉已经装箱的件数。', '8 件装满一箱后，还剩 3 件。'],
  },
  '2': {
    title: '每件 12 元，买几件？',
    goal: '单价和数量都用整数。* 表示乘法。先试跑 12 3，只把数量换成 5，再换成 0，观察总价（元）。',
    start: program(pair + 'int total = price * count;\nprintf("%d\\n", total);'),
    expected: '36',
    practice: cost('12 3', [
      ['12 3', '36'],
      ['12 5', '60'],
      ['12 0', '0'],
    ]),
    question: '定位 total 的写入。哪一次数量变了，单价却没变？',
    hints: [
      '先读哪一个数？',
      '对照 price 和 count 的两次写入。',
      '每本 2 元，买 3 本就把 2 元加三次。',
    ],
  },
  '3': {
    title: '补上总价',
    goal: '先读整数单价，再读件数，各 0～100。只补 total 右边的表达式，打印总价（整数元）。',
    start: program(pair + 'int total = /* 总价 */;\nprintf("%d\\n", total);'),
    focus: '/* 总价 */',
    expected: '12',
    practice: cost('4 3', [
      ['4 3', '12'],
      ['4 0', '0'],
      ['0 90', '0'],
      ['100 100', '10000'],
    ]),
    question: '少读一个数会发生什么？单价为 0 和数量为 0 都试一遍。',
    hints: [
      '两笔输入各表示什么？',
      '查看第二次读入有没有把件数写进去。',
      '长方形的面积是长乘宽，写成 length * width。',
    ],
  },
  '4': {
    title: '两笔开销都要翻倍',
    goal: '4 元和 3 元先合计，再翻倍。先跑错稿，看哪笔只算了一次。用括号修好后再运行。',
    start: program('int x = 4;\nint y = 3;\nint total = 2 * x + y;\nprintf("%d\\n", total);'),
    expected: '14',
    focus: '2 * x + y',
    question: '乘法先于加法。比较修前和修后，哪两个数需要先加？',
    hints: [
      '第二笔有没有乘上 2？',
      '看 total 第一次写入的值。',
      '要把两段路一起走三遍，可以写 3 * (a + b)。',
    ],
  },
  '5': {
    title: '仓库发货单',
    goal: '空白起稿。读入 0～100 件货，每箱 5 件。先打印整箱数，再打印余件数，中间恰好一个空格。',
    start: '',
    expected: '0 4',
    practice: {
      initial: '4',
      label: '件数（0～100）',
      bounds: [[0, 100]],
      cases: [
        ['4', '0 4'],
        ['5', '1 0'],
        ['6', '1 1'],
        ['0', '0 0'],
        ['17', '3 2'],
        ['99', '19 4'],
        ['100', '20 0'],
      ],
    },
    question: '整箱数乘 5，加上余件等于原数吗？余件能达到 5 吗？',
    hints: [
      '够装满几箱，还剩几件？',
      '比较 4、5、6 件，哪个量回到 0？',
      '17 分钟每 5 分钟一段，3 段还剩 2 分钟。',
    ],
    answer: program(scan + 'printf("%d %d\\n", n / 5, n % 5);'),
  },
  change: {
    title: '还剩几分钟？',
    goal: '先读总分钟数（0～180），再读每节时长（1～60 分钟）。输出余时、整节数，用一个空格隔开。61 20 应得 1 3。',
    start: '',
    expected: '1 3',
    practice: {
      initial: '61 20',
      label: '总分钟数和每节时长',
      bounds: [
        [0, 180],
        [1, 60],
      ],
      cases: [
        ['61 20', '1 3'],
        ['0 1', '0 0'],
        ['180 60', '0 3'],
        ['59 60', '59 0'],
      ],
    },
    question: '现在谁是除数？为什么每节时长不能为 0？',
    hints: [
      '这次先显示哪个量？',
      '看两次读入的先后，再查打印顺序。',
      '7 分钟按 3 分钟分段，余 1 分钟，有 2 整段。',
    ],
  },
};

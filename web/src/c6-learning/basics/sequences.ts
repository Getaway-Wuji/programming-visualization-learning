import type { Activity } from './lessons';
import { program, type Practice } from './practice';

const read = 'int n;\nscanf("%d", &n);\n';
const countdown = (update: string) =>
  program(read + 'while (n > 0) {\n    printf("%d\\n", n);\n    ' + update + '\n}');
const timer = (initial: string, cases: Practice['cases'], label = '起始秒数'): Practice => ({
  initial,
  cases,
  bounds: [[0, 30]],
  label: label + '（0～30）',
});
export const seconds: Record<string, Activity> = {
  '1': {
    title: '从 0 秒开始，会打印 0 吗？',
    goal: '输入 0。while 先问条件是否成立，成立才执行大括号里的语句。猜第一行会出现什么。',
    start: countdown('n = n - 1;'),
    expected: '',
    choices: ['没有输出', '打印 0', '打印 −1'],
    practice: timer('0', [['0', '']]),
    explain: '只要 n 大于 0，就先打印再减 1，接着回到条件。每次进去之前都要判断。',
    question: '选第一次判断，看看 n 的值。程序正常结束和程序没有运行，有什么区别？',
    hints: [
      '第一轮也要检查 n 吗？',
      '回到判断前，找 n 的值。',
      '还有票才发票，一开始就没有票时不会发。',
    ],
  },
  '2': {
    title: '把起点换成 3 秒',
    goal: '先试 0，再只把输入改成 3，最后试 1。每个正数一行，减到 0 就停。',
    start: countdown('n = n - 1;'),
    expected: '3\n2\n1',
    practice: timer('0', [
      ['3', '3\n2\n1'],
      ['1', '1'],
      ['0', ''],
    ]),
    question: '对照开始就为 0 和运行后变成 0。哪次判断前已经输出过数字？',
    hints: [
      '最先印出的数是多少？',
      '看第一次输出与递减的顺序。',
      '如果先减再打印，2 秒计时会漏掉 2。',
    ],
  },
  '3': {
    title: '每次少一秒',
    goal: '只替换 __，每次打印后把剩余秒数减少 1。用 2 和 4 检查，每个正数单独一行。',
    start: countdown('__;'),
    focus: '__',
    expected: '2\n1',
    practice: timer('2', [
      ['2', '2\n1'],
      ['4', '4\n3\n2\n1'],
    ]),
    question: '比较相邻两次判断前的剩余量，有没有跳过一个数？',
    hints: [
      '哪一个变量控制下一轮？',
      '看 4 后面应不应该是 2。',
      '少一张票可以写 tickets = tickets - 1。',
    ],
  },
  '4': {
    title: '为什么一直报 1？',
    goal: '先用 1 秒试跑。可主动取消，也可以等引擎停止。找出每轮没变的量，补上更新后检查 1、3、0 秒。',
    start: countdown('/* 在这里修复 */'),
    focus: '/* 在这里修复 */',
    expected: '1',
    practice: timer('1', [
      ['1', '1'],
      ['3', '3\n2\n1'],
      ['0', ''],
    ]),
    question: '从第一轮走到第二轮，是什么让条件最终不再成立？',
    hints: [
      '靠哪一个数决定停下？',
      '回看两次判断，检查中间有没有写入。',
      '每发一张票，剩余票数要减一。',
    ],
  },
  '5': {
    title: '登顶最少走几步？',
    goal: '读入 0～30 的整数台阶数。用 while 每次上两阶，最后只剩一阶就上一阶。只打印步数，起点在顶端时是 0 步。',
    start: '',
    expected: '3',
    practice: timer(
      '5',
      [
        ['5', '3'],
        ['6', '3'],
        ['0', '0'],
        ['1', '1'],
        ['2', '1'],
        ['3', '2'],
        ['29', '15'],
        ['30', '15'],
      ],
      '台阶数',
    ),
    question:
      '对照 5 阶和 6 阶，指出每轮还剩多少阶，以及最后一阶计在哪一次。输出相同还需复核过程。',
    hints: [
      '还剩多少时才算登顶？',
      '检查奇数台阶剩下一阶时的计数。',
      '两人一组坐车，落单的一人也需要一趟。',
    ],
    answer: program(
      read +
        'int steps = 0;\nwhile (n >= 2) {\n    n = n - 2;\n    steps++;\n}\nprintf("%d\\n", steps + n);',
    ),
  },
  change: {
    title: '只装满瓶',
    goal: '有 0～30 升水，每瓶装 3 升。输入整数升数，用 while 只装满瓶，输出整瓶数和余量，用一个空格隔开。',
    start: '',
    expected: '1 2',
    practice: timer(
      '5',
      [
        ['5', '1 2'],
        ['0', '0 0'],
        ['2', '0 2'],
        ['3', '1 0'],
        ['30', '10 0'],
      ],
      '水量',
    ),
    question: '剩 2 升时还能装满一瓶吗？与登阶的最后一步有什么区别？',
    hints: [
      '装满一瓶至少需要多少水？',
      '看不够一瓶时有没有继续减少水量。',
      '装满一盒鸡蛋才记一盒，零散的单独计。',
    ],
  },
};
const four = 'int a[4] = {3, 5, 2, 8};\n';
const scan = read + 'int a[4];\nint i;\nfor (i = 0; i < n; i++) {\n    scanf("%d", &a[i]);\n}\n';
const find = (initial: string, update: string) =>
  program(
    scan +
      'int best = ' +
      initial +
      ';\nfor (i = 1; i < n; i++) {\n    if (a[i] > best) {\n        ' +
      update +
      '\n    }\n}\nprintf("%d\\n", best);',
  );
const array = (initial: string, cases: Practice['cases']): Practice => ({
  label: '先填 n（1～4），再填 n 个整数（−50～50）',
  initial,
  cases,
  bounds: [
    [1, 4],
    [-50, 50],
  ],
  counted: true,
});
export const arrays: Record<string, Activity> = {
  '1': {
    title: '最后一格的下标和值',
    goal: '数组把多个数放在相邻的格子里。从下标 0 开始数，先猜最后一个下标，再猜那里存的数。',
    start: program(four + 'printf("%d\\n", a[3]);'),
    expected: '8',
    choices: ['下标 3，值 8', '下标 4，值 8', '下标 3，值 2'],
    explain: 'int a[4] 留出 4 格，花括号里是依次装入的值。a[0] 是第一格，a[3] 是第四格。',
    question: '点数组写入，数一数实际容量。若只留 3 格，原来的下标还能用吗？',
    hints: ['起点从 0 还是 1 开始？', '对照下标和里面的数。', '两个座位的下标是 0、1。'],
  },
  bounds: {
    title: '三格数组的边界',
    goal: '先运行三格错稿。容量只有 3，试着读下标 3，再把下标修到最后一格，打印 2。',
    start: program('int a[3] = {3, 5, 2};\nint i = 3;\nprintf("%d\\n", a[i]);'),
    focus: 'i = 3',
    expected: '2',
    question: '只有 3 格时，最后一格的下标是什么？',
    hints: ['从 0 数到几？', '在出错前一步对照 i 和容量。', '长度为 2 时末项下标为 1。'],
  },
  '2': {
    title: '只改第二格',
    goal: '先运行，观察第二、第三格。把注释换成一条赋值，让第二格变成 −8，第三格不动。',
    start: program(four + '/* 改第二格 */\nprintf("%d %d\\n", a[1], a[2]);'),
    expected: '-8 2',
    focus: '/* 改第二格 */',
    question: '点写入 −8 的那一步，再后退。哪一格从 −8 还原成了 5？',
    hints: [
      '第二个位置的下标是多少？',
      '区分下标 1 和数值 −8。',
      '第一格写入 7 可以用 a[0] = 7;。',
    ],
  },
  '3': {
    title: '遇到更大的数就换候选',
    goal: '先读有效数量 n，再逐格读 n 个数。用第一格作候选，补上找到更大数时的更新，只打印最大值。',
    start: find('a[0]', '/* 更新候选 */'),
    focus: '/* 更新候选 */',
    expected: '5',
    practice: array('2 3 5', [
      ['2 3 5', '5'],
      ['3 5 3 4', '5'],
      ['1 -50', '-50'],
      ['4 -5 1 5 50', '50'],
    ]),
    question: '当 n 只有 2 时，四格里哪两格不参与比较？',
    hints: ['更大的是哪一格？', '看 i 所指的值和当前 best。', '下标 k 的数写作 a[k]。'],
  },
  '4': {
    title: '最大值 0 从哪来？',
    goal: '先跑全负数。错稿拿 0 当候选，结果可能不在数组里。修正初值，检查单项、相等和全负数。',
    start: find('0', 'best = a[i];').replace('i = 1', 'i = 0'),
    focus: 'best = 0',
    expected: '-2',
    practice: array('3 -7 -2 -9', [
      ['3 -7 -2 -9', '-2'],
      ['1 5', '5'],
      ['2 3 3', '3'],
      ['4 -4 -2 -8 -1', '-1'],
    ]),
    question: '负数是合法数据。最初的候选来自哪一格？正数会不会掩盖错误？',
    hints: [
      '0 是这组数据里的数吗？',
      '找第一次写入 best 的位置。',
      '选最高的人，可以先请第一位到场的人当候选。',
    ],
  },
  '5': {
    title: '气象站的最低温',
    goal: '从空白写。先读天数 n（1～4），再读 n 个整数温度（−50～50）。用容量为 4 的数组存放，只打印有效天数里的最低温。',
    start: '',
    expected: '4',
    practice: array('1 4', [
      ['1 4', '4'],
      ['2 3 3', '3'],
      ['3 8 2 6', '2'],
      ['4 -1 -8 -4 -7', '-8'],
      ['4 3 2 0 -50', '-50'],
      ['2 50 -50', '-50'],
      ['3 -9 0 -9', '-9'],
      ['4 7 3 5 7', '3'],
    ]),
    question: '指出容量、有效天数和最后一个有效下标。哪一格成为了最低温？结合读写和输出复核方法。',
    hints: [
      '本次真正读了几天？',
      '在第一次更新前，看看候选来自哪一格。',
      '选最矮的同学时，先让一位到场的人当候选。',
    ],
    answer: program(
      scan +
        'int low = a[0];\nfor (i = 1; i < n; i++) {\n    if (a[i] < low) low = a[i];\n}\nprintf("%d\\n", low);',
    ),
  },
  change: {
    title: '最低温首次出现在哪一天？',
    goal: '读入 n（1～4）和 n 个整数温度（−50～50）。打印第一次出现最低温的天数，从第 1 天开始计。',
    start: '',
    expected: '1',
    practice: array('3 -9 0 -9', [
      ['3 -9 0 -9', '1'],
      ['1 4', '1'],
      ['4 5 -3 -3 0', '2'],
      ['4 5 2 0 -50', '4'],
    ]),
    question: '如果相等时也换候选，会留下哪一次？',
    hints: ['要输出温度还是位置？', '看两次同温是否改变了保存的位置。', '下标 0 对应第 1 天。'],
  },
};

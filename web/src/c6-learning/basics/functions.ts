import type { Activity } from './lessons';
import { program, type Practice } from './practice';

export function withFunction(definition: string, body: string) {
  return program(body).replace('int main', () => definition + '\n\nint main');
}
const one = (body: string) =>
  withFunction(
    'int next(int x) {\n    ' + body + '\n}',
    'int x;\nscanf("%d", &x);\nint result = next(x);\nprintf("%d %d\\n", x, result);',
  );
const increment = one('x = x + 1;\n    return x;');
const readPair = 'int a, b;\nscanf("%d", &a);\nscanf("%d", &b);\n';
const pageDiff = withFunction(
  'int gap(int a, int b) {\n    int d = a - b;\n    return d;\n}',
  readPair + 'printf("%d\\n", gap(a, b));',
);
const route = (fn: string, result: string) =>
  withFunction(
    fn,
    readPair +
      'int c, d;\nscanf("%d", &c);\nscanf("%d", &d);\nint first = move(a, b);\nint second = move(c, d);\n' +
      result,
  );
function practice(label: string, cases: Practice['cases'], max = 99): Practice {
  const initial = cases[0][0];
  return {
    initial,
    cases,
    label: label + '（0～' + max + '）',
    bounds: initial.split(' ').map(() => [0, max]),
  };
}
const fact = (base: boolean) =>
  withFunction(
    'int fact(int n) {\n' +
      (base ? '    if (n == 0) return 1;\n' : '') +
      '    int part = fact(n - 1);\n    return n * part;\n}',
    'int n;\nscanf("%d", &n);\nprintf("%d\\n", fact(n));',
  );
const factorial: Activity = {
  title: '延伸 · 4! 从哪一层开始返回？',
  goal: '约定 0! = 1。其他层把 n 乘以下一层的结果。试跑 4，找到 n 为 0 的一层，再沿返回顺序查看各层的 part。原稿最多进入 5 层 fact。',
  start: fact(true),
  expected: '24',
  practice: practice(
    '一个整数',
    [
      ['4', '24'],
      ['0', '1'],
      ['1', '1'],
      ['3', '6'],
    ],
    4,
  ),
  question: '退回返回前，哪个 n 正在等 part？同名的 n 各自属于哪一层？',
  hints: ['哪个输入不用再调用自己？', '从最深一层的 return 开始看。', '2! 等待 1! 返回，再乘 2。'],
};
export const functions: Record<string, Activity> = {
  '1': {
    title: '函数里的 x 加了 1，外面的 x 也变了吗？',
    goal: 'main 读入 7，调用 next(x)。先猜打印的两个数，左边是 main 的 x，右边是函数交回的结果。',
    start: increment,
    expected: '7 8',
    choices: ['7 8', '8 8', '7 7'],
    practice: practice('一个整数', [['7', '7 8']]),
    explain:
      '从 main 开始。调用时，形参 x 得到实参值的副本。每次调用都有自己的栈帧，用来放形参和局部变量。return 把一个值交回调用处。',
    question: '选中 next 返回前，再分别点 main 和 next，找两个 x 的对象编号。哪个 x 被改写了？',
    hints: [
      '两个 x 是同一个对象吗？',
      '在返回前对照调用者和被调函数。',
      '把一本书的页码抄到纸上，改纸上的数字会移动书签吗？',
    ],
  },
  '2': {
    title: '只换实参，观察两次结果',
    goal: '保持函数不变。分别试跑 8 和 3，比较原值与返回值，再检查两组。',
    start: increment,
    expected: '8 9',
    practice: practice('一个整数', [
      ['8', '8 9'],
      ['3', '3 4'],
    ]),
    question: '实参换了以后，哪一层新建了自己的 x？',
    hints: [
      '哪一个值由输入决定？',
      '选中形参绑定的一步，再看下一次写入。',
      '输入 2 时，函数拿到 2，交回 3。',
    ],
  },
  '3': {
    title: '把局部变量 y 交回来',
    goal: '函数算出了 y。补一条 return 语句，让 main 打印原值和加一后的结果。',
    start: one('int y = x + 1;\n    /* 送回结果 */'),
    focus: '/* 送回结果 */',
    expected: '0 1',
    practice: practice('一个整数', [
      ['0', '0 1'],
      ['4', '4 5'],
      ['99', '99 100'],
    ]),
    question: 'next 结束后，为什么还能打印 result，却不能直接在 main 里使用 y？',
    hints: [
      '哪个变量里有新值？',
      '查看 y 的最后一次写入。',
      '若要交回 total，可以写 return total;。',
    ],
  },
  '4': {
    title: '页数差怎么会是负数？',
    goal: '两本作业有 3 页和 6 页。先试跑，找出带符号的中间值。只改 gap，让返回的差总是非负数。',
    start: pageDiff,
    focus: 'return d;',
    expected: '3',
    practice: practice('两本的页数', [
      ['3 6', '3'],
      ['8 3', '5'],
      ['3 3', '0'],
      ['0 99', '99'],
    ]),
    question: '交换输入次序，或给出相同页数，哪个返回值需要改变符号？',
    hints: [
      '哪一本更薄时结果会错？',
      '在返回前观察 d 的符号。',
      '负的温差 t 可以用 0 - t 求大小。',
    ],
  },
  '5': {
    title: '两段行程分别有多远？',
    goal: '从空白读入四个 0～99 的站号，前后各一对。写一个求非负站号差的函数，调用两次。按行程顺序把两个返回值打印在一行，中间一个空格。例如 8 3 3 6 输出 5 3。',
    start: '',
    expected: '5 3',
    practice: practice('四个站号', [
      ['8 3 3 6', '5 3'],
      ['0 0 99 0', '0 99'],
      ['0 99 99 99', '99 0'],
      ['1 6 12 1', '5 11'],
      ['9 9 7 7', '0 0'],
      ['94 41 35 33', '53 2'],
      ['4 17 20 20', '13 0'],
      ['47 6 0 18', '41 18'],
    ]),
    question: '选两次调用的返回前。哪两个实参对应第二段？哪个返回值进入了第一列？',
    hints: [
      '两段要重复的是哪一种计算？',
      '在回放中核对每次拿到的两个站号。',
      '像求两本书的厚度差一样，先减小的，或把负差转成正数。',
    ],
    answer: route(
      'int move(int from, int to) {\n    if (to > from) return to - from;\n    return from - to;\n}',
      'printf("%d %d\\n", first, second);',
    ),
  },
  fact: factorial,
  missing: {
    ...factorial,
    title: '少了停止条件，会发生什么？',
    goal: '试跑缺少基例的版本。它还会继续调用自己，直到安全限制让程序停下。补回 n 为 0 时的返回，再检查固定组。',
    start: fact(false),
    focus: 'int part',
    hints: [
      '哪一层应该直接给出答案？',
      '检查 n 到 0 时有没有再次进入 fact。',
      '在递归调用之前处理最小情形。',
    ],
  },
  change: {
    title: '换个规则 · 电梯的总变化',
    goal: '从空白读两段电梯的起止楼层，共四个 0～99 的整数。用同一函数算两次有符号变化，上升为正，下降为负。只打印两段之和。8 3 3 6 应得到 -2。',
    start: '',
    expected: '-2',
    practice: practice('四个楼层', [
      ['8 3 3 6', '-2'],
      ['0 99 0 99', '198'],
      ['99 0 99 0', '-198'],
      ['9 3 4 10', '0'],
    ]),
    question: '第二段上升了几层？两次返回各带什么符号？',
    hints: ['下降该用什么符号？', '观察两次返回的正负号。', '从 7 降到 3，变化是 3 - 7。'],
    answer: route(
      'int move(int from, int to) {\n    return to - from;\n}',
      'printf("%d\\n", first + second);',
    ),
  },
};

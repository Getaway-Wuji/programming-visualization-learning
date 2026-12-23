import type { Activity } from './lessons';
import { withFunction } from './functions';
import { program, type Practice } from './practice';

const pair = 'int a = 10;\nint b = 7;\n';
const show = 'printf("%d %d\\n", a, b);';
const read = 'int a, b;\nscanf("%d", &a);\nscanf("%d", &b);\n';
const write = pair + 'int *p = &a;\n*p = 20;\n';
const scores: Practice = {
  label: '两队的分数（0～100）',
  initial: '4 8',
  bounds: [
    [0, 100],
    [0, 100],
  ],
  cases: [
    ['4 8', '8 4'],
    ['8 4', '4 8'],
    ['73 73', '73 73'],
    ['0 100', '100 0'],
    ['100 0', '0 100'],
    ['0 0', '0 0'],
    ['9 31', '31 9'],
    ['42 43', '43 42'],
  ],
};
const exchange = withFunction(
  'void swap(int *x, int *y) {\n    int temp = *x;\n    *x = *y;\n    *y = temp;\n}',
  read + 'swap(&a, &b);\n' + show,
);
export const pointers: Record<string, Activity> = {
  '1': {
    title: '通过 p 写入 20，谁会变？',
    goal: 'a 是 10，b 是 7。int copy = a 复制数值，int *p = &a 把 a 的地址存进 p。猜猜通过 *p 写入后，a 和 b 会打印什么。',
    start: program(write + show),
    expected: '20 7',
    choices: ['20 7', '10 20', '10 7'],
    explain:
      '声明里的 * 表示 p 是指向整数的指针。表达式里的 *p 访问它指向的对象。这里的地址由解释器分配，只在这次运行里比较。',
    question: '定位 p 的写入，再向前走一步。p 指向谁，谁的值发生了变化？',
    hints: [
      '等号左边有星号吗？',
      '看指向关系里显示的对象编号。',
      '如果 q 保存了某本书的地址，通过 *q 写入就改了那本书。',
    ],
  },
  copy: {
    title: '对照 · 改一份普通副本',
    goal: '先猜把 copy 改为 20 时，a 会不会改变。跑完对照之前的指针写入。',
    start: program(pair + 'int copy = a;\ncopy = 20;\n' + show),
    expected: '10 7',
    question: 'copy 和 a 有不同的对象编号，写入分别落在谁身上？',
    hints: ['保存的是地址还是数值？', '选中 copy 的写入。', '给页码留副本，不会移动原书签。'],
  },
  '2': {
    title: '先换指向，再写入 8',
    goal: '先运行，确认 p 改指 b 时两个数都没变。在注释处加一句，通过 p 把 b 写成 8。再依次退回写入前和改指向前。',
    start: program(write + 'p = &b;\n/* 写入 8 */\n' + show),
    focus: '/* 写入 8 */',
    expected: '20 8',
    question: '选择最后一次写入，连退两步，先恢复的是 b 的值还是 p 的指向？',
    hints: [
      'p 和 *p 各表示什么？',
      '回到 p 指向 b 的那一步，看看 b 还是几。',
      '通过 q 改成 6 可以写 *q = 6;。',
    ],
  },
  '3': {
    title: '补上赋值的左边',
    goal: 'x 的地址已经交给 p。请通过 p 把 x 改为 9，再打印 x。',
    start: program('int x = 6;\nint *p = &x;\n/* 左边 */ = 9;\nprintf("%d\\n", x);'),
    focus: '/* 左边 */',
    expected: '9',
    question: '如果把左边写成 p，等号两边的类型能对应吗？',
    hints: ['要改地址，还是地址处的数？', '找到 &x 存进谁。', '*q 表示访问 q 指向的对象。'],
  },
  '4': {
    title: '明明换过了，为什么还是 4 8？',
    goal: '先运行，查看 swap 退出前的两个副本。把接口改为 void swap(int *x, int *y)，在函数内经指针写回，并在调用处传地址。保留打印顺序。',
    start: withFunction(
      'void swap(int x, int y) {\n    int temp = x;\n    x = y;\n    y = temp;\n}',
      read + 'swap(a, b);\n' + show,
    ),
    focus: 'int x, int y',
    expected: '8 4',
    practice: { ...scores, cases: scores.cases.slice(0, 3) },
    question: '选函数内最后一次写入，查看 main。两个调用者对象都变了吗？',
    hints: [
      '形参保存的是分数还是地址？',
      '对比写入目标和 main 中 a、b 的对象编号。',
      '传入 &score 后，可以通过 int *p 形参给 *p 赋值。',
    ],
    answer: exchange,
  },
  '5': {
    title: '换边记分',
    goal: '从空白读入两队各 0～100 的整数分数。把两个变量的地址传给同一个函数，在函数内交换并写回两个分数，同分也要写回。返回后按原变量顺序打印一行，中间一个空格。4 8 应变成 8 4。',
    start: '',
    expected: '8 4',
    practice: scores,
    question: '如果两队都是 73 分，怎样从回放里确认两次写入？',
    hints: [
      '覆盖第一个分数之前要留下什么？',
      '回放中查找函数内的两次目标写入。',
      '像交换两个杯子里的水，先用第三个杯子暂存任一侧。',
    ],
    answer: exchange,
  },
  expired: {
    title: '走出大括号，地址还能用吗？',
    goal: '先运行。t 的生命周期只到内层右花括号。观察停止前一步，再把 t 的声明移到外层，让它活到打印结束。',
    start: program('int *saved;\n{\n    int t = 7;\n    saved = &t;\n}\nprintf("%d\\n", *saved);'),
    expected: '7',
    focus: 'int t = 7;',
    question: '地址仍在，为什么不能从已经失效的对象读值？',
    hints: [
      '哪个右花括号结束了 t 的生命周期？',
      '退一步，查看 t 的存活状态。',
      '把还要用的变量声明在共同的外层作用域。',
    ],
  },
  change: {
    title: '换个规则 · 校准两只传感器',
    goal: '读两个 −50～50 的整数。写指针函数，只把负读数改成 0，并返回改动个数。按原顺序打印两个读数和个数，空格分隔。-2 7 得 0 7 1。',
    start: '',
    expected: '0 7 1',
    practice: {
      label: '两个读数（−50～50）',
      initial: '-2 7',
      bounds: [
        [-50, 50],
        [-50, 50],
      ],
      cases: [
        ['-2 7', '0 7 1'],
        ['0 0', '0 0 0'],
        ['-50 -1', '0 0 2'],
        ['50 -50', '50 0 1'],
        ['1 50', '1 50 0'],
      ],
    },
    question: '若读到两个 0，为什么改动个数也应该是 0？',
    hints: ['哪些数不能改？', '观察每次写入之后的计数。', '每改动一处就给计数器加一。'],
    answer: withFunction(
      'int fix(int *x, int *y) {\n    int count = 0;\n    if (*x < 0) { *x = 0; count++; }\n    if (*y < 0) { *y = 0; count++; }\n    return count;\n}',
      read + 'int count = fix(&a, &b);\nprintf("%d %d %d\\n", a, b, count);',
    ),
  },
};

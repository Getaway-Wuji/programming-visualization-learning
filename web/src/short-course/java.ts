import { task, type Task, type Vector } from './lessons';
export const javaTip: Record<string, string> = {
  'java.practice.quotient-remainder': '先算 7 除以 3。商和余数各用一个运算符，换负数再检查符号。',
  'java.practice.credit-branch': '把余额换成 0。它和负数走同一条路吗？',
  'java.practice.odd-total': '看最后一次进入 while 时的奇数。上界本身是奇数时要加吗？',
  'java.practice.loop-product': '从 1 开始连乘。把上界调成 1，看循环做了几次。',
  'java.practice.array-difference': '把 4 和 9 分别放到下标 0 和 1。看减号两边的读取顺序。',
  'java.practice.method-gap': '交换两个实参。看方法在哪一条分支返回，结果应仍是非负数。',
  'java.practice.object-alias': '核对两个变量的对象编号，再看哪个字段被写入。',
  'java.practice.reference-parameter':
    '传给方法的是引用值的副本。比较形参重绑前后，原数组的编号是否变了。',
};
const wrap = (body: string, method = '', tail = '') =>
  'import java.util.Scanner;\n\npublic class Main {\n' +
  method +
  '    public static void main(String[] args) {\n        Scanner in = new Scanner(System.in);\n        ' +
  body.split('\n').join('\n        ') +
  '\n    }\n}' +
  tail;
export const scaffold = wrap('');
const credit = wrap(
  'int n = in.nextInt();\nif (n >= 15) {\n    System.out.println("完成");\n} else {\n    System.out.println("继续");\n}',
);
const count = wrap(
  'int n = in.nextInt();\nint total = 0;\nint i = 1;\nwhile (i <= n) {\n    if (i % 2 == 0) {\n        total = total + 1;\n    }\n    i++;\n}\nSystem.out.println(total);',
);
const box = '\nclass Card { int n; }';
const pair = wrap(
  'Card a = new Card();\na.n = 9;\nCard b = a;\nb.n = in.nextInt();\nSystem.out.println(a.n);\nSystem.out.println(b.n);',
  '',
  box,
);
const change = wrap(
  'Card a = new Card();\na.n = 9;\nCard b = a;\nint x = in.nextInt();\nint y = in.nextInt();\nupdate(b, x, y);\nSystem.out.println(a.n);\nSystem.out.println(b.n);',
  '    static void update(Card c, int x, int y) {\n        c.n = x;\n        c = new Card();\n        c.n = y;\n        System.out.println(c.n);\n    }\n\n',
  box,
);
const compare: Vector[] = [
  ['15', '完成\n'],
  ['14', '继续\n'],
  ['16', '完成\n'],
  ['0', '继续\n'],
];
const loops: Vector[] = [
  ['6', '3\n'],
  ['1', '0\n'],
  ['0', '0\n'],
  ['5', '2\n'],
  ['2', '1\n'],
];
const field: Vector[] = [
  ['12 27', '27\n12\n12\n'],
  ['0 1', '1\n0\n0\n'],
  ['9 9', '9\n9\n9\n'],
  ['71 0', '0\n71\n71\n'],
  ['27 12', '12\n27\n27\n'],
];
const integer = '用空格或换行分隔整数。';
const first =
  '程序从 Main 类的 main 方法开始，in.nextInt() 读取一个整数，println 输出一行。本课的 if 和 else 都要用大括号。';
const relation =
  'Java 按值传参。传对象时，形参得到引用值的副本，起初指向同一个对象。改字段与给形参重新赋值有什么区别？';
export const javaTasks: Task[] = [
  task('15 学分刚好够吗？', first + ' 先猜输入 15 会走哪条路。', credit, compare, [
    '等于 15 时算达标吗？',
    '停在判断处，观察 n 的值。',
    '>= 包含等于，> 不包含。',
  ]),
  task(
    '把合格线改成 12',
    '只改门槛。已修学分为 0～100 的整数，达到 12 输出“完成”，否则输出“继续”。',
    credit,
    [
      ['12', '完成\n'],
      ['11', '继续\n'],
      ['13', '完成\n'],
      ['0', '继续\n'],
    ],
    ['哪个数表示门槛？', '试 11、12 和 13。', '保留比较符，只改变右边的数。'],
  ),
  task(
    '补上达标比较',
    '输入 0～100 的整数学分，用条件分支，达到 15 输出“完成”，否则输出“继续”。',
    credit.replace('>=', ''),
    compare,
    ['刚好 15 怎么办？', '对照 14 与 15 两条路径。', '至少 7 可以写成 n >= 7。'],
  ),
  task(
    '差一分还是刚好？',
    '输入 0～100 的整数学分。15 也应输出“完成”，不足才输出“继续”。先核查再找边界。',
    credit.replace('>=', '>'),
    compare,
    ['哪一个值被漏掉了？', '在判断前停下，看 15 走向哪里。', '改为包含边界的比较。'],
  ),
  task(
    '还需修多少学分？',
    '读一个 0～100 的整数，表示已修学分。用条件分支计算离 30 还差多少。够了就输出 0。只输出一行整数。',
    '',
    [
      ['25', '5\n'],
      ['30', '0\n'],
      ['31', '0\n'],
      ['0', '30\n'],
      ['29', '1\n'],
    ],
    [
      '已修超过目标时应该输出负数吗？',
      '分别试 29、30 和 31。',
      '比较两数，只有不足的一边需要做减法。',
    ],
  ),
  task(
    '循环几次，计数几次？',
    '输入上界 n（0～100）。从 1 检查到 n。% 取余，i++ 让 i 加一。猜最后打印的偶数个数。',
    count,
    loops,
    ['每轮都改变 total 吗？', '比较 i 为 1 和 2 时的 total。', '余数为零才是偶数。'],
  ),
  task(
    '改成统计奇数',
    '只改判断，统计 1 到 n（含）有几个奇数。输入 n 为 0～100 的整数，输出一行个数。',
    count,
    [
      ['5', '3\n'],
      ['1', '1\n'],
      ['0', '0\n'],
      ['6', '3\n'],
    ],
    ['哪个条件决定计数？', '看 3 除以 2 的余数。', '正奇数除以 2 余 1。'],
  ),
  task(
    '让计数器走一步',
    '补上计数器更新。用循环统计 1 到 n（含）的偶数个数。n 为 0～100 的整数。',
    count.replace('total = total + 1', 'total = '),
    loops,
    [
      '满足条件时累加的是数值还是次数？',
      '对比第一次和第二次命中。',
      '下一个编号等于上一个编号加一。',
    ],
  ),
  task(
    '为什么漏了最后一项？',
    '用循环统计 1 到 n（含）的偶数个数。输入 n 为 0～100 的整数。先试 6，再试 5。',
    count.replace('i <= n', 'i < n'),
    loops,
    ['哪种上界漏掉时会影响答案？', '最后一次判断时 i 到了几？', '检查循环条件是否包含上界。'],
  ),
  task(
    '统计达标次数',
    '先读成绩个数 n（0～10），再读 n 个 0～100 的整分。' +
      integer +
      '用循环统计至少 60 分的次数，输出一行个数。',
    '',
    [
      ['4 60 59 80 10', '2\n'],
      ['0', '0\n'],
      ['1 60', '1\n'],
      ['3 59 0 59', '0\n'],
      ['2 60 61', '2\n'],
      ['5 100 0 60 60 60', '4\n'],
    ],
    [
      '已读多少与达标多少需要几个变量？',
      '只输入 0，不应该再读取成绩。',
      '循环每读一项，就决定是否增加一次计数。',
    ],
  ),
  task(
    '方法里换了卡，外面呢？',
    relation + ' 输入 12 和 27。按顺序预测方法里一行、返回后两行的值。',
    change,
    field,
    [
      '起初 a、b 和 c 各指向谁？',
      '在两次写字段之间停下，看 c 的编号。',
      '重新 new 后，只有接收新引用的变量换了对象。',
    ],
  ),
  task(
    '给两个人分别发卡',
    '只改 b 的初始化，让它拥有独立对象。a 的字段为 9，给 b 的字段写入一个 0～99 的整数。分两行输出 a 和 b 的字段。',
    pair,
    [
      ['12', '9\n12\n'],
      ['0', '9\n0\n'],
      ['9', '9\n9\n'],
      ['27', '9\n27\n'],
    ],
    ['赋值会自动复制对象吗？', '检查写入前的两个编号。', '每次 new 都会建立一个新对象。'],
  ),
  task(
    '补出同一张卡的别名',
    '让 a、b 共用对象，从 b 写入一个 0～99 的整数。依次输出 a 和 b 的字段，每行一个。',
    pair.replace('Card b = a', 'Card b = '),
    [
      ['12', '12\n12\n'],
      ['0', '0\n0\n'],
      ['9', '9\n9\n'],
      ['27', '27\n27\n'],
    ],
    ['需要创建第二个对象吗？', '给 b 赋值后比较两个编号。', '变量赋值会复制引用值。'],
  ),
  task(
    '外面的卡没有更新',
    '读 x 和 y（0～99）。先通过形参把原卡字段改为 x，再将形参重绑到新卡并写入 y。方法内输出新值，返回后分别输出原卡和别名的字段。每行一个。',
    change.replace('c.n = x;\n        c = new Card();', 'c = new Card();\n        c.n = x;'),
    field,
    [
      '第一次写入发生在哪张卡上？',
      '回退到换卡之前看调用帧。',
      '先写共享字段，再给局部变量新引用。',
    ],
  ),
  task(
    '换表后核对两个读数',
    '读两个 0～99 的整数 x 和 y。' +
      integer +
      '主方法中两个变量共享一个仪表对象。调用另一个方法，通过形参把原对象的整数字段写成 x，再把形参重绑到新对象并写入 y。方法内打印新读数，返回后分别打印主方法两个变量的读数。每行一个。',
    '',
    field,
    [
      '方法得到的是对象的副本还是引用值的副本？',
      '逐步核对两次写入的目标编号。',
      '用一个类保存字段，用一个静态方法接收对象和读数。',
    ],
  ),
  task(
    '学分提醒器',
    '依次读已修、目标两个整数学分（0～300）。' +
      integer +
      '用条件分支，学分不足时输出尚差多少，达到或超过目标时输出 0。只输出一行整数。',
    '',
    [
      ['12 15', '3\n'],
      ['15 15', '0\n'],
      ['18 15', '0\n'],
      ['0 0', '0\n'],
      ['0 300', '300\n'],
      ['74 75', '1\n'],
      ['71 18', '0\n'],
      ['15 42', '27\n'],
    ],
    ['哪一个数是目标？', '保持已修不变，换一个目标再试。', '差额变成负数时，把提醒值改成零。'],
  ),
];

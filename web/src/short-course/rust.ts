import { task, type Vector } from './lessons';
const read = '  let mut line = String::new();\n  std::io::stdin().read_line(&mut line).unwrap();\n';
const number = read + '  let n: i32 = line.trim().parse().unwrap();\n';
const main = (body: string, fn = '') => fn + 'fn main() {\n' + body + '\n}';
const integer = main(
  number + '  let mut next = n;\n  next = next + 1;\n  println!("{} {}", n, next);',
);
const array = (init: string, target: string) =>
  main(
    number +
      '  let scores = [n, 1, 2];\n  let mut copy = ' +
      init +
      ';\n  ' +
      target +
      ' = copy[0] + 1;\n  println!("{} {}", scores[0], copy[0]);',
  );
const tag = (from: string, mark: string) =>
  main(
    read +
      '  let mut extra = ' +
      from +
      ';\n  extra.push_str("' +
      mark +
      '");\n  println!("{} {}", line, extra);',
  );
const borrow = (arg: string, statement: string) =>
  main(
    number + '  let mut total = n;\n  add(' + arg + ');\n  println!("{}", total);',
    'fn add(value: &mut i32) {\n  ' + statement + '\n}\n',
  );
const plus: Vector[] = [
  ['4', '4 5\n'],
  ['0', '0 1\n'],
  ['-1', '-1 0\n'],
  ['99', '99 100\n'],
];
const two: Vector[] = [
  ['5', '5 7\n'],
  ['0', '0 2\n'],
  ['-2', '-2 0\n'],
  ['-99', '-99 -97\n'],
];
const letters = '输入一个 1 至 8 位字母数字标签，末尾不要换行。';
const output = '克隆读入的 String，在副本尾部追加标记。原件、副本之间一个空格，最后换行。';
const goals = '读一行整数（−99 至 99）。保留原值，输出原值和调整值，中间一个空格，最后换行。';
const loan =
  '读一行整数（−99 至 99），在调用时用 &mut 直接借给函数，在函数内写回，返回后打印新值并换行。';
const single: Vector[] = [
  ['4', '5\n'],
  ['0', '1\n'],
  ['-1', '0\n'],
  ['99', '100\n'],
];
const cloneHints: [string, string, string] = [
  '交付后还需要原标签吗？',
  '找第二个 String 编号。若只有移动，检查旧名字还能否读。',
  '克隆会新建对象，可以只给副本追加文字。',
];
const loanHints: [string, string, string] = [
  '谁拥有这个整数？',
  '在函数写入时看活动借用，返回后再看一次。',
  '传入可变引用，在函数内用 * 访问借来的值。',
];
const arrays: [string, string, string] = [
  '哪份成绩应该保持不变？',
  '写入前看两个数组编号，核对第 0 格。',
  '把原数组交给新绑定，在可变的那份上按下标写入。',
];
const arrayTask = '复制含三个 i32 的固定数组，输入是首项，其余两项为 1、2。只修改副本首项。';
export const rustTasks = [
  task(
    '改了 next，n 还能读吗？',
    goals + ' 先猜下一句能否打印两个数，再核对两个 i32 绑定。',
    integer,
    plus,
    ['改的是哪个名字？', '退回赋值前比较两个值。', 'i32 赋给另一个绑定时复制值。'],
  ),
  task('让副本多两分', goals + ' 用 i32 复制，将副本改为加二。', integer, two, [
    '两个数相差几分？',
    '观察 next 的写入。',
    '只改可变副本的增量。',
  ]),
  task(
    '补上整组成绩的副本',
    goals + arrayTask + ' 补全等号右边，首项加一。',
    array('', 'copy[0]'),
    plus,
    arrays,
  ),
  task(
    '加分落错了格子',
    goals + arrayTask + ' 用 5 复现错误。改成副本的首项加二。',
    array('scores', 'copy[1]').replace('+ 1;', '+ 2;'),
    two,
    arrays,
  ),
  task(
    '保留调分前的成绩',
    goals + arrayTask + ' 独立完成首项加五。',
    '',
    [
      ['63', '63 68\n'],
      ['-99', '-99 -94\n'],
      ['0', '0 5\n'],
      ['-5', '-5 0\n'],
      ['99', '99 104\n'],
    ],
    arrays,
  ),
  task(
    '交出标签后，谁还能读？',
    letters + ' 预测打印新名字的结果。再把打印的名字换回 line，试试能否执行。',
    main(read + '  let sent = line;\n  println!("{}", sent);'),
    [['B7', 'B7\n']],
    ['标签对象复制了吗？', '看 move 后旧绑定的状态。', '移动后用接收方的名字读取。'],
  ),
  task(
    '把副本标为急件',
    letters + output + ' 把标记改成 !。',
    tag('line.clone()', '?'),
    [
      ['B7', 'B7 B7!\n'],
      ['a', 'a a!\n'],
      ['0', '0 0!\n'],
      ['ABCD1234', 'ABCD1234 ABCD1234!\n'],
    ],
    cloneHints,
  ),
  task(
    '补一份可编辑的副本',
    letters + output + ' 补全赋值，标记用 ?。',
    tag('', '?'),
    [
      ['A', 'A A?\n'],
      ['000', '000 000?\n'],
      ['b6', 'b6 b6?\n'],
      ['Shelf123', 'Shelf123 Shelf123?\n'],
    ],
    cloneHints,
  ),
  task(
    '旧名字为什么失效？',
    letters + output + ' 先运行，定位旧绑定被使用的位置，再让两份标签同时有效。标记用 +。',
    tag('line', '+'),
    [
      ['D9', 'D9 D9+\n'],
      ['a', 'a a+\n'],
      ['01234567', '01234567 01234567+\n'],
      ['0', '0 0+\n'],
    ],
    cloneHints,
  ),
  task(
    '留下原件，交付借出副本',
    letters + output + ' 借出标记为 -out。',
    '',
    [
      ['A1', 'A1 A1-out\n'],
      ['0', '0 0-out\n'],
      ['x', 'x x-out\n'],
      ['BOOK0099', 'BOOK0099 BOOK0099-out\n'],
      ['aZ', 'aZ aZ-out\n'],
    ],
    cloneHints,
  ),
  task(
    '借出的计数还能打印吗？',
    loan + ' 猜调用结束后的结果，定位写入后逐步走到借用结束。',
    borrow('&mut total', '*value = *value + 1;'),
    single,
    loanHints,
  ),
  task(
    '一次登记两本',
    loan + ' 把每次登记从一本改为两本。',
    borrow('&mut total', '*value = *value + 1;'),
    [
      ['5', '7\n'],
      ['0', '2\n'],
      ['-2', '0\n'],
      ['99', '101\n'],
    ],
    loanHints,
  ),
  task(
    '补全调用实参',
    loan + ' 填入实参，登记三本。',
    borrow('', '*value = *value + 3;'),
    [
      ['4', '7\n'],
      ['-3', '0\n'],
      ['0', '3\n'],
      ['99', '102\n'],
    ],
    loanHints,
  ),
  task(
    '共享借用能写入吗？',
    loan + ' 修正实参，让数量加一。先看诊断指向哪里。',
    borrow('&total', '*value = *value + 1;'),
    single,
    loanHints,
  ),
  task(
    '更新借阅额度',
    loan + ' 将额度增加五。',
    '',
    [
      ['7', '12\n'],
      ['0', '5\n'],
      ['-5', '0\n'],
      ['-99', '-94\n'],
      ['99', '104\n'],
    ],
    loanHints,
  ),
  task(
    '借阅标签交接',
    '第一行是已借数量（0 至 98）。第二行是 1 至 8 位字母数字标签，不带末尾换行。把标签的 String 所有权交给函数，再返回同一对象。另用可变借用在函数内把数量加一。调用结束后输出标签、一个空格和新数量，最后换行。',
    '',
    [
      ['8\nTAG', 'TAG 9\n'],
      ['0\nA', 'A 1\n'],
      ['98\nBOOK0099', 'BOOK0099 99\n'],
      ['1\n0', '0 2\n'],
      ['1\n1', '1 2\n'],
      ['9\nxY', 'xY 10\n'],
    ],
    [
      '两次读入是否用了不同的缓冲区？',
      '观察标签编号进入和离开函数，计数器的活动借用只在调用中出现。',
      '先将第一行去掉空白并解析为 i32。用新的 String 读标签，接住函数返回值，再单独更新计数。',
    ],
  ),
];

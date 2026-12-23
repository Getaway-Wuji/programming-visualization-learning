import { shop, guess } from './independent';
import type { Check } from '../conditions/execution';
import { gradeEvidence, readCount } from './observations';

export interface Stage {
  id: string;
  title: string;
  goal: string;
  contract: string;
  fault: string;
  prerequisite: [string, string];
  hints: [string, string, string];
  cases: [string, string, number?][];
  warmup?: [string, string, string, string];
  validate: (values: number[]) => string;
}

const single = '输入一人成绩，取 0 到 100 的整数。';
const many = '先写人数 1 到 4，再按编号依次写同样多的成绩，均为 0 到 100 的整数。';
const stats = '依次输出及格人数、总分、整数平均分、最低分、最高分。60 分及格，平均分舍去小数。';
const ranked = stats + ' 另起一行输出编号，分数从高到低，同分时小编号在前。';
const group = [
  ['4 60 59 100 60', '3 279 69 59 100', '3 1 4 2'],
  ['1 0', '0 0 0 0 0', '1'],
  ['4 100 100 100 100', '4 400 100 100 100', '1 2 3 4'],
  ['2 67 68', '2 135 67 67 68', '2 1'],
  ['3 59 99 99', '2 257 85 59 99', '2 3 1'],
  ['4 82 60 82 59', '3 283 70 59 82', '1 3 2 4'],
];
function grades([n, ...scores]: number[]) {
  if (!n) return '暂无成绩。请先添加一人成绩，不能读首项或除以 0。';
  if (n > 4) return '最多录入 4 人。';
  if (scores.length !== n) return '人数和成绩个数不同，请逐项核对。';
  return scores.some((v) => v > 100) ? '成绩应在 0 到 100 之间。' : '';
}
function one(values: number[]) {
  return values.length === 1 && values[0] <= 100 ? '' : single;
}
const table = (rank: boolean): Stage['cases'] =>
  group.map(([input, line, ids]) => [input, rank ? line + '\n' + ids : line]);
export const gradesProject: Stage[] = [
  {
    id: 'P01.1',
    title: '打印第一张成绩条',
    goal: '读入一个分数，输出匿名编号 1 和这个分数。',
    contract: single,
    fault: '输入 0 也要得到 1 0。把样例分数写死，换个人就会出错。',
    prerequisite: ['C03', '读入整数'],
    hints: [
      '哪一项固定，哪一项跟输入走？',
      '把 60 换成 59，定位第一次写入。',
      '像打印座号和票价一样，在两个整数之间留一个空格。',
    ],
    cases: [
      ['60', '1 60'],
      ['0', '1 0'],
      ['59', '1 59'],
      ['100', '1 100'],
      ['73', '1 73'],
    ],
    validate: one,
  },
  {
    id: 'P01.2',
    title: '判断是否及格',
    goal: '改写成绩条。达到 60 分只输出 1，否则只输出 0。',
    contract: single,
    fault: '59 分输出 0，60 分应变成 1。只判断大于会漏掉谁？',
    prerequisite: ['C05', '条件判断'],
    hints: ['分界值属于哪边？', '试跑 60，再回到判断前。', '想一想“至少 12 岁”能不能包含 12。'],
    cases: [
      ['60', '1'],
      ['59', '0'],
      ['0', '0'],
      ['61', '1'],
      ['100', '1'],
    ],
    validate: one,
  },
  {
    id: 'P01.3',
    title: '逐个录入',
    goal: '用循环读入多人成绩，只输出达到 60 分的人数。',
    contract: many,
    fault: '输入 2 59 60 应得到 1。少跑一轮会得到 0。',
    prerequisite: ['C06', '循环计数'],
    hints: [
      '每次循环处理几个人？',
      '看最后一项读入后，计数有没有变化。',
      '就像验票，每读一张票就决定计数是否加一。',
    ],
    cases: [
      ['4 60 59 100 60', '3'],
      ['1 59', '0'],
      ['2 60 100', '2'],
      ['3 0 59 60', '1'],
      ['4 60 60 60 60', '4'],
    ],
    validate: grades,
  },
  {
    id: 'P01.4',
    title: '保存并统计',
    goal: '用数组同时保留全组成绩。' + stats,
    contract: many,
    fault: '只有 1 人且得 73 分，最低和最高都应是 73。最低分从 0 开始会怎样？',
    prerequisite: ['C08', '数组与下标'],
    hints: [
      '四个人需要几格？',
      '回放写入，检查第一格是否被覆盖。',
      '先用第一项作为高低起点，再逐一比较，就像找一周最热和最冷的一天。',
    ],
    cases: table(false),
    validate: grades,
  },
  {
    id: 'P01.5',
    title: '拆出平均分函数',
    goal: '把整数除法放进函数，用它的返回值打印第三项。' + stats,
    contract: many,
    fault: '两人成绩 67 和 68，平均取 67。调用后又重算一次，会丢掉哪个结果？',
    prerequisite: ['C09', '函数与返回'],
    hints: [
      '平均分需要哪两个量？',
      '回到函数返回的一步，找第三项的来源。',
      '把返回值先交给一个临时变量，再交给输出。',
    ],
    cases: table(false),
    validate: grades,
  },
  {
    id: 'P01.6',
    title: '排出名次',
    goal: ranked,
    contract: many + ' 编号从 1 开始。',
    fault: '同为 99 分的 2 号和 3 号，不能因为倒序打印就让 3 号在前。',
    prerequisite: ['C08', '数组与下标'],
    warmup: [
      '先试相邻换位',
      '1 号 50 分、2 号 80 分、3 号 80 分。比较左边两人，谁先出场？',
      '2 号',
      '先把 2 号移到 1 号前，再把 3 号移到 1 号前。同分不换位，得到 2、3、1。可以只交换顺序表里的编号，也可以数一数排在自己前面的人。',
    ],
    hints: [
      '换分数时怎样记住它属于谁？',
      '比较两人同分的那一步，看看编号。',
      '为每个人算前面有几人，或把成绩和编号一起换位。',
    ],
    cases: table(true),
    validate: grades,
  },
  {
    id: 'P01.7',
    title: '合成学生记录',
    goal: '把每人的编号和成绩写进同一条结构体记录。' + ranked,
    contract: many + ' 编号从 1 开始。',
    fault: '若把每条记录的编号都写成 0，即使按下标能算对名次，也无法从记录中找回原主人。',
    prerequisite: ['C08', '数组与下标'],
    warmup: [
      '先试结构体',
      'struct Ticket { int seat; int cost; }; 定义一张票。Ticket 用作类型时要带 struct。struct Ticket t[2]; 第二张票的座号怎么写？',
      't[1].seat',
      '数组下标选中一张票，点号选中它的字段。给两项分别赋值，换位时两个字段都要跟着走。',
    ],
    hints: [
      '一条记录要带哪两项？',
      '回到第二次录入，找到同一条记录里的两次写入。',
      '像票的座号和票价那样定义两个整数字段，让每个数组元素存一条记录。',
    ],
    cases: table(true),
    validate: grades,
  },
];
export const projects = [
  { name: '匿名成绩管理', stages: gradesProject },
  { name: '校园收银单', stages: shop },
  { name: '有限次猜数', stages: guess },
];
export const route = (id: string) => '/c6/projects/' + id;
export function inputProblem(task: Stage, input: string) {
  if (!/^[\t \r\n]*\d+(?:[\t \r\n]+\d+)*[\t \r\n]*$/.test(input))
    return '请用半角数字输入非负整数，数字之间用空格或换行隔开。';
  return task.validate(input.trim().split(/\s+/).map(Number));
}

export function evidence(task: Stage, check: Check, source: string) {
  const row = task.cases.find((c) => c[0] === check.input);
  const count = readCount(check.packet),
    required = row?.[2] ?? check.input.split(/\s+/).length;
  if (count !== required)
    return '应读 ' + required + ' 个数，实际读了 ' + count + ' 个。请核对每次读入和停止的位置。';
  if (!['P01.3', 'P01.4', 'P01.5', 'P01.7'].includes(task.id)) return '';
  const size = Number(check.input.split(' ')[0]);
  const facts = gradeEvidence(check.packet, source, size);
  if (task.id === 'P01.3' && size >= 4 && !facts.loop)
    return '未观察到循环反复读入成绩。请检查读入语句是否在循环里。';
  if (task.id === 'P01.4' && !facts.array)
    return '未能确认数组同时存有每一份成绩。请回看写入的下标。';
  if (task.id === 'P01.5' && !facts.average)
    return '未能确认第三项用到了函数里计算的平均分。试着直接接收返回值，再打印这个变量。';
  if (task.id === 'P01.7' && !facts.records)
    return '未能确认每条记录同时保存原编号和对应成绩。请逐项写入结构体数组后重试。';
  return '';
}

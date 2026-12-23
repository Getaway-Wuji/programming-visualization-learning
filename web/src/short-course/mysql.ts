import { task, type Task, type Vector } from './lessons';
import type { MysqlSession, MysqlColumn, MysqlRow } from '../engine/mysql-types';

const column = (name: string, key = false): MysqlColumn => ({
  name,
  type: 'int',
  length: null,
  nullable: false,
  primaryKey: key,
  unique: key,
  defaultValue: null,
});
const row = (id: number, a: number, b: number): MysqlRow => ({
  id,
  values: [
    { kind: 'int', value: a },
    { kind: 'int', value: b },
  ],
});
export function library(input: string): MysqlSession {
  const fields = input.trim().split(/\s+/u);
  if (
    fields.length < 3 ||
    fields.length > 9 ||
    fields.slice(0, 3).some((v) => !/^\d$/u.test(v)) ||
    fields.slice(3).some((v) => !/^([1-3])$/u.test(v))
  )
    throw Error('请先给三本书各填一个 0 至 9 的库存数，之后可填最多六笔借阅的书号（1、2 或 3）。');
  const [a, b, c, ...loans] = fields.map(Number);
  return {
    database: {
      tables: [
        {
          name: 'books',
          columns: [column('id', true), column('stock')],
          rows: [row(1, 3, c), row(2, 1, a), row(3, 2, b)],
        },
        {
          name: 'loans',
          columns: [column('rid', true), column('book')],
          rows: loans.map((id, i) => row(i + 4, i + 1, id)),
        },
      ],
      nextRowId: 4 + loans.length,
    },
    transaction: { active: false, base: null },
  };
}
// Each column is a fixed, independently worked example, never derived from a student's query.
const seeds = ['4 1 0 1 1 2', '0 0 0 3', '1 2 1 2 2 2 1', '2 1 3 1 2 3', '9 8 1'];
export const checks = (outputs: string[]): Vector[] => outputs.map((o, i) => [seeds[i], o]);
const stock = checks([
  '1 4\n2 1\n3 0\n',
  '1 0\n2 0\n3 0\n',
  '1 1\n2 2\n3 1\n',
  '1 2\n2 1\n3 3\n',
  '1 9\n2 8\n3 1\n',
]);
const count = checks([
  '1 2\n2 1\n3 0\n',
  '1 0\n2 0\n3 1\n',
  '1 1\n2 3\n3 0\n',
  '1 1\n2 1\n3 1\n',
  '1 0\n2 0\n3 0\n',
]);
const available = checks(['1\n2\n', '', '1\n2\n3\n', '1\n2\n3\n', '1\n2\n3\n']);
const list = 'SELECT id, stock FROM books ORDER BY id;';
const join = (value: string, kind = 'LEFT') =>
  'SELECT b.id, COUNT(' +
  value +
  ') AS n\nFROM books AS b\n' +
  kind +
  ' JOIN loans AS l ON b.id = l.book\nGROUP BY b.id\nORDER BY b.id;';
const update = (action: string, id = 1) =>
  'START TRANSACTION;\nUPDATE books SET stock = stock + 1 WHERE id = ' +
  id +
  ';\n' +
  action +
  ';\n' +
  list;
const view = '按书号升序列出书号和库存。';
const all = '以 books 为左表，按书号分组、升序输出书号和借阅次数。没有借阅的也保留，次数为 0。';
const txn = '开启事务，给书号 1 的库存加一，再回滚。最后' + view;
const sort: Task['hints'] = [
  '表里的物理顺序和书号顺序相同吗？',
  '比较结果区第一行和表中第一行。',
  '把 id 作为排序键，默认是升序。',
];
const filter: Task['hints'] = [
  '恰好一本也能借吗？',
  '观察库存为 0、1 和 2 的三种行。',
  'WHERE 指定行的条件，SELECT 决定显示哪些列。',
];
const group: Task['hints'] = [
  '哪张表里的三行都应该留下？',
  '观察书号 3 的连接行，右表的 rid 是空值，数整行会多算一次。',
  '用左连接保留书，按左边的书号分组，统计右侧非空的借阅编号。',
];
const back: Task['hints'] = [
  '哪一刻库存与原表不同？',
  '定位更新，核对具体书号、改动后的值和事务状态。',
  '回滚后再查询。回放的上一步只改变观察位置。',
];
export const mysqlTasks = [
  task('先读书号', view + ' 预测结果，每行写两个数，用一个空格分隔。', list, stock, sort),
  task(
    '只看书号',
    '去掉库存列，只取书号，按书号升序。',
    list,
    checks(Array<string>(4).fill('1\n2\n3\n')),
    sort,
  ),
  task(
    '填上要看的列',
    view + ' 补全逗号后的字段。',
    'SELECT id,  FROM books ORDER BY id;',
    stock,
    sort,
  ),
  task(
    '一本也算有库存',
    '用库存至少一本的条件筛选，按书号升序只列书号。先运行看看漏掉了谁。',
    'SELECT id FROM books WHERE stock > 1 ORDER BY id;',
    available,
    filter,
  ),
  task(
    '取出需要补货的书号',
    '只列库存不超过一本的书号，按书号升序。',
    '',
    checks(['2\n3\n', '1\n2\n3\n', '1\n3\n', '2\n', '3\n']),
    ['一本要不要补货？', '核对正好为 1 的书和库存为 0 的书。', '用包含边界的上限条件，只投影 id。'],
  ),
  task(
    '哪本书没有出现？',
    '预测内连接后的书号和次数。每本一行，两列间留一个空格。',
    join('l.rid', 'INNER'),
    [['4 1 0 1 1 2', '1 2\n2 1\n']],
    group,
  ),
  task('让无人借的书也出现', all + ' 改变连接方式。', join('l.rid', 'INNER'), count, group),
  task(
    '填入分组依据',
    all + ' 补全 GROUP BY 后面的空位。',
    join('l.rid').replace('GROUP BY b.id', 'GROUP BY '),
    count,
    group,
  ),
  task('无人借阅却记了一次', all + ' 运行后比较空值行与计数列。', join('*'), count, group),
  task('按书号统计借阅', all + ' 使用 COUNT 聚合。', '', count, group),
  task(
    '回滚后还能看见加一吗？',
    txn + ' 预测最终三行，再定位更新。',
    update('ROLLBACK'),
    stock,
    back,
  ),
  task(
    '把入库改为正式提交',
    '开启事务，给书号 1 的库存加一，将撤销改为提交。最后' + view,
    update('ROLLBACK'),
    checks([
      '1 5\n2 1\n3 0\n',
      '1 1\n2 0\n3 0\n',
      '1 2\n2 2\n3 1\n',
      '1 3\n2 1\n3 3\n',
      '1 10\n2 8\n3 1\n',
    ]),
    ['哪些修改要留下？', '观察最后查询前事务是否已结束。', '用 COMMIT 保留事务内的变动。'],
  ),
  task(
    '补上撤销语句',
    txn + ' 在更新与查询之间补上缺失的语句。',
    update('ROLLBACK').replace('ROLLBACK;', ''),
    stock,
    back,
  ),
  task(
    '结果相同，改错了哪本？',
    txn + ' 即使最后的表相同，也要检查更新时的书号。',
    update('ROLLBACK', 2),
    stock,
    back,
  ),
  task('试调第二本书的库存', '事务内给书号 2 的库存加三，随后回滚。最后' + view, '', stock, back),
  task(
    '图书室查询与回滚',
    '在事务中给书号 3 试加一条借阅，rid 取 90，再回滚。最后' + all + ' 使用 COUNT 聚合。',
    '',
    count,
    [
      '试借之前和回滚之后，借阅表应该相同吗？',
      '定位插入的那一步，切到 loans，看编号 90 是否对应书号 3。',
      '先撤销试借，再从书表出发用左连接统计。核对没有匹配借阅的书。',
    ],
  ),
];

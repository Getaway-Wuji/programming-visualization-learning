import { mysqlEqual } from '../engine/mysql-data';
import type { MysqlResponse, MysqlState, MysqlSession } from '../engine/mysql-types';
import type { Step } from '../short-course/catalog';

export function resultRows(result: MysqlState['result']) {
  return result.rows
    .map(
      (row) =>
        row.map((cell) => (cell.kind === 'null' ? 'NULL' : String(cell.value))).join(' ') + '\n',
    )
    .join('');
}
// Expected snapshots after the sole write, indexed by the five fixed teaching fixtures.
const afterFirst = [5, 1, 2, 3, 10];
const afterSecond = [4, 3, 5, 4, 11];
function changeTarget(base: MysqlSession, index: number, second: boolean, project: boolean) {
  const target = structuredClone(base.database);
  if (project) {
    target.tables[1].rows.push({
      id: target.nextRowId++,
      values: [
        { kind: 'int', value: 90 },
        { kind: 'int', value: 3 },
      ],
    });
  } else {
    const v = (second ? afterSecond : afterFirst)[index];
    target.tables[0].rows[second ? 2 : 1].values[1] = { kind: 'int', value: v };
  }
  return target;
}
export function inspectQuery(step: Step, r: MysqlResponse, state: MysqlState, index: number) {
  const replay = r.replay!;
  const { features, trace } = replay;
  const initial = trace.initialState.session;
  if (state.result.kind !== 'query' || r.nodeMap.at(-1)?.kind !== 'select')
    return '最后需要一条查询，查看真实结果表。';
  if (step.unit >= 2) {
    const project = step.unit === 3,
      commit = step.level === 2,
      write = project ? 'insert' : 'update';
    const expected = changeTarget(initial, index, step.level === 5, project);
    const changes = trace.steps.filter((s) => s.changes.some((c) => c.component === 'session'));
    const change = changes[1]?.changes.find((c) => c.component === 'session');
    if (
      changes.length !== 3 ||
      changes[0].event !== 'begin' ||
      changes[1].event !== write ||
      !change?.after.transaction.active ||
      !mysqlEqual(change.after.database, expected)
    )
      return project
        ? '请在事务中插入一条借阅。核对编号 90 和书号 3，再看回滚前的表。'
        : '请核对事务内实际更新的书号和库存值，最终查询相同也可能改错了书。';
    if (
      changes[2].event !== (commit ? 'commit' : 'rollback') ||
      state.session.transaction.active ||
      !mysqlEqual(state.session.database, commit ? expected : initial.database)
    )
      return commit ? '请提交这次写入，再查看表格。' : '请用 ROLLBACK 恢复事务起点，再查询。';
  } else if (
    !mysqlEqual(initial, state.session) ||
    trace.steps.some((s) => s.changes.some((c) => c.component === 'session'))
  )
    return '查询练习只读取这两张表，不能写入。';
  if (!features.includes('order')) return '结果需要按书号排序，请对照排序步骤。';
  if (step.unit === 0 && step.level >= 4 && !features.includes('filter'))
    return '请在表中实际筛选库存。';
  if (step.unit === 1 || step.unit === 3) {
    if (!features.includes('left-join')) return '内连接会漏掉没有借阅的书。请保留左表中所有书号。';
    if (!features.includes('group') || !features.includes('aggregate'))
      return '按左表书号分组，聚合每本书的借阅记录。';
  }
}

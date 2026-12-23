import bank from '../../../shared/contracts/kotlin-profiles-1.1.0.json';
import type { Request, Response } from '../engine/kotlin-protocol';
export function testCases(id: string) {
  return bank[id as keyof typeof bank];
}
export const actualInput = (r: Request) =>
  r.operation === 'judge'
    ? testCases(r.profile)[r.reviewCase].input
    : r.operation === 'execute'
      ? r.input
      : '';
const actions: Record<string, string> = {
  output: '输出',
  input: '读取输入',
  assign: '更新变量',
  arithmetic: '运算',
  branch: '分支判断',
  elvis: '用 ?: 选择备用值',
  template: '字符串模板',
  iteration: '循环迭代',
  call: '调用自己写的函数',
  'list-read': '读取列表元素',
  'list-write': '写入列表元素',
};
export function feedback(j: NonNullable<Response['judgement']>, i: number) {
  const g = j.cases[i],
    q = testCases(j.profile)[i];
  if (g.status !== 'completed') return '运行未完成';
  const missing = q.events.filter((k) => !g.events.includes(k)).map((k) => actions[k]);
  return [
    g.stdout === q.stdout ? '输出相符' : '输出不符，期望 ' + JSON.stringify(q.stdout),
    g.inputCursor === q.consumedBytes
      ? '读入位置相符'
      : '应读到第 ' + q.consumedBytes + ' 字节，实际 ' + g.inputCursor + ' 字节',
    missing.length ? '缺少操作 · ' + missing.join('、') : '操作齐全',
  ].join('，');
}

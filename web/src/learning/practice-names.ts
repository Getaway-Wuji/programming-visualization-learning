// Display metadata only. Keep package titles, IDs, exercise order and storage keys intact.
const aliases: Record<string, readonly [string, string]> = {
  'java.practice.object-alias': ['创建对象', '类 引用 对象别名 字段 同一对象'],
  'java.practice.reference-parameter': ['通过值传递参数', '方法 参数 引用 形参 重绑 按值传参'],
  'java.practice.quotient-remainder': ['整数除法 · 商与余数', '取模 取余 整除 算术运算 int'],
  'java.practice.odd-total': ['while 循环 · 奇数求和', '累加 奇数和 奇数 计数'],
  'java.practice.loop-product': ['for 循环 · 连乘积', '阶乘 连乘 乘积'],
  'java.practice.credit-branch': ['条件分支 · 欠缺还是够用', 'if else 判断 负数 学分 余额'],
  'java.practice.array-difference': ['数组下标 · 第二项减第一项', '数组元素 求差 下标 差值'],
  'java.practice.method-gap': ['静态方法 · 两数的非负差', '函数 绝对差 绝对值 static 返回值'],
  'exercise.c6.s3.4.9': ['用 sizeof 查询类型大小', '查询C6虚拟类型大小'],
  'exercise.c6.s6.8': ['用 do while 求和 · 输入为零怎么办', '带零轮守卫的do while求和'],
  'exercise.c6.s10.1.3': [
    '10.1.3 给数组元素赋值 · 有效项加 3',
    '有效项加3 加三 先验证逻辑下标再写回元素',
  ],
  'exercise.c6.s10.1.4': [
    '10.1.4 数组边界 · 有效项加 4',
    '有效项加4 加四 先验证逻辑下标再写回元素',
  ],
};
export function practiceName(id: string, original: string) {
  return aliases[id]?.[0] ?? original;
}
export function practiceMatches(
  id: string,
  label: string,
  title: string,
  number: number,
  query: string,
) {
  const words = [label, id, title, '练习 ' + number, ...(aliases[id] ?? [])]
    .join(' ')
    .toLocaleLowerCase();
  return query
    .toLocaleLowerCase()
    .trim()
    .split(/\s+/)
    .every((term) => words.includes(term));
}
export const sqlOrder = [
  'projection',
  'filter',
  'distinct-limit',
  'group',
  'average',
  'inner-join',
  'left-join',
  'schema',
  'insert',
  'update',
  'delete',
  'transaction',
].map((id) => 'mysql.exercise.' + id);

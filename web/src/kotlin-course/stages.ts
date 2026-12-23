import { origins, tasks } from '../generated/learning-navigation/kotlin-ids';
import type { Stage, KotlinLesson } from './identities';
export const stageMatches = (doc: string, id: string) =>
  Object.hasOwn(tasks, doc) && tasks[doc as keyof typeof tasks] === id;
export function returnLesson(ref: string) {
  return origins[ref as keyof typeof origins];
}
const program = (body: string) => 'fun main() {\n    ' + body.split('\n').join('\n    ') + '\n}\n';
const lines = 'readlnOrNull()?.toIntOrNull() ?: 0';
const starts: Record<string, string> = {
  KT13: program(
    'val s = readlnOrNull()\n// 补全两个分支的输出\nprintln(if (s == null) "待补" else "待补")',
  ),
  KT23: program(
    'val d = ' +
      lines +
      '\nprintln(when {\n    d < 0 -> "过期"\n    d == 0 -> "今天"\n    // 补上临近的条件与输出\n    else -> "稍后"\n})',
  ),
  KT33: program(
    'val b: List<Int> = listOf(\n    ' +
      [lines, lines, lines].join(',\n    ') +
      '\n)\n// 补上读取两端元素的表达式\nprintln(0)',
  ),
  KT43: program(
    'val n = ' +
      lines +
      '\n// 创建三个提醒标记\nfor (i in 0 until n) {\n    // 读取书名和天数，输出提示并更新标记\n}\n// 读三个标记并输出总数',
  ),
  KT44: program(
    'val n = ' +
      lines +
      '\nval flags = mutableListOf(0, 0, 0)\nfor (i in 0 until n) {\n    val tag = readlnOrNull() ?: "?"\n    val d = readlnOrNull()?.toIntOrNull() ?: 0\n    val text = when {\n        d < 0 -> "逾期"\n        d == 0 -> "今日到期"\n        else -> "尚余${d}天"\n    }\n    flags[i] = if (d < 0) 1 else 0\n    println("$tag $text")\n}\nval total = flags[0] + flags[1] + flags[2]\nprintln("提醒$total")',
  ),
};
const inputs: Record<string, string> = {
  KT11: '',
  KT12: '\n',
  KT14: 'Ada',
  KT15: '4\n9\n7',
  KT22: '0',
  KT23: '2',
  KT25: '-2',
  KT33: '8\n5\n2',
  KT42: 'D',
  KT44: '3\n风\n0\n月\n-1\n雨\nx',
  KT45: '',
};
export function stageStart(s: Stage, n: KotlinLesson) {
  const original = s.ref.startsWith('KJ') ? n.practice! : n.demo!;
  return {
    source:
      starts[s.id] ??
      s.source ??
      (s.id === 'KT24'
        ? n.demo!.source.replace('1..n', '1 until n')
        : 'source' in original
          ? original.source
          : original.starter),
    input: inputs[s.id] ?? (s.source ? '' : original.input),
  };
}

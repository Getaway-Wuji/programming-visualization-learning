import type { FixedActivity } from '../conditions/execution';
export function program(body: string) {
  return (
    '#include <stdio.h>\nint main(void) {\n' +
    body
      .split('\n')
      .map((line) => '    ' + line)
      .join('\n') +
    '\n    return 0;\n}'
  );
}

type Bounds = readonly [number, number];
export type Practice = NonNullable<FixedActivity['practice']> & {
  label: string;
  bounds: readonly Bounds[];
  observeEmpty?: boolean;
  ordered?: boolean;
  counted?: boolean;
};

export function validate(practice: Practice, value: string) {
  if (/[^\t +\d-]/.test(value)) return '格式有误。请用半角整数，多个数之间留空格。';
  const parts = value.trim() ? value.trim().split(/[ \t]+/) : [];
  if (!parts.length)
    return practice.observeEmpty ? null : '还没有输入。请先填入' + practice.label + '。';
  if (parts.some((s) => !/^[-+]?[0-9]+$/.test(s)))
    return '格式有误。请用半角整数，多个数之间留空格。';
  if (practice.counted) {
    const count = Number(parts[0]);
    if (count < 1 || count > 4)
      return '有效数量 n 只允许 1～4。空数据没有首项，超过 4 个数也放不下。';
    if (parts.length !== count + 1)
      return (
        'n 为 ' +
        count +
        '，后面应恰好有 ' +
        count +
        ' 个数，实际有 ' +
        (parts.length - 1) +
        ' 个。'
      );
  }
  if (!practice.counted && parts.length !== practice.bounds.length)
    return (
      '需要 ' + practice.bounds.length + ' 个整数，已填 ' + parts.length + ' 个。请按顺序输入。'
    );
  for (const [i, part] of parts.entries()) {
    const [low, high] = practice.bounds[practice.counted && i > 0 ? 1 : i];
    if (Number(part) < low || Number(part) > high)
      return '第 ' + (i + 1) + ' 个数超出题目范围（' + low + '～' + high + '）。请换一个再试。';
  }
  if (practice.ordered && Number(parts[0]) > Number(parts[1]))
    return '左端不能大于右端，请检查输入顺序。';
  return null;
}

export function remedy(code: string | null) {
  switch (code) {
    case 'E_DANGLING_POINTER':
      return '指向的对象已经失效。不能再通过这个地址读写。退回作用域结束前，检查对象的生命周期。';
    case 'E_STACK_LIMIT':
      return '调用层数已达上限。没有得到最终结果。检查递归前是否处理了基例，每次调用是否更接近它。';
    case 'E_POINTER_BOUNDS':
      return '访问位置超出了对象范围。数组从下标 0 开始，长度为 3 时只能用 0、1、2。回到停止前，检查下标和有效数量。';
    case 'E_STEP_LIMIT':
      return '达到步数上限。只保留停止前的步骤。对照相邻两次判断，检查控制变量是否在变化，再修正更新语句。';
    case 'E_CHAR_DOMAIN':
      return '本课的字符和输出字符串只支持 ASCII。检查报错处的标点，例如把全角等号换成半角 =。';
    case 'E_TYPE_INVALID':
      return '核对报错处需要的类型。若在用 scanf 读整数，检查有没有传入整数变量的地址。';
    case 'E_UNINITIALIZED':
      return '读取了还没有值的变量或元素。回看第一次使用前，有没有成功读入或赋值？';
    case 'E_DIV_ZERO':
      return '除数不能为 0。找到 / 或 % 右边的值，改为正数再试。';
    default:
      return null;
  }
}

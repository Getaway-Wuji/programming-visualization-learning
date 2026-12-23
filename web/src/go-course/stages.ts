import type { Stage } from './identities';

const program = (body: string, extra = '') =>
  'package main\nimport "fmt"\n\nfunc main() {\n    ' + body + '\n}\n' + extra;
const empty = program('// 在这里读取数据，完成计算并输出');
const readings = `var a int
    fmt.Scan(&a)
    var b int
    fmt.Scan(&b)
    var c int
    fmt.Scan(&c)
    var t int
    fmt.Scan(&t)
    xs := [3]int{a, b, c}
    `;
const count = program(
  readings +
    `n := 0
    for _, v := range xs {
        if v < t {
            n++
        }
    }
    fmt.Println(n)`,
);
const project = program(
  readings + 'm, n := stats(xs, t)\n    fmt.Println(len(xs), m, n)',
  `
func stats(xs [3]int, t int) (int, int) {
    m, n := xs[0], 0
    for _, v := range xs {
        if v < m {
            m = v
        }
        if v < t {
            n++
        }
    }
    return m, n
}
`,
);
const prompts: Record<string, [string | undefined, string]> = {
  'stage.0.1': [
    program('var n int\n    fmt.Scan(&n)\n    lap := 9\n    lap = n\n    fmt.Println(lap)'),
    '9',
  ],
  'stage.0.2': [
    program('var n int\n    fmt.Scan(&n)\n    // 补上更新语句\n    fmt.Println(n)'),
    '41',
  ],
  'stage.0.4': [empty, '121'],
  'stage.1.0': [count, '59 60 61 60'],
  'stage.1.2': [undefined, '9 15 12 14'],
  'stage.1.3': [count.replace('v < t', 'v <= t'), '60 60 60 60'],
  'stage.1.4': [empty, '2 3 6 3'],
  'stage.2.2': [
    program(
      'var i int\n    fmt.Scan(&i)\n    a := [4]int{4, 7, 8, 9}\n    // 取出切片 b，再输出长度和容量\n    fmt.Println(len(b), cap(b))',
    ),
    '1',
  ],
  'stage.2.4': [empty, '3 8 9 7'],
  'stage.3.0': [project, '59 60 61 60'],
  'stage.3.1': [project, '59 60 61 60'],
  'stage.3.2': [undefined, '60 60 60 60'],
  'stage.3.4': [empty, '59 60 61 60'],
};
export function stageStart(s: Stage) {
  const prompt = prompts[s.id];
  return {
    source: s.starter ?? s.scaffold ?? prompt?.[0] ?? s.probe?.source ?? empty,
    input: prompt?.[1] ?? s.probe?.input ?? '',
  };
}

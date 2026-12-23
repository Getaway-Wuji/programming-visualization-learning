import { memo } from 'react';
import { Icon } from '../components/Icon';
import type { LearningLanguage } from '../learning/languages';

type Example = {
  topic: string;
  intro: string;
  file: string;
  lines: readonly string[];
  diagram: 'sum' | 'swap' | 'slice' | 'nullable' | 'query';
};

// These are short, static illustrations. Only the linked lessons execute programs.
export const homeExamples: Record<LearningLanguage, Example> = {
  c: {
    topic: '变量与内存',
    intro: '第一次写程序？改两个数字，让 C 算出早餐和午餐一共花了多少钱。',
    file: 'sum.c',
    lines: ['int left = 6;', 'int right = 9;', 'int total = left + right;'],
    diagram: 'sum',
  },
  python: {
    topic: '数据处理',
    intro: '列表里的数字怎样排好队？从比较和交换相邻的两个数开始。',
    file: 'bubble_sort.py',
    lines: ['a = [3, 1, 2]', 'if a[0] > a[1]:', '    a[0], a[1] = a[1], a[0]'],
    diagram: 'swap',
  },
  java: {
    topic: '对象与集合',
    intro: '交换数组里的两个数时，为什么要先把第一个数存起来？',
    file: 'BubbleSort.java',
    lines: ['int[] a = {3, 1, 2};', 'int first = a[0];', 'a[0] = a[1]; a[1] = first;'],
    diagram: 'swap',
  },
  cpp: {
    topic: '数据结构',
    intro: '读一段排序代码，看看满足什么条件时，前两个数才会交换位置。',
    file: 'bubble-sort.cpp',
    lines: ['int a[] = {3, 1, 2};', 'if (a[0] > a[1])', '    std::swap(a[0], a[1]);'],
    diagram: 'swap',
  },
  rust: {
    topic: '所有权与借用',
    intro: '从一个可变数组开始，看看 swap 怎样交换两个位置上的值。',
    file: 'bubble_sort.rs',
    lines: ['let mut a = [3, 1, 2];', 'let i = 0;', 'a.swap(i, i + 1);'],
    diagram: 'swap',
  },
  kotlin: {
    topic: '空值判断',
    intro: '输入已经结束时，还能读取字符串的长度吗？看看代码怎样处理空值。',
    file: 'books.kt',
    lines: ['val s = readlnOrNull()', 'val n = s?.length ?: -1', 'println(n)'],
    diagram: 'nullable',
  },
  go: {
    topic: '数组与切片',
    intro: '切片和原数组共用一段存储。改写切片的第一个元素，原数组会怎样变化？',
    file: 'laps.go',
    lines: ['a := [2]int{3, 8}', 'view := a[:]', 'view[0] = 7'],
    diagram: 'slice',
  },
  csharp: {
    topic: '数组与方法',
    intro: '跟着数组下标读代码，找出交换过程中暂时保留原值的变量。',
    file: 'Swap.cs',
    lines: ['int[] a = {3, 1, 2};', 'int t = a[0]; a[0] = a[1];', 'a[1] = t;'],
    diagram: 'swap',
  },
  mysql: {
    topic: '查询与事务',
    intro: '从成绩表里选出姓名和分数。按分数从高到低排列，空值会出现在哪里？',
    file: 'students.sql',
    lines: ['SELECT name, score', 'FROM students', 'ORDER BY score DESC;'],
    diagram: 'query',
  },
};

const studentScores = [
  ['林安', 88],
  ['陈禾', 72],
  ['苏宁', 59],
  ['周岚', 'NULL'],
] as const;

function Diagram({ kind }: { kind: Example['diagram'] }) {
  if (kind === 'query') {
    return (
      <table className="home-trace-result" aria-label="查询结果">
        <thead>
          <tr>
            <th scope="col">name</th>
            <th scope="col">score</th>
          </tr>
        </thead>
        <tbody>
          {studentScores.map(([name, score]) => (
            <tr key={name}>
              <td>{name}</td>
              <td>{score}</td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  }
  if (kind === 'sum') {
    return (
      <div className="home-trace-flow">
        <div>
          早餐<span>left</span>
          <strong>6 元</strong>
        </div>
        <span>+</span>
        <div>
          午餐<span>right</span>
          <strong>9 元</strong>
        </div>
        <Icon name="arrow" />
        <div>
          总计<span>total</span>
          <strong>？</strong>
        </div>
      </div>
    );
  }
  if (kind === 'nullable') {
    return (
      <div className="home-trace-flow">
        <div>
          输入结束<strong>s = null</strong>
        </div>
        <Icon name="arrow" />
        <div>
          输出<strong>-1</strong>
        </div>
      </div>
    );
  }
  const slice = kind === 'slice';
  return (
    <div className="home-trace-flow">
      <div>
        {slice ? '写入前的数组 a' : '交换前'}
        <strong>{slice ? '[3, 8]' : '[3, 1, 2]'}</strong>
      </div>
      <Icon name="arrow" />
      <div>
        {slice ? '写入后的数组 a' : '交换后'}
        <strong>{slice ? '[7, 8]' : '[1, 3, 2]'}</strong>
      </div>
    </div>
  );
}

export const HomeExample = memo(function HomeExample({ language }: { language: LearningLanguage }) {
  const { file, lines, diagram } = homeExamples[language];
  return (
    <figure className="home-trace">
      <figcaption>
        <Icon name="code" />
        <span>{file}</span>
        <span>代码示意</span>
      </figcaption>
      <ol className="home-trace-source">
        {lines.map((line, index) => (
          <li key={line}>
            <span aria-hidden="true">{index + 1}</span>
            <code>
              {line
                .split(/(\b(?:int|if|let|mut|val|SELECT|FROM|ORDER BY|DESC|\d+)\b)/)
                .map((part, i) =>
                  i % 2 ? (
                    <span key={i} className={/^\d/.test(part) ? 'literal' : undefined}>
                      {part}
                    </span>
                  ) : (
                    part
                  ),
                )}
            </code>
          </li>
        ))}
      </ol>
      <Diagram kind={diagram} />
    </figure>
  );
});

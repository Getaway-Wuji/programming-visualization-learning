export const lessonId = 'lesson.c6.s7.1';
export const contentVersion = '2.0.0';

function example(variable: string, condition: string) {
  return `#include <stdio.h>
int main(void) {
    int ${variable};
    scanf("%d", &${variable});
    if (${condition}) {
        printf("1\\n");
    } else {
        printf("0\\n");
    }
    return 0;
}`;
}
export const cashExample = `#include <stdio.h>
int main(void) {
    int price;
    scanf("%d", &price);
    if (price >= 100) {
        price -= 10;
    }
    printf("%d\\n", price);
    return 0;
}`;

export interface Activity {
  title: string;
  prompt: string;
  unit: string;
  maximum: number;
  start: string;
  input: string;
  tests: readonly (readonly [number, number])[];
  hints: readonly string[];
}

const activities = {
  score: {
    title: '60 分算及格吗？',
    prompt: '先试跑 59 和 61 分。再把 >= 改成 >，点“对照三次运行”。哪一次的结果变了？',
    unit: '分',
    maximum: 100,
    start: example('score', 'score >= 60'),
    input: '60',
    tests: [
      [59, 0],
      [60, 1],
      [61, 1],
    ],
    hints: [],
  },
  gap: {
    title: '补全 70 分达标线',
    prompt: '70 分及以上达标，输出 1，否则输出 0。用一个比较符替换代码里的 __，再提交检查。',
    unit: '分',
    maximum: 100,
    start: example('score', 'score __ 70'),
    input: '70',
    tests: [
      [69, 0],
      [70, 1],
      [71, 1],
      [0, 0],
      [100, 1],
    ],
    hints: [
      '正好 70 分的人应该达标吗？',
      '对比 69 和 70。看 score 读到 70 时，程序走向哪一行。',
      '例如，身高至少 120 厘米可以乘坐。可以写成 height >= 120。',
    ],
  },
  age: {
    title: '找出被多收票的孩子',
    prompt:
      '6 岁及以下免费。免费输出 1，其他情况输出 0。先提交这份错稿，找出错在哪个年龄，再修好它。',
    unit: '岁',
    maximum: 120,
    start: example('age', 'age < 6'),
    input: '6',
    tests: [
      [5, 1],
      [6, 1],
      [7, 0],
      [0, 1],
      [120, 0],
    ],
    hints: [
      '6 岁生日当天还能免费吗？',
      '试跑 5、6、7。在判断前停下，看看哪一个年龄走向了错误的输出。',
      '限重 20 千克且包含上限，可以写成 weight <= 20。',
    ],
  },
  cash: {
    title: '收银台 · 满额减免',
    prompt:
      '一笔订单满 100 元就减 10 元，只减一次。读入一个 0 到 1000 的整数，输出实付的整数元数，不加单位。main 返回 0。',
    unit: '元',
    maximum: 1000,
    start: '',
    input: '100',
    tests: [
      [0, 0],
      [99, 99],
      [100, 90],
      [101, 91],
      [137, 127],
      [208, 198],
      [1000, 990],
      [102, 92],
      [237, 227],
      [413, 403],
      [680, 670],
    ],
    hints: [
      '顾客恰好买了 100 元，能享受减免吗？',
      '分别试跑 99、100、101，回到判断前，核对每笔订单是否符合条件。',
      '例如，图书馆满 5 本就登记。books >= 5 把刚好 5 本也算进去了。',
    ],
  },
} as const satisfies Record<string, Activity>;

export type Task = keyof typeof activities;
export function isTask(id: string): id is Task {
  return Object.hasOwn(activities, id);
}
export function activity(id: Task): Activity {
  if (!isTask(id)) throw Error('E_ACTIVITY');
  return activities[id];
}

// Keep the fixed examples in order. Each band supplies a further input/expected
// pair, including the last failed sample on a retry. Only C6 supplies actuals.
const cashBands = [
  [1, 98, 0],
  [103, 199, 10],
  [200, 499, 10],
  [500, 999, 10],
].map(([first, last, reduction]) => {
  const orders: [number, number][] = [];
  for (let amount = first; amount <= last; amount++) {
    if (!activities.cash.tests.some(([fixed]) => fixed === amount))
      orders.push([amount, amount - reduction]);
  }
  return orders;
});

export function submissionTests(task: Task, retryAmount?: number): Activity['tests'] {
  const fixed = activity(task).tests;
  if (task !== 'cash') return fixed;
  const samples = cashBands.map(
    (band) =>
      band.find(([amount]) => amount === retryAmount) ??
      band[Math.floor(Math.random() * band.length)],
  );
  return [...fixed, ...samples];
}

export function documentId(id: Task) {
  return 'c.hands-on.C05.' + id + '.v1';
}
export function validInput(id: Task, input: string) {
  return /^[0-9]{1,4}$/.test(input) && Number(input) <= activity(id).maximum;
}

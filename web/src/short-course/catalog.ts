export const stages = ['预测', '修改', '补全', '修错', '独立'];
export const shortRoutes = {
  rust: {
    name: 'Rust',
    units: ['整数与数组复制', '标签移动与克隆', '调用期间的借用'],
    project: '借阅标签交接',
    variant: 1,
    topics: [
      ['rust.book.root03.02.02.exercise'],
      ['rust.book.root04.01.04.exercise', 'rust.book.root04.01.05.exercise'],
      ['rust.book.root04.02.01.exercise'],
    ],
  },
  mysql: {
    name: 'MySQL',
    units: ['投影与筛选', '连接与计数', '写入与事务'],
    project: '图书室查询与回滚',
    variant: 2,
    topics: [
      ['mysql.exercise.projection', 'mysql.exercise.filter', 'mysql.exercise.distinct-limit'],
      [
        'mysql.exercise.inner-join',
        'mysql.exercise.left-join',
        'mysql.exercise.group',
        'mysql.exercise.average',
      ],
      [
        'mysql.exercise.transaction',
        'mysql.exercise.schema',
        'mysql.exercise.insert',
        'mysql.exercise.update',
        'mysql.exercise.delete',
      ],
    ],
  },
  cpp: {
    name: 'C++',
    units: ['标准流与条件', '固定数组扫描', '值与引用参数'],
    project: '比赛成绩统计',
    variant: 1,
    topics: [
      ['cpp.book.2-5-2.exercise', 'cpp.book.4-2-3.exercise'],
      ['cpp.book.7-1-3.exercise'],
      ['cpp.book.7-7-1.exercise'],
    ],
  },
  java: {
    name: 'Java',
    units: ['条件与学分', '循环与计数', '对象与参数'],
    project: '学分提醒器',
    variant: 0,
    topics: [
      [
        'java.practice.credit-branch',
        'java.practice.quotient-remainder',
        'java.practice.method-gap',
      ],
      ['java.practice.odd-total', 'java.practice.loop-product', 'java.practice.array-difference'],
      ['java.practice.object-alias', 'java.practice.reference-parameter'],
    ],
  },
  python: {
    name: 'Python',
    units: ['整行输入与拼接', '库存与预留', '别名与切片'],
    project: '图书角借阅判定',
    topics: [
      ['py3.practice.greeting'],
      ['py3.practice.nested-if'],
      ['py3.practice.list-alias', 'py3.practice.slice-copy'],
    ],
    variant: 1,
  },
};
export type Language = keyof typeof shortRoutes;
export function routeSteps(language: Language) {
  const { units, project } = shortRoutes[language];
  return [
    ...units.flatMap((name, unit) =>
      stages.map((stage, index) => ({
        unit,
        level: index + 1,
        slug: unit + 1 + '-' + (index + 1),
        title: name + ' · ' + stage,
      })),
    ),
    { unit: 3, level: 0, slug: 'project', title: '作品 · ' + project },
  ].map((step) => ({
    ...step,
    language,
    id: language + '.studio.' + step.slug + '.v1',
    path: '/' + language + '/steps/' + step.slug,
  }));
}
export type Step = ReturnType<typeof routeSteps>[number];
const routes = Object.keys(shortRoutes).flatMap((key) => routeSteps(key as Language));
export function studioStep(language: string, id: string) {
  return routes.find((step) => step.language === language && step.id === id);
}
export function lessonLink(language: Language, id: string) {
  const unit = shortRoutes[language].topics.findIndex((topics) => topics.includes(id));
  if (unit === -1) return;
  return routeSteps(language)[id === 'py3.practice.greeting' ? 5 : unit * 5];
}
export interface Experiment {
  input: string;
  prediction: string;
  help: number;
  result: 'none' | 'passed' | 'failed' | 'changed';
  failedCase: number;
}
export interface Draft {
  source: string;
  revision: number;
  documentId: string;
  experiment?: Experiment;
}
export function summary(step: Step, exp?: Experiment) {
  if (!exp) return '待尝试';
  const label =
    exp.result === 'passed'
      ? step.level === 1
        ? '已对照执行'
        : exp.help
          ? '求助后通过'
          : step.level === 5 || !step.level
            ? '独立核查通过'
            : '通过核查'
      : exp.result === 'failed'
        ? step.level === 1
          ? '执行出错'
          : '未通过'
        : exp.result === 'changed'
          ? '改稿待复验'
          : '未核查';
  return label + (exp.help && !(exp.result === 'passed' && step.level !== 1) ? ' · 已求助' : '');
}

import { functions } from './functions';
import { pointers } from './pointers';
import { seconds, arrays } from './sequences';
import { counting, extensions } from './counting';
import { arithmetic, reading } from './numbers';
import type { Practice } from './practice';
export { program } from './practice';
import { program } from './practice';
export const topics = {
  C01: ['输出与换行', '2.1'],
  C02: ['变量与值复制', '3.2'],
  C03: ['读入一个整数', '4.4.5'],
  C04: ['整数运算', '5.3.2'],
  C05: ['条件判断 · 新情境', '7.1'],
  C06: ['for 循环', '6.5.1'],
  C07: ['while 倒计时', '6.2.2'],
  C08: ['数组与下标', '10.1.1'],
  C09: ['函数与返回', '9.1.3'],
  C10: ['指针与写回', '9.7.1'],
};
export type Unit = keyof typeof topics;
export const isUnit = (unit?: string): unit is Unit => !!unit && Object.hasOwn(topics, unit);
export const steps = ['预测', '修改', '补全', '修错', '独立题'];
export const path = (unit: Unit, stage = '1') => '/c6/basics/' + unit + '/' + stage;
export const draftId = (unit: Unit, stage: string) => 'c.hands-on.' + unit + '.' + stage + '.v1';
export interface Activity {
  practice?: Practice;
  explain?: string;
  title: string;
  goal: string;
  start: string;
  expected: string;
  focus?: string;
  choices?: string[];
  question: string;
  hints: [string, string, string];
  answer?: string;
}
const sign = (a: string, b: string) => program('printf("' + a + '\\n");\nprintf("' + b + '\\n");');
export const copy = (initial: number, literal = false) =>
  program(
    'int a = ' +
      initial +
      ';\nint b = ' +
      (literal ? '10' : 'a') +
      ';\na = 20;\nprintf("%d %d\\n", a, b);',
  );
export const lessons: Record<Unit, Readonly<Record<string, Activity>>> = {
  C03: reading,
  C04: arithmetic,
  C05: extensions,
  C06: counting,
  C07: seconds,
  C08: arrays,
  C09: functions,
  C10: pointers,
  C01: {
    '1': {
      title: '两次打印，屏幕上有几行？',
      goal: 'printf 把双引号里的内容送到屏幕上。先看两次打印，猜 A 和 B 会不会分开。',
      start: program('printf("A");\nprintf("B\\n");'),
      expected: 'AB',
      choices: ['一行', '两行'],
      question:
        '第一次输出后光标还在 A 旁边。把两个调用排在同一行试试，再在 A 后加上 \\n。哪次改变了屏幕？',
      hints: [
        '写在两行的代码一定会打印两行吗？',
        '依次点两次输出，找出换行出现在哪一步。',
        'printf("Hi\\n"); 会在 Hi 后另起一行。',
      ],
    },
    '2': {
      title: '欢迎牌换成社团名',
      goal: '先运行原稿。只把 Welcome 换成 Chess，第二行 Meet here 要留在原处。',
      start: sign('Welcome', 'Meet here'),
      expected: 'Chess\nMeet here',
      focus: 'Welcome',
      question: '第二行的位置变了吗？换行要写在字符串里。',
      hints: [
        '要改哪一个词？',
        '看第一对双引号，保留词后的 \\n。',
        '从 Art 换成 Music，只动字母。',
      ],
    },
    line: {
      title: '自己写一行',
      goal: '从空白写一个完整的 C 程序，只显示 Hello。',
      start: '',
      expected: 'Hello',
      question: '你能把 Hello 换成自己的社团名吗？',
      hints: [
        '之前哪一行负责输出？',
        '在 main 的花括号里写打印语句，再返回 0。',
        '可以回到上一格，展开完整程序看看外层结构。',
      ],
      answer: program('printf("Hello\\n");'),
    },
    '3': {
      title: '补上报到地点',
      goal: '第一行 Gate A 已经写好。在空缺处补一次打印，第二行显示 Desk 2，中间留一个空格。',
      start: program('printf("Gate A\\n");\n/* 在这里补第二行 */'),
      focus: '/* 在这里补第二行 */',
      expected: 'Gate A\nDesk 2',
      question: '如果第一句已经换行，第二句还需要先换行吗？',
      hints: [
        '哪一段文字还没有出现？',
        '只看第一次输出结束的位置。',
        'printf("Bus 1\\n"); 可以在一行里保留空格。',
      ],
    },
    '4': {
      title: '为什么北门的牌子粘在一起？',
      goal: '先跑错稿，在 North 和 Gate 之间找出缺少的换行。修好后再跑一次。',
      start: program('printf("North");\nprintf("Gate\\n");'),
      focus: 'North',
      expected: 'North\nGate',
      question: '如果只把源代码多空一行，打印的文字会分开吗？',
      hints: [
        '两个词应该在哪里断开？',
        '回到第一次输出，看末尾有没有换行。',
        'printf("West\\n"); 会让下一段从新行开始。',
      ],
    },
    '5': {
      title: '写一块迎新指示牌',
      goal: '空白起稿。第一行显示 Welcome，第二行显示 Room 2。保留大小写和词间空格，不要多空一行。打印次数不限。',
      start: '',
      expected: 'Welcome\nRoom 2',
      question: '哪一处让房间号到了下一行？试试用不同次数打印出同一块牌。',
      hints: [
        '两个词组的边界在哪里？',
        '检查 Welcome 后面出现的是空格还是换行。',
        '另一张牌可以用 printf("Hall\\nEast\\n");。',
      ],
      answer: sign('Welcome', 'Room 2'),
    },
    change: {
      title: '两次打印，合成一行',
      goal: '用两次非空输出写出一行 A / B。斜线两边各有一个空格。',
      start: '',
      expected: 'A / B',
      question: '两次追加各写了什么？为什么屏幕仍只有一行？',
      hints: [
        '哪一次不能换行？',
        '回到第一次输出，核对斜线旁的空格。',
        '把 Red 和 Blue 分两次输出，第一次末尾只放一个空格。',
      ],
    },
  },
  C02: {
    '1': {
      title: '改了 a，b 也会变吗？',
      goal: 'int a = 10 创建一个整数变量并给它初值。接着 b = a 取出当时的值。把 a 改成 20 后，猜猜 b 是多少。',
      start: copy(10),
      expected: '20 10',
      choices: ['10', '20'],
      question:
        '点 a ← 20，再退一步。b 的值在哪一步写入？换成固定的 10，再把 a 的初值改为 14 比一比。',
      hints: [
        '赋值发生时 a 是多少？',
        '前后两次写入 a，中间那一步写的是谁？',
        '抄下今天的页码，翻页不会自动改掉纸上的数字。',
      ],
    },
    '2': {
      title: '多学一天，保留昨天的天数',
      goal: '先跑 3 天的原稿，再把起始日数改为 5。第一列是多学一天后的天数，第二列是原来的天数。',
      start: program(
        'int days = 3;\nint before = days;\ndays = days + 1;\nprintf("%d %d\\n", days, before);',
      ),
      focus: '3',
      expected: '6 5',
      question: '赋值先算右边，再写回左边。哪一列仍保留修改前的数？',
      hints: [
        '开始时记的是几天？',
        '对照 before 的写入与 days 的第二次写入。',
        '今天读第 7 页，明天读第 8 页，书签上的 7 不会变。',
      ],
    },
    '3': {
      title: '把改号前的值留给 y',
      goal: 'x 从 7 改成 9。在空缺处把原值存到 y，再打印 y。',
      start: program('int x = 7;\nint y;\n/* 在这里保存 */\nx = 9;\nprintf("%d\\n", y);'),
      focus: '/* 在这里保存 */',
      expected: '7',
      question: '如果把保存挪到改号之后，y 会拿到哪一个数？',
      hints: [
        '保存时 x 应该是多少？',
        '检查写入 y 和改写 x 的先后。',
        '把原先的页码存进 mark，可以写 mark = page;。',
      ],
    },
    '4': {
      title: '编号为什么读不出来？',
      goal: '先运行，找到第一次读取还没有值的编号。给它初值 12，再运行。',
      start: program('int number;\nprintf("%d\\n", number);'),
      focus: 'int number;',
      expected: '12',
      question: '哪一步给了 number 第一个有效值？没有初始化的局部变量不能当成 0。',
      hints: [
        '打印之前谁给过它一个值？',
        '找第一次读取，向前检查有没有写入。',
        'int page = 2; 在声明时就记下了 2。',
      ],
    },
    '5': {
      title: '换号凭条',
      goal: '从空白写程序。原编号是 3，先留副本，再把原编号改成 8。用这两个变量按旧、新顺序打印一行，中间一个空格。',
      start: '',
      expected: '3 8',
      question: '哪个对象保留旧值？保存第一稿，再用另一组编号复核。',
      hints: [
        '改号后还需要用什么？',
        '在回放中找出保留旧号和改号两次写入。',
        '给页码留底可以先存 int mark = page;，再翻页。',
      ],
      answer: program('int id = 3;\nint old = id;\nid = 8;\nprintf("%d %d\\n", old, id);'),
    },
    repeat: {
      title: '再换一次编号',
      goal: '保留原方法，只把起始编号和新编号换成 41 和 6。仍按旧、新顺序打印。两稿分别保存。',
      start: '',
      expected: '41 6',
      question: '如果第一稿把旧号直接写成了 3，这次会打印什么？',
      hints: [
        '旧编号从哪里来？',
        '先改起始值，看副本跟不跟着变。',
        '存页码时从 page 取值，避免每次都写同一个页数。',
      ],
    },
    stock: {
      title: '库存快照 · 从空白开始',
      goal: '先保存 12 件的原库存，再取走 3 件。先打印现存量，再打印原库存，中间一个空格。',
      start: '',
      expected: '9 12',
      question: '先减再保存会让哪一列出错？',
      hints: ['哪个值之后还会用到？', '找到改库存之前的保存动作。', '给页码留底后再翻页。'],
    },
    change: {
      title: '库存快照 · 引导练习',
      goal: '先保存库存 12，再取走 3 件。按当前、原库存的顺序打印。减法已给出，补上保存那一步。',
      start: program(
        'int stock = 12;\nint saved;\n/* 留下原库存 */\nstock = stock - 3;\nprintf("%d %d\\n", stock, saved);',
      ),
      focus: '/* 留下原库存 */',
      expected: '9 12',
      question:
        '把初始库存改为 18，看看哪一次保存会让两列都变成 15。学完算术后，再从空白独立试一次。',
      hints: ['取走之前有几件？', '核对保存与减法的顺序。', '先记下车上人数，再让乘客下车。'],
    },
  },
};

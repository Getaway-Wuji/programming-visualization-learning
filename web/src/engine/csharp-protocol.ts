import { csharpExercise } from '../csharp-course/records';
export async function digest(bytes: BufferSource) {
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), (v) => v.toString(16).padStart(2, '0')).join('');
}
export function decode(raw: string) {
  const parsed = JSON.parse(raw, (key, v) => {
    if (
      ['__proto__', 'prototype', 'constructor'].includes(key) ||
      (typeof v === 'number' && !Number.isSafeInteger(v)) ||
      (typeof v === 'string' && /[\uD800-\uDFFF]/u.test(v))
    )
      throw Error('E_REQUEST');
    return v;
  });
  if (JSON.stringify(parsed) !== raw) throw Error('E_REQUEST');
  return parsed;
}
export type Common = {
  language: 'csharp';
  edition: '9';
  version: '1.0.0';
  source: string;
  runId: string;
  sourceRevision: string;
};
export type CsharpRequest = Common &
  (
    | { operation: 'execute'; input: string }
    | { operation: 'judge'; profile: string; reviewCase: number }
    | { operation: 'analyze' }
  );
export type Range = { start: number; end: number };
export type CsharpDiagnostic = {
  phase: 'static' | 'run' | 'limit';
  code: string;
  detail: string;
  byteRange: Range;
};
export type CsharpNode = { id: number; kind: string; parentId: number | null; byteRange: Range };
export type CsharpBlockMap = {
  entry: 'top' | 'Main';
  mappable: boolean;
  reason: string | null;
  nodes: { blockId: string; nodeId: number; byteRange: Range }[];
};
type Status = 'completed' | 'error' | 'limited';
export type State = {
  frames: Record<
    number,
    { method: number; returnNode: number; caller: number | null; scopes: number[] }
  >;
  slots: Record<
    number,
    Cell & { frame: number; scope: number; name: string; declaration: number; assigned: boolean }
  >;
  temps: Record<number, Cell & { node: number }>;
  arrays: Record<number, number[]>;
  inputOffset: number;
  output: string;
  control: [number, string];
  allocator: Record<string, number>;
};
type Cell = { type: string; value: number | string | boolean | null; origin: string };
export type Step = {
  seq: number;
  nodeId: number;
  event: string;
  info: unknown;
  changes: [string, unknown, unknown][];
};
type Outcome = { status: Status; diagnostic: CsharpDiagnostic | null };
type Evidence = [string, number, number][];
type Case = Outcome & {
  index: number;
  stdout: string;
  passed: boolean;
  reason: string;
  features: Evidence;
};
export type CsharpResponse = Pick<Common, 'language' | 'version' | 'edition'> &
  Outcome & {
    operation: CsharpRequest['operation'];
    identity: Pick<Common, 'runId' | 'sourceRevision'>;
    buildId: string;
    nodeMap: CsharpNode[];
    edit: CsharpBlockMap | null;
    judgement: null | {
      profile: string;
      reviewCase: number;
      complete: boolean;
      passed: boolean;
      cases: Case[];
    };
    replay: null | {
      terminal: Outcome & { cursor: number };
      features: Evidence;
      trace: {
        initialState: State;
        checkpoints: Record<number, State>;
        steps: Step[];
        completeness: 'prefix' | 'complete';
      };
    };
    usage: Record<string, number>;
  };
export type Bank = {
  version: '1.1.0';
  profiles: Record<
    string,
    { require: string; cases: { input: string; stdout: string; index: number; shown: boolean }[] }
  >;
};
export function assert(ok: unknown, code = 'E_PROTOCOL'): asserts ok {
  if (!ok) throw Error(code);
}
export function keys(o: object, k: string) {
  assert(
    o &&
      typeof o === 'object' &&
      !Array.isArray(o) &&
      Object.keys(o).sort().join(' ') === k.split(' ').sort().join(' '),
  );
}
export const utf8 = (s: string) => new TextEncoder().encode(s);
export const equal = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);
export function csharpPositions(source: string) {
  const positions = new Map<number, { line: number; column: number; offset: number }>();
  let line = 1,
    column = 1,
    offset = 0,
    byte = 0,
    cr = false;
  for (const ch of source) {
    positions.set(byte, { line, column, offset });
    offset += ch.length;
    byte += ch.length === 2 ? 4 : ch.charCodeAt(0) < 128 ? 1 : ch.charCodeAt(0) < 2048 ? 2 : 3;
    if (ch === '\r' || ch === '\n') {
      if (ch !== '\n' || !cr) line++;
      column = 1;
    } else column += ch.length;
    cr = ch === '\r';
  }
  return positions.set(byte, { line, column, offset });
}
export function validateRequest(req: CsharpRequest) {
  assert(req.version === '1.0.0' && req.edition === '9' && req.language === 'csharp', 'E_VERSION');
  const op = req.operation;
  assert(['analyze', 'execute', 'judge'].includes(op));
  keys(
    req,
    'language edition version runId sourceRevision source operation' +
      (op === 'judge' ? ' profile reviewCase' : op === 'execute' ? ' input' : ''),
  );
  assert(
    typeof req.source === 'string' &&
      typeof req.sourceRevision === 'string' &&
      /^[ -~]{1,96}$/.test(req.sourceRevision) &&
      typeof req.runId === 'string' &&
      /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(req.runId),
  );
  if (op === 'execute') assert(typeof req.input === 'string');
  if (op === 'judge')
    assert(
      typeof req.profile === 'string' &&
        Number.isInteger(req.reviewCase) &&
        req.reviewCase >= 0 &&
        req.reviewCase < (csharpExercise(req.profile)?.groups ?? 0),
    );
  const raw = JSON.stringify(req);
  assert(utf8(raw).length <= 65536, 'E_REQUEST_LIMIT');
  decode(raw);
  return raw;
}
export function csharpJudgeInput(bank: Bank, profile: string, i: number) {
  return bank.profiles[profile].cases[i].input;
}
export function validateResponse(
  req: CsharpRequest,
  r: CsharpResponse,
  bytes: number,
  buildId: string,
  bank: Bank,
) {
  keys(
    r,
    'version edition language operation buildId identity status diagnostic nodeMap edit judgement replay usage',
  );
  keys(r.identity, 'runId sourceRevision');
  assert(
    r.version === req.version &&
      r.language === req.language &&
      r.edition === req.edition &&
      r.operation === req.operation &&
      r.identity.runId === req.runId &&
      r.identity.sourceRevision === req.sourceRevision &&
      r.buildId === buildId,
  );
  const u = r.usage;
  keys(u, 'fuel steps peakFrames peakLiveBytes objects outputBytes traceBytes resultBytes');
  assert(
    Object.values(u).every((v) => Number.isSafeInteger(v) && v >= 0) &&
      bytes === u.resultBytes &&
      bytes <= 16777216 &&
      u.steps <= 20000 &&
      u.peakFrames <= 32 &&
      u.peakLiveBytes <= 1048576 &&
      u.objects <= 4096 &&
      u.outputBytes <= 16384 &&
      u.traceBytes <= 41943040 &&
      (u.fuel <= 1e6 || r.diagnostic?.code === 'E_FUEL_LIMIT'),
  );
  const pos = csharpPositions(req.source);
  const range = (v: Range) => {
    keys(v, 'start end');
    assert(pos.has(v.start) && pos.has(v.end) && v.start <= v.end);
  };
  function outcome(o: Outcome) {
    const d = o.diagnostic;
    if (o.status === 'completed') assert(d === null);
    else {
      assert(d && ['limited', 'error'].includes(o.status));
      keys(d, 'phase code detail byteRange');
      assert(
        /^E_[A-Z_]+$/.test(d.code) &&
          d.detail === d.code.slice(2) &&
          (o.status === 'limited' ? d.phase === 'limit' : ['static', 'run'].includes(d.phase)),
      );
      range(d.byteRange);
    }
  }
  outcome(r);
  r.nodeMap.forEach((n, i) => {
    keys(n, 'id kind byteRange parentId');
    range(n.byteRange);
    assert(
      n.id === i + 1 &&
        n.byteRange.start < n.byteRange.end &&
        (i === 0 || n.byteRange.start >= r.nodeMap[i - 1].byteRange.start),
    );
    if (n.parentId !== null) {
      const p = r.nodeMap[n.parentId - 1];
      assert(
        p &&
          p.id < n.id &&
          p.byteRange.start <= n.byteRange.start &&
          p.byteRange.end >= n.byteRange.end,
      );
    }
  });
  const j = r.judgement,
    p = r.replay,
    e = r.edit;
  if (e) {
    keys(e, 'entry mappable reason nodes');
    assert(
      req.operation === 'analyze' &&
        ['Main', 'top'].includes(e.entry) &&
        (e.mappable
          ? e.reason === null && e.nodes.length === r.nodeMap.length
          : !!e.reason && !e.nodes.length),
    );
    e.nodes.forEach((n, i) => {
      keys(n, 'blockId nodeId byteRange');
      assert(
        n.nodeId === i + 1 &&
          n.blockId === 'cs-' + n.nodeId &&
          equal(n.byteRange, r.nodeMap[i].byteRange),
      );
    });
  }
  if (req.operation === 'analyze') {
    assert(!p && !j && !!e === (r.status === 'completed'));
    return;
  }
  if (r.diagnostic?.phase === 'static') {
    assert(!p && !j && u.steps === 0);
    return;
  }
  const evidence = (features: Evidence) => {
    for (const a of features)
      assert(
        a.length === 3 &&
          typeof a[0] === 'string' &&
          r.nodeMap[a[1] - 1] &&
          a[2] > 0 &&
          a[2] <= u.steps,
      );
  };
  if (j) {
    keys(j, 'profile reviewCase complete passed cases');
    assert(
      req.operation === 'judge' &&
        j.profile === req.profile &&
        j.reviewCase === req.reviewCase &&
        j.complete === (r.status === 'completed') &&
        j.cases.length > 0 &&
        bank.version === '1.1.0' &&
        j.cases.length <= bank.profiles[j.profile].cases.length &&
        (!j.complete || j.cases.length === bank.profiles[j.profile].cases.length) &&
        j.passed === (j.complete && j.cases.every((x) => x.passed)),
    );
    j.cases.forEach((row, i) => {
      keys(row, 'index status diagnostic stdout passed features reason');
      outcome(row);
      evidence(row.features);
      const expected = bank.profiles[j.profile].cases[i];
      assert(
        row.index === i &&
          typeof row.stdout === 'string' &&
          row.passed === (row.reason === 'passed') &&
          (row.status === 'limited') === (!j.complete && i === j.cases.length - 1),
      );
      assert(
        row.status === 'completed'
          ? row.stdout === expected.stdout
            ? ['passed', 'goal-unmet'].includes(row.reason)
            : row.reason === 'wrong-output'
          : row.reason === (row.status === 'limited' ? 'limited' : 'program-error'),
      );
    });
    assert(!!p === j.reviewCase < j.cases.length);
  } else assert(req.operation !== 'judge' || r.status === 'limited');
  if (p) {
    keys(p, 'terminal features trace');
    keys(p.terminal, 'cursor status diagnostic');
    keys(p.trace, 'initialState steps checkpoints completeness');
    outcome(p.terminal);
    evidence(p.features);
    const row = j?.cases[j.reviewCase];
    assert(
      (!row || equal(p.features, row.features)) &&
        p.terminal.status === (row ?? r).status &&
        equal(p.terminal.diagnostic, (row ?? r).diagnostic) &&
        p.terminal.cursor === p.trace.steps.length &&
        p.terminal.cursor <= u.steps &&
        p.trace.completeness === (p.terminal.status === 'completed' ? 'complete' : 'prefix'),
    );
  } else assert(r.status === 'limited');
}
const tips: Record<string, string> = {
  ASSIGN: '读取前先给局部变量赋值，检查两条分支。',
  NAME: '检查名字的大小写与作用域，短名 Console 需要 using System。',
  SYNTAX: '检查这里缺少的表达式、配对括号或分号。',
  TYPE: '两侧类型不匹配。整数字符串请先用 int.Parse 转换。',
  INFER: '给 var 一个能确定类型的初值。',
  ESCAPE: '使用双引号和受支持的反斜线转义。',
  ENTRY: '只保留顶层语句，或使用 class Program 中的 static void Main()。',
  ZERO: '除数为零。先判断人数是否大于零，再做除法或取余。',
  INDEX: '把下标限制在 0 到 Length−1 之间。',
  NULL: '数组还没有对象，请先用 new int[2] 创建。',
  FORMAT: '当前行不是十进制整数。试输入 -7。',
  PARSE_NULL: '输入已读完，请补一行整数。',
  OVERFLOW: '结果超出 int 范围。缩小数值再算。',
  FLOW: '检查跳转位置，break 和 continue 只能在循环里用。',
  RETURN: '让每条可达路径返回指定类型的值。',
  RECURSION: '方法相互调用形成环。改用有退出条件的循环。',
  READONLY: 'Length 只能读取。需要调整长度时请创建新数组。',
  DUPLICATE: '名称重复，请给内层变量改名。',
  CALL: '核对静态方法名、参数数目和类型。',
  NULLABLE: '移除可空标注，引用在使用前与 null 比较。',
  SIZE: '数组长度不能为负，先检查输入。',
  INT_RANGE: '字面量超出 int，改用 −2147483648 到 2147483647。',
};
const denied: Record<string, string> = {
  FILE: '文件访问',
  PROCESS: '启动进程',
  LIBRARY: '这个库成员',
  UI: '桌面界面',
  ASYNC: '异步方法',
  THREAD: '线程',
  NETWORK: '联网',
  REFLECTION: '反射',
  PACKAGE: '外部包',
  NUMBER: '非 int 数字',
  CHAR: '字符字面量',
  ARRAY: '多维或非整数数组',
  EXCEPTION: '异常处理',
  CONST: 'const 声明',
  SWITCH: 'switch 分支',
  REF: '引用参数',
};
export function explainCsharp(d: CsharpDiagnostic, source: string) {
  const p = csharpPositions(source).get(d.byteRange.start)!;
  const key = d.detail
    .replace('CONST_ZERO', 'ZERO')
    .replace(/^(CONST_OVER|PARSE_OVER)$/, 'OVERFLOW')
    .replace('SIZE_CONST', 'SIZE');
  const topic = key.replace('UNSUPPORTED_', '');
  const advice =
    tips[key] ??
    (key.startsWith('UNSUPPORTED')
      ? '当前子集不支持' +
        (denied[topic] ?? '此写法') +
        '。' +
        ((
          {
            SWITCH: '改用 if 和 else。',
            NUMBER: '用 int 表示整数单位。',
            ARRAY: '改用一维 int[]。',
            CHAR: '用双引号表示字符串。',
            REF: '改为按值传参并返回结果。',
            CONST: '改为显式类型的局部变量。',
          } as Record<string, string>
        )[topic] ?? '改用 Console.ReadLine 读一行，再用 Console.WriteLine 显示结果。')
      : '超出资源额度，请缩短输入、数组或循环。');
  return '第' + p.line + '行第' + p.column + '列　' + advice;
}

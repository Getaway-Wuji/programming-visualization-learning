import { evidenceOf, tracked, variant } from '../c6-learning/evidence';
import { studioStep } from '../short-course/catalog';
import draftLinks, { cPrograms } from '../generated/learning-navigation/draft-links';
import catalog from '../generated/learning-navigation/exercises';
import type { LearningServiceState } from './service';
import { languages, subjectLanguage, type LearningLanguage } from './languages';
import { practiceName } from './practice-names';
export type Destination = { to: string; action: string; reason: string };
type Option = Destination & { language: LearningLanguage; at: string };
function hands(id: string): Destination | undefined {
  if (id === 'c.hands-on.sum.v1')
    return { to: '/c6/start', action: '继续试算', reason: '你保存了两笔开销的改稿。' };
  const [, , unit, stage] = id.split('.');
  if (id === 'c.hands-on.C05.score.v1')
    return { to: '/c6/conditions/score', action: '继续写草稿', reason: '上次改过及格分数的判断。' };
  if (!tracked(id) && !/^c\.hands-on\.(?:C0[1-9]|C10)\.1\.v1$/.test(id)) return;
  const name: Record<string, string> = {
    loan: '借书到期了吗？',
    bus: '班车还差几个座位？',
    cash: '收银台',
    stock: '库存快照',
    gap: '补全达标线',
    age: '修正票价',
    repeat: '再换一次编号',
  };
  const to =
    unit === 'C05' && !variant(id) ? '/c6/conditions/' + stage : '/c6/basics/' + unit + '/' + stage;
  return {
    to,
    action: '继续写草稿',
    reason:
      unit + ' · ' + (name[stage] ?? (stage === 'change' ? '换个规则' : '第 ' + stage + ' 步')),
  };
}
export function homeOptions(state: LearningServiceState, customAt?: string) {
  const drafts = state.c6?.rows?.drafts ?? [],
    rows = evidenceOf(drafts),
    options: Option[] = [];
  const history = state.snapshot?.progress ?? [];
  let language: LearningLanguage = 'c',
    at = '';
  const touch = (id: LearningLanguage, stamp: string) => {
    if (stamp > at) {
      language = id;
      at = stamp;
    }
  };
  const add = (id: LearningLanguage, stamp: string, d: Destination) => {
    touch(id, stamp);
    options.push({ ...d, language: id, at: stamp });
  };
  if (customAt)
    add('c', customAt, {
      to: '/custom-code',
      action: '继续写代码',
      reason: 'C 工作台还有保存的源码。',
    });
  const passed = new Map<string, string>();
  for (const p of history) {
    const id = subjectLanguage(p.subjectRef.id);
    if (id) touch(id, p.lastAt);
    if (p.eventType === 'exercise.passed') passed.set(p.subjectRef.id, p.lastAt);
  }
  const projects = drafts
    .filter((d) => d.project)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  for (const d of projects) {
    const stage = d.documentId.slice(-5),
      title = d.project!.title || stage;
    const passed = d.project!.report?.outcome === 'passed';
    const next = stage.slice(0, 4) + (Number(stage[4]) + 1);
    const more =
      Number(stage[4]) < (stage.startsWith('P01') ? 7 : 2) &&
      !projects.some((p) => p.documentId.endsWith(next));
    add(
      'c',
      d.updatedAt,
      passed && more
        ? {
            to: '/c6/projects/' + next,
            action: '接着做 ' + next,
            reason: title + ' · ' + stage + ' 已有通过记录，可以试下一关。',
          }
        : {
            to: '/c6/projects/' + stage,
            action: (passed ? '查看作品 ' : '续写作品 ') + stage,
            reason:
              title +
              (passed
                ? ' · 已有通过记录，打开可回看和修改。'
                : d.project!.report?.outcome === 'failed'
                  ? ' · 上次检查没有通过，回到原稿修正。'
                  : ' · 草稿已保存，可以从上次停下的地方继续。'),
          },
    );
  }
  for (const item of rows) {
    const last = item.latest;
    if (!last) continue;
    const position = hands(item.task);
    if (item.task.endsWith('.why.v1')) {
      if (last.outcome !== 'reason')
        add('c', last.at, {
          to: '/notebook?explain=copy',
          action: '再试一次',
          reason: '上次还没有同时答对预测和理由。',
        });
      continue;
    }
    if (!position) continue;
    if (last.outcome === 'failed' || last.outcome === 'output')
      add('c', last.at, {
        ...position,
        action: '回到题目',
        reason:
          position.reason +
          (last.outcome === 'failed'
            ? ' · 上次检查没通过，换个输入查一查。'
            : ' · 输出相符，再检查解题方法。'),
      });
    else {
      const [, , unit, stage] = item.task.split('.');
      let to = '/notebook',
        action = '查看学习依据',
        reason = position.reason + ' · 已有检查记录，可以选下一题。';
      if (stage === '5' || stage === 'cash') {
        to =
          '/c6/basics/' +
          unit +
          '/' +
          (unit === 'C02' ? 'stock' : unit === 'C05' ? 'loan' : 'change');
        action = '试试变式';
        reason = position.reason + ' · 已通过检查，换个规则再练一次。';
      } else if (/^[234]$/.test(stage)) {
        to = '/c6/basics/' + unit + '/' + (Number(stage) + 1);
        action = '继续动手课';
      }
      add('c', last.at, { to, action, reason });
    }
  }
  for (const d of drafts) {
    const node = d.nodeRef.id;
    if (cPrograms[node]?.includes(d.documentId)) {
      const title = state.c6?.manifest?.nodes.find((n) => 'node.' + n.id === node)?.titleDisplay;
      add('c', d.updatedAt, {
        to: '/c6/program/' + d.documentId + '?node=' + node.slice(5),
        action: '继续改示例',
        reason: (title ?? '教材示例') + ' · 有保存的草稿。',
      });
      continue;
    }
    const position = hands(d.documentId);
    if (
      !position ||
      rows.some((r) => r.task === d.documentId && r.latest?.revision === d.sourceRevision)
    )
      continue;
    add('c', d.updatedAt, position);
  }
  for (const md of languages) {
    const key = md.id;
    const exercises = catalog[key];
    for (const p of history) {
      if (
        p.eventType !== 'exercise.attempt-evaluated' ||
        p.result !== 'failed' ||
        (passed.get(p.subjectRef.id) ?? '') >= p.lastAt
      )
        continue;
      const row = exercises.find(([id]) => id === p.subjectRef.id);
      if (row)
        add(key, p.lastAt, {
          to: row[2],
          action: '重练错题',
          reason: practiceName(row[0], row[1]) + ' · 上次判题未通过。',
        });
    }
    for (const d of key === 'c'
      ? drafts
      : (state.recovery?.draftPositions?.filter((d) => d.language === key) ?? [])) {
      const id = d.documentId;
      if ((passed.get(id) ?? '') >= d.updatedAt) continue;
      const row = exercises.find(([ex]) => id === ex);
      if (row)
        add(key, d.updatedAt, {
          to: row[2],
          action: '继续写练习',
          reason: practiceName(id, row[1]) + ' · 有保存的草稿。',
        });
      else if (key !== 'c' && id.endsWith('.document.free'))
        add(key, d.updatedAt, {
          to: md.workbench,
          action: '继续写草稿',
          reason: md.label + ' 工作台还有保存的代码。',
        });
      else {
        const experiment = studioStep(key, id);
        if (experiment) {
          add(key, d.updatedAt, {
            to: experiment.path,
            action: '继续动手',
            reason: md.label + ' · ' + experiment.title + '，恢复代码和输入。',
          });
          continue;
        }
        const stage = draftLinks.find(([lang, doc]) => lang === key && doc === id);
        if (stage)
          add(key, d.updatedAt, {
            to: stage[3],
            action: '继续动手',
            reason: md.label + ' · ' + stage[2] + '，有保存的草稿。',
          });
      }
    }
  }
  options.sort((a, b) => b.at.localeCompare(a.at));
  return { language, at, options };
}
export function selectedHomeLanguage(
  requested: string | null,
  stored: string | null,
  latest: ReturnType<typeof homeOptions>,
) {
  return (
    languages.find((l) => l.id === requested) ??
    languages.find((l) => l.id + '|' + latest.at === stored) ??
    languages.find((l) => l.id === latest.language)!
  );
}

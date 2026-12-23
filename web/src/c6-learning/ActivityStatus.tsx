import { Link } from 'react-router';
import type { useActivity } from './conditions/use-activity';
import { variant, type ResultFact } from './evidence';
export function factName(f: ResultFact, task: string) {
  switch (f.outcome) {
    case 'failed':
      return '检查未通过';
    case 'output':
      return '输出相符，方法未验证';
    case 'guided':
      return f.help ? '在帮助下检查通过' : '引导练习通过';
    case 'blank':
      return variant(task) ? '新场景程序 · 本次独立写出' : '本次独立写出';
    case 'restored':
      return '通过 · 有旧稿，求助历史可能不完整';
    case 'repeat':
      return '通过 · 与已有写法相近或同题重做';
    case 'prediction':
      return '预测正确，理由待核对';
    case 'reason':
      return '能解释这一步 · 预测和理由均正确';
    case 'skipped':
      return '检查通过 · 跳过了预测';
    case 'retry':
      return '预测待重试';
  }
}
export function helpText(level: number) {
  return level === 4 ? '已看过参考解' : level ? '已用提示至第 ' + level + ' 层' : '';
}
export function ActivityStatus({ work }: { work: ReturnType<typeof useActivity> }) {
  const { recordError, history, topic, submitted } = work;
  if (!recordError && !history && !submitted) return null;
  return (
    <div className="muted" data-testid="activity-history" aria-live="polite">
      {recordError && <p role="alert">{recordError}</p>}
      {history > 0 && (
        <p>本机同题记录 · {history === 1 && work.template ? '已见引导稿' : helpText(history)}。</p>
      )}
      {submitted && topic && (
        <p>
          {factName(submitted, topic.task)} · {submitted.groups} 组。
          <Link className="text-link" to="/notebook">
            查看学习依据
          </Link>
        </p>
      )}
    </div>
  );
}

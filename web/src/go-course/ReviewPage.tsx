import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useLearning } from '../learning/react';
import type { GoCourseActivity } from '../storage/go-course';
import { goExercise } from './records';
import { Links, chapters, lessonPath, practicePath } from './book';
export default function ReviewPage() {
  const { service, state } = useLearning();
  const [items, show] = useState<GoCourseActivity[] | null>();
  useEffect(() => {
    let live = true;
    void service.readGoActivities(state.sessionEpoch).then(
      (list) => {
        if (live) show(list.sort((a, b) => b.revision - a.revision));
      },
      () => {
        if (live) show(null);
      },
    );
    return () => {
      live = false;
    };
  }, [state.sessionEpoch, state.snapshot?.meta.revision, service]);
  return (
    <div className="go-page course-frame">
      <Links />
      <h1 tabIndex={-1}>Go 学习复盘</h1>
      <Link to="/practice?language=go">全部练习</Link>
      {!items ? (
        <p>{items === null ? '记录暂时无法读取，请检查本地存储。' : '正在读取…'}</p>
      ) : !items.length ? (
        <p>读完小节或提交练习后，就能在这里回顾。</p>
      ) : (
        items.map((a) => {
          const id = a.subjectRef.id;
          if (a.kind === 'lesson')
            return (
              <Link key={id} className="go-row" to={lessonPath(id)}>
                {chapters.find((x) => x[1] === id)?.[2]} · 已读
              </Link>
            );
          const last = a.latestAttempt;
          return (
            <div className="go-row" key={id}>
              <Link to={practicePath(id)}>{goExercise(id)?.title}</Link> ·{' '}
              {last.status === 'passed'
                ? last.caseCount + ' 组全部通过'
                : '第 ' + last.failedCaseKey?.split('-')[1] + ' 组需要再试'}{' '}
              ·{' '}
              {
                { hint: '看过提示', solution: '查看过参考解', independent: '本次未求助' }[
                  last.assistance
                ]
              }
              {a.firstPass && last.status === 'failed' ? ' · 曾通过' : ''}
            </div>
          );
        })
      )}
    </div>
  );
}

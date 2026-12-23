import { useState } from 'react';
import { createSourceIndex } from '../player/source-location';
import type { ByteRange } from '../engine/protocol';
import type { firstDifference } from './difference';

function symbol(value?: string) {
  switch (value) {
    case undefined:
      return '输出已结束';
    case '\n':
      return '换行 ↵';
    case '\r':
      return '回车';
    case '\t':
      return '制表符';
    case ' ':
      return '空格';
    case '　':
      return '全角空格';
    default:
      return value;
  }
}

export function Difference({
  diff,
  source,
  range,
  locate,
}: {
  diff: ReturnType<typeof firstDifference>;
  source: string;
  range?: ByteRange;
  locate: (range: ByteRange) => void;
}) {
  const at = range && createSourceIndex(source).range(range);
  if (!diff) return null;
  return (
    <div role="status" data-testid="first-difference">
      <p>
        从第 {diff.position} 个字符开始不同。预期 <mark>{symbol(diff.expected)}</mark>，实际{' '}
        <mark>{symbol(diff.actual)}</mark>。
      </p>
      {at && range ? (
        <button type="button" className="button button-secondary" onClick={() => locate(range)}>
          定位输出第 {at.start.line} 行
        </button>
      ) : (
        <p>这里没有可定位的输出字符。检查前一次输出在哪里结束。</p>
      )}
      <p>
        {diff.actual === undefined
          ? '是否少输出了一个字符或一行？'
          : diff.expected === undefined
            ? '最后有没有多写一个字符或多空一行？'
            : '只看标出的两个位置。标点、空格和文字一样吗？'}
      </p>
    </div>
  );
}

export function Hints({
  id,
  hints,
  answer,
  title,
}: {
  id: string;
  hints: readonly string[];
  answer?: string;
  title: string;
}) {
  const [level, setLevel] = useState(0);
  const [show, toggle] = useState(false);
  const key = 'practice.help.' + id;
  const [history, remember] = useState(() => {
    try {
      return sessionStorage.getItem(key);
    } catch {
      return '未知';
    }
  });
  function note(next: string) {
    const text = history === '参考解' ? history : next;
    remember(text);
    try {
      sessionStorage.setItem(key, text);
    } catch {
      /* Keep in memory only. */
    }
  }
  return (
    <>
      <details
        onToggle={(e) => {
          if (e.currentTarget.open) {
            note('提示');
            setLevel(1);
          }
        }}
      >
        <summary>{title}</summary>
        {hints.slice(0, level).map((h, i) => (
          <p key={h}>
            {i + 1}. {h}
          </p>
        ))}
        {level < hints.length && (
          <button
            type="button"
            className="button button-secondary"
            onClick={() => setLevel(level + 1)}
          >
            下一层提示
          </button>
        )}
      </details>
      {answer && (
        <>
          <button
            type="button"
            className="button button-secondary"
            onClick={() => {
              note('参考解');
              toggle(!show);
            }}
          >
            {show ? '收起参考解' : '查看参考解'}
          </button>
          {show && <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{answer}</pre>}
        </>
      )}
      {history && (
        <p className="muted">
          {history === '未知' ? '求助记录未知。' : '本页签已查看' + history + '。'}
          判题只核本次提交。
        </p>
      )}
    </>
  );
}

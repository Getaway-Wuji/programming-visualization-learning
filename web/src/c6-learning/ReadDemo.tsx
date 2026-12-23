import { useEffect, useState } from 'react';
import { LessonRunner } from './conditions/execution';

export function ReadDemo({
  disabled,
  begin,
}: {
  disabled: boolean;
  begin: (cancel: () => void) => () => void;
}) {
  const [runner] = useState(() => new LessonRunner());
  const [read, setRead] = useState(false);
  const [output, setOutput] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => () => runner.invalidate(), [runner]);
  const source = `#include <stdio.h>
int main(void) {
    ${read ? 'int age;\n    scanf("%d", &age);' : 'int age = 7;'}
    printf("age=%d\\n", age);
    return 0;
}`;
  async function run() {
    if (disabled || busy) return;
    let cancelled = false;
    const release = begin(() => {
      cancelled = true;
      runner.invalidate();
      setBusy(false);
      setOutput('');
      release();
    });
    setBusy(true);
    try {
      const attempt = await runner.run(
        {
          id: 'c.demo.read',
          start: source,
          node: 'node.c6.s2.1',
          expected: null,
          stdin: read ? '12\n' : '',
        },
        source,
        crypto.randomUUID(),
        '',
      );
      if (cancelled) return;
      const check = attempt.checks[0];
      setOutput(
        check.packet.terminal.status === 'completed' ? check.actual : '运行未完成，请重试。',
      );
    } catch {
      if (!cancelled) setOutput('示范未能运行，请重试。');
    } finally {
      if (!cancelled) {
        setBusy(false);
        release();
      }
    }
  }
  return (
    <details>
      <summary>先试两行代码 · 从输出到读入</summary>
      <p>
        {read
          ? '输入 12。scanf 的 %d 读一个整数，&age 告诉它把数存到哪里。打印时用 age 取出这个数。'
          : 'age 先存 7。printf 会把 %d 换成这个数，前面的 age= 照写。猜猜会看到什么？'}
      </p>
      <pre style={{ whiteSpace: 'pre-wrap' }}>{source}</pre>
      <button
        className="button button-secondary"
        disabled={busy || disabled}
        onClick={() => void run()}
      >
        {busy ? '运行中…' : read ? '用 12 试读' : '试一次输出'}
      </button>
      {output && <pre role="status">{output}</pre>}
      {output && (
        <button
          className="button button-secondary"
          disabled={busy}
          onClick={() => {
            setRead(!read);
            setOutput('');
          }}
        >
          {read ? '回到固定输出' : '换成读入'}
        </button>
      )}
      <p>示范不计分。完成后自己写下面这道题。</p>
    </details>
  );
}

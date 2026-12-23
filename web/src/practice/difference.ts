import { normalizedOutput } from './output-policy';

export function firstDifference(expected: string, actual: string, policy: 'c' | 'python') {
  const clean = (s: string) => Array.from(policy === 'c' ? normalizedOutput(s) : s);
  const want = clean(expected),
    got = clean(actual);
  let i = 0;
  while (i < want.length && want[i] === got[i]) i++;
  if (i === want.length && i === got.length) return null;
  // Map the differing code point back into the raw output, including ignored blanks.
  let offset = 0;
  if (got[i] !== undefined) {
    for (let j = 0; j <= i; j++) {
      const char = got[j];
      if (policy === 'c' && char === '\n')
        while (actual[offset] !== '\n' && offset < actual.length) offset++;
      if (j !== i) offset += char.length;
    }
  }
  return {
    position: i + 1,
    expected: want[i],
    actual: got[i],
    offset: got[i] === undefined ? null : offset,
  };
}

export function outputNode<T>(
  steps: readonly { nodeId: T; changes: readonly { op: string; append?: string }[] }[],
  offset: number | null,
) {
  if (offset === null) return;
  for (const step of steps) {
    for (const change of step.changes) {
      if (change.op !== 'output' || !change.append) continue;
      if (offset < change.append.length) return step.nodeId;
      offset -= change.append.length;
    }
  }
}

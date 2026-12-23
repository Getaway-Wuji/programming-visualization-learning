import { acceptedGoExecution } from '../engine/go-client';
import { GoPlayer } from '../engine/go-player';
import type { GoResult, GoRequest } from '../engine/go-protocol';

import { c6SourceHash } from '../engine/c6-protocol';
import { build } from '../generated/go/build';
import { downloadSnapshot, waitFor } from '../snapshot-export/browser';
import { visibleText } from '../snapshot-export/layout';
import { attachPngSnapshot } from '../snapshot-export/png';
import { SNAPSHOT_LIMITS } from '../snapshot-export/types';
import { createNotesZip } from '../study-notes/zip';
import { goPackageRef } from './records';
import manifestDigest from '../generated/learning-navigation/go-manifest';

import { goPositions } from './positions';

/** Captures only a privately accepted current execution, never a restored draft. */
export async function captureGoSnapshot(
  response: GoResult,
  request: GoRequest,

  input: string,
  note: string,
  cursor: number,
  title: string,
  documentId: string,
  stillCurrent: () => boolean,
  signal = AbortSignal.timeout(SNAPSHOT_LIMITS.timeoutMs),
) {
  const receipt = acceptedGoExecution(response),
    packet = response.replay;
  const guard = () => {
    signal.throwIfAborted();
    if (!stillCurrent() || !acceptedGoExecution(response))
      throw new Error('当前 Go、运行或游标已变化，请重新导出。');
  };
  if (
    !receipt ||
    !packet ||
    receipt.request !== request ||
    receipt.identity.route !== documentId ||
    new TextDecoder().decode(new Uint8Array(packet.initial.inputBytes)) !== input
  )
    throw new Error('请先运行 Go 并选择一个轨迹步骤。');
  guard();
  const player = new GoPlayer(packet);
  player.seek(cursor);
  const state = player.state;
  const source = request.source;
  const sha256 = await waitFor(c6SourceHash(source), signal);
  guard();
  const step = packet.steps[cursor - 1] ?? null;
  const range = step?.range ?? null;
  const positions = goPositions(source);
  const record = {
    formatVersion: '1.0.0',
    language: 'go',
    edition: '1.22',
    capturedAt: new Date().toISOString(),
    origin: {
      title,
      documentId,
      packageRef: goPackageRef,
      courseSha256: manifestDigest,
    },
    identity: { ...receipt.identity, runId: response.runId },
    engine: { buildId: response.buildId, sha256: build.wasmSha256 },
    source: {
      text: source,
      sha256,
      revision: request.sourceRevision,
      nodeMap: response.nodeMap,
    },
    input,
    note,
    reviewCase: response.judgement?.reviewCase ?? null,
    position: {
      cursor,
      length: packet.steps.length,
      range,
      start: range ? positions.get(range[0]) : null,
    },
    state,
    step,
    terminal: packet.terminal,
    judgement: response.judgement,
  };
  const json = new TextEncoder().encode(JSON.stringify(record, null, 2));
  if (json.length > SNAPSHOT_LIMITS.jsonBytes) throw new Error('此步骤的状态超过导出上限。');
  guard();
  return { record, json, guard, signal };
}

export function goSnapshotMarkdown(
  record: Awaited<ReturnType<typeof captureGoSnapshot>>['record'],
) {
  const fullRecord = JSON.stringify(record, null, 2);
  const longest = (fullRecord.match(/`+/gu) ?? []).reduce(
    (n, match) => Math.max(n, match.length),
    2,
  );
  const fence = '`'.repeat(longest + 1);
  return new TextEncoder().encode(
    [
      '# ' + record.origin.title,
      '',
      `Go 1.22 · 步骤 ${record.position.cursor} / ${record.position.length}`,
      '源码修订 ' + record.source.revision,
      '源码 SHA-256 ' + record.source.sha256,
      '引擎 SHA-256 ' + record.engine.sha256,
      '判题复盘组 ' + (record.reviewCase === null ? '无' : record.reviewCase + 1),
      '',
      '## Go',
      fence + 'go',
      record.source.text,
      fence,
      '',
      '## 变量、数组与输出',
      fence + 'text',
      JSON.stringify(record.state, null, 2),
      fence,
      '',
      '## 输入和笔记、完整步骤状态与运行身份',
      fence + 'json',
      fullRecord,
      fence,
      '',
    ].join('\n'),
  );
}

export async function exportGoSnapshot(
  format: 'json' | 'md' | 'png' | 'zip',
  response: GoResult,
  request: GoRequest,

  input: string,
  note: string,
  cursor: number,
  title: string,
  documentId: string,
  stillCurrent: () => boolean,
) {
  const { record, json, guard, signal } = await captureGoSnapshot(
    response,
    request,

    input,
    note,
    cursor,
    title,
    documentId,
    stillCurrent,
  );
  const markdown = goSnapshotMarkdown(record);
  const filename = 'go-step-' + cursor;
  if (format === 'json' || format === 'md') {
    guard();
    downloadSnapshot(
      new Blob([format === 'json' ? json : markdown], {
        type: format === 'json' ? 'application/json' : 'text/markdown',
      }),
      filename + '.' + format,
    );
    return;
  }
  await waitFor(document.fonts.ready, signal);
  guard();
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d', { alpha: false });
  if (!context) throw new Error('无法生成图片。');
  try {
    const width = 1200,
      font = '15px Consolas, "Microsoft YaHei", monospace';
    const lines: string[] = [];
    const summary = [
      title,
      `Go 1.22 · 步骤 ${cursor} / ${record.position.length}`,
      '源码 SHA-256 ' + record.source.sha256,
      '引擎 SHA-256 ' + record.engine.sha256,
      '源码修订 ' + record.source.revision,
      '运行 ' + response.runId,
      'Go',
      record.source.text,
      '输入',
      record.input,
      '学习笔记',
      record.note,
      '变量、数组与输出',
      JSON.stringify(record.state),
      '当前步骤',
      JSON.stringify(record.step),
    ].join('\n');
    if (new TextEncoder().encode(summary).length > SNAPSHOT_LIMITS.layoutBytes)
      throw new Error('此步骤的状态超过图片上限。');
    context.font = font;
    for (const row of visibleText(summary).split('\n')) {
      let line = '';
      for (const scalar of row) {
        if (line && context.measureText(line + scalar).width > width - 48) {
          lines.push(line);
          line = '';
        }
        line += scalar;
        if (lines.length > 360) throw new Error('此步骤的状态超过图片上限。');
      }
      lines.push(line);
      if (lines.length > 360) throw new Error('此步骤的状态超过图片上限。');
      if (lines.length % 32 === 0) guard();
    }
    canvas.width = width;
    canvas.height = 48 + lines.length * 22;
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = '#202526';
    context.font = font;
    context.textBaseline = 'top';
    lines.forEach((line, at) => context.fillText(line, 24, 24 + at * 22));
    const blob = await waitFor(
      new Promise<Blob>((resolve, reject) =>
        canvas.toBlob(
          (value) => (value ? resolve(value) : reject(new Error('无法生成图片。'))),
          'image/png',
        ),
      ),
      signal,
    );
    guard();
    if (blob.size > SNAPSHOT_LIMITS.pngBytes) throw new Error('图片超过导出上限。');
    const image = attachPngSnapshot(
      new Uint8Array(await waitFor(blob.arrayBuffer(), signal)),
      json,
    );
    guard();
    const result =
      format === 'png'
        ? new Blob([image], { type: 'image/png' })
        : await createNotesZip(
            [
              { name: 'snapshot.json', bytes: json },
              { name: 'notes.md', bytes: markdown },
              { name: 'snapshot.png', bytes: image },
            ],
            12 * 1024 * 1024,
            guard,
          );
    guard();
    downloadSnapshot(result, filename + '.' + format);
  } finally {
    canvas.width = canvas.height = 1;
  }
}

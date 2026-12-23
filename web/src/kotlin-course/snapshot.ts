import { currentKotlinExecution } from '../engine/kotlin-client';
import { KotlinPlayer } from '../engine/kotlin-player';
import type { Response as KotlinResult, Request as KotlinRequest } from '../engine/kotlin-protocol';

import { c6SourceHash } from '../engine/c6-protocol';
import { actualInput } from './cases';
import { same } from '../engine/kotlin-player';
import { downloadSnapshot, waitFor } from '../snapshot-export/browser';
import { visibleText } from '../snapshot-export/layout';
import { attachPngSnapshot } from '../snapshot-export/png';
import { SNAPSHOT_LIMITS } from '../snapshot-export/types';
import { createNotesZip } from '../study-notes/zip';
import { kotlinPackageRef } from './records';
import { digest as manifestDigest } from '../generated/learning-navigation/kotlin-catalog';

import { kotlinPositions } from './positions';

/** Captures only a privately accepted current execution, never a restored draft. */
export async function captureKotlinSnapshot(
  response: KotlinResult,
  request: KotlinRequest,

  input: string,
  note: string,
  cursor: number,
  title: string,
  documentId: string,
  stillCurrent: () => boolean,
  signal = AbortSignal.timeout(SNAPSHOT_LIMITS.timeoutMs),
) {
  const receipt = currentKotlinExecution(response),
    packet = response.replay;
  const started = performance.now();
  const guard = () => {
    if (performance.now() - started >= SNAPSHOT_LIMITS.timeoutMs)
      throw new Error('生成超时，请重试。');
    signal.throwIfAborted();
    if (!stillCurrent() || !currentKotlinExecution(response))
      throw new Error('当前 Kotlin、运行或游标已变化，请重新导出。');
  };
  if (
    !receipt ||
    !packet ||
    !same(request, receipt.request) ||
    receipt.documentId !== documentId ||
    actualInput(request) !== input
  )
    throw new Error('请先运行 Kotlin 并选择一个轨迹步骤。');
  guard();
  const player = new KotlinPlayer(packet);
  player.seek(cursor);
  const state = player.state;
  const keys = Object.keys(state);
  if (
    keys.filter((k) => /^o[0-9]/.test(k)).length > SNAPSHOT_LIMITS.objects ||
    keys.filter((k) => /^f[0-9]/.test(k)).length > SNAPSHOT_LIMITS.frames ||
    keys.filter((k) => /^[bt][0-9]/.test(k)).length > SNAPSHOT_LIMITS.liveSlots
  )
    throw new Error('此步骤的状态超过导出上限。');
  const source = request.source;
  const sha256 = await waitFor(c6SourceHash(source), signal);
  guard();
  const step = packet.steps[cursor - 1] ?? null;
  const range = step ? response.nodeMap[step.nodeId - 1]?.byteRange : null;
  const positions = kotlinPositions(source);
  const record = {
    formatVersion: '1.0.0',
    language: 'kotlin',
    edition: '1.9.0',
    capturedAt: new Date().toISOString(),
    origin: {
      title,
      documentId,
      packageRef: kotlinPackageRef,
      courseSha256: manifestDigest,
    },
    identity: { ...response.identity, session: receipt.session },
    engine: { buildId: response.buildId, sha256: response.buildId },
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
      start: range ? positions.get(range.start) : null,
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

export function kotlinSnapshotMarkdown(
  record: Awaited<ReturnType<typeof captureKotlinSnapshot>>['record'],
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
      `Kotlin 1.9.0 · 步骤 ${record.position.cursor} / ${record.position.length}`,
      '源码修订 ' + record.source.revision,
      '源码 SHA-256 ' + record.source.sha256,
      '引擎 SHA-256 ' + record.engine.sha256,
      '判题复盘组 ' + (record.reviewCase === null ? '无' : record.reviewCase + 1),
      '',
      '## Kotlin',
      fence + 'kotlin',
      record.source.text,
      fence,
      '',
      '## 变量、列表与输出',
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

export async function exportKotlinSnapshot(
  format: 'json' | 'md' | 'png' | 'zip',
  response: KotlinResult,
  request: KotlinRequest,

  input: string,
  note: string,
  cursor: number,
  title: string,
  documentId: string,
  stillCurrent: () => boolean,
) {
  const { record, json, guard, signal } = await captureKotlinSnapshot(
    response,
    request,

    input,
    note,
    cursor,
    title,
    documentId,
    stillCurrent,
  );
  const markdown = kotlinSnapshotMarkdown(record);
  const filename = 'kotlin-step-' + cursor;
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
      `Kotlin 1.9.0 · 步骤 ${cursor} / ${record.position.length}`,
      '源码 SHA-256 ' + record.source.sha256,
      '引擎 SHA-256 ' + record.engine.sha256,
      '源码修订 ' + record.source.revision,
      '运行 ' + response.identity.runId,
      'Kotlin',
      record.source.text,
      '输入',
      record.input,
      '学习笔记',
      record.note,
      '变量、列表与输出',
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

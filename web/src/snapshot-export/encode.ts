import type { C6SnapshotDocument } from '../c6-learning/snapshot';
import { SNAPSHOT_LIMITS, SnapshotError, type SnapshotDocument } from './types';

function encodeDocument(document: SnapshotDocument | C6SnapshotDocument): Uint8Array<ArrayBuffer> {
  const bytes = new TextEncoder().encode(JSON.stringify(document, null, 2) + '\n');
  if (bytes.byteLength > SNAPSHOT_LIMITS.jsonBytes) throw new SnapshotError('SNAPSHOT_TOO_LARGE');
  return bytes;
}

export function encodeSnapshot(document: SnapshotDocument): Uint8Array<ArrayBuffer> {
  return encodeDocument(document);
}

export function encodeC6Snapshot(document: C6SnapshotDocument): Uint8Array<ArrayBuffer> {
  if (
    document.formatId !== 'urn:c-viz:current-snapshot:2.0.0' ||
    document.formatVersion !== '2.0.0'
  )
    throw new SnapshotError('SNAPSHOT_UNAVAILABLE');
  return encodeDocument(document);
}

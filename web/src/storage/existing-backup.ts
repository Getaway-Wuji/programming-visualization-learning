import { GO_DB_VERSION } from './go-meta';
import { KOTLIN_DB_VERSION } from './kotlin-meta';
import { CSHARP_DB_VERSION } from './csharp-meta';
import type { C6RecordIdentities } from '../c6-learning';
import { c6LearningRelease } from '../c6-learning/release.generated';
import identities from '../generated/c6-backup-identities.json';
import { createBackupFile } from './backup';
import { readBackupRows } from './backup-store';
import { checkLayout } from './client';
import { StorageError, storageError } from './errors';
import { DB_NAME } from './model';
import { MYSQL_DB_VERSION } from './mysql-meta';

const catalog: C6RecordIdentities = {
  packageRef: c6LearningRelease.packageRef,
  nodes: new Set(identities.nodeIds),
  lessonIds: new Set(identities.lessonIds),
  exercises: new Map(identities.exercises.map((exercise) => [exercise.id, exercise])),
};

/** With no requested version an existing database cannot be upgraded. Abort creation on a missing database. */
async function openExistingArchive(factory: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = factory.open(DB_NAME);
    request.onupgradeneeded = () => {
      request.transaction!.abort();
      reject(new StorageError('S_CONTENT_INCOMPATIBLE'));
    };
    request.onsuccess = () => {
      const db = request.result;
      if (
        ![MYSQL_DB_VERSION, CSHARP_DB_VERSION, GO_DB_VERSION, KOTLIN_DB_VERSION].includes(
          db.version,
        )
      ) {
        db.close();
        reject(new StorageError('S_VERSION_UNKNOWN'));
        return;
      }
      db.onversionchange = () => db.close();
      resolve(db);
    };
    request.onerror = () => reject(storageError(request.error));
  });
}

export async function exportExistingBackup(): Promise<Blob> {
  const factory = globalThis.indexedDB;
  if (!factory) throw new StorageError('S_STORAGE_UNAVAILABLE');
  const db = await openExistingArchive(factory);
  try {
    checkLayout(db);
    return await createBackupFile(await readBackupRows(db), catalog, (a, b) => factory.cmp(a, b));
  } finally {
    db.close();
  }
}

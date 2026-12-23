import {
  assertActiveCourseMeta as assertEarlier,
  assertCsharpMeta,
  type CsharpMeta,
} from './csharp-meta';
import type { Meta } from './model';
import { StorageError } from './errors';

import { supportsCourse, GO_DB_VERSION } from './course-versions';
export { GO_DB_VERSION };
export const GO_STORES = ['goActivities', 'goDrafts'] as const;
export const goCatalogSet = {
  id: 'catalog-set.c-python-java-cpp-rust-mysql-csharp-go',
  version: '1.0.0',
} as const;
export type GoMeta = Omit<CsharpMeta, 'schemaVersion' | 'dbVersion' | 'activeCatalogSetRef'> & {
  schemaVersion: '17.0.0';
  dbVersion: 17;
  activeCatalogSetRef: typeof goCatalogSet;
};
export function toGoMeta(meta: CsharpMeta): GoMeta {
  assertCsharpMeta(meta);
  return {
    ...meta,
    schemaVersion: '17.0.0',
    dbVersion: GO_DB_VERSION,
    activeCatalogSetRef: { ...goCatalogSet },
  };
}
export function assertGoMeta(value: unknown): asserts value is GoMeta {
  if (!value || typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype)
    throw new StorageError('S_RECORD_INVALID');
  const fields = Object.getOwnPropertyDescriptors(value);
  if (Reflect.ownKeys(fields).length !== 8 || Object.values(fields).some((f) => !('value' in f)))
    throw new StorageError('S_RECORD_INVALID');
  const meta = value as GoMeta;
  if (meta.dbVersion !== GO_DB_VERSION || meta.schemaVersion !== '17.0.0')
    throw new StorageError('S_VERSION_UNKNOWN');
  const catalog = meta.activeCatalogSetRef;
  if (
    !catalog ||
    Object.getPrototypeOf(catalog) !== Object.prototype ||
    Reflect.ownKeys(catalog).length !== 2 ||
    Object.getOwnPropertyDescriptor(catalog, 'id')?.value !== goCatalogSet.id ||
    Object.getOwnPropertyDescriptor(catalog, 'version')?.value !== goCatalogSet.version
  )
    throw new StorageError('S_RECORD_INVALID');
  assertCsharpMeta({
    ...meta,
    schemaVersion: '16.0.0',
    dbVersion: 16,
    activeCatalogSetRef: {
      id: 'catalog-set.c-python-java-cpp-rust-mysql-csharp',
      version: '1.0.0',
    },
  });
}
export function assertActiveCourseMeta(
  value: unknown,
): asserts value is Exclude<Meta, import('./model').LegacyMeta> {
  if (
    value &&
    typeof value === 'object' &&
    Object.getOwnPropertyDescriptor(value, 'dbVersion')?.value === GO_DB_VERSION
  )
    assertGoMeta(value);
  else assertEarlier(value);
}
export function queueGoStores(db: IDBDatabase, tx: IDBTransaction, meta: CsharpMeta) {
  if (!supportsCourse(db.version, GO_DB_VERSION) || tx.mode !== 'versionchange')
    throw new StorageError('S_MIGRATION_UNSUPPORTED');
  const next = toGoMeta(meta);
  for (const name of GO_STORES) db.createObjectStore(name);
  tx.objectStore('meta').put(next, 'current');
  return next;
}

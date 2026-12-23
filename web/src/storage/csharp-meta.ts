import {
  assertActiveCourseMeta as assertEarlier,
  assertMysqlMeta,
  type MysqlMeta,
} from './mysql-meta';
import type { Meta } from './model';
import { StorageError } from './errors';

import { CSHARP_DB_VERSION } from './course-versions';
export { CSHARP_DB_VERSION };
export const CSHARP_STORES = ['csharpActivities', 'csharpDrafts'] as const;
export const csharpCatalogSet = {
  id: 'catalog-set.c-python-java-cpp-rust-mysql-csharp',
  version: '1.0.0',
} as const;
export type CsharpMeta = Omit<MysqlMeta, 'schemaVersion' | 'dbVersion' | 'activeCatalogSetRef'> & {
  schemaVersion: '16.0.0';
  dbVersion: 16;
  activeCatalogSetRef: typeof csharpCatalogSet;
};
export function toCsharpMeta(meta: MysqlMeta): CsharpMeta {
  assertMysqlMeta(meta);
  return {
    ...meta,
    schemaVersion: '16.0.0',
    dbVersion: CSHARP_DB_VERSION,
    activeCatalogSetRef: { ...csharpCatalogSet },
  };
}
export function assertCsharpMeta(value: unknown): asserts value is CsharpMeta {
  if (!value || typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype)
    throw new StorageError('S_RECORD_INVALID');
  const fields = Object.getOwnPropertyDescriptors(value);
  if (Reflect.ownKeys(fields).length !== 8 || Object.values(fields).some((f) => !('value' in f)))
    throw new StorageError('S_RECORD_INVALID');
  const meta = value as CsharpMeta;
  if (meta.dbVersion !== CSHARP_DB_VERSION || meta.schemaVersion !== '16.0.0')
    throw new StorageError('S_VERSION_UNKNOWN');
  const catalog = meta.activeCatalogSetRef;
  if (
    !catalog ||
    Object.getPrototypeOf(catalog) !== Object.prototype ||
    Reflect.ownKeys(catalog).length !== 2 ||
    Object.getOwnPropertyDescriptor(catalog, 'id')?.value !== csharpCatalogSet.id ||
    Object.getOwnPropertyDescriptor(catalog, 'version')?.value !== csharpCatalogSet.version
  )
    throw new StorageError('S_RECORD_INVALID');
  assertMysqlMeta({
    ...meta,
    schemaVersion: '15.0.0',
    dbVersion: 15,
    activeCatalogSetRef: { id: 'catalog-set.c-python-java-cpp-rust-mysql', version: '1.0.0' },
  });
}
export function assertActiveCourseMeta(
  value: unknown,
): asserts value is Exclude<Meta, import('./model').LegacyMeta> {
  if (
    value &&
    typeof value === 'object' &&
    Object.getOwnPropertyDescriptor(value, 'dbVersion')?.value === CSHARP_DB_VERSION
  )
    assertCsharpMeta(value);
  else assertEarlier(value);
}
export function queueCsharpStores(db: IDBDatabase, tx: IDBTransaction, meta: MysqlMeta) {
  if (db.version < CSHARP_DB_VERSION || tx.mode !== 'versionchange')
    throw new StorageError('S_MIGRATION_UNSUPPORTED');
  const next = toCsharpMeta(meta);
  for (const name of CSHARP_STORES) db.createObjectStore(name);
  tx.objectStore('meta').put(next, 'current');
  return next;
}

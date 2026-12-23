import { assertActiveCourseMeta as assertEarlier, assertGoMeta, type GoMeta } from './go-meta';
import type { Meta } from './model';
import { StorageError } from './errors';

import { KOTLIN_DB_VERSION } from './course-versions';
export { KOTLIN_DB_VERSION };
export const KOTLIN_STORES = ['kotlinActivities', 'kotlinDrafts'] as const;
export const kotlinCatalogSet = {
  id: 'catalog-set.c-python-java-cpp-rust-mysql-csharp-go-kotlin',
  version: '1.0.0',
} as const;
export type KotlinMeta = Omit<GoMeta, 'schemaVersion' | 'dbVersion' | 'activeCatalogSetRef'> & {
  schemaVersion: '18.0.0';
  dbVersion: 18;
  activeCatalogSetRef: typeof kotlinCatalogSet;
};
export function toKotlinMeta(meta: GoMeta): KotlinMeta {
  assertGoMeta(meta);
  return {
    ...meta,
    schemaVersion: '18.0.0',
    dbVersion: KOTLIN_DB_VERSION,
    activeCatalogSetRef: { ...kotlinCatalogSet },
  };
}
export function assertKotlinMeta(value: unknown): asserts value is KotlinMeta {
  if (!value || typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype)
    throw new StorageError('S_RECORD_INVALID');
  const fields = Object.getOwnPropertyDescriptors(value);
  if (Reflect.ownKeys(fields).length !== 8 || Object.values(fields).some((f) => !('value' in f)))
    throw new StorageError('S_RECORD_INVALID');
  const meta = value as KotlinMeta;
  if (meta.dbVersion !== KOTLIN_DB_VERSION || meta.schemaVersion !== '18.0.0')
    throw new StorageError('S_VERSION_UNKNOWN');
  const catalog = meta.activeCatalogSetRef;
  if (
    !catalog ||
    Object.getPrototypeOf(catalog) !== Object.prototype ||
    Reflect.ownKeys(catalog).length !== 2 ||
    Object.getOwnPropertyDescriptor(catalog, 'id')?.value !== kotlinCatalogSet.id ||
    Object.getOwnPropertyDescriptor(catalog, 'version')?.value !== kotlinCatalogSet.version
  )
    throw new StorageError('S_RECORD_INVALID');
  assertGoMeta({
    ...meta,
    schemaVersion: '17.0.0',
    dbVersion: 17,
    activeCatalogSetRef: {
      id: 'catalog-set.c-python-java-cpp-rust-mysql-csharp-go',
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
    Object.getOwnPropertyDescriptor(value, 'dbVersion')?.value === KOTLIN_DB_VERSION
  )
    assertKotlinMeta(value);
  else assertEarlier(value);
}
export function queueKotlinStores(db: IDBDatabase, tx: IDBTransaction, meta: GoMeta) {
  if (db.version !== KOTLIN_DB_VERSION || tx.mode !== 'versionchange')
    throw new StorageError('S_MIGRATION_UNSUPPORTED');
  const next = toKotlinMeta(meta);
  for (const name of KOTLIN_STORES) db.createObjectStore(name);
  tx.objectStore('meta').put(next, 'current');
  return next;
}

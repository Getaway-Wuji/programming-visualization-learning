// Versions for which all earlier course upgrades must remain available.
export const CSHARP_DB_VERSION = 16;
export const GO_DB_VERSION = 17;
export const KOTLIN_DB_VERSION = 18;
export const CURRENT_DB_VERSION = KOTLIN_DB_VERSION;
export function supportsCourse(version: number, first: number) {
  return Number.isInteger(version) && version >= first && version <= CURRENT_DB_VERSION;
}

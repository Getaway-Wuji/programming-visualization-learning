import profilesText from '../../../shared/contracts/mysql-profiles-1.0.0.json?raw';
import boundaryText from '../../../shared/contracts/mysql-boundary-1.0.0.json?raw';
import type {
  MysqlCell,
  MysqlColumn,
  MysqlProfile,
  MysqlProfileCase,
  MysqlSession,
  MysqlState,
  MysqlTrace,
  MysqlTraceEvidence,
} from './mysql-types';
import { canonicalMysqlJson, mysqlEqual } from './mysql-state';
export * from './mysql-state';

const bundle = JSON.parse(profilesText) as {
  defaultSession: MysqlSession;
  profiles: MysqlProfile[];
};
const profiles = new Map(bundle.profiles.map((profile) => [profile.id, profile]));
export const mysqlProfileIds = Object.freeze([...profiles.keys()]);
export const defaultMysqlSession = () => structuredClone(bundle.defaultSession);
export const mysqlProfile = (id: string) => {
  const profile = profiles.get(id);
  return profile ? structuredClone(profile) : undefined;
};
export const mysqlJudgeSession = (id: string, index: number) => {
  const session = profiles.get(id)?.cases[index]?.session;
  return session ? structuredClone(session) : undefined;
};
function multiset(rows: MysqlCell[][]) {
  return rows.map(canonicalMysqlJson).sort();
}
const paired = new Map(
  Object.entries(JSON.parse(boundaryText) as Record<string, MysqlProfileCase>),
);
export const mysqlBoundary = (id: string) => paired.get(id);
function matchesDatabase(session: MysqlSession, expected: MysqlProfileCase) {
  const tables = session.database.tables;
  const comparableColumns = (columns: MysqlColumn[]) =>
    columns.map((column) => ({ ...column, name: column.name.toLowerCase() }));
  if (
    session.transaction.active !== expected.expectedTransactionActive ||
    tables.length !== expected.expectedDatabase.tables.length ||
    expected.expectedDatabase.tables.some((wanted) => {
      const actual = tables.find((table) => table.name.toLowerCase() === wanted.name.toLowerCase());
      return (
        !actual ||
        !mysqlEqual(comparableColumns(actual.columns), comparableColumns(wanted.columns)) ||
        !mysqlEqual(multiset(actual.rows.map((row) => row.values)), multiset(wanted.rows))
      );
    })
  )
    return false;
  return true;
}

// The evidence comes from the verified session transitions. A final SELECT
// after ROLLBACK cannot show which scores were changed during the transaction.
function rolledBackTarget(
  trace: MysqlTrace,
  expected: MysqlProfileCase,
  update: MysqlProfileCase | undefined,
) {
  if (!update || !mysqlEqual(update.session, expected.session)) return false;
  let reached = false;
  for (const step of trace.steps) {
    if (step.event === 'begin' || step.event === 'commit') reached = false;
    if (step.event === 'rollback' && reached) return true;
    if (step.event === 'update') {
      reached ||= step.changes.some(
        (change) =>
          change.component === 'session' &&
          change.before.transaction.active &&
          change.after.transaction.active &&
          !mysqlEqual(change.before.database, change.after.database) &&
          matchesDatabase(change.after, { ...update, expectedTransactionActive: true }),
      );
    }
  }
  return false;
}

export function mysqlCaseReason(
  state: MysqlState,
  features: readonly string[],
  expected: MysqlProfileCase,
  evidence?: MysqlTraceEvidence,
  trace?: MysqlTrace,
  update?: MysqlProfileCase,
): 'passed' | 'wrong-result' | 'wrong-database' | 'goal-unmet' {
  const actual = state.result,
    wanted = expected.expectedResult;
  if (
    actual.kind !== wanted.kind ||
    actual.affectedRows !== wanted.affectedRows ||
    actual.matchedRows !== wanted.matchedRows ||
    actual.columns.length !== wanted.columns.length ||
    (expected.checkColumnNames && !mysqlEqual(actual.columns, wanted.columns)) ||
    !mysqlEqual(
      expected.ordered ? actual.rows : multiset(actual.rows),
      expected.ordered ? wanted.rows : multiset(wanted.rows),
    )
  )
    return 'wrong-result';
  if (!matchesDatabase(state.session, expected)) return 'wrong-database';
  if (
    expected.requiredFeatures.some((feature) => !features.includes(feature)) ||
    (expected.requiredFeatures.includes('transaction-write') &&
      expected.requiredFeatures.includes('rollback') &&
      (evidence?.rolledBackWrite !== true ||
        (trace !== undefined && !rolledBackTarget(trace, expected, update))))
  )
    return 'goal-unmet';
  return 'passed';
}

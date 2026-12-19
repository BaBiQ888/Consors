import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { lstatSync } from 'node:fs'
import { schemas } from '../backend/dist/infrastructure/storage/config.js'
import { checkSQLite } from '../backend/dist/infrastructure/storage/sqlite-version.js'
import { workPayloads } from '../backend/dist/modules/employees/adapters/work-payloads.js'
import { restoreReviews } from '../backend/dist/modules/employees/adapters/review-sources.js'
import { spaceOf } from '../backend/dist/modules/employees/application/sessions.js'
import { migrateEmployees } from '../backend/dist/modules/employees/adapters/postgres.js'
import { installDutyPostgres } from '../backend/dist/modules/workforce/persistence/postgres.js'
import { installOrganizationPostgres } from '../backend/dist/modules/organization/persistence/schema.js'

const organization = [
  'cloud_users',
  'cloud_sessions',
  'cloud_snapshots',
  'cloud_devices',
  'cloud_writers',
  'cloud_history',
  'cloud_attempts',
  'inspections',
  'm40_jobs',
  'co_work',
  'co_members',
  'co_invites',
  'co_events',
  'co_drafts',
  'org59',
  'org59_units',
  'org59_members',
  'org59_invites',
  'org59_events',
  'm60_nodes',
  'm60_jobs',
  'billing61_accounts',
  'billing61_usage',
  'billing61_receipts',
  'billing61_events',
]
const layout = {
  hosted: [installOrganizationPostgres, organization],
  cloud: [installOrganizationPostgres, organization],
  employees: [
    migrateEmployees,
    [
      'm72_state',
      'employee_spaces',
      'employee_sessions',
      'employee_events',
      'employee_removed',
      'employee_experience',
      'employee_memory_versions',
      'employee_memory',
      'employee_work_status',
    ],
  ],
  duty: [installDutyPostgres, ['runs', 'limits', 'schedules', 'watch_checks', 'team_runs']],
}
const quote = (name) => '"' + name.replaceAll('"', '""') + '"'

// Only copy known base tables, streaming one source record at a time. Never
// execute DDL from a backup. Generated columns and budget projections rebuild.
function copyTable(source, target, table, legacyMemory) {
  const columns = source
    .prepare('PRAGMA table_info(' + table + ')')
    .all()
    .map((c) => c.name)
  const fields = target
    .prepare(
      `SELECT column_name AS name, is_identity AS identity
    FROM information_schema.columns WHERE table_schema=current_schema() AND table_name=?
    AND is_generated='NEVER' ORDER BY ordinal_position`,
    )
    .all(table)
  const position = fields.some((c) => c.name === 'rowid' && c.identity === 'YES')
  // Only v1/v2 employee memories predate layers. Let their target column
  // take its default. Reject a v3 backup missing the classification.
  const names = fields
    .filter((c) => c.name !== 'rowid' && !(legacyMemory && c.name === 'layer'))
    .map((c) => c.name)
  const from = names.map((c) => columns.find((s) => s.toLowerCase() === c.toLowerCase()))
  if (!names.length || from.includes(undefined) || new Set(from).size !== columns.length)
    throw Error('源表字段与目标版本不一致 ' + table)
  if (position) {
    names.push('rowid')
    from.push('rowid')
  }
  const query =
    'SELECT ' + from.map(quote).join(',') + ' FROM ' + table + (position ? ' ORDER BY rowid' : '')
  const write = target.prepare(
    'INSERT INTO ' +
      table +
      '(' +
      names.map(quote).join(',') +
      ') VALUES(' +
      names.map(() => '?').join(',') +
      ')',
  )
  let count = 0
  for (const row of source.prepare(query).iterate()) {
    if (position && (!Number.isSafeInteger(row.rowid) || row.rowid < 1))
      throw Error('源记录游标无效。')
    const values = from.map((name) => row[name])
    if (values.some((v) => typeof v === 'string' && v.includes('\0')))
      throw Error('源记录包含不支持的字符。')
    if (write.run(...values).changes !== 1) throw Error('迁移行数异常。')
    count++
  }
  if (target.prepare('SELECT count(*) AS n FROM ' + table).get().n !== count)
    throw Error('迁移结果不一致。')
  if (position && count) {
    target
      .prepare("SELECT setval(pg_get_serial_sequence(?, 'rowid'), max(rowid)) FROM " + table)
      .get(table)
  }
  return count
}

// A matching row count cannot prove that compressed bodies, task references
// and their spaces still agree. Read back one target snapshot at a time inside
// the import transaction. Never open a runtime or advance a pending action.
function verifyEmployeePayloads(source, db) {
  const snapshots = source.prepare('SELECT scope,body FROM m72_state ORDER BY rowid')
  const target = db.prepare('SELECT body FROM m72_state WHERE scope=?')
  const payloads = workPayloads(db)
  let used = 0
  try {
    for (const { scope, body } of snapshots.iterate()) {
      if (target.get(scope)?.body !== body) throw Error()
      const pair = JSON.parse(scope)
      const snapshot = JSON.parse(body)
      if (!Array.isArray(pair) || pair.length !== 2 || JSON.stringify(pair) !== scope ||
          !pair.every((id) => typeof id === 'string' && id) || snapshot.company !== pair[1])
        throw Error()
      used += payloads.restore(spaceOf(scope), snapshot)
      restoreReviews(snapshot.tasks)
    }
    if (db.prepare('SELECT count(*) AS n FROM employee_work_payloads').get().n !== used)
      throw Error()
  } catch {
    throw Error('员工工作正文或引用核验失败，请核对完整备份。')
  }
}

function copyDomain(source, db, domain) {
  const [install, base] = layout[domain]
  source.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON; BEGIN')
  const employees = domain === 'employees'
  checkSQLite(source, employees ? 3 : 1)
  const version = source.prepare('PRAGMA user_version').get().user_version
  const split = employees && version >= 2
  const tables = split ? [...base, 'employee_work_payloads'] : base
  // The employee layout since v2 has this derived table. Require its presence
  // in the backup, but rebuild from validated work orders at service startup.
  const expected = split ? [...tables, 'employee_entry_index'] : tables
  const actual = source
    .prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%'")
    .all()
  if (actual.length !== expected.length || actual.some(({ name }) => !expected.includes(name)))
    throw Error('源库表与版本不符，请核对完整备份及存储格式。')
  if (
    source.prepare('PRAGMA quick_check').get().quick_check !== 'ok' ||
    source.prepare('PRAGMA foreign_key_check').get()
  )
    throw Error('源库完整性检查失败。')
  if (
    db
      .prepare(
        `SELECT 1 FROM pg_catalog.pg_class WHERE relnamespace=current_schema()::regnamespace LIMIT 1`,
      )
      .get()
  )
    throw Error('目标存储域必须为空。')
  install(db)
  let rows = 0
  for (const name of tables) rows += copyTable(source, db, name, name === 'employee_memory' && version < 3)
  if (employees) verifyEmployeePayloads(source, db)
  return { domain, tables: tables.length, rows }
}

// Call with a dedicated importing connection. All office domains share ONE
// database transaction, even though they use separate schemas at runtime.
export function importStorage(db, directory, only, prefix = '') {
  if (prefix && !/^test_[a-f0-9]{20}_$/.test(prefix)) throw Error('测试命名空间无效。')
  const domains = only ? ['hosted'] : ['cloud', 'employees', 'duty']
  const report = []
  db.exec('BEGIN')
  try {
    for (const domain of domains) {
      const schema = prefix + schemas[domain]
      if (!db.prepare('SELECT pg_try_advisory_xact_lock(187416,hashtext(?)) AS ok').get(schema).ok)
        throw Error('目标正在运行。')
      db.exec('CREATE SCHEMA IF NOT EXISTS ' + schema + '; SET LOCAL search_path TO ' + schema)
      if (db.prepare('SELECT current_schema() AS scope').get().scope !== schema)
        throw Error('存储域不可用。')
      const file = join(directory, (domain === 'employees' ? 'harness' : domain) + '.sqlite')
      for (const suffix of ['', '-wal', '-shm', '-journal']) {
        const stat = lstatSync(file + suffix, { throwIfNoEntry: false })
        if (stat && (!stat.isFile() || stat.nlink !== 1)) throw Error('源库文件无效。')
      }
      const source = new DatabaseSync(file, { readOnly: true })
      try {
        report.push(copyDomain(source, db, domain))
      } finally {
        source.close()
      }
    }
    db.exec('COMMIT')
    return report
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { lstatSync } from 'node:fs'
import { schemas } from '../backend/infrastructure/storage/config.mjs'
import { checkSQLite } from '../backend/infrastructure/storage/sqlite-version.mjs'
import { migrateEmployees } from '../backend/modules/employees/adapters/postgres.mjs'
import { installDutyPostgres } from '../backend/modules/workforce/persistence/postgres.mjs'
import { installOrganizationPostgres } from '../backend/modules/organization/persistence/schema.mjs'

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
function copyTable(source, target, table) {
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
  const names = fields.filter((c) => c.name !== 'rowid').map((c) => c.name)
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

function copyDomain(source, db, domain) {
  const [install, tables] = layout[domain]
  checkSQLite(source)
  source.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON; BEGIN')
  const actual = source
    .prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%'")
    .all()
  if (actual.length !== tables.length || actual.some(({ name }) => !tables.includes(name)))
    throw Error('请先将源库升级至完整 M79 格式。')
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
  for (const name of tables) rows += copyTable(source, db, name)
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

import type { Database } from '../../../infrastructure/storage/database.ts'
import type {
  BillingAccount,
  LedgerRepository,
  MeteredJob,
  UsageSummary,
} from '../domain/billing.ts'
import { required, transaction } from './transaction.ts'
export function ledgerStore(db: Database): LedgerRepository {
  if (db.dialect !== 'postgres')
    db.exec(`
 CREATE TABLE IF NOT EXISTS billing61_accounts(
 tenant TEXT PRIMARY KEY, started INTEGER NOT NULL, profile TEXT, order_id TEXT UNIQUE, session_id TEXT UNIQUE,
 created INTEGER, actor TEXT, subscription TEXT UNIQUE, customer TEXT UNIQUE, state TEXT NOT NULL DEFAULT 'trial',
 starts INTEGER, ends INTEGER, cancel INTEGER NOT NULL DEFAULT 0, version INTEGER NOT NULL DEFAULT 0);
 CREATE TABLE IF NOT EXISTS billing61_usage(
 tenant TEXT NOT NULL, job TEXT NOT NULL, actor TEXT NOT NULL, completed INTEGER NOT NULL,
 subscription TEXT, cycle INTEGER, cents INTEGER NOT NULL, ref TEXT UNIQUE, attempt INTEGER, sent INTEGER,
 PRIMARY KEY(tenant,job), FOREIGN KEY(tenant) REFERENCES billing61_accounts(tenant));
 CREATE INDEX IF NOT EXISTS billing61_month ON billing61_usage(tenant,completed);
 CREATE INDEX IF NOT EXISTS billing61_cycle ON billing61_usage(tenant,subscription,cycle);
 CREATE INDEX IF NOT EXISTS billing61_pending
 ON billing61_usage(tenant,subscription,cycle,completed,ref,attempt)
 WHERE cents>0 AND sent IS NULL;
 CREATE TABLE IF NOT EXISTS billing61_receipts(
 id TEXT PRIMARY KEY,tenant TEXT NOT NULL REFERENCES billing61_accounts(tenant), paid INTEGER NOT NULL, cents INTEGER NOT NULL);
 CREATE INDEX IF NOT EXISTS billing61_paid ON billing61_receipts(tenant,paid);
 CREATE TABLE IF NOT EXISTS billing61_events(id TEXT PRIMARY KEY, at INTEGER NOT NULL);
 `)
  const month =
    db.dialect === 'postgres'
      ? "to_char(to_timestamp(completed/1000.0) AT TIME ZONE 'UTC','YYYY-MM')"
      : "strftime('%Y-%m',completed/1000,'unixepoch')"
  const row = (tenant: string) =>
    db.prepare<BillingAccount>('SELECT * FROM billing61_accounts WHERE tenant=?').get(tenant)
  function account(tenant: string, now: number) {
    db.prepare(
      'INSERT INTO billing61_accounts(tenant,started) VALUES (?,?) ON CONFLICT(tenant) DO NOTHING',
    ).run(tenant, now)
    return required(row(tenant))
  }
  function cycleCount(a: BillingAccount) {
    return required(
      db
        .prepare<{ count: number }>(
          'SELECT count(*) AS count FROM billing61_usage WHERE tenant=? AND subscription=? AND cycle=?',
        )
        .get(a.tenant, a.subscription, a.starts),
    ).count
  }
  function clearOrder(a: BillingAccount) {
    db.prepare(
      `UPDATE billing61_accounts SET order_id=NULL,session_id=NULL,state='trial',profile=NULL,version=version+1 WHERE tenant=? AND state='pending' AND order_id=?`,
    ).run(a.tenant, a.order_id)
  }

  return {
    row,
    account,
    cycleCount,
    clearOrder,
    write: (work) => transaction(db, work),
    insertUsage({ tenant, job, user, now, subscription, cycle, cents, ref }) {
      const result = db
        .prepare(
          `INSERT INTO billing61_usage(tenant,job,actor,completed,subscription,cycle,cents,ref)
 VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(tenant,job) DO NOTHING`,
        )
        .run(tenant, job, user, now, subscription, cycle, cents, ref)
      return result.changes === 1
    },
    batch(a, cutoff) {
      return db
        .prepare<MeteredJob>(
          'SELECT ref,completed,attempt FROM billing61_usage WHERE tenant=? AND subscription=? AND cycle=? AND cents>0 AND sent IS NULL AND (attempt IS NULL OR attempt>?) ORDER BY completed,ref LIMIT 10',
        )
        .all(a.tenant, a.subscription, a.starts, cutoff)
    },
    usageSummary(a, start, now, cutoff) {
      const units = required(
        db
          .prepare<{ n: number }>(
            'SELECT count(*) AS n FROM billing61_usage WHERE tenant=? AND completed>=? AND completed<=?',
          )
          .get(a.tenant, start, now),
      ).n
      const pending = required(
        db
          .prepare<{ n: number }>(
            `SELECT count(*) AS n FROM billing61_usage WHERE tenant=? AND cents>0 AND sent IS NULL`,
          )
          .get(a.tenant),
      ).n
      const ready = a.subscription
        ? required(
            db
              .prepare<{ n: number }>(
                `SELECT count(*) AS n FROM billing61_usage WHERE tenant=? AND subscription=? AND cycle=? AND cents>0 AND sent IS NULL AND (attempt IS NULL OR attempt>?)`,
              )
              .get(a.tenant, a.subscription, a.starts, cutoff),
          ).n
        : 0
      const receipts = db
        .prepare<UsageSummary['receipts'][number]>(
          'SELECT paid,cents FROM billing61_receipts WHERE tenant=? ORDER BY paid DESC LIMIT 12',
        )
        .all(a.tenant)
      const history = db
        .prepare<UsageSummary['history'][number]>(
          `SELECT ${month} AS period, count(*) AS units, sum(cents) AS "excessCents", count(sent) AS sent
 FROM billing61_usage WHERE tenant=? GROUP BY period ORDER BY period DESC LIMIT 24`,
        )
        .all(a.tenant)

      return { units, pending, ready, receipts, history }
    },
    startOrder(tenant, profile, order, now, user) {
      db.prepare(
        `UPDATE billing61_accounts SET profile=?, order_id=?, created=?, actor=?, state='pending',
 session_id=NULL, subscription=NULL,customer=NULL,starts=NULL,ends=NULL,cancel=0,version=version+1 WHERE tenant=?`,
      ).run(profile, order, now, user, tenant)

      return required(row(tenant))
    },
    attachSession(a, session) {
      return (
        db
          .prepare(
            "UPDATE billing61_accounts SET session_id=? WHERE tenant=? AND state='pending' AND order_id=? AND (session_id IS NULL OR session_id=?)",
          )
          .run(session, a.tenant, a.order_id, session).changes === 1
      )
    },
    usedElsewhere(a, sub, customer, session) {
      return !!db
        .prepare(
          'SELECT 1 FROM billing61_accounts WHERE tenant<>? AND (subscription=? OR customer=? OR session_id=?)',
        )
        .get(a.tenant, sub, customer, session)
    },
    updateAccount(a, sub, customer, session, details) {
      db.prepare(
        `UPDATE billing61_accounts SET subscription=?,customer=?,session_id=?,starts=?,ends=?,cancel=?,state=?,version=version+1 WHERE tenant=?`,
      ).run(
        sub,
        customer,
        session,
        details.start,
        details.end,
        details.cancel,
        details.status,
        a.tenant,
      )
    },
    claimUsage(a, ref, now, cutoff) {
      return (
        db
          .prepare(
            'UPDATE billing61_usage SET attempt=coalesce(attempt,?) WHERE tenant=? AND subscription=? AND cycle=? AND ref=? AND sent IS NULL AND (attempt IS NULL OR attempt>?)',
          )
          .run(now, a.tenant, a.subscription, a.starts, ref, cutoff).changes === 1
      )
    },
    sent(tenant, ref, now) {
      db.prepare('UPDATE billing61_usage SET sent=? WHERE tenant=? AND ref=? AND sent IS NULL').run(
        now,
        tenant,
        ref,
      )
    },
    seen: (id) => !!db.prepare('SELECT 1 FROM billing61_events WHERE id=?').get(id),
    byOrder: (id) =>
      db.prepare<BillingAccount>('SELECT * FROM billing61_accounts WHERE order_id=?').get(id),
    bySubscription: (id) =>
      db.prepare<BillingAccount>('SELECT * FROM billing61_accounts WHERE subscription=?').get(id),
    receipt: (id) =>
      db
        .prepare<{ tenant: string; cents: number; paid: number }>(
          'SELECT tenant,cents,paid FROM billing61_receipts WHERE id=?',
        )
        .get(id),
    addReceipt(id, tenant, paid, cents) {
      db.prepare('INSERT INTO billing61_receipts VALUES (?,?,?,?) ON CONFLICT(id) DO NOTHING').run(
        id,
        tenant,
        paid,
        cents,
      )
    },
    recordEvent(id, now) {
      db.prepare('INSERT INTO billing61_events VALUES (?,?)').run(id, now)
    },
  }
}

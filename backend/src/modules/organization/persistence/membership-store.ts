import type { Database } from '../../../infrastructure/storage/database.ts'
import type {
  Member,
  MembershipList,
  MembershipRepository,
  Role,
  AssignableRole,
  Tenant,
  TenantDetails,
  TenantMembership,
  Unit,
  Invitation,
} from '../domain/membership.ts'
import { required, transaction } from './transaction.ts'
export function membershipStore(db: Database, clock: () => number): MembershipRepository {
  if (db.dialect !== 'postgres')
    db.exec(`
    CREATE TABLE IF NOT EXISTS org59 (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, version INTEGER NOT NULL, created INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS org59_units (
      tenant TEXT NOT NULL REFERENCES org59(id), id TEXT NOT NULL,
      name TEXT NOT NULL, parent TEXT,
      PRIMARY KEY(tenant,id), UNIQUE(tenant,name),
      FOREIGN KEY(tenant,parent) REFERENCES org59_units(tenant,id)
    );
    CREATE TABLE IF NOT EXISTS org59_members (
      tenant TEXT NOT NULL REFERENCES org59(id), user TEXT NOT NULL REFERENCES cloud_users(id),
      role TEXT NOT NULL CHECK(role IN ('owner','admin','operator','viewer','finance')),
      department TEXT, joined INTEGER NOT NULL,
      PRIMARY KEY(tenant,user),
      FOREIGN KEY(tenant,department) REFERENCES org59_units(tenant,id)
    );
    CREATE UNIQUE INDEX IF NOT EXISTS org59_single_owner ON org59_members(tenant) WHERE role='owner';
    CREATE INDEX IF NOT EXISTS org59_for_user ON org59_members(user);
    CREATE TABLE IF NOT EXISTS org59_invites (
      id TEXT PRIMARY KEY, tenant TEXT NOT NULL REFERENCES org59(id),
      issuer TEXT NOT NULL, target TEXT NOT NULL REFERENCES cloud_users(id),
      role TEXT NOT NULL CHECK(role IN ('admin','operator','viewer','finance')),
      department TEXT, expires INTEGER NOT NULL,
      UNIQUE(tenant,target),
      FOREIGN KEY(tenant,issuer) REFERENCES org59_members(tenant,user) ON DELETE CASCADE,
      FOREIGN KEY(tenant,department) REFERENCES org59_units(tenant,id)
    );
    CREATE INDEX IF NOT EXISTS org59_recipient ON org59_invites(target,expires);
    CREATE TABLE IF NOT EXISTS org59_events (
      tenant TEXT NOT NULL REFERENCES org59(id), seq INTEGER NOT NULL, at INTEGER NOT NULL,
      actor TEXT NOT NULL REFERENCES cloud_users(id), action TEXT NOT NULL,
      subject TEXT REFERENCES cloud_users(id), beforeRole TEXT, afterRole TEXT,
      PRIMARY KEY(tenant,seq)
    );
  `)

  function member(user: string, tenant: string) {
    return db
      .prepare<Member>('SELECT role,department FROM org59_members WHERE tenant=? AND "user"=?')
      .get(tenant, user)
  }
  function record(
    tenant: string,
    actor: string,
    action: string,
    subject: string | null = null,
    from: Role | null = null,
    to: Role | null = null,
  ) {
    // Sequence numbers and retention are tenant-local. Do not persist
    // department names, free-form notes, material, amounts or credentials.
    const { seq } = required(
      db
        .prepare<{ seq: number }>(
          'SELECT coalesce(max(seq),0)+1 AS seq FROM org59_events WHERE tenant=?',
        )
        .get(tenant),
    )
    db.prepare('INSERT INTO org59_events VALUES (?,?,?,?,?,?,?,?)').run(
      tenant,
      seq,
      clock(),
      actor,
      action,
      subject,
      from,
      to,
    )
    if (seq > 500)
      db.prepare('DELETE FROM org59_events WHERE tenant=? AND seq<=?').run(tenant, seq - 500)
  }
  function assign(user: string, tenant: string, role: Role, department: string | null) {
    db.prepare(
      'INSERT INTO org59_members(tenant,"user",role,department,joined) VALUES (?,?,?,?,?)',
    ).run(tenant, user, role, department, clock())
  }
  function change(tenant: string) {
    db.prepare('UPDATE org59 SET version=version+1 WHERE id=?').run(tenant)
  }

  function list(user: string) {
    const tenants = db
      .prepare<TenantMembership>(
        `SELECT t.id,t.name,t.version,m.role
      FROM org59 t JOIN org59_members m ON t.id=m.tenant
      WHERE m."user"=? ORDER BY t.created DESC,t.rowid DESC`,
      )
      .all(user)
    const invitations = db
      .prepare<MembershipList['invitations'][number]>(
        `SELECT i.id,t.name,i.role,i.expires,u.display AS inviter
      FROM org59_invites i JOIN org59 t ON t.id=i.tenant JOIN cloud_users u ON i.issuer=u.id
      WHERE i.target=? AND i.expires>? ORDER BY i.expires DESC`,
      )
      .all(user, clock())
    return { tenants, invitations }
  }

  function details(tenant: string, manage: boolean) {
    const org = required(
      db.prepare<Tenant>('SELECT id,name,version FROM org59 WHERE id=?').get(tenant),
    )
    const departments = db
      .prepare<Unit>('SELECT id,name,parent FROM org59_units WHERE tenant=? ORDER BY rowid')
      .all(tenant)
    const members = db
      .prepare<TenantDetails['members'][number]>(
        `SELECT u.display AS username,m.role,m.department,m.joined
      FROM org59_members m JOIN cloud_users u ON m."user"=u.id WHERE m.tenant=? ORDER BY m.joined,m.rowid`,
      )
      .all(tenant)
    const pending = manage
      ? db
          .prepare<TenantDetails['pending'][number]>(
            `SELECT i.id,u.display AS username,i.role,i.department,i.expires
      FROM org59_invites i JOIN cloud_users u ON i.target=u.id
      WHERE i.tenant=? AND i.expires>? ORDER BY i.expires`,
          )
          .all(tenant, clock())
      : []
    const events = manage
      ? db
          .prepare<TenantDetails['events'][number]>(
            `SELECT e.seq,e.at,a.display AS actor,e.action,s.display AS subject,e."beforeRole",e."afterRole"
      FROM org59_events e JOIN cloud_users a ON e.actor=a.id LEFT JOIN cloud_users s ON e.subject=s.id
      WHERE e.tenant=? ORDER BY e.seq DESC LIMIT 500`,
          )
          .all(tenant)
      : []

    return { org, departments, members, pending, events }
  }
  return {
    run: (work, read) => transaction(db, work, { readOnly: read }),
    member,
    record,
    assign,
    change,
    list,
    details,
    userByAccount: (key) =>
      db.prepare<{ id: string }>('SELECT id FROM cloud_users WHERE account=?').get(key),
    isUser: (id) => !!db.prepare('SELECT 1 FROM cloud_users WHERE id=?').get(id),
    tenantCount: (user) =>
      required(
        db
          .prepare<{ n: number }>('SELECT count(*) AS n FROM org59_members WHERE "user"=?')
          .get(user),
      ).n,
    hasUnit: (tenant, id) =>
      !!db.prepare('SELECT 1 FROM org59_units WHERE tenant=? AND id=?').get(tenant, id),
    units: (tenant) =>
      db.prepare<Unit>('SELECT id,parent,name FROM org59_units WHERE tenant=?').all(tenant),
    unitOccupied: (tenant, id) =>
      !!(
        db.prepare('SELECT 1 FROM org59_members WHERE tenant=? AND department=?').get(tenant, id) ||
        db.prepare('SELECT 1 FROM org59_invites WHERE tenant=? AND department=?').get(tenant, id)
      ),
    removeUnit(tenant, id) {
      db.prepare('DELETE FROM org59_units WHERE tenant=? AND id=?').run(tenant, id)
    },
    createUnit(tenant, id, label, parent) {
      db.prepare('INSERT INTO org59_units(tenant,id,name,parent) VALUES (?,?,?,?)').run(
        tenant,
        id,
        label,
        parent,
      )
    },
    updateUnit(tenant, id, label, parent) {
      db.prepare('UPDATE org59_units SET parent=?,name=? WHERE tenant=? AND id=?').run(
        parent,
        label,
        tenant,
        id,
      )
    },
    invitation(invitation, owner) {
      return db
        .prepare<Invitation>('SELECT * FROM org59_invites WHERE id=? AND target=? AND expires>?')
        .get(invitation, owner, clock())
    },
    decide(tenant, invitation, owner) {
      db.prepare('DELETE FROM org59_invites WHERE tenant=? AND id=? AND target=?').run(
        tenant,
        invitation,
        owner,
      )
    },
    create(id, label) {
      db.prepare('INSERT INTO org59(id,name,version,created) VALUES (?,?,1,?)').run(
        id,
        label,
        clock(),
      )
    },
    version: (tenant) =>
      required(db.prepare<{ version: number }>('SELECT version FROM org59 WHERE id=?').get(tenant))
        .version,
    expire(tenant) {
      db.prepare('DELETE FROM org59_invites WHERE tenant=? AND expires<=?').run(tenant, clock())
    },
    cancelIssued(tenant, user) {
      db.prepare('DELETE FROM org59_invites WHERE tenant=? AND issuer=?').run(tenant, user)
    },
    removeMember(tenant, user) {
      db.prepare('DELETE FROM org59_members WHERE tenant=? AND "user"=?').run(tenant, user)
    },
    pending(tenant, invitation) {
      return db
        .prepare<{ role: AssignableRole; target: string }>(
          'SELECT role,target FROM org59_invites WHERE tenant=? AND id=?',
        )
        .get(tenant, invitation)
    },
    cancel(tenant, invitation) {
      db.prepare('DELETE FROM org59_invites WHERE tenant=? AND id=?').run(tenant, invitation)
    },
    invited: (tenant, target) =>
      !!db.prepare('SELECT 1 FROM org59_invites WHERE tenant=? AND target=?').get(tenant, target),
    size(tenant) {
      return required(
        db
          .prepare<{ n: number }>(
            `SELECT
          (SELECT count(*) FROM org59_members WHERE tenant=?)+
          (SELECT count(*) FROM org59_invites WHERE tenant=?) AS n`,
          )
          .get(tenant, tenant),
      ).n
    },
    invitationCount(target) {
      return required(
        db
          .prepare<{ n: number }>(
            'SELECT count(*) AS n FROM org59_invites WHERE target=? AND expires>?',
          )
          .get(target, clock()),
      ).n
    },
    invite(id, tenant, owner, target, role, department, expires) {
      db.prepare('INSERT INTO org59_invites VALUES (?,?,?,?,?,?,?)').run(
        id,
        tenant,
        owner,
        target,
        role,
        department,
        expires,
      )
    },
    updateMember(tenant, target, role, dept) {
      db.prepare('UPDATE org59_members SET role=?,department=? WHERE tenant=? AND "user"=?').run(
        role,
        dept,
        tenant,
        target,
      )
    },
  }
}

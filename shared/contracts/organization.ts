// Organization roles on the sync station. The browser labels, the server's
// permission table and the database CHECK constraints all enumerate this set;
// the first two are typed against it, the constraints are kept in step by hand.
export type OrganizationRole = 'owner' | 'admin' | 'operator' | 'finance' | 'viewer'
export type AssignableRole = Exclude<OrganizationRole, 'owner'>

// Optional driver surface used by the pinned-session adapter.
declare module 'pg' {
  interface Types {
    getTypeParser(oid: number, format?: string): (value: string) => unknown
  }
  export interface PoolClient {
    on(event: 'error' | 'end', listener: () => void): void
    once(event: 'end', listener: () => void): void
    query(sql: string, values?: readonly unknown[]): Promise<{
      rows: Record<string, unknown>[]
      rowCount: number | null
    }>
    release(destroy: boolean): void
  }
  class Pool {
    constructor(options: {
      host: string
      database: string
      port: number
      user: string
      password: string
      max: number
      types: Types
      allowExitOnIdle: boolean
    })
    connect(): Promise<PoolClient>
    on(event: 'error', listener: () => void): void
    end(): Promise<void>
  }
  const pg: { Pool: typeof Pool; types: Types }
  export default pg
}

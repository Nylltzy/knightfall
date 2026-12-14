import { Database } from 'bun:sqlite'

/** In-memory SQLite behind the slice of the D1 API the worker uses, for route tests. */
export function createTestD1(): { db: D1Database; sqlite: Database } {
  const sqlite = new Database(':memory:')
  const prepared = (sql: string, bindings: unknown[] = []): D1PreparedStatement =>
    ({
      bind(...values: unknown[]) {
        return prepared(sql, values)
      },
      async first<T>() {
        return (sqlite.query(sql).get(...(bindings as never[])) as T | null) ?? null
      },
      async all<T>() {
        const results = sqlite.query(sql).all(...(bindings as never[])) as T[]
        return { results, success: true, meta: {} }
      },
      async run() {
        const res = sqlite.query(sql).run(...(bindings as never[]))
        return { results: [], success: true, meta: { changes: res.changes } }
      },
      __exec() {
        return sqlite.query(sql).run(...(bindings as never[]))
      },
    }) as unknown as D1PreparedStatement
  const db = {
    prepare: (sql: string) => prepared(sql),
    async batch(statements: D1PreparedStatement[]) {
      const out: unknown[] = []
      sqlite.transaction(() => {
        for (const stmt of statements) {
          out.push((stmt as unknown as { __exec: () => unknown }).__exec())
        }
      })()
      return out.map(() => ({ results: [], success: true, meta: {} }))
    },
  } as unknown as D1Database
  return { db, sqlite }
}

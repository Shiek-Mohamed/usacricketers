/**
 * Provider-aware case-insensitive search helpers.
 *
 * The app runs on SQLite in dev and PostgreSQL in production (the Dockerfile
 * swaps the prisma datasource provider at build time). Prisma's
 * `mode: "insensitive"` makes `contains` case-insensitive on Postgres (it
 * maps to ILIKE) but is NOT supported on SQLite — passing it throws a
 * PrismaClientValidationError at runtime. SQLite's plain `LIKE` is already
 * case-insensitive for ASCII, so no special handling is needed there.
 *
 * Use `ci()` wherever a user-supplied search query (or any string that should
 * match case-insensitively) is passed to a Prisma `contains` filter, so search
 * behaves consistently on both providers. Without this, production (Postgres)
 * search is case-SENSITIVE — a query for "Cricket" misses articles containing
 * "cricket" (lowercase) and vice versa.
 */

/** True when the runtime DATABASE_URL points at PostgreSQL (production on
 *  Fly). Dev uses a `file:` SQLite URL. */
const isPostgres = (process.env.DATABASE_URL ?? "").startsWith("postgres")

/** Build a case-insensitive `contains` string filter for a Prisma `where`
 *  clause. Adds `mode: "insensitive"` on Postgres (ILIKE); plain `contains`
 *  on SQLite (LIKE — already CI for ASCII).
 *
 *  The explicit return type `{ contains: string; mode?: "insensitive" }` is
 *  structurally assignable to both the Postgres `StringFilter` (which has
 *  `mode?: 'default' | 'insensitive'`) and the SQLite `StringFilter` (which
 *  omits `mode`) — an extra optional property is allowed on non-literal
 *  assignments, so this typechecks against either generated client. */
export function ci(value: string): { contains: string; mode?: "insensitive" } {
  return isPostgres
    ? { contains: value, mode: "insensitive" }
    : { contains: value }
}

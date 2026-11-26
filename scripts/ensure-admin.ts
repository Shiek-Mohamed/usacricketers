/**
 * One-time / boot-time admin account provisioning.
 *
 * Reads ADMIN_EMAIL + ADMIN_PASSWORD from the environment (set as Fly
 * secrets). If both are present, upserts the SiteAdmin row:
 *   - creates it if missing
 *   - resets the passwordHash if it already exists (so rotating the
 *     ADMIN_PASSWORD secret on Fly + a redeploy changes the password)
 *
 * Idempotent + non-fatal. If the env vars are unset, it no-ops (the existing
 * admin — if any — is left untouched). This keeps credentials OUT of the image
 * (no hardcoded passwords) while guaranteeing the operator can always log in.
 *
 * Run with: `bun scripts/ensure-admin.ts`
 */
import { PrismaClient } from "@prisma/client"
import { randomBytes, scryptSync } from "crypto"

const db = new PrismaClient()

function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex")
  const hash = scryptSync(password, salt, 64).toString("hex")
  return `${salt}:${hash}`
}

async function main() {
  const email = (process.env.ADMIN_EMAIL || "").trim()
  const password = process.env.ADMIN_PASSWORD || ""

  if (!email || !password) {
    console.log("📍 ensure-admin: ADMIN_EMAIL/ADMIN_PASSWORD not set — skipping (existing admin left as-is)")
    return
  }

  console.log(`📍 ensure-admin: upserting admin "${email}"...`)
  const existing = await db.siteAdmin.findUnique({ where: { email } })
  if (existing) {
    // Reset password + ensure active. Preserves the id + name.
    await db.siteAdmin.update({
      where: { email },
      data: { passwordHash: hashPassword(password), active: true },
    })
    console.log(`    ✓ Reset password for existing admin "${email}"`)
  } else {
    await db.siteAdmin.create({
      data: {
        email,
        passwordHash: hashPassword(password),
        name: "Site Admin",
        active: true,
      },
    })
    console.log(`    ✓ Created admin "${email}"`)
  }

  const total = await db.siteAdmin.count()
  console.log(`    ✓ Total admin accounts: ${total}`)
}

main()
  .catch((e) => {
    console.error("❌ ensure-admin failed:", e)
    process.exit(0) // non-fatal — don't block app boot
  })
  .finally(async () => {
    await db.$disconnect()
  })

/**
 * One-time, collision-safe, idempotent re-numbering of all staff_code values to TEMP-0001..TEMP-NNNN.
 *
 * - Ordered deterministically by `id ASC` (oldest/earliest staff get lower numbers, newest get higher).
 * - Guarded by `audit_logs` (`action = 'TEMP_CODE_RENUMBER_V1'`) so it runs strictly once and never
 *   re-shuffles staff codes on subsequent restarts.
 * - Uses a 2-phase transaction (__MIG_<id> -> TEMP-XXXX) so MySQL's UNIQUE index on staff_code never collides.
 * - Saves a reference CSV mapping (old_code -> new_code) to /app/database/temp_code_migration_map.csv
 *   and logs the migration in audit_logs for full Payroll/Audit traceability.
 */
const fs = require("fs");
const path = require("path");
const { PrismaClient } = require("@prisma/client");

const resolvedDbUrl = process.env.DATABASE_URL?.includes("dvla_nss_portal")
  ? process.env.DATABASE_URL.replace("dvla_nss_portal", "tempstaff_db")
  : process.env.DATABASE_URL;

const prisma = new PrismaClient({
  datasources: resolvedDbUrl ? { db: { url: resolvedDbUrl } } : undefined,
});

function formatTempCode(num) {
  const digits = num >= 10000 ? String(num) : String(num).padStart(4, "0");
  return `TEMP-${digits}`;
}

async function main() {
  const alreadyDone = await prisma.auditLog.findFirst({
    where: { action: "TEMP_CODE_RENUMBER_V1" },
    select: { id: true, created_at: true },
  });

  if (alreadyDone) {
    console.log("ℹ️  TEMP code re-numbering (TEMP_CODE_RENUMBER_V1) already completed — skipping.");
    return;
  }

  const allStaff = await prisma.staff.findMany({
    orderBy: { id: "asc" },
    select: { id: true, staff_code: true, full_name: true, department: true },
  });

  if (allStaff.length === 0) {
    console.log("ℹ️  No staff records found to re-number.");
    return;
  }

  console.log(`🔢 Re-numbering ${allStaff.length} staff records to TEMP-0001..${formatTempCode(allStaff.length)}...`);

  const mappingRows = ["id,old_staff_code,new_staff_code,full_name,department"];

  await prisma.$transaction(
    async (tx) => {
      // Phase 1: Temporary unique codes to avoid UNIQUE constraint collisions
      await tx.$executeRawUnsafe(
        `UPDATE \`staff\` SET \`staff_code\` = CONCAT('__MIG_', \`id\`)`
      );

      // Phase 2: Assign clean sequential TEMP-0001..TEMP-NNNN ordered by id ASC
      for (let i = 0; i < allStaff.length; i++) {
        const s = allStaff[i];
        const newCode = formatTempCode(i + 1);
        await tx.staff.update({
          where: { id: s.id },
          data: { staff_code: newCode },
        });
        const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
        mappingRows.push(
          [s.id, esc(s.staff_code || ""), esc(newCode), esc(s.full_name), esc(s.department || "")].join(",")
        );
      }

      await tx.auditLog.create({
        data: {
          user_name: "System Migration",
          user_role: "SUPER_ADMIN",
          action: "TEMP_CODE_RENUMBER_V1",
          details: `Re-numbered ${allStaff.length} staff records sequentially from TEMP-0001 to ${formatTempCode(allStaff.length)} (ordered by ID ascending).`,
        },
      });
    },
    { timeout: 120000 }
  );

  // Best-effort save of old->new mapping CSV for Finance/Payroll reference
  try {
    const outPath = path.join(process.cwd(), "database", "temp_code_migration_map.csv");
    fs.writeFileSync(outPath, mappingRows.join("\n"), "utf8");
    console.log(`📄 Saved old->new TEMP code mapping to ${outPath}`);
  } catch (err) {
    console.warn("⚠️ Could not write temp_code_migration_map.csv:", err.message || err);
  }

  console.log(`✅ TEMP code re-numbering complete: TEMP-0001 .. ${formatTempCode(allStaff.length)} (${allStaff.length} staff).`);
}

main()
  .catch((err) => {
    console.error("⚠️ renumber_temp_codes warning:", err.message || err);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

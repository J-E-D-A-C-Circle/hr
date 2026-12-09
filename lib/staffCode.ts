/**
 * Shared sequential TEMP-XXXX staff code generator.
 * Scans existing TEMP-<digits> codes and returns the next zero-padded 4-digit code
 * (e.g. TEMP-0001 .. TEMP-1042 -> TEMP-1043). Automatically expands past 9999.
 */
export function formatTempCode(num: number): string {
  const digits = num >= 10000 ? String(num) : String(num).padStart(4, "0");
  return `TEMP-${digits}`;
}

export async function generateNextTempCode(db: any): Promise<string> {
  const rows: { staff_code: string | null }[] = await db.staff.findMany({
    where: {
      staff_code: { not: null },
    },
    select: { staff_code: true },
  });

  let maxNum = 0;
  for (const r of rows) {
    if (!r.staff_code) continue;
    const match = String(r.staff_code).trim().match(/^TEMP[\s-]*(\d+)$/i);
    if (match) {
      const n = parseInt(match[1], 10);
      // Ignore legacy anomalous 5-6 digit codes like 110010 only if we haven't renumbered yet;
      // once renumbered all codes are sequential 1..N.
      if (!isNaN(n) && n > maxNum && n < 100000) {
        maxNum = n;
      }
    }
  }

  return formatTempCode(maxNum + 1);
}

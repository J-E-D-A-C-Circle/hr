/**
 * Shared Operating Year filtering utility for the TempStaff portal.
 *
 * A staff member belongs to Operating Year `Y` if ANY of the following is true:
 * 1. They have at least one contract overlapping Year `Y`:
 *    start_date <= Y-12-31 AND end_date >= Y-01-01, and not terminated before Y-01-01.
 * 2. They have a monthly validation recorded for Year `Y` (e.g. "January 2027").
 * 3. Their staff record was created (`created_at`) in Year `Y`.
 *
 * If `yearParam` is empty, "all", or invalid, returns `null` (no year filtering).
 */
export function parseOperatingYear(yearParam: string | null | undefined): number | null {
  if (!yearParam) return null;
  const trimmed = String(yearParam).trim().toLowerCase();
  if (!trimmed || trimmed === "all") return null;
  const num = parseInt(trimmed, 10);
  if (isNaN(num) || num < 2020 || num > 2100) return null;
  return num;
}

export function staffBelongsToYear(staff: any, year: number | null): boolean {
  if (!year) return true;

  const yearStart = new Date(year, 0, 1, 0, 0, 0, 0);
  const yearEnd = new Date(year, 11, 31, 23, 59, 59, 999);
  const yearStr = String(year);

  // 1. Check contracts overlapping this year
  if (Array.isArray(staff.contracts) && staff.contracts.length > 0) {
    const hasContractInYear = staff.contracts.some((c: any) => {
      if (!c.start_date || !c.end_date) return false;
      const cStart = new Date(c.start_date);
      const cEnd = new Date(c.end_date);
      if (isNaN(cStart.getTime()) || isNaN(cEnd.getTime())) return false;
      if (c.is_terminated && c.termination_date) {
        const tDate = new Date(c.termination_date);
        if (!isNaN(tDate.getTime()) && tDate < yearStart) return false;
      }
      return cStart <= yearEnd && cEnd >= yearStart;
    });
    if (hasContractInYear) return true;
  }

  // 2. Check monthly validations for this year
  if (Array.isArray(staff.validations) && staff.validations.length > 0) {
    const hasValidationInYear = staff.validations.some(
      (v: any) => typeof v.month === "string" && v.month.includes(yearStr)
    );
    if (hasValidationInYear) return true;
  }

  // 3. Check if staff record was newly created in this year
  if (staff.created_at) {
    const created = new Date(staff.created_at);
    if (!isNaN(created.getTime()) && created.getFullYear() === year) {
      return true;
    }
  }

  return false;
}

import { NextRequest, NextResponse } from "next/server";
import { prisma, getStationsHierarchy, flushPendingStaffEdits } from "@/lib/db";
import { computeContractStatus, getCurrentMonthYearString } from "@/lib/status";
import { buildExportWorkbook, buildPayrollPaymentWorkbook, buildSsnitContributionWorkbook, buildMonthlyComputationWorkbook, buildPetraTier2Workbook, buildGraPayeWorkbook, resolveNiaNumber } from "@/lib/excel";
import { calculateGhanaDeductions, getDeductionRates } from "@/lib/payroll";
import { normalizeStation, expandStationFilter } from "@/lib/stations";
import { parseOperatingYear, staffBelongsToYear } from "@/lib/yearFilter";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    await flushPendingStaffEdits();
    const { searchParams } = new URL(request.url);
    const filter = searchParams.get("filter") || "currently_employed"; // default Active + Expiring Soon
    const department = searchParams.get("department") || "";
    const format = searchParams.get("format") || "excel";
    const exportType = searchParams.get("export_type") || "payroll"; // "payroll", "ssnit", "computation", "petra", "gra", "standard"
    const validationMonth = searchParams.get("validation_month") || "";
    const additionsOnly = searchParams.get("additions_only") === "1";
    const operatingYear = parseOperatingYear(searchParams.get("year"));

    const staffList = await prisma.staff.findMany({
      include: {
        contracts: {
          orderBy: {
            created_at: "desc",
          },
        },
        validations: {
          orderBy: {
            validated_at: "desc",
          },
        },
      },
      orderBy: {
        full_name: "asc",
      },
    });

    // Annotate and filter
    const normalizedDepartmentFilter = department ? normalizeStation(department) : "";
    let allowedStations: Set<string> | null = null;
    if (normalizedDepartmentFilter) {
      const stationRows = await getStationsHierarchy();
      allowedStations = expandStationFilter(normalizedDepartmentFilter, stationRows);
    }

    const annotated = staffList.map((item: any) => {
      const currentContract = item.contracts.find((c: any) => c.is_current) || item.contracts[0] || null;
      const status = computeContractStatus(currentContract);
      return {
        ...item,
        nia_number: resolveNiaNumber(item),
        department: item.department,
        canonicalStation: normalizeStation(item.department) || item.department,
        currentContract,
        computedStatus: status,
      };
    });

    const stationScoped = allowedStations
      ? annotated.filter((item: any) => allowedStations!.has((item.canonicalStation || "").toUpperCase()))
      : annotated;

    const targetMonth = validationMonth ? validationMonth.trim().toLowerCase() : "";
    const isSupplementary = targetMonth.includes("(supplementary)");
    const skipValidationCheck = exportType === "standard" || exportType === "expiring" || filter === "expiring";
    const hasAnyValidationForMonth =
      targetMonth && !skipValidationCheck
        ? stationScoped.some((item: any) =>
            item.validations?.some((v: any) => v.month.trim().toLowerCase() === targetMonth)
          )
        : false;

    // Check if month/year matches added staff creation date (ONLY for Station & Monthly Additions Report exports)
    const mNames = [
      "january", "february", "march", "april", "may", "june",
      "july", "august", "september", "october", "november", "december"
    ];
    const monthYearParts = validationMonth ? validationMonth.trim().split(/\s+/) : [];
    let reportMonthIdx: number | null = null;
    let reportYearNum: number | null = null;
    for (const part of monthYearParts) {
      const lower = part.toLowerCase();
      if (lower === "all") continue;
      const idx = mNames.indexOf(lower);
      if (idx !== -1) {
        reportMonthIdx = idx;
      } else if (/^\d{4}$/.test(part)) {
        reportYearNum = parseInt(part, 10);
      }
    }
    const isPeriodAdditionExport =
      additionsOnly && (reportYearNum !== null || reportMonthIdx !== null);

    const filtered = stationScoped.filter((item: any) => {
      if (operatingYear && !additionsOnly && !staffBelongsToYear(item, operatingYear)) {
        return false;
      }
      // Period addition filter when exporting from Station & Monthly Additions Report
      if (isPeriodAdditionExport) {
        if (!item.created_at) return false;
        const d = new Date(item.created_at);
        if (isNaN(d.getTime())) return false;
        if (reportYearNum !== null && d.getFullYear() !== reportYearNum) {
          return false;
        }
        if (reportMonthIdx !== null && d.getMonth() !== reportMonthIdx) {
          return false;
        }
      } else if (!skipValidationCheck && validationMonth && (isSupplementary || hasAnyValidationForMonth)) {
        // Month Validation Filter (strictly required for Supplementary mode, or when validations exist for the selected scope)
        const hasValidation = item.validations?.some(
          (v: any) => v.month.trim().toLowerCase() === targetMonth
        );
        if (!hasValidation) return false;
      }

      if (exportType === "expiring") {
        return item.computedStatus === "Expiring Soon" || item.computedStatus === "Expired";
      }

      if (filter === "currently_employed") {
        // Strictly Active + Expiring Soon (excludes Expired & Terminated)
        return item.computedStatus === "Active" || item.computedStatus === "Expiring Soon";
      } else if (filter === "active") {
        return item.computedStatus === "Active";
      } else if (filter === "expiring") {
        return item.computedStatus === "Expiring Soon";
      } else if (filter === "expired") {
        return item.computedStatus === "Expired";
      } else if (filter === "terminated") {
        return item.computedStatus === "Terminated";
      }
      return true; // "all"
    });

    if (format === "json") {
      const rates = await getDeductionRates(validationMonth);
      let sumGross = 0;
      let sumNssf13 = 0;
      let sumPayCost = 0;
      let sumNetPay = 0;

      filtered.forEach((item: any) => {
        const basic = item.salary ? Number(item.salary) : 1400.00;
        const ghanaCalc = calculateGhanaDeductions(
          basic,
          item.payment_status !== "unpaid",
          rates.ssnit_employee_rate,
          rates.ssnit_employer_rate,
          rates.petra_employee_rate,
          rates.petra_employer_rate
        );
        const totalGross = basic * 1;
        const nssf55 = ghanaCalc.ssnit_employee_amount;
        const nssf13 = ghanaCalc.ssnit_employer_amount;
        const payCost = Math.round((totalGross + nssf13) * 100) / 100;
        const incomeTax = ghanaCalc.paye_tax_amount;
        const totalDeduction = ghanaCalc.total_employee_deductions;
        const netPay = ghanaCalc.net_take_home_salary;

        sumGross += totalGross;
        sumNssf13 += nssf13;
        sumPayCost += payCost;
        sumNetPay += netPay;
      });

      // Extract month name & year from targetMonth or default to current month
      const cleanMonth = (validationMonth || getCurrentMonthYearString()).replace(/\s*\([^)]*\)/g, "").trim();
      const monthParts = cleanMonth.split(" ");
      const mName = monthParts[0] || "August";
      const mYr = parseInt(monthParts[1] || String(new Date().getFullYear()), 10);

      const monthList = [
        "january", "february", "march", "april", "may", "june",
        "july", "august", "september", "october", "november", "december"
      ];
      const mIdx = monthList.indexOf(mName.toLowerCase());
      const effMIdx = mIdx === -1 ? new Date().getMonth() : mIdx;

      const additions = filtered.filter((item: any) => {
        const joining = item.contracts?.[0]?.start_date || item.created_at;
        if (!joining) return false;
        const d = new Date(joining);
        return d.getMonth() === effMIdx && d.getFullYear() === mYr;
      }).length;

      const renewals = filtered.filter((item: any) => {
        return item.contracts?.some((c: any) => c.renewal_number > 1);
      }).length;

      const expiredTerminated = filtered.filter((item: any) => {
        return item.computedStatus === "Expired" || item.computedStatus === "Terminated";
      }).length;

      const validationOnHold = filtered.filter((item: any) => {
        return item.payment_status === "unpaid" || item.payment_status === "hold";
      }).length;

      const prevMIdx = effMIdx === 0 ? 11 : effMIdx - 1;
      const prevMYr = effMIdx === 0 ? mYr - 1 : mYr;
      const prevMName = monthList[prevMIdx].charAt(0).toUpperCase() + monthList[prevMIdx].slice(1);
      const prevMStr = `${prevMName} ${prevMYr}`;

      const prevMonthRegularValCount = await prisma.staffValidation.count({
        where: {
          month: { equals: prevMStr },
        },
      });

      const prevMonthSuppValCount = await prisma.staffValidation.count({
        where: {
          AND: [
            { month: { contains: prevMName } },
            { month: { contains: "Supplementary" } },
          ],
        },
      });

      const juneSupplementary = prevMonthSuppValCount;
      const prevMonthEndDate = new Date(prevMYr, prevMIdx + 1, 0, 23, 59, 59);

      let basePrevMonth = prevMonthRegularValCount;
      if (basePrevMonth === 0) {
        basePrevMonth = await prisma.staff.count({
          where: {
            contracts: {
              some: {
                start_date: { lte: prevMonthEndDate },
                OR: [
                  { is_terminated: false },
                  { termination_date: { gt: prevMonthEndDate } },
                ],
              },
            },
          },
        });
      }

      const totalAttrition = expiredTerminated + validationOnHold;
      const currentTotal = filtered.length;
      const totalBase = basePrevMonth + juneSupplementary;

      const summaryOverview = {
        totalValidatedStaff: currentTotal,
        totalMonthlyGrossPayroll: sumGross,
        totalEmployerNSSF13: sumNssf13,
        totalEmployerCostOfEmployment: sumPayCost,
        totalNetPayout: sumNetPay,
      };

      const reconciliation = {
        basePrevMonth,
        juneSupplementary,
        prevSupplementary: juneSupplementary,
        totalBase,
        additions,
        renewals,
        expiredTerminated,
        validationOnHold,
        totalAttrition,
        currentTotal,
      };

      return NextResponse.json({
        success: true,
        count: filtered.length,
        data: filtered,
        summaryOverview,
        reconciliation,
      });
    }

    // Generate Excel Buffer based on export_type
    let excelBuffer: Buffer;
    let filename: string;
    const dateStr = new Date().toISOString().split("T")[0];

    if (exportType === "expiring" || filter === "expiring") {
      excelBuffer = await buildExportWorkbook(filtered, "Expiring & Expired Staff");
      filename = `Expiring_and_Expired_Staff_Directory_${dateStr}.xlsx`;
    } else if (exportType === "petra") {
      const mStr = validationMonth || getCurrentMonthYearString();
      excelBuffer = await buildPetraTier2Workbook(filtered, mStr);
      filename = `PETRA_${mStr ? mStr.replace(/[^a-zA-Z0-9]/g, "_") : "Monthly_Schedules"}_${dateStr}.xlsx`;
    } else if (exportType === "payroll") {
      const mStr = validationMonth || getCurrentMonthYearString();
      excelBuffer = await buildPayrollPaymentWorkbook(filtered, mStr);
      filename = `Payroll_Payment_${mStr.replace(/[^a-zA-Z0-9]/g, "_")}_${dateStr}.xlsx`;
    } else if (exportType === "ssnit") {
      const mStr = validationMonth || getCurrentMonthYearString();
      excelBuffer = await buildSsnitContributionWorkbook(filtered, mStr);
      filename = `SSNIT_Contribution_${mStr.replace(/[^a-zA-Z0-9]/g, "_")}_${dateStr}.xlsx`;
    } else if (exportType === "gra") {
      const mStr = validationMonth || getCurrentMonthYearString();
      excelBuffer = await buildGraPayeWorkbook(filtered, mStr);
      filename = `GRA_PAYE_${mStr ? mStr.replace(/[^a-zA-Z0-9]/g, "_") : "Monthly_Tax_Schedule"}_${dateStr}.xlsx`;
    } else if (exportType === "computation") {
      const mStr = validationMonth || getCurrentMonthYearString();
      excelBuffer = await buildMonthlyComputationWorkbook(filtered, mStr);
      filename = `Monthly_Computation_${mStr.replace(/[^a-zA-Z0-9]/g, "_")}_${dateStr}.xlsx`;
    } else {
      const titleStation = department ? department : "All Stations";
      const titleMonth = validationMonth ? ` - ${validationMonth}` : "";
      excelBuffer = await buildExportWorkbook(filtered, `${titleStation} Staff Directory${titleMonth}`);

      const safeDept = department ? `_${department.replace(/[^a-zA-Z0-9]/g, "_")}` : "_ALL_STATIONS";
      const safeMonth = validationMonth ? `_${validationMonth.replace(/[^a-zA-Z0-9]/g, "_")}` : "";
      filename = `Staff_Directory${safeDept}${safeMonth}_${dateStr}.xlsx`;
    }

    return new NextResponse(excelBuffer as unknown as BodyInit, {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
        Pragma: "no-cache",
        Expires: "0",
      },
    });
  } catch (error: any) {
    console.error("GET /api/export error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to generate export file" },
      { status: 500 }
    );
  }
}

import { NextRequest, NextResponse } from "next/server";
import { prisma, getStationsHierarchy, flushPendingStaffEdits } from "@/lib/db";
import { calculateEndDate, computeContractStatus, computeDaysRemaining, parseFlexibleDate } from "@/lib/status";
import { normalizeStation, expandStationFilter } from "@/lib/stations";
import { generateNextTempCode } from "@/lib/staffCode";
import { parseOperatingYear, staffBelongsToYear } from "@/lib/yearFilter";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    await flushPendingStaffEdits();
    const { searchParams } = new URL(request.url);
    const search = searchParams.get("search") || "";
    const statusFilter = searchParams.get("status") || "";
    const departmentFilter = searchParams.get("department") || "";
    const roleFilter = searchParams.get("role") || "";
    const operatingYear = parseOperatingYear(searchParams.get("year"));

    // Fetch staff with contracts
    const whereClause: any = {};

    if (roleFilter) {
      whereClause.role = roleFilter;
    }
    if (search) {
      whereClause.OR = [
        { full_name: { contains: search } },
        { staff_code: { contains: search } },
        { ssnit_no: { contains: search } },
        { nia_number: { contains: search } },
        { role: { contains: search } },
        { department: { contains: search } },
      ];
    }

    const staffList = await prisma.staff.findMany({
      where: whereClause,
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
        id: "desc",
      },
    });

    // Map and annotate with server-side computed status and days remaining
    const annotatedStaff = staffList.map((item: any) => {
      const currentContract = item.contracts.find((c: any) => c.is_current) || item.contracts[0] || null;
      const status = computeContractStatus(currentContract);
      const daysRemaining = currentContract ? computeDaysRemaining(currentContract.end_date) : 0;

      return {
        ...item,
        department: item.department,
        canonicalStation: normalizeStation(item.department) || item.department,
        currentContract,
        computedStatus: status,
        daysRemaining: currentContract && !currentContract.is_terminated ? daysRemaining : null,
      };
    });

    const normalizedDeptFilter = departmentFilter ? normalizeStation(departmentFilter) : "";
    let allowedStations: Set<string> | null = null;
    if (normalizedDeptFilter) {
      const stationRows = await getStationsHierarchy();
      allowedStations = expandStationFilter(normalizedDeptFilter, stationRows);
    }

    // Filter by operating year, computed status, and/or normalized station (including child PVTS) if requested
    const filteredStaff = annotatedStaff.filter((s: any) => {
      if (operatingYear && !staffBelongsToYear(s, operatingYear)) {
        return false;
      }
      if (statusFilter && s.computedStatus.toLowerCase() !== statusFilter.toLowerCase()) {
        return false;
      }
      if (allowedStations && !allowedStations.has((s.canonicalStation || "").toUpperCase())) {
        return false;
      }
      return true;
    });

    return NextResponse.json({ success: true, data: filteredStaff });
  } catch (error: any) {
    console.error("GET /api/staff error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to fetch staff" },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const {
      staff_code,
      full_name,
      date_of_birth,
      gender,
      email,
      ssnit_no,
      nia_number,
      role,
      department,
      phone,
      bank_name,
      bank_branch,
      bank_account,
      salary,
      insurance_provider,
      insurance_policy_no,
      insurance_premium,
      start_date,
      user_name,
      user_role,
    } = body;

    if (!full_name || !start_date) {
      return NextResponse.json(
        { success: false, error: "Full Name and Start Date are required." },
        { status: 400 }
      );
    }

    // Safely sanitize staff_code or auto-generate the next sequential TEMP-XXXX code
    const rawCode = staff_code ? String(staff_code).trim() : "";
    let cleanStaffCode: string | null =
      !rawCode || rawCode.toUpperCase() === "AUTO"
        ? await generateNextTempCode(prisma)
        : rawCode;

    if (cleanStaffCode) {
      const existing = await prisma.staff.findFirst({
        where: { staff_code: cleanStaffCode },
      });
      if (existing) {
        // If auto-generated collided due to concurrent request, regenerate once; otherwise reject manual duplicate
        if (!rawCode || rawCode.toUpperCase() === "AUTO") {
          cleanStaffCode = await generateNextTempCode(prisma);
        } else {
          return NextResponse.json(
            { success: false, error: `Staff Code "${cleanStaffCode}" already exists.` },
            { status: 400 }
          );
        }
      }
    }

    // Prevent assigning a bank account number that already belongs to another staff member
    const cleanBankAccount = bank_account && String(bank_account).trim() !== "" ? String(bank_account).trim() : null;
    if (cleanBankAccount && !["N/A", "NA", "NONE", "-", "0", "0000"].includes(cleanBankAccount.toUpperCase())) {
      const existingByBank = await prisma.staff.findFirst({
        where: { bank_account: cleanBankAccount },
        select: { id: true, full_name: true, staff_code: true },
      });
      if (existingByBank) {
        return NextResponse.json(
          {
            success: false,
            error: `Bank Account "${cleanBankAccount}" is already assigned to ${existingByBank.full_name} (${existingByBank.staff_code || `#${existingByBank.id}`}). Two staff members cannot share the same bank account.`,
          },
          { status: 400 }
        );
      }
    }

    const startDateObj = parseFlexibleDate(start_date) || new Date();
    let endDateObj = calculateEndDate(startDateObj);
    if (body.end_date) {
      const parsedEnd = parseFlexibleDate(body.end_date);
      if (parsedEnd && !isNaN(parsedEnd.getTime())) {
        endDateObj = parsedEnd;
      }
    }

    const actorName = user_name || "HR Officer";
    const actorRole = user_role || "HR Officer";
    const roleUpper = actorRole.toUpperCase();
    const isApprovalAuthority =
      roleUpper.includes("APPROVAL") ||
      roleUpper.includes("MANAGER") ||
      roleUpper.includes("DIRECTOR") ||
      roleUpper.includes("INSPECTOR") ||
      roleUpper.includes("ADMIN") ||
      roleUpper.includes("SUPER") ||
      roleUpper.includes("VALIDAT");
    const isPending = !isApprovalAuthority;
    const approvalStatus = isPending ? "PENDING_APPROVAL" : "APPROVED";

    const cleanSalary = salary ? parseFloat(String(salary).replace(/[^0-9.]/g, "")) : null;
    const cleanPremium = insurance_premium ? parseFloat(String(insurance_premium).replace(/[^0-9.]/g, "")) : null;
    const cleanSsnit = ssnit_no && String(ssnit_no).trim() !== "" ? String(ssnit_no).trim().toUpperCase() : null;
    const cleanNia = nia_number && String(nia_number).trim() !== "" ? String(nia_number).trim().toUpperCase() : null;

    // Create staff + initial contract
    const newStaff = await prisma.staff.create({
      data: {
        staff_code: cleanStaffCode,
        full_name: String(full_name).trim(),
        date_of_birth: parseFlexibleDate(date_of_birth),
        gender: gender || null,
        email: email && String(email).trim() !== "" ? String(email).trim() : null,
        ssnit_no: cleanSsnit,
        nia_number: cleanNia,
        role: role || null,
        department: department ? normalizeStation(department) || null : null,
        phone: phone || null,
        bank_name: bank_name || null,
        bank_branch: bank_branch || null,
        bank_account: cleanBankAccount,
        salary: cleanSalary && !isNaN(cleanSalary) ? cleanSalary : null,
        insurance_provider: insurance_provider || "Petra",
        insurance_policy_no: insurance_policy_no || null,
        insurance_premium: cleanPremium && !isNaN(cleanPremium) ? cleanPremium : null,
        approval_status: approvalStatus,
        created_by: `${actorName} (${actorRole})`,
        approved_by: isPending ? null : actorName,
        approved_at: isPending ? null : new Date(),
        contracts: {
          create: {
            start_date: startDateObj,
            end_date: endDateObj,
            renewal_number: 1,
            is_current: true,
          },
        },
      },
      include: {
        contracts: true,
      },
    });

    // Record AuditLog
    await prisma.auditLog.create({
      data: {
        user_name: actorName,
        user_role: actorRole,
        action: isPending ? "SUBMIT_FOR_APPROVAL" : "CREATE",
        details: isPending
          ? `${actorName} (${actorRole}) submitted new temporary staff bio for ${full_name} (${role || "Staff"}, ${department || "General"}) pending approval.`
          : `${actorName} (${actorRole}) created temporary staff bio for ${full_name} (${role || "Staff"}, ${department || "General"}).`,
        staff_id: newStaff.id,
      },
    });

    return NextResponse.json({ success: true, data: newStaff }, { status: 201 });
  } catch (error: any) {
    console.error("POST /api/staff error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to create staff member." },
      { status: 500 }
    );
  }
}

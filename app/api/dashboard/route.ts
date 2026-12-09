import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { computeContractStatus, computeDaysRemaining, ContractStatus } from "@/lib/status";
import { parseOperatingYear, staffBelongsToYear } from "@/lib/yearFilter";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const operatingYear = parseOperatingYear(searchParams.get("year"));

    const rawStaffList = await prisma.staff.findMany({
      include: {
        contracts: {
          orderBy: {
            created_at: "desc",
          },
        },
        validations: {
          select: { month: true },
        },
      },
    });

    const staffList = operatingYear
      ? rawStaffList.filter((s: any) => staffBelongsToYear(s, operatingYear))
      : rawStaffList;

    const statusCounts: Record<ContractStatus, number> = {
      Active: 0,
      "Expiring Soon": 0,
      Expired: 0,
      Terminated: 0,
      "No Contract": 0,
    };

    const upcomingExpirations: any[] = [];
    const departmentCounts: Record<string, number> = {};

    let pendingApprovalCount = 0;
    const pendingApprovalList: any[] = [];

    staffList.forEach((staff: any) => {
      if (staff.approval_status === "PENDING_APPROVAL") {
        pendingApprovalCount++;
        pendingApprovalList.push({
          ...staff,
          id: staff.id,
          staff_code: staff.staff_code || `EMP-${staff.id}`,
          full_name: staff.full_name,
          department: staff.department,
          created_by: staff.created_by || "HR Officer",
          created_at: staff.created_at,
        });
      }

      const currentContract = staff.contracts.find((c: any) => c.is_current) || staff.contracts[0] || null;
      const status = computeContractStatus(currentContract);

      statusCounts[status] = (statusCounts[status] || 0) + 1;

      // Track department distribution
      const dept = staff.department || "Unassigned";
      departmentCounts[dept] = (departmentCounts[dept] || 0) + 1;

      // Collect expiring soon list (<= 30 days)
      if (status === "Expiring Soon" && currentContract) {
        const daysRemaining = computeDaysRemaining(currentContract.end_date);
        upcomingExpirations.push({
          ...staff,
          id: staff.id,
          staff_code: staff.staff_code || `EMP-${staff.id}`,
          full_name: staff.full_name,
          department: staff.department,
          role: staff.role,
          phone: staff.phone,
          end_date: currentContract.end_date,
          renewal_number: currentContract.renewal_number,
          daysRemaining,
        });
      }
    });

    // Sort upcoming expirations by days remaining ascending (most urgent first)
    upcomingExpirations.sort((a, b) => a.daysRemaining - b.daysRemaining);

    return NextResponse.json({
      success: true,
      data: {
        totalStaff: staffList.length,
        statusCounts,
        pendingApprovalCount,
        pendingApprovalList,
        upcomingExpirations,
        departmentCounts,
      },
    });
  } catch (error: any) {
    console.error("GET /api/dashboard error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to load dashboard metrics" },
      { status: 500 }
    );
  }
}

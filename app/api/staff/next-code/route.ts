import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { generateNextTempCode } from "@/lib/staffCode";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const nextCode = await generateNextTempCode(prisma);
    return NextResponse.json(
      { success: true, nextCode },
      {
        headers: {
          "Cache-Control": "no-store, no-cache, must-revalidate",
        },
      }
    );
  } catch (error: any) {
    console.error("GET /api/staff/next-code error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to generate next TEMP code" },
      { status: 500 }
    );
  }
}

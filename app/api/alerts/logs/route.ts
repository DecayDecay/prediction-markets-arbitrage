import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const platform = searchParams.get("platform");
    const alertType = searchParams.get("alertType");
    const limit = parseInt(searchParams.get("limit") || "50");

    const where: any = {};
    if (platform && platform !== "all") {
      where.platform = platform;
    }
    if (alertType && alertType !== "all") {
      where.alertType = alertType;
    }

    const alerts = await prisma.alert.findMany({
      where,
      take: limit,
      include: {
        alertRule: {
          select: {
            name: true,
          },
        },
      },
      orderBy: {
        createdAt: "desc",
      },
    });

    return NextResponse.json({ alerts });
  } catch (error) {
    console.error("Ошибка получения лога алертов:", error);
    return NextResponse.json(
      { error: "Ошибка получения лога алертов" },
      { status: 500 }
    );
  }
}



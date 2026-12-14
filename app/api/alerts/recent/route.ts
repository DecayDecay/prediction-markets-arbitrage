import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const limit = parseInt(searchParams.get("limit") || "10");

    const alerts = await prisma.alert.findMany({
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
    console.error("Ошибка получения последних алертов:", error);
    return NextResponse.json(
      { error: "Ошибка получения последних алертов" },
      { status: 500 }
    );
  }
}



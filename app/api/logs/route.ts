import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET(request: NextRequest) {
  try {
    const searchParams = request.nextUrl.searchParams;
    const limit = parseInt(searchParams.get("limit") || "100");
    const platform = searchParams.get("platform") || undefined;
    const level = searchParams.get("level") || undefined;

    // Получаем последние логи (сначала новые, потом реверсируем для отображения)
    const logs = await prisma.appLog.findMany({
      where: {
        ...(platform && { platform }),
        ...(level && { level }),
      },
      orderBy: {
        createdAt: "desc", // Сначала получаем новые
      },
      take: limit,
    });

    // Реверсируем для отображения: старые сверху, новые снизу
    const reversedLogs = [...logs].reverse();

    // Парсим metadata из JSON строк
    const processedLogs = reversedLogs.map((log) => ({
      ...log,
      metadata: log.metadata ? JSON.parse(log.metadata) : null,
    }));

    return NextResponse.json({
      success: true,
      logs: processedLogs,
      count: processedLogs.length,
    });
  } catch (error) {
    console.error("Ошибка при получении логов:", error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 }
    );
  }
}


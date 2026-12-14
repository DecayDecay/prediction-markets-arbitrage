import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";

export async function GET(request: NextRequest) {
  try {
    // Тестируем логирование
    await logger.info("Тестовое сообщение INFO", "system", { test: true });
    await logger.success("Тестовое сообщение SUCCESS", "system", { test: true });
    await logger.warn("Тестовое сообщение WARN", "system", { test: true });
    
    // Проверяем, что логи сохранились
    const recentLogs = await prisma.appLog.findMany({
      orderBy: { createdAt: "desc" },
      take: 5,
    });

    return NextResponse.json({
      success: true,
      message: "Логи отправлены",
      recentLogs: recentLogs.map((log) => ({
        id: log.id,
        level: log.level,
        message: log.message,
        platform: log.platform,
        createdAt: log.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    console.error("Ошибка при тестировании логов:", error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 }
    );
  }
}


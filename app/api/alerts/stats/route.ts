import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET(request: NextRequest) {
  try {
    const now = new Date();
    const last24h = new Date(now.getTime() - 24 * 60 * 60 * 1000);

    const [totalAlerts, alertsLast24h, activeRules, eventsMonitored] = await Promise.all([
      prisma.alert.count(),
      prisma.alert.count({
        where: {
          createdAt: {
            gte: last24h,
          },
        },
      }),
      prisma.alertRule.count({
        where: {
          enabled: true,
        },
      }),
      prisma.event.count({
        where: {
          OR: [
            { endDate: null },
            { endDate: { gt: now } },
          ],
        },
      }),
    ]);

    return NextResponse.json({
      totalAlerts,
      alertsLast24h,
      activeRules,
      eventsMonitored,
    });
  } catch (error) {
    console.error("Ошибка получения статистики:", error);
    return NextResponse.json(
      { error: "Ошибка получения статистики" },
      { status: 500 }
    );
  }
}



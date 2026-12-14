import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { applyFilters, type FilterOptions } from "@/lib/utils/filters";

export async function GET(request: NextRequest) {
  try {
    const searchParams = request.nextUrl.searchParams;
    const limit = parseInt(searchParams.get("limit") || "10000"); // Увеличиваем лимит для получения всех событий
    const platform = searchParams.get("platform") || undefined;

    // Получаем параметры фильтров
    const filters: FilterOptions = {
      platforms: searchParams.get("platforms")?.split(",") as ("polymarket" | "opinion")[] | undefined,
      maxDaysToResolution: searchParams.get("maxDaysToResolution")
        ? parseInt(searchParams.get("maxDaysToResolution")!)
        : undefined,
      minVolume24h: searchParams.get("minVolume24h")
        ? parseFloat(searchParams.get("minVolume24h")!)
        : undefined,
      minLiquidity: searchParams.get("minLiquidity")
        ? parseFloat(searchParams.get("minLiquidity")!)
        : undefined,
      minProbability: searchParams.get("minProbability")
        ? parseFloat(searchParams.get("minProbability")!)
        : undefined,
      maxProbability: searchParams.get("maxProbability")
        ? parseFloat(searchParams.get("maxProbability")!)
        : undefined,
      minDaysToEnd: searchParams.get("minDaysToEnd")
        ? parseInt(searchParams.get("minDaysToEnd")!)
        : undefined,
    };

    // Получаем все события из БД
    const dbEvents = await prisma.event.findMany({
      where: {
        ...(platform && { platform }),
        ...(filters.platforms && { platform: { in: filters.platforms } }),
      },
      orderBy: {
        updatedAt: "desc",
      },
      take: limit,
    });

    // Преобразуем в формат MarketEvent
    const events = dbEvents.map((e) => ({
      platform: e.platform as "polymarket" | "opinion",
      eventId: e.eventId,
      title: e.title,
      description: e.description || undefined,
      yesPrice: e.yesPrice,
      noPrice: e.noPrice,
      volume24h: e.volume24h,
      liquidity: e.liquidity,
      endDate: e.endDate || undefined,
      resolutionDate: e.resolutionDate || undefined,
    }));

    // Применяем фильтры
    const filteredEvents = applyFilters(events, filters);

    return NextResponse.json({
      success: true,
      events: filteredEvents.map((e) => ({
        id: dbEvents.find((db) => db.eventId === e.eventId && db.platform === e.platform)?.id || "",
        platform: e.platform,
        eventId: e.eventId,
        title: e.title,
        yesPrice: e.yesPrice,
        noPrice: e.noPrice,
        volume24h: e.volume24h,
        liquidity: e.liquidity,
        endDate: e.endDate?.toISOString(),
        resolutionDate: e.resolutionDate?.toISOString(),
        updatedAt: dbEvents.find((db) => db.eventId === e.eventId && db.platform === e.platform)?.updatedAt.toISOString() || "",
      })),
      count: filteredEvents.length,
    });
  } catch (error) {
    console.error("Ошибка при получении событий:", error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 }
    );
  }
}

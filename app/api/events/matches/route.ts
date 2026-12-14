import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { findMatches } from "@/lib/matching/algorithm";
import { applyFilters, type FilterOptions } from "@/lib/utils/filters";

export async function GET(request: NextRequest) {
  try {
    const searchParams = request.nextUrl.searchParams;
    const limit = parseInt(searchParams.get("limit") || "1000");
    const minSimilarity = parseFloat(searchParams.get("minSimilarity") || "0.7");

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

    // Получаем события из БД
    const dbEvents = await prisma.event.findMany({
      where: {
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

    // Разделяем по платформам
    const polymarketEvents = filteredEvents.filter((e) => e.platform === "polymarket");
    const opinionEvents = filteredEvents.filter((e) => e.platform === "opinion");

    // Находим совпадения
    const matches = await findMatches(polymarketEvents, opinionEvents, minSimilarity);

    // Создаем мапу для быстрого поиска событий по ID
    const eventsMap = new Map<string, typeof dbEvents[0]>();
    dbEvents.forEach((e) => {
      const key = `${e.platform}-${e.eventId}`;
      eventsMap.set(key, e);
    });

    // Форматируем совпадения для ответа
    const formattedMatches = matches.map((match) => {
      const eventAKey = `${match.eventA.platform}-${match.eventA.eventId}`;
      const eventBKey = `${match.eventB.platform}-${match.eventB.eventId}`;
      const dbEventA = eventsMap.get(eventAKey);
      const dbEventB = eventsMap.get(eventBKey);

      return {
        similarityScore: match.similarityScore,
        method: match.method,
        eventA: {
          id: dbEventA?.id || "",
          platform: match.eventA.platform,
          eventId: match.eventA.eventId,
          title: match.eventA.title,
          yesPrice: match.eventA.yesPrice,
          noPrice: match.eventA.noPrice,
          volume24h: match.eventA.volume24h,
          liquidity: match.eventA.liquidity,
          updatedAt: dbEventA?.updatedAt.toISOString() || "",
        },
        eventB: {
          id: dbEventB?.id || "",
          platform: match.eventB.platform,
          eventId: match.eventB.eventId,
          title: match.eventB.title,
          yesPrice: match.eventB.yesPrice,
          noPrice: match.eventB.noPrice,
          volume24h: match.eventB.volume24h,
          liquidity: match.eventB.liquidity,
          updatedAt: dbEventB?.updatedAt.toISOString() || "",
        },
      };
    });

    // Находим несопоставленные события
    const matchedPolymarketIds = new Set(matches.map((m) => m.eventA.eventId));
    const matchedOpinionIds = new Set(matches.map((m) => m.eventB.eventId));

    const unmatchedPolymarket = polymarketEvents
      .filter((e) => !matchedPolymarketIds.has(e.eventId))
      .map((e) => {
        const key = `${e.platform}-${e.eventId}`;
        const dbEvent = eventsMap.get(key);
        return {
          id: dbEvent?.id || "",
          platform: e.platform,
          eventId: e.eventId,
          title: e.title,
          yesPrice: e.yesPrice,
          noPrice: e.noPrice,
          volume24h: e.volume24h,
          liquidity: e.liquidity,
          updatedAt: dbEvent?.updatedAt.toISOString() || "",
        };
      });

    const unmatchedOpinion = opinionEvents
      .filter((e) => !matchedOpinionIds.has(e.eventId))
      .map((e) => {
        const key = `${e.platform}-${e.eventId}`;
        const dbEvent = eventsMap.get(key);
        return {
          id: dbEvent?.id || "",
          platform: e.platform,
          eventId: e.eventId,
          title: e.title,
          yesPrice: e.yesPrice,
          noPrice: e.noPrice,
          volume24h: e.volume24h,
          liquidity: e.liquidity,
          updatedAt: dbEvent?.updatedAt.toISOString() || "",
        };
      });

    return NextResponse.json({
      success: true,
      matches: formattedMatches,
      unmatched: {
        polymarket: unmatchedPolymarket,
        opinion: unmatchedOpinion,
      },
      stats: {
        totalMatches: formattedMatches.length,
        unmatchedPolymarket: unmatchedPolymarket.length,
        unmatchedOpinion: unmatchedOpinion.length,
        totalPolymarket: polymarketEvents.length,
        totalOpinion: opinionEvents.length,
      },
    });
  } catch (error) {
    console.error("Ошибка при получении совпадений:", error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 }
    );
  }
}



import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { findMatches } from "@/lib/matching/algorithm";
import { detectArbitrage } from "@/lib/arbitrage/detector";
import { applyFilters, type FilterOptions } from "@/lib/utils/filters";
import { logger } from "@/lib/logger";

export async function GET(request: NextRequest) {
  try {
    await logger.info("Запрос арбитражных возможностей", "system");
    const searchParams = request.nextUrl.searchParams;
    const minProbabilityDiff = parseFloat(searchParams.get("minProbabilityDiff") || "0.03");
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
      take: 1000, // Ограничиваем для производительности
    });

    await logger.info(`Получено ${dbEvents.length} событий из БД`, "system", {
      polymarket: dbEvents.filter((e) => e.platform === "polymarket").length,
      opinion: dbEvents.filter((e) => e.platform === "opinion").length,
    });

    // Преобразуем события из БД в формат MarketEvent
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

    // Находим совпадения (понижаем threshold для большего количества совпадений)
    await logger.info(
      `Поиск совпадений: ${polymarketEvents.length} Polymarket vs ${opinionEvents.length} Opinion`,
      "system"
    );
    
    const matches = await findMatches(polymarketEvents, opinionEvents, 0.7);
    
    await logger.info(
      `Найдено совпадений: ${matches.length}`,
      "system",
      { matchesCount: matches.length, threshold: 0.7 }
    );

    // Обнаруживаем арбитражные возможности
    const opportunities = matches
      .map((match) => detectArbitrage(match, minProbabilityDiff))
      .filter((opp): opp is NonNullable<typeof opp> => opp !== null)
      .sort((a, b) => (b.profitMargin || 0) - (a.profitMargin || 0));

    await logger.info(
      `Найдено арбитражных возможностей: ${opportunities.length} из ${matches.length} совпадений`,
      "system",
      { opportunitiesCount: opportunities.length, matchesCount: matches.length }
    );

    // Сохраняем найденные возможности в БД
    for (const opp of opportunities) {
      const eventA = await prisma.event.findUnique({
        where: {
          platform_eventId: {
            platform: opp.match.eventA.platform,
            eventId: opp.match.eventA.eventId,
          },
        },
      });

      const eventB = await prisma.event.findUnique({
        where: {
          platform_eventId: {
            platform: opp.match.eventB.platform,
            eventId: opp.match.eventB.eventId,
          },
        },
      });

        if (eventA && eventB) {
          await prisma.arbitrageOpportunity.upsert({
            where: {
              eventAId_eventBId: {
                eventAId: eventA.id,
                eventBId: eventB.id,
              },
            },
            update: {
              similarityScore: opp.match.similarityScore,
              probabilityDiff: opp.probabilityDiff,
              profitMargin: opp.profitMargin,
              stakeA: opp.stakeA,
              stakeB: opp.stakeB,
              guaranteedProfit: opp.guaranteedProfit,
              status: "active",
            },
          create: {
            eventAId: eventA.id,
            eventBId: eventB.id,
            similarityScore: opp.match.similarityScore,
            probabilityDiff: opp.probabilityDiff,
            profitMargin: opp.profitMargin,
            stakeA: opp.stakeA,
            stakeB: opp.stakeB,
            guaranteedProfit: opp.guaranteedProfit,
            status: "active",
          },
        });
      }
    }

    await logger.success(
      `Арбитражные возможности готовы: ${opportunities.length}`,
      "system",
      { count: opportunities.length }
    );

    return NextResponse.json({
      success: true,
      opportunities: opportunities.map((opp) => ({
        ...opp,
        match: {
          ...opp.match,
          eventA: {
            ...opp.match.eventA,
            endDate: opp.match.eventA.endDate?.toISOString(),
            resolutionDate: opp.match.eventA.resolutionDate?.toISOString(),
          },
          eventB: {
            ...opp.match.eventB,
            endDate: opp.match.eventB.endDate?.toISOString(),
            resolutionDate: opp.match.eventB.resolutionDate?.toISOString(),
          },
        },
      })),
      count: opportunities.length,
    });
  } catch (error) {
    console.error("Ошибка при поиске арбитража:", error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 }
    );
  }
}


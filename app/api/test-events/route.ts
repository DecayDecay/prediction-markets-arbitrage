import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";

/**
 * API endpoint для создания тестовых событий
 * Создает событие "MegaETH market cap one day after launch" на обеих платформах
 * для тестирования алгоритма матчинга
 */
export async function POST(request: NextRequest) {
  try {
    await logger.info("Создание тестовых событий для матчинга", "system");

    const testEventTitle = "MegaETH market cap one day after launch";
    const testEventIdPolymarket = "test-megaeth-polymarket";
    const testEventIdOpinion = "test-megaeth-opinion";

    // Создаем событие на Polymarket
    const polymarketEvent = await prisma.event.upsert({
      where: {
        platform_eventId: {
          platform: "polymarket",
          eventId: testEventIdPolymarket,
        },
      },
      update: {
        title: testEventTitle,
        yesPrice: 0.65, // 65%
        noPrice: 0.35, // 35%
        volume24h: 500000,
        liquidity: 250000,
        updatedAt: new Date(),
      },
      create: {
        platform: "polymarket",
        eventId: testEventIdPolymarket,
        title: testEventTitle,
        yesPrice: 0.65,
        noPrice: 0.35,
        volume24h: 500000,
        liquidity: 250000,
      },
    });

    // Создаем событие на Opinion (с немного другим названием для теста матчинга)
    const opinionEvent = await prisma.event.upsert({
      where: {
        platform_eventId: {
          platform: "opinion",
          eventId: testEventIdOpinion,
        },
      },
      update: {
        title: "MegaETH market cap one day after launch", // То же название для точного матчинга
        yesPrice: 0.70, // 70% - разница для арбитража
        noPrice: 0.30, // 30%
        volume24h: 300000,
        liquidity: 150000,
        updatedAt: new Date(),
      },
      create: {
        platform: "opinion",
        eventId: testEventIdOpinion,
        title: "MegaETH market cap one day after launch",
        yesPrice: 0.70,
        noPrice: 0.30,
        volume24h: 300000,
        liquidity: 150000,
      },
    });

    await logger.success(
      `Тестовые события созданы: Polymarket (${polymarketEvent.id}), Opinion (${opinionEvent.id})`,
      "system",
      {
        polymarketId: polymarketEvent.id,
        opinionId: opinionEvent.id,
      }
    );

    return NextResponse.json({
      success: true,
      message: "Тестовые события созданы",
      events: {
        polymarket: {
          id: polymarketEvent.id,
          title: polymarketEvent.title,
          yesPrice: polymarketEvent.yesPrice,
          noPrice: polymarketEvent.noPrice,
        },
        opinion: {
          id: opinionEvent.id,
          title: opinionEvent.title,
          yesPrice: opinionEvent.yesPrice,
          noPrice: opinionEvent.noPrice,
        },
      },
    });
  } catch (error) {
    console.error("Ошибка при создании тестовых событий:", error);
    await logger.error(
      `Ошибка при создании тестовых событий: ${error instanceof Error ? error.message : "Unknown error"}`,
      "system"
    );
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 }
    );
  }
}


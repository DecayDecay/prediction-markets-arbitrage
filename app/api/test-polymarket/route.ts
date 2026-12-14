import { NextRequest, NextResponse } from "next/server";
import { fetchMarkets as fetchPolymarket } from "@/lib/scrapers/polymarket";
import { logger } from "@/lib/logger";

/**
 * Тестовый endpoint для проверки скрапинга Polymarket
 * Позволяет проверить лимиты API и логирование
 */
export async function GET(request: NextRequest) {
  try {
    await logger.info("=== НАЧАЛО ТЕСТОВОГО СКРАПИНГА POLYMARKET ===", "polymarket");
    
    const startTime = Date.now();
    const result = await fetchPolymarket();
    const duration = Date.now() - startTime;
    
    await logger.info("=== ЗАВЕРШЕНИЕ ТЕСТОВОГО СКРАПИНГА POLYMARKET ===", "polymarket", {
      duration,
      eventsFound: result.events.length,
      hasError: !!result.error,
      error: result.error,
    });
    
    return NextResponse.json({
      success: true,
      test: "polymarket-scraping",
      duration,
      results: {
        eventsFound: result.events.length,
        error: result.error || null,
        sampleEvents: result.events.slice(0, 5).map(e => ({
          title: e.title,
          eventId: e.eventId,
          volume24h: e.volume24h,
          yesPrice: e.yesPrice,
          noPrice: e.noPrice,
        })),
        // Статистика по объемам
        volumeStats: result.events.length > 0 ? {
          min: Math.min(...result.events.map(e => e.volume24h)),
          max: Math.max(...result.events.map(e => e.volume24h)),
          avg: result.events.reduce((sum, e) => sum + e.volume24h, 0) / result.events.length,
          total: result.events.length,
        } : {
          min: null,
          max: null,
          avg: null,
          total: 0,
          note: "Нет событий после фильтрации (требуется объем > $100k)",
        },
        // Проверка на лимит
        possibleLimit: result.events.length === 1000,
        message: result.events.length === 1000 
          ? "⚠️ Получено ровно 1000 событий - возможно, это лимит API. Проверьте логи для деталей."
          : `Получено ${result.events.length} событий`,
      },
    });
  } catch (error) {
    console.error("Ошибка при тестовом скрапинге Polymarket:", error);
    await logger.error(
      `Ошибка при тестовом скрапинге Polymarket: ${error instanceof Error ? error.message : "Unknown error"}`,
      "polymarket"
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


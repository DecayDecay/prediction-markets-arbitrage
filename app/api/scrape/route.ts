import { NextRequest, NextResponse } from "next/server";
import { fetchMarkets as fetchPolymarket, normalizeEvent as normalizePolymarket } from "@/lib/scrapers/polymarket";
import { fetchMarkets as fetchOpinion, normalizeEvent as normalizeOpinion } from "@/lib/scrapers/opinion";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { saveEventsToDB, deleteClosedEvents } from "@/lib/utils/save-events";

export async function POST(request: NextRequest) {
  try {
    const startTime = Date.now();
    await logger.info("Запуск скрапинга всех платформ", "system");
    
    const results = {
      polymarket: { success: false, events: 0, error: null as string | null },
      opinion: { success: false, events: 0, error: null as string | null },
    };

    // Скрапинг Polymarket и немедленное сохранение
    try {
      await logger.info("Начало скрапинга Polymarket", "polymarket");
      const polymarketResult = await fetchPolymarket();
      if (polymarketResult.error) {
        results.polymarket.error = polymarketResult.error;
        await logger.error(`Ошибка скрапинга Polymarket: ${polymarketResult.error}`, "polymarket");
      } else {
        // Нормализуем все события перед сохранением
        const normalizedEvents = polymarketResult.events.map(event => normalizePolymarket(event));
        
        await logger.info(
          `Polymarket: получено ${normalizedEvents.length} событий, начинаем сохранение в БД`,
          "polymarket",
          { totalFound: normalizedEvents.length }
        );
        
        // Удаляем закрытые события перед сохранением новых
        await deleteClosedEvents("polymarket");
        
        // Сохраняем события сразу после получения
        // Фильтруем по минимальному Volume $10,000
        const saveResult = await saveEventsToDB(normalizedEvents, "polymarket", {
          batchSize: 50,
          delayBetweenBatches: 200,
          minVolume24h: 10000, // Минимальный Volume $10,000
        });
        
        results.polymarket.success = true;
        results.polymarket.events = saveResult.saved;
        await logger.success(
          `Polymarket: сохранено ${saveResult.saved} активных событий (создано: ${saveResult.created}, обновлено: ${saveResult.updated}, пропущено: ${saveResult.skipped})`,
          "polymarket",
          { 
            eventsSaved: saveResult.saved,
            eventsCreated: saveResult.created,
            eventsUpdated: saveResult.updated,
            eventsSkipped: saveResult.skipped,
            totalScraped: normalizedEvents.length,
          }
        );
      }
    } catch (error) {
      results.polymarket.error = error instanceof Error ? error.message : "Unknown error";
      await logger.error(`Ошибка скрапинга Polymarket: ${results.polymarket.error}`, "polymarket");
    }

    // Скрапинг Opinion и немедленное сохранение
    try {
      await logger.info("Начало скрапинга Opinion", "opinion");
      const opinionResult = await fetchOpinion();
      if (opinionResult.error) {
        results.opinion.error = opinionResult.error;
        await logger.error(`Ошибка скрапинга Opinion: ${opinionResult.error}`, "opinion");
      } else {
        // Нормализуем все события перед сохранением
        const normalizedEvents = opinionResult.events.map(event => normalizeOpinion(event));
        
        await logger.info(
          `Opinion: получено ${normalizedEvents.length} событий, начинаем сохранение в БД`,
          "opinion",
          { totalFound: normalizedEvents.length }
        );
        
        // Удаляем закрытые события перед сохранением новых
        await deleteClosedEvents("opinion");
        
        // Сохраняем события сразу после получения
        // Фильтруем по минимальному Volume $5,000
        const saveResult = await saveEventsToDB(normalizedEvents, "opinion", {
          batchSize: 50,
          delayBetweenBatches: 200,
          minVolume24h: 5000, // Минимальный Volume $5,000
        });
        
        results.opinion.success = true;
        results.opinion.events = saveResult.saved;
        await logger.success(
          `Opinion: сохранено ${saveResult.saved} активных событий (создано: ${saveResult.created}, обновлено: ${saveResult.updated}, пропущено: ${saveResult.skipped})`,
          "opinion",
          { 
            eventsSaved: saveResult.saved,
            eventsCreated: saveResult.created,
            eventsUpdated: saveResult.updated,
            eventsSkipped: saveResult.skipped,
            totalScraped: normalizedEvents.length,
          }
        );
      }
    } catch (error) {
      results.opinion.error = error instanceof Error ? error.message : "Unknown error";
      await logger.error(`Ошибка скрапинга Opinion: ${results.opinion.error}`, "opinion");
    }

    const duration = Date.now() - startTime;

    await logger.info(
      `Скрапинг завершен за ${duration}ms. Polymarket: ${results.polymarket.events}, Opinion: ${results.opinion.events}`,
      "system",
      { duration, ...results }
    );

    // Логируем результат
    await prisma.scrapeLog.createMany({
      data: [
        {
          platform: "polymarket",
          status: results.polymarket.success ? "success" : "error",
          eventsFound: results.polymarket.events,
          error: results.polymarket.error,
          duration,
        },
        {
          platform: "opinion",
          status: results.opinion.success ? "success" : "error",
          eventsFound: results.opinion.events,
          error: results.opinion.error,
          duration,
        },
      ],
    });

    return NextResponse.json({
      success: true,
      results,
      duration,
    });
  } catch (error) {
    console.error("Ошибка при скрапинге:", error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 }
    );
  }
}


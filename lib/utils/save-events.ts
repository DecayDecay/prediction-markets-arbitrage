import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import type { MarketEvent } from "@/lib/scrapers/types";

/**
 * Проверяет, является ли событие активным
 * Событие активно, если:
 * - НЕ закрыто (closed: false)
 * - resolutionDate не указано или в будущем (событие еще не разрешено)
 * - endDate в будущем или не указано
 */
export function isEventActive(event: MarketEvent): boolean {
  const now = new Date();
  
  // Если указана дата резолюции и она в прошлом - событие неактивно (уже разрешено)
  if (event.resolutionDate && event.resolutionDate < now) {
    return false;
  }
  
  // Если указана дата окончания и она в прошлом - событие неактивно (закрыто)
  if (event.endDate && event.endDate < now) {
    return false;
  }
  
  // Событие активно, если даты в будущем или не указаны
  return true;
}

/**
 * Сохраняет события в БД пакетами
 * Использует upsert для предотвращения дубликатов
 * Сохраняет только активные события
 */
export async function saveEventsToDB(
  events: MarketEvent[],
  platform: "polymarket" | "opinion",
  options: {
    batchSize?: number;
    delayBetweenBatches?: number;
    minVolume24h?: number;
  } = {}
): Promise<{ saved: number; created: number; updated: number; skipped: number }> {
  const { batchSize = 50, delayBetweenBatches = 200, minVolume24h = 10000 } = options;
  
  // Фильтруем только активные события с хорошим Volume
  const activeEvents = events.filter(event => {
    if (!isEventActive(event)) {
      return false;
    }
    // Для Polymarket: минимальный Volume $10,000
    // Для Opinion: минимальный Volume $5,000
    const minVolume = platform === "polymarket" ? Math.max(minVolume24h, 10000) : Math.max(minVolume24h, 5000);
    return event.volume24h >= minVolume;
  });
  const skipped = events.length - activeEvents.length;
  
  if (skipped > 0) {
    await logger.info(
      `Пропущено ${skipped} неактивных событий (${platform})`,
      platform,
      { total: events.length, active: activeEvents.length, skipped }
    );
  }
  
  if (activeEvents.length === 0) {
    return { saved: 0, created: 0, updated: 0, skipped };
  }
  
  let savedCount = 0;
  let createdCount = 0;
  let updatedCount = 0;
  
  // Сохраняем события пакетами
  for (let i = 0; i < activeEvents.length; i += batchSize) {
    const batch = activeEvents.slice(i, i + batchSize);
    const batchNumber = Math.floor(i / batchSize) + 1;
    const totalBatches = Math.ceil(activeEvents.length / batchSize);
    
    await logger.info(
      `Сохранение пакета ${batchNumber}/${totalBatches} (${batch.length} событий)`,
      platform,
      { batch: batchNumber, totalBatches, batchSize: batch.length }
    );
    
    // Сохраняем пакет
    for (const event of batch) {
      try {
        const result = await prisma.event.upsert({
          where: {
            platform_eventId: {
              platform: event.platform,
              eventId: event.eventId,
            },
          },
          update: {
            title: event.title,
            description: event.description,
            yesPrice: event.yesPrice,
            noPrice: event.noPrice,
            volume24h: event.volume24h,
            liquidity: event.liquidity,
            endDate: event.endDate,
            resolutionDate: event.resolutionDate,
            // updatedAt обновляется автоматически через @updatedAt в Prisma schema
          },
          create: {
            platform: event.platform,
            eventId: event.eventId,
            title: event.title,
            description: event.description,
            yesPrice: event.yesPrice,
            noPrice: event.noPrice,
            volume24h: event.volume24h,
            liquidity: event.liquidity,
            endDate: event.endDate,
            resolutionDate: event.resolutionDate,
          },
        });
        
        savedCount++;
        // Проверяем, было ли это создание или обновление (по дате создания)
        if (result.createdAt.getTime() === result.updatedAt.getTime()) {
          createdCount++;
        } else {
          updatedCount++;
        }
      } catch (error) {
        await logger.error(
          `Ошибка при сохранении события ${event.eventId}: ${error instanceof Error ? error.message : "Unknown error"}`,
          platform
        );
      }
    }
    
    // Небольшая задержка между пакетами
    if (i + batchSize < activeEvents.length) {
      await new Promise(resolve => setTimeout(resolve, delayBetweenBatches));
    }
  }
  
  await logger.info(
    `Сохранение завершено: ${savedCount} событий (создано: ${createdCount}, обновлено: ${updatedCount}, пропущено: ${skipped})`,
    platform,
    { saved: savedCount, created: createdCount, updated: updatedCount, skipped }
  );
  
  return { saved: savedCount, created: createdCount, updated: updatedCount, skipped };
}

/**
 * Удаляет закрытые события из БД
 * Закрытое событие - это событие с endDate или resolutionDate в прошлом
 */
export async function deleteClosedEvents(
  platform?: "polymarket" | "opinion"
): Promise<{ deleted: number }> {
  const now = new Date();
  
  try {
    const whereClause: any = {
      OR: [
        { endDate: { lt: now } },
        { resolutionDate: { lt: now } },
      ],
    };
    
    if (platform) {
      whereClause.platform = platform;
    }
    
    const result = await prisma.event.deleteMany({
      where: whereClause,
    });
    
    await logger.info(
      `Удалено ${result.count} закрытых событий${platform ? ` (${platform})` : ""}`,
      platform || "system",
      { deleted: result.count, platform: platform || "all" }
    );
    
    return { deleted: result.count };
  } catch (error) {
    await logger.error(
      `Ошибка при удалении закрытых событий: ${error instanceof Error ? error.message : "Unknown error"}`,
      platform || "system"
    );
    return { deleted: 0 };
  }
}


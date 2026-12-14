import { fetchMarkets as fetchPolymarket, normalizeEvent as normalizePolymarket } from "../lib/scrapers/polymarket";
import { fetchMarkets as fetchOpinion, normalizeEvent as normalizeOpinion } from "../lib/scrapers/opinion";
import { prisma } from "../lib/prisma";
import { findMatches } from "../lib/matching/algorithm";
import { detectArbitrage } from "../lib/arbitrage/detector";

const SCRAPE_INTERVAL = parseInt(process.env.SCRAPE_INTERVAL_MINUTES || "5") * 60 * 1000;

async function scrapeAndProcess() {
  console.log(`[${new Date().toISOString()}] Начало скрапинга...`);
  const startTime = Date.now();

  try {
    // Скрапинг обеих платформ
    const [polymarketResult, opinionResult] = await Promise.all([
      fetchPolymarket(),
      fetchOpinion(),
    ]);

    // Сохраняем события в БД
    const savedEvents: any[] = [];

    for (const event of polymarketResult.events) {
      const normalized = normalizePolymarket(event);
      const saved = await prisma.event.upsert({
        where: {
          platform_eventId: {
            platform: normalized.platform,
            eventId: normalized.eventId,
          },
        },
        update: {
          title: normalized.title,
          description: normalized.description,
          yesPrice: normalized.yesPrice,
          noPrice: normalized.noPrice,
          volume24h: normalized.volume24h,
          liquidity: normalized.liquidity,
          endDate: normalized.endDate,
          resolutionDate: normalized.resolutionDate,
          updatedAt: new Date(),
        },
        create: {
          platform: normalized.platform,
          eventId: normalized.eventId,
          title: normalized.title,
          description: normalized.description,
          yesPrice: normalized.yesPrice,
          noPrice: normalized.noPrice,
          volume24h: normalized.volume24h,
          liquidity: normalized.liquidity,
          endDate: normalized.endDate,
          resolutionDate: normalized.resolutionDate,
        },
      });
      savedEvents.push(saved);
    }

    for (const event of opinionResult.events) {
      const normalized = normalizeOpinion(event);
      const saved = await prisma.event.upsert({
        where: {
          platform_eventId: {
            platform: normalized.platform,
            eventId: normalized.eventId,
          },
        },
        update: {
          title: normalized.title,
          description: normalized.description,
          yesPrice: normalized.yesPrice,
          noPrice: normalized.noPrice,
          volume24h: normalized.volume24h,
          liquidity: normalized.liquidity,
          endDate: normalized.endDate,
          resolutionDate: normalized.resolutionDate,
          updatedAt: new Date(),
        },
        create: {
          platform: normalized.platform,
          eventId: normalized.eventId,
          title: normalized.title,
          description: normalized.description,
          yesPrice: normalized.yesPrice,
          noPrice: normalized.noPrice,
          volume24h: normalized.volume24h,
          liquidity: normalized.liquidity,
          endDate: normalized.endDate,
          resolutionDate: normalized.resolutionDate,
        },
      });
      savedEvents.push(saved);
    }

    console.log(
      `[${new Date().toISOString()}] Сохранено событий: Polymarket: ${polymarketResult.events.length}, Opinion: ${opinionResult.events.length}`
    );

    // Находим совпадения и арбитражные возможности
    const polymarketEvents = savedEvents.filter((e) => e.platform === "polymarket");
    const opinionEvents = savedEvents.filter((e) => e.platform === "opinion");

    if (polymarketEvents.length > 0 && opinionEvents.length > 0) {
      const matches = await findMatches(polymarketEvents, opinionEvents, 0.9);
      console.log(`[${new Date().toISOString()}] Найдено совпадений: ${matches.length}`);

      const opportunities = matches
        .map((match) => detectArbitrage(match, 0.03))
        .filter((opp): opp is NonNullable<typeof opp> => opp !== null);

      console.log(
        `[${new Date().toISOString()}] Найдено арбитражных возможностей: ${opportunities.length}`
      );

      // Сохраняем возможности в БД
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
    }

    const duration = Date.now() - startTime;

    // Логируем результат
    await prisma.scrapeLog.createMany({
      data: [
        {
          platform: "polymarket",
          status: polymarketResult.error ? "error" : "success",
          eventsFound: polymarketResult.events.length,
          error: polymarketResult.error || null,
          duration,
        },
        {
          platform: "opinion",
          status: opinionResult.error ? "error" : "success",
          eventsFound: opinionResult.events.length,
          error: opinionResult.error || null,
          duration,
        },
      ],
    });

    console.log(
      `[${new Date().toISOString()}] Скрапинг завершен за ${duration}ms`
    );
  } catch (error) {
    console.error(`[${new Date().toISOString()}] Ошибка при скрапинге:`, error);
  }
}

// Запускаем скрапинг сразу и затем по расписанию
console.log(`Worker запущен. Интервал: ${SCRAPE_INTERVAL / 1000 / 60} минут`);

scrapeAndProcess();
setInterval(scrapeAndProcess, SCRAPE_INTERVAL);


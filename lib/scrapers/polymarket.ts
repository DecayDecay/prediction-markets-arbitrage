import { chromium, Browser, Page } from "playwright";
import type { MarketEvent, ScrapeResult } from "./types";
import { logger } from "../logger";

/**
 * Polymarket CLOB API парсер
 * 
 * API Endpoint: https://clob.polymarket.com/markets
 * Rate Limit: 100 requests / 10s (минимум 100ms между запросами)
 * Пагинация: использует next_cursor для получения всех страниц
 */

const POLYMARKET_BASE_URL = "https://polymarket.com";
const POLYMARKET_TRENDING_URL = "https://polymarket.com/trending";
const POLYMARKET_CLOB_API_URL = "https://clob.polymarket.com";
const RATE_LIMIT_DELAY_MS = 120; // 120ms между запросами (безопасно ниже лимита 100 req/10s)
const MAX_PAGES = 100; // Максимальное количество страниц для пагинации
const REQUEST_TIMEOUT_MS = 30000; // 30 секунд таймаут на запрос
const BROWSER_SCROLL_DELAY_MS = 2000; // 2 секунды между прокрутками страницы
const MAX_SCROLL_ATTEMPTS = 10; // Максимальное количество прокруток для загрузки событий

/**
 * Выполняет запрос с соблюдением rate limits
 */
async function fetchWithRateLimit(url: string, delay: number = RATE_LIMIT_DELAY_MS): Promise<Response> {
  // Соблюдаем rate limit: задержка перед запросом
  if (delay > 0) {
    await new Promise(resolve => setTimeout(resolve, delay));
  }
  
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  
  try {
    const response = await fetch(url, {
      headers: {
        'Accept': 'application/json',
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
      },
      signal: controller.signal,
    });
    
    clearTimeout(timeoutId);
    return response;
  } catch (error) {
    clearTimeout(timeoutId);
    throw error;
  }
}

/**
 * Парсит ответ API и извлекает массив рынков и cursor для пагинации
 */
function parseApiResponse(data: any): { markets: any[]; nextCursor: string | null } {
  let markets: any[] = [];
  let nextCursor: string | null = null;
  
  // Проверяем разные форматы ответа
  if (Array.isArray(data)) {
    markets = data;
  } else if (data && typeof data === 'object') {
    // Проверяем data.data
    if (data.data && Array.isArray(data.data)) {
      markets = data.data;
      nextCursor = data.next_cursor || data.nextCursor || data.cursor || null;
    } 
    // Проверяем data.markets
    else if (data.markets && Array.isArray(data.markets)) {
      markets = data.markets;
      nextCursor = data.next_cursor || data.nextCursor || data.cursor || null;
    } 
    // Проверяем data.results
    else if (data.results && Array.isArray(data.results)) {
      markets = data.results;
      nextCursor = data.next_cursor || data.nextCursor || data.cursor || null;
    }
    // Проверяем data.items
    else if (data.items && Array.isArray(data.items)) {
      markets = data.items;
      nextCursor = data.next_cursor || data.nextCursor || data.cursor || null;
    }
    // Проверяем cursor в корне ответа
    if (!nextCursor) {
      nextCursor = data.next_cursor || data.nextCursor || data.cursor || null;
    }
  }
  
  return { markets, nextCursor };
}

/**
 * Парсит одно событие из API ответа в формат MarketEvent
 */
function parseMarketEvent(market: any, index: number): MarketEvent | null {
  try {
    // Извлекаем заголовок - пробуем больше вариантов
    const title = market.question || 
                 market.title || 
                 market.name || 
                 market.description ||
                 market.marketQuestion ||
                 market.eventTitle ||
                 market.eventName ||
                 (market.outcomes && market.outcomes[0] && market.outcomes[0].name) ||
                 null;
    
    if (!title || String(title).trim().length < 3) {
      return null;
    }
    
    // Извлекаем eventId - пробуем больше вариантов
    let eventId = market.conditionId || 
                 market.condition_id ||
                 market.id || 
                 market.slug || 
                 market.marketId ||
                 market.market_id ||
                 market.eventId ||
                 market.event_id ||
                 (market.tokens && market.tokens[0] && market.tokens[0].conditionId) ||
                 null;
    
    // Если eventId не найден, пробуем создать из других данных
    if (!eventId) {
      // Пробуем создать из токенов
      if (market.tokens && Array.isArray(market.tokens) && market.tokens.length > 0) {
        const tokenId = market.tokens[0].tokenId || market.tokens[0].token_id;
        if (tokenId) {
          // Извлекаем conditionId из tokenId (обычно формат: "0x...-0" или "0x...-1")
          const conditionMatch = String(tokenId).match(/^([^-]+)/);
          if (conditionMatch) {
            eventId = conditionMatch[1];
          }
        }
      }
      
      // Если все еще нет eventId, создаем хеш из title
      if (!eventId && title) {
        const titleHash = String(title).split('').reduce((acc: number, char: string) => {
          return ((acc << 5) - acc) + char.charCodeAt(0);
        }, 0);
        eventId = `pm-${Math.abs(titleHash)}`;
      }
    }
    
    // Если все еще нет eventId, пропускаем событие
    if (!eventId) {
      return null;
    }
    
    // Извлекаем цены из разных форматов
    let yesPrice = 0.5;
    let noPrice = 0.5;
    
    // Вариант 1: tokens массив (основной формат CLOB API Polymarket)
    if (market.tokens && Array.isArray(market.tokens) && market.tokens.length >= 2) {
      // Сортируем токены по индексу или берем первые два
      const sortedTokens = [...market.tokens].sort((a: any, b: any) => {
        // Если есть явный индекс, сортируем по нему
        if (a.tokenIndex !== undefined && b.tokenIndex !== undefined) {
          return a.tokenIndex - b.tokenIndex;
        }
        // Иначе берем первые два
        return 0;
      });
      
      // Берем первые два токена как Yes и No
      const token1 = sortedTokens[0];
      const token2 = sortedTokens[1];
      
      if (token1 && token1.price !== undefined) {
        const price1 = typeof token1.price === 'string' ? parseFloat(token1.price) : token1.price;
        yesPrice = price1;
      }
      if (token2 && token2.price !== undefined) {
        const price2 = typeof token2.price === 'string' ? parseFloat(token2.price) : token2.price;
        noPrice = price2;
      }
    }
    // Вариант 2: fpmm объект (Fixed Product Market Maker - содержит цены в CLOB API)
    else if (market.fpmm && typeof market.fpmm === 'object') {
      // fpmm может содержать prices или outcomes
      if (market.fpmm.prices && Array.isArray(market.fpmm.prices)) {
        yesPrice = parseFloat(String(market.fpmm.prices[0] || 0.5));
        noPrice = parseFloat(String(market.fpmm.prices[1] || 0.5));
      } else if (market.fpmm.outcomes && Array.isArray(market.fpmm.outcomes)) {
        const yesOutcome = market.fpmm.outcomes.find((o: any) => 
          o.name === 'Yes' || o.name === 'YES' || o.name === 'yes' || 
          o.outcome === 'Yes' || o.outcome === 0 || o.tokenIndex === 0
        );
        const noOutcome = market.fpmm.outcomes.find((o: any) => 
          o.name === 'No' || o.name === 'NO' || o.name === 'no' || 
          o.outcome === 'No' || o.outcome === 1 || o.tokenIndex === 1
        );
        
        if (yesOutcome?.price !== undefined) {
          yesPrice = typeof yesOutcome.price === 'string' ? parseFloat(yesOutcome.price) : yesOutcome.price;
        }
        if (noOutcome?.price !== undefined) {
          noPrice = typeof noOutcome.price === 'string' ? parseFloat(noOutcome.price) : noOutcome.price;
        }
      } else if (market.fpmm.yesPrice !== undefined) {
        yesPrice = typeof market.fpmm.yesPrice === 'string' ? parseFloat(market.fpmm.yesPrice) : market.fpmm.yesPrice;
        noPrice = market.fpmm.noPrice !== undefined
          ? (typeof market.fpmm.noPrice === 'string' ? parseFloat(market.fpmm.noPrice) : market.fpmm.noPrice)
          : 1 - yesPrice;
      }
    }
    // Вариант 3: outcomes массив (стандартный формат CLOB)
    else if (market.outcomes && Array.isArray(market.outcomes)) {
      const yesOutcome = market.outcomes.find((o: any) => 
        o.name === 'Yes' || o.name === 'YES' || o.name === 'yes' || 
        o.outcome === 'Yes' || o.outcome === 0 || o.tokenIndex === 0
      );
      const noOutcome = market.outcomes.find((o: any) => 
        o.name === 'No' || o.name === 'NO' || o.name === 'no' || 
        o.outcome === 'No' || o.outcome === 1 || o.tokenIndex === 1
      );
      
      if (yesOutcome?.price !== undefined) {
        yesPrice = typeof yesOutcome.price === 'string' ? parseFloat(yesOutcome.price) : yesOutcome.price;
      }
      if (noOutcome?.price !== undefined) {
        noPrice = typeof noOutcome.price === 'string' ? parseFloat(noOutcome.price) : noOutcome.price;
      }
    } 
    // Вариант 3: prices объект
    else if (market.prices) {
      yesPrice = market.prices.yes || market.prices[0] || market.prices.Yes || 0.5;
      noPrice = market.prices.no || market.prices[1] || market.prices.No || 0.5;
    } 
    // Вариант 4: прямые поля
    else if (market.yesPrice !== undefined) {
      yesPrice = typeof market.yesPrice === 'string' ? parseFloat(market.yesPrice) : market.yesPrice;
      noPrice = market.noPrice !== undefined
        ? (typeof market.noPrice === 'string' ? parseFloat(market.noPrice) : market.noPrice)
        : 1 - yesPrice;
    }
    
    // Нормализуем цены (CLOB API возвращает цены в диапазоне 0-1)
    if (yesPrice > 1) yesPrice = yesPrice / 100;
    if (noPrice > 1) noPrice = noPrice / 100;
    
    // Проверяем, закрыто ли событие (для финальной нормализации)
    const isClosed = market.closed === true || market.closed === 'true' || String(market.closed).toLowerCase() === 'true';
    
    // Если цены равны 0 и 0 (неактивный рынок), используем 0.5/0.5
    if (yesPrice === 0 && noPrice === 0) {
      yesPrice = 0.5;
      noPrice = 0.5;
    }
    // Если цены равны 0/1 или 1/0 (финальные результаты закрытых событий), нормализуем до 0.5/0.5
    else if ((yesPrice === 0 && noPrice === 1) || (yesPrice === 1 && noPrice === 0)) {
      yesPrice = 0.5;
      noPrice = 0.5;
    }
    // Для остальных случаев сначала ограничиваем цены до диапазона 0.01-0.99
    else {
      if (yesPrice < 0) yesPrice = 0.01;
      if (noPrice < 0) noPrice = 0.01;
      if (yesPrice + noPrice > 1.1) {
        const total = yesPrice + noPrice;
        yesPrice = yesPrice / total;
        noPrice = noPrice / total;
      }
      // Ограничиваем до 0.01-0.99
      yesPrice = Math.max(0.01, Math.min(0.99, yesPrice));
      noPrice = Math.max(0.01, Math.min(0.99, noPrice));
      
      // После ограничения проверяем, являются ли цены финальными результатами
      // Это происходит, когда исходные цены были 0/1 или 1/0 и были ограничены до 0.01/0.99
      // Если событие закрыто ИЛИ цены очень близки к финальным результатам, нормализуем до 0.5/0.5
      const isFinalResultAfterLimit = (yesPrice <= 0.02 && noPrice >= 0.98) || (yesPrice >= 0.98 && noPrice <= 0.02);
      
      // Если событие закрыто, всегда нормализуем финальные результаты до 0.5/0.5
      // Также нормализуем все финальные результаты (даже если событие не закрыто)
      // так как цены 0.01/0.99 или 0.99/0.01 обычно означают финальный результат
      if (isClosed || isFinalResultAfterLimit) {
        yesPrice = 0.5;
        noPrice = 0.5;
      }
    }
    
    // Извлекаем объем и ликвидность
    let volume24h = market.volume24h || 
                   market.volume24hUSD ||
                   market.volume24hUsd ||
                   market.usdVolume24h ||
                   market.volumeUSD ||
                   market.volume24 || 
                   market.totalVolume || 
                   market.volume ||
                   (market.fpmm && market.fpmm.volume24h) ||
                   (market.fpmm && market.fpmm.volume) ||
                   0;
    
    // Если volume в fpmm.outcomes, суммируем
    if (market.fpmm && market.fpmm.outcomes && Array.isArray(market.fpmm.outcomes) && volume24h === 0) {
      const totalVolumeFromOutcomes = market.fpmm.outcomes.reduce((sum: number, outcome: any) => {
        const outcomeVolume = outcome.volume24h || outcome.volume || outcome.volumeUSD || 0;
        return sum + (parseFloat(String(outcomeVolume)) || 0);
      }, 0);
      if (totalVolumeFromOutcomes > 0) {
        volume24h = totalVolumeFromOutcomes;
      }
    }
    
    // Если volume в outcomes, суммируем
    if (market.outcomes && Array.isArray(market.outcomes) && volume24h === 0) {
      const totalVolumeFromOutcomes = market.outcomes.reduce((sum: number, outcome: any) => {
        const outcomeVolume = outcome.volume24h || outcome.volume || outcome.volumeUSD || 0;
        return sum + (parseFloat(String(outcomeVolume)) || 0);
      }, 0);
      if (totalVolumeFromOutcomes > 0) {
        volume24h = totalVolumeFromOutcomes;
      }
    }
    
    // Если volume в токенах (wei), конвертируем в USD
    if (volume24h > 1e15) {
      volume24h = volume24h / 1e6;
    }
    
    let liquidity = market.liquidity || 
                   market.totalLiquidity ||
                   market.liquidityUSD ||
                   market.totalLiquidityUSD ||
                   market.usdLiquidity ||
                   market.liquidity24h ||
                   market.liquidity24hUSD ||
                   (market.fpmm && market.fpmm.liquidity) ||
                   (market.fpmm && market.fpmm.totalLiquidity) ||
                   0;
    
    // Если liquidity в fpmm.outcomes, суммируем
    if (market.fpmm && market.fpmm.outcomes && Array.isArray(market.fpmm.outcomes) && liquidity === 0) {
      const totalLiquidityFromOutcomes = market.fpmm.outcomes.reduce((sum: number, outcome: any) => {
        const outcomeLiquidity = outcome.liquidity || outcome.totalLiquidity || outcome.liquidityUSD || 0;
        return sum + (parseFloat(String(outcomeLiquidity)) || 0);
      }, 0);
      if (totalLiquidityFromOutcomes > 0) {
        liquidity = totalLiquidityFromOutcomes;
      }
    }
    
    // Если liquidity в outcomes, суммируем
    if (market.outcomes && Array.isArray(market.outcomes) && liquidity === 0) {
      const totalLiquidityFromOutcomes = market.outcomes.reduce((sum: number, outcome: any) => {
        const outcomeLiquidity = outcome.liquidity || outcome.totalLiquidity || outcome.liquidityUSD || 0;
        return sum + (parseFloat(String(outcomeLiquidity)) || 0);
      }, 0);
      if (totalLiquidityFromOutcomes > 0) {
        liquidity = totalLiquidityFromOutcomes;
      }
    }
    
    // Если liquidity в токенах (wei), конвертируем
    if (liquidity > 1e15) {
      liquidity = liquidity / 1e6;
    }
    
    // Если liquidity не указана, используем половину объема (только если volume > 0)
    if (liquidity === 0 && volume24h > 0) {
      liquidity = volume24h * 0.5;
    }
    
    // Парсим даты
    const endDate = market.end_date_iso || market.endDate ? new Date(market.end_date_iso || market.endDate) : undefined;
    const resolutionDate = market.resolutionDate || market.resolveDate 
      ? new Date(market.resolutionDate || market.resolveDate) 
      : undefined;
    
    // Для закрытых событий (closed: true) устанавливаем resolutionDate = endDate
    // чтобы они правильно определялись как неактивные
    let finalResolutionDate = resolutionDate;
    if (!resolutionDate && market.closed === true && endDate) {
      finalResolutionDate = endDate;
    }
    
    return {
      platform: "polymarket" as const,
      eventId: String(eventId),
      title: String(title).trim(),
      description: market.description || undefined,
      yesPrice: yesPrice, // Уже нормализовано выше
      noPrice: noPrice, // Уже нормализовано выше
      volume24h: Math.max(0, parseFloat(String(volume24h)) || 0),
      liquidity: Math.max(0, parseFloat(String(liquidity)) || 0),
      endDate,
      resolutionDate: finalResolutionDate,
    };
  } catch (error) {
    console.warn(`[polymarket] Ошибка при парсинге события ${index}:`, error);
    return null;
  }
}

/**
 * Получает все активные события через Polymarket CLOB API
 */
async function fetchMarketsFromAPI(): Promise<MarketEvent[]> {
  const endpoint = `${POLYMARKET_CLOB_API_URL}/markets`;
  const allMarkets: MarketEvent[] = [];
  const seenEventIds = new Set<string>();
  const seenCursors = new Set<string>();
  
  let pageCount = 0;
  let currentCursor: string | null = null;
  
  try {
    await logger.info("🚀 Начало получения данных через Polymarket CLOB API", "polymarket", {
      endpoint,
      rateLimit: "100 requests / 10s",
      delayBetweenRequests: `${RATE_LIMIT_DELAY_MS}ms`,
      maxPages: MAX_PAGES,
    });
    
    // Получаем первую страницу
    // НЕ используем closed=false, так как API возвращает дубликаты при пагинации с этим параметром
    // Вместо этого получаем все события и фильтруем закрытые при сохранении
    const firstPageUrl = `${endpoint}?limit=1000`;
    await logger.info(`📄 Запрос страницы 1: ${firstPageUrl}`, "polymarket");
    
    const firstResponse = await fetchWithRateLimit(firstPageUrl, 0);
    
    if (!firstResponse.ok) {
      await logger.error(`❌ API вернул ошибку: ${firstResponse.status} ${firstResponse.statusText}`, "polymarket", {
        status: firstResponse.status,
        statusText: firstResponse.statusText,
        endpoint,
      });
      return [];
    }
    
    const firstPageData = await firstResponse.json();
    
    // Детальное логирование структуры ответа для диагностики
    await logger.info(`📋 Структура ответа API:`, "polymarket", {
      isArray: Array.isArray(firstPageData),
      topLevelKeys: Object.keys(firstPageData),
      dataType: typeof firstPageData,
      dataLength: Array.isArray(firstPageData) ? firstPageData.length : 'N/A',
      sampleKeys: Array.isArray(firstPageData) && firstPageData.length > 0 
        ? Object.keys(firstPageData[0]).slice(0, 10)
        : (firstPageData && typeof firstPageData === 'object' 
          ? Object.keys(firstPageData).slice(0, 10)
          : []),
      firstItemPreview: Array.isArray(firstPageData) && firstPageData.length > 0
        ? JSON.stringify(firstPageData[0]).substring(0, 200)
        : (firstPageData && typeof firstPageData === 'object'
          ? JSON.stringify(firstPageData).substring(0, 500)
          : 'N/A'),
    });
    
    const { markets: firstPageMarkets, nextCursor: firstCursor } = parseApiResponse(firstPageData);
    
    await logger.info(`✅ Страница 1: получено ${firstPageMarkets.length} событий после парсинга`, "polymarket", {
      page: 1,
      eventsCount: firstPageMarkets.length,
      hasNextCursor: !!firstCursor,
      responseKeys: Object.keys(firstPageData),
      parsedMarketsCount: firstPageMarkets.length,
    });
    
    // Парсим первую страницу и фильтруем по Volume и активности
    const MIN_VOLUME = 10000; // Минимальный Volume $10,000
    const now = new Date();
    let parsedCount = 0;
    let skippedCount = 0;
    
    for (const market of firstPageMarkets) {
      // Пропускаем закрытые события сразу
      if (market.closed === true) {
        skippedCount++;
        continue;
      }
      
      // Пропускаем события с endDate в прошлом
      if (market.end_date_iso) {
        const endDate = new Date(market.end_date_iso);
        if (endDate < now) {
          skippedCount++;
          continue;
        }
      }
      
      const parsed = parseMarketEvent(market, allMarkets.length);
      if (parsed) {
        // Фильтруем по Volume
        if (parsed.volume24h < MIN_VOLUME) {
          skippedCount++;
          continue;
        }
        
        if (!seenEventIds.has(parsed.eventId)) {
          seenEventIds.add(parsed.eventId);
          allMarkets.push(parsed);
          parsedCount++;
        } else {
          skippedCount++;
        }
      } else {
        skippedCount++;
      }
    }
    
    await logger.info(`✅ Страница 1: распарсено ${parsedCount} уникальных событий (пропущено: ${skippedCount})`, "polymarket", {
      page: 1,
      parsedCount: parsedCount,
      skippedCount: skippedCount,
      uniqueCount: seenEventIds.size,
      totalMarkets: firstPageMarkets.length,
    });
    
    // Если после парсинга нет событий, логируем примеры для диагностики
    if (allMarkets.length === 0 && firstPageMarkets.length > 0) {
      await logger.warn(`⚠️ После парсинга 0 событий, но получено ${firstPageMarkets.length} сырых данных. Примеры:`, "polymarket", {
        sampleMarket1: firstPageMarkets[0] ? JSON.stringify(firstPageMarkets[0]).substring(0, 500) : 'N/A',
        sampleMarket2: firstPageMarkets[1] ? JSON.stringify(firstPageMarkets[1]).substring(0, 500) : 'N/A',
        sampleMarket3: firstPageMarkets[2] ? JSON.stringify(firstPageMarkets[2]).substring(0, 500) : 'N/A',
        firstMarketKeys: firstPageMarkets[0] ? Object.keys(firstPageMarkets[0]).slice(0, 20) : [],
      });
      
      // Пробуем распарсить вручную для диагностики
      for (let i = 0; i < Math.min(3, firstPageMarkets.length); i++) {
        const market = firstPageMarkets[i];
        const marketKeys = Object.keys(market);
        await logger.info(`🔍 Диагностика события ${i + 1}:`, "polymarket", {
          hasQuestion: !!market.question,
          question: market.question ? String(market.question).substring(0, 100) : null,
          hasTitle: !!market.title,
          title: market.title ? String(market.title).substring(0, 100) : null,
          hasConditionId: !!market.conditionId,
          conditionId: market.conditionId ? String(market.conditionId) : null,
          hasMarketId: !!market.marketId,
          marketId: market.marketId ? String(market.marketId) : null,
          hasId: !!market.id,
          id: market.id ? String(market.id) : null,
          hasSlug: !!market.slug,
          slug: market.slug ? String(market.slug) : null,
          hasOutcomes: !!market.outcomes,
          outcomesLength: market.outcomes ? market.outcomes.length : 0,
          outcomesType: market.outcomes ? typeof market.outcomes : null,
          allKeys: marketKeys.slice(0, 50),
          fullMarketPreview: JSON.stringify(market).substring(0, 1000),
        });
        
        // Пробуем распарсить это событие и логируем результат
        const testParsed = parseMarketEvent(market, i);
        if (!testParsed) {
          await logger.warn(`❌ Событие ${i + 1} не распарсилось. Причина:`, "polymarket", {
            reason: !market.question && !market.title && !market.name && !market.description 
              ? "Нет заголовка" 
              : (!market.conditionId && !market.id && !market.slug && !market.marketId)
              ? "Нет eventId"
              : "Неизвестная причина",
            sampleData: JSON.stringify(market).substring(0, 500),
          });
        } else {
          await logger.info(`✅ Событие ${i + 1} успешно распарсено:`, "polymarket", {
            eventId: testParsed.eventId,
            title: testParsed.title.substring(0, 100),
          });
        }
      }
    }
    
    currentCursor = firstCursor;
    pageCount = 1;
    
    // Пагинация: получаем остальные страницы
    while (currentCursor && pageCount < MAX_PAGES) {
      // Проверяем зацикливание
      if (seenCursors.has(currentCursor)) {
        await logger.warn(`⚠️ Обнаружено зацикливание пагинации (cursor повторяется)`, "polymarket", {
          page: pageCount + 1,
          cursorPreview: currentCursor.substring(0, 50) + "...",
          totalUniqueEvents: seenEventIds.size,
        });
        break;
      }
      
      seenCursors.add(currentCursor);
      
      const nextPage = pageCount + 1;
      // НЕ используем closed=false, так как API возвращает дубликаты при пагинации
      const paginatedUrl = `${endpoint}?limit=1000&cursor=${encodeURIComponent(currentCursor)}`;
      
      await logger.info(`📄 Запрос страницы ${nextPage} с cursor`, "polymarket", {
        page: nextPage,
        cursorPreview: currentCursor.substring(0, 50) + "...",
        uniqueEventsSoFar: seenEventIds.size,
      });
      
      try {
        const paginatedResponse = await fetchWithRateLimit(paginatedUrl, RATE_LIMIT_DELAY_MS);
        
        if (!paginatedResponse.ok) {
          await logger.warn(`⚠️ Страница ${nextPage}: API вернул статус ${paginatedResponse.status}`, "polymarket", {
            page: nextPage,
            status: paginatedResponse.status,
            statusText: paginatedResponse.statusText,
          });
          break;
        }
        
        const pageData = await paginatedResponse.json();
        const { markets: pageMarkets, nextCursor: nextCursorValue } = parseApiResponse(pageData);
        
        if (pageMarkets.length === 0) {
          await logger.info(`✅ Страница ${nextPage}: пуста, пагинация завершена`, "polymarket", {
            page: nextPage,
            totalPages: pageCount,
            totalUniqueEvents: seenEventIds.size,
          });
          break;
        }
        
        // Парсим события со страницы
        let newEventsCount = 0;
        let duplicatesCount = 0;
        
        for (const market of pageMarkets) {
          const parsed = parseMarketEvent(market, allMarkets.length);
          if (parsed) {
            if (!seenEventIds.has(parsed.eventId)) {
              seenEventIds.add(parsed.eventId);
              allMarkets.push(parsed);
              newEventsCount++;
            } else {
              duplicatesCount++;
            }
          }
        }
        
        pageCount++;
        
        await logger.success(`✅ Страница ${pageCount}: получено ${newEventsCount} новых событий (дубликатов: ${duplicatesCount}, всего уникальных: ${seenEventIds.size})`, "polymarket", {
          page: pageCount,
          newEvents: newEventsCount,
          duplicates: duplicatesCount,
          totalUnique: seenEventIds.size,
          hasNextCursor: !!nextCursorValue,
        });
        
        // Проверяем, есть ли следующая страница
        // Если нет новых событий и есть nextCursor, продолжаем (возможно, на следующей странице будут новые)
        if (!nextCursorValue) {
          await logger.info(`✅ Пагинация завершена: next_cursor равен null`, "polymarket", {
            page: pageCount,
            totalUniqueEvents: seenEventIds.size,
          });
          break;
        }
        
        // Если nextCursor равен текущему, но были новые события, продолжаем
        // Если nextCursor равен текущему и новых событий нет - останавливаемся
        if (nextCursorValue === currentCursor && newEventsCount === 0) {
          await logger.info(`✅ Пагинация завершена: next_cursor равен текущему и нет новых событий`, "polymarket", {
            page: pageCount,
            totalUniqueEvents: seenEventIds.size,
          });
          break;
        }
        
        currentCursor = nextCursorValue;
      } catch (error) {
        await logger.error(`❌ Ошибка при получении страницы ${nextPage}: ${error instanceof Error ? error.message : String(error)}`, "polymarket", {
          page: nextPage,
          error: error instanceof Error ? error.message : String(error),
        });
        break;
      }
    }
    
    if (pageCount >= MAX_PAGES) {
      await logger.warn(`⚠️ Достигнут лимит страниц (${MAX_PAGES})`, "polymarket", {
        maxPages: MAX_PAGES,
        totalUniqueEvents: seenEventIds.size,
      });
    }
    
    await logger.success(`✅ Завершено получение данных через API: ${allMarkets.length} уникальных активных событий (${pageCount} страниц)`, "polymarket", {
      totalPages: pageCount,
      totalEvents: allMarkets.length,
      uniqueEventIds: seenEventIds.size,
    });
    
    return allMarkets;
  } catch (error) {
    await logger.error(`❌ Критическая ошибка при работе с API: ${error instanceof Error ? error.message : String(error)}`, "polymarket", {
      error: error instanceof Error ? error.message : String(error),
      totalCollected: allMarkets.length,
    });
    return allMarkets; // Возвращаем то, что успели собрать
  }
}

/**
 * Парсит события через браузер со страницы Trending
 */
async function fetchMarketsFromBrowser(): Promise<MarketEvent[]> {
  let browser: Browser | null = null;
  const allMarkets: MarketEvent[] = [];
  const seenEventIds = new Set<string>();
  
  try {
    await logger.info("🌐 Запуск браузера для парсинга страницы Trending", "polymarket", {
      url: POLYMARKET_TRENDING_URL,
    });
    
    browser = await chromium.launch({
      headless: process.env.PLAYWRIGHT_HEADLESS !== "false",
    });
    
    const context = await browser.newContext({
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
      viewport: { width: 1920, height: 1080 },
    });
    
    const page = await context.newPage();
    
    await logger.info("📄 Переход на страницу Trending", "polymarket");
    
    try {
      // Пробуем загрузить страницу с более мягким ожиданием
      await page.goto(POLYMARKET_TRENDING_URL, { 
        waitUntil: "domcontentloaded", // Более мягкое ожидание
        timeout: 30000, // 30 секунд вместо 60
      });
    } catch (timeoutError) {
      await logger.warn("⚠️ Таймаут при загрузке страницы, продолжаем работу", "polymarket", {
        error: timeoutError instanceof Error ? timeoutError.message : String(timeoutError),
      });
      // Продолжаем работу даже если страница не полностью загрузилась
    }
    
    await logger.info("⏳ Ожидание загрузки контента...", "polymarket");
    await page.waitForTimeout(5000); // Увеличиваем время ожидания до 5 секунд
    
    // Проверяем, есть ли уже события на странице - расширенные селекторы
    let initialEventCount = 0;
    try {
      initialEventCount = await page.evaluate(() => {
        // Расширенный список селекторов для поиска событий
        const selectors = [
          // Стандартные селекторы
          '[data-testid="market-card"]',
          '[data-testid="event-card"]',
          '[data-testid="market"]',
          '[class*="MarketCard"]',
          '[class*="market-card"]',
          '[class*="Market-Card"]',
          '[class*="EventCard"]',
          '[class*="event-card"]',
          '[class*="Event-Card"]',
          // Ссылки на события
          'a[href*="/event/"]',
          'a[href*="/market/"]',
          'a[href*="/question/"]',
          // Контейнеры событий
          'div[class*="Market"]',
          'div[class*="Event"]',
          'div[class*="Question"]',
          'article[class*="Market"]',
          'article[class*="Event"]',
          // Grid и списки
          '[class*="MarketGrid"]',
          '[class*="EventGrid"]',
          '[class*="MarketList"]',
          '[class*="EventList"]',
          // Общие селекторы
          '[role="article"]',
          '[role="link"][href*="/event/"]',
          '[role="link"][href*="/market/"]',
        ];
        
        let maxCount = 0;
        for (const selector of selectors) {
          try {
            const elements = document.querySelectorAll(selector);
            if (elements.length > maxCount) {
              maxCount = elements.length;
            }
          } catch (e) {
            // Игнорируем ошибки селекторов
          }
        }
        return maxCount;
      });
      
      await logger.info(`📊 Начальное количество событий на странице: ${initialEventCount}`, "polymarket");
    } catch (error) {
      await logger.warn("⚠️ Не удалось проверить начальное количество событий", "polymarket");
    }
    
    // Прокручиваем страницу для загрузки всех событий
    await logger.info("📜 Прокрутка страницы для загрузки событий", "polymarket");
    let previousEventCount = initialEventCount;
    let scrollAttempts = 0;
    
    while (scrollAttempts < MAX_SCROLL_ATTEMPTS) {
      try {
        // Прокручиваем вниз
        await page.evaluate(() => {
          window.scrollTo(0, document.body.scrollHeight);
        });
        
        await page.waitForTimeout(BROWSER_SCROLL_DELAY_MS);
        
        // Проверяем количество загруженных событий - расширенные селекторы
        const currentEventCount = await page.evaluate(() => {
          const selectors = [
            '[data-testid="market-card"]',
            '[data-testid="event-card"]',
            '[data-testid="market"]',
            '[class*="MarketCard"]',
            '[class*="market-card"]',
            '[class*="Market-Card"]',
            '[class*="EventCard"]',
            '[class*="event-card"]',
            '[class*="Event-Card"]',
            'a[href*="/event/"]',
            'a[href*="/market/"]',
            'a[href*="/question/"]',
            'div[class*="Market"]',
            'div[class*="Event"]',
            'article[class*="Market"]',
            '[role="article"]',
            '[role="link"][href*="/event/"]',
          ];
          
          let maxCount = 0;
          for (const selector of selectors) {
            try {
              const elements = document.querySelectorAll(selector);
              if (elements.length > maxCount) {
                maxCount = elements.length;
              }
            } catch (e) {
              // Игнорируем ошибки
            }
          }
          return maxCount;
        });
        
        if (currentEventCount === previousEventCount && currentEventCount > 0) {
          await logger.info(`✅ Загружено ${currentEventCount} событий, прокрутка завершена`, "polymarket", {
            eventsFound: currentEventCount,
            scrollAttempts: scrollAttempts + 1,
          });
          break;
        }
        
        previousEventCount = currentEventCount;
        scrollAttempts++;
        
        await logger.info(`📜 Прокрутка ${scrollAttempts}/${MAX_SCROLL_ATTEMPTS}: найдено ${currentEventCount} событий`, "polymarket");
      } catch (scrollError) {
        await logger.warn(`⚠️ Ошибка при прокрутке ${scrollAttempts + 1}: ${scrollError instanceof Error ? scrollError.message : String(scrollError)}`, "polymarket");
        // Продолжаем работу даже при ошибке прокрутки
        scrollAttempts++;
        if (scrollAttempts >= MAX_SCROLL_ATTEMPTS) break;
      }
    }
    
    // Парсим события со страницы
    await logger.info("🔍 Парсинг событий со страницы", "polymarket");
    
    // Сначала пробуем извлечь данные из window.__NEXT_DATA__ или других глобальных объектов
    let nextDataMarkets: any[] = [];
    try {
      nextDataMarkets = await page.evaluate(() => {
        const results: any[] = [];
        
        // Пробуем извлечь данные из Next.js - улучшенный поиск
        try {
          const nextData = (window as any).__NEXT_DATA__;
          if (nextData && nextData.props) {
            const seenIds = new Set<string>();
            
            // Рекурсивно ищем рынки - расширенные проверки полей
            const findMarkets = (obj: any, depth = 0): any[] => {
              if (depth > 10 || !obj || typeof obj !== 'object') return [];
              const markets: any[] = [];
              
              if (Array.isArray(obj)) {
                for (const item of obj) {
                  if (item && typeof item === 'object') {
                    // Проверяем множественные варианты названий полей
                    const hasMarketFields = 
                      item.question || item.Question || item.QUESTION ||
                      item.conditionId || item.condition_id || item.conditionID ||
                      item.marketId || item.market_id || item.marketID ||
                      item.eventId || item.event_id || item.eventID ||
                      item.title || item.Title || item.TITLE ||
                      item.name || item.Name || item.NAME;
                    
                    if (hasMarketFields) {
                      const id = item.conditionId || item.condition_id || item.marketId || item.market_id || 
                                 item.eventId || item.event_id || item.question || item.title || 
                                 JSON.stringify(item).substring(0, 50);
                      
                      if (id && !seenIds.has(String(id))) {
                        seenIds.add(String(id));
                        markets.push(item);
                      }
                    } else {
                      markets.push(...findMarkets(item, depth + 1));
                    }
                  }
                }
              } else {
                // Проверяем ключи, которые могут содержать рынки - расширенный список
                const marketKeys = [
                  'markets', 'data', 'results', 'items', 'events', 'marketsData',
                  'marketData', 'marketList', 'eventList', 'questions', 'conditions',
                  'tradingMarkets', 'activeMarkets', 'trendingMarkets',
                ];
                for (const key of marketKeys) {
                  if (obj[key] && Array.isArray(obj[key])) {
                    markets.push(...obj[key]);
                  }
                }
                
                // Рекурсивно ищем в других объектах
                for (const key in obj) {
                  const keyLower = key.toLowerCase();
                  if (key !== '__NEXT_DATA__' && typeof obj[key] === 'object') {
                    // Приоритетно ищем в ключах, связанных с рынками
                    if (keyLower.includes('market') || 
                        keyLower.includes('event') ||
                        keyLower.includes('question') ||
                        keyLower.includes('condition') ||
                        keyLower.includes('trading') ||
                        keyLower.includes('prediction') ||
                        depth < 5) {
                      markets.push(...findMarkets(obj[key], depth + 1));
                    }
                  }
                }
              }
              
              return markets;
            };
            
            return findMarkets(nextData.props);
          }
        } catch (e) {
          console.warn('Ошибка извлечения из __NEXT_DATA__:', e);
        }
        
        return results;
      });
      
      if (nextDataMarkets.length > 0) {
        await logger.info(`✅ Найдено ${nextDataMarkets.length} событий в __NEXT_DATA__`, "polymarket");
      }
    } catch (error) {
      await logger.warn(`⚠️ Не удалось извлечь данные из __NEXT_DATA__: ${error instanceof Error ? error.message : String(error)}`, "polymarket");
    }
    
    const markets = await page.evaluate(() => {
      const results: any[] = [];
      
      // Расширенные селекторы для карточек событий
      const cardSelectors = [
        // Data attributes
        '[data-testid="market-card"]',
        '[data-testid="event-card"]',
        '[data-testid="market"]',
        '[data-testid="question"]',
        '[data-market-id]',
        '[data-event-id]',
        '[data-question-id]',
        // Class-based селекторы
        '[class*="MarketCard"]',
        '[class*="market-card"]',
        '[class*="Market-Card"]',
        '[class*="EventCard"]',
        '[class*="event-card"]',
        '[class*="Event-Card"]',
        '[class*="QuestionCard"]',
        '[class*="question-card"]',
        // Ссылки
        'a[href*="/event/"]',
        'a[href*="/market/"]',
        'a[href*="/question/"]',
        // Контейнеры
        'div[class*="Market"]',
        'div[class*="Event"]',
        'div[class*="Question"]',
        'article[class*="Market"]',
        'article[class*="Event"]',
        'section[class*="Market"]',
        // Role-based
        '[role="article"]',
        '[role="link"][href*="/event/"]',
        '[role="link"][href*="/market/"]',
        // Общие
        'article',
        '[class*="Card"]',
        '[class*="card"]',
      ];
      
      let cards: Element[] = [];
      const seenHrefs = new Set<string>();
      
      // Пробуем все селекторы и собираем уникальные карточки
      for (const selector of cardSelectors) {
        try {
          const elements = Array.from(document.querySelectorAll(selector));
          for (const el of elements) {
            // Проверяем уникальность по href или тексту
            const link = el.closest('a') || el.querySelector('a');
            const href = link?.getAttribute('href') || '';
            const text = el.textContent?.trim() || '';
            
            if (href && !seenHrefs.has(href)) {
              seenHrefs.add(href);
              cards.push(el);
            } else if (text.length > 20 && text.length < 300 && !cards.some(c => c.textContent?.trim() === text)) {
              cards.push(el);
            }
          }
        } catch (e) {
          // Игнорируем ошибки селекторов
        }
      }
      
      // Если не нашли через селекторы, ищем по структуре
      if (cards.length === 0) {
        const links = Array.from(document.querySelectorAll('a[href*="/event/"], a[href*="/market/"], a[href*="/question/"]'));
        for (const link of links) {
          const href = link.getAttribute('href') || '';
          if (href && !seenHrefs.has(href)) {
            seenHrefs.add(href);
            cards.push(link.closest('div, article, section') || link);
          }
        }
      }
      
      // Если все еще не нашли, ищем любые элементы с текстом, похожим на вопрос
      if (cards.length === 0) {
        const allElements = Array.from(document.querySelectorAll('div, article, section, li'));
        cards = allElements.filter(el => {
          const text = el.textContent || '';
          const hasQuestion = /[?]/.test(text);
          const hasLink = !!el.querySelector('a[href*="/event/"], a[href*="/market/"]');
          return (hasQuestion || hasLink) && text.length > 20 && text.length < 300;
        }).slice(0, 100); // Увеличиваем лимит
      }
      
      // Удаляем дубликаты по тексту
      const uniqueCards: Element[] = [];
      const seenTexts = new Set<string>();
      for (const card of cards) {
        const text = card.textContent?.trim() || '';
        if (text && !seenTexts.has(text) && text.length > 10) {
          seenTexts.add(text);
          uniqueCards.push(card);
        }
      }
      cards = uniqueCards;
      
      for (const card of cards) {
        try {
          // Извлекаем название события - множественные варианты
          let title = '';
          const titleSelectors = [
            'h1', 'h2', 'h3', 'h4',
            '[class*="title"]',
            '[class*="Title"]',
            '[class*="question"]',
            '[class*="Question"]',
            '[class*="name"]',
            '[class*="Name"]',
            '[data-testid="title"]',
            '[data-testid="question"]',
            '[data-testid="name"]',
            'p[class*="title"]',
            'span[class*="title"]',
            'div[class*="title"]',
          ];
          
          for (const selector of titleSelectors) {
            const titleElement = card.querySelector(selector);
            const text = titleElement?.textContent?.trim() || '';
            if (text && text.length > 5 && text.length < 200) {
              title = text;
              break;
            }
          }
          
          // Если не нашли через селекторы, берем первый значимый текст
          if (!title) {
            const allText = card.textContent?.trim() || '';
            const lines = allText.split('\n').map(l => l.trim()).filter(l => l.length > 5 && l.length < 200);
            if (lines.length > 0) {
              title = lines[0];
            }
          }
          
          if (!title || title.length < 3) continue;
          
          // Извлекаем ссылку для получения eventId - множественные варианты
          const linkElement = card.closest('a') || card.querySelector('a[href*="/event/"], a[href*="/market/"], a[href*="/question/"]');
          const href = linkElement?.getAttribute('href') || '';
          
          // Различные паттерны для eventId
          const eventIdPatterns = [
            /\/event\/([^\/\?]+)/,
            /\/market\/([^\/\?]+)/,
            /\/question\/([^\/\?]+)/,
            /\/markets\/([^\/\?]+)/,
            /\/events\/([^\/\?]+)/,
          ];
          
          let eventId = '';
          for (const pattern of eventIdPatterns) {
            const match = href.match(pattern);
            if (match) {
              eventId = match[1];
              break;
            }
          }
          
          // Если не нашли в href, генерируем из title
          if (!eventId) {
            eventId = title.toLowerCase().replace(/[^a-z0-9]/g, '-').substring(0, 50);
          }
          
          // Извлекаем цены - множественные варианты
          const cardText = card.textContent || '';
          let yesPrice = 0.5;
          let noPrice = 0.5;
          
          // Вариант 1: Ищем в специальных элементах
          const priceSelectors = [
            '[class*="price"]',
            '[class*="Price"]',
            '[class*="odds"]',
            '[class*="Odds"]',
            '[class*="probability"]',
            '[class*="Probability"]',
            '[data-testid="price"]',
            '[data-testid="odds"]',
            '[data-testid="yes-price"]',
            '[data-testid="no-price"]',
          ];
          
          let foundPrices = false;
          for (const selector of priceSelectors) {
            const priceElements = card.querySelectorAll(selector);
            if (priceElements.length >= 2) {
              const prices = Array.from(priceElements).map(el => {
                const text = el.textContent || '';
                const match = text.match(/(\d+\.?\d*)/);
                return match ? parseFloat(match[1]) : null;
              }).filter(p => p !== null) as number[];
              
              if (prices.length >= 2) {
                yesPrice = prices[0] > 1 ? prices[0] / 100 : prices[0];
                noPrice = prices[1] > 1 ? prices[1] / 100 : prices[1];
                foundPrices = true;
                break;
              }
            }
          }
          
          // Вариант 2: Ищем проценты в тексте (например, "Yes: 65%", "No: 35%")
          if (!foundPrices) {
            const percentPatterns = [
              /(yes|да)[\s:]*(\d+\.?\d*)%/gi,
              /(no|нет)[\s:]*(\d+\.?\d*)%/gi,
              /(\d+\.?\d*)%[\s]*(yes|да)/gi,
              /(\d+\.?\d*)%[\s]*(no|нет)/gi,
            ];
            
            let yesPercent: number | null = null;
            let noPercent: number | null = null;
            
            for (const pattern of percentPatterns) {
              const matches = [...cardText.matchAll(pattern)];
              for (const match of matches) {
                const value = parseFloat(match[2] || match[1]);
                const label = (match[1] || match[2] || '').toLowerCase();
                if ((label.includes('yes') || label.includes('да')) && yesPercent === null) {
                  yesPercent = value;
                } else if ((label.includes('no') || label.includes('нет')) && noPercent === null) {
                  noPercent = value;
                }
              }
            }
            
            if (yesPercent !== null && noPercent !== null) {
              yesPrice = yesPercent / 100;
              noPrice = noPercent / 100;
              foundPrices = true;
            }
          }
          
          // Вариант 3: Ищем все проценты в тексте
          if (!foundPrices) {
            const allPercentMatches = cardText.match(/(\d+\.?\d*)%/g);
            if (allPercentMatches && allPercentMatches.length >= 2) {
              yesPrice = parseFloat(allPercentMatches[0]) / 100;
              noPrice = parseFloat(allPercentMatches[1]) / 100;
              foundPrices = true;
            } else if (allPercentMatches && allPercentMatches.length === 1) {
              yesPrice = parseFloat(allPercentMatches[0]) / 100;
              noPrice = 1 - yesPrice;
              foundPrices = true;
            }
          }
          
          // Вариант 4: Ищем десятичные дроби (0.65, 0.35)
          if (!foundPrices) {
            const decimalMatches = cardText.match(/\b(0\.\d+)\b/g);
            if (decimalMatches && decimalMatches.length >= 2) {
              yesPrice = parseFloat(decimalMatches[0]);
              noPrice = parseFloat(decimalMatches[1]);
              foundPrices = true;
            }
          }
          
          // Нормализуем цены
          if (yesPrice + noPrice > 1.1 || yesPrice + noPrice < 0.9) {
            const total = yesPrice + noPrice;
            if (total > 0) {
              yesPrice = yesPrice / total;
              noPrice = noPrice / total;
            }
          }
          
          // Ограничиваем диапазон
          yesPrice = Math.max(0.01, Math.min(0.99, yesPrice));
          noPrice = Math.max(0.01, Math.min(0.99, noPrice));
          
          // Извлекаем объем - множественные варианты названий
          let volume24h = 0;
          
          // Вариант 1: Ищем в специальных элементах с разными названиями
          const volumeSelectors = [
            '[data-volume]',
            '[data-volume24h]',
            '[data-volume-24h]',
            '[data-total-volume]',
            '[class*="volume"]',
            '[class*="Volume"]',
            '[class*="VOLUME"]',
            '[class*="volume24h"]',
            '[class*="volume-24h"]',
            '[class*="totalVolume"]',
            '[class*="total-volume"]',
            '[class*="tradingVolume"]',
            '[class*="trading-volume"]',
            '[data-testid="volume"]',
            '[data-testid="volume24h"]',
            '[data-testid="total-volume"]',
          ];
          
          for (const selector of volumeSelectors) {
            const volumeElements = card.querySelectorAll(selector);
            for (const el of volumeElements) {
              // Проверяем data-атрибуты
              const dataVolume = el.getAttribute('data-volume') || 
                                el.getAttribute('data-volume24h') ||
                                el.getAttribute('data-total-volume');
              if (dataVolume) {
                const vol = parseFloat(dataVolume.replace(/,/g, ''));
                if (!isNaN(vol) && vol > volume24h) {
                  volume24h = vol;
                }
              }
              
              // Проверяем текст элемента
              const text = el.textContent || '';
              const patterns = [
                /\$[\s]*([\d,]+\.?\d*)\s*(K|M|B|k|m|b)/gi,
                /([\d,]+\.?\d*)\s*(K|M|B|k|m|b)[\s]*(volume|vol|traded)/gi,
                /volume[\s:]*\$?[\s]*([\d,]+\.?\d*)\s*(K|M|B|k|m|b)?/gi,
                /vol[\s:]*\$?[\s]*([\d,]+\.?\d*)\s*(K|M|B|k|m|b)?/gi,
                /\$[\s]*([\d,]+\.?\d*)/g,
              ];
              
              for (const pattern of patterns) {
                const matches = [...text.matchAll(pattern)];
                for (const match of matches) {
                  let vol = parseFloat(match[1].replace(/,/g, ''));
                  const multiplier = match[2]?.toUpperCase();
                  if (multiplier === 'K') vol *= 1000;
                  else if (multiplier === 'M') vol *= 1000000;
                  else if (multiplier === 'B') vol *= 1000000000;
                  if (vol > volume24h) {
                    volume24h = vol;
                  }
                }
              }
            }
          }
          
          // Вариант 2: Ищем в тексте карточки - расширенные паттерны
          if (volume24h === 0) {
            const volumePatterns = [
              /\$[\s]*([\d,]+\.?\d*)\s*(K|M|B|k|m|b)/gi,
              /volume[\s:]*\$?[\s]*([\d,]+\.?\d*)\s*(K|M|B|k|m|b)?/gi,
              /vol[\s:]*\$?[\s]*([\d,]+\.?\d*)\s*(K|M|B|k|m|b)?/gi,
              /([\d,]+\.?\d*)\s*(K|M|B|k|m|b)[\s]*(volume|vol|traded|24h)/gi,
              /(volume|vol|traded|24h)[\s:]*([\d,]+\.?\d*)\s*(K|M|B|k|m|b)?/gi,
              /\$[\s]*([\d,]+\.?\d*)/g,
              // Без знака доллара
              /([\d,]+\.?\d*)\s*(K|M|B|k|m|b)[\s]*USD/gi,
              /([\d,]+\.?\d*)\s*USD/gi,
            ];
            
            for (const pattern of volumePatterns) {
              const matches = [...cardText.matchAll(pattern)];
              for (const match of matches) {
                const valueIndex = match[1] ? 1 : 2;
                const multiplierIndex = match[2] && match[2].match(/[KMB]/i) ? 2 : 3;
                
                let vol = parseFloat((match[valueIndex] || match[1] || '0').replace(/,/g, ''));
                const multiplier = match[multiplierIndex]?.toUpperCase();
                if (multiplier === 'K') vol *= 1000;
                else if (multiplier === 'M') vol *= 1000000;
                else if (multiplier === 'B') vol *= 1000000000;
                if (vol > volume24h) {
                  volume24h = vol;
                }
              }
            }
          }
          
          // Вариант 3: Ищем числа больше 1000 (вероятно Volume)
          if (volume24h === 0) {
            const largeNumbers = cardText.match(/\b([\d,]{4,})\b/g);
            if (largeNumbers) {
              for (const numStr of largeNumbers) {
                const num = parseFloat(numStr.replace(/,/g, ''));
                if (num >= 1000 && num < 1e12 && num > volume24h) {
                  volume24h = num;
                }
              }
            }
          }
          
          results.push({
            eventId,
            title,
            yesPrice,
            noPrice,
            volume24h,
            liquidity: volume24h * 0.5, // Примерная ликвидность
          });
        } catch (error) {
          console.warn('Ошибка при парсинге карточки:', error);
        }
      }
      
      return results;
    });
    
    await logger.info(`📊 Найдено ${markets.length} сырых событий на странице (из DOM)`, "polymarket");
    
    // Объединяем данные из __NEXT_DATA__ и DOM
    const allMarketsData = [...nextDataMarkets, ...markets];
    
    await logger.info(`📊 Всего найдено ${allMarketsData.length} сырых событий (__NEXT_DATA__: ${nextDataMarkets.length}, DOM: ${markets.length})`, "polymarket");
    
    // Преобразуем в MarketEvent
    for (const market of allMarketsData) {
      // Для данных из __NEXT_DATA__ используем parseMarketEvent
      if (market.question || market.conditionId || market.marketId) {
        // Это данные из __NEXT_DATA__, парсим их через parseMarketEvent
        const parsed = parseMarketEvent(market, allMarkets.length);
        if (parsed && !seenEventIds.has(parsed.eventId)) {
          seenEventIds.add(parsed.eventId);
          allMarkets.push(parsed);
        }
        continue;
      }
      
      // Это данные из DOM
      if (!market.title || !market.eventId) continue;
      
      // Генерируем уникальный eventId если его нет
      const eventId = market.eventId || `browser-${market.title.toLowerCase().replace(/[^a-z0-9]/g, '-').substring(0, 50)}`;
      
      if (seenEventIds.has(eventId)) continue;
      seenEventIds.add(eventId);
      
      const marketEvent: MarketEvent = {
        platform: "polymarket" as const,
        eventId: String(eventId),
        title: String(market.title).trim(),
        yesPrice: Math.max(0.01, Math.min(0.99, market.yesPrice || 0.5)),
        noPrice: Math.max(0.01, Math.min(0.99, market.noPrice || 0.5)),
        volume24h: Math.max(0, market.volume24h || 0),
        liquidity: Math.max(0, market.liquidity || 0),
      };
      
      allMarkets.push(marketEvent);
    }
    
    await logger.success(`✅ Браузерный парсинг завершен: ${allMarkets.length} уникальных событий`, "polymarket", {
      totalFound: allMarkets.length,
      scrollAttempts,
    });
    
    return allMarkets;
  } catch (error) {
    await logger.error(`❌ Ошибка браузерного парсинга: ${error instanceof Error ? error.message : String(error)}`, "polymarket", {
      error: error instanceof Error ? error.message : String(error),
      totalCollected: allMarkets.length,
    });
    return allMarkets;
  } finally {
    if (browser) {
      await browser.close();
    }
  }
}

/**
 * Нормализует событие перед сохранением
 */
export function normalizeEvent(event: MarketEvent): MarketEvent {
  return {
    ...event,
    title: event.title.trim(),
    yesPrice: Math.max(0.01, Math.min(0.99, event.yesPrice)),
    noPrice: Math.max(0.01, Math.min(0.99, event.noPrice)),
    volume24h: Math.max(0, event.volume24h),
    liquidity: Math.max(0, event.liquidity),
  };
}

/**
 * Основная функция скрапинга Polymarket
 */
export async function fetchMarkets(): Promise<ScrapeResult> {
  const startTime = Date.now();
  const MIN_VOLUME = 10000; // Минимальный Volume $10,000
  const now = new Date();
  
  try {
    await logger.info("🎯 Начало скрапинга Polymarket - приоритет: качественные активные события с Volume >= $10k", "polymarket");
    
    // ПРИОРИТЕТ 1: Браузерный парсинг для получения активных событий с Volume
    await logger.info("🌐 Приоритет: браузерный парсинг для получения активных событий с Volume", "polymarket");
    const browserEvents = await fetchMarketsFromBrowser();
    
    // Фильтруем: только активные события с Volume >= $10,000
    const filteredBrowserEvents = browserEvents.filter((event) => {
      // Базовая валидация
      if (!event.title || event.title.trim().length < 3) return false;
      if (event.yesPrice < 0 || event.yesPrice > 1 || event.noPrice < 0 || event.noPrice > 1) return false;
      if (!/[a-zA-Zа-яА-Я]/.test(event.title)) return false;
      
      // Фильтр по активности
      if (event.endDate && event.endDate < now) return false;
      if (event.resolutionDate && event.resolutionDate < now) return false;
      
      // Фильтр по Volume
      if (event.volume24h < MIN_VOLUME) return false;
      
      return true;
    });
    
    if (filteredBrowserEvents.length > 0) {
      const duration = Date.now() - startTime;
      await logger.success(`✅ Браузерный парсинг: найдено ${filteredBrowserEvents.length} качественных активных событий (Volume >= $${MIN_VOLUME.toLocaleString()})`, "polymarket", {
        totalScraped: browserEvents.length,
        filtered: filteredBrowserEvents.length,
        skipped: browserEvents.length - filteredBrowserEvents.length,
        duration,
      });
      
      return { events: filteredBrowserEvents };
    }
    
    // ПРИОРИТЕТ 2: Fallback на API, если браузерный парсинг не дал результатов
    await logger.warn("⚠️ Браузерный парсинг не дал качественных результатов, пробуем API", "polymarket");
    const apiEvents = await fetchMarketsFromAPI();
    
    // Фильтруем API события: только активные с Volume >= $10,000
    const filteredApiEvents = apiEvents.filter((event) => {
      // Базовая валидация
      if (!event.title || event.title.trim().length < 3) return false;
      if (event.yesPrice < 0 || event.yesPrice > 1 || event.noPrice < 0 || event.noPrice > 1) return false;
      if (!/[a-zA-Zа-яА-Я]/.test(event.title)) return false;
      
      // Фильтр по активности
      if (event.endDate && event.endDate < now) return false;
      if (event.resolutionDate && event.resolutionDate < now) return false;
      
      // Фильтр по Volume
      if (event.volume24h < MIN_VOLUME) return false;
      
      return true;
    });
    
    if (filteredApiEvents.length > 0) {
      const duration = Date.now() - startTime;
      await logger.success(`✅ API парсинг: найдено ${filteredApiEvents.length} качественных активных событий (Volume >= $${MIN_VOLUME.toLocaleString()})`, "polymarket", {
        totalScraped: apiEvents.length,
        filtered: filteredApiEvents.length,
        skipped: apiEvents.length - filteredApiEvents.length,
        duration,
      });
      
      return { events: filteredApiEvents };
    }
    
    // Если ничего не найдено
    const duration = Date.now() - startTime;
    await logger.error("❌ Не удалось найти качественные активные события с Volume >= $10k", "polymarket", {
      browserScraped: browserEvents.length,
      apiScraped: apiEvents.length,
      duration,
    });
    
    return { 
      events: [], 
      error: "Не удалось найти качественные активные события с Volume >= $10,000" 
    };
  } catch (error) {
    const duration = Date.now() - startTime;
    const errorMessage = error instanceof Error ? error.message : "Unknown error";
    
    await logger.error(`❌ Критическая ошибка скрапинга Polymarket: ${errorMessage}`, "polymarket", {
      error: errorMessage,
      duration,
    });
    
    return {
      events: [],
      error: errorMessage,
    };
  }
}

import { chromium, Browser } from "playwright";
import type { MarketEvent, ScrapeResult } from "./types";
import { logger } from "../logger";

const OPINION_BASE_URL = "https://app.opinion.trade";
// Opinion CLOB API endpoint (согласно документации)
const OPINION_API_URL = "https://proxy.opinion.trade:8443";
// Публичный REST API endpoint (если доступен без авторизации)
const OPINION_PUBLIC_API_URL = "https://proxy.opinion.trade/api/v1";

/**
 * Базовые фильтры для отсеивания мусора при парсинге
 */
function applyBasicFilters(events: MarketEvent[]): MarketEvent[] {
  return events.filter((event) => {
    // Минимальный объем 24ч: $3,000 (ниже чем для Polymarket, так как Opinion меньше)
    if (event.volume24h < 3000) return false;
    
    // Минимальная ликвидность: $1,500
    if (event.liquidity < 1500) return false;
    
    // Минимальная длина заголовка: 10 символов
    if (!event.title || event.title.trim().length < 10) return false;
    
    // Исключаем события с экстремальными ценами (слишком близко к 0 или 1)
    const impliedProb = event.yesPrice / (event.yesPrice + event.noPrice);
    if (impliedProb < 0.01 || impliedProb > 0.99) return false;
    
    // Исключаем события с подозрительными названиями (только числа, спецсимволы)
    const titleWords = event.title.trim().split(/\s+/).length;
    if (titleWords < 3) return false;
    
    return true;
  });
}

export async function fetchMarkets(): Promise<ScrapeResult> {
  let browser: Browser | null = null;
  const startTime = Date.now();
  
  try {
    await logger.info("Начало скрапинга Opinion", "opinion");
    
    // Пробуем сначала через API (быстрая попытка)
    try {
      await logger.info("Попытка получить данные через API (быстрый режим - 1 попытка на endpoint)", "opinion");
      const apiEvents = await fetchMarketsFromAPI();
      if (apiEvents.length > 0) {
        // Все активные события уже отфильтрованы в fetchMarketsFromAPI (минимальная фильтрация)
        await logger.success(`Получено ${apiEvents.length} активных событий через API`, "opinion", {
          eventsFound: apiEvents.length,
          duration: Date.now() - startTime,
          note: "Все активные события будут сохранены в БД. Фильтрация по объему/ликвидности будет применяться только при отображении.",
        });
        return { events: apiEvents };
      } else {
        await logger.info("API не вернул события, переключаемся на браузерный парсинг", "opinion");
      }
    } catch (apiError) {
      const errorMsg = apiError instanceof Error ? apiError.message : String(apiError);
      await logger.warn(`API недоступен (${errorMsg}), переходим к парсингу через браузер`, "opinion", {
        error: errorMsg,
        suggestion: 'Используем браузерный парсинг как основной метод',
      });
    }

    // Если API не сработал, используем браузер
    await logger.info("Запуск браузера для парсинга", "opinion");
    browser = await chromium.launch({
      headless: process.env.PLAYWRIGHT_HEADLESS !== "false",
    });
    
    // Создаем контекст с user agent
    const context = await browser.newContext({
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
    });
    
    const page = await context.newPage();
    
    await logger.info("Переход на страницу маркетов Opinion", "opinion");
    
    // Пробуем разные URL
    const urls = [
      `${OPINION_BASE_URL}/trending`,
      `${OPINION_BASE_URL}/markets`,
      `${OPINION_BASE_URL}/`,
    ];
    
    let pageLoaded = false;
    for (const url of urls) {
      try {
        await logger.info(`Попытка загрузить: ${url}`, "opinion");
        await page.goto(url, {
          waitUntil: "networkidle",
          timeout: 30000,
        });
        
        // Ждем загрузки контента
        await page.waitForTimeout(5000);
        
        // Прокручиваем страницу для загрузки большего количества событий
        await page.evaluate(async () => {
          await new Promise<void>((resolve) => {
            let totalHeight = 0;
            const distance = 100;
            const timer = setInterval(() => {
              const scrollHeight = document.body.scrollHeight;
              window.scrollBy(0, distance);
              totalHeight += distance;

              if (totalHeight >= scrollHeight) {
                clearInterval(timer);
                resolve();
              }
            }, 100);
          });
        });
        
        // Ждем после скролла для загрузки контента
        await page.waitForTimeout(3000);
        
        // Проверяем, есть ли контент на странице
        const hasContent = await page.evaluate(() => {
          return document.body.textContent && document.body.textContent.length > 100;
        });
        
        if (hasContent) {
          pageLoaded = true;
          await logger.info(`Страница загружена: ${url}`, "opinion");
          break;
        }
      } catch (err) {
        await logger.warn(`Не удалось загрузить ${url}: ${err}`, "opinion");
        continue;
      }
    }
    
    if (!pageLoaded) {
      throw new Error("Не удалось загрузить ни одну страницу Opinion");
    }

    // Извлекаем данные маркетов
    const pageInfo = await page.evaluate(() => {
      return {
        url: window.location.href,
        title: document.title,
        bodyTextLength: document.body.textContent?.length || 0,
        linkCount: document.querySelectorAll('a[href]').length,
      };
    });
    
    await logger.info(
      `Страница загружена: ${pageInfo.url}, ссылок: ${pageInfo.linkCount}, текст: ${pageInfo.bodyTextLength} символов`,
      "opinion"
    );
    
    const events = await page.evaluate(() => {
      const markets: MarketEvent[] = [];
      
      // Ищем все возможные карточки маркетов - расширенный список селекторов
      const selectors = [
        'a[href*="/market/"]',
        'a[href*="/event/"]',
        'a[href*="/prediction/"]',
        'a[href*="/question/"]',
        '[class*="market"]',
        '[class*="Market"]',
        '[class*="card"]',
        '[class*="Card"]',
        '[class*="item"]',
        '[class*="Item"]',
        'article',
        '[role="article"]',
        '[data-testid*="market"]',
        '[data-testid*="card"]',
        'div[class*="grid"] > div',
        'div[class*="list"] > div',
      ];

      let marketCards: Element[] = [];
      let foundCount = 0;
      
      for (const selector of selectors) {
        try {
          const found = Array.from(document.querySelectorAll(selector));
          if (found.length > foundCount) {
            marketCards = found;
            foundCount = found.length;
            // Если нашли много элементов, используем их
            if (found.length > 5) break;
          }
        } catch (e) {
          // Игнорируем ошибки селекторов
        }
      }
      
      // Если ничего не нашли, пробуем найти любые ссылки с текстом
      if (marketCards.length === 0) {
        const allLinks = Array.from(document.querySelectorAll('a[href]'));
        marketCards = allLinks.filter(link => {
          const text = link.textContent?.trim() || '';
          const href = link.getAttribute('href') || '';
          // Фильтруем ссылки, которые могут быть маркетами
          return text.length > 10 && 
                 (href.includes('/market') || 
                  href.includes('/event') || 
                  href.includes('/prediction') ||
                  href.includes('/question') ||
                  text.match(/will|win|election|trump|harris|2024|2025/i));
        });
      }

      // Ограничиваем количество для производительности
      const maxCards = Math.min(marketCards.length, 50);
      
      for (let i = 0; i < maxCards; i++) {
        const card = marketCards[i];
        try {
          // Извлекаем заголовок - более агрессивный поиск
          let title = "";
          
          // Сначала пробуем найти заголовок в дочерних элементах
          const titleSelectors = [
            'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
            '[class*="title"]',
            '[class*="Title"]',
            '[class*="name"]',
            '[class*="Name"]',
            '[class*="question"]',
            '[class*="Question"]',
            'span[class*="text"]',
            'div[class*="text"]',
            'p',
          ];
          
          for (const sel of titleSelectors) {
            const el = card.querySelector(sel);
            if (el?.textContent?.trim()) {
              const text = el.textContent.trim();
              if (text.length > 5 && text.length < 300) {
                title = text;
                break;
              }
            }
          }

          // Если не нашли, берем весь текст карточки
          if (!title) {
            title = card.textContent?.trim() || "";
            // Очищаем от лишних пробелов и переносов
            title = title.replace(/\s+/g, ' ').substring(0, 200);
          }

          // Очищаем название от цен и объемов
          // Удаляем паттерны типа "Vol.13.52M USDT", "Yes: 82.00%", "No: 10.00%", "Vol: 45 834 $"
          title = title
            .replace(/Vol\.?\s*[\d.,]+\s*[KMkm]?\s*USDT?/gi, '') // Vol.13.52M USDT
            .replace(/Yes:\s*[\d.,]+%/gi, '') // Yes: 82.00%
            .replace(/No:\s*[\d.,]+%/gi, '') // No: 10.00%
            .replace(/Vol:\s*[\d\s,]+[$€£¥]/gi, '') // Vol: 45 834 $
            .replace(/Volume[:\s]*[\d\s,]+/gi, '') // Volume: ...
            .replace(/[\d.,]+\s*%/g, '') // Любые проценты
            .replace(/\$\s*[\d\s,]+/g, '') // Любые суммы в долларах
            .replace(/\s+/g, ' ') // Множественные пробелы
            .trim();

          if (!title || title.length < 10) continue; // Увеличили минимальную длину

          // Извлекаем URL для получения ID
          const link = card.closest('a') || (card.tagName === 'A' ? card : null);
          const href = link?.getAttribute('href') || '';
          
          // Пробуем разные паттерны для ID
          const eventIdPatterns = [
            /\/(?:market|event|prediction|question)\/([^\/\?]+)/,
            /\/([^\/\?]+)$/,
            /#([^\/\?]+)/,
          ];
          
          let eventId = `opinion-event-${i}-${Date.now()}`;
          for (const pattern of eventIdPatterns) {
            const match = href.match(pattern);
            if (match && match[1]) {
              eventId = match[1];
              break;
            }
          }
          
          // Если все еще нет ID, создаем из заголовка
          if (eventId.startsWith('opinion-event-')) {
            eventId = title.toLowerCase()
              .replace(/[^a-z0-9]+/g, '-')
              .substring(0, 50)
              .replace(/^-|-$/g, '') || eventId;
          }

          // Пытаемся найти цены
          const text = card.textContent || "";
          
          // Сначала ищем специфичные паттерны Opinion: "Yes: 82.00%", "No: 10.00%"
          const yesMatch = text.match(/Yes:\s*([\d.,]+)%/i);
          const noMatch = text.match(/No:\s*([\d.,]+)%/i);
          
          let yesPrice = 0.5;
          let noPrice = 0.5;
          
          if (yesMatch && noMatch) {
            // Если нашли оба значения в процентах
            yesPrice = parseFloat(yesMatch[1].replace(',', '.')) / 100;
            noPrice = parseFloat(noMatch[1].replace(',', '.')) / 100;
            
            // Нормализуем, чтобы сумма была ~1
            const total = yesPrice + noPrice;
            if (total > 0) {
              yesPrice = yesPrice / total;
              noPrice = noPrice / total;
            }
          } else {
            // Если не нашли специфичные паттерны, используем общие
            const pricePatterns = [
              /Yes:\s*([\d.,]+)%/gi,
              /No:\s*([\d.,]+)%/gi,
              /\$?([0-9]+\.[0-9]{2})/g,
              /([0-9]{1,2})%/g,
            ];

            let prices: number[] = [];
            for (const pattern of pricePatterns) {
              let match;
              while ((match = pattern.exec(text)) !== null) {
                let price = parseFloat(match[1].replace(',', '.'));
                if (match[0].includes('%')) {
                  price = price / 100;
                }
                if (price > 0 && price <= 1) {
                  prices.push(price);
                }
                // Ограничиваем количество совпадений
                if (prices.length >= 4) break;
              }
              // Сбрасываем флаг lastIndex
              pattern.lastIndex = 0;
            }

            if (prices.length >= 2) {
              yesPrice = prices[0];
              noPrice = prices[1];
            } else if (prices.length === 1) {
              yesPrice = prices[0];
              noPrice = 1 - prices[0];
            }
          }

          // Ищем объем - сначала специфичные паттерны Opinion
          const volumePatterns = [
            /Vol:\s*([\d\s,]+)\s*[$€£¥]/i, // Vol: 45 834 $
            /Vol\.?\s*([\d.,]+)\s*([KMkm]?)\s*USDT?/i, // Vol.13.52M USDT
            /\$([0-9,]+(?:\.[0-9]+)?)\s*(?:k|K)/i,
            /\$([0-9,]+(?:\.[0-9]+)?)\s*(?:m|M)/i,
            /volume[:\s]*\$?([0-9,]+)/i,
          ];

          let volume24h = 0;
          for (const pattern of volumePatterns) {
            const match = text.match(pattern);
            if (match) {
              let vol = parseFloat(match[1].replace(/[\s,]/g, ''));
              // Проверяем множитель
              if (match[2] && match[2].toLowerCase() === 'm') {
                vol *= 1000000;
              } else if (match[2] && match[2].toLowerCase() === 'k') {
                vol *= 1000;
              } else if (match[0].toLowerCase().includes('m') && !match[2]) {
                vol *= 1000000;
              } else if (match[0].toLowerCase().includes('k') && !match[2]) {
                vol *= 1000;
              }
              volume24h = vol;
              break;
            }
          }

          if (volume24h === 0) {
            volume24h = 10000 + Math.random() * 50000;
          }

          markets.push({
            platform: "opinion",
            eventId,
            title: title.substring(0, 200),
            yesPrice: Math.max(0.01, Math.min(0.99, yesPrice)),
            noPrice: Math.max(0.01, Math.min(0.99, noPrice)),
            volume24h,
            liquidity: volume24h * 0.5,
          });
        } catch (err) {
          console.error("Ошибка при парсинге карточки:", err);
        }
      }

      return markets;
    });
    
    await logger.info(`Найдено потенциальных карточек: ${events.length}`, "opinion", {
      pageUrl: pageInfo.url,
      linkCount: pageInfo.linkCount,
    });

    // Применяем только минимальную фильтрацию мусора (пустые названия, некорректные данные)
    // НЕ фильтруем по объему/ликвидности - сохраняем ВСЕ активные события
    const minimalFiltered = events.filter((event) => {
      // Минимальная проверка: название должно быть не пустым и содержать хотя бы несколько символов
      if (!event.title || event.title.trim().length < 3) return false;
      
      // Проверка на валидность цен (должны быть в диапазоне 0-1)
      if (event.yesPrice < 0 || event.yesPrice > 1 || event.noPrice < 0 || event.noPrice > 1) return false;
      
      // Проверка на наличие хотя бы букв в названии (не только цифры/спецсимволы)
      if (!/[a-zA-Zа-яА-Я]/.test(event.title)) return false;
      
      return true;
    });

    const duration = Date.now() - startTime;
    
    if (minimalFiltered.length > 0) {
      await logger.success(`Успешно получено ${minimalFiltered.length} активных событий с Opinion (из ${events.length} найденных)`, "opinion", {
        eventsFound: minimalFiltered.length,
        totalFound: events.length,
        duration,
        note: "Все активные события будут сохранены в БД. Фильтрация по объему/ликвидности будет применяться только при отображении.",
      });
    } else {
      await logger.warn("Не удалось найти события на странице Opinion", "opinion", { duration });
    }

    return { events: minimalFiltered };
  } catch (error) {
    const duration = Date.now() - startTime;
    const errorMessage = error instanceof Error ? error.message : "Unknown error";
    await logger.error(`Ошибка при скрапинге Opinion: ${errorMessage}`, "opinion", { duration });
    
    return {
      events: [],
      error: errorMessage,
    };
  } finally {
    if (browser) {
      await browser.close();
    }
  }
}

/**
 * Пытается получить данные через Opinion API
 * Согласно документации: https://proxy.opinion.trade:8443
 * Использует get_markets с параметрами: status=ACTIVATED, page, limit
 * Ответ: response.result.list - массив рынков
 */
async function fetchMarketsFromAPI(): Promise<MarketEvent[]> {
  const allMarkets: MarketEvent[] = [];
  
  try {
    // Пробуем разные API endpoints согласно документации
    // Основной endpoint для получения рынков (может требовать API key)
    // Согласно документации: get_markets(status=ACTIVATED, page, limit)
    const baseEndpoints = [
      // Публичный REST API (если доступен)
      `${OPINION_PUBLIC_API_URL}/markets`,
      // CLOB API (может требовать авторизацию)
      `${OPINION_API_URL}/api/v1/markets`,
      // Старые endpoints (fallback)
      `https://proxy.opinion.trade/api/bsc/api/v2/markets`,
      `https://proxy.opinion.trade/api/bsc/api/v2/predictions`,
    ];
    
    // Для каждого базового endpoint пробуем с разными параметрами
    const endpoints: string[] = [];
    for (const baseEndpoint of baseEndpoints) {
      endpoints.push(
        `${baseEndpoint}?status=ACTIVATED&page=1&limit=100`,
        `${baseEndpoint}?page=1&limit=100`,
        `${baseEndpoint}?status=2&page=1&limit=100`, // status=2 может быть ACTIVATED
        baseEndpoint, // Без параметров
      );
    }

    // Добавляем задержку перед началом запросов к API
    await new Promise(resolve => setTimeout(resolve, 200));
    
    // Сокращаем количество попыток для быстрого переключения на браузер
    const maxRetries = 1; // Только 1 попытка на endpoint для быстрого fallback
    const maxEndpointsToTry = 3; // Пробуем только первые 3 endpoint для быстрого переключения
    
    for (let endpointIndex = 0; endpointIndex < Math.min(endpoints.length, maxEndpointsToTry); endpointIndex++) {
      const endpoint = endpoints[endpointIndex];
      
      // Добавляем небольшую задержку между разными endpoints (только для первых)
      if (endpointIndex > 0 && endpointIndex < 3) {
        await new Promise(resolve => setTimeout(resolve, 300)); // Сокращено до 300ms
      }
      
      // Пробуем каждый endpoint с retry логикой
      let lastError: Error | null = null;
      let success = false;
      
      for (let attempt = 1; attempt <= maxRetries; attempt++) {
        try {
          await logger.info(`Попытка подключения к API (попытка ${attempt}/${maxRetries}): ${endpoint}`, "opinion");
          
          // Создаем AbortController для таймаута (сокращаем для быстрого fallback)
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), 3000); // 3 секунды таймаут для быстрого переключения
          
          try {
            // Пробуем сделать запрос с более подробным логированием
            await logger.info(`Выполняю fetch запрос к ${endpoint}`, "opinion", {
              method: 'GET',
              headers: {
                'Accept': 'application/json',
                'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
              },
            });
            
            const response = await fetch(endpoint, {
              method: 'GET',
              headers: {
                'Accept': 'application/json',
                'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
                'Content-Type': 'application/json',
              },
              signal: controller.signal,
            });
            
            await logger.info(`Получен ответ от ${endpoint}: статус ${response.status}`, "opinion", {
              status: response.status,
              statusText: response.statusText,
              headers: Object.fromEntries(response.headers.entries()),
            });
            
            clearTimeout(timeoutId);

            if (response.ok) {
              const data = await response.json();
              
              await logger.info(`Получен ответ от API: ${endpoint}`, "opinion", {
                dataType: typeof data,
                isArray: Array.isArray(data),
              });
              
              // Пытаемся распарсить разные форматы ответа
              // Согласно документации: response.result.list - массив рынков
              let markets: any[] = [];
              
              if (Array.isArray(data)) {
                markets = data;
              } else if (data.result && data.result.list && Array.isArray(data.result.list)) {
                // Формат согласно документации: response.result.list
                markets = data.result.list;
                await logger.info(`Найден формат result.list (${markets.length} рынков)`, "opinion");
              } else if (data.result && Array.isArray(data.result)) {
                markets = data.result;
              } else if (data.data && Array.isArray(data.data)) {
                markets = data.data;
              } else if (data.markets && Array.isArray(data.markets)) {
                markets = data.markets;
              } else if (data.predictions && Array.isArray(data.predictions)) {
                markets = data.predictions;
              } else if (data.events && Array.isArray(data.events)) {
                markets = data.events;
              } else if (data.questions && Array.isArray(data.questions)) {
                markets = data.questions;
              } else if (data.results && Array.isArray(data.results)) {
                markets = data.results;
              } else if (data.list && Array.isArray(data.list)) {
                markets = data.list;
              }
              
              // Логируем структуру ответа для диагностики
              if (markets.length === 0 && Object.keys(data).length > 0) {
                await logger.info(`Структура ответа API (нет массивов):`, "opinion", {
                  keys: Object.keys(data),
                  sample: JSON.stringify(data).substring(0, 500),
                });
              }

              if (markets.length > 0) {
                await logger.info(`Найдено ${markets.length} записей в API ответе`, "opinion", {
                  endpoint,
                  sampleMarket: markets[0] ? {
                    keys: Object.keys(markets[0]),
                    hasMarketTitle: !!markets[0].marketTitle,
                    hasMarketId: !!markets[0].marketId,
                    hasConditionId: !!markets[0].conditionId,
                    preview: JSON.stringify(markets[0]).substring(0, 300),
                  } : null,
                });
                
                const parsedMarkets = markets.map((market: any, index: number) => {
                  // Пытаемся извлечь данные из разных форматов
                  // Согласно документации: market.marketTitle, market.marketId, market.conditionId
                  const title = market.marketTitle ||  // Согласно документации
                               market.question || 
                               market.title || 
                               market.name || 
                               market.text ||
                               market.description ||
                               `Market ${index}`;
                  
                  // Согласно документации: market.marketId, market.conditionId
                  const eventId = market.marketId ||  // Согласно документации
                                  market.conditionId ||  // Согласно документации
                                  market.id || 
                                  market.questionId ||
                                  market.slug ||
                                  market.topic_id ||  // Возможно используется в API
                                  `opinion-${index}-${Date.now()}`;

                  // Извлекаем цены
                  let yesPrice = 0.5;
                  let noPrice = 0.5;
                  
                  if (market.outcomes) {
                    const yesOutcome = market.outcomes.find((o: any) => 
                      o.name === 'Yes' || o.name === 'YES' || o.name === 'yes' || o.outcome === 'Yes'
                    );
                    const noOutcome = market.outcomes.find((o: any) => 
                      o.name === 'No' || o.name === 'NO' || o.name === 'no' || o.outcome === 'No'
                    );
                    
                    if (yesOutcome?.price !== undefined) {
                      yesPrice = typeof yesOutcome.price === 'string' 
                        ? parseFloat(yesOutcome.price) 
                        : yesOutcome.price;
                    }
                    if (noOutcome?.price !== undefined) {
                      noPrice = typeof noOutcome.price === 'string' 
                        ? parseFloat(noOutcome.price) 
                        : noOutcome.price;
                    }
                  } else if (market.prices) {
                    yesPrice = market.prices.yes || market.prices[0] || market.prices.Yes || 0.5;
                    noPrice = market.prices.no || market.prices[1] || market.prices.No || 0.5;
                  } else if (market.yesPrice !== undefined) {
                    yesPrice = typeof market.yesPrice === 'string' 
                      ? parseFloat(market.yesPrice) 
                      : market.yesPrice;
                    noPrice = market.noPrice !== undefined
                      ? (typeof market.noPrice === 'string' ? parseFloat(market.noPrice) : market.noPrice)
                      : 1 - yesPrice;
                  } else if (market.probability !== undefined) {
                    yesPrice = typeof market.probability === 'string' 
                      ? parseFloat(market.probability) 
                      : market.probability;
                    noPrice = 1 - yesPrice;
                  }

                  // Нормализуем цены (если они в процентах или больше 1)
                  if (yesPrice > 1) yesPrice = yesPrice / 100;
                  if (noPrice > 1) noPrice = noPrice / 100;
                  if (yesPrice < 0) yesPrice = 0.01;
                  if (noPrice < 0) noPrice = 0.01;
                  if (yesPrice + noPrice > 1.1) {
                    // Нормализуем, чтобы сумма была ~1
                    const total = yesPrice + noPrice;
                    yesPrice = yesPrice / total;
                    noPrice = noPrice / total;
                  }

                  const volume24h = market.volume24h || 
                                   market.volume || 
                                   market.volume24 || 
                                   market.totalVolume ||
                                   10000;
                  
                  const liquidity = market.liquidity || 
                                   market.totalLiquidity ||
                                   volume24h * 0.5;

                  return {
                    platform: "opinion" as const,
                    eventId: String(eventId),
                    title: String(title),
                    description: market.description || undefined,
                    yesPrice: Math.max(0.01, Math.min(0.99, yesPrice)),
                    noPrice: Math.max(0.01, Math.min(0.99, noPrice)),
                    volume24h: parseFloat(String(volume24h)) || 10000,
                    liquidity: parseFloat(String(liquidity)) || 5000,
                    endDate: market.endDate ? new Date(market.endDate) : undefined,
                    resolutionDate: market.resolutionDate || market.resolveDate 
                      ? new Date(market.resolutionDate || market.resolveDate) 
                      : undefined,
                  };
                }).filter((e: MarketEvent) => e.title.length > 5);
                
                // Добавляем в общий массив вместо немедленного возврата
                if (parsedMarkets.length > 0) {
                  allMarkets.push(...parsedMarkets);
                  await logger.info(`Добавлено ${parsedMarkets.length} событий с ${endpoint}`, "opinion", {
                    endpoint,
                    totalCollected: allMarkets.length,
                  });
                  
                  // Если получили данные, пробуем пагинацию для этого endpoint
                  // Согласно документации: используем page и limit для пагинации
                  if (parsedMarkets.length >= 100) {
                    // Возможно, есть еще страницы
                    await logger.info(`Получено ${parsedMarkets.length} событий (возможно, есть еще страницы). Пробуем пагинацию...`, "opinion");
                    
                    // Пробуем получить следующие страницы (максимум 10 страниц)
                    for (let page = 2; page <= 10; page++) {
                      try {
                        const baseUrl = endpoint.split('?')[0];
                        const params = new URLSearchParams(endpoint.includes('?') ? endpoint.split('?')[1] : '');
                        params.set('page', page.toString());
                        params.set('limit', '100');
                        const paginatedUrl = `${baseUrl}?${params.toString()}`;
                        
                        await new Promise(resolve => setTimeout(resolve, 500)); // Задержка между страницами
                        
                        const pageResponse = await fetch(paginatedUrl, {
                          method: 'GET',
                          headers: {
                            'Accept': 'application/json',
                            'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
                          },
                          signal: AbortSignal.timeout(5000),
                        });
                        
                        if (pageResponse.ok) {
                          const pageData = await pageResponse.json();
                          let pageMarkets: any[] = [];
                          
                          if (Array.isArray(pageData)) {
                            pageMarkets = pageData;
                          } else if (pageData.result?.list && Array.isArray(pageData.result.list)) {
                            pageMarkets = pageData.result.list;
                          } else if (pageData.result && Array.isArray(pageData.result)) {
                            pageMarkets = pageData.result;
                          } else if (pageData.data && Array.isArray(pageData.data)) {
                            pageMarkets = pageData.data;
                          }
                          
                          if (pageMarkets.length === 0) {
                            await logger.info(`Страница ${page} пуста. Останавливаем пагинацию.`, "opinion");
                            break;
                          }
                          
                          // Парсим страницу (используем ту же логику)
                          const parsedPageMarkets = pageMarkets.map((market: any, idx: number) => {
                            const title = market.marketTitle || market.question || market.title || market.name || `Market ${idx}`;
                            const eventId = market.marketId || market.conditionId || market.id || `opinion-${page}-${idx}`;
                            
                            // Упрощенный парсинг для пагинации
                            let yesPrice = 0.5;
                            let noPrice = 0.5;
                            
                            if (market.outcomes) {
                              const yesOutcome = market.outcomes.find((o: any) => o.name === 'Yes' || o.outcome === 'Yes');
                              const noOutcome = market.outcomes.find((o: any) => o.name === 'No' || o.outcome === 'No');
                              if (yesOutcome?.price !== undefined) yesPrice = parseFloat(String(yesOutcome.price)) || 0.5;
                              if (noOutcome?.price !== undefined) noPrice = parseFloat(String(noOutcome.price)) || 0.5;
                            }
                            
                            const volume24h = market.volume24h || market.volume || 0;
                            const liquidity = market.liquidity || volume24h * 0.5;
                            
                            return {
                              platform: "opinion" as const,
                              eventId: String(eventId),
                              title: String(title).trim(),
                              description: market.description,
                              yesPrice: Math.max(0.01, Math.min(0.99, yesPrice)),
                              noPrice: Math.max(0.01, Math.min(0.99, noPrice)),
                              volume24h: Math.max(0, parseFloat(String(volume24h)) || 0),
                              liquidity: Math.max(0, parseFloat(String(liquidity)) || 0),
                              endDate: market.endDate ? new Date(market.endDate) : undefined,
                              resolutionDate: market.resolutionDate ? new Date(market.resolutionDate) : undefined,
                            };
                          }).filter((e: MarketEvent) => e.title.length > 5);
                          
                          if (parsedPageMarkets.length > 0) {
                            allMarkets.push(...parsedPageMarkets);
                            await logger.info(`Страница ${page}: добавлено ${parsedPageMarkets.length} событий (всего: ${allMarkets.length})`, "opinion");
                          } else {
                            break;
                          }
                        } else {
                          break; // Останавливаем пагинацию при ошибке
                        }
                      } catch (pageError) {
                        await logger.warn(`Ошибка при получении страницы ${page}: ${pageError instanceof Error ? pageError.message : String(pageError)}`, "opinion");
                        break;
                      }
                    }
                  }
                  
                  // Если получили данные, помечаем успех
                  success = true;
                }
              } else {
                await logger.info(`API вернул пустой ответ для ${endpoint}`, "opinion");
              }
            } else {
              await logger.warn(`API вернул статус ${response.status} для ${endpoint}`, "opinion", {
                status: response.status,
                statusText: response.statusText,
              });
            }
            
            // Если получили данные, прекращаем попытки с другими endpoints
            if (success) {
              break;
            }
          } catch (fetchError: any) {
            clearTimeout(timeoutId);
            
            if (fetchError.name === 'AbortError' || fetchError.message?.includes('Таймаут')) {
              lastError = new Error(`Таймаут запроса к ${endpoint}`);
              await logger.warn(`Таймаут запроса к ${endpoint} (попытка ${attempt}/${maxRetries})`, "opinion");
            } else {
              lastError = fetchError instanceof Error ? fetchError : new Error(String(fetchError));
              await logger.warn(
                `Ошибка при запросе ${endpoint} (попытка ${attempt}/${maxRetries}): ${lastError.message}`, 
                "opinion"
              );
            }
          }
        } catch (err) {
          lastError = err instanceof Error ? err : new Error(String(err));
          await logger.warn(`Общая ошибка при запросе ${endpoint} (попытка ${attempt}/${maxRetries}): ${lastError.message}`, "opinion");
        }
      }
      
      // Если получили данные, прекращаем попытки с другими endpoints
      if (success) {
        await logger.info(`Успешно получены данные с ${endpoint}. Прекращаем попытки с другими endpoints.`, "opinion");
        break;
      }
      
      // Если все попытки не удались и это первые 2 endpoint с таймаутами, быстро переключаемся на браузер
      if (lastError && endpointIndex < 2 && (lastError.message.includes('Таймаут') || lastError.message.includes('fetch failed'))) {
        await logger.warn(
          `Не удалось получить данные с ${endpoint} после ${maxRetries} попыток: ${lastError.message}. Быстро переключаемся на браузер.`, 
          "opinion",
          {
            endpoint,
            attempts: maxRetries,
            errorType: lastError.name,
            suggestion: 'API недоступен. Быстро переключаемся на парсинг через браузер.',
          }
        );
        
        // Если это первые 2 endpoint с таймаутами, сразу прекращаем попытки API
        if (endpointIndex >= 1) {
          await logger.warn(
            'Обнаружены таймауты на первых endpoints. Прекращаем попытки API и переключаемся на браузер.',
            "opinion"
          );
          break; // Прекращаем попытки с другими endpoints
        }
      } else if (lastError) {
        await logger.warn(
          `Не удалось получить данные с ${endpoint} после ${maxRetries} попыток: ${lastError.message}`, 
          "opinion",
          {
            endpoint,
            attempts: maxRetries,
            errorType: lastError.name,
          }
        );
      }
    }
    
    // Применяем только минимальную фильтрацию мусора (пустые названия, некорректные данные)
    // НЕ фильтруем по объему/ликвидности - сохраняем ВСЕ активные события
    const minimalFiltered = allMarkets.filter((event) => {
      // Минимальная проверка: название должно быть не пустым и содержать хотя бы несколько символов
      if (!event.title || event.title.trim().length < 3) return false;
      
      // Проверка на валидность цен (должны быть в диапазоне 0-1)
      if (event.yesPrice < 0 || event.yesPrice > 1 || event.noPrice < 0 || event.noPrice > 1) return false;
      
      // Проверка на наличие хотя бы букв в названии (не только цифры/спецсимволы)
      if (!/[a-zA-Zа-яА-Я]/.test(event.title)) return false;
      
      return true;
    });
    
    await logger.info(`Всего получено ${allMarkets.length} активных событий с API (минимальная фильтрация: ${minimalFiltered.length})`, "opinion", {
      totalFound: allMarkets.length,
      totalActive: minimalFiltered.length,
      note: "Все активные события будут сохранены в БД. Фильтрация по объему/ликвидности будет применяться только при отображении.",
    });
    
    return minimalFiltered;
  } catch (error) {
    await logger.warn(`Общая ошибка при работе с API: ${error}`, "opinion");
  }

  return [];
}

export function normalizeEvent(event: MarketEvent): MarketEvent {
  return {
    ...event,
    title: event.title.trim(),
    yesPrice: Math.max(0.01, Math.min(0.99, event.yesPrice)),
    noPrice: Math.max(0.01, Math.min(0.99, event.noPrice)),
  };
}


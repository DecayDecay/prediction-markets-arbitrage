import { prisma } from "@/lib/prisma";
import { fetchMarkets as fetchPolymarket } from "@/lib/scrapers/polymarket";
import { fetchMarkets as fetchOpinion } from "@/lib/scrapers/opinion";
import { sendTelegramAlert, sendEmailAlert } from "@/lib/alerts/notifications";
import type { AlertRule } from "@prisma/client";

interface EventSnapshot {
  eventId: string;
  platform: string;
  yesPrice: number;
  noPrice: number;
  volume24h: number;
  title: string;
  url?: string;
}

// Хранилище последних состояний событий для отслеживания изменений
const eventSnapshots = new Map<string, EventSnapshot>();

/**
 * Проверяет событие на соответствие правилу алерта
 */
function matchesRule(event: EventSnapshot, rule: AlertRule): boolean {
  // Проверка ключевых слов
  if (rule.keywords) {
    const keywords = rule.keywords.split(",").map((k: string) => k.trim().toLowerCase());
    const eventText = `${event.title} ${event.platform}`.toLowerCase();
    const hasKeyword = keywords.some((keyword: string) => eventText.includes(keyword));
    if (!hasKeyword) return false;
  }

  // Проверка цены
  const yesPricePercent = event.yesPrice * 100;
  if (rule.minPrice !== null && yesPricePercent < rule.minPrice) return false;
  if (rule.maxPrice !== null && yesPricePercent > rule.maxPrice) return false;

  // Проверка объема
  if (rule.minVolume !== null && event.volume24h < rule.minVolume) return false;

  return true;
}

/**
 * Определяет тип алерта на основе изменений
 */
function detectAlertType(
  current: EventSnapshot,
  previous: EventSnapshot | null,
  rule: AlertRule
): string | null {
  if (!previous) {
    return "new_event";
  }

  // Изменение цены
  const priceChange = Math.abs((current.yesPrice - previous.yesPrice) * 100);
  if (rule.priceChangeThreshold && priceChange >= rule.priceChangeThreshold) {
    return "price_change";
  }

  // Скачок объема
  const volumeChange = current.volume24h / previous.volume24h;
  if (volumeChange >= 1.5) {
    return "volume_spike";
  }

  // Совпадение ключевых слов (для новых событий)
  if (rule.keywords) {
    const keywords = rule.keywords.split(",").map((k: string) => k.trim().toLowerCase());
    const eventText = current.title.toLowerCase();
    if (keywords.some((keyword: string) => eventText.includes(keyword))) {
      return "keyword_match";
    }
  }

  return null;
}

/**
 * Основная функция мониторинга
 */
export async function monitorMarkets() {
  try {
    // Получаем активные правила
    const rules = await prisma.alertRule.findMany({
      where: {
        enabled: true,
      },
    });

    if (rules.length === 0) {
      return; // Нет активных правил
    }

    // Получаем события с обеих платформ
    // Также добавляем тестовое событие из БД для тестирования
    const [polymarketResult, opinionResult, testEvents] = await Promise.all([
      fetchPolymarket().catch(() => ({ events: [] })),
      fetchOpinion().catch(() => ({ events: [] })),
      prisma.event.findMany({
        where: {
          platform: "polymarket",
          eventId: "test-event-bitcoin-2024",
          OR: [
            { endDate: null },
            { endDate: { gt: new Date() } },
          ],
        },
      }).then(events => ({
        events: events.map(e => ({
          eventId: e.eventId,
          platform: e.platform,
          title: e.title,
          yesPrice: e.yesPrice,
          noPrice: e.noPrice,
          volume24h: e.volume24h,
        })),
      })).catch(() => ({ events: [] })),
    ]);

    const allEvents: EventSnapshot[] = [
      ...polymarketResult.events.map((e) => ({
        eventId: e.eventId,
        platform: "polymarket",
        yesPrice: e.yesPrice,
        noPrice: e.noPrice,
        volume24h: e.volume24h,
        title: e.title,
        url: `https://polymarket.com/event/${e.eventId}`,
      })),
      ...opinionResult.events.map((e) => ({
        eventId: e.eventId,
        platform: "opinion",
        yesPrice: e.yesPrice,
        noPrice: e.noPrice,
        volume24h: e.volume24h,
        title: e.title,
        url: `https://opinion.trade/market/${e.eventId}`,
      })),
      ...testEvents.events.map((e) => ({
        eventId: e.eventId,
        platform: "polymarket",
        yesPrice: e.yesPrice,
        noPrice: e.noPrice,
        volume24h: e.volume24h,
        title: e.title,
        url: `https://polymarket.com/event/${e.eventId}`,
      })),
    ];

    // Проверяем каждое правило
    for (const rule of rules) {
      const platforms = rule.platforms.split(",").map((p: string) => p.trim());
      
      for (const event of allEvents) {
        // Проверяем платформу
        if (!platforms.includes(event.platform)) {
          // Обновляем снимок даже если платформа не подходит
          const key = `${event.platform}:${event.eventId}`;
          eventSnapshots.set(key, event);
          continue;
        }

        // Получаем предыдущее состояние
        const key = `${event.platform}:${event.eventId}`;
        const previous = eventSnapshots.get(key);

        // Определяем тип алерта (может быть null для существующих событий без изменений)
        const alertType = detectAlertType(event, previous ?? null, rule);
        
        // Если нет изменений, просто обновляем снимок
        if (!alertType) {
          eventSnapshots.set(key, event);
          continue;
        }

        // Проверяем соответствие правилу для событий с изменениями
        if (!matchesRule(event, rule)) {
          eventSnapshots.set(key, event);
          continue;
        }

        // Вычисляем изменение цены
        const priceChange = previous
          ? ((event.yesPrice - previous.yesPrice) / previous.yesPrice) * 100
          : null;

        // Создаем алерт в БД
        const alert = await prisma.alert.create({
          data: {
            alertRuleId: rule.id,
            eventId: event.eventId,
            platform: event.platform,
            eventTitle: event.title,
            eventUrl: event.url,
            yesPrice: event.yesPrice,
            noPrice: event.noPrice,
            volume24h: event.volume24h,
            priceChange,
            alertType,
            telegramSent: false,
            emailSent: false,
            inAppSent: rule.inApp,
          },
        });

        // Отправляем уведомления
        if (rule.telegramChatId) {
          try {
            await sendTelegramAlert(alert, rule.telegramChatId);
            await prisma.alert.update({
              where: { id: alert.id },
              data: { telegramSent: true },
            });
          } catch (error) {
            console.error("Ошибка отправки Telegram уведомления:", error);
          }
        }

        if (rule.email) {
          try {
            await sendEmailAlert(alert, rule.email);
            await prisma.alert.update({
              where: { id: alert.id },
              data: { emailSent: true },
            });
          } catch (error) {
            console.error("Ошибка отправки Email уведомления:", error);
          }
        }

        // Обновляем снимок события
        eventSnapshots.set(key, event);
      }
    }
  } catch (error) {
    console.error("Ошибка мониторинга:", error);
  }
}


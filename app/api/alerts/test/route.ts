import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

// POST - создать тестовое правило и событие для проверки уведомлений
export async function POST(request: NextRequest) {
  try {
    // 1. Создаем тестовое правило
    const testRule = await prisma.alertRule.upsert({
      where: {
        id: "test-rule-alerts",
      },
      update: {
        name: "Тестовое правило для проверки",
        enabled: true,
        keywords: "bitcoin, test, крипто",
        minPrice: 0.3, // 30%
        maxPrice: 0.7, // 70%
        minVolume: 5000,
        priceChangeThreshold: 5,
        telegramChatId: process.env.TELEGRAM_BOT_TOKEN ? "123456789" : null,
        inApp: true,
        platforms: "polymarket,opinion",
        checkInterval: 10,
      },
      create: {
        id: "test-rule-alerts",
        name: "Тестовое правило для проверки",
        enabled: true,
        keywords: "bitcoin, test, крипто",
        minPrice: 0.3, // 30%
        maxPrice: 0.7, // 70%
        minVolume: 5000,
        priceChangeThreshold: 5,
        telegramChatId: process.env.TELEGRAM_BOT_TOKEN ? "123456789" : null,
        inApp: true,
        platforms: "polymarket,opinion",
        checkInterval: 10,
      },
    });

    // 2. Создаем тестовое событие в БД
    const testEvent = await prisma.event.upsert({
      where: {
        platform_eventId: {
          platform: "polymarket",
          eventId: "test-event-bitcoin-2024",
        },
      },
      update: {
        title: "Bitcoin достигнет $100,000 до конца 2024 года? (TEST)",
        description: "Тестовое событие для проверки системы алертов",
        yesPrice: 0.55, // 55% - подходит под правило (30-70%)
        noPrice: 0.45,
        volume24h: 15000, // Подходит под minVolume >= 5000
        liquidity: 20000,
        endDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000), // Через 30 дней
        resolutionDate: new Date(Date.now() + 60 * 24 * 60 * 60 * 1000), // Через 60 дней
      },
      create: {
        platform: "polymarket",
        eventId: "test-event-bitcoin-2024",
        title: "Bitcoin достигнет $100,000 до конца 2024 года? (TEST)",
        description: "Тестовое событие для проверки системы алертов",
        yesPrice: 0.55, // 55% - подходит под правило (30-70%)
        noPrice: 0.45,
        volume24h: 15000, // Подходит под minVolume >= 5000
        liquidity: 20000,
        endDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000), // Через 30 дней
        resolutionDate: new Date(Date.now() + 60 * 24 * 60 * 60 * 1000), // Через 60 дней
      },
    });

    // 3. Создаем тестовый алерт напрямую для проверки
    const testAlert = await prisma.alert.create({
      data: {
        alertRuleId: testRule.id,
        eventId: testEvent.eventId,
        platform: testEvent.platform,
        eventTitle: testEvent.title,
        eventUrl: `https://polymarket.com/event/${testEvent.eventId}`,
        yesPrice: testEvent.yesPrice,
        noPrice: testEvent.noPrice,
        volume24h: testEvent.volume24h,
        priceChange: 5.5, // Изменение цены на 5.5%
        alertType: "keyword_match",
        telegramSent: false,
        emailSent: false,
        inAppSent: true,
      },
    });

    return NextResponse.json({
      success: true,
      message: "Тестовое правило, событие и алерт созданы",
      rule: {
        id: testRule.id,
        name: testRule.name,
        enabled: testRule.enabled,
      },
      event: {
        id: testEvent.id,
        title: testEvent.title,
        platform: testEvent.platform,
        yesPrice: testEvent.yesPrice,
        volume24h: testEvent.volume24h,
      },
      alert: {
        id: testAlert.id,
        alertType: testAlert.alertType,
        eventTitle: testAlert.eventTitle,
      },
    });
  } catch (error) {
    console.error("Ошибка создания тестовых данных:", error);
    return NextResponse.json(
      { 
        error: "Ошибка создания тестовых данных",
        details: error instanceof Error ? error.message : "Unknown error"
      },
      { status: 500 }
    );
  }
}

// GET - получить информацию о тестовых данных
export async function GET(request: NextRequest) {
  try {
    const testRule = await prisma.alertRule.findUnique({
      where: { id: "test-rule-alerts" },
      include: {
        _count: {
          select: { alerts: true },
        },
      },
    });

    const testEvent = await prisma.event.findUnique({
      where: {
        platform_eventId: {
          platform: "polymarket",
          eventId: "test-event-bitcoin-2024",
        },
      },
    });

    const testAlerts = await prisma.alert.findMany({
      where: {
        alertRuleId: "test-rule-alerts",
      },
      orderBy: {
        createdAt: "desc",
      },
      take: 5,
    });

    return NextResponse.json({
      rule: testRule,
      event: testEvent,
      alerts: testAlerts,
    });
  } catch (error) {
    console.error("Ошибка получения тестовых данных:", error);
    return NextResponse.json(
      { error: "Ошибка получения тестовых данных" },
      { status: 500 }
    );
  }
}



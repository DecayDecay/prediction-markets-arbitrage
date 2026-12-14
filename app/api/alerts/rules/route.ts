import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

// GET - получить все правила
export async function GET(request: NextRequest) {
  try {
    const rules = await prisma.alertRule.findMany({
      include: {
        _count: {
          select: { alerts: true },
        },
      },
      orderBy: {
        createdAt: "desc",
      },
    });

    return NextResponse.json({ rules });
  } catch (error) {
    console.error("Ошибка получения правил:", error);
    return NextResponse.json(
      { error: "Ошибка получения правил" },
      { status: 500 }
    );
  }
}

// POST - создать новое правило
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const {
      name,
      enabled = true,
      keywords,
      minPrice,
      maxPrice,
      minVolume,
      priceChangeThreshold,
      categories,
      telegramChatId,
      email,
      inApp = true,
      platforms = "polymarket,opinion",
      checkInterval = 10,
    } = body;

    if (!name) {
      return NextResponse.json(
        { error: "Название правила обязательно" },
        { status: 400 }
      );
    }

    const rule = await prisma.alertRule.create({
      data: {
        name,
        enabled,
        keywords: keywords || null,
        minPrice: minPrice !== undefined ? minPrice / 100 : null, // Конвертируем проценты в 0-1
        maxPrice: maxPrice !== undefined ? maxPrice / 100 : null,
        minVolume: minVolume || null,
        priceChangeThreshold: priceChangeThreshold || null,
        categories: categories ? JSON.stringify(categories) : null,
        telegramChatId: telegramChatId || null,
        email: email || null,
        inApp,
        platforms,
        checkInterval,
      },
    });

    return NextResponse.json({ rule });
  } catch (error) {
    console.error("Ошибка создания правила:", error);
    return NextResponse.json(
      { error: "Ошибка создания правила" },
      { status: 500 }
    );
  }
}



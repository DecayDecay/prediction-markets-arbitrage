import { NextRequest, NextResponse } from "next/server";
import { fetchMarkets as fetchOpinion } from "@/lib/scrapers/opinion";

export async function GET(request: NextRequest) {
  try {
    console.log("Тестирование парсера Opinion...");
    const result = await fetchOpinion();
    
    return NextResponse.json({
      success: true,
      eventsFound: result.events.length,
      events: result.events.slice(0, 5), // Показываем первые 5 для проверки
      error: result.error,
    });
  } catch (error) {
    console.error("Ошибка при тестировании Opinion:", error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 }
    );
  }
}


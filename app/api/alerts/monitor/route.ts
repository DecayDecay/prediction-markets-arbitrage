import { NextRequest, NextResponse } from "next/server";
import { monitorMarkets } from "@/lib/alerts/monitor";

// Глобальная переменная для хранения интервала мониторинга
// Используем globalThis для сохранения между запросами
const globalForMonitoring = globalThis as unknown as {
  monitoringInterval: NodeJS.Timeout | null;
};

if (!globalForMonitoring.monitoringInterval) {
  globalForMonitoring.monitoringInterval = null;
}

// POST - запустить мониторинг
export async function POST(request: NextRequest) {
  try {
    // Если уже запущен, останавливаем предыдущий
    if (globalForMonitoring.monitoringInterval) {
      clearInterval(globalForMonitoring.monitoringInterval);
      globalForMonitoring.monitoringInterval = null;
    }

    // Получаем интервал из запроса или используем минимальный
    const body = await request.json().catch(() => ({}));
    const interval = Math.max(5, body.interval || 10) * 1000; // Минимум 5 секунд

    // Запускаем мониторинг сразу
    await monitorMarkets();

    // Устанавливаем интервал
    globalForMonitoring.monitoringInterval = setInterval(async () => {
      try {
        await monitorMarkets();
      } catch (error) {
        console.error("Ошибка в цикле мониторинга:", error);
      }
    }, interval);

    console.log(`Мониторинг запущен с интервалом ${interval / 1000} секунд`);

    return NextResponse.json({
      success: true,
      message: `Мониторинг запущен с интервалом ${interval / 1000} секунд`,
    });
  } catch (error) {
    console.error("Ошибка запуска мониторинга:", error);
    return NextResponse.json(
      { error: "Ошибка запуска мониторинга" },
      { status: 500 }
    );
  }
}

// DELETE - остановить мониторинг
export async function DELETE(request: NextRequest) {
  try {
    if (globalForMonitoring.monitoringInterval) {
      clearInterval(globalForMonitoring.monitoringInterval);
      globalForMonitoring.monitoringInterval = null;
      console.log("Мониторинг остановлен");
      return NextResponse.json({ 
        success: true,
        message: "Мониторинг остановлен" 
      });
    }

    console.log("Мониторинг не был запущен");
    return NextResponse.json({ 
      success: false,
      message: "Мониторинг не был запущен" 
    });
  } catch (error) {
    console.error("Ошибка остановки мониторинга:", error);
    return NextResponse.json(
      { error: "Ошибка остановки мониторинга" },
      { status: 500 }
    );
  }
}

// GET - статус мониторинга
export async function GET(request: NextRequest) {
  return NextResponse.json({
    isRunning: globalForMonitoring.monitoringInterval !== null,
  });
}


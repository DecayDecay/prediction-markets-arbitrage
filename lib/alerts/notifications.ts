import { Alert } from "@prisma/client";

const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const TELEGRAM_API_URL = `https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}`;

/**
 * Отправляет уведомление в Telegram
 */
export async function sendTelegramAlert(alert: Alert, chatId: string): Promise<void> {
  if (!TELEGRAM_BOT_TOKEN) {
    console.warn("TELEGRAM_BOT_TOKEN не настроен");
    return;
  }

  const alertTypeLabels: Record<string, string> = {
    new_event: "🆕 Новое событие",
    price_change: "📈 Изменение цены",
    volume_spike: "📊 Скачок объема",
    keyword_match: "🔍 Совпадение ключевых слов",
  };

  const platformLabels: Record<string, string> = {
    polymarket: "Polymarket",
    opinion: "Opinion",
  };

  const message = `
${alertTypeLabels[alert.alertType] || "🔔 Алерт"}

📌 ${alert.eventTitle}
🏪 Платформа: ${platformLabels[alert.platform] || alert.platform}
💰 Yes: ${(alert.yesPrice * 100).toFixed(1)}% | No: ${(alert.noPrice * 100).toFixed(1)}%
💵 Объем: $${alert.volume24h.toLocaleString()}
${alert.priceChange ? `📊 Изменение: ${alert.priceChange > 0 ? "+" : ""}${alert.priceChange.toFixed(1)}%` : ""}
${alert.eventUrl ? `🔗 ${alert.eventUrl}` : ""}
  `.trim();

  try {
    const response = await fetch(`${TELEGRAM_API_URL}/sendMessage`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        chat_id: chatId,
        text: message,
        parse_mode: "HTML",
      }),
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(`Telegram API error: ${error.description || "Unknown error"}`);
    }
  } catch (error) {
    console.error("Ошибка отправки Telegram сообщения:", error);
    throw error;
  }
}

/**
 * Отправляет уведомление на Email (заглушка для будущей реализации)
 */
export async function sendEmailAlert(alert: Alert, email: string): Promise<void> {
  // TODO: Реализовать отправку email через nodemailer или другой сервис
  console.log(`Email уведомление для ${email}:`, alert);
}



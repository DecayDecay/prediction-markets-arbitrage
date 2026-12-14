"use client";

import { useState, useEffect } from "react";
import { Filter, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

interface Alert {
  id: string;
  alertRuleId: string;
  alertRule: {
    name: string;
  };
  eventId: string | null;
  platform: string;
  eventTitle: string;
  eventUrl: string | null;
  yesPrice: number;
  noPrice: number;
  volume24h: number;
  priceChange: number | null;
  alertType: string;
  telegramSent: boolean;
  emailSent: boolean;
  inAppSent: boolean;
  createdAt: string;
}

export function AlertLog() {
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState({
    platform: "all",
    alertType: "all",
    limit: 50,
  });

  const fetchAlerts = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (filters.platform !== "all") params.append("platform", filters.platform);
      if (filters.alertType !== "all") params.append("alertType", filters.alertType);
      params.append("limit", filters.limit.toString());

      const response = await fetch(`/api/alerts/logs?${params.toString()}`);
      const data = await response.json();
      setAlerts(data.alerts || []);
    } catch (error) {
      console.error("Ошибка загрузки алертов:", error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAlerts();

    // Обновляем каждые 10 секунд
    const interval = setInterval(fetchAlerts, 10000);
    return () => clearInterval(interval);
  }, [filters]);

  const exportAlerts = () => {
    const csv = [
      ["Дата", "Правило", "Платформа", "Тип", "Событие", "Цена Yes", "Объем", "Изменение цены"].join(","),
      ...alerts.map((alert) =>
        [
          new Date(alert.createdAt).toLocaleString("ru-RU"),
          alert.alertRule.name,
          alert.platform,
          alert.alertType,
          `"${alert.eventTitle}"`,
          (alert.yesPrice * 100).toFixed(1) + "%",
          alert.volume24h.toLocaleString(),
          alert.priceChange ? alert.priceChange.toFixed(1) + "%" : "N/A",
        ].join(",")
      ),
    ].join("\n");

    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `alerts_${new Date().toISOString().split("T")[0]}.csv`;
    link.click();
  };

  return (
    <Card className="bg-gray-900 border-gray-800">
      <CardHeader>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle>Лог алертов</CardTitle>
            <CardDescription>История всех уведомлений</CardDescription>
          </div>
          <Button onClick={exportAlerts} variant="outline" className="bg-gray-800 border-gray-700">
            <Download className="w-4 h-4 mr-2" />
            Экспорт CSV
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        {/* Фильтры */}
        <div className="flex gap-4 mb-6">
          <Select
            value={filters.platform}
            onValueChange={(value) => setFilters({ ...filters, platform: value })}
          >
            <SelectTrigger className="w-40 bg-gray-800 border-gray-700">
              <SelectValue placeholder="Платформа" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Все платформы</SelectItem>
              <SelectItem value="polymarket">Polymarket</SelectItem>
              <SelectItem value="opinion">Opinion</SelectItem>
            </SelectContent>
          </Select>

          <Select
            value={filters.alertType}
            onValueChange={(value) => setFilters({ ...filters, alertType: value })}
          >
            <SelectTrigger className="w-48 bg-gray-800 border-gray-700">
              <SelectValue placeholder="Тип алерта" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Все типы</SelectItem>
              <SelectItem value="new_event">Новое событие</SelectItem>
              <SelectItem value="price_change">Изменение цены</SelectItem>
              <SelectItem value="volume_spike">Скачок объема</SelectItem>
              <SelectItem value="keyword_match">Совпадение ключевых слов</SelectItem>
            </SelectContent>
          </Select>

          <Input
            type="number"
            value={filters.limit}
            onChange={(e) => setFilters({ ...filters, limit: parseInt(e.target.value) || 50 })}
            placeholder="Лимит"
            className="w-32 bg-gray-800 border-gray-700"
          />
        </div>

        {/* Список алертов */}
        {loading ? (
          <p className="text-gray-400 text-center py-8">Загрузка...</p>
        ) : alerts.length === 0 ? (
          <p className="text-gray-400 text-center py-8">Нет алертов</p>
        ) : (
          <div className="space-y-3 max-h-[600px] overflow-y-auto">
            {alerts.map((alert) => (
              <div
                key={alert.id}
                className="p-4 bg-gray-800 rounded-lg border border-gray-700 hover:border-gray-600 transition-colors"
              >
                <div className="flex items-start justify-between mb-2">
                  <div className="flex-1">
                    <div className="flex items-center gap-2 mb-2">
                      <Badge variant="outline" className="text-xs">
                        {alert.alertRule.name}
                      </Badge>
                      <Badge variant="outline" className="text-xs">
                        {alert.platform}
                      </Badge>
                      <Badge
                        variant="outline"
                        className={`text-xs ${
                          alert.alertType === "price_change"
                            ? "border-green-500 text-green-500"
                            : alert.alertType === "volume_spike"
                            ? "border-yellow-500 text-yellow-500"
                            : ""
                        }`}
                      >
                        {alert.alertType}
                      </Badge>
                    </div>
                    <h4 className="font-medium mb-2">{alert.eventTitle}</h4>
                    <div className="flex items-center gap-4 text-sm text-gray-400">
                      <span>Yes: {(alert.yesPrice * 100).toFixed(1)}%</span>
                      <span>No: {(alert.noPrice * 100).toFixed(1)}%</span>
                      <span>Volume: ${alert.volume24h.toLocaleString()}</span>
                      {alert.priceChange && (
                        <span
                          className={
                            alert.priceChange > 0 ? "text-green-500" : "text-red-500"
                          }
                        >
                          {alert.priceChange > 0 ? "+" : ""}
                          {alert.priceChange.toFixed(1)}%
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 mt-2">
                      {alert.telegramSent && (
                        <Badge variant="outline" className="text-xs">
                          Telegram ✓
                        </Badge>
                      )}
                      {alert.emailSent && (
                        <Badge variant="outline" className="text-xs">
                          Email ✓
                        </Badge>
                      )}
                      {alert.inAppSent && (
                        <Badge variant="outline" className="text-xs">
                          In-app ✓
                        </Badge>
                      )}
                    </div>
                  </div>
                  <div className="text-xs text-gray-500 ml-4">
                    {new Date(alert.createdAt).toLocaleString("ru-RU")}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}



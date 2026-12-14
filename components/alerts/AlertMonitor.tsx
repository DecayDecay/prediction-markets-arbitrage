"use client";

import { useState, useEffect } from "react";
import { Play, Pause, Activity, TrendingUp, DollarSign, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

interface AlertStats {
  totalAlerts: number;
  alertsLast24h: number;
  activeRules: number;
  eventsMonitored: number;
}

export function AlertMonitor({
  isMonitoring,
  onMonitoringChange,
}: {
  isMonitoring: boolean;
  onMonitoringChange: (value: boolean) => void;
}) {
  const [stats, setStats] = useState<AlertStats>({
    totalAlerts: 0,
    alertsLast24h: 0,
    activeRules: 0,
    eventsMonitored: 0,
  });
  const [recentAlerts, setRecentAlerts] = useState<any[]>([]);

  useEffect(() => {
    // Загружаем статистику
    fetch("/api/alerts/stats")
      .then((res) => res.json())
      .then((data) => setStats(data))
      .catch(console.error);

    // Загружаем последние алерты
    fetch("/api/alerts/recent?limit=10")
      .then((res) => res.json())
      .then((data) => setRecentAlerts(data.alerts || []))
      .catch(console.error);

    // Обновляем каждые 5 секунд
    const interval = setInterval(() => {
      fetch("/api/alerts/stats")
        .then((res) => res.json())
        .then((data) => setStats(data))
        .catch(console.error);
    }, 5000);

    return () => clearInterval(interval);
  }, []);

  const toggleMonitoring = async () => {
    try {
      const method = isMonitoring ? "DELETE" : "POST";
      const body = isMonitoring ? undefined : JSON.stringify({ interval: 10 });
      
      const response = await fetch("/api/alerts/monitor", {
        method,
        headers: { "Content-Type": "application/json" },
        ...(body && { body }),
      });
      
      const data = await response.json();
      
      if (response.ok) {
        // Проверяем успешность операции
        if (method === "DELETE" || data.success !== false) {
          onMonitoringChange(!isMonitoring);
          console.log(`Мониторинг ${isMonitoring ? "остановлен" : "запущен"}`);
        } else {
          console.warn("Не удалось изменить статус мониторинга");
        }
      } else {
        console.error("Ошибка:", data.error || data.message);
        alert(`Ошибка: ${data.error || data.message || "Не удалось переключить мониторинг"}`);
      }
    } catch (error) {
      console.error("Ошибка переключения мониторинга:", error);
      alert(`Ошибка при переключении мониторинга: ${error instanceof Error ? error.message : "Unknown error"}`);
    }
  };

  return (
    <div className="space-y-6">
      {/* Статус мониторинга */}
      <Card className="bg-gray-900 border-gray-800">
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Activity className={`w-5 h-5 ${isMonitoring ? "text-green-500" : "text-gray-500"}`} />
                Статус мониторинга
              </CardTitle>
              <CardDescription className="mt-2">
                {isMonitoring
                  ? "Мониторинг активен - отслеживание событий в реальном времени"
                  : "Мониторинг остановлен - запустите для начала отслеживания"}
              </CardDescription>
            </div>
            <Button
              onClick={toggleMonitoring}
              className={isMonitoring ? "bg-red-600 hover:bg-red-700" : "bg-green-600 hover:bg-green-700"}
            >
              {isMonitoring ? (
                <>
                  <Pause className="w-4 h-4 mr-2" />
                  Остановить
                </>
              ) : (
                <>
                  <Play className="w-4 h-4 mr-2" />
                  Запустить
                </>
              )}
            </Button>
          </div>
        </CardHeader>
      </Card>

      {/* Статистика */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <Card className="bg-gray-900 border-gray-800">
          <CardContent className="pt-6">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-gray-400 mb-1">Всего алертов</p>
                <p className="text-2xl font-bold">{stats.totalAlerts}</p>
              </div>
              <AlertCircle className="w-8 h-8 text-blue-500" />
            </div>
          </CardContent>
        </Card>

        <Card className="bg-gray-900 border-gray-800">
          <CardContent className="pt-6">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-gray-400 mb-1">За 24 часа</p>
                <p className="text-2xl font-bold">{stats.alertsLast24h}</p>
              </div>
              <TrendingUp className="w-8 h-8 text-green-500" />
            </div>
          </CardContent>
        </Card>

        <Card className="bg-gray-900 border-gray-800">
          <CardContent className="pt-6">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-gray-400 mb-1">Активных правил</p>
                <p className="text-2xl font-bold">{stats.activeRules}</p>
              </div>
              <Activity className="w-8 h-8 text-yellow-500" />
            </div>
          </CardContent>
        </Card>

        <Card className="bg-gray-900 border-gray-800">
          <CardContent className="pt-6">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-gray-400 mb-1">Событий отслеживается</p>
                <p className="text-2xl font-bold">{stats.eventsMonitored}</p>
              </div>
              <DollarSign className="w-8 h-8 text-purple-500" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Последние алерты */}
      <Card className="bg-gray-900 border-gray-800">
        <CardHeader>
          <CardTitle>Последние алерты</CardTitle>
          <CardDescription>Самые свежие уведомления</CardDescription>
        </CardHeader>
        <CardContent>
          {recentAlerts.length === 0 ? (
            <p className="text-gray-400 text-center py-8">Нет алертов</p>
          ) : (
            <div className="space-y-3">
              {recentAlerts.map((alert) => (
                <div
                  key={alert.id}
                  className="flex items-start justify-between p-4 bg-gray-800 rounded-lg border border-gray-700"
                >
                  <div className="flex-1">
                    <div className="flex items-center gap-2 mb-2">
                      <Badge variant="outline" className="text-xs">
                        {alert.alertType}
                      </Badge>
                      <Badge variant="outline" className="text-xs">
                        {alert.platform}
                      </Badge>
                    </div>
                    <p className="font-medium text-sm mb-1">{alert.eventTitle}</p>
                    <div className="flex items-center gap-4 text-xs text-gray-400">
                      <span>Yes: {(alert.yesPrice * 100).toFixed(1)}%</span>
                      <span>Volume: ${alert.volume24h.toLocaleString()}</span>
                      {alert.priceChange && (
                        <span className={alert.priceChange > 0 ? "text-green-500" : "text-red-500"}>
                          {alert.priceChange > 0 ? "+" : ""}
                          {alert.priceChange.toFixed(1)}%
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="text-xs text-gray-500">
                    {new Date(alert.createdAt).toLocaleTimeString("ru-RU")}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}


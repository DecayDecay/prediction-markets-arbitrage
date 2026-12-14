"use client";

import { useEffect, useState, useRef, useCallback } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/utils";
import { RefreshCw, Trash2 } from "lucide-react";

interface LogEntry {
  id: string;
  level: string;
  message: string;
  platform: string | null;
  metadata: any;
  createdAt: string;
}

export function LogsTerminal() {
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [lastFetchTime, setLastFetchTime] = useState<Date | null>(null);
  const logsEndRef = useRef<HTMLDivElement>(null);

  const [shouldAutoScroll, setShouldAutoScroll] = useState(false);

  const fetchLogs = useCallback(async (showLoading = false, enableScroll = false) => {
    if (showLoading) {
      setLoading(true);
    }
    if (enableScroll) {
      setShouldAutoScroll(true);
    }
    try {
      console.log("Загрузка логов...");
      const response = await fetch("/api/logs?limit=50");
      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
      }
      const data = await response.json();
      
      console.log("Получены логи:", data);
      
      if (data.success) {
        // Логи уже отсортированы по возрастанию (старые сверху, новые снизу)
        setLogs(data.logs);
        setLastFetchTime(new Date());
        console.log(`Загружено ${data.logs.length} логов`);
      } else {
        console.error("Ошибка при получении логов:", data.error);
      }
    } catch (error) {
      console.error("Ошибка при загрузке логов:", error);
    } finally {
      if (showLoading) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    // Загружаем логи при монтировании (с индикатором загрузки, без автоскролла)
    fetchLogs(true, false);
  }, [fetchLogs]);

  useEffect(() => {
    // Настраиваем автообновление
    if (autoRefresh) {
      console.log("Автообновление включено, интервал: 10 секунд");
      const interval = setInterval(() => {
        console.log("Автообновление логов...");
        fetchLogs(false, false); // Без индикатора загрузки и без автоскролла при автообновлении
      }, 10000); // Обновление каждые 10 секунд
      return () => {
        console.log("Автообновление выключено");
        clearInterval(interval);
      };
    }
  }, [autoRefresh, fetchLogs]);

  // Автоскролл к новому логу только при ручном обновлении (не при автообновлении)
  useEffect(() => {
    if (logs.length > 0 && shouldAutoScroll) {
      setTimeout(() => {
        logsEndRef.current?.scrollIntoView({ behavior: "smooth" });
        setShouldAutoScroll(false); // Отключаем после скролла
      }, 100);
    }
  }, [logs, shouldAutoScroll]);
  
  // Включаем автоскролл только при ручном обновлении
  const handleManualRefresh = () => {
    fetchLogs(true, true); // С индикатором загрузки и с автоскроллом
  };

  const getLevelColor = (level: string) => {
    switch (level) {
      case "error":
        return "destructive";
      case "warn":
        return "outline";
      case "success":
        return "default";
      default:
        return "secondary";
    }
  };

  const getLevelIcon = (level: string) => {
    switch (level) {
      case "error":
        return "❌";
      case "warn":
        return "⚠️";
      case "success":
        return "✅";
      default:
        return "ℹ️";
    }
  };

  return (
    <Card className="h-full">
      <CardHeader>
        <div className="flex justify-between items-center">
          <div>
            <CardTitle>Терминал логов</CardTitle>
            <CardDescription>
              Логирование работы системы (обновление каждые 10 секунд)
              {lastFetchTime && (
                <span className="ml-2 text-xs">
                  • Последнее обновление: {formatDate(lastFetchTime)}
                </span>
              )}
            </CardDescription>
          </div>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setAutoRefresh(!autoRefresh)}
            >
              {autoRefresh ? "⏸️ Пауза" : "▶️ Авто"}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={handleManualRefresh}
              disabled={loading}
            >
              <RefreshCw className={`h-4 w-4 mr-2 ${loading ? "animate-spin" : ""}`} />
              Обновить
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        <div className="bg-black text-green-400 font-mono text-sm rounded-lg p-4 h-[400px] overflow-y-auto">
          {loading && logs.length === 0 ? (
            <div className="text-gray-500">Загрузка логов...</div>
          ) : logs.length === 0 ? (
            <div className="text-gray-500">Нет логов</div>
          ) : (
            logs.map((log) => (
              <div key={log.id} className="mb-2">
                <span className="text-gray-500">
                  [{formatDate(log.createdAt)}]
                </span>{" "}
                <span className="text-yellow-400">
                  [{log.platform || "system"}]
                </span>{" "}
                <span className="mr-2">{getLevelIcon(log.level)}</span>
                <span
                  className={
                    log.level === "error"
                      ? "text-red-400"
                      : log.level === "warn"
                      ? "text-yellow-400"
                      : log.level === "success"
                      ? "text-green-400"
                      : "text-blue-400"
                  }
                >
                  {log.message}
                </span>
                {log.metadata && (
                  <div className="text-gray-400 text-xs ml-8 mt-1">
                    {JSON.stringify(log.metadata, null, 2)}
                  </div>
                )}
              </div>
            ))
          )}
          <div ref={logsEndRef} />
        </div>
        <div className="mt-4 flex gap-2 flex-wrap">
          <Badge variant="outline">
            Всего: {logs.length}
          </Badge>
          <Badge variant="outline">
            Ошибок: {logs.filter((l) => l.level === "error").length}
          </Badge>
          <Badge variant="outline">
            Успешно: {logs.filter((l) => l.level === "success").length}
          </Badge>
          {autoRefresh && (
            <Badge variant="default" className="animate-pulse">
              Автообновление: ON
            </Badge>
          )}
        </div>
      </CardContent>
    </Card>
  );
}


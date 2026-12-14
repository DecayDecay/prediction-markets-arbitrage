"use client";

import { useState, useEffect } from "react";
import { Trash2, Edit, Power, PowerOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

interface AlertRule {
  id: string;
  name: string;
  enabled: boolean;
  keywords: string | null;
  minPrice: number | null;
  maxPrice: number | null;
  minVolume: number | null;
  priceChangeThreshold: number | null;
  telegramChatId: string | null;
  email: string | null;
  inApp: boolean;
  platforms: string;
  checkInterval: number;
  createdAt: string;
  _count: {
    alerts: number;
  };
}

export function AlertRuleList() {
  const [rules, setRules] = useState<AlertRule[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchRules = async () => {
    try {
      const response = await fetch("/api/alerts/rules");
      const data = await response.json();
      setRules(data.rules || []);
    } catch (error) {
      console.error("Ошибка загрузки правил:", error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchRules();

    // Слушаем событие обновления
    const handleUpdate = () => fetchRules();
    window.addEventListener("alertRulesUpdated", handleUpdate);
    return () => window.removeEventListener("alertRulesUpdated", handleUpdate);
  }, []);

  const toggleRule = async (id: string, enabled: boolean) => {
    try {
      const response = await fetch(`/api/alerts/rules/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: !enabled }),
      });

      if (response.ok) {
        fetchRules();
      }
    } catch (error) {
      console.error("Ошибка переключения правила:", error);
    }
  };

  const deleteRule = async (id: string) => {
    if (!confirm("Удалить это правило?")) return;

    try {
      const response = await fetch(`/api/alerts/rules/${id}`, {
        method: "DELETE",
      });

      if (response.ok) {
        fetchRules();
      }
    } catch (error) {
      console.error("Ошибка удаления правила:", error);
    }
  };

  if (loading) {
    return (
      <Card className="bg-gray-900 border-gray-800">
        <CardContent className="pt-6">
          <p className="text-gray-400 text-center">Загрузка...</p>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="bg-gray-900 border-gray-800">
      <CardHeader>
        <CardTitle>Правила алертов</CardTitle>
        <CardDescription>Управление правилами отслеживания</CardDescription>
      </CardHeader>
      <CardContent>
        {rules.length === 0 ? (
          <p className="text-gray-400 text-center py-8">Нет правил. Создайте первое правило.</p>
        ) : (
          <div className="space-y-4">
            {rules.map((rule) => (
              <div
                key={rule.id}
                className="p-4 bg-gray-800 rounded-lg border border-gray-700"
              >
                <div className="flex items-start justify-between mb-3">
                  <div className="flex-1">
                    <div className="flex items-center gap-2 mb-2">
                      <h3 className="font-medium">{rule.name}</h3>
                      <Badge variant={rule.enabled ? "default" : "outline"}>
                        {rule.enabled ? "Активно" : "Отключено"}
                      </Badge>
                      <Badge variant="outline" className="text-xs">
                        {rule._count.alerts} алертов
                      </Badge>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-sm text-gray-400">
                      {rule.keywords && (
                        <div>
                          <span className="font-medium">Ключевые слова:</span> {rule.keywords}
                        </div>
                      )}
                      {(rule.minPrice !== null || rule.maxPrice !== null) && (
                        <div>
                          <span className="font-medium">Цена:</span>{" "}
                          {rule.minPrice !== null ? `${rule.minPrice}%` : "0%"} -{" "}
                          {rule.maxPrice !== null ? `${rule.maxPrice}%` : "100%"}
                        </div>
                      )}
                      {rule.minVolume && (
                        <div>
                          <span className="font-medium">Мин. объем:</span> $
                          {rule.minVolume.toLocaleString()}
                        </div>
                      )}
                      {rule.priceChangeThreshold && (
                        <div>
                          <span className="font-medium">Порог изменения:</span>{" "}
                          {rule.priceChangeThreshold}%
                        </div>
                      )}
                      <div>
                        <span className="font-medium">Платформы:</span> {rule.platforms}
                      </div>
                      <div>
                        <span className="font-medium">Интервал:</span> {rule.checkInterval}с
                      </div>
                    </div>

                    <div className="mt-2 flex flex-wrap gap-2">
                      {rule.telegramChatId && (
                        <Badge variant="outline" className="text-xs">
                          Telegram
                        </Badge>
                      )}
                      {rule.email && (
                        <Badge variant="outline" className="text-xs">
                          Email
                        </Badge>
                      )}
                      {rule.inApp && (
                        <Badge variant="outline" className="text-xs">
                          In-app
                        </Badge>
                      )}
                    </div>
                  </div>

                  <div className="flex gap-2">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => toggleRule(rule.id, rule.enabled)}
                      className="text-gray-400 hover:text-white"
                    >
                      {rule.enabled ? (
                        <PowerOff className="w-4 h-4" />
                      ) : (
                        <Power className="w-4 h-4" />
                      )}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => deleteRule(rule.id)}
                      className="text-red-400 hover:text-red-300"
                    >
                      <Trash2 className="w-4 h-4" />
                    </Button>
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



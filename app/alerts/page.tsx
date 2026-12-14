"use client";

import { useState, useEffect } from "react";
import { Bell, Plus, Settings, Trash2, Play, Pause, Filter, ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AlertRuleForm } from "@/components/alerts/AlertRuleForm";
import { AlertRuleList } from "@/components/alerts/AlertRuleList";
import { AlertLog } from "@/components/alerts/AlertLog";
import { AlertMonitor } from "@/components/alerts/AlertMonitor";
import Link from "next/link";

export default function AlertsPage() {
  const [activeTab, setActiveTab] = useState("monitor");
  const [isMonitoring, setIsMonitoring] = useState(false);

  useEffect(() => {
    // Проверяем статус мониторинга при загрузке
    fetch("/api/alerts/monitor")
      .then((res) => res.json())
      .then((data) => setIsMonitoring(data.isRunning || false))
      .catch(console.error);
  }, []);

  return (
    <div className="min-h-screen bg-gray-950 text-white p-6">
      <div className="max-w-7xl mx-auto">
        {/* Header */}
        <div className="mb-8">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              <Link href="/dashboard">
                <Button variant="ghost" size="sm" className="text-gray-400 hover:text-white">
                  <ArrowLeft className="w-4 h-4 mr-2" />
                  Назад
                </Button>
              </Link>
              <div>
                <h1 className="text-4xl font-bold mb-2 flex items-center gap-3">
                  <Bell className="w-10 h-10 text-blue-500" />
                  Реал-тайм Оповещения
                </h1>
                <p className="text-gray-400 text-lg">
                  Мониторинг рынков и уведомления о важных событиях
                </p>
              </div>
            </div>
            <div className="flex gap-3">
              <Button
                onClick={async () => {
                  try {
                    const response = await fetch("/api/alerts/test", { method: "POST" });
                    const data = await response.json();
                    if (data.success) {
                      alert("✅ Тестовые данные созданы!\n\nПравило, событие и алерт созданы. Проверьте вкладку 'Лог алертов'.");
                      // Обновляем страницу для отображения новых данных
                      window.location.reload();
                    } else {
                      alert(`Ошибка: ${data.error || "Не удалось создать тестовые данные"}`);
                    }
                  } catch (error) {
                    alert(`Ошибка: ${error instanceof Error ? error.message : "Unknown error"}`);
                  }
                }}
                className="bg-green-600 hover:bg-green-700"
              >
                <Plus className="w-4 h-4 mr-2" />
                Создать тест
              </Button>
              <Button
                onClick={() => setActiveTab("rules")}
                className="bg-blue-600 hover:bg-blue-700"
              >
                <Plus className="w-4 h-4 mr-2" />
                Создать правило
              </Button>
            </div>
          </div>
        </div>

        {/* Tabs */}
        <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
          <TabsList className="grid w-full grid-cols-3 mb-6">
            <TabsTrigger value="monitor" className="flex items-center gap-2">
              <Play className="w-4 h-4" />
              Мониторинг
            </TabsTrigger>
            <TabsTrigger value="rules" className="flex items-center gap-2">
              <Settings className="w-4 h-4" />
              Правила
            </TabsTrigger>
            <TabsTrigger value="logs" className="flex items-center gap-2">
              <Filter className="w-4 h-4" />
              Лог алертов
            </TabsTrigger>
          </TabsList>

          <TabsContent value="monitor" className="space-y-6">
            <AlertMonitor 
              isMonitoring={isMonitoring}
              onMonitoringChange={setIsMonitoring}
            />
          </TabsContent>

          <TabsContent value="rules" className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="lg:col-span-1">
                <AlertRuleForm />
              </div>
              <div className="lg:col-span-2">
                <AlertRuleList />
              </div>
            </div>
          </TabsContent>

          <TabsContent value="logs" className="space-y-6">
            <AlertLog />
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}


"use client";

import { useEffect, useState } from "react";
import { FiltersPanel } from "@/components/dashboard/FiltersPanel";
import { ArbitrageCard } from "@/components/dashboard/ArbitrageCard";
import { EventTable } from "@/components/dashboard/EventTable";
import { RealTimeBadge } from "@/components/dashboard/RealTimeBadge";
import { LogsTerminal } from "@/components/dashboard/LogsTerminal";
import { EventsList } from "@/components/dashboard/EventsList";
import { Button } from "@/components/ui/button";
import type { FilterOptions } from "@/lib/utils/filters";
import type { ArbitrageOpportunity } from "@/lib/arbitrage/detector";
import { RefreshCw, Download, Bell } from "lucide-react";
import Link from "next/link";

export default function DashboardPage() {
  const [opportunities, setOpportunities] = useState<ArbitrageOpportunity[]>([]);
  const [filters, setFilters] = useState<FilterOptions>({
    platforms: ["polymarket", "opinion"],
    maxDaysToResolution: 1000, // Максимальный диапазон
    minVolume24h: 0, // Не фильтровать
    minLiquidity: 0, // Не фильтровать
    minProbability: 0, // Не фильтровать
    maxProbability: 1, // Не фильтровать
    minDaysToEnd: 0, // Не фильтровать
  });
  const [loading, setLoading] = useState(true);
  const [scraping, setScraping] = useState(false);
  const [scrapeResult, setScrapeResult] = useState<string | null>(null);
  const [lastUpdate, setLastUpdate] = useState<Date | undefined>();
  const [selectedOpportunity, setSelectedOpportunity] = useState<ArbitrageOpportunity | null>(null);
  const [creatingTestEvents, setCreatingTestEvents] = useState(false);

  const fetchOpportunities = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (filters.platforms) params.append("platforms", filters.platforms.join(","));
      if (filters.maxDaysToResolution) params.append("maxDaysToResolution", filters.maxDaysToResolution.toString());
      if (filters.minVolume24h) params.append("minVolume24h", filters.minVolume24h.toString());
      if (filters.minLiquidity) params.append("minLiquidity", filters.minLiquidity.toString());
      if (filters.minProbability) params.append("minProbability", filters.minProbability.toString());
      if (filters.maxProbability) params.append("maxProbability", filters.maxProbability.toString());
      if (filters.minDaysToEnd) params.append("minDaysToEnd", filters.minDaysToEnd.toString());
      params.append("minProbabilityDiff", "0.03");

      const response = await fetch(`/api/arbitrage?${params.toString()}`);
      const data = await response.json();

      if (data.success) {
        // Преобразуем строки дат обратно в Date объекты
        const processed = data.opportunities.map((opp: any) => ({
          ...opp,
          match: {
            ...opp.match,
            eventA: {
              ...opp.match.eventA,
              endDate: opp.match.eventA.endDate ? new Date(opp.match.eventA.endDate) : undefined,
              resolutionDate: opp.match.eventA.resolutionDate ? new Date(opp.match.eventA.resolutionDate) : undefined,
            },
            eventB: {
              ...opp.match.eventB,
              endDate: opp.match.eventB.endDate ? new Date(opp.match.eventB.endDate) : undefined,
              resolutionDate: opp.match.eventB.resolutionDate ? new Date(opp.match.eventB.resolutionDate) : undefined,
            },
          },
        }));
        setOpportunities(processed);
        setLastUpdate(new Date());
      }
    } catch (error) {
      console.error("Ошибка при загрузке возможностей:", error);
    } finally {
      setLoading(false);
    }
  };

  const handleScrape = async () => {
    setScraping(true);
    try {
      console.log("Запуск скрапинга...");
      const response = await fetch("/api/scrape", { method: "POST" });
      const data = await response.json();
      
      console.log("Результат скрапинга:", data);
      
      if (data.success) {
        const resultMessage = `Polymarket: ${data.results.polymarket.events} событий, Opinion: ${data.results.opinion.events} событий`;
        console.log(`Скрапинг завершен. ${resultMessage}`);
        setScrapeResult(resultMessage);
        
        // Ждем немного для сохранения данных в БД и обновляем возможности
        setTimeout(() => {
          fetchOpportunities();
          setScraping(false);
          // Убираем сообщение через 5 секунд
          setTimeout(() => setScrapeResult(null), 5000);
        }, 3000);
      } else {
        const errorMsg = `Ошибка: ${data.error || "Неизвестная ошибка"}`;
        console.error("Ошибка скрапинга:", errorMsg);
        setScrapeResult(errorMsg);
        setScraping(false);
        setTimeout(() => setScrapeResult(null), 5000);
      }
    } catch (error) {
      console.error("Ошибка при скрапинге:", error);
      setScraping(false);
    }
  };

  const handleCreateTestEvents = async () => {
    setCreatingTestEvents(true);
    try {
      const response = await fetch("/api/test-events", { method: "POST" });
      const data = await response.json();
      
      if (data.success) {
        setScrapeResult(`Тестовые события созданы! Polymarket: ${data.events.polymarket.yesPrice * 100}%, Opinion: ${data.events.opinion.yesPrice * 100}%`);
        // Обновляем возможности после создания тестовых событий
        setTimeout(() => {
          fetchOpportunities();
          setCreatingTestEvents(false);
          setTimeout(() => setScrapeResult(null), 5000);
        }, 2000);
      } else {
        setScrapeResult(`Ошибка: ${data.error || "Неизвестная ошибка"}`);
        setCreatingTestEvents(false);
        setTimeout(() => setScrapeResult(null), 5000);
      }
    } catch (error) {
      console.error("Ошибка при создании тестовых событий:", error);
      setScrapeResult("Ошибка при создании тестовых событий");
      setCreatingTestEvents(false);
      setTimeout(() => setScrapeResult(null), 5000);
    }
  };

  const handleExportCSV = () => {
    const csv = [
      ["Событие", "Платформа A", "Платформа B", "Схожесть", "Разница %", "Профит %", "Гарантированная прибыль"].join(","),
      ...opportunities.map((opp) => {
        const { match, probabilityDiff, profitMargin, guaranteedProfit } = opp;
        return [
          `"${match.eventA.title}"`,
          match.eventA.platform,
          match.eventB.platform,
          match.similarityScore.toFixed(3),
          probabilityDiff.toFixed(2),
          profitMargin.toFixed(2),
          (guaranteedProfit || 0).toFixed(2),
        ].join(",");
      }),
    ].join("\n");

    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `arbitrage-opportunities-${new Date().toISOString()}.csv`;
    link.click();
  };

  useEffect(() => {
    fetchOpportunities();
    // Автообновление каждые 5 минут
    const interval = setInterval(fetchOpportunities, 5 * 60 * 1000);
    
    // SSE для realtime обновлений
    const eventSource = new EventSource("/api/events");
    eventSource.onmessage = (event) => {
      const data = JSON.parse(event.data);
      if (data.type === "update") {
        // Обновляем данные при получении уведомления
        fetchOpportunities();
      }
    };
    eventSource.onerror = () => {
      eventSource.close();
    };
    
    return () => {
      clearInterval(interval);
      eventSource.close();
    };
  }, [filters]);

  return (
    <div className="container mx-auto px-4 py-8">
      {/* Заголовок по центру */}
      <div className="flex flex-col items-center mb-8">
        <h1 className="text-4xl font-bold mb-3">События</h1>
        <RealTimeBadge lastUpdate={lastUpdate} />
        <div className="flex flex-col items-center gap-3 mt-4">
          <div className="flex gap-3 flex-wrap justify-center">
            <Link href="/alerts">
              <Button className="bg-purple-600 hover:bg-purple-700 text-white rounded-full">
                <Bell className="h-4 w-4 mr-2" />
                Реал-тайм Оповещения
              </Button>
            </Link>
            <Button 
              variant="outline" 
              onClick={handleScrape} 
              className="rounded-full"
              disabled={scraping}
            >
              <RefreshCw className={`h-4 w-4 mr-2 ${scraping ? "animate-spin" : ""}`} />
              {scraping ? "Скрапинг запущен..." : "Запустить скрапинг"}
            </Button>
            <Button variant="outline" onClick={handleExportCSV} disabled={opportunities.length === 0} className="rounded-full">
              <Download className="h-4 w-4 mr-2" />
              Экспорт CSV
            </Button>
            <Button 
              variant="outline" 
              onClick={handleCreateTestEvents} 
              disabled={creatingTestEvents}
              className="rounded-full"
            >
              <RefreshCw className={`h-4 w-4 mr-2 ${creatingTestEvents ? "animate-spin" : ""}`} />
              {creatingTestEvents ? "Создание..." : "Создать тестовые события"}
            </Button>
          </div>
          {scrapeResult && (
            <div className={`text-sm mt-2 px-4 py-2 rounded-full ${
              scrapeResult.includes("Ошибка") 
                ? "bg-red-500/20 text-red-400" 
                : "bg-green-500/20 text-green-400"
            }`}>
              {scrapeResult}
            </div>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        <div className="lg:col-span-2 space-y-6">
          <FiltersPanel filters={filters} onFiltersChange={setFilters} />
        </div>

        <div className="lg:col-span-3">
          {loading ? (
            <div className="text-center py-12">
              <p className="text-muted-foreground">Загрузка...</p>
            </div>
          ) : selectedOpportunity ? (
            <div>
              <Button
                variant="outline"
                onClick={() => setSelectedOpportunity(null)}
                className="mb-4"
              >
                ← Назад к списку
              </Button>
              <ArbitrageCard
                opportunity={selectedOpportunity}
                onHide={() => setSelectedOpportunity(null)}
              />
            </div>
          ) : (
            <div className="space-y-4">
              {opportunities.length === 0 ? (
                <div className="flex items-center justify-center py-12 min-h-[400px] w-full">
                  <p className="text-muted-foreground text-center text-lg">
                    Нет доступных арбитражных возможностей. Попробуйте изменить фильтры или запустить скрапинг.
                  </p>
                </div>
              ) : (
                <>
                  <EventTable
                    opportunities={opportunities}
                    onOpportunityClick={setSelectedOpportunity}
                  />
                  <div className="grid grid-cols-1 gap-4 mt-6">
                    {opportunities.slice(0, 10).map((opp, index) => (
                      <ArbitrageCard
                        key={index}
                        opportunity={opp}
                        onHide={() => {
                          setOpportunities(opportunities.filter((_, i) => i !== index));
                        }}
                      />
                    ))}
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Найденные события и терминал логов - одинаковой ширины */}
      <div className="mt-8 space-y-6">
        <EventsList filters={filters} />
        <LogsTerminal />
      </div>
    </div>
  );
}


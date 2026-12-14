"use client";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { formatCurrency, formatPercent, formatDate } from "@/lib/utils";
import { useState, useEffect } from "react";
import type { FilterOptions } from "@/lib/utils/filters";

interface Event {
  id: string;
  platform: string;
  eventId: string;
  title: string;
  yesPrice: number;
  noPrice: number;
  volume24h: number;
  liquidity: number;
  updatedAt: string;
}

interface Match {
  similarityScore: number;
  method: string;
  eventA: Event;
  eventB: Event;
}

interface EventsListProps {
  filters?: FilterOptions;
}

export function EventsList({ filters }: EventsListProps) {
  const [matches, setMatches] = useState<Match[]>([]);
  const [unmatchedPolymarket, setUnmatchedPolymarket] = useState<Event[]>([]);
  const [unmatchedOpinion, setUnmatchedOpinion] = useState<Event[]>([]);
  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState({
    totalMatches: 0,
    unmatchedPolymarket: 0,
    unmatchedOpinion: 0,
    totalPolymarket: 0,
    totalOpinion: 0,
  });

  const fetchMatches = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      params.append("limit", "1000");
      params.append("minSimilarity", "0.7"); // Минимальная схожесть для отображения
      
      if (filters?.platforms) {
        params.append("platforms", filters.platforms.join(","));
      }
      if (filters?.maxDaysToResolution) {
        params.append("maxDaysToResolution", filters.maxDaysToResolution.toString());
      }
      if (filters?.minVolume24h) {
        params.append("minVolume24h", filters.minVolume24h.toString());
      }
      if (filters?.minLiquidity) {
        params.append("minLiquidity", filters.minLiquidity.toString());
      }
      if (filters?.minProbability) {
        params.append("minProbability", filters.minProbability.toString());
      }
      if (filters?.maxProbability) {
        params.append("maxProbability", filters.maxProbability.toString());
      }
      if (filters?.minDaysToEnd) {
        params.append("minDaysToEnd", filters.minDaysToEnd.toString());
      }

      const response = await fetch(`/api/events/matches?${params.toString()}`);
      const data = await response.json();
      
      if (data.success) {
        setMatches(data.matches || []);
        setUnmatchedPolymarket(data.unmatched?.polymarket || []);
        setUnmatchedOpinion(data.unmatched?.opinion || []);
        setStats(data.stats || stats);
      }
    } catch (error) {
      console.error("Ошибка при загрузке совпадений:", error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchMatches();
    const interval = setInterval(fetchMatches, 30000); // Обновление каждые 30 секунд
    return () => clearInterval(interval);
  }, [filters]);

  const getSimilarityColor = (score: number) => {
    if (score >= 0.9) return "text-green-400";
    if (score >= 0.8) return "text-yellow-400";
    return "text-orange-400";
  };

  const getMethodBadge = (method: string) => {
    const badges: Record<string, string> = {
      exact: "Точное",
      fuzzy: "Похожее",
      keyword: "Ключевые слова",
      embedding: "Семантическое",
    };
    return badges[method] || method;
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Найденные события</CardTitle>
        <CardDescription>
          Сопоставленные события для сравнения (Совпадений: {stats.totalMatches}, 
          Несопоставленных Polymarket: {stats.unmatchedPolymarket}, 
          Opinion: {stats.unmatchedOpinion})
        </CardDescription>
      </CardHeader>
      <CardContent>
        {loading ? (
          <div className="text-center py-8">
            <p className="text-muted-foreground">Загрузка совпадений...</p>
          </div>
        ) : (
          <div className="space-y-6">
            {/* Сопоставленные события */}
            {matches.length > 0 && (
              <div>
                <h3 className="font-semibold mb-4 text-lg">
                  Сопоставленные события ({matches.length})
                </h3>
                <div className="space-y-4 max-h-[600px] overflow-y-auto">
                  {matches.map((match, index) => {
                    const probDiff = Math.abs(
                      (match.eventA.yesPrice / (match.eventA.yesPrice + match.eventA.noPrice)) -
                      (match.eventB.yesPrice / (match.eventB.yesPrice + match.eventB.noPrice))
                    ) * 100;
                    
                    return (
                      <div key={`match-${index}`} className="grid grid-cols-2 gap-4 border rounded-lg p-4 hover:bg-muted/30">
                        {/* Polymarket событие */}
                        <div className="p-3 border-r border-muted rounded-l-lg bg-blue-500/5">
                          <div className="flex items-start justify-between mb-2">
                            <Badge variant="outline" className="text-blue-400 border-blue-400">
                              Polymarket
                            </Badge>
                            <span className={`text-xs font-semibold ${getSimilarityColor(match.similarityScore)}`}>
                              {(match.similarityScore * 100).toFixed(1)}%
                            </span>
                          </div>
                          <div className="font-medium mb-2 text-sm h-[60px] overflow-hidden text-ellipsis" style={{ display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical' }}>
                            {match.eventA.title}
                          </div>
                          <div className="flex flex-col gap-1 text-xs text-muted-foreground">
                            <span>Yes: <span className="font-semibold text-foreground">{formatPercent(match.eventA.yesPrice)}</span></span>
                            <span>No: <span className="font-semibold text-foreground">{formatPercent(match.eventA.noPrice)}</span></span>
                            <span>Vol: <span className="font-semibold text-foreground">{formatCurrency(match.eventA.volume24h)}</span></span>
                          </div>
                        </div>
                        
                        {/* Opinion событие */}
                        <div className="p-3 rounded-r-lg bg-purple-500/5">
                          <div className="flex items-start justify-between mb-2">
                            <Badge variant="outline" className="text-purple-400 border-purple-400">
                              Opinion
                            </Badge>
                            <span className="text-xs text-muted-foreground">
                              {getMethodBadge(match.method)}
                            </span>
                          </div>
                          <div className="font-medium mb-2 text-sm h-[60px] overflow-hidden text-ellipsis" style={{ display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical' }}>
                            {match.eventB.title}
                          </div>
                          <div className="flex flex-col gap-1 text-xs text-muted-foreground">
                            <span>Yes: <span className="font-semibold text-foreground">{formatPercent(match.eventB.yesPrice)}</span></span>
                            <span>No: <span className="font-semibold text-foreground">{formatPercent(match.eventB.noPrice)}</span></span>
                            <span>Vol: <span className="font-semibold text-foreground">{formatCurrency(match.eventB.volume24h)}</span></span>
                          </div>
                        </div>
                        
                        {/* Индикатор разницы вероятностей */}
                        {probDiff > 0 && (
                          <div className="col-span-2 mt-2 pt-2 border-t border-muted">
                            <div className="flex items-center justify-between text-xs">
                              <span className="text-muted-foreground">Разница вероятностей:</span>
                              <span className={`font-semibold ${probDiff >= 5 ? 'text-green-400' : probDiff >= 3 ? 'text-yellow-400' : 'text-muted-foreground'}`}>
                                {probDiff.toFixed(2)}%
                              </span>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Несопоставленные события */}
            {(unmatchedPolymarket.length > 0 || unmatchedOpinion.length > 0) && (
              <div>
                <h3 className="font-semibold mb-4 text-lg">
                  Несопоставленные события
                </h3>
                <div className="grid grid-cols-2 gap-4">
                  {/* Несопоставленные Polymarket */}
                  {unmatchedPolymarket.length > 0 && (
                    <div className="flex flex-col">
                      <h4 className="font-semibold mb-2 text-blue-400 text-sm">
                        Polymarket ({unmatchedPolymarket.length})
                      </h4>
                      <div className="space-y-2 max-h-[400px] overflow-y-auto">
                        {unmatchedPolymarket.map((event) => (
                          <div key={event.id} className="p-3 border rounded-lg text-sm hover:bg-muted/50 h-[130px] w-full flex flex-col justify-between bg-blue-500/5">
                            <div className="font-medium mb-2 overflow-hidden text-ellipsis flex-1" style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>
                              {event.title}
                            </div>
                            <div className="flex flex-col gap-1 text-xs text-muted-foreground">
                              <span>Yes: {formatPercent(event.yesPrice)}</span>
                              <span>No: {formatPercent(event.noPrice)}</span>
                              <span>Vol: {formatCurrency(event.volume24h)}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  
                  {/* Несопоставленные Opinion */}
                  {unmatchedOpinion.length > 0 && (
                    <div className="flex flex-col">
                      <h4 className="font-semibold mb-2 text-purple-400 text-sm">
                        Opinion ({unmatchedOpinion.length})
                      </h4>
                      <div className="space-y-2 max-h-[400px] overflow-y-auto">
                        {unmatchedOpinion.map((event) => (
                          <div key={event.id} className="p-3 border rounded-lg text-sm hover:bg-muted/50 h-[130px] w-full flex flex-col justify-between bg-purple-500/5">
                            <div className="font-medium mb-2 overflow-hidden text-ellipsis flex-1" style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>
                              {event.title}
                            </div>
                            <div className="flex flex-col gap-1 text-xs text-muted-foreground">
                              <span>Yes: {formatPercent(event.yesPrice)}</span>
                              <span>No: {formatPercent(event.noPrice)}</span>
                              <span>Vol: {formatCurrency(event.volume24h)}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Пустое состояние */}
            {matches.length === 0 && unmatchedPolymarket.length === 0 && unmatchedOpinion.length === 0 && (
              <div className="text-center py-12">
                <p className="text-muted-foreground">
                  Нет событий для отображения. Попробуйте изменить фильтры или запустить скрапинг.
                </p>
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

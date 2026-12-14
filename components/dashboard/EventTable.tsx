"use client";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { formatCurrency, formatPercent, formatDate } from "@/lib/utils";
import type { ArbitrageOpportunity } from "@/lib/arbitrage/detector";
import { useState } from "react";

interface EventTableProps {
  opportunities: ArbitrageOpportunity[];
  onOpportunityClick?: (opportunity: ArbitrageOpportunity) => void;
}

export function EventTable({ opportunities, onOpportunityClick }: EventTableProps) {
  const [sortBy, setSortBy] = useState<"profit" | "diff" | "similarity">("profit");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc");

  const sortedOpportunities = [...opportunities].sort((a, b) => {
    let comparison = 0;
    
    switch (sortBy) {
      case "profit":
        comparison = (a.profitMargin || 0) - (b.profitMargin || 0);
        break;
      case "diff":
        comparison = a.probabilityDiff - b.probabilityDiff;
        break;
      case "similarity":
        comparison = a.match.similarityScore - b.match.similarityScore;
        break;
    }
    
    return sortOrder === "asc" ? comparison : -comparison;
  });

  const handleSort = (column: "profit" | "diff" | "similarity") => {
    if (sortBy === column) {
      setSortOrder(sortOrder === "asc" ? "desc" : "asc");
    } else {
      setSortBy(column);
      setSortOrder("desc");
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Арбитражные возможности</CardTitle>
        <CardDescription>
          Найдено: {opportunities.length} возможностей
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="border-b">
                <th className="text-left p-2">Событие</th>
                <th 
                  className="text-left p-2 cursor-pointer hover:bg-muted"
                  onClick={() => handleSort("similarity")}
                >
                  Схожесть {sortBy === "similarity" && (sortOrder === "asc" ? "↑" : "↓")}
                </th>
                <th 
                  className="text-left p-2 cursor-pointer hover:bg-muted"
                  onClick={() => handleSort("diff")}
                >
                  Разница {sortBy === "diff" && (sortOrder === "asc" ? "↑" : "↓")}
                </th>
                <th 
                  className="text-left p-2 cursor-pointer hover:bg-muted"
                  onClick={() => handleSort("profit")}
                >
                  Профит {sortBy === "profit" && (sortOrder === "asc" ? "↑" : "↓")}
                </th>
                <th className="text-left p-2">Объемы</th>
                <th className="text-left p-2">Действия</th>
              </tr>
            </thead>
            <tbody>
              {sortedOpportunities.length === 0 ? (
                <tr>
                  <td colSpan={6} className="text-center p-8 text-muted-foreground">
                    Нет доступных арбитражных возможностей
                  </td>
                </tr>
              ) : (
                sortedOpportunities.map((opp, index) => {
                  const { match, probabilityDiff, profitMargin, guaranteedProfit } = opp;
                  const { eventA, eventB, similarityScore } = match;
                  
                  return (
                    <tr 
                      key={index} 
                      className="border-b hover:bg-muted/50 cursor-pointer"
                      onClick={() => onOpportunityClick?.(opp)}
                    >
                      <td className="p-2">
                        <div className="font-medium">{eventA.title}</div>
                        <div className="text-xs text-muted-foreground">
                          {formatDate(eventA.resolutionDate)}
                        </div>
                      </td>
                      <td className="p-2">
                        <Badge variant="outline">
                          {formatPercent(similarityScore)}
                        </Badge>
                      </td>
                      <td className="p-2">
                        <span className="font-medium text-green-600">
                          {formatPercent(probabilityDiff / 100)}
                        </span>
                      </td>
                      <td className="p-2">
                        <span className="font-bold text-green-600">
                          {formatPercent(profitMargin / 100)}
                        </span>
                        <div className="text-xs text-muted-foreground">
                          {formatCurrency(guaranteedProfit || 0)}
                        </div>
                      </td>
                      <td className="p-2">
                        <div className="text-sm">
                          {formatCurrency(eventA.volume24h)} / {formatCurrency(eventB.volume24h)}
                        </div>
                      </td>
                      <td className="p-2">
                        <Badge variant={opp.type === "surebet" ? "default" : "secondary"}>
                          {opp.type === "surebet" ? "Surebet" : "Value"}
                        </Badge>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  );
}



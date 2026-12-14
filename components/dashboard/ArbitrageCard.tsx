"use client";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { PnLCalculator } from "./PnLCalculator";
import { formatCurrency, formatPercent } from "@/lib/utils";
import type { ArbitrageOpportunity } from "@/lib/arbitrage/detector";
import { Copy, Bell, X } from "lucide-react";
import { useState } from "react";

interface ArbitrageCardProps {
  opportunity: ArbitrageOpportunity;
  onHide?: () => void;
}

export function ArbitrageCard({ opportunity, onHide }: ArbitrageCardProps) {
  const { match, probabilityDiff, profitMargin, guaranteedProfit } = opportunity;
  const { eventA, eventB, similarityScore } = match;
  const [showCalculator, setShowCalculator] = useState(false);

  const probA = eventA.yesPrice / (eventA.yesPrice + eventA.noPrice);
  const probB = eventB.yesPrice / (eventB.yesPrice + eventB.noPrice);

  const handleCopyBets = () => {
    const text = `Ставка на арбитраж:\n${eventA.platform}: ${opportunity.stakeA?.toFixed(2)}\n${eventB.platform}: ${opportunity.stakeB?.toFixed(2)}`;
    navigator.clipboard.writeText(text);
  };

  return (
    <Card className="mb-4">
      <CardHeader>
        <div className="flex justify-between items-start">
          <div className="flex-1">
            <CardTitle className="text-lg mb-2">{eventA.title}</CardTitle>
            <CardDescription>
              Схожесть: {formatPercent(similarityScore)} | Разница вероятностей: {formatPercent(probabilityDiff / 100)}
            </CardDescription>
          </div>
          {onHide && (
            <Button variant="ghost" size="icon" onClick={onHide}>
              <X className="h-4 w-4" />
            </Button>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <Badge variant="outline">
                {eventA.platform === "polymarket" ? "Polymarket" : "Opinion"}
              </Badge>
              <span className="text-sm font-medium">Yes: {formatPercent(probA)}</span>
            </div>
            <p className="text-xs text-muted-foreground">
              Объем: {formatCurrency(eventA.volume24h)}
            </p>
          </div>
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <Badge variant="outline">
                {eventB.platform === "polymarket" ? "Polymarket" : "Opinion"}
              </Badge>
              <span className="text-sm font-medium">No: {formatPercent(1 - probB)}</span>
            </div>
            <p className="text-xs text-muted-foreground">
              Объем: {formatCurrency(eventB.volume24h)}
            </p>
          </div>
        </div>

        <div className="bg-green-50 dark:bg-green-950 p-4 rounded-md border border-green-200 dark:border-green-800">
          <div className="flex items-center justify-between mb-2">
            <span className="text-sm font-medium">💰 Гарантированный профит:</span>
            <span className="text-xl font-bold text-green-600 dark:text-green-400">
              {formatPercent(profitMargin / 100)} ({formatCurrency(guaranteedProfit || 0)})
            </span>
          </div>
          <p className="text-xs text-muted-foreground">
            $100 → ${opportunity.stakeA?.toFixed(2)} @ {eventA.platform === "polymarket" ? "PM" : "OP"} Yes, 
            ${opportunity.stakeB?.toFixed(2)} @ {eventB.platform === "polymarket" ? "PM" : "OP"} No
          </p>
        </div>

        {showCalculator && (
          <PnLCalculator opportunity={opportunity} />
        )}

        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={handleCopyBets}>
            <Copy className="h-4 w-4 mr-2" />
            Copy bets
          </Button>
          <Button variant="outline" size="sm">
            <Bell className="h-4 w-4 mr-2" />
            Set alert
          </Button>
          <Button 
            variant="outline" 
            size="sm" 
            onClick={() => setShowCalculator(!showCalculator)}
          >
            {showCalculator ? "Скрыть калькулятор" : "Показать калькулятор"}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}



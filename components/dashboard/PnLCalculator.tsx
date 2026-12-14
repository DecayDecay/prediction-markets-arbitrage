"use client";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatCurrency, formatPercent } from "@/lib/utils";
import type { ArbitrageOpportunity } from "@/lib/arbitrage/detector";

interface PnLCalculatorProps {
  opportunity: ArbitrageOpportunity;
  totalStake?: number;
}

export function PnLCalculator({ opportunity, totalStake = 100 }: PnLCalculatorProps) {
  const { match, stakeA, stakeB, guaranteedProfit, profitMargin } = opportunity;
  const { eventA, eventB } = match;

  // Пересчитываем ставки для нового totalStake
  const ratio = totalStake / opportunity.totalStake;
  const adjustedStakeA = (stakeA || 0) * ratio;
  const adjustedStakeB = (stakeB || 0) * ratio;
  const adjustedProfit = (guaranteedProfit || 0) * ratio;

  const probA = eventA.yesPrice / (eventA.yesPrice + eventA.noPrice);
  const probB = eventB.yesPrice / (eventB.yesPrice + eventB.noPrice);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Калькулятор PnL</CardTitle>
        <CardDescription>
          Расчет прибыли для арбитражной возможности
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-2 gap-4">
          <div>
            <p className="text-sm text-muted-foreground">Платформа A</p>
            <p className="font-semibold">{eventA.platform === "polymarket" ? "Polymarket" : "Opinion"}</p>
            <p className="text-sm">
              Yes: {formatPercent(probA)} | No: {formatPercent(1 - probA)}
            </p>
          </div>
          <div>
            <p className="text-sm text-muted-foreground">Платформа B</p>
            <p className="font-semibold">{eventB.platform === "polymarket" ? "Polymarket" : "Opinion"}</p>
            <p className="text-sm">
              Yes: {formatPercent(probB)} | No: {formatPercent(1 - probB)}
            </p>
          </div>
        </div>

        <div className="border-t pt-4">
          <div className="space-y-2">
            <div className="flex justify-between">
              <span className="text-sm">Общая сумма ставки:</span>
              <span className="font-semibold">{formatCurrency(totalStake)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-sm">
                Ставка на {eventA.platform === "polymarket" ? "Polymarket" : "Opinion"}:
              </span>
              <span className="font-semibold">{formatCurrency(adjustedStakeA)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-sm">
                Ставка на {eventB.platform === "polymarket" ? "Polymarket" : "Opinion"}:
              </span>
              <span className="font-semibold">{formatCurrency(adjustedStakeB)}</span>
            </div>
          </div>
        </div>

        <div className="border-t pt-4">
          <div className="flex justify-between items-center">
            <span className="text-sm font-medium">Гарантированный профит:</span>
            <span className="text-2xl font-bold text-green-600">
              {formatPercent(profitMargin / 100)} ({formatCurrency(adjustedProfit)})
            </span>
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            При любом исходе события
          </p>
        </div>

        <div className="bg-muted p-3 rounded-md">
          <p className="text-xs text-muted-foreground">
            💡 Разница вероятностей: {formatPercent(opportunity.probabilityDiff / 100)}
          </p>
          <p className="text-xs text-muted-foreground mt-1">
            Тип: {opportunity.type === "surebet" ? "Гарантированная вилка" : "Value bet"}
          </p>
        </div>
      </CardContent>
    </Card>
  );
}



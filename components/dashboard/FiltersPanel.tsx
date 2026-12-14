"use client";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Button } from "@/components/ui/button";
import type { FilterOptions } from "@/lib/utils/filters";
import { useState, useEffect } from "react";

interface FiltersPanelProps {
  filters: FilterOptions;
  onFiltersChange: (filters: FilterOptions) => void;
}

export function FiltersPanel({ filters, onFiltersChange }: FiltersPanelProps) {
  // Сохраняем состояние слайдеров локально, чтобы не сбрасывались при обновлении
  const [localFilters, setLocalFilters] = useState<FilterOptions>(filters);

  // Обновляем только при первом рендере или при явном сбросе фильтров
  useEffect(() => {
    // Обновляем только если изменились платформы (это не влияет на слайдеры)
    // Слайдеры сохраняют свое состояние локально
    if (filters.platforms && JSON.stringify(filters.platforms) !== JSON.stringify(localFilters.platforms)) {
      setLocalFilters(prev => ({ ...prev, platforms: filters.platforms }));
    }
  }, [filters.platforms]);

  const handlePlatformToggle = (platform: "polymarket" | "opinion") => {
    const platforms = localFilters.platforms || ["polymarket", "opinion"];
    const newPlatforms = platforms.includes(platform)
      ? platforms.filter((p) => p !== platform)
      : [...platforms, platform];
    
    const newFilters = { ...localFilters, platforms: newPlatforms };
    setLocalFilters(newFilters);
    onFiltersChange(newFilters);
  };

  const handleSliderChange = (key: keyof FilterOptions, value: number[]) => {
    const newFilters = { ...localFilters, [key]: value[0] };
    setLocalFilters(newFilters);
    onFiltersChange(newFilters);
  };

  return (
    <Card className="h-fit">
      <CardHeader>
        <CardTitle>Фильтры</CardTitle>
        <CardDescription>Настройте параметры поиска арбитража</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <div>
          <Label className="mb-2 block">Платформы</Label>
          <div className="space-y-2">
            <label className="flex items-center space-x-2 cursor-pointer">
              <input
                type="checkbox"
                checked={localFilters.platforms?.includes("polymarket") ?? true}
                onChange={() => handlePlatformToggle("polymarket")}
                className="rounded"
              />
              <span>Polymarket</span>
            </label>
            <label className="flex items-center space-x-2 cursor-pointer">
              <input
                type="checkbox"
                checked={localFilters.platforms?.includes("opinion") ?? true}
                onChange={() => handlePlatformToggle("opinion")}
                className="rounded"
              />
              <span>Opinion</span>
            </label>
          </div>
        </div>

        <div>
          <Label className="mb-2 block">
            Макс. дней до резолюции: {localFilters.maxDaysToResolution ?? 1000}
          </Label>
          <Slider
            value={[localFilters.maxDaysToResolution ?? 1000]}
            onValueChange={(value) => handleSliderChange("maxDaysToResolution", value)}
            min={0}
            max={1000}
            step={10}
            className="w-full"
          />
        </div>

        <div>
          <Label className="mb-2 block">
            Мин. объем 24ч: ${(localFilters.minVolume24h ?? 0).toLocaleString()}
          </Label>
          <Slider
            value={[localFilters.minVolume24h ?? 0]}
            onValueChange={(value) => handleSliderChange("minVolume24h", value)}
            min={0}
            max={1000000}
            step={10000}
            className="w-full"
          />
        </div>

        <div>
          <Label className="mb-2 block">
            Мин. ликвидность: ${(localFilters.minLiquidity ?? 0).toLocaleString()}
          </Label>
          <Slider
            value={[localFilters.minLiquidity ?? 0]}
            onValueChange={(value) => handleSliderChange("minLiquidity", value)}
            min={0}
            max={500000}
            step={5000}
            className="w-full"
          />
        </div>

        <div>
          <Label className="mb-2 block">
            Мин. вероятность: {((localFilters.minProbability ?? 0) * 100).toFixed(1)}%
          </Label>
          <Slider
            value={[(localFilters.minProbability ?? 0) * 100]}
            onValueChange={(value) => handleSliderChange("minProbability", [value[0] / 100])}
            min={0}
            max={100}
            step={0.5}
            className="w-full"
          />
        </div>

        <div>
          <Label className="mb-2 block">
            Макс. вероятность: {((localFilters.maxProbability ?? 1) * 100).toFixed(1)}%
          </Label>
          <Slider
            value={[(localFilters.maxProbability ?? 1) * 100]}
            onValueChange={(value) => handleSliderChange("maxProbability", [value[0] / 100])}
            min={0}
            max={100}
            step={0.5}
            className="w-full"
          />
        </div>

        <div>
          <Label className="mb-2 block">
            Мин. дней до закрытия: {localFilters.minDaysToEnd ?? 0}
          </Label>
          <Slider
            value={[localFilters.minDaysToEnd ?? 0]}
            onValueChange={(value) => handleSliderChange("minDaysToEnd", value)}
            min={0}
            max={1000}
            step={1}
            className="w-full"
          />
        </div>

        <Button
          variant="outline"
          className="w-full"
          onClick={() => {
            // Максимальный диапазон - не фильтровать события
            const defaultFilters: FilterOptions = {
              platforms: ["polymarket", "opinion"],
              maxDaysToResolution: 1000, // Максимум дней
              minVolume24h: 0, // Не фильтровать по объему
              minLiquidity: 0, // Не фильтровать по ликвидности
              minProbability: 0, // Не фильтровать по минимальной вероятности
              maxProbability: 1, // Не фильтровать по максимальной вероятности
              minDaysToEnd: 0, // Не фильтровать по дням до закрытия
            };
            setLocalFilters(defaultFilters);
            onFiltersChange(defaultFilters);
          }}
        >
          Сбросить фильтры
        </Button>
      </CardContent>
    </Card>
  );
}



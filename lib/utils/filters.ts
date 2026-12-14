import type { MarketEvent } from "../scrapers/types";

export interface FilterOptions {
  platforms?: ("polymarket" | "opinion")[];
  maxDaysToResolution?: number;
  minVolume24h?: number;
  minLiquidity?: number;
  minProbability?: number;
  maxProbability?: number;
  minDaysToEnd?: number;
}

/**
 * Применяет фильтры к событиям
 */
export function applyFilters(events: MarketEvent[], filters: FilterOptions): MarketEvent[] {
  return events.filter((event) => {
    // Фильтр по платформам
    if (filters.platforms && filters.platforms.length > 0) {
      if (!filters.platforms.includes(event.platform)) {
        return false;
      }
    }

    // Фильтр по дате резолюции (не более N дней)
    if (filters.maxDaysToResolution && event.resolutionDate) {
      const daysToResolution =
        (event.resolutionDate.getTime() - Date.now()) / (1000 * 60 * 60 * 24);
      if (daysToResolution > filters.maxDaysToResolution) {
        return false;
      }
    }

    // Фильтр по минимальному объему
    if (filters.minVolume24h !== undefined) {
      if (event.volume24h < filters.minVolume24h) {
        return false;
      }
    }

    // Фильтр по минимальной ликвидности
    if (filters.minLiquidity !== undefined) {
      if (event.liquidity < filters.minLiquidity) {
        return false;
      }
    }

    // Фильтр по вероятности (исключаем экстремальные значения)
    const impliedProbability = event.yesPrice / (event.yesPrice + event.noPrice);
    if (filters.minProbability !== undefined && impliedProbability < filters.minProbability) {
      return false;
    }
    if (filters.maxProbability !== undefined && impliedProbability > filters.maxProbability) {
      return false;
    }

    // Фильтр по минимальному времени до закрытия
    if (filters.minDaysToEnd !== undefined && event.endDate) {
      const daysToEnd = (event.endDate.getTime() - Date.now()) / (1000 * 60 * 60 * 24);
      if (daysToEnd < filters.minDaysToEnd) {
        return false;
      }
    }

    return true;
  });
}



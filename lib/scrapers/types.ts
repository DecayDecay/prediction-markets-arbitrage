export interface MarketEvent {
  platform: "polymarket" | "opinion";
  eventId: string;
  title: string;
  description?: string;
  yesPrice: number; // 0-1
  noPrice: number; // 0-1
  volume24h: number; // USD
  liquidity: number; // USD
  endDate?: Date;
  resolutionDate?: Date;
}

export interface ScrapeResult {
  events: MarketEvent[];
  error?: string;
}



import Fuse from "fuse.js";
import type { MarketEvent } from "../scrapers/types";

export interface Match {
  eventA: MarketEvent;
  eventB: MarketEvent;
  similarityScore: number;
  method: "exact" | "fuzzy" | "embedding" | "keyword";
}

/**
 * Нормализует заголовок для сравнения
 */
export function normalizeTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^\w\s]/g, " ") // Удаляем пунктуацию
    .replace(/\b(vol\.?|volume|yes|no|usdt|\$|percent|%)\b/gi, "") // Удаляем служебные слова
    .replace(/\s+/g, " ") // Множественные пробелы в один
    .trim();
}

/**
 * Точное совпадение нормализованных заголовков
 */
function exactMatch(eventA: MarketEvent, eventB: MarketEvent): boolean {
  return normalizeTitle(eventA.title) === normalizeTitle(eventB.title);
}

/**
 * Fuzzy matching с использованием Fuse.js
 */
function fuzzyMatch(
  eventsA: MarketEvent[],
  eventsB: MarketEvent[],
  threshold: number = 0.8
): Match[] {
  const matches: Match[] = [];
  
  const fuse = new Fuse(eventsB, {
    keys: ["title"],
    threshold: 0.6, // Более мягкий threshold для Fuse (0-1, где 0 = точное совпадение)
    includeScore: true,
    minMatchCharLength: 5,
  });

  eventsA.forEach((eventA) => {
    const results = fuse.search(eventA.title);
    results.forEach((result) => {
      // Fuse.js возвращает score от 0 до 1, где 0 = точное совпадение
      // Преобразуем в similarity score (1 - score)
      const similarity = result.score !== undefined ? 1 - result.score : 0;
      if (similarity >= threshold) {
        matches.push({
          eventA,
          eventB: result.item,
          similarityScore: similarity,
          method: "fuzzy",
        });
      }
    });
  });

  return matches;
}

/**
 * Embedding-based matching (использует HuggingFace Inference API)
 */
async function embeddingMatch(
  eventsA: MarketEvent[],
  eventsB: MarketEvent[],
  threshold: number = 0.9
): Promise<Match[]> {
  const matches: Match[] = [];
  const apiKey = process.env.HUGGINGFACE_API_KEY;

  if (!apiKey) {
    console.warn("HUGGINGFACE_API_KEY не установлен, пропускаем embedding matching");
    return matches;
  }

  try {
    // Используем модель для embeddings
    const model = "sentence-transformers/all-MiniLM-L6-v2";
    const apiUrl = `https://api-inference.huggingface.co/pipeline/feature-extraction/${model}`;

    // Получаем embeddings для всех событий
    const allEvents = [...eventsA, ...eventsB];
    const titles = allEvents.map((e) => e.title);

    const response = await fetch(apiUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ inputs: titles }),
    });

    if (!response.ok) {
      throw new Error(`HuggingFace API error: ${response.statusText}`);
    }

    const embeddings: number[][] = await response.json();

    // Вычисляем косинусное сходство между событиями из разных платформ
    for (let i = 0; i < eventsA.length; i++) {
      for (let j = 0; j < eventsB.length; j++) {
        const embeddingA = embeddings[i];
        const embeddingB = embeddings[eventsA.length + j];
        
        const similarity = cosineSimilarity(embeddingA, embeddingB);
        
        if (similarity >= threshold) {
          matches.push({
            eventA: eventsA[i],
            eventB: eventsB[j],
            similarityScore: similarity,
            method: "embedding",
          });
        }
      }
    }
  } catch (error) {
    console.error("Ошибка при embedding matching:", error);
  }

  return matches;
}

/**
 * Косинусное сходство между векторами
 */
function cosineSimilarity(vecA: number[], vecB: number[]): number {
  if (vecA.length !== vecB.length) return 0;

  let dotProduct = 0;
  let normA = 0;
  let normB = 0;

  for (let i = 0; i < vecA.length; i++) {
    dotProduct += vecA[i] * vecB[i];
    normA += vecA[i] * vecA[i];
    normB += vecB[i] * vecB[i];
  }

  if (normA === 0 || normB === 0) return 0;

  return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
}

/**
 * Keyword-based matching (для известных событий)
 */
function keywordMatch(eventsA: MarketEvent[], eventsB: MarketEvent[]): Match[] {
  const matches: Match[] = [];
  const keywords = [
    "trump",
    "harris",
    "election",
    "выборы",
    "president",
    "президент",
    "2024",
    "2025",
    "2026",
    "2027",
    "2028",
  ];

  eventsA.forEach((eventA) => {
    const titleA = normalizeTitle(eventA.title);
    const hasKeywordsA = keywords.some((kw) => titleA.includes(kw.toLowerCase()));

    if (!hasKeywordsA) return;

    eventsB.forEach((eventB) => {
      const titleB = normalizeTitle(eventB.title);
      const hasKeywordsB = keywords.some((kw) => titleB.includes(kw.toLowerCase()));

      if (hasKeywordsB) {
        // Простое сравнение по ключевым словам
        const commonKeywords = keywords.filter(
          (kw) => titleA.includes(kw.toLowerCase()) && titleB.includes(kw.toLowerCase())
        );

        if (commonKeywords.length >= 1) {
          // Вычисляем более точный score на основе количества общих ключевых слов
          const keywordScore = Math.min(0.9, 0.7 + (commonKeywords.length * 0.1));
          matches.push({
            eventA,
            eventB,
            similarityScore: keywordScore,
            method: "keyword",
          });
        }
      }
    });
  });

  return matches;
}

/**
 * Основная функция поиска совпадений
 */
export async function findMatches(
  eventsA: MarketEvent[],
  eventsB: MarketEvent[],
  minSimilarity: number = 0.9
): Promise<Match[]> {
  const allMatches: Match[] = [];

  // 1. Точное совпадение
  eventsA.forEach((eventA) => {
    eventsB.forEach((eventB) => {
      if (exactMatch(eventA, eventB)) {
        allMatches.push({
          eventA,
          eventB,
          similarityScore: 1.0,
          method: "exact",
        });
      }
    });
  });

  // 2. Fuzzy matching
  const fuzzyMatches = fuzzyMatch(eventsA, eventsB, 0.8);
  allMatches.push(...fuzzyMatches);

  // 3. Keyword matching
  const keywordMatches = keywordMatch(eventsA, eventsB);
  allMatches.push(...keywordMatches);

  // 4. Embedding matching (асинхронно)
  try {
    const embeddingMatches = await embeddingMatch(eventsA, eventsB, 0.9);
    allMatches.push(...embeddingMatches);
  } catch (error) {
    console.error("Ошибка при embedding matching:", error);
  }

  // Удаляем дубликаты и фильтруем по минимальному similarity
  const uniqueMatches = new Map<string, Match>();

  allMatches.forEach((match) => {
    if (match.similarityScore >= minSimilarity) {
      const key = `${match.eventA.platform}-${match.eventA.eventId}-${match.eventB.platform}-${match.eventB.eventId}`;
      const existing = uniqueMatches.get(key);

      if (!existing || match.similarityScore > existing.similarityScore) {
        uniqueMatches.set(key, match);
      }
    }
  });

  return Array.from(uniqueMatches.values()).sort(
    (a, b) => b.similarityScore - a.similarityScore
  );
}



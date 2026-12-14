import type { Match } from "../matching/algorithm";

export interface ArbitrageOpportunity {
  match: Match;
  probabilityDiff: number; // Разница вероятностей в процентах
  profitMargin: number; // Маржа прибыли в процентах
  stakeA: number; // Рекомендуемая ставка на событие A
  stakeB: number; // Рекомендуемая ставка на событие B
  totalStake: number; // Общая сумма ставки
  guaranteedProfit: number; // Гарантированная прибыль
  type: "surebet" | "value";
}

/**
 * Вычисляет implied probability из цены
 */
function getImpliedProbability(yesPrice: number, noPrice: number): number {
  // Нормализуем цены (они должны суммироваться в 1)
  const total = yesPrice + noPrice;
  if (total === 0) return 0.5;
  return yesPrice / total;
}

/**
 * Обнаруживает арбитражные возможности
 */
export function detectArbitrage(
  match: Match,
  minProbabilityDiff: number = 0.03, // 3%
  feeA: number = 0, // Комиссия платформы A (Polymarket ~0%)
  feeB: number = 0.02 // Комиссия платформы B (Opinion ~1-2%)
): ArbitrageOpportunity | null {
  const { eventA, eventB } = match;

  // Вычисляем implied probabilities
  const probA = getImpliedProbability(eventA.yesPrice, eventA.noPrice);
  const probB = getImpliedProbability(eventB.yesPrice, eventB.noPrice);

  // Проверяем, можем ли мы сделать арбитраж
  // Стратегия: ставим на Yes на одной платформе и No на другой
  const probDiff1 = Math.abs(probA - (1 - probB));
  const probDiff2 = Math.abs(probB - (1 - probA));

  // Выбираем лучшую стратегию
  let strategy: "A_YES_B_NO" | "A_NO_B_YES" | null = null;
  let probabilityDiff = 0;

  if (probDiff1 > probDiff2 && probDiff1 >= minProbabilityDiff) {
    strategy = "A_YES_B_NO";
    probabilityDiff = probDiff1;
  } else if (probDiff2 >= minProbabilityDiff) {
    strategy = "A_NO_B_YES";
    probabilityDiff = probDiff2;
  } else {
    return null; // Нет арбитража
  }

  // Вычисляем ставки для surebet
  const totalStake = 100; // Базовая сумма $100

  let stakeA: number;
  let stakeB: number;
  let guaranteedProfit: number;

  if (strategy === "A_YES_B_NO") {
    // Ставим на Yes на A, No на B
    const priceA = eventA.yesPrice * (1 - feeA);
    const priceB = eventB.noPrice * (1 - feeB);

    // Формула surebet
    stakeA = totalStake / (1 + priceA / priceB);
    stakeB = totalStake - stakeA;

    // Вычисляем гарантированную прибыль
    const payoutA = stakeA / priceA;
    const payoutB = stakeB / priceB;
    guaranteedProfit = Math.min(payoutA, payoutB) - totalStake;
  } else {
    // Ставим на No на A, Yes на B
    const priceA = eventA.noPrice * (1 - feeA);
    const priceB = eventB.yesPrice * (1 - feeB);

    stakeA = totalStake / (1 + priceA / priceB);
    stakeB = totalStake - stakeA;

    const payoutA = stakeA / priceA;
    const payoutB = stakeB / priceB;
    guaranteedProfit = Math.min(payoutA, payoutB) - totalStake;
  }

  const profitMargin = (guaranteedProfit / totalStake) * 100;

  // Определяем тип арбитража
  const type: "surebet" | "value" = guaranteedProfit > 0 ? "surebet" : "value";

  return {
    match,
    probabilityDiff: probabilityDiff * 100, // В процентах
    profitMargin,
    stakeA,
    stakeB,
    totalStake,
    guaranteedProfit,
    type,
  };
}



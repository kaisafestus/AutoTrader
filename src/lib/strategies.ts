import type {
  AutoTraderEval,
  AutoTraderStep,
  DigitAnalysis,
  DigitBarRole,
  DigitStat,
  EvenOddEval,
  MarketSignal,
  MarketTickState,
  OverUnderEval,
  OverUnderMode,
} from '../types/deriv';
import { DERIV_MARKETS } from './markets';

export const AUTO_TRADER_SEQUENCE: AutoTraderStep[] = [
  {
    stepNumber: 1,
    label: 'Differs 9',
    contractType: 'DIGITDIFF',
    barrier: '9',
    description: 'Trade DIGITDIFF avoiding digit 9',
  },
  {
    stepNumber: 2,
    label: 'Under 9',
    contractType: 'DIGITUNDER',
    barrier: '9',
    description: 'Switch to DIGITUNDER barrier 9',
  },
  {
    stepNumber: 3,
    label: 'Under 8',
    contractType: 'DIGITUNDER',
    barrier: '8',
    description: 'Switch to DIGITUNDER barrier 8',
  },
  {
    stepNumber: 4,
    label: 'Differs 0',
    contractType: 'DIGITDIFF',
    barrier: '0',
    description: 'Switch to DIGITDIFF avoiding digit 0',
  },
  {
    stepNumber: 5,
    label: 'Over 1',
    contractType: 'DIGITOVER',
    barrier: '1',
    description: 'Finish cycle with DIGITOVER barrier 1',
  },
];

/**
 * Computes old-Deriv digit percentages and assigns the exact 4-bar ranking:
 *  - Green  (#1 highest appearing digit)
 *  - Blue   (#2 second highest appearing digit)
 *  - Yellow (#9 second lowest / market weakness entry digit)
 *  - Red    (#10 least appearing digit)
 */
export function computeDigitAnalysis(digits: number[], tickWindow: number): DigitAnalysis {
  const slice = digits.length > tickWindow ? digits.slice(digits.length - tickWindow) : digits;
  const totalTicks = slice.length;
  const counts = new Array<number>(10).fill(0);

  for (let i = 0; i < slice.length; i++) {
    const d = slice[i];
    if (d >= 0 && d <= 9) {
      counts[d]++;
    }
  }

  // Track recency to break ties deterministically (more recent occurrence ranks higher)
  const lastSeen = new Array<number>(10).fill(-1);
  for (let i = slice.length - 1; i >= 0; i--) {
    const d = slice[i];
    if (lastSeen[d] === -1) lastSeen[d] = i;
  }

  const orderDesc = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].sort((a, b) => {
    if (counts[b] !== counts[a]) return counts[b] - counts[a];
    return lastSeen[b] - lastSeen[a];
  });

  const mostDigit = orderDesc[0];       // Green (#1)
  const secondMostDigit = orderDesc[1]; // Blue (#2)
  const weakDigit = orderDesc[8];       // Yellow (#9 market weakness)
  const leastDigit = orderDesc[9];      // Red (#10 least appearing)

  const rankMap = new Array<number>(10).fill(5);
  orderDesc.forEach((digit, idx) => {
    rankMap[digit] = idx + 1;
  });

  let evenCount = 0;
  let oddCount = 0;

  const stats: DigitStat[] = counts.map((count, digit) => {
    if (digit % 2 === 0) evenCount += count;
    else oddCount += count;

    let role: DigitBarRole = 'neutral';
    if (totalTicks > 0) {
      if (digit === mostDigit) role = 'green';
      else if (digit === secondMostDigit) role = 'blue';
      else if (digit === leastDigit) role = 'red';
      else if (digit === weakDigit) role = 'yellow';
    }

    const pct = totalTicks > 0 ? Number(((count / totalTicks) * 100).toFixed(1)) : 0;

    return {
      digit,
      count,
      pct,
      role,
      rank: rankMap[digit],
    };
  });

  const evenPct = totalTicks > 0 ? Number(((evenCount / totalTicks) * 100).toFixed(1)) : 50;
  const oddPct = totalTicks > 0 ? Number(((oddCount / totalTicks) * 100).toFixed(1)) : 50;

  return {
    totalTicks,
    stats,
    mostDigit,
    secondMostDigit,
    weakDigit,
    leastDigit,
    evenPct,
    oddPct,
  };
}

/**
 * Even / Odd Strategy:
 * - Buy EVEN when Green (#1) AND Blue (#2) are both on EVEN digits (0,2,4,6,8).
 * - Entry point is the Yellow bar digit (weakest side confirmation).
 * - Mirror rule supported for ODD (1,3,5,7,9).
 */
export function evaluateEvenOddStrategy(
  analysis: DigitAnalysis,
  side: 'even' | 'odd'
): EvenOddEval {
  const targetParity = side === 'even' ? 0 : 1;
  const greenIsMatch = analysis.mostDigit % 2 === targetParity;
  const blueIsMatch = analysis.secondMostDigit % 2 === targetParity;
  const isValid = analysis.totalTicks >= 20 && greenIsMatch && blueIsMatch;
  const sideLabel = side === 'even' ? 'EVEN' : 'ODD';

  let reason = '';
  if (analysis.totalTicks < 20) {
    reason = `Collecting ticks (${analysis.totalTicks}/20 minimum).`;
  } else if (isValid) {
    reason = `Green (${analysis.mostDigit}) & Blue (${analysis.secondMostDigit}) confirm ${sideLabel} dominance. Wait for tick cursor on Yellow digit ${analysis.weakDigit}.`;
  } else if (!greenIsMatch && !blueIsMatch) {
    reason = `Green (${analysis.mostDigit}) and Blue (${analysis.secondMostDigit}) are not ${sideLabel}.`;
  } else if (!greenIsMatch) {
    reason = `Green bar is on ${analysis.mostDigit} (needs ${sideLabel}).`;
  } else {
    reason = `Blue bar is on ${analysis.secondMostDigit} (needs ${sideLabel}).`;
  }

  return {
    side,
    isValid,
    greenIsMatch,
    blueIsMatch,
    entryDigit: analysis.weakDigit,
    greenDigit: analysis.mostDigit,
    blueDigit: analysis.secondMostDigit,
    redDigit: analysis.leastDigit,
    reason,
  };
}

/**
 * Auto Trader Strategy:
 * - Valid when digits 0 and 1 do NOT hold the Green bar
 *   AND digits 8 and 9 do NOT hold the Blue bar.
 * - Executes 5 consecutive trades:
 *   Differs 9 -> Under 9 -> Under 8 -> Differs 0 -> Over 1
 */
export function evaluateAutoTraderMarket(analysis: DigitAnalysis): AutoTraderEval {
  const greenNotOn01 = analysis.mostDigit !== 0 && analysis.mostDigit !== 1;
  const blueNotOn89 = analysis.secondMostDigit !== 8 && analysis.secondMostDigit !== 9;
  const isValid = analysis.totalTicks >= 20 && greenNotOn01 && blueNotOn89;

  let reason = '';
  if (analysis.totalTicks < 20) {
    reason = `Collecting ticks (${analysis.totalTicks}/20 minimum).`;
  } else if (isValid) {
    reason = `Valid: Green on ${analysis.mostDigit} (not 0/1) and Blue on ${analysis.secondMostDigit} (not 8/9). Ready for 5-step sequence.`;
  } else if (!greenNotOn01 && !blueNotOn89) {
    reason = `Blocked: Green is on ${analysis.mostDigit} (0/1) and Blue is on ${analysis.secondMostDigit} (8/9).`;
  } else if (!greenNotOn01) {
    reason = `Blocked: Green bar is resting on digit ${analysis.mostDigit} (0 or 1).`;
  } else {
    reason = `Blocked: Blue bar is resting on digit ${analysis.secondMostDigit} (8 or 9).`;
  }

  return {
    isValid,
    greenNotOn01,
    blueNotOn89,
    greenDigit: analysis.mostDigit,
    blueDigit: analysis.secondMostDigit,
    reason,
    sequence: AUTO_TRADER_SEQUENCE,
  };
}

/**
 * Over / Under Strategies:
 * - over1:  digits 0 & 1 both < 10% -> DIGITOVER barrier 1, entry on tick 0 or 1
 * - under8: digits 8 & 9 both < 10% -> DIGITUNDER barrier 8, entry on tick 8 or 9
 * - over2:  digits 0, 1 & 2 all < 10% -> DIGITOVER barrier 2, entry on tick 1, 2, or 3
 */
export function evaluateOverUnderStrategy(
  analysis: DigitAnalysis,
  mode: OverUnderMode
): OverUnderEval {
  const config: Record<
    OverUnderMode,
    {
      label: string;
      contractType: 'DIGITOVER' | 'DIGITUNDER';
      barrier: string;
      watchedDigits: number[];
      entryDigits: number[];
    }
  > = {
    over1: {
      label: 'Over 1',
      contractType: 'DIGITOVER',
      barrier: '1',
      watchedDigits: [0, 1],
      entryDigits: [0, 1],
    },
    under8: {
      label: 'Under 8',
      contractType: 'DIGITUNDER',
      barrier: '8',
      watchedDigits: [8, 9],
      entryDigits: [8, 9],
    },
    over2: {
      label: 'Over 2',
      contractType: 'DIGITOVER',
      barrier: '2',
      watchedDigits: [0, 1, 2],
      entryDigits: [1, 2, 3],
    },
  };

  const c = config[mode];
  const watchedPcts = c.watchedDigits.map((digit) => {
    const pct = analysis.stats[digit]?.pct ?? 0;
    return { digit, pct, belowTen: pct < 10 };
  });

  const allBelowTen = watchedPcts.every((item) => item.belowTen);
  const isValid = analysis.totalTicks >= 20 && allBelowTen;

  const failing = watchedPcts.filter((x) => !x.belowTen);
  let reason = '';
  if (analysis.totalTicks < 20) {
    reason = `Collecting ticks (${analysis.totalTicks}/20 minimum).`;
  } else if (isValid) {
    reason = `Digits ${c.watchedDigits.join(', ')} are all < 10%. Entry triggers when tick cursor touches ${c.entryDigits.join(', ')}.`;
  } else {
    reason = `Waiting: ${failing.map((f) => `Digit ${f.digit} (${f.pct.toFixed(1)}%)`).join(', ')} at or above 10%.`;
  }

  return {
    mode,
    label: c.label,
    contractType: c.contractType,
    barrier: c.barrier,
    isValid,
    watchedDigits: c.watchedDigits,
    entryDigits: c.entryDigits,
    watchedPcts,
    reason,
  };
}

export interface OverUnderMarketScan {
  symbol: string;
  name: string;
  shortName: string;
  lastDigit: number | null;
  tickCount: number;
  eval: OverUnderEval;
  avgWatchedPct: number;
  entryHitNow: boolean;
}

/**
 * Scans all Deriv markets for a specific Over/Under mode and ranks qualifying
 * markets first by lowest average watched-digit percentage (and active entry hit).
 */
export function scanOverUnderMarkets(
  markets: Record<string, MarketTickState>,
  mode: OverUnderMode,
  tickWindow: number
): OverUnderMarketScan[] {
  const rows: OverUnderMarketScan[] = DERIV_MARKETS.map((m) => {
    const st = markets[m.symbol];
    const analysis = computeDigitAnalysis(st?.digits ?? [], tickWindow);
    const ev = evaluateOverUnderStrategy(analysis, mode);
    const avgWatchedPct =
      ev.watchedPcts.length > 0
        ? Number(
            (
              ev.watchedPcts.reduce((sum, w) => sum + w.pct, 0) / ev.watchedPcts.length
            ).toFixed(1)
          )
        : 100;
    const lastDigit = st?.lastDigit ?? null;
    const entryHitNow = ev.isValid && lastDigit !== null && ev.entryDigits.includes(lastDigit);

    return {
      symbol: m.symbol,
      name: m.name,
      shortName: m.shortName,
      lastDigit,
      tickCount: st?.digits.length ?? 0,
      eval: ev,
      avgWatchedPct,
      entryHitNow,
    };
  });

  return rows.sort((a, b) => {
    if (a.eval.isValid !== b.eval.isValid) return a.eval.isValid ? -1 : 1;
    if (a.entryHitNow !== b.entryHitNow) return a.entryHitNow ? -1 : 1;
    return a.avgWatchedPct - b.avgWatchedPct;
  });
}

/**
 * Cross-market AI Signals scanner across all configured strategies.
 * Strength values are derived strictly from live digit distribution margins.
 */
export function scanAllMarketSignals(
  markets: Record<string, MarketTickState>,
  tickWindow: number
): MarketSignal[] {
  const signals: MarketSignal[] = [];

  for (const m of DERIV_MARKETS) {
    const state = markets[m.symbol];
    if (!state || state.digits.length < 20) continue;

    const analysis = computeDigitAnalysis(state.digits, tickWindow);
    const lastDigit = state.lastDigit;

    // 1. Even Dominance
    const evenEval = evaluateEvenOddStrategy(analysis, 'even');
    if (evenEval.isValid) {
      const greenPct = analysis.stats[analysis.mostDigit].pct;
      const bluePct = analysis.stats[analysis.secondMostDigit].pct;
      const strength = Math.min(99, Math.round(50 + (greenPct - 10) * 3 + (bluePct - 10) * 2 + (analysis.evenPct - 50)));
      signals.push({
        id: `${m.symbol}-even`,
        symbol: m.symbol,
        marketName: m.name,
        shortName: m.shortName,
        strategyKey: 'even',
        strategyLabel: 'Even Dominance',
        targetTab: 'even-odd',
        contractSummary: 'DIGITEVEN',
        entryDigits: [evenEval.entryDigit],
        lastDigit,
        entryNow: lastDigit === evenEval.entryDigit,
        strength: Math.max(55, strength),
        summary: `Green #${evenEval.greenDigit} (${greenPct}%) & Blue #${evenEval.blueDigit} (${bluePct}%) · Entry Yellow #${evenEval.entryDigit}`,
        evenPct: analysis.evenPct,
        oddPct: analysis.oddPct,
        greenDigit: analysis.mostDigit,
        blueDigit: analysis.secondMostDigit,
        yellowDigit: analysis.weakDigit,
        redDigit: analysis.leastDigit,
      });
    }

    // 2. Odd Dominance
    const oddEval = evaluateEvenOddStrategy(analysis, 'odd');
    if (oddEval.isValid) {
      const greenPct = analysis.stats[analysis.mostDigit].pct;
      const bluePct = analysis.stats[analysis.secondMostDigit].pct;
      const strength = Math.min(99, Math.round(50 + (greenPct - 10) * 3 + (bluePct - 10) * 2 + (analysis.oddPct - 50)));
      signals.push({
        id: `${m.symbol}-odd`,
        symbol: m.symbol,
        marketName: m.name,
        shortName: m.shortName,
        strategyKey: 'odd',
        strategyLabel: 'Odd Dominance',
        targetTab: 'even-odd',
        contractSummary: 'DIGITODD',
        entryDigits: [oddEval.entryDigit],
        lastDigit,
        entryNow: lastDigit === oddEval.entryDigit,
        strength: Math.max(55, strength),
        summary: `Green #${oddEval.greenDigit} (${greenPct}%) & Blue #${oddEval.blueDigit} (${bluePct}%) · Entry Yellow #${oddEval.entryDigit}`,
        evenPct: analysis.evenPct,
        oddPct: analysis.oddPct,
        greenDigit: analysis.mostDigit,
        blueDigit: analysis.secondMostDigit,
        yellowDigit: analysis.weakDigit,
        redDigit: analysis.leastDigit,
      });
    }

    // 2b. Evn Switch (2 consecutive ODD -> BUY EVEN, 2 consecutive EVEN -> BUY ODD)
    const switchEval = evaluateEvnSwitchPattern(state.digits, 50, 'instant-switch');
    if (switchEval.signal) {
      const targetProb =
        switchEval.signal === 'even' ? switchEval.combinedEvenPct : switchEval.combinedOddPct;
      const streakTxt = switchEval.isTwoOdd
        ? `2 ODD (#${switchEval.prevDigit}, #${switchEval.currDigit})`
        : `2 EVEN (#${switchEval.prevDigit}, #${switchEval.currDigit})`;
      signals.push({
        id: `${m.symbol}-evn-switch`,
        symbol: m.symbol,
        marketName: m.name,
        shortName: m.shortName,
        strategyKey: 'evn-switch',
        strategyLabel: 'Evn Switch',
        targetTab: 'even-odd',
        contractSummary: switchEval.signal === 'even' ? 'DIGITEVEN' : 'DIGITODD',
        entryDigits: lastDigit !== null ? [lastDigit] : [],
        lastDigit,
        entryNow: true,
        strength: Math.min(99, Math.max(62, Math.round(targetProb + 15))),
        summary: `${streakTxt} → BUY ${switchEval.signal.toUpperCase()} (${targetProb.toFixed(1)}% pattern bias)`,
        evenPct: analysis.evenPct,
        oddPct: analysis.oddPct,
        greenDigit: analysis.mostDigit,
        blueDigit: analysis.secondMostDigit,
        yellowDigit: analysis.weakDigit,
        redDigit: analysis.leastDigit,
      });
    }

    // 3. Auto Trader 5-Step Sequence
    const autoEval = evaluateAutoTraderMarket(analysis);
    if (autoEval.isValid) {
      const lowEdge = (10 - analysis.stats[0].pct) + (10 - analysis.stats[1].pct) + (10 - analysis.stats[8].pct) + (10 - analysis.stats[9].pct);
      const strength = Math.min(99, Math.max(55, Math.round(68 + lowEdge * 2.5)));
      signals.push({
        id: `${m.symbol}-auto`,
        symbol: m.symbol,
        marketName: m.name,
        shortName: m.shortName,
        strategyKey: 'auto-trader',
        strategyLabel: 'Auto Trader 5-Step',
        targetTab: 'auto-trader',
        contractSummary: 'D9 → U9 → U8 → D0 → O1',
        entryDigits: [],
        lastDigit,
        entryNow: true,
        strength,
        summary: `Green #${autoEval.greenDigit} (not 0/1) & Blue #${autoEval.blueDigit} (not 8/9)`,
        evenPct: analysis.evenPct,
        oddPct: analysis.oddPct,
        greenDigit: analysis.mostDigit,
        blueDigit: analysis.secondMostDigit,
        yellowDigit: analysis.weakDigit,
        redDigit: analysis.leastDigit,
      });
    }

    // 4. Over 1, Under 8, Over 2
    const ouModes: OverUnderMode[] = ['over1', 'under8', 'over2'];
    for (const mode of ouModes) {
      const ouEval = evaluateOverUnderStrategy(analysis, mode);
      if (ouEval.isValid) {
        const avgPct =
          ouEval.watchedPcts.reduce((sum, x) => sum + x.pct, 0) / ouEval.watchedPcts.length;
        const strength = Math.min(99, Math.max(60, Math.round(65 + (10 - avgPct) * 6)));
        signals.push({
          id: `${m.symbol}-${mode}`,
          symbol: m.symbol,
          marketName: m.name,
          shortName: m.shortName,
          strategyKey: mode,
          strategyLabel: ouEval.label,
          targetTab: 'over-under',
          contractSummary: `${ouEval.contractType} ${ouEval.barrier}`,
          entryDigits: ouEval.entryDigits,
          lastDigit,
          entryNow: lastDigit !== null && ouEval.entryDigits.includes(lastDigit),
          strength,
          summary: ouEval.watchedPcts.map((w) => `#${w.digit}: ${w.pct}%`).join(' · '),
          evenPct: analysis.evenPct,
          oddPct: analysis.oddPct,
          greenDigit: analysis.mostDigit,
          blueDigit: analysis.secondMostDigit,
          yellowDigit: analysis.weakDigit,
          redDigit: analysis.leastDigit,
        });
      }
    }
  }

  return signals.sort((a, b) => {
    if (a.entryNow !== b.entryNow) return a.entryNow ? -1 : 1;
    return b.strength - a.strength;
  });
}

export type EvnSwitchFilterMode = 'pattern-switch' | 'pure-pattern' | 'instant-switch';

export interface ParityPatternStat {
  pattern: string;
  length: number;
  seen: number;
  nextEven: number;
  nextOdd: number;
  evenPct: number;
  oddPct: number;
  bias: 'even' | 'odd' | 'neutral';
  hitPct: number;
  isLiveMatch: boolean;
}

export interface EvnSwitchPatternEval {
  ticksAnalyzed: number;
  totalRegistered: number;
  prevDigit: number | null;
  currDigit: number | null;
  isTwoOdd: boolean;
  isTwoEven: boolean;
  recentParity: Array<{ digit: number; label: 'E' | 'O' }>;
  liveMatches: ParityPatternStat[];
  primaryMatch: ParityPatternStat | null;
  topPatterns: ParityPatternStat[];
  ooEvenPct: number | null;
  ooSeen: number;
  eeOddPct: number | null;
  eeSeen: number;
  combinedEvenPct: number;
  combinedOddPct: number;
  predictedSide: 'even' | 'odd' | null;
  confidence: number;
  /** Final executable signal after applying filterMode + minConfidence */
  signal: 'even' | 'odd' | null;
  /** True when 2-in-a-row appeared but pattern memory blocked the trade as low-confidence */
  blockedByPattern: boolean;
  reason: string;
}

const MIN_SAMPLES_BY_LEN: Record<number, number> = {
  2: 10,
  3: 6,
  4: 4,
  5: 3,
};

const WEIGHT_BY_LEN: Record<number, number> = {
  2: 1.0,
  3: 1.6,
  4: 2.3,
  5: 3.1,
};

export function formatParityPattern(pattern: string): string {
  return pattern.split('').join('-');
}

/**
 * Registers every historical Even ('E') / Odd ('O') sequence (lengths 2..5)
 * from the live tick buffer, tracks how often each sequence was followed by
 * EVEN vs ODD, matches the current trailing sequence in <0.1ms, and decides
 * whether the Auto Trader should open a trade.
 */
export function evaluateEvnSwitchPattern(
  digits: number[],
  minConfidence = 54,
  filterMode: EvnSwitchFilterMode = 'pattern-switch'
): EvnSwitchPatternEval {
  const n = digits.length;
  const prevDigit = n >= 2 ? digits[n - 2] : null;
  const currDigit = n >= 1 ? digits[n - 1] : null;
  const isTwoOdd = prevDigit !== null && currDigit !== null && prevDigit % 2 === 1 && currDigit % 2 === 1;
  const isTwoEven = prevDigit !== null && currDigit !== null && prevDigit % 2 === 0 && currDigit % 2 === 0;

  const recentParity = digits.slice(-18).map((d) => ({
    digit: d,
    label: (d % 2 === 0 ? 'E' : 'O') as 'E' | 'O',
  }));

  if (n < 2) {
    return {
      ticksAnalyzed: n,
      totalRegistered: 0,
      prevDigit,
      currDigit,
      isTwoOdd: false,
      isTwoEven: false,
      recentParity,
      liveMatches: [],
      primaryMatch: null,
      topPatterns: [],
      ooEvenPct: null,
      ooSeen: 0,
      eeOddPct: null,
      eeSeen: 0,
      combinedEvenPct: 50,
      combinedOddPct: 50,
      predictedSide: null,
      confidence: 50,
      signal: null,
      blockedByPattern: false,
      reason: 'Waiting for live ticks to start registering patterns...',
    };
  }

  // Convert full tick buffer to parity string ('E' / 'O')
  const chars = new Array<string>(n);
  for (let i = 0; i < n; i++) {
    chars[i] = digits[i] % 2 === 0 ? 'E' : 'O';
  }
  const parityStr = chars.join('');

  // Register observed next-tick transitions for sequence lengths 2..5
  const counts = new Map<string, { nextEven: number; nextOdd: number; length: number }>();
  for (let len = 2; len <= 5; len++) {
    if (n <= len) continue;
    const limit = n - len;
    for (let i = 0; i < limit; i++) {
      const key = parityStr.slice(i, i + len);
      const nextIsEven = digits[i + len] % 2 === 0;
      const entry = counts.get(key);
      if (entry) {
        if (nextIsEven) entry.nextEven++;
        else entry.nextOdd++;
      } else {
        counts.set(key, {
          nextEven: nextIsEven ? 1 : 0,
          nextOdd: nextIsEven ? 0 : 1,
          length: len,
        });
      }
    }
  }

  const liveTails = new Set<string>();
  for (let len = 2; len <= 5; len++) {
    if (n >= len) liveTails.add(parityStr.slice(n - len));
  }

  const toStat = (
    pattern: string,
    val: { nextEven: number; nextOdd: number; length: number }
  ): ParityPatternStat => {
    const seen = val.nextEven + val.nextOdd;
    const evenPct = seen > 0 ? Number(((val.nextEven / seen) * 100).toFixed(1)) : 50;
    const oddPct = seen > 0 ? Number(((val.nextOdd / seen) * 100).toFixed(1)) : 50;
    const bias: 'even' | 'odd' | 'neutral' =
      evenPct > oddPct ? 'even' : oddPct > evenPct ? 'odd' : 'neutral';
    return {
      pattern,
      length: val.length,
      seen,
      nextEven: val.nextEven,
      nextOdd: val.nextOdd,
      evenPct,
      oddPct,
      bias,
      hitPct: Math.max(evenPct, oddPct),
      isLiveMatch: liveTails.has(pattern),
    };
  };

  // Evaluate current trailing pattern matches (from longest/most specific 5-tick down to 2-tick)
  const liveMatches: ParityPatternStat[] = [];
  let weightedEven = 0;
  let weightedOdd = 0;
  let totalWeight = 0;

  for (let len = 5; len >= 2; len--) {
    if (n < len) continue;
    const tail = parityStr.slice(n - len);
    const entry = counts.get(tail);
    if (!entry) continue;
    const stat = toStat(tail, entry);
    liveMatches.push(stat);

    const minReq = MIN_SAMPLES_BY_LEN[len];
    if (stat.seen >= minReq) {
      const sampleScale = Math.min(1, stat.seen / (minReq * 2));
      const w = WEIGHT_BY_LEN[len] * sampleScale;
      weightedEven += stat.evenPct * w;
      weightedOdd += stat.oddPct * w;
      totalWeight += w;
    }
  }

  const combinedEvenPct =
    totalWeight > 0 ? Number((weightedEven / totalWeight).toFixed(1)) : 50;
  const combinedOddPct =
    totalWeight > 0 ? Number((100 - combinedEvenPct).toFixed(1)) : 50;

  const predictedSide: 'even' | 'odd' | null =
    totalWeight === 0
      ? null
      : combinedEvenPct > combinedOddPct
      ? 'even'
      : combinedOddPct > combinedEvenPct
      ? 'odd'
      : null;

  const confidence = Math.max(combinedEvenPct, combinedOddPct);

  const qualifiedLive = liveMatches.filter((m) => m.seen >= MIN_SAMPLES_BY_LEN[m.length]);
  const primaryMatch =
    qualifiedLive.find((m) => m.length >= 3) ||
    qualifiedLive[0] ||
    liveMatches[0] ||
    null;

  // Core OO / EE switch reversion stats
  const ooEntry = counts.get('OO');
  const ooSeen = ooEntry ? ooEntry.nextEven + ooEntry.nextOdd : 0;
  const ooEvenPct =
    ooEntry && ooSeen > 0 ? Number(((ooEntry.nextEven / ooSeen) * 100).toFixed(1)) : null;

  const eeEntry = counts.get('EE');
  const eeSeen = eeEntry ? eeEntry.nextEven + eeEntry.nextOdd : 0;
  const eeOddPct =
    eeEntry && eeSeen > 0 ? Number(((eeEntry.nextOdd / eeSeen) * 100).toFixed(1)) : null;

  // Top recurring registered patterns (lengths 3..5 with sufficient samples)
  const topPatterns: ParityPatternStat[] = [];
  counts.forEach((val, key) => {
    if (val.length >= 3 && val.nextEven + val.nextOdd >= MIN_SAMPLES_BY_LEN[val.length]) {
      topPatterns.push(toStat(key, val));
    }
  });
  topPatterns.sort((a, b) => {
    if (b.hitPct !== a.hitPct) return b.hitPct - a.hitPct;
    return b.seen - a.seen;
  });

  // Final entry decision based on selected filterMode
  let signal: 'even' | 'odd' | null = null;
  let blockedByPattern = false;
  let reason = '';

  if (filterMode === 'instant-switch') {
    if (isTwoOdd) {
      signal = 'even';
      reason = `2 ODD (#${prevDigit}, #${currDigit}) → BUY EVEN immediately (pattern: ${combinedEvenPct.toFixed(1)}% E).`;
    } else if (isTwoEven) {
      signal = 'odd';
      reason = `2 EVEN (#${prevDigit}, #${currDigit}) → BUY ODD immediately (pattern: ${combinedOddPct.toFixed(1)}% O).`;
    } else {
      reason = `Mixed parity (#${prevDigit} → #${currDigit}). Waiting for 2 ODD or 2 EVEN.`;
    }
  } else if (n < 30 || totalWeight === 0) {
    reason = `Learning market patterns (${n}/30 ticks minimum, ${counts.size} sequences registered)...`;
  } else if (filterMode === 'pattern-switch') {
    if (!isTwoOdd && !isTwoEven) {
      const matchHint = primaryMatch
        ? ` Active pattern ${formatParityPattern(primaryMatch.pattern)} (${primaryMatch.seen}×).`
        : '';
      reason = `Mixed parity (#${prevDigit} → #${currDigit}). Waiting for 2 ODD or 2 EVEN.${matchHint}`;
    } else {
      const targetSide: 'even' | 'odd' = isTwoOdd ? 'even' : 'odd';
      const targetPct = targetSide === 'even' ? combinedEvenPct : combinedOddPct;
      const streakTxt = isTwoOdd ? `2 ODD (#${prevDigit}, #${currDigit})` : `2 EVEN (#${prevDigit}, #${currDigit})`;
      const patTxt = primaryMatch
        ? `${formatParityPattern(primaryMatch.pattern)} (${primaryMatch.seen}×)`
        : 'live tail';

      if (targetPct >= minConfidence) {
        signal = targetSide;
        reason = `${streakTxt} + Pattern ${patTxt} confirms ${targetSide.toUpperCase()} at ${targetPct.toFixed(1)}% (≥ ${minConfidence}%).`;
      } else {
        blockedByPattern = true;
        reason = `${streakTxt} skipped — pattern ${patTxt} gives ${targetSide.toUpperCase()} only ${targetPct.toFixed(1)}% (needs ≥ ${minConfidence}%).`;
      }
    }
  } else {
    // pure-pattern mode: trade any matched 3-5 tick pattern meeting minConfidence
    const deepMatch = qualifiedLive.find((m) => m.length >= 3);
    if (deepMatch && predictedSide && confidence >= minConfidence) {
      signal = predictedSide;
      reason = `Registered pattern ${formatParityPattern(deepMatch.pattern)} (${deepMatch.seen}×) predicts ${predictedSide.toUpperCase()} at ${confidence.toFixed(1)}% (≥ ${minConfidence}%).`;
    } else if (deepMatch) {
      reason = `Pattern ${formatParityPattern(deepMatch.pattern)} (${deepMatch.seen}×) at ${confidence.toFixed(1)}% — waiting for ≥ ${minConfidence}% match.`;
    } else {
      reason = `Tracking ${counts.size} patterns across ${n} ticks. Waiting for a recurring 3–5 tick match.`;
    }
  }

  return {
    ticksAnalyzed: n,
    totalRegistered: counts.size,
    prevDigit,
    currDigit,
    isTwoOdd,
    isTwoEven,
    recentParity,
    liveMatches,
    primaryMatch,
    topPatterns: topPatterns.slice(0, 6),
    ooEvenPct,
    ooSeen,
    eeOddPct,
    eeSeen,
    combinedEvenPct,
    combinedOddPct,
    predictedSide,
    confidence,
    signal,
    blockedByPattern,
    reason,
  };
}


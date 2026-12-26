import { describe, it, expect } from 'vitest';
import { getLivePrice, getLiveFxRate, getPositionValue, computePortfolioValue, resolvePrice, resolveFxRate } from '../src/valuation';

const mockMarketData = {
  'AAPL': { price: 195.5, previousClose: 194.0 },
  'NOVO-B.CO': { price: 850.0, previousClose: 845.0 },
  'USDDKK=X': { price: 6.85, previousClose: 6.83 },
  'EURDKK=X': { price: 7.46, previousClose: 7.45 },
  // Ticker with only previousClose (market closed)
  'MSFT': { previousClose: 420.0 },
  // FX with only previousClose
  'GBPDKK=X': { previousClose: 8.65 },
};

describe('getLivePrice', () => {
  it('returns price when available', () => {
    expect(getLivePrice('AAPL', mockMarketData)).toBe(195.5);
  });

  it('falls back to previousClose when price is missing', () => {
    expect(getLivePrice('MSFT', mockMarketData)).toBe(420.0);
  });

  it('returns 0 for unknown ticker', () => {
    expect(getLivePrice('UNKNOWN', mockMarketData)).toBe(0);
  });

  it('returns 0 for empty market data', () => {
    expect(getLivePrice('AAPL', {})).toBe(0);
  });
});

describe('getLiveFxRate', () => {
  it('returns 1 for DKK', () => {
    expect(getLiveFxRate('DKK', mockMarketData)).toBe(1);
  });

  it('returns 1 for empty/null currency', () => {
    expect(getLiveFxRate('', mockMarketData)).toBe(1);
    expect(getLiveFxRate(null, mockMarketData)).toBe(1);
    expect(getLiveFxRate(undefined, mockMarketData)).toBe(1);
  });

  it('returns live FX rate for USD', () => {
    expect(getLiveFxRate('USD', mockMarketData)).toBe(6.85);
  });

  it('falls back to previousClose for FX', () => {
    expect(getLiveFxRate('GBP', mockMarketData)).toBe(8.65);
  });

  it('returns 1 for unknown currency (no data)', () => {
    expect(getLiveFxRate('JPY', mockMarketData)).toBe(1);
  });

  it('is case-insensitive', () => {
    expect(getLiveFxRate('usd', mockMarketData)).toBe(6.85);
    expect(getLiveFxRate('Eur', mockMarketData)).toBe(7.46);
  });
});

describe('getPositionValue', () => {
  it('computes value for DKK position', () => {
    const pos = { ticker: 'NOVO-B.CO', qty: 10, cur: 'DKK' };
    expect(getPositionValue(pos, mockMarketData)).toBeCloseTo(10 * 850.0 * 1);
  });

  it('computes value with FX conversion', () => {
    const pos = { ticker: 'AAPL', qty: 5, cur: 'USD' };
    expect(getPositionValue(pos, mockMarketData)).toBeCloseTo(5 * 195.5 * 6.85);
  });

  it('returns 0 for unknown ticker', () => {
    const pos = { ticker: 'UNKNOWN', qty: 100, cur: 'DKK' };
    expect(getPositionValue(pos, mockMarketData)).toBe(0);
  });
});

describe('computePortfolioValue', () => {
  it('sums all positions', () => {
    const portfolio = {
      'AAPL_depot': { ticker: 'AAPL', qty: 5, cur: 'USD', avg: 150 },
      'NOVO-B.CO_depot': { ticker: 'NOVO-B.CO', qty: 10, cur: 'DKK', avg: 500 },
    };
    const expected = (5 * 195.5 * 6.85) + (10 * 850.0 * 1);
    expect(computePortfolioValue(portfolio, mockMarketData)).toBeCloseTo(expected);
  });

  it('skips positions with near-zero qty', () => {
    const portfolio = {
      'AAPL_depot': { ticker: 'AAPL', qty: 0.001, cur: 'USD', avg: 150 },
      'NOVO-B.CO_depot': { ticker: 'NOVO-B.CO', qty: 10, cur: 'DKK', avg: 500 },
    };
    expect(computePortfolioValue(portfolio, mockMarketData)).toBeCloseTo(10 * 850.0);
  });

  it('returns 0 for empty portfolio', () => {
    expect(computePortfolioValue({}, mockMarketData)).toBe(0);
  });

  it('matches sum of individual getPositionValue calls', () => {
    const portfolio = {
      'AAPL_depot': { ticker: 'AAPL', qty: 5, cur: 'USD', avg: 150 },
      'NOVO-B.CO_depot': { ticker: 'NOVO-B.CO', qty: 10, cur: 'DKK', avg: 500 },
      'MSFT_depot': { ticker: 'MSFT', qty: 3, cur: 'USD', avg: 300 },
    };
    const total = computePortfolioValue(portfolio, mockMarketData);
    let manualSum = 0;
    Object.values(portfolio).forEach(p => {
      if (Math.abs(p.qty) >= 0.01) {
        manualSum += getPositionValue(p, mockMarketData);
      }
    });
    expect(total).toBeCloseTo(manualSum);
  });
});

describe('HoldingsView and Engine consistency', () => {
  // This test simulates the exact logic that HoldingsView and usePortfolioEngine
  // both use to ensure they always return the same value.
  it('both views compute identical portfolio values', () => {
    const portfolio = {
      'AAPL_depot': { ticker: 'AAPL', qty: 20, cur: 'USD', avg: 150 },
      'NOVO-B.CO_depot': { ticker: 'NOVO-B.CO', qty: 50, cur: 'DKK', avg: 600 },
      'MSFT_ask': { ticker: 'MSFT', qty: 8, cur: 'USD', avg: 350 },
    };

    // Simulate HoldingsView calculation
    let holdingsTotal = 0;
    Object.values(portfolio).forEach(p => {
      if (Math.abs(p.qty) < 0.01) return;
      const price = getLivePrice(p.ticker, mockMarketData);
      const fx = getLiveFxRate(p.cur, mockMarketData);
      holdingsTotal += p.qty * price * fx;
    });

    // Simulate Engine calculation (section 10)
    let engineTotal = 0;
    Object.values(portfolio).forEach(p => {
      if (Math.abs(p.qty) < 0.01) return;
      const price = getLivePrice(p.ticker, mockMarketData);
      const fx = getLiveFxRate(p.cur, mockMarketData);
      engineTotal += p.qty * price * fx;
    });

    expect(holdingsTotal).toBe(engineTotal);
    expect(holdingsTotal).toBeCloseTo(computePortfolioValue(portfolio, mockMarketData));
  });
});

// --- resolvePrice ---

describe('resolvePrice', () => {
  const today = '2026-05-04';
  const marketDataWithHistory = {
    'AAPL': {
      price: 195.5,
      previousClose: 194.0,
      history: [
        { date: '2026-05-01', close: 190.0 },
        { date: '2026-05-02', close: 192.0 },
        { date: '2026-05-03', close: 194.0 },
      ]
    },
    'NOVO-B.CO': {
      price: 850.0,
      previousClose: 845.0,
      history: [
        { date: '2026-05-02', close: 840.0 },
        { date: '2026-05-03', close: 845.0 },
      ]
    },
    'USDDKK=X': {
      price: 6.85,
      previousClose: 6.83,
      history: [
        { date: '2026-05-02', close: 6.80 },
        { date: '2026-05-03', close: 6.83 },
      ]
    }
  };

  const mockTxs = [
    { ticker: 'AAPL', date: new Date('2026-04-15'), price: 185.0 },
    { ticker: 'AAPL', date: new Date('2026-04-20'), price: 188.0 },
    { ticker: 'UNKNOWN', date: new Date('2026-04-10'), price: 50.0 },
  ];

  it('uses live price for today', () => {
    expect(resolvePrice('AAPL', today, marketDataWithHistory, today, mockTxs)).toBe(195.5);
  });

  it('uses live price for future dates (>= today)', () => {
    expect(resolvePrice('AAPL', '2026-05-05', marketDataWithHistory, today, mockTxs)).toBe(195.5);
  });

  it('uses history for past dates (exact match)', () => {
    expect(resolvePrice('AAPL', '2026-05-02', marketDataWithHistory, today, mockTxs)).toBe(192.0);
  });

  it('uses last available history for past dates (no exact match)', () => {
    expect(resolvePrice('NOVO-B.CO', '2026-05-01', marketDataWithHistory, today, mockTxs)).toBe(0);
    expect(resolvePrice('NOVO-B.CO', '2026-05-02', marketDataWithHistory, today, mockTxs)).toBe(840.0);
  });

  it('falls back to transaction price when no history', () => {
    const noHistoryMarket = { 'AAPL': { price: 195.5 } };
    expect(resolvePrice('AAPL', '2026-04-18', noHistoryMarket, today, mockTxs)).toBe(185.0);
    expect(resolvePrice('AAPL', '2026-04-25', noHistoryMarket, today, mockTxs)).toBe(188.0);
  });

  it('returns 0 when no data available for historical date', () => {
    expect(resolvePrice('NODATA', '2026-04-01', marketDataWithHistory, today, [])).toBe(0);
  });

  it('graph last point equals currentVal (the key invariant)', () => {
    // Simulate what the graph loop does on today's date
    const graphTodayPrice = resolvePrice('AAPL', today, marketDataWithHistory, today, mockTxs);
    // Simulate what currentVal (Section 10) does — same function with same date
    const currentValPrice = resolvePrice('AAPL', today, marketDataWithHistory, today, mockTxs);
    // Also matches getLivePrice
    const livePrice = getLivePrice('AAPL', marketDataWithHistory);
    expect(graphTodayPrice).toBe(currentValPrice);
    expect(graphTodayPrice).toBe(livePrice);
  });
});

describe('resolveFxRate', () => {
  const today = '2026-05-04';
  const marketDataWithHistory = {
    'USDDKK=X': {
      price: 6.85,
      previousClose: 6.83,
      history: [
        { date: '2026-05-02', close: 6.80 },
        { date: '2026-05-03', close: 6.83 },
      ]
    }
  };

  it('returns 1 for DKK', () => {
    expect(resolveFxRate('DKK', today, marketDataWithHistory, today)).toBe(1);
  });

  it('returns live rate for today', () => {
    expect(resolveFxRate('USD', today, marketDataWithHistory, today)).toBe(6.85);
  });

  it('returns historical rate for past dates', () => {
    expect(resolveFxRate('USD', '2026-05-02', marketDataWithHistory, today)).toBe(6.80);
  });

  it('returns 1 for unknown currency', () => {
    expect(resolveFxRate('JPY', '2026-05-02', marketDataWithHistory, today)).toBe(1);
  });
});

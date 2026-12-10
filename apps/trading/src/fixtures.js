// Generated 15-minute source candles. Timeframe completeness and replay visibility belong to the kit.
function fixture(symbol, name, opening, precision, minMove, seed, volatility) {
  const bars = [];
  let value = opening;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const round = (v) => Number(v.toFixed(precision));
  const start = Date.UTC(2026, 0, 5) / 1000;
  for (let slot = 0; slot < 2800; slot++) {
    const time = start + slot * 900;
    const weekday = new Date(time * 1000).getUTCDay();
    if (
      weekday === 0 ||
      weekday === 6 ||
      slot === 17 ||
      slot === 499 ||
      (slot >= 300 && slot < 308)
    )
      continue;
    const open = value;
    const close = round(
      open +
        volatility * ((random() - 0.49) * 1.6 + Math.sin(slot / 30) * 0.15),
    );
    const high = round(Math.max(open, close) + random() * volatility * 0.65);
    const low = round(Math.min(open, close) - random() * volatility * 0.65);
    bars.push({ time, open, high, low, close });
    value = close;
  }
  return {
    symbol,
    name,
    bars,
    precision,
    minMove,
    sourceId: 'generated-15m-202601-v1:' + symbol,
  };
}
export const instruments = [
  fixture('XAUUSD', 'Gold / US Dollar', 2640, 2, 0.01, 260105, 2.4),
  fixture('EURUSD', 'Euro / US Dollar', 1.08642, 5, 0.00001, 260106, 0.00023),
];

// Independent, synthetic 15-minute prices. Missing slot 25 and the final
// incomplete bucket exercise the consumer's actual chart data boundary.
const start = Date.UTC(2026, 3, 6) / 1000;
function instrument(symbol, initialPrice, precision, phase) {
  const minMove = 10 ** -precision;
  const bars = [];
  for (let i = 0; i < 187; i++) {
    if (i === 25) continue;
    const openTicks =
      Math.round(initialPrice / minMove) +
      Math.round(30 * Math.sin(i / 7 + phase)) +
      i;
    const closeTicks = openTicks + (i % 6) - 2;
    const quote = (ticks) => Number((ticks * minMove).toFixed(precision));
    bars.push({
      time: start + 900 * i,
      open: quote(openTicks),
      close: quote(closeTicks),
      high: quote(Math.max(openTicks, closeTicks) + 3),
      low: quote(Math.min(openTicks, closeTicks) - 2),
    });
  }
  return {
    symbol,
    bars,
    precision,
    minMove,
    sourceId: 'synthetic-metals-april-v1',
  };
}
export const instruments = [
  instrument('COPPER', 4.125, 3, 0),
  instrument('SILVER', 32.45, 2, 1.5),
];

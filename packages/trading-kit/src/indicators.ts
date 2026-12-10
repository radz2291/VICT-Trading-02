/** Editable G3 templates. Keep the initial source bytes stable for run identity. */
export const BUILTIN_INDICATORS = Object.freeze({
	SMA: `// Simple moving average of closes (built-in template — editable draft)
function onBar(bar, api) {
  const period = Math.max(2, Math.round(Number(api.input('period', 20))));
  const closes = api.bars().bars.map(function (b) { return b.close; });
  let m = null;
  if (closes.length >= period) {
    let s = 0;
    for (let i = closes.length - period; i < closes.length; i++) s += closes[i];
    m = s / period;
  }
  api.plot('sma' + period, m);
}`,
	EMA: `// Exponential moving average of closes (built-in template — editable draft)
function onBar(bar, api) {
  const period = Math.max(2, Math.round(Number(api.input('period', 20))));
  const closes = api.bars().bars.map(function (b) { return b.close; });
  const k = 2 / (period + 1);
  let e = null;
  for (let i = 0; i < closes.length; i++) {
    e = e === null ? closes[i] : closes[i] * k + e * (1 - k);
    if (i >= period - 1) api.plot('ema' + period, e);
  }
}`
});

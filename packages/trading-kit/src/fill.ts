import type { FillAssumptions, SimulatedFill } from './types.js';

export interface PositionBook {
	cash: number;
	position: number;
	avgPrice: number;
}

export function executeFill(
	book: PositionBook,
	order: Pick<SimulatedFill, 'side' | 'size' | 'signalBarTime'>,
	barTime: number,
	basePrice: number,
	cost: FillAssumptions
) {
	const { side, size, signalBarTime } = order;
	const sign = side === 'buy' ? 1 : -1;
	const spreadCost = cost.spread / 2;
	const slippageCost = cost.slippage;
	const fillPrice = basePrice + sign * (spreadCost + slippageCost);
	const commission = cost.commission;
	let cash = book.cash - sign * size * fillPrice;
	cash -= commission;
	const position = book.position + sign * size;
	const avgPrice = book.position === 0 || Math.sign(book.position) !== sign
		? fillPrice
		: (book.avgPrice * Math.abs(book.position) + fillPrice * size) / (Math.abs(book.position) + size);
	const fill: Omit<SimulatedFill, 'id' | 'runId'> = {
		side, size, signalBarTime, fillBarTime: barTime, basePrice, fillPrice,
		spreadCost, slippageCost, commission, positionAfter: position, cashAfter: cash,
		simulated: true
	};
	return { book: { cash, position, avgPrice }, fill };
}

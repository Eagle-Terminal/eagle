export type Pin = { pinned?: boolean; pinOrder?: number };

export function comparePins(first: Pin, second: Pin) {
  return Number(Boolean(second.pinned)) - Number(Boolean(first.pinned)) ||
    (first.pinned && second.pinned ? (first.pinOrder ?? 0) - (second.pinOrder ?? 0) : 0);
}

export function togglePin(item: Pin, items: Iterable<Pin>): Pin {
  if (item.pinned) return { pinned: undefined, pinOrder: undefined };
  let order = 0;
  for (const candidate of items) order = Math.max(order, candidate.pinOrder ?? 0);
  return { pinned: true, pinOrder: order + 1 };
}

export function validPinOrder(item: Pin) {
  return item.pinOrder === undefined || item.pinned === true && Number.isSafeInteger(item.pinOrder) && item.pinOrder > 0;
}

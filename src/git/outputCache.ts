// Evict completed entries in access order, keeping the latest result even
// when one file exceeds the budget. Pending reads still have length zero.
export function trimOutputs<T extends { outputLength: number }>(
  cache: Map<string, T>,
  maxChars: number,
): void {
  let total = 0;
  for (const item of cache.values()) total += item.outputLength;
  for (const [id, item] of cache) {
    if (total <= maxChars || total === item.outputLength) break;
    if (!item.outputLength) continue;
    total -= item.outputLength;
    cache.delete(id);
  }
}

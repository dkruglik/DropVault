/** D26: a reservation is allowed while the beneficiary's used quota plus the new quantity stays within the limit. */
export function exceedsLimit(used: number, quantity: number, limit: number): boolean {
  return used + quantity > limit;
}

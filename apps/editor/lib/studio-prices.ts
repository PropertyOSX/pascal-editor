// Sale prices in pence, by catalogue id. These two are placeholders so the basket can be seen
// working; real prices will come from the Cocoon catalogue once it publishes them.
const TEST_PRICES_PENCE: Record<string, number> = {
  'mid-century-lounge-chair': 89900,
  'chinese-tea-table': 32500,
}

export const priceInPence = (assetId: string): number | null => TEST_PRICES_PENCE[assetId] ?? null

// Placeholder prices for fitting a finish, in pence per square metre of surface. Real rates will
// come from the Cocoon catalogue's installation rates.
export const SERVICE_RATES_PENCE_PER_M2 = { walls: 1800, ceiling: 1600, floor: 4500 } as const

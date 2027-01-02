import type { ServiceRates } from './basket'

/**
 * What fitting a finish costs, in pence per square metre, VAT included. Null is "Price on request".
 * Only the owner's real rates belong here; until he gives them nothing is charged or guessed.
 */
export const SERVICE_RATES_PENCE_PER_M2: ServiceRates = { walls: null, ceiling: null, floor: null }

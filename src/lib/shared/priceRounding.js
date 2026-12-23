// The store's price rounding rule, in one place.
//
// Every price is rounded UP to the nearest valid amount: one whose dollars end in 5 or 9 and whose
// cents are .99 (5.99 or 9.99 in the last digit and the .99 after it).
//
//   972.56 -> 975.99    975.00 -> 975.99    975.99 -> 975.99 (already valid, kept)
//   977.88 -> 979.99    979.50 -> 979.99    980.00 -> 985.99
//   986.00 -> 989.99    1000.00 -> 1005.99
//
// Pure (no React, DOM or database) so forms, route handlers, importers and storefront readers
// all use the same function. Works in whole cents so floating point can never push a price that is
// already valid (e.g. 975.99) up to the next step.

const CENTS_EPSILON = 1e-6;

// The last three digits of the price in cents (dollar-units digit + cents) that are valid endings.
const ENDING_FIVE = 599; // x5.99
const ENDING_NINE = 999; // x9.99

// Price in whole cents, rounded up. Values within floating-point noise of a whole cent are
// treated as that cent (so 975.99 * 100 = 97599.00000000001 stays 97599).
function toCentsCeil(value) {
  const scaled = Number(value) * 100;
  const nearest = Math.round(scaled);
  return Math.abs(scaled - nearest) < CENTS_EPSILON ? nearest : Math.ceil(scaled);
}

// Rounds a price up to the next x5.99 / x9.99. A missing, non-numeric or non-positive price
// (a free or unpriced item) is returned as 0 and never given a price. Returns a number with at
// most two decimals; use formatPrice() for the two-decimal string.
export function roundUpToValidPrice(value) {
  const number = Number(value);
  if (value === null || value === undefined || value === "" || !Number.isFinite(number) || number <= 0) return 0;

  const cents = toCentsCeil(number);
  const remainder = cents % 1000;
  const target = remainder <= ENDING_FIVE ? ENDING_FIVE : ENDING_NINE;
  return (cents - remainder + target) / 100;
}

// Same as roundUpToValidPrice() but keeps an absent price absent (for optional prices such as
// compare-at, where null means "no price").
export function roundUpToValidPriceOrNull(value) {
  if (value === null || value === undefined || value === "") return null;
  const rounded = roundUpToValidPrice(value);
  return rounded > 0 ? rounded : null;
}

// True when the price already ends in a valid x5.99 / x9.99.
export function isValidRoundedPrice(value) {
  const number = Number(value);
  if (value === null || value === "" || !Number.isFinite(number) || number <= 0) return false;
  return roundUpToValidPrice(number) === Math.round(number * 100) / 100;
}

// Two decimal places, always ("975.99", "1005.99", "0.00").
export function formatPrice(value) {
  const number = Number(value);
  return (Number.isFinite(number) ? number : 0).toFixed(2);
}

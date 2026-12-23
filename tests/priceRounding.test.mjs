import test from "node:test";
import assert from "node:assert/strict";
import {
  formatPrice,
  isValidRoundedPrice,
  roundUpToValidPrice,
  roundUpToValidPriceOrNull,
} from "@/lib/shared/priceRounding";

test("rounds up to the next x5.99 or x9.99", () => {
  const cases = [
    [972.56, 975.99],
    [971.25, 975.99],
    [975.0, 975.99],
    [976, 979.99],
    [977.88, 979.99],
    [979.5, 979.99],
    [980.0, 985.99],
    [986.0, 989.99],
    [1000.0, 1005.99],
    [0.5, 5.99],
    [9999.01, 9999.99],
    [9999.995, 10005.99],
  ];
  for (const [input, expected] of cases) assert.equal(roundUpToValidPrice(input), expected, String(input));
});

test("prices already ending in 5.99 or 9.99 are kept", () => {
  for (const price of [5.99, 9.99, 975.99, 979.99, 1005.99, 1249.99, 10005.99]) {
    assert.equal(roundUpToValidPrice(price), price, String(price));
    assert.equal(isValidRoundedPrice(price), true, String(price));
  }
  assert.equal(roundUpToValidPrice("975.99"), 975.99);
});

test("never rounds down, and is idempotent", () => {
  for (let cents = 1; cents <= 300000; cents += 7) {
    const price = cents / 100;
    const rounded = roundUpToValidPrice(price);
    assert.ok(rounded >= price, `${price} -> ${rounded}`);
    assert.ok(rounded - price < 10, `${price} -> ${rounded} jumped too far`);
    assert.equal(roundUpToValidPrice(rounded), rounded, `${price} -> ${rounded} not stable`);
    assert.equal(isValidRoundedPrice(rounded), true, String(rounded));
  }
});

test("a price just above a valid amount goes to the next one", () => {
  assert.equal(roundUpToValidPrice(975.995), 979.99);
  assert.equal(roundUpToValidPrice(979.991), 985.99);
  assert.equal(roundUpToValidPrice("1000"), 1005.99);
});

test("empty, free and invalid prices stay 0 / null", () => {
  for (const value of [0, "0", "", null, undefined, "abc", NaN, -5]) assert.equal(roundUpToValidPrice(value), 0, String(value));
  assert.equal(roundUpToValidPriceOrNull(null), null);
  assert.equal(roundUpToValidPriceOrNull(""), null);
  assert.equal(roundUpToValidPriceOrNull(0), null);
  assert.equal(roundUpToValidPriceOrNull("972.56"), 975.99);
});

test("isValidRoundedPrice rejects other endings", () => {
  for (const price of [972.56, 975, 980.99, 985.0, 0, -1]) assert.equal(isValidRoundedPrice(price), false, String(price));
});

test("formatPrice always has two decimals", () => {
  assert.equal(formatPrice(975.99), "975.99");
  assert.equal(formatPrice(1005.99), "1005.99");
  assert.equal(formatPrice(5), "5.00");
  assert.equal(formatPrice("abc"), "0.00");
});

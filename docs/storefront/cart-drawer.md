# Storefront cart drawer

The public storefront cart: **Add To Cart** on the product page, the item count
on the header cart icon, and a drawer that slides in from the right.

There is no cart table. The cart lives in the visitor's browser and two public
endpoints answer the questions the browser can't.

## Where things live

| Piece | Path |
| --- | --- |
| Cart state, `localStorage` persistence, `useCart()` | `src/components/storefront/cart/CartProvider.js` |
| Pure pricing/sanitizing logic (coupon, shipping, totals) | `src/components/storefront/cart/cartHelpers.js` |
| Drawer, line items | `CartDrawer.js`, `CartLine.js` |
| Icon row + the section each icon opens (shared by drawer and cart page) | `CartOptions.js` → `CartNote.js`, `CartShipping.js`, `CartCoupon.js` |
| Totals and the Checkout link, shared | `CartTotals.js`, `CartCheckoutButton.js` |
| Checkout page at `/checkout` | see [checkout.md](checkout.md) |
| Full cart page at `/cart` | `src/app/(site)/cart/page.js`, `CartPage.js` |
| Cart page lines with editable color / size | `CartPageLine.js`, `CartOptionSelect.js`, `useCartProducts.js` |
| Cart page order summary, recommended products | `CartSummary.js`, `CartRecommended.js` |
| Shimmer skeletons | `CartPageSkeleton.js`, `src/app/(site)/cart/loading.js`, `CartDrawerSkeleton.js` |
| Header icon + count badge | `CartButton.js` |
| Server lookups | `src/lib/storefrontCart.js`, `getCouponByCode()` in `src/lib/coupons.js` |
| Public endpoints | `src/app/api/cart/coupon/route.js`, `src/app/api/cart/shipping/route.js`, `src/app/api/cart/variants/route.js` |

`CartProvider` and `CartDrawer` are mounted once in `src/app/(site)/layout.js`.

## Behavior

- **Add To Cart** adds the selected variant (or the plain product) and opens the
  drawer. The same variant merges into one line; a different variant is a new
  line, and so is the same variant with different **engraving** (the engraving is
  part of the line key, `lineKey(productId, variantId, engraving)`; see
  [engraving](../engraving/engraving.md)). An engraved line shows *Engraving: …* and
  *Font: …* under its name, and on `/cart` it has **Edit** and **Remove** for the
  engraving (`CartEngraving.js`, `setEngraving()` in `CartProvider.js`). Quantity is capped at the variant's tracked stock (`maxQuantity`, null
  when stock isn't tracked) and at 99.
- The cart is stored under `localStorage["smb:cart"]` as
  `{ items, note, coupon, shipping }` and syncs between tabs. Stored data is
  rebuilt through `sanitizeCart()` on every read. Removing the last line resets
  the note, code and shipping estimate too.
- Three icons under the item list each reveal one section (one at a time):
  - **Order note** – free text, up to 500 characters, saved with the cart.
  - **Shipping** – pick a country and postal code, then choose a rate.
  - **Coupon** – enter a code from *Vouchers / Coupons*.
- **Removing a line asks first** (`Remove "<name>" from your cart?`, the same
  native confirm the admin uses for deletes) in both the drawer and on `/cart`;
  cancelling leaves the cart untouched.
- Under the totals the drawer has **View Cart** (opens `/cart`) above
  **Checkout**.
- **`/cart`** is the full page: the lines on the left (large image, name, price,
  color and size, quantity, remove), an order summary on the right (a row per
  line, the note / shipping / coupon icons, discount and shipping rows, sales
  tax, total, and the checkout button) and **Recommended Products**
  underneath. The drawer keeps its compact lines.
  - **Color and size are editable on the page.** Each option of a line is a
    select filled from the product's variants (`/api/cart/variants`).
    Changing one keeps the line's other choices and swaps in that variant's
    SKU, price and stock limit (`changeVariant()` in `CartProvider.js`), clamping
    the quantity to the new stock. A value is left out when that exact variant
    doesn't exist, and disabled when it is out of stock ("sold out"). If the new
    variant is already another line in the cart, the two merge into one and
    the page says so. A line whose product is no longer sold, or while the
    options are still loading, shows its current options but can't change them.
  - Recommended products are the store's newest active products, loaded by the
    server page. It passes eight and the page hides the ones already in the cart
    and shows four.
  - "Sales tax" says **Included** when Settings → Currency & Tax has *prices
    include tax*; otherwise **Calculated at checkout**. The cart doesn't
    calculate tax; the checkout page estimates it.
- **Loading states** use the storefront `.shimmer` placeholder, like the product
  listing and detail pages. `/cart` has a `loading.js` (breadcrumb, heading,
  lines, summary, recommended row) for the server render, and `CartPage` shows
  the same body skeleton until the cart has been read from `localStorage`, so
  neither page nor drawer ever says "empty" before it knows (the drawer uses
  `CartDrawerSkeleton` in that window). Line images shimmer until they load
  (`useImageLoaded`, as on product cards), and on the page each line's color /
  size pickers shimmer until `/api/cart/variants` answers.
- Not included on purpose: a "spend X for free shipping" progress bar and a
  "I agree to the Terms & conditions" checkbox.
- **Checkout** (the drawer's button and the cart page's **Proceed to checkout**)
  links to the `/checkout` page and closes the drawer on the way
  ([checkout.md](checkout.md)). Placing an order isn't built yet, and Buy Now is
  still inert.

## Endpoints

All three are `POST`, unauthenticated (storefront visitors), and use the standard
`{ success, data }` / `{ success: false, error }` envelope.

`/api/cart/coupon` – body `{ code, productIds }`. The code is normalized the same
way the admin saves it. Returns the rule only: `{ code, type, value, minPurchase,
eligibleProductIds }`. Rejected (400) when the code is unknown or not yet
started, expired, or past its usage limit, or when a category code matches no
product in the cart. `eligibleProductIds` is `null` for store-wide codes;
category codes include products in sub-categories. The coupon's internal
description and usage counters are never returned.

`/api/cart/shipping` – body `{ country, zip }`, plus `state` and `city` when
the checkout sends them. Country must be one of `src/data/locationData.js`; the
postal code is checked against that country's format. When `state` or `city` is
present the whole location must agree (`validateTypedLocation()`: the state
belongs to the country, the city to the state, the postal code to the city;
names match regardless of case and extra spaces).
Returns the Settings → Shipping values: `{ carrier, flatRate,
freeShippingThreshold, localPickup, processingDays }`. A rejection is a `400`
whose body also names the offending form field: `{ success: false, error,
field }`.

`/api/cart/variants` – body `{ productIds }` (UUIDs, at most 100). Returns
`[{ id, options: [{ name, values }], variants: [{ id, sku, options, price,
compareAtPrice, available, maxQuantity }] }]` for the active products among
them, in the same shape the product page uses (`listStorefrontProductVariants()`
in `src/lib/products.js`). Draft and archived products are left out. Rejected
(400) when none of the ids is a valid product id.

The browser applies those rules to the live cart (`couponEffect()`,
`shippingRates()` in `cartHelpers.js`), so totals update without another request:

- Percentage / fixed discounts apply to the eligible lines; a minimum purchase is
  measured on the eligible subtotal, and the drawer says how much more to spend.
- Free-shipping codes waive the flat rate. The flat rate is also waived when the
  subtotal after discounts reaches the free-shipping threshold. Local pickup is
  always free when enabled.
- A saved code is re-checked against the server whenever the set of products in
  the cart changes and on each page load; it is removed with a message if it has
  expired or run out.

## Not enforced yet

Prices in the cart are the ones shown when the item was added, and `one_per_customer`
/ `usage_count` aren't touched. Checkout must re-price the cart from the database
and record the redemption; nothing in the cart should be trusted as an order total.

// Alt text for product photos, shared by the storefront and the admin.
//   main photo   -> "{product name}, {metal}"   (just the name when the metal is unknown)
//   extra photos -> "{product name}, {view}"    (view defaults to "view 2", "view 3", ...)
// Never starts with "Image of"; always under MAX_ALT_LENGTH characters.

export const MAX_ALT_LENGTH = 125;

const METAL_OPTION = /colou?r|metal/i;

const clean = (value) => String(value ?? "").replace(/\s+/g, " ").trim();

// The metal of a variant's options ({ Metal: "14K White Gold", Size: "7" }), or "".
export function metalFromOptions(options) {
  if (!options || typeof options !== "object") return "";
  const key = Object.keys(options).find((name) => METAL_OPTION.test(name));
  return key ? clean(options[key]) : "";
}

// The metal a product's photos open on: the first value of its color/metal option.
export function defaultMetalFromOptionList(optionList) {
  const option = (optionList || []).find((candidate) => METAL_OPTION.test(candidate?.name || ""));
  return clean(option?.values?.[0]);
}

// `index` 0 is the main photo. `view` overrides the generic label of an extra photo.
export function productImageAlt({ title, metal = "", view = "", index = 0 }) {
  const name = clean(title);
  const suffix = index === 0 ? clean(metal) : clean(view) || `view ${index + 1}`;
  if (!suffix) return name.slice(0, MAX_ALT_LENGTH);
  const room = MAX_ALT_LENGTH - suffix.length - 2;
  // Trim the product name, not the metal or view, when the whole text would be too long.
  const shown = name.length > room ? `${name.slice(0, Math.max(0, room - 1)).trimEnd()}…` : name;
  return shown ? `${shown}, ${suffix}` : suffix;
}

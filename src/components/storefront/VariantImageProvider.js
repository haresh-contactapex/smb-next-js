"use client";

import { createContext, useCallback, useContext, useMemo, useState } from "react";

const NO_GALLERY = [];
const VariantImageContext = createContext({
  variantImage: null,
  variantGallery: NO_GALLERY,
  variantKey: null,
  variantMetal: "",
  setVariant: () => {},
});

// The variant currently selected on the product page: its own photo (or null
// when it has none) and its id. Outside a provider this is a harmless no-op.
export function useVariantImage() {
  return useContext(VariantImageContext);
}

// `gallery` is every photo of the variant (its metal); empty means "keep the product's photos".
const toSelected = (variant) => ({
  id: variant?.id ?? null,
  imageUrl: variant?.imageUrl ?? null,
  metal: variant?.metal ?? "",
  gallery: variant?.gallery?.length ? variant.gallery : NO_GALLERY,
});

const sameGallery = (a, b) => a.length === b.length && a.every((url, i) => url === b[i]);

// Carries the selected variant from the purchase panel (which owns the
// color/size choice) to the gallery. `initialVariant` ({ id, imageUrl }) is the
// default variant, worked out on the server with the same default the panel
// starts on, so the first paint already shows the right photo instead of
// swapping after hydration.
export default function VariantImageProvider({ initialVariant = null, children }) {
  const [selected, setSelected] = useState(() => toSelected(initialVariant));

  const setVariant = useCallback((variant) => {
    const next = toSelected(variant);
    setSelected((current) =>
      current.id === next.id && current.imageUrl === next.imageUrl && current.metal === next.metal && sameGallery(current.gallery, next.gallery)
        ? current
        : next
    );
  }, []);

  const value = useMemo(
    () => ({ variantImage: selected.imageUrl, variantGallery: selected.gallery, variantKey: selected.id, variantMetal: selected.metal, setVariant }),
    [selected, setVariant]
  );
  return <VariantImageContext.Provider value={value}>{children}</VariantImageContext.Provider>;
}

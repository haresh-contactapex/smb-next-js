"use client";

import { useEffect, useRef, useState } from "react";
import Icon from "@/components/admin-panel/Icon";
import MediaSelectModal from "@/components/media/MediaSelectModal";
import { WEIGHT_UNITS } from "@/data/addProductData";
import { useGeneralSettings } from "@/components/providers/GeneralSettingsProvider";
import { getCurrencySymbol } from "@/lib/currency";
import { slugify, sanitizeDecimal, sanitizeInteger, isMissingUpload, regenerateVariants, variantKey } from "./helpers";
import { metalFromOptions, productImageAlt } from "@/lib/shared/imageAlt";

function OptionRow({ option, onNameChange, onRemove, onAddValue, onRemoveValue, onReorderValues }) {
  const [valueInput, setValueInput] = useState("");
  const [dragIndex, setDragIndex] = useState(null);
  const [dropIndex, setDropIndex] = useState(null);
  const draggedRef = useRef(null);

  function handleValueKeyDown(e) {
    if ((e.key === "Enter" || e.key === ",") && valueInput.trim()) {
      e.preventDefault();
      const val = valueInput.trim().replace(/,$/, "");
      if (val && !option.values.includes(val)) onAddValue(val);
      setValueInput("");
    }
  }

  function handleDragStart(vi) {
    draggedRef.current = vi;
    setDragIndex(vi);
  }

  function handleDragOver(e, vi) {
    e.preventDefault();
    if (vi !== dropIndex) setDropIndex(vi);
  }

  function handleDrop(vi) {
    const from = draggedRef.current;
    if (from !== null && from !== vi) onReorderValues(from, vi);
    draggedRef.current = null;
    setDragIndex(null);
    setDropIndex(null);
  }

  function handleDragEnd() {
    draggedRef.current = null;
    setDragIndex(null);
    setDropIndex(null);
  }

  return (
    <div className="border border-slate-200 dark:border-white/10 rounded-xl p-3">
      <div className="flex items-center gap-2 mb-2">
        <input
          type="text"
          value={option.name}
          onChange={(e) => onNameChange(e.target.value)}
          placeholder="Option name (e.g. Color)"
          aria-label="Option name"
          className="flex-1 h-9 px-2.5 rounded-lg bg-slate-100 dark:bg-darksurface2 border border-transparent focus:border-primary-400 dark:focus:border-accent-500 focus:outline-none focus:ring-2 focus:ring-primary-500/10 text-sm font-medium text-slate-800 dark:text-white"
        />
        <button type="button" onClick={onRemove} className="text-slate-400 hover:text-error text-xs font-semibold px-1">
          Remove
        </button>
      </div>
      <div className="flex flex-wrap gap-1.5 rounded-lg bg-slate-100 dark:bg-darksurface2 border border-transparent focus-within:border-primary-400 dark:focus-within:border-accent-500 px-2 py-1.5 min-h-[38px] transition-all">
        {option.values.map((val, vi) => (
          <span
            key={val}
            draggable
            onDragStart={() => handleDragStart(vi)}
            onDragOver={(e) => handleDragOver(e, vi)}
            onDrop={() => handleDrop(vi)}
            onDragEnd={handleDragEnd}
            title="Drag to reorder"
            className={`chip cursor-grab active:cursor-grabbing transition-opacity${
              dragIndex === vi ? " opacity-40" : ""
            }${dropIndex === vi && dragIndex !== vi ? " ring-2 ring-primary-400 dark:ring-accent-500" : ""}`}
          >
            <span>{val}</span>
            <button type="button" onClick={() => onRemoveValue(vi)}>
              &times;
            </button>
          </span>
        ))}
        <input
          type="text"
          value={valueInput}
          onChange={(e) => setValueInput(e.target.value)}
          onKeyDown={handleValueKeyDown}
          placeholder="Add value, press Enter"
          aria-label="Add option value"
          className="flex-1 min-w-[90px] bg-transparent border-none focus:outline-none focus:ring-0 px-1 py-0.5 text-sm text-slate-800 dark:text-white placeholder:text-slate-400"
        />
      </div>
      <p className="text-[11px] text-slate-400 mt-1.5">Drag a value to reorder — variants below follow this order.</p>
    </div>
  );
}

function VariantImageCell({ image, label, alt, onOpenPicker, onRemove }) {
  const missing = isMissingUpload(image);

  return (
    <div className="relative group w-9 h-9 shrink-0">
      <button
        type="button"
        onClick={onOpenPicker}
        aria-haspopup="dialog"
        title={missing ? "Image missing — upload it again" : image ? "Change variant image" : "Add variant image"}
        aria-label={missing ? `${label} image missing, upload again` : `${label} image`}
        className={`w-9 h-9 rounded-lg border border-dashed ${missing ? "border-red-400 bg-red-50 dark:bg-red-500/10" : "border-slate-300 dark:border-white/15 bg-slate-50 dark:bg-darksurface2/60"} overflow-hidden grid place-items-center hover:border-primary-400 dark:hover:border-accent-500/60 transition-colors`}
      >
        {missing ? (
          <Icon name="upload-cloud" className="w-4 h-4 text-error" />
        ) : image ? (
          // eslint-disable-next-line @next/next/no-img-element -- blob: preview or uploaded /uploads URL
          <img
            src={image.url}
            alt={alt || image.name || label}
            className="w-full h-full object-cover"
            onError={(e) => {
              e.currentTarget.style.opacity = 0.15;
            }}
          />
        ) : (
          <Icon name="upload-cloud" className="w-4 h-4 text-slate-400" />
        )}
      </button>
      {image && (
        <button
          type="button"
          aria-label={`Remove ${label} image`}
          onClick={onRemove}
          className={`absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-slate-900/80 text-white text-[10px] leading-none group-hover:opacity-100 focus:opacity-100 transition flex items-center justify-center${missing ? " opacity-100" : " opacity-0"}`}
        >
          &times;
        </button>
      )}
    </div>
  );
}

const variantLabel = (variant) => Object.values(variant.options).join(" / ") || "Default";

// The deleted combinations, each with a button that puts its row back.
function RemovedVariants({ removed, onRestore }) {
  if (!removed.length) return null;

  return (
    <div className="mt-4 rounded-xl border border-slate-200 dark:border-white/10 p-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {removed.length} deleted {removed.length === 1 ? "combination" : "combinations"} — not shown in the store after you save.
        </p>
        <button type="button" onClick={() => onRestore(removed)} className="text-xs font-semibold text-primary-600 dark:text-accent-400 hover:underline">
          Restore all
        </button>
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5 max-h-32 overflow-y-auto custom-scroll">
        {removed.map((v) => (
          <button
            key={variantLabel(v)}
            type="button"
            onClick={() => onRestore([v])}
            aria-label={`Restore ${variantLabel(v)}`}
            title="Restore"
            className="chip hover:ring-2 hover:ring-primary-400 dark:hover:ring-accent-500"
          >
            + {variantLabel(v)}
          </button>
        ))}
      </div>
    </div>
  );
}

export default function VariantsSection({
  title = "",
  productSku = "",
  options,
  variants,
  variantErrors,
  sectionRef,
  onOptionsChange,
  onVariantsChange,
  onVariantImageChange,
  onVariantLibraryImage,
  onVariantImageRemove,
}) {
  const symbol = getCurrencySymbol(useGeneralSettings().currency);
  const [bulkPrice, setBulkPrice] = useState("");
  const [bulkQty, setBulkQty] = useState("");
  const [pickerIndex, setPickerIndex] = useState(null);
  const pickerVariant = pickerIndex === null ? null : variants[pickerIndex];
  // Rows deleted since the page opened, so restoring one brings its price and SKU back.
  const deletedRowsRef = useRef([]);

  const orderedNames = options.filter((o) => o.name && o.values.length).map((o) => o.name);
  const keyOf = (variant) => variantKey(variant.options, orderedNames);
  const presentKeys = new Set(variants.map(keyOf));
  const everyCombination = regenerateVariants(options, variants, productSku);
  const removed = everyCombination.filter((v) => !presentKeys.has(keyOf(v)));

  function deleteVariant(index) {
    const label = variantLabel(variants[index]);
    if (!window.confirm(`Delete the variant "${label}"? It is removed from the store when you save the product.`)) return;
    deletedRowsRef.current = [...deletedRowsRef.current, variants[index]];
    onVariantsChange(variants.filter((_, i) => i !== index));
  }

  function restoreVariants(toRestore) {
    const wanted = new Set(toRestore.map(keyOf));
    const rows = regenerateVariants(options, [...deletedRowsRef.current, ...variants], productSku);
    onVariantsChange(rows.filter((v) => presentKeys.has(keyOf(v)) || wanted.has(keyOf(v))));
  }

  function addOption() {
    onOptionsChange([
      ...options,
      { id: "attr_option" + (options.length + 1), name: "", values: [] },
    ]);
  }

  function updateOptionName(index, name) {
    const next = options.slice();
    next[index] = { ...next[index], name, id: "attr_" + slugify(name || "option") };
    onOptionsChange(next);
  }

  function removeOption(index) {
    const { name, values } = options[index];
    // A row that was only just added has nothing to lose, so it goes without asking.
    if (values.length) {
      // The other options' rows are rebuilt from scratch (see regenerateVariants).
      const others = options.some((o, i) => i !== index && o.name && o.values.length);
      let effect = "";
      if (name) effect = others ? " The variants are rebuilt without it, and their prices and SKUs are cleared." : " All its variants are deleted.";
      if (!window.confirm(`Remove the ${name ? `"${name}" ` : ""}option?${effect}`)) return;
    }
    onOptionsChange(options.filter((_, i) => i !== index));
  }

  function addOptionValue(index, value) {
    const next = options.slice();
    next[index] = { ...next[index], values: [...next[index].values, value] };
    onOptionsChange(next);
  }

  function removeOptionValue(index, valueIndex) {
    const { name, values } = options[index];
    const value = values[valueIndex];
    const count = variants.filter((v) => v.options[name] === value).length;
    const effect = count ? ` ${count === 1 ? "Its variant is" : `Its ${count} variants are`} deleted too.` : "";
    if (!window.confirm(`Remove "${value}"${name ? ` from ${name}` : ""}?${effect}`)) return;
    const next = options.slice();
    next[index] = { ...next[index], values: next[index].values.filter((_, i) => i !== valueIndex) };
    onOptionsChange(next);
  }

  function reorderOptionValues(index, fromIndex, toIndex) {
    const next = options.slice();
    const values = next[index].values.slice();
    const [moved] = values.splice(fromIndex, 1);
    values.splice(toIndex, 0, moved);
    next[index] = { ...next[index], values };
    onOptionsChange(next);
  }

  function updateVariantField(index, field, value) {
    const next = variants.slice();
    next[index] = { ...next[index], [field]: value };
    onVariantsChange(next);
  }

  function applyBulk() {
    const price = bulkPrice.trim();
    const qty = bulkQty.trim();
    onVariantsChange(
      variants.map((v) => ({
        ...v,
        price: price || v.price,
        inventory_quantity: qty || v.inventory_quantity,
      }))
    );
  }

  const hasOptions = options.length > 0;
  const hasVariantErrors = variantErrors?.some((err) => err.price || err.quantity);

  // With two or more options the rows are grouped under the first one's values (e.g. one group
  // per colour), closed to start with so a long list stays short.
  const groupName = orderedNames.length > 1 ? orderedNames[0] : null;
  const [openGroups, setOpenGroups] = useState(() => new Set());
  const groups = [];
  if (groupName) {
    variants.forEach((v, i) => {
      const value = v.options[groupName];
      let group = groups.find((g) => g.value === value);
      if (!group) groups.push((group = { value, rows: [] }));
      group.rows.push([v, i]);
    });
  }

  function toggleGroup(value) {
    setOpenGroups((open) => {
      const next = new Set(open);
      if (!next.delete(value)) next.add(value);
      return next;
    });
  }

  // A save that fails on variant rows opens their groups, so the red fields can be seen.
  useEffect(() => {
    if (!groupName) return;
    const failed = variants
      .filter((_, i) => variantErrors?.[i]?.price || variantErrors?.[i]?.quantity)
      .map((v) => v.options[groupName]);
    if (failed.length) setOpenGroups((open) => new Set([...open, ...failed]));
    // Only a new set of errors should open groups, not later edits or closing them.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [variantErrors]);

  function renderRow(v, i) {
    const label = variantLabel(v);
    const rowError = variantErrors?.[i];
    const cellClass = (invalid) =>
      `variant-input w-full h-8 px-2 rounded-lg border focus:outline-none focus:ring-2 focus:ring-primary-500/10 system-field text-slate-800 dark:text-white${
        invalid
          ? " border-red-400 bg-red-50 dark:bg-red-500/10 focus:border-red-400"
          : " border-transparent bg-slate-100 dark:bg-darksurface2 focus:border-primary-400 dark:focus:border-accent-500"
      }`;
    return (
      <tr key={v.id}>
        <td className="py-2 px-1">
          <VariantImageCell
            image={v.image}
            label={label}
            alt={title?.trim() ? productImageAlt({ title, metal: metalFromOptions(v.options) || label }) : ""}
            onOpenPicker={() => setPickerIndex(i)}
            onRemove={() => onVariantImageRemove(i)}
          />
        </td>
        <td className="py-2 px-1 font-medium text-slate-700 dark:text-slate-200">
          {/* Inside a group the heading already names the first option. */}
          {groupName ? orderedNames.slice(1).map((name) => v.options[name]).join(" / ") : label}
        </td>
        <td className="py-2 px-1">
          <input
            type="text"
            value={v.price}
            onChange={(e) => updateVariantField(i, "price", sanitizeDecimal(e.target.value))}
            placeholder="0.00"
            aria-label={`${label} price`}
            className={cellClass(rowError?.price)}
          />
        </td>
        <td className="py-2 px-1">
          <input
            type="text"
            value={v.compare_at_price}
            onChange={(e) => updateVariantField(i, "compare_at_price", sanitizeDecimal(e.target.value))}
            placeholder="—"
            aria-label={`${label} compare-at price`}
            className={cellClass(false)}
          />
        </td>
        <td className="py-2 px-1">
          <input
            type="text"
            value={v.sku}
            onChange={(e) => updateVariantField(i, "sku", e.target.value)}
            aria-label={`${label} SKU`}
            className={cellClass(false)}
          />
        </td>
        <td className="py-2 px-1">
          <input
            type="text"
            value={v.inventory_quantity}
            onChange={(e) => updateVariantField(i, "inventory_quantity", sanitizeInteger(e.target.value))}
            aria-label={`${label} quantity`}
            className={cellClass(rowError?.quantity)}
          />
        </td>
        <td className="py-2 px-1 text-center">
          <input
            type="checkbox"
            checked={v.inventory_management}
            onChange={(e) => updateVariantField(i, "inventory_management", e.target.checked)}
            className="w-4 h-4 accent-primary-500 dark:accent-accent-500"
          />
        </td>
        <td className="py-2 px-1">
          <div className="flex gap-1">
            <input
              type="text"
              value={v.weight}
              onChange={(e) => updateVariantField(i, "weight", sanitizeDecimal(e.target.value))}
              placeholder="0.0"
              className="variant-input w-16 h-8 px-2 rounded-lg bg-slate-100 dark:bg-darksurface2 border border-transparent focus:border-primary-400 dark:focus:border-accent-500 focus:outline-none focus:ring-2 focus:ring-primary-500/10 system-field text-slate-800 dark:text-white"
            />
            <select
              value={v.weight_unit}
              onChange={(e) => updateVariantField(i, "weight_unit", e.target.value)}
              className="h-8 px-1.5 rounded-lg bg-slate-100 dark:bg-darksurface2 border border-transparent focus:border-primary-400 dark:focus:border-accent-500 focus:outline-none text-xs system-field text-slate-700 dark:text-slate-200"
            >
              {WEIGHT_UNITS.map((unit) => (
                <option key={unit} value={unit}>
                  {unit}
                </option>
              ))}
            </select>
          </div>
        </td>
        <td className="py-2 px-1 text-center">
          <button
            type="button"
            onClick={() => deleteVariant(i)}
            disabled={variants.length === 1}
            aria-label={`Delete ${label}`}
            title={variants.length === 1 ? "At least one variant is needed" : "Delete this variant"}
            className="w-8 h-8 inline-grid place-items-center rounded-lg text-slate-400 hover:text-error hover:bg-red-50 dark:hover:bg-red-500/10 transition-colors disabled:opacity-40 disabled:pointer-events-none"
          >
            <Icon name="trash-2" className="w-4 h-4" />
          </button>
        </td>
      </tr>
    );
  }

  return (
    <section
      ref={sectionRef}
      className="bg-white dark:bg-darksurface border border-slate-200 dark:border-white/5 rounded-2xl shadow-card p-5"
    >
      <h2 className="text-sm font-bold text-slate-800 dark:text-white mb-3">Variants</h2>

      {!hasOptions && (
        <button
          type="button"
          onClick={addOption}
          className="w-full flex items-center justify-center gap-2 h-11 rounded-xl border-2 border-dashed border-slate-200 dark:border-white/10 text-sm font-semibold text-slate-500 dark:text-slate-400 hover:border-primary-400 dark:hover:border-accent-500/50 hover:text-primary-600 dark:hover:text-accent-400 transition-colors"
        >
          <Icon name="plus-circle" className="w-4 h-4" /> Add options like size or color
        </button>
      )}

      {hasOptions && (
        <div>
          <div className="space-y-3 mb-2">
            {options.map((opt, oi) => (
              <OptionRow
                key={oi}
                option={opt}
                onNameChange={(name) => updateOptionName(oi, name)}
                onRemove={() => removeOption(oi)}
                onAddValue={(val) => addOptionValue(oi, val)}
                onRemoveValue={(vi) => removeOptionValue(oi, vi)}
                onReorderValues={(from, to) => reorderOptionValues(oi, from, to)}
              />
            ))}
          </div>
          <button type="button" onClick={addOption} className="text-xs font-semibold text-primary-600 dark:text-accent-400 hover:underline">
            + Add another option
          </button>

          <div className="border-t border-slate-100 dark:border-white/5 mt-5 pt-5">
            <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
              <h3 className="text-sm font-bold text-slate-800 dark:text-white">
                Variants{" "}
                <span className="text-slate-400 font-normal">
                  {variants.length ? `(${variants.length})` : ""}
                </span>
              </h3>
              <div className="flex items-center flex-wrap gap-2 text-xs">
                {groupName && (
                  <>
                    <button
                      type="button"
                      onClick={() => setOpenGroups(new Set(groups.map((g) => g.value)))}
                      className="font-semibold text-primary-600 dark:text-accent-400 hover:underline"
                    >
                      Expand all
                    </button>
                    <button
                      type="button"
                      onClick={() => setOpenGroups(new Set())}
                      className="font-semibold text-primary-600 dark:text-accent-400 hover:underline mr-3"
                    >
                      Collapse all
                    </button>
                  </>
                )}
                <span className="text-slate-400">Apply to all:</span>
                <input
                  type="text"
                  value={bulkPrice}
                  onChange={(e) => setBulkPrice(sanitizeDecimal(e.target.value))}
                  placeholder={`Price (${symbol})`}
                  aria-label="Bulk price"
                  className="w-20 h-8 px-2 rounded-lg bg-slate-100 dark:bg-darksurface2 border border-transparent focus:border-primary-400 dark:focus:border-accent-500 focus:outline-none focus:ring-2 focus:ring-primary-500/10 system-field text-slate-800 dark:text-white"
                />
                <input
                  type="text"
                  value={bulkQty}
                  onChange={(e) => setBulkQty(sanitizeInteger(e.target.value))}
                  placeholder="Qty"
                  aria-label="Bulk quantity"
                  className="w-16 h-8 px-2 rounded-lg bg-slate-100 dark:bg-darksurface2 border border-transparent focus:border-primary-400 dark:focus:border-accent-500 focus:outline-none focus:ring-2 focus:ring-primary-500/10 system-field text-slate-800 dark:text-white"
                />
                <button
                  type="button"
                  onClick={applyBulk}
                  className="px-2.5 h-8 rounded-lg border border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5 transition-colors"
                >
                  Apply
                </button>
              </div>
            </div>
            <div className="overflow-x-auto custom-scroll -mx-1">
              <table className="w-full text-sm min-w-[700px]">
                <thead>
                  <tr className="text-left text-[11px] uppercase tracking-wide text-slate-400 border-b border-slate-100 dark:border-white/5">
                    <th className="py-2 px-1 font-semibold w-12">Image</th>
                    <th className="py-2 px-1 font-semibold">Variant</th>
                    <th className="py-2 px-1 font-semibold w-24">{`Price (${symbol})`}</th>
                    <th className="py-2 px-1 font-semibold w-28">{`Compare-at (${symbol})`}</th>
                    <th className="py-2 px-1 font-semibold w-28">SKU</th>
                    <th className="py-2 px-1 font-semibold w-20">Qty</th>
                    <th className="py-2 px-1 font-semibold w-16">Track</th>
                    <th className="py-2 px-1 font-semibold w-32">Weight</th>
                    <th className="py-2 px-1 w-10">
                      <span className="sr-only">Delete</span>
                    </th>
                  </tr>
                </thead>
                {!groupName && (
                  <tbody className="divide-y divide-slate-100 dark:divide-white/5">{variants.map(renderRow)}</tbody>
                )}
                {groups.map((group) => {
                  const open = openGroups.has(group.value);
                  return (
                    <tbody key={group.value} className="divide-y divide-slate-100 dark:divide-white/5 border-b border-slate-100 dark:border-white/5">
                      <tr>
                        <td colSpan={9} className="py-1 px-1">
                          <button
                            type="button"
                            aria-expanded={open}
                            onClick={() => toggleGroup(group.value)}
                            className="w-full flex items-center gap-2 h-10 px-3 rounded-lg bg-slate-50 dark:bg-darksurface2/60 hover:bg-slate-100 dark:hover:bg-white/5 text-left text-sm font-semibold text-slate-700 dark:text-slate-200 transition-colors"
                          >
                            <Icon name={open ? "chevron-down" : "chevron-right"} className="w-4 h-4 text-slate-400" />
                            {group.value}
                            <span className="text-slate-400 font-normal">({group.rows.length})</span>
                          </button>
                        </td>
                      </tr>
                      {open && group.rows.map(([v, i]) => renderRow(v, i))}
                    </tbody>
                  );
                })}
              </table>
            </div>
            {hasVariantErrors && (
              <p className="text-xs text-error mt-2">Add a price and quantity for every variant.</p>
            )}
            <RemovedVariants removed={removed} onRestore={restoreVariants} />
          </div>
        </div>
      )}

      <MediaSelectModal
        open={pickerIndex !== null}
        onClose={() => setPickerIndex(null)}
        onSelectItems={(items) => items[0] && onVariantLibraryImage(pickerIndex, items[0])}
        onUploadFiles={(files) => onVariantImageChange(pickerIndex, files[0])}
        selectedUrls={pickerVariant?.image ? [pickerVariant.image.url] : []}
        multiple={false}
        title={`Variant image${pickerVariant ? ` — ${Object.values(pickerVariant.options).join(" / ") || "Default"}` : ""}`}
        confirmLabel="Use as variant image"
        accept="image/jpeg,image/png,image/webp"
        uploadHint="JPG, PNG, or WEBP, up to 5MB"
      />
    </section>
  );
}

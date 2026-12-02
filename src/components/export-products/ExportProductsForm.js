"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Icon from "@/components/admin-panel/Icon";
import { downloadCsv } from "@/components/import-products/helpers";
import { buildProductsCsv, exportTimestamp } from "@/lib/shared/productExportCsv";
import { useToast } from "@/components/ui/useToast";
import ExportToolbar from "./ExportToolbar";
import Toast from "./Toast";
import { buildCategoryRows, filterCategoryRows } from "./helpers";

const BATCH_SIZE = 25;

const ROW_BASE =
  "w-full text-left flex items-center gap-3 rounded-xl border px-3.5 py-3 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 dark:focus-visible:ring-accent-500";
const ROW_ON = "border-primary-500 dark:border-accent-500 bg-primary-50 dark:bg-accent-500/10";
const ROW_OFF = "border-slate-200 dark:border-white/10 hover:bg-slate-50 dark:hover:bg-white/5";

function Box({ checked, round = false }) {
  return (
    <span
      aria-hidden="true"
      className={`flex items-center justify-center w-5 h-5 border-2 shrink-0 text-white ${round ? "rounded-full" : "rounded-md"} ${
        checked
          ? "border-primary-500 bg-primary-500 dark:border-accent-500 dark:bg-accent-500"
          : "border-slate-300 dark:border-white/20"
      }`}
    >
      {checked && <Icon name="check" className="w-3.5 h-3.5" />}
    </span>
  );
}

function productCountLabel(count) {
  return `${count} product${count === 1 ? "" : "s"}`;
}

export default function ExportProductsForm() {
  const { toast, showToast, dismissToast } = useToast();
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [query, setQuery] = useState("");
  const [selectedIds, setSelectedIds] = useState([]);
  const [exporting, setExporting] = useState(false);
  // { done, total } while exporting; total is null until the product list has loaded.
  const [progress, setProgress] = useState(null);
  const exportingRef = useRef(false);
  const cancelRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/categories")
      .then((res) => res.json())
      .then((json) => {
        if (cancelled) return;
        if (json.success) setCategories(json.data);
        else setLoadError(json.error || "Failed to load categories");
      })
      .catch(() => {
        if (!cancelled) setLoadError("Failed to load categories");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const rows = useMemo(() => buildCategoryRows(categories), [categories]);
  const visibleRows = useMemo(() => filterCategoryRows(rows, query), [rows, query]);
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const selectedCategories = useMemo(
    () => selectedIds.map((id) => categories.find((c) => c.id === id)).filter(Boolean),
    [categories, selectedIds]
  );
  // Products of a selected category's sub-categories are already counted in
  // the parent, so a category with a selected ancestor adds nothing. Products
  // in two unrelated selected categories are still counted twice, hence "up to".
  const productTotal = useMemo(() => {
    const byId = new Map(categories.map((c) => [c.id, c]));
    const hasSelectedAncestor = (cat) => {
      const seen = new Set();
      let parentId = cat.parentId;
      while (parentId && !seen.has(parentId)) {
        if (selectedSet.has(parentId)) return true;
        seen.add(parentId);
        parentId = byId.get(parentId)?.parentId;
      }
      return false;
    };
    return selectedCategories.filter((c) => !hasSelectedAncestor(c)).reduce((sum, c) => sum + c.productCount, 0);
  }, [categories, selectedCategories, selectedSet]);
  const searching = query.trim() !== "";
  const nothingToExport = selectedCategories.length > 0 && productTotal === 0;

  function toggleCategory(id) {
    setSelectedIds((current) => (current.includes(id) ? current.filter((x) => x !== id) : [...current, id]));
  }
  const percent = progress?.total ? Math.round((progress.done / progress.total) * 100) : 0;

  async function fetchJson(url, options) {
    const res = await fetch(url, options);
    const json = await res.json();
    if (!json.success) throw new Error(json.error || "Failed to export products");
    return json.data;
  }

  // Lists the product ids first, then pulls the rows in small batches so the
  // progress bar reflects real work; the CSV is assembled here at the end.
  async function handleExport() {
    if (exportingRef.current) return;
    exportingRef.current = true;
    cancelRef.current = false;
    setExporting(true);
    setProgress({ done: 0, total: null });
    try {
      const params = new URLSearchParams({ list: "1" });
      for (const id of selectedIds) params.append("categoryId", id);
      const { ids, filenameBase } = await fetchJson(`/api/products/export?${params}`);
      if (ids.length === 0) {
        showToast("No products found — nothing to export", "error");
        return;
      }

      setProgress({ done: 0, total: ids.length });
      const rows = [];
      let attributeCount = 1;
      for (let i = 0; i < ids.length; i += BATCH_SIZE) {
        if (cancelRef.current) {
          showToast("Export cancelled", "error");
          return;
        }
        const batch = await fetchJson("/api/products/export", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ids: ids.slice(i, i + BATCH_SIZE) }),
        });
        rows.push(...batch.rows);
        attributeCount = Math.max(attributeCount, batch.attributeCount);
        setProgress({ done: Math.min(i + BATCH_SIZE, ids.length), total: ids.length });
      }

      downloadCsv(`${filenameBase}-${exportTimestamp()}.csv`, buildProductsCsv(rows, attributeCount));
      showToast(`Exported ${productCountLabel(ids.length)}`);
    } catch (err) {
      showToast(err.message, "error");
    } finally {
      exportingRef.current = false;
      setExporting(false);
      setProgress(null);
    }
  }

  return (
    <>
      <ExportToolbar />

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_20rem] gap-6 mt-6 max-w-5xl items-start">
        <section className="bg-white dark:bg-darksurface border border-slate-200 dark:border-white/5 rounded-2xl shadow-card p-5">
          <h2 className="text-sm font-bold text-slate-800 dark:text-white mb-1">Choose what to export</h2>
          <p className="text-xs text-slate-400 mb-4">
            Tick one or more categories to export only their products, or leave none ticked to export all products. A
            category also includes the products in its sub-categories.
          </p>

          <div className="relative mb-4">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none">
              <Icon name="search" className="w-4 h-4" />
            </span>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search categories"
              aria-label="Search categories"
              className="field-input h-10 pl-9"
            />
          </div>

          <div role="group" aria-label="Export categories" className="space-y-2 max-h-[28rem] overflow-y-auto pr-1">
            <button
              type="button"
              role="radio"
              aria-checked={selectedIds.length === 0}
              onClick={() => setSelectedIds([])}
              className={`${ROW_BASE} ${selectedIds.length === 0 ? ROW_ON : ROW_OFF}`}
            >
              <Box checked={selectedIds.length === 0} round />
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-slate-800 dark:text-white">All products</span>
                <span className="block text-xs text-slate-400">Every product in the catalog</span>
              </span>
            </button>

            {loading && (
              <p role="status" className="text-xs text-slate-400 px-1 py-3">
                Loading categories…
              </p>
            )}
            {loadError && (
              <p role="alert" className="text-xs text-error px-1 py-3">
                {loadError}
              </p>
            )}

            {visibleRows.map((cat) => {
              const checked = selectedSet.has(cat.id);
              const indent = searching ? 0 : Math.min(cat.depth, 4) * 1.25;
              return (
                <button
                  key={cat.id}
                  type="button"
                  role="checkbox"
                  aria-checked={checked}
                  onClick={() => toggleCategory(cat.id)}
                  style={indent ? { marginLeft: `${indent}rem`, width: `calc(100% - ${indent}rem)` } : undefined}
                  className={`${ROW_BASE} ${checked ? ROW_ON : ROW_OFF}`}
                >
                  <Box checked={checked} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-slate-800 dark:text-white truncate">{cat.name}</span>
                    {searching && cat.parentPath && (
                      <span className="block text-xs text-slate-400 truncate">{cat.parentPath}</span>
                    )}
                  </span>
                  <span className="text-xs font-medium text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-white/5 rounded-full px-2.5 py-0.5 shrink-0">
                    {productCountLabel(cat.productCount)}
                  </span>
                </button>
              );
            })}

            {!loading && !loadError && searching && visibleRows.length === 0 && (
              <p className="text-xs text-slate-400 px-1 py-3">No categories match &ldquo;{query.trim()}&rdquo;.</p>
            )}
          </div>
        </section>

        <aside className="bg-white dark:bg-darksurface border border-slate-200 dark:border-white/5 rounded-2xl shadow-card p-5 lg:sticky lg:top-6">
          <h2 className="text-sm font-bold text-slate-800 dark:text-white mb-3">Export summary</h2>
          <dl className="space-y-3 text-sm">
            <div>
              <dt className="text-xs text-slate-400 flex items-center justify-between">
                <span>{selectedCategories.length > 1 ? `Categories (${selectedCategories.length})` : "Category"}</span>
                {selectedCategories.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedIds([])}
                    disabled={exporting}
                    className="font-semibold text-primary-600 dark:text-accent-400 hover:underline disabled:opacity-50"
                  >
                    Clear
                  </button>
                )}
              </dt>
              <dd className="font-semibold text-slate-800 dark:text-white break-words">
                {selectedCategories.length === 0 ? (
                  "All products"
                ) : (
                  <ul className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto">
                    {selectedCategories.map((cat) => (
                      <li
                        key={cat.id}
                        className="inline-flex items-center gap-1 rounded-full bg-primary-50 dark:bg-accent-500/10 text-primary-700 dark:text-accent-300 text-xs font-medium pl-2.5 pr-1.5 py-1"
                      >
                        {cat.name}
                        <button
                          type="button"
                          aria-label={`Remove ${cat.name}`}
                          onClick={() => toggleCategory(cat.id)}
                          disabled={exporting}
                          className="hover:text-error disabled:opacity-50"
                        >
                          <Icon name="x" className="w-3 h-3" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-400">Products</dt>
              <dd className="font-semibold text-slate-800 dark:text-white">
                {selectedCategories.length === 0
                  ? "Entire catalog"
                  : `${selectedCategories.length > 1 ? "Up to " : ""}${productTotal} (incl. sub-categories)`}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-400">Format</dt>
              <dd className="text-slate-600 dark:text-slate-300">CSV — can be re-imported unchanged</dd>
            </div>
          </dl>

          {progress && (
            <div className="mt-5">
              <div className="flex items-center justify-between text-xs mb-1.5">
                <span className="text-slate-500 dark:text-slate-400">
                  {progress.total === null
                    ? "Preparing export…"
                    : `Exporting ${progress.done} of ${progress.total} products`}
                </span>
                <span className="font-semibold text-slate-700 dark:text-slate-200 tabular-nums">{percent}%</span>
              </div>
              <div
                role="progressbar"
                aria-label="Export progress"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={percent}
                className="h-2 rounded-full bg-slate-100 dark:bg-white/10 overflow-hidden"
              >
                <div
                  className="h-full rounded-full bg-primary-500 dark:bg-accent-500 transition-[width] duration-300 ease-out"
                  style={{ width: `${percent}%` }}
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  cancelRef.current = true;
                }}
                className="mt-2 text-xs font-semibold text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200"
              >
                Cancel
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={handleExport}
            disabled={exporting || nothingToExport}
            className="mt-5 w-full inline-flex items-center justify-center gap-2 px-4 h-10 rounded-xl bg-primary-500 dark:bg-accent-500 hover:bg-primary-600 dark:hover:bg-accent-600 text-white text-sm font-semibold shadow-sm transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
          >
            <Icon name="download" className="w-4 h-4" />
            {exporting ? "Exporting…" : "Export CSV"}
          </button>
          {nothingToExport && <p className="text-xs text-slate-400 mt-2">The selected categories have no products to export.</p>}
        </aside>
      </div>

      <Toast {...toast} onDismiss={dismissToast} />
    </>
  );
}

import Link from "next/link";
import Breadcrumbs from "@/components/admin-panel/Breadcrumbs";
import Icon from "@/components/admin-panel/Icon";
import { Can } from "@/components/providers/StaffPermissionsProvider";

export default function ProductsPageToolbar() {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
      <div>
        <Breadcrumbs items={[{ label: "Products", href: "/admin/all-products" }, { label: "All Products" }]} />
        <h1 className="text-xl sm:text-2xl font-bold text-primary-700 dark:text-white">All Products</h1>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <Can permission="products.export">
          <Link
            href="/admin/all-products/export"
            className="inline-flex items-center gap-2 px-4 h-10 rounded-xl border border-slate-200 dark:border-white/10 text-sm font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5 transition-colors w-fit"
          >
            <Icon name="download" className="w-4 h-4" />
            Export
          </Link>
        </Can>
        <Can permission="products.import">
          <Link
            href="/admin/all-products/import"
            className="inline-flex items-center gap-2 px-4 h-10 rounded-xl border border-slate-200 dark:border-white/10 text-sm font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5 transition-colors w-fit"
          >
            <Icon name="upload-cloud" className="w-4 h-4" />
            Import
          </Link>
        </Can>
        <Can permission="products.create">
          <Link
            href="/admin/add-product"
            className="inline-flex items-center gap-2 px-4 h-10 rounded-xl bg-primary-500 dark:bg-accent-500 hover:bg-primary-600 dark:hover:bg-accent-600 text-white text-sm font-semibold shadow-sm transition-colors w-fit"
          >
            <Icon name="plus-circle" className="w-4 h-4" />
            Add Product
          </Link>
        </Can>
      </div>
    </div>
  );
}

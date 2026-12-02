import Link from "next/link";
import Breadcrumbs from "@/components/admin-panel/Breadcrumbs";

export default function ExportToolbar() {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
      <div>
        <Breadcrumbs items={[{ label: "Products", href: "/admin/all-products" }, { label: "Export Products" }]} />
        <h1 className="text-xl sm:text-2xl font-bold text-primary-700 dark:text-white">Export Products</h1>
      </div>
      <Link
        href="/admin/all-products"
        className="inline-flex items-center gap-2 px-4 h-10 rounded-xl bg-primary-500 dark:bg-accent-500 hover:bg-primary-600 dark:hover:bg-accent-600 text-white text-sm font-semibold shadow-sm transition-colors w-fit shrink-0"
      >
        Back to All Products
      </Link>
    </div>
  );
}

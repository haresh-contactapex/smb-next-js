import { fail, ok } from "@/lib/api";
import { publicErrorMessage } from "@/lib/publicError";
import { requireStaffPermission, permissionDeniedResponse } from "@/lib/auth/staffPermissions";
import { exportProductsToCsv } from "@/lib/productExport";
import { getCategoryById } from "@/lib/categories";

export async function GET(request) {
  const auth = await requireStaffPermission("products.export");
  if (!auth.ok) return permissionDeniedResponse(auth);

  try {
    const categoryId = new URL(request.url).searchParams.get("categoryId") || null;
    const category = categoryId ? await getCategoryById(categoryId) : null;
    if (categoryId && !category) return fail("Category not found", 404);

    const { csv, productCount } = await exportProductsToCsv(categoryId);
    const suffix = category ? `-${category.slug}` : "";
    const filename = `products-export${suffix}-${new Date().toISOString().slice(0, 10)}.csv`;
    return ok({ csv, filename, productCount });
  } catch (error) {
    return fail(publicErrorMessage(error), 500);
  }
}

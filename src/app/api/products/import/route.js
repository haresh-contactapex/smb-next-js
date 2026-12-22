import { fail, ok } from "@/lib/api";
import { publicErrorMessage } from "@/lib/publicError";
import { requireStaffPermission, permissionDeniedResponse } from "@/lib/auth/staffPermissions";
import { importProductsFromCsv } from "@/lib/productImport";
import { logAdminActivity } from "@/lib/notifications";
import { listCategories } from "@/lib/categories";

// Windows/Excel-exported CSVs are inconsistently reported — the file
// extension is the reliable signal, MIME is only a secondary check.
const ALLOWED_MIME_TYPES = new Set(["text/csv", "application/vnd.ms-excel", "application/csv", "text/plain"]);
const MAX_SIZE_BYTES = 5 * 1024 * 1024;

export async function POST(request) {
  const auth = await requireStaffPermission("products.import");
  if (!auth.ok) return permissionDeniedResponse(auth);

  try {
    const formData = await request.formData();
    const file = formData.get("file");
    const updateExisting = formData.get("updateExisting") === "true";
    if (updateExisting) {
      // Overwriting titles and prices of existing products is an edit, not just an import.
      const edit = await requireStaffPermission("products.edit");
      if (!edit.ok) return permissionDeniedResponse(edit);
    }

    if (!file || typeof file === "string") {
      return fail("No file provided", 400);
    }

    const hasCsvExtension = (file.name || "").toLowerCase().endsWith(".csv");
    if (!hasCsvExtension && !ALLOWED_MIME_TYPES.has(file.type)) {
      return fail("Only .csv files are allowed", 400);
    }
    if (file.size > MAX_SIZE_BYTES) {
      return fail("File exceeds the 5MB limit", 400);
    }

    const categoryId = formData.get("categoryId");
    let categoryPath = null;
    if (categoryId && typeof categoryId === "string") {
      const category = (await listCategories()).find((c) => c.id === categoryId);
      if (!category) return fail("Category not found", 404);
      categoryPath = category.parentPath ? `${category.parentPath} > ${category.name}` : category.name;
    }

    const csvText = await file.text();
    const data = await importProductsFromCsv(csvText, { categoryPath, updateExisting });
    await logAdminActivity({
      actor: auth.user,
      action: "product.imported",
      entityType: "product",
      title: "Products imported from CSV",
      description: `File: ${String(file.name || "upload.csv").slice(0, 80)}${categoryPath ? ` into "${categoryPath}"` : ""}.`,
      metadata: { summary: data },
    });

    return ok(data);
  } catch (error) {
    return fail(publicErrorMessage(error), 500);
  }
}

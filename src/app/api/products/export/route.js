import { fail, ok, readJsonBody } from "@/lib/api";
import { publicErrorMessage } from "@/lib/publicError";
import { requireStaffPermission, permissionDeniedResponse } from "@/lib/auth/staffPermissions";
import { exportProductsToCsv, exportProductRows, listExportProductIds } from "@/lib/productExport";
import { getCategoryById } from "@/lib/categories";
import { parseUuidList } from "@/lib/shared/ids";

const MAX_BATCH_IDS = 100;

function exportFilename(category) {
  const suffix = category ? `-${category.slug}` : "";
  return `products-export${suffix}-${new Date().toISOString().slice(0, 10)}.csv`;
}

// GET                  -> { csv, filename, productCount }  (whole file in one go)
// GET ?list=1          -> { ids, filename, productCount }  (what the export page batches over)
// Either accepts ?categoryId=<id> to limit to a category and its descendants.
export async function GET(request) {
  const auth = await requireStaffPermission("products.export");
  if (!auth.ok) return permissionDeniedResponse(auth);

  try {
    const params = new URL(request.url).searchParams;
    const categoryId = params.get("categoryId") || null;
    const category = categoryId ? await getCategoryById(categoryId) : null;
    if (categoryId && !category) return fail("Category not found", 404);
    const filename = exportFilename(category);

    if (params.get("list")) {
      const ids = await listExportProductIds(categoryId);
      return ok({ ids, filename, productCount: ids.length });
    }

    const { csv, productCount } = await exportProductsToCsv(categoryId);
    return ok({ csv, filename, productCount });
  } catch (error) {
    return fail(publicErrorMessage(error), 500);
  }
}

// POST { ids: [...] } -> { rows, attributeCount } for one batch of products.
export async function POST(request) {
  const auth = await requireStaffPermission("products.export");
  if (!auth.ok) return permissionDeniedResponse(auth);

  try {
    const body = await readJsonBody(request);
    if (body.response) return body.response;
    const ids = parseUuidList(body.payload?.ids, { max: MAX_BATCH_IDS });
    if (!ids) return fail(`ids must be 1–${MAX_BATCH_IDS} product ids`, 400);

    return ok(await exportProductRows(ids));
  } catch (error) {
    return fail(publicErrorMessage(error), 500);
  }
}

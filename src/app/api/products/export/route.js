import { fail, ok, readJsonBody } from "@/lib/api";
import { publicErrorMessage } from "@/lib/publicError";
import { requireStaffPermission, permissionDeniedResponse } from "@/lib/auth/staffPermissions";
import { exportProductsToCsv, exportProductRows, listExportProductIds } from "@/lib/productExport";
import { getCategoryById } from "@/lib/categories";
import { parseUuidList } from "@/lib/shared/ids";
import { exportTimestamp } from "@/lib/shared/productExportCsv";

const MAX_BATCH_IDS = 100;

const MAX_CATEGORIES = 200;

// One category adds its slug; several just say how many.
function exportFilenameBase(categories) {
  const suffix = categories.length === 1 ? `-${categories[0].slug}` : categories.length > 1 ? `-${categories.length}-categories` : "";
  return `products-export${suffix}`;
}

// GET                  -> { csv, filename, productCount }  (whole file in one go)
// GET ?list=1          -> { ids, filename, filenameBase, productCount }  (what the export page batches over;
//                         it stamps filenameBase with the browser's own local time)
// Either accepts ?categoryId=<id> (repeat it for several) to limit to those categories and their descendants.
export async function GET(request) {
  const auth = await requireStaffPermission("products.export");
  if (!auth.ok) return permissionDeniedResponse(auth);

  try {
    const params = new URL(request.url).searchParams;
    const rawIds = params.getAll("categoryId").filter(Boolean);
    const categoryIds = rawIds.length ? parseUuidList(rawIds, { max: MAX_CATEGORIES }) : [];
    if (!categoryIds) return fail("Invalid category", 400);
    const categories = [];
    for (const id of categoryIds) {
      const category = await getCategoryById(id);
      if (!category) return fail("Category not found", 404);
      categories.push(category);
    }
    const filenameBase = exportFilenameBase(categories);
    const filename = `${filenameBase}-${exportTimestamp()}.csv`;

    if (params.get("list")) {
      const ids = await listExportProductIds(categoryIds);
      return ok({ ids, filename, filenameBase, productCount: ids.length });
    }

    const { csv, productCount } = await exportProductsToCsv(categoryIds);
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

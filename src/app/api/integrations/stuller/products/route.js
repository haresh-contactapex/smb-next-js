import { ok, fail, failureFrom, readJsonBody } from "@/lib/api";
import { requireStaffPermission, permissionDeniedResponse } from "@/lib/auth/staffPermissions";
import {
  getStullerProductsByCategory,
  getStullerProductsBySku,
  searchStullerProducts,
  StullerApiError,
} from "@/lib/integrations/stuller";

// GET /api/integrations/stuller/products?categoryId=123
// A single category lookup, for quick manual checks while wiring up credentials.
export async function GET(request) {
  const auth = await requireStaffPermission(["products.create", "products.edit"]);
  if (!auth.ok) return permissionDeniedResponse(auth);

  const categoryId = new URL(request.url).searchParams.get("categoryId");
  if (!categoryId) return fail("categoryId is required.", 400);

  try {
    const data = await getStullerProductsByCategory(categoryId);
    return ok(data);
  } catch (error) {
    return failureFrom(error, {
      KnownError: StullerApiError,
      fallbackMessage: "Couldn't pull products from Stuller.",
      label: "stuller.products.get",
    });
  }
}

// POST /api/integrations/stuller/products
// Body: { "skus": ["..."] } for exact SKUs, or { "search": { categoryIds, filter, pageSize, ... } }
// for the advanced/paginated search. Used by the (future) import UI; callable directly for now.
export async function POST(request) {
  const auth = await requireStaffPermission(["products.create", "products.edit"]);
  if (!auth.ok) return permissionDeniedResponse(auth);

  const body = await readJsonBody(request);
  if (body.response) return body.response;
  const { skus, search } = body.payload || {};

  try {
    if (Array.isArray(skus) && skus.length) {
      const data = await getStullerProductsBySku(skus);
      return ok(data);
    }
    if (search) {
      const data = await searchStullerProducts(search);
      return ok(data);
    }
    return fail("Provide either skus or search.", 400);
  } catch (error) {
    return failureFrom(error, {
      KnownError: StullerApiError,
      fallbackMessage: "Couldn't pull products from Stuller.",
      label: "stuller.products.post",
    });
  }
}

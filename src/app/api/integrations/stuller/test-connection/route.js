import { ok, failureFrom } from "@/lib/api";
import { requireStaffPermission, permissionDeniedResponse } from "@/lib/auth/staffPermissions";
import { testStullerConnection, StullerApiError } from "@/lib/integrations/stuller";

export async function POST() {
  const auth = await requireStaffPermission(["products.create", "products.edit"]);
  if (!auth.ok) return permissionDeniedResponse(auth);

  try {
    const data = await testStullerConnection();
    return ok(data);
  } catch (error) {
    return failureFrom(error, {
      KnownError: StullerApiError,
      fallbackMessage: "Couldn't connect to Stuller's API.",
      label: "stuller.test-connection",
    });
  }
}

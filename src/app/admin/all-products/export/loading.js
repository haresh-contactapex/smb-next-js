import { FormPageSkeleton } from "@/components/admin-panel/Skeleton";

// The export page is a category list beside a short summary card.
export default function Loading() {
  return (
    <FormPageSkeleton
      label="Loading product export…"
      actions={["w-44"]}
      actionHeight="h-10"
      main={[{ media: true }]}
      maxWidth="max-w-5xl"
    />
  );
}

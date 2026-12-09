import { Skeleton } from "@/components/ui/skeleton";

/** Placeholder while a list loads: rows (tables) or cards (grids). */
export function ListSkeleton({ rows = 3, variant = "rows" }: { rows?: number; variant?: "rows" | "cards" }) {
  if (variant === "cards") {
    return (
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-busy="true" aria-label="Loading">
        {Array.from({ length: rows }, (_, i) => (
          <Skeleton key={i} className="h-40 w-full" />
        ))}
      </div>
    );
  }
  return (
    <div className="space-y-2" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-12 w-full" />
      ))}
    </div>
  );
}

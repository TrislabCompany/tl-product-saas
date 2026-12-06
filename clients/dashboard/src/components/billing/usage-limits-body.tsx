import { useTranslation } from "react-i18next";
import { Gauge } from "lucide-react";
import type { UsageLimitStatusDto } from "@/api/billing";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { formatMoney, formatNumber } from "@/lib/list-helpers";
import { cn } from "@/lib/cn";

/** Units above the limit of an extra-usage meter (0 when unlimited or within it). */
function extraUnits(row: UsageLimitStatusDto): number {
  return row.mode === "ExtraUsage" && row.limit !== null ? Math.max(0, row.used - row.limit) : 0;
}

function LimitRow({ row }: { row: UsageLimitStatusDto }) {
  const { t } = useTranslation("subscription");
  const extra = extraUnits(row);
  // `allowed` answers "does zero more units fit", so it stays true at the limit: reached means used has caught up with it.
  const hardReached = row.mode === "HardLimit" && row.limit !== null && row.used >= row.limit;
  const utilization = row.limit === null || row.limit === 0 ? 0 : Math.min(100, (row.used / row.limit) * 100);
  const nearing = utilization >= 80;

  return (
    <li
      data-testid={`usage-limit-${row.meterKey}`}
      className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1.5 border-t border-border/50 py-2.5 first:border-t-0 first:pt-0"
    >
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <span className="truncate text-[12.5px] font-medium tracking-tight text-[var(--color-foreground)]">
          {row.name}
        </span>
        {hardReached && <Badge variant="danger">{t("limits.reached")}</Badge>}
        {extra > 0 && <Badge variant="warning">{t("limits.extra", { units: formatNumber(extra) })}</Badge>}
      </div>

      <div className="text-right tabular-nums">
        <span className="text-[12.5px] font-semibold tracking-tight text-[var(--color-foreground)]">
          {formatNumber(row.used)}
        </span>
        <span className="ml-1 text-[11.5px] font-normal text-[var(--color-muted-foreground)]">
          / {row.limit === null ? t("limits.unlimited") : formatNumber(row.limit)}
        </span>
      </div>

      {row.limit !== null && (
        <div className="col-span-2">
          <div
            role="progressbar"
            aria-label={row.name}
            aria-valuemin={0}
            aria-valuemax={row.limit}
            aria-valuenow={Math.min(row.used, row.limit)}
            className="relative h-1 overflow-hidden rounded-full bg-[var(--color-muted)]"
          >
            <div
              className={cn(
                "h-full rounded-full transition-[width] duration-[700ms] ease-[var(--ease-out-cubic)]",
                hardReached || extra > 0
                  ? "bg-[var(--color-destructive)]"
                  : nearing
                    ? "bg-[var(--color-warning)]"
                    : "bg-[var(--color-primary)]",
              )}
              style={{ width: `${utilization}%` }}
            />
          </div>
        </div>
      )}

      <p className="col-span-2 text-[11px] text-[var(--color-muted-foreground)]">
        {row.mode === "ExtraUsage"
          ? row.extraUnitPrice !== null && row.currency !== null
            ? t("limits.mode.extraUsagePriced", { price: formatMoney(row.extraUnitPrice, row.currency) })
            : t("limits.mode.extraUsage")
          : t("limits.mode.hardLimit")}
      </p>
    </li>
  );
}

/** The tenant's usage of each meter the product counts, against its plan's limits. */
export function UsageLimitsBody({
  rows,
  loading,
  isError,
}: {
  rows: UsageLimitStatusDto[];
  loading: boolean;
  isError: boolean;
}) {
  const { t } = useTranslation("subscription");

  if (loading) {
    return (
      <ul className="space-y-3">
        {[0, 1].map((i) => (
          <li key={i} className="space-y-2 py-1.5">
            <div className="flex items-center justify-between">
              <Skeleton className="h-3.5 w-32" />
              <Skeleton className="h-3.5 w-24" />
            </div>
            <Skeleton className="h-1 w-full" />
          </li>
        ))}
      </ul>
    );
  }

  if (isError) {
    return (
      <p className="py-6 text-center text-[12px] text-[var(--color-muted-foreground)]">{t("limits.loadError")}</p>
    );
  }

  if (rows.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 py-8 text-center">
        <span aria-hidden className="grid size-8 place-items-center rounded-lg bg-primary/10">
          <Gauge className="size-3.5 text-[var(--color-primary)]" />
        </span>
        <div className="text-[13px] font-semibold tracking-tight text-[var(--color-foreground)]">
          {t("limits.emptyTitle")}
        </div>
        <p className="max-w-sm text-[11.5px] leading-relaxed text-[var(--color-muted-foreground)]">
          {t("limits.emptyBody")}
        </p>
      </div>
    );
  }

  return (
    <ul>
      {rows.map((row) => (
        <LimitRow key={row.meterKey} row={row} />
      ))}
    </ul>
  );
}

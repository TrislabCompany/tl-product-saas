import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import { Eye, Send } from "lucide-react";
import { listSentImpersonationRequests, type ImpersonationRequestDto } from "@/api/impersonation";
import { useAuth } from "@/auth/use-auth";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { SettingsSection } from "@/components/list";
import { formatTime } from "@/lib/format";
import { IdentityPermissions } from "@/lib/permissions";
import { IMPERSONATION_REQUEST_STATUS_KEYS, statusKey } from "@/lib/status-keys";

const REFRESH_INTERVAL_MS = 10_000;

type BadgeVariant = "success" | "muted" | "outline" | "warning" | "danger";
const STATUS_VARIANT: Record<string, BadgeVariant> = {
  Pending: "warning",
  Approved: "success",
  Denied: "danger",
  Used: "muted",
  Expired: "muted",
};

/**
 * AccessRequestsCard — the operator's own requests for read-only access to this tenant's users, newest first.
 * A pending request waits for the user's answer; an approved one starts here, once, and opens the dashboard
 * with a read-only token. Hidden when the operator has sent none.
 */
export function AccessRequestsCard({ tenantId }: { tenantId: string }) {
  const { t } = useTranslation("impersonation");
  const { user, permissionsHydrated } = useAuth();
  const canImpersonate = (user?.permissions ?? []).includes(IdentityPermissions.Users.Impersonate);

  const query = useQuery({
    queryKey: ["impersonation-requests", "sent"],
    queryFn: () => listSentImpersonationRequests({ take: 100 }),
    enabled: permissionsHydrated && canImpersonate,
    refetchInterval: REFRESH_INTERVAL_MS,
  });

  if (!permissionsHydrated || !canImpersonate || query.isLoading) return null;
  const items = (query.data ?? []).filter((r) => r.targetTenantId === tenantId);
  if (items.length === 0) return null;

  return (
    <SettingsSection title={t("requests.title")} icon={Send} description={t("requests.description")}>
      <ul className="divide-y divide-[var(--color-border)]">
        {items.map((r) => (
          <RequestRow key={r.id} request={r} />
        ))}
      </ul>
    </SettingsSection>
  );
}

function RequestRow({ request: r }: { request: ImpersonationRequestDto }) {
  const { t } = useTranslation("impersonation");
  const key = statusKey(IMPERSONATION_REQUEST_STATUS_KEYS, r.status);

  return (
    <li className="flex flex-col gap-3 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <div className="flex flex-wrap items-baseline gap-2">
          <span className="text-[13px] font-medium text-[var(--color-foreground)]">
            {r.targetUserName ?? r.targetUserId}
          </span>
          <Badge variant={STATUS_VARIANT[r.status] ?? "outline"} className="font-mono uppercase tracking-[0.14em]">
            {key ? t(key) : r.status}
          </Badge>
        </div>
        <div className="mt-0.5 truncate font-mono text-[10.5px] text-[var(--color-muted-foreground)]">
          {t("requests.window", { requested: formatTime(r.requestedAtUtc), expires: formatTime(r.expiresAtUtc) })}
          {r.reason && <> · {r.reason}</>}
        </div>
      </div>

      {r.status === "Approved" && (
        // The API answers a start with a token and no refresh token, which the BFF of framework v0.13.0 can't keep in
        // its session, and the dashboard would need that token from this page: starting waits for the framework to
        // hand an impersonation from this console's BFF to the dashboard's (D-46, no token in the browser).
        <Button variant="signal" size="sm" disabled title={t("requests.startUnavailable")} className="shrink-0">
          <Eye className="mr-1 h-3.5 w-3.5" />
          {t("requests.start")}
        </Button>
      )}
    </li>
  );
}

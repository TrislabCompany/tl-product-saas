import { useTranslation } from "react-i18next";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { handOffImpersonation } from "@trislabcompany/framework-ui";
import { Eye, Send } from "lucide-react";
import { listSentImpersonationRequests, startImpersonation, type ImpersonationRequestDto } from "@/api/impersonation";
import { describeError } from "@/lib/api-client";
import { useAuth } from "@/auth/use-auth";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { SettingsSection } from "@/components/list";
import { formatTime } from "@/lib/format";
import { IdentityPermissions } from "@/lib/permissions";
import { IMPERSONATION_REQUEST_STATUS_KEYS, statusKey } from "@/lib/status-keys";

const REFRESH_INTERVAL_MS = 10_000;

/** The app an impersonation is handed to, as the BFF names it in `Bff:Impersonation:Targets`. */
const DASHBOARD_TARGET = "dashboard";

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

  // The BFF keeps the impersonation's token in its session and the browser never holds it (D-46): the start is
  // recognised there, then the BFF hands the impersonation over to the dashboard's BFF with a one-time code, which this
  // page posts to it in a form. The browser lands on the dashboard as the user, read only.
  const start = useMutation({
    mutationFn: async () => {
      await startImpersonation({ requestId: r.id });
      try {
        await handOffImpersonation(DASHBOARD_TARGET);
      } catch (err) {
        // The request started and can't start again: say that the handoff failed, not the start.
        throw new Error(t("requests.toast.handoffFailed", { reason: describeError(err) }));
      }
    },
    onError: (err) => toast.error(t("requests.toast.startFailed"), { description: describeError(err) }),
  });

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
        <Button variant="signal" size="sm" disabled={start.isPending} onClick={() => start.mutate()} className="shrink-0">
          <Eye className="mr-1 h-3.5 w-3.5" />
          {start.isPending ? t("requests.starting") : t("requests.start")}
        </Button>
      )}
    </li>
  );
}

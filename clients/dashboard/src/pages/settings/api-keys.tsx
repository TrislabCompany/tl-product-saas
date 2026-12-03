import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bot, Copy, KeyRound, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/auth/use-auth";
import { listRoles } from "@/api/identity";
import {
  createApiKey,
  createServiceAccount,
  deleteServiceAccount,
  KEY_LIFETIMES_DAYS,
  listServiceAccounts,
  revokeApiKey,
  SERVICE_ACCOUNTS_MANAGE,
  SERVICE_ACCOUNTS_VIEW,
  USERS_MANAGE_ROLES,
  type ApiKeyDto,
  type CreatedApiKeyDto,
  type ServiceAccountDto,
} from "@/api/service-accounts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { describe, formatDateMono } from "@/lib/list-helpers";
import { SettingsSection } from "@/pages/settings/settings-layout";

const QUERY_KEY = ["identity", "service-accounts"] as const;

/** A key as its owner recognises it: the public prefix of `tlk_<prefix>_<secret>`, never the secret. */
function keyHint(prefix: string): string {
  return `tlk_${prefix}_…`;
}

/**
 * API keys: the tenant's service accounts, the machines that call the API (D-46). A tenant's admin creates one with
 * roles and gives it keys; a key's secret is shown once, right after it is made, and only its hash is kept. Reading
 * needs `ServiceAccounts.View`, every change `ServiceAccounts.Manage`, and giving roles `Users.ManageRoles` too; the
 * API checks each call, and the page only hides what the user can't do.
 */
export function ApiKeysSettings() {
  const { t } = useTranslation("settings");
  const { user, permissionsHydrated } = useAuth();
  const permissions = user?.permissions ?? [];
  const canView = permissions.includes(SERVICE_ACCOUNTS_VIEW);
  const canManage = permissions.includes(SERVICE_ACCOUNTS_MANAGE);
  const canGiveRoles = canManage && permissions.includes(USERS_MANAGE_ROLES);
  const [creating, setCreating] = useState(false);
  const [keyFor, setKeyFor] = useState<ServiceAccountDto | null>(null);
  const [secret, setSecret] = useState<CreatedApiKeyDto | null>(null);

  const accounts = useQuery({
    queryKey: QUERY_KEY,
    queryFn: listServiceAccounts,
    enabled: permissionsHydrated && canView,
  });

  return (
    <div className="space-y-5 tl-enter">
      <SettingsSection
        title={t("apiKeys.title")}
        icon={KeyRound}
        description={t("apiKeys.description")}
        footer={
          canManage ? (
            <Button size="sm" onClick={() => setCreating(true)} className="gap-1.5">
              <Plus className="size-3.5" />
              {t("apiKeys.create")}
            </Button>
          ) : undefined
        }
      >
        {!canView ? (
          <p className="py-6 text-center text-[13px] text-[var(--color-muted-foreground)]">{t("apiKeys.notAllowed")}</p>
        ) : accounts.isLoading ? (
          <p className="py-6 text-center text-[13px] text-[var(--color-muted-foreground)]">{t("apiKeys.loading")}</p>
        ) : accounts.isError ? (
          <p role="alert" className="py-6 text-center text-[13px] text-[var(--color-destructive)]">
            {describe(accounts.error)}
          </p>
        ) : (accounts.data ?? []).length === 0 ? (
          <div className="flex flex-col items-center justify-center py-10 text-center">
            <div className="mb-4 grid size-14 place-items-center rounded-2xl bg-[var(--color-muted)]">
              <Bot className="size-6 text-muted-foreground/40" />
            </div>
            <h3 className="mb-1.5 font-display text-[17px] font-semibold text-[var(--color-foreground)]">
              {t("apiKeys.emptyTitle")}
            </h3>
            <p className="max-w-[380px] text-[13px] text-[var(--color-muted-foreground)]">{t("apiKeys.emptyBody")}</p>
          </div>
        ) : (
          <ul className="divide-y divide-[var(--color-border)]">
            {(accounts.data ?? []).map((account) => (
              <ServiceAccountRow key={account.id} account={account} canManage={canManage} onNewKey={() => setKeyFor(account)} />
            ))}
          </ul>
        )}
      </SettingsSection>

      {creating && <CreateServiceAccountDialog canGiveRoles={canGiveRoles} onClose={() => setCreating(false)} />}
      {keyFor && (
        <CreateKeyDialog
          account={keyFor}
          onClose={() => setKeyFor(null)}
          onCreated={(created) => {
            setKeyFor(null);
            setSecret(created);
          }}
        />
      )}
      {secret && <SecretDialog created={secret} onClose={() => setSecret(null)} />}
    </div>
  );
}

function ServiceAccountRow({
  account,
  canManage,
  onNewKey,
}: {
  account: ServiceAccountDto;
  canManage: boolean;
  onNewKey: () => void;
}) {
  const { t } = useTranslation("settings");
  const queryClient = useQueryClient();
  const remove = useMutation({
    mutationFn: (id: string) => deleteServiceAccount(id),
    onSuccess: () => {
      toast.success(t("apiKeys.deleted", { name: account.name }));
      void queryClient.invalidateQueries({ queryKey: QUERY_KEY });
    },
    onError: (err) => toast.error(t("apiKeys.failed"), { description: describe(err) }),
  });

  return (
    <li className="space-y-3 py-4 first:pt-0 last:pb-0" aria-label={account.name}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[14px] font-medium text-[var(--color-foreground)]">{account.name}</span>
            {!account.isActive && <Badge variant="warning">{t("apiKeys.inactive")}</Badge>}
            {account.roles.map((role) => (
              <Badge key={role} variant="outline">
                {role}
              </Badge>
            ))}
          </div>
          <div className="mt-0.5 font-mono text-[11px] text-[var(--color-muted-foreground)]">
            {t("apiKeys.createdOn", { date: formatDateMono(account.createdOnUtc) })}
          </div>
        </div>
        {canManage && (
          <div className="flex shrink-0 gap-2">
            <Button size="sm" variant="outline" onClick={onNewKey} className="gap-1.5">
              <KeyRound className="size-3.5" />
              {t("apiKeys.newKey")}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={remove.isPending}
              aria-label={t("apiKeys.delete", { name: account.name })}
              onClick={() => {
                if (window.confirm(t("apiKeys.deleteConfirm", { name: account.name }))) remove.mutate(account.id);
              }}
            >
              <Trash2 className="size-3.5" />
            </Button>
          </div>
        )}
      </div>
      {account.keys.length === 0 ? (
        <p className="text-[12.5px] text-[var(--color-muted-foreground)]">{t("apiKeys.noKeys")}</p>
      ) : (
        <ul className="space-y-1.5">
          {account.keys.map((key) => (
            <KeyRow key={key.id} account={account} apiKey={key} canManage={canManage} />
          ))}
        </ul>
      )}
    </li>
  );
}

function KeyRow({ account, apiKey, canManage }: { account: ServiceAccountDto; apiKey: ApiKeyDto; canManage: boolean }) {
  const { t } = useTranslation("settings");
  const queryClient = useQueryClient();
  // When the row was shown: whether a key has expired is read against it, not on every render.
  const [shownAt] = useState(() => Date.now());
  const revoke = useMutation({
    mutationFn: (input: { serviceAccountId: string; keyId: string }) => revokeApiKey(input),
    onSuccess: () => {
      toast.success(t("apiKeys.revoked", { name: apiKey.name }));
      void queryClient.invalidateQueries({ queryKey: QUERY_KEY });
    },
    onError: (err) => toast.error(t("apiKeys.failed"), { description: describe(err) }),
  });
  const revoked = apiKey.revokedAtUtc !== null;
  const expired = !revoked && new Date(apiKey.expiresAtUtc).getTime() < shownAt;

  return (
    <li
      aria-label={apiKey.name}
      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--color-border)] px-3 py-2"
    >
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[13px] text-[var(--color-foreground)]">{apiKey.name}</span>
          <span className="font-mono text-[11.5px] text-[var(--color-muted-foreground)]">{keyHint(apiKey.prefix)}</span>
          {revoked && <Badge variant="danger">{t("apiKeys.revokedBadge")}</Badge>}
          {expired && <Badge variant="warning">{t("apiKeys.expiredBadge")}</Badge>}
        </div>
        <div className="mt-0.5 font-mono text-[11px] text-[var(--color-muted-foreground)]">
          {t("apiKeys.keyDates", {
            expires: formatDateMono(apiKey.expiresAtUtc),
            lastUsed: apiKey.lastUsedAtUtc ? formatDateMono(apiKey.lastUsedAtUtc) : t("apiKeys.never"),
          })}
        </div>
      </div>
      {canManage && !revoked && (
        <Button
          size="sm"
          variant="outline"
          disabled={revoke.isPending}
          onClick={() => {
            if (window.confirm(t("apiKeys.revokeConfirm", { name: apiKey.name })))
              revoke.mutate({ serviceAccountId: account.id, keyId: apiKey.id });
          }}
        >
          {t("apiKeys.revoke")}
        </Button>
      )}
    </li>
  );
}

function CreateServiceAccountDialog({ canGiveRoles, onClose }: { canGiveRoles: boolean; onClose: () => void }) {
  const { t } = useTranslation("settings");
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [roles, setRoles] = useState<string[]>([]);
  const rolesQuery = useQuery({ queryKey: ["identity", "roles"], queryFn: listRoles, enabled: canGiveRoles });
  const create = useMutation({
    mutationFn: (input: { name: string; roles: string[] }) => createServiceAccount(input),
    onSuccess: (account) => {
      toast.success(t("apiKeys.created", { name: account.name }));
      void queryClient.invalidateQueries({ queryKey: QUERY_KEY });
      onClose();
    },
    onError: (err) => toast.error(t("apiKeys.failed"), { description: describe(err) }),
  });

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    create.mutate({ name: name.trim(), roles });
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form onSubmit={onSubmit}>
          <DialogHeader>
            <DialogTitle>{t("apiKeys.createTitle")}</DialogTitle>
            <DialogDescription>{t("apiKeys.createDescription")}</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="service-account-name">{t("apiKeys.name")}</Label>
              <Input id="service-account-name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={100} />
            </div>
            {canGiveRoles && (
              <fieldset className="space-y-1.5">
                <legend className="text-[12.5px] font-medium">{t("apiKeys.roles")}</legend>
                {(rolesQuery.data ?? []).map((role) => (
                  <label key={role.id} className="flex items-center gap-2 text-[13px]">
                    <input
                      type="checkbox"
                      checked={roles.includes(role.name)}
                      onChange={(e) =>
                        setRoles((current) =>
                          e.target.checked ? [...current, role.name] : current.filter((r) => r !== role.name),
                        )
                      }
                    />
                    {role.name}
                  </label>
                ))}
              </fieldset>
            )}
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              {t("apiKeys.cancel")}
            </Button>
            <Button type="submit" disabled={create.isPending || name.trim().length === 0}>
              {t("apiKeys.create")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function CreateKeyDialog({
  account,
  onClose,
  onCreated,
}: {
  account: ServiceAccountDto;
  onClose: () => void;
  onCreated: (created: CreatedApiKeyDto) => void;
}) {
  const { t } = useTranslation("settings");
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [days, setDays] = useState<number>(90);
  const create = useMutation({
    mutationFn: (input: { serviceAccountId: string; name: string; expiresInDays: number }) => createApiKey(input),
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: QUERY_KEY });
      onCreated(created);
    },
    onError: (err) => toast.error(t("apiKeys.failed"), { description: describe(err) }),
  });

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    create.mutate({ serviceAccountId: account.id, name: name.trim(), expiresInDays: days });
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form onSubmit={onSubmit}>
          <DialogHeader>
            <DialogTitle>{t("apiKeys.newKeyTitle", { name: account.name })}</DialogTitle>
            <DialogDescription>{t("apiKeys.newKeyDescription")}</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="api-key-name">{t("apiKeys.keyName")}</Label>
              <Input id="api-key-name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={100} />
            </div>
            <fieldset className="space-y-1.5">
              <legend className="text-[12.5px] font-medium">{t("apiKeys.lifetime")}</legend>
              <div className="flex gap-2">
                {KEY_LIFETIMES_DAYS.map((d) => (
                  <Button
                    key={d}
                    type="button"
                    size="sm"
                    variant={days === d ? "default" : "outline"}
                    aria-pressed={days === d}
                    onClick={() => setDays(d)}
                  >
                    {t("apiKeys.days", { count: d })}
                  </Button>
                ))}
              </div>
            </fieldset>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              {t("apiKeys.cancel")}
            </Button>
            <Button type="submit" disabled={create.isPending || name.trim().length === 0}>
              {t("apiKeys.createKey")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** The new key's secret, once: it isn't stored anywhere in the page, and closing the dialog drops it. */
function SecretDialog({ created, onClose }: { created: CreatedApiKeyDto; onClose: () => void }) {
  const { t } = useTranslation("settings");
  const copy = () => {
    void navigator.clipboard
      .writeText(created.secret)
      .then(() => toast.success(t("apiKeys.copied")))
      .catch(() => toast.error(t("apiKeys.copyFailed")));
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("apiKeys.secretTitle", { name: created.key.name })}</DialogTitle>
          <DialogDescription>{t("apiKeys.secretDescription")}</DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-3">
          <code
            data-testid="api-key-secret"
            className="block break-all rounded-lg bg-[var(--color-muted)] px-3 py-2 font-mono text-[12.5px] text-[var(--color-foreground)]"
          >
            {created.secret}
          </code>
          <Button type="button" size="sm" variant="outline" onClick={copy} className="gap-1.5">
            <Copy className="size-3.5" />
            {t("apiKeys.copy")}
          </Button>
        </DialogBody>
        <DialogFooter>
          <Button type="button" onClick={onClose}>
            {t("apiKeys.done")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

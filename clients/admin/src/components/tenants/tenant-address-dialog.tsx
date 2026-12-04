import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Send, ShieldAlert, UserPlus, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { inviteToTenant, restoreTenantAdminAccess } from "@/api/tenants";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/list";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ApiRequestError } from "@/lib/api-client";
import type { TFunction } from "i18next";

type TFn = TFunction<"tenants">;

/** The two writes a product admin makes in a customer tenant, each with an address and a reason. */
type Action = "restoreAdmin" | "inviteMember";

const makeSchema = (t: TFn, action: Action) =>
  z.object({
    email: z.string().trim().pipe(z.email(t(`${action}.validation.email`))),
    reason: z
      .string()
      .trim()
      .min(4, t(`${action}.validation.reason`))
      .max(500, t(`${action}.validation.reasonMax`)),
    firstName: z.string().trim().max(100).optional(),
    lastName: z.string().trim().max(100).optional(),
  });

type FormValues = z.infer<ReturnType<typeof makeSchema>>;

const EMPTY: FormValues = { email: "", reason: "", firstName: "", lastName: "" };

function describe(err: unknown, fallback: string): string {
  if (err instanceof ApiRequestError) return err.problem?.detail ?? err.problem?.title ?? err.message;
  if (err instanceof Error) return err.message;
  return fallback;
}

type DialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tenantId: string;
  tenantName: string;
};

/** What the dialog says when the write succeeded. */
type Done = { title: string; description?: string };

/**
 * Gives a tenant an Admin again, when its customer has lost every way in (D-44): an active member with the address
 * becomes Admin, or the address is invited as Admin. The tenant's active Admins are e-mailed and the tenant's audit
 * trail records it, so check with the customer first.
 */
export function RestoreAdminDialog(props: DialogProps) {
  const { t } = useTranslation("tenants");
  return (
    <TenantAddressDialog
      {...props}
      action="restoreAdmin"
      icon={UserPlus}
      submit={async (tenantId, values) => {
        const result = await restoreTenantAdminAccess(tenantId, values);
        return {
          title: result.outcome === "RoleAssigned" ? t("restoreAdmin.toast.assigned") : t("restoreAdmin.toast.invited"),
          description: t("restoreAdmin.toast.notified", { email: values.email, admins: result.adminsNotified }),
        };
      }}
    />
  );
}

/**
 * Invites an address into a customer tenant in the tenant's name (step 38b), as a member without roles: the tenant's
 * Admins give the roles. The tenant's audit trail records who sent it and why.
 */
export function InviteToTenantDialog(props: DialogProps) {
  const { t } = useTranslation("tenants");
  return (
    <TenantAddressDialog
      {...props}
      action="inviteMember"
      icon={Send}
      submit={async (tenantId, values) => {
        await inviteToTenant(tenantId, values);
        return { title: t("inviteMember.toast.sent"), description: values.email };
      }}
    />
  );
}

function TenantAddressDialog({
  open,
  onOpenChange,
  tenantId,
  tenantName,
  action,
  icon: Icon,
  submit,
}: DialogProps & {
  action: Action;
  icon: LucideIcon;
  submit: (tenantId: string, values: FormValues) => Promise<Done>;
}) {
  const { t } = useTranslation("tenants");
  const queryClient = useQueryClient();
  const schema = useMemo(() => makeSchema(t, action), [t, action]);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: EMPTY });

  const mutation = useMutation({
    // The values ride through mutate(arg), never through form state the callbacks close over.
    mutationFn: (values: FormValues) => submit(tenantId, values),
    onSuccess: (done) => {
      toast.success(done.title, { description: done.description });
      void queryClient.invalidateQueries({ queryKey: ["tenant", tenantId] });
      handleClose();
    },
    onError: (err) =>
      toast.error(t(`${action}.toast.failed`), { description: describe(err, t(`${action}.toast.failedFallback`)) }),
  });

  function handleClose() {
    reset(EMPTY);
    onOpenChange(false);
  }

  const onSubmit = handleSubmit((values) => mutation.mutate(values));
  const submitting = isSubmitting || mutation.isPending;

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) handleClose();
        else onOpenChange(true);
      }}
    >
      <DialogContent size="md">
        <DialogHeader>
          <div className="flex items-center gap-3">
            <span
              aria-hidden
              className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary/12 text-[var(--color-primary)] ring-1 ring-inset ring-primary/18"
            >
              <Icon className="h-[18px] w-[18px]" />
            </span>
            <DialogTitle className="text-[16px]">{t(`${action}.title`)}</DialogTitle>
          </div>
          <DialogDescription className="mt-1">{t(`${action}.description`, { name: tenantName })}</DialogDescription>
        </DialogHeader>

        <form onSubmit={onSubmit} noValidate>
          <DialogBody className="space-y-4">
            <Field id={`${action}-email`} label={t(`${action}.field.email`)} required error={errors.email?.message}>
              <Input id={`${action}-email`} type="email" autoComplete="off" {...register("email")} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id={`${action}-firstName`} label={t(`${action}.field.firstName`)} error={errors.firstName?.message}>
                <Input id={`${action}-firstName`} autoComplete="off" {...register("firstName")} />
              </Field>
              <Field id={`${action}-lastName`} label={t(`${action}.field.lastName`)} error={errors.lastName?.message}>
                <Input id={`${action}-lastName`} autoComplete="off" {...register("lastName")} />
              </Field>
            </div>
            <Field
              id={`${action}-reason`}
              label={t(`${action}.field.reason`)}
              required
              hint={t(`${action}.field.reasonHint`)}
              error={errors.reason?.message}
            >
              <Input id={`${action}-reason`} autoComplete="off" maxLength={500} {...register("reason")} />
            </Field>
            <div className="flex items-start gap-2 rounded-md border border-[var(--color-warning)]/40 bg-warning/8 px-3 py-2.5 text-xs text-[var(--color-foreground)]">
              <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--color-warning)]" />
              <span>{t(`${action}.warning`)}</span>
            </div>
          </DialogBody>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={handleClose} disabled={submitting}>
              {t(`${action}.cancel`)}
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? t(`${action}.saving`) : t(`${action}.submit`)}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

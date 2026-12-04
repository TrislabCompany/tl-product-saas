import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Lock, LockOpen } from "lucide-react";
import { toast } from "sonner";
import { lockAccount, unlockAccount } from "@/api/users";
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

const makeSchema = (t: TFunction<"users">) =>
  z.object({
    reason: z
      .string()
      .trim()
      .min(4, t("detail.lock.reasonRequired"))
      .max(500, t("detail.lock.reasonMax")),
  });

type FormValues = z.infer<ReturnType<typeof makeSchema>>;

function describe(err: unknown): string | undefined {
  if (err instanceof ApiRequestError) return err.problem?.detail ?? err.problem?.title ?? err.message;
  if (err instanceof Error) return err.message;
  return undefined;
}

/**
 * Locks or unlocks an account in every tenant, with a reason (step 38b, product admins only). A lock ends every
 * session of the account and refuses its sign-ins until it is unlocked; both are audited with the reason.
 */
export function AccountLockDialog({
  open,
  onOpenChange,
  userId,
  name,
  locked,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  userId: string;
  name: string;
  /** Whether the account is locked now: the dialog then unlocks it. */
  locked: boolean;
}) {
  const { t } = useTranslation("users");
  const queryClient = useQueryClient();
  const schema = useMemo(() => makeSchema(t), [t]);
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: { reason: "" } });

  const mutation = useMutation({
    // The reason rides through mutate(arg), never through form state the callbacks close over.
    mutationFn: ({ reason }: FormValues) => (locked ? unlockAccount(userId, reason) : lockAccount(userId, reason)),
    onSuccess: () => {
      toast.success(locked ? t("detail.lock.unlocked") : t("detail.lock.locked"));
      void queryClient.invalidateQueries({ queryKey: ["user", userId] });
      void queryClient.invalidateQueries({ queryKey: ["users"] });
      close();
    },
    onError: (err) => toast.error(t("detail.lock.failed"), { description: describe(err) }),
  });

  function close() {
    reset({ reason: "" });
    onOpenChange(false);
  }

  const Icon = locked ? LockOpen : Lock;

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? onOpenChange(true) : close())}>
      <DialogContent size="md">
        <DialogHeader>
          <div className="flex items-center gap-3">
            <span
              aria-hidden
              className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary/12 text-[var(--color-primary)] ring-1 ring-inset ring-primary/18"
            >
              <Icon className="h-[18px] w-[18px]" />
            </span>
            <DialogTitle className="text-[16px]">
              {locked ? t("detail.lock.unlockTitle") : t("detail.lock.lockTitle")}
            </DialogTitle>
          </div>
          <DialogDescription className="mt-1">
            {locked ? t("detail.lock.unlockDescription", { name }) : t("detail.lock.lockDescription", { name })}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit((values) => mutation.mutate(values))} noValidate>
          <DialogBody>
            <Field
              id="lock-reason"
              label={t("detail.lock.reason")}
              required
              hint={t("detail.lock.reasonHint")}
              error={errors.reason?.message}
            >
              <Input id="lock-reason" autoComplete="off" maxLength={500} {...register("reason")} />
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={close} disabled={mutation.isPending}>
              {t("detail.lock.cancel")}
            </Button>
            <Button type="submit" variant={locked ? "default" : "destructive"} disabled={mutation.isPending}>
              {mutation.isPending ? t("detail.lock.saving") : locked ? t("detail.lock.unlock") : t("detail.lock.lock")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

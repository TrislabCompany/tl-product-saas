import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Gauge } from "lucide-react";
import { toast } from "sonner";
import {
  getUsageMeters,
  setPlanLimits,
  type BillingPlanDto,
  type PlanLimitInput,
  type UsageMeterDto,
} from "@/api/billing";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Field, Select, type SelectOption } from "@/components/list";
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

/** What a plan says about one meter: nothing (the meter's default applies), no limit, or a number. */
type LimitChoice = "default" | "unlimited" | "limited";

type MeterState = { choice: LimitChoice; limit: string; price: string };

const WHOLE_NUMBER = /^\d{1,15}$/;

function isValidLimit(state: MeterState): boolean {
  return state.choice !== "limited" || WHOLE_NUMBER.test(state.limit.trim());
}

function isValidPrice(state: MeterState): boolean {
  if (state.choice !== "limited") return true; // the price field is hidden then, and not sent
  const raw = state.price.trim();
  return raw === "" || (Number.isFinite(Number(raw)) && Number(raw) >= 0);
}

function initialState(plan: BillingPlanDto, meters: UsageMeterDto[]): Record<string, MeterState> {
  const out: Record<string, MeterState> = {};
  for (const meter of meters) {
    const set = (plan.limits ?? []).find((l) => l.meterKey === meter.key);
    out[meter.key] = set
      ? {
          choice: set.limit === null ? "unlimited" : "limited",
          limit: set.limit === null ? "" : String(set.limit),
          price: set.extraUnitPrice === null ? "" : String(set.extraUnitPrice),
        }
      : { choice: "default", limit: "", price: "" };
  }
  return out;
}

function toInput(meter: UsageMeterDto, state: MeterState): PlanLimitInput | null {
  if (state.choice === "default") return null;
  const price = state.price.trim();
  return {
    meterKey: meter.key,
    limit: state.choice === "unlimited" ? null : Number(state.limit.trim()),
    extraUnitPrice: meter.mode === "ExtraUsage" && state.choice === "limited" && price !== "" ? Number(price) : null,
  };
}

function describe(err: unknown, fallback: string): string {
  if (err instanceof ApiRequestError) return err.problem?.detail ?? err.problem?.title ?? err.message;
  if (err instanceof Error) return err.message;
  return fallback;
}

/** The form of one plan's limits; mounted once the meters have loaded, so its state starts from them. */
function PlanLimitsForm({
  plan,
  meters,
  onClose,
}: {
  plan: BillingPlanDto;
  meters: UsageMeterDto[];
  onClose: () => void;
}) {
  const { t } = useTranslation("billing");
  const queryClient = useQueryClient();
  const [state, setState] = useState(() => initialState(plan, meters));

  const choiceOptions: SelectOption<LimitChoice>[] = [
    { value: "default", label: t("planLimits.choice.default") },
    { value: "limited", label: t("planLimits.choice.limited") },
    { value: "unlimited", label: t("planLimits.choice.unlimited") },
  ];

  const mutation = useMutation({
    mutationFn: (limits: PlanLimitInput[]) => setPlanLimits(plan.id, limits),
    onSuccess: () => {
      toast.success(t("planLimits.toast.saved", { name: plan.name }));
      queryClient.invalidateQueries({ queryKey: ["billing", "plans"] });
      onClose();
    },
    onError: (err) =>
      toast.error(t("planLimits.toast.failed"), { description: describe(err, t("planLimits.toast.failedDesc")) }),
  });

  const invalid = meters.some((m) => !isValidLimit(state[m.key]) || !isValidPrice(state[m.key]));

  const patch = (key: string, change: Partial<MeterState>) =>
    setState((s) => ({ ...s, [key]: { ...s[key], ...change } }));

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (invalid) return;
    const limits = meters.flatMap((m) => {
      const input = toInput(m, state[m.key]);
      return input ? [input] : [];
    });
    mutation.mutate(limits);
  };

  return (
    <form onSubmit={onSubmit}>
      <DialogBody className="space-y-5">
        {meters.map((meter) => {
          const current = state[meter.key];
          const defaultText =
            meter.defaultLimit === null
              ? t("planLimits.defaultUnlimited")
              : t("planLimits.defaultLimit", { limit: meter.defaultLimit });
          return (
            <fieldset key={meter.key} className="space-y-3 rounded-md border border-[var(--color-border)] p-4">
              <legend className="px-1 text-[13px] font-semibold">
                {meter.name}{" "}
                <code className="font-mono text-[11px] font-normal text-[var(--color-muted-foreground)]">
                  {meter.key}
                </code>
              </legend>
              <p className="text-[11.5px] text-[var(--color-muted-foreground)]">
                {meter.mode === "ExtraUsage" ? t("planLimits.mode.extraUsage") : t("planLimits.mode.hardLimit")}
                {" · "}
                {meter.isGauge ? t("planLimits.kind.gauge") : t("planLimits.kind.counter")}
                {" · "}
                {defaultText}
              </p>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id={`pl-choice-${meter.key}`} label={t("planLimits.field.limit")}>
                  <Select<LimitChoice>
                    id={`pl-choice-${meter.key}`}
                    value={current.choice}
                    onValueChange={(v) => v !== "" && patch(meter.key, { choice: v })}
                    options={choiceOptions}
                  />
                </Field>
                {current.choice === "limited" && (
                  <Field
                    id={`pl-limit-${meter.key}`}
                    label={t("planLimits.field.amount")}
                    error={isValidLimit(current) ? undefined : t("planLimits.validation.wholeNumber")}
                  >
                    <Input
                      id={`pl-limit-${meter.key}`}
                      value={current.limit}
                      onChange={(e) => patch(meter.key, { limit: e.target.value })}
                      inputMode="numeric"
                      placeholder="100"
                    />
                  </Field>
                )}
                {meter.mode === "ExtraUsage" && current.choice === "limited" && (
                  <Field
                    id={`pl-price-${meter.key}`}
                    label={t("planLimits.field.extraUnitPrice")}
                    hint={t("planLimits.field.extraUnitPriceHint", { currency: plan.currency })}
                    error={isValidPrice(current) ? undefined : t("planLimits.validation.nonNegative")}
                  >
                    <Input
                      id={`pl-price-${meter.key}`}
                      value={current.price}
                      onChange={(e) => patch(meter.key, { price: e.target.value })}
                      inputMode="decimal"
                      placeholder="0.50"
                    />
                  </Field>
                )}
              </div>
            </fieldset>
          );
        })}
      </DialogBody>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose} disabled={mutation.isPending}>
          {t("planLimits.cancel")}
        </Button>
        <Button type="submit" disabled={mutation.isPending || invalid}>
          {mutation.isPending ? t("planLimits.saving") : t("planLimits.save")}
        </Button>
      </DialogFooter>
    </form>
  );
}

/**
 * Edit one plan's limit per usage meter the product declared, in a dialog (root only: `Billing.Manage`).
 * Saving replaces the plan's limits; a meter left on "Default" is left out, so its default limit applies.
 */
export function PlanLimitsDialog({
  open,
  onOpenChange,
  plan,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  plan?: BillingPlanDto;
}) {
  const { t } = useTranslation("billing");
  const metersQuery = useQuery({
    queryKey: ["billing", "meters"],
    queryFn: getUsageMeters,
    enabled: open,
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        <DialogHeader>
          <div className="flex items-center gap-3">
            <span
              aria-hidden
              className="grid h-9 w-9 shrink-0 place-items-center rounded-xl
                bg-primary/12 text-[var(--color-primary)]
                ring-1 ring-inset ring-primary/18"
            >
              <Gauge className="h-[18px] w-[18px]" />
            </span>
            <DialogTitle className="text-[16px]">{t("planLimits.title", { name: plan?.name ?? "" })}</DialogTitle>
          </div>
          <DialogDescription className="mt-1">{t("planLimits.description")}</DialogDescription>
        </DialogHeader>

        {metersQuery.isLoading && (
          <DialogBody className="space-y-3">
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-24 w-full" />
          </DialogBody>
        )}
        {metersQuery.isError && (
          <DialogBody>
            <div className="rounded-md border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-[var(--color-destructive)]">
              {describe(metersQuery.error, t("planLimits.loadError"))}
            </div>
          </DialogBody>
        )}
        {metersQuery.data && metersQuery.data.length === 0 && (
          <DialogBody>
            <p className="py-6 text-center text-sm text-[var(--color-muted-foreground)]">{t("planLimits.empty")}</p>
          </DialogBody>
        )}
        {plan && metersQuery.data && metersQuery.data.length > 0 && (
          <PlanLimitsForm
            key={plan.id}
            plan={plan}
            meters={metersQuery.data}
            onClose={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

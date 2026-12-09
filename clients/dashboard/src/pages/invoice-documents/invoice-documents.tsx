import { useState, type FormEvent } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileText, Plus, Printer } from "lucide-react";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";
import {
  createDraft,
  DOCUMENT_STATUSES,
  DOCUMENT_TYPES,
  issueDocument,
  listCustomers,
  listDocuments,
  listItems,
  markDocumentPaid,
  printDocument,
  type DocumentStatus,
  type DocumentSummaryDto,
  type DocumentType,
} from "@/api/invoice-documents";
import { useAuth } from "@/auth/use-auth";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  EntityEmpty,
  EntityFilterPill,
  EntityListCard,
  EntityListHeader,
  EntityListLoading,
  EntityListRow,
  EntityPageHeader,
  EntityPager,
  EntityStatusBadge,
  ErrorBand,
  Field,
  type EntityStatusTone,
} from "@/components/list";
import { cn } from "@/lib/cn";
import { describe, formatDate, formatMoney } from "@/lib/list-helpers";

const PAGE_SIZE = 20;
const GRID = "grid-cols-[140px_1fr_110px_120px_110px_120px_200px]";

const STATUS_TONE: Record<DocumentStatus, EntityStatusTone> = {
  Draft: "default",
  Issued: "info",
  Paid: "success",
  Converted: "default",
};

const SELECT_CLASS = cn(
  "flex h-9 w-full rounded-lg border border-[var(--color-input)] bg-transparent px-3 text-sm shadow-xs",
  "focus-visible:border-[var(--color-ring)] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
);

/** The tenant's invoices, pro formas and credit notes: list, create a draft, issue, mark paid, print. */
export function InvoiceDocumentsPage() {
  const { t } = useTranslation("invoiceDocuments");
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const granted = new Set(user?.permissions ?? []);
  const canCreate = granted.has("Permissions.InvoiceDocuments.Documents.Create");
  const canIssue = granted.has("Permissions.InvoiceDocuments.Documents.Issue");
  const canMarkPaid = granted.has("Permissions.InvoiceDocuments.Documents.MarkPaid");

  const [typeFilter, setTypeFilter] = useState<DocumentType | null>(null);
  const [statusFilter, setStatusFilter] = useState<DocumentStatus | null>(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [creating, setCreating] = useState(false);

  const query = useQuery({
    queryKey: ["invoice-documents", "list", { typeFilter, statusFilter, pageNumber }],
    queryFn: () => listDocuments({ type: typeFilter, status: statusFilter, pageNumber, pageSize: PAGE_SIZE }),
    placeholderData: keepPreviousData,
  });
  const data = query.data;
  const items = data?.items ?? [];
  const filtered = typeFilter !== null || statusFilter !== null;
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ["invoice-documents"] });

  const act = useMutation({
    mutationFn: ({ run }: { run: () => Promise<unknown>; done: string }) => run(),
    onSuccess: (_result, { done }) => {
      toast.success(t(done as "toast.issued" | "toast.paid"));
      refresh();
    },
    onError: (err: unknown) => toast.error(describe(err)),
  });
  const print = useMutation({ mutationFn: (id: string) => printDocument(id), onError: (err: unknown) => toast.error(describe(err)) });

  return (
    <div className="space-y-4 sm:space-y-6">
      <EntityPageHeader icon={FileText} title={t("list.title")} total={data?.totalCount ?? null} unit="document" description={t("list.description")}>
        {canCreate && (
          <Button onClick={() => setCreating(true)} className="h-9 flex-1 gap-1.5 rounded-lg px-4 text-[13px] font-semibold sm:flex-none">
            <Plus className="size-4" />
            {t("list.new")}
          </Button>
        )}
      </EntityPageHeader>

      <div className="flex flex-wrap items-center gap-2">
        <EntityFilterPill<DocumentType | null>
          label={t("filter.type")}
          value={typeFilter}
          onChange={(v) => { setTypeFilter(v); setPageNumber(1); }}
          options={[{ value: null, label: t("filter.all") }, ...DOCUMENT_TYPES.map((v) => ({ value: v, label: t(`type.${v}`) }))]}
        />
        <EntityFilterPill<DocumentStatus | null>
          label={t("filter.status")}
          value={statusFilter}
          onChange={(v) => { setStatusFilter(v); setPageNumber(1); }}
          options={[{ value: null, label: t("filter.all") }, ...DOCUMENT_STATUSES.map((v) => ({ value: v, label: t(`status.${v}`) }))]}
        />
      </div>

      {query.isLoading && items.length === 0 ? (
        <EntityListLoading desktopColumns={GRID} rows={5} />
      ) : items.length === 0 ? (
        <EntityEmpty
          icon={FileText}
          title={filtered ? t("empty.filteredTitle") : t("empty.title")}
          body={filtered ? t("empty.filteredBody") : t("empty.body")}
          action={
            filtered ? (
              <Button variant="outline" onClick={() => { setTypeFilter(null); setStatusFilter(null); }} className="h-9 rounded-lg px-4 text-[13px]">
                {t("empty.clearFilters")}
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div>
          <p className="mb-3 text-[12px] font-medium text-[var(--color-muted-foreground)]">{t("list.count", { count: data?.totalCount ?? 0 })}</p>
          {/* The table scrolls in its own frame on a phone. */}
          <div className="overflow-x-auto">
            <EntityListCard className="min-w-[960px]">
              <EntityListHeader className={GRID}>
                <span>{t("col.number")}</span>
                <span>{t("col.customer")}</span>
                <span>{t("col.type")}</span>
                <span>{t("col.status")}</span>
                <span>{t("col.due")}</span>
                <span className="text-right">{t("col.total")}</span>
                <span>{t("col.actions")}</span>
              </EntityListHeader>
              {items.map((doc, i) => (
                <DocumentRow
                  key={doc.id}
                  doc={doc}
                  isLast={i === items.length - 1}
                  canIssue={canIssue}
                  canMarkPaid={canMarkPaid}
                  busy={act.isPending || print.isPending}
                  onIssue={() => act.mutate({ run: () => issueDocument(doc.id), done: "toast.issued" })}
                  onMarkPaid={() => act.mutate({ run: () => markDocumentPaid(doc.id), done: "toast.paid" })}
                  onPrint={() => print.mutate(doc.id)}
                />
              ))}
            </EntityListCard>
          </div>
          <EntityPager
            page={data?.pageNumber ?? pageNumber}
            totalPages={Math.max(data?.totalPages ?? 1, 1)}
            hasPrev={data?.hasPrevious ?? false}
            hasNext={data?.hasNext ?? false}
            onPrev={() => setPageNumber((p) => Math.max(1, p - 1))}
            onNext={() => setPageNumber((p) => p + 1)}
          />
        </div>
      )}

      {query.isError && <ErrorBand message={describe(query.error)} />}

      <CreateDraftDialog open={creating} onClose={() => setCreating(false)} onCreated={refresh} />
    </div>
  );
}

function DocumentRow({
  doc,
  isLast,
  canIssue,
  canMarkPaid,
  busy,
  onIssue,
  onMarkPaid,
  onPrint,
}: {
  doc: DocumentSummaryDto;
  isLast: boolean;
  canIssue: boolean;
  canMarkPaid: boolean;
  busy: boolean;
  onIssue: () => void;
  onMarkPaid: () => void;
  onPrint: () => void;
}) {
  const { t } = useTranslation("invoiceDocuments");
  const status = doc.status as DocumentStatus;
  const type = doc.type as DocumentType;
  const small = "h-7 rounded-md px-2 text-[12px]";
  return (
    <EntityListRow className={GRID} isLast={isLast}>
      <code className="font-mono text-[12px]">{doc.number ?? t("row.draft")}</code>
      <span className="truncate text-[14px] font-medium">{doc.customerName}</span>
      <span className="text-[12px]">{t(`type.${type}`)}</span>
      <span className="flex flex-wrap gap-1">
        <EntityStatusBadge tone={STATUS_TONE[status]}>{t(`status.${status}`)}</EntityStatusBadge>
        {doc.isOverdue && <EntityStatusBadge tone="danger">{t("status.Overdue")}</EntityStatusBadge>}
      </span>
      <span className="text-[12px] tabular-nums text-[var(--color-muted-foreground)]">{formatDate(doc.dueDate)}</span>
      <span className="text-right text-[13px] tabular-nums">{formatMoney(doc.totalGross, doc.currency)}</span>
      <span className="flex flex-wrap gap-1">
        {status === "Draft" && canIssue && (
          <Button size="sm" variant="outline" className={small} disabled={busy} onClick={onIssue}>{t("row.issue")}</Button>
        )}
        {status === "Issued" && type === "Invoice" && canMarkPaid && (
          <Button size="sm" variant="outline" className={small} disabled={busy} onClick={onMarkPaid}>{t("row.markPaid")}</Button>
        )}
        {status !== "Draft" && (
          <Button size="sm" variant="ghost" className={small} disabled={busy} onClick={onPrint}>
            <Printer className="mr-1 size-3.5" />
            {t("row.print")}
          </Button>
        )}
      </span>
    </EntityListRow>
  );
}

// A credit note corrects one issued document, which this form does not pick; a product that wants it adds it.
const CREATABLE_TYPES = DOCUMENT_TYPES.filter((v) => v !== "CreditNote");

function CreateDraftDialog({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: () => void }) {
  const { t } = useTranslation("invoiceDocuments");
  const [type, setType] = useState<DocumentType>("Invoice");
  const [customerId, setCustomerId] = useState("");
  const [itemId, setItemId] = useState("");
  const [quantity, setQuantity] = useState("1");

  // Clear the form each time the dialog opens, adjusted during render against the previous `open`.
  const [prevOpen, setPrevOpen] = useState(false);
  if (prevOpen !== open) {
    setPrevOpen(open);
    if (open) {
      setType("Invoice");
      setCustomerId("");
      setItemId("");
      setQuantity("1");
    }
  }

  const customers = useQuery({ queryKey: ["invoice-documents", "customers"], queryFn: listCustomers, enabled: open });
  const items = useQuery({ queryKey: ["invoice-documents", "items"], queryFn: listItems, enabled: open });

  const mutation = useMutation({
    mutationFn: () => createDraft({ type, customerId, itemId, quantity: Number(quantity) }),
    onSuccess: () => {
      toast.success(t("toast.created"));
      onCreated();
      onClose();
    },
    onError: (err: unknown) => toast.error(describe(err)),
  });

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (customerId && itemId && Number(quantity) > 0) mutation.mutate();
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <form onSubmit={onSubmit}>
          <DialogHeader>
            <DialogTitle>{t("create.title")}</DialogTitle>
            <DialogDescription>{t("create.description")}</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <Field id="doc-type" label={t("create.fieldType")} required>
              <select id="doc-type" className={SELECT_CLASS} value={type} onChange={(e) => setType(e.target.value as DocumentType)}>
                {CREATABLE_TYPES.map((v) => <option key={v} value={v}>{t(`type.${v}`)}</option>)}
              </select>
            </Field>
            <Field id="doc-customer" label={t("create.fieldCustomer")} required hint={customers.data?.items.length === 0 ? t("create.noCustomers") : undefined}>
              <select id="doc-customer" className={SELECT_CLASS} value={customerId} onChange={(e) => setCustomerId(e.target.value)} required>
                <option value="">{t("create.choose")}</option>
                {customers.data?.items.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </Field>
            <Field id="doc-item" label={t("create.fieldItem")} required hint={items.data?.items.length === 0 ? t("create.noItems") : undefined}>
              <select id="doc-item" className={SELECT_CLASS} value={itemId} onChange={(e) => setItemId(e.target.value)} required>
                <option value="">{t("create.choose")}</option>
                {items.data?.items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
              </select>
            </Field>
            <Field id="doc-quantity" label={t("create.fieldQuantity")} required>
              <Input id="doc-quantity" type="number" min="0.01" step="any" value={quantity} onChange={(e) => setQuantity(e.target.value)} required />
            </Field>
          </DialogBody>
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline" disabled={mutation.isPending}>{t("create.cancel")}</Button>
            </DialogClose>
            <Button type="submit" disabled={mutation.isPending || !customerId || !itemId}>{t("create.submit")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

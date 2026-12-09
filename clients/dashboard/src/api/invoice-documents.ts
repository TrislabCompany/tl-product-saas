import { apiFetch, ApiRequestError } from "@/lib/api-client";
import { env } from "@/env";
import type { PagedResponse } from "@/api/paged";
import type { components } from "@/api/generated/schema";

// The responses come from the API's OpenAPI document (src/api/generated/schema.d.ts, scripts/api-contract.mjs).
type Schemas = components["schemas"];

export type DocumentType = "Quote" | "ProForma" | "Invoice" | "CreditNote" | "AdvanceInvoice";
export type DocumentStatus = "Draft" | "Issued" | "Paid" | "Converted";

export const DOCUMENT_TYPES: readonly DocumentType[] = ["Quote", "ProForma", "Invoice", "CreditNote", "AdvanceInvoice"];
export const DOCUMENT_STATUSES: readonly DocumentStatus[] = ["Draft", "Issued", "Paid", "Converted"];

export type DocumentSummaryDto = Schemas["DocumentSummaryDto"];
export type CustomerDto = Schemas["CustomerDto"];
export type ItemDto = Schemas["ItemDto"];

const BASE = "/api/v1/invoice-documents";

export type ListDocumentsParams = {
  type?: DocumentType | null;
  status?: DocumentStatus | null;
  pageNumber?: number;
  pageSize?: number;
};

export function listDocuments(params: ListDocumentsParams = {}): Promise<PagedResponse<DocumentSummaryDto>> {
  const q = new URLSearchParams();
  if (params.type) q.set("type", params.type);
  if (params.status) q.set("status", params.status);
  q.set("pageNumber", String(params.pageNumber ?? 1));
  q.set("pageSize", String(params.pageSize ?? 20));
  return apiFetch<PagedResponse<DocumentSummaryDto>>(`${BASE}/documents?${q.toString()}`);
}

// The pickers of the create dialog load the first 100; a tenant with more needs search or paging (a later step).
export function listCustomers(): Promise<PagedResponse<CustomerDto>> {
  return apiFetch<PagedResponse<CustomerDto>>(`${BASE}/customers?pageNumber=1&pageSize=100`);
}

export function listItems(): Promise<PagedResponse<ItemDto>> {
  return apiFetch<PagedResponse<ItemDto>>(`${BASE}/items?pageNumber=1&pageSize=100`);
}

export type CreateDraftInput = {
  type: DocumentType;
  customerId: string;
  itemId: string;
  quantity: number;
};

/** A new draft with one line. A credit note needs the document it corrects, so the page offers the other types. */
export function createDraft(input: CreateDraftInput): Promise<string> {
  return apiFetch<string>(`${BASE}/documents`, {
    method: "POST",
    body: JSON.stringify({
      type: input.type,
      customerId: input.customerId,
      lines: [{ itemId: input.itemId, quantity: input.quantity }],
    }),
  });
}

export function issueDocument(id: string): Promise<string> {
  return apiFetch<string>(`${BASE}/documents/${encodeURIComponent(id)}/issue`, { method: "POST", body: JSON.stringify({}) });
}

export function markDocumentPaid(id: string): Promise<string> {
  return apiFetch<string>(`${BASE}/documents/${encodeURIComponent(id)}/mark-paid`, { method: "POST", body: JSON.stringify({}) });
}

/**
 * Open a document's PDF in a new tab. apiFetch only returns parsed JSON, so the blob is fetched directly; the BFF
 * adds the session to it as to every /api call.
 */
export async function printDocument(id: string): Promise<void> {
  const response = await fetch(`${env.apiBase}${BASE}/documents/${encodeURIComponent(id)}/pdf`, {
    credentials: "same-origin",
  });
  if (!response.ok) {
    throw new ApiRequestError(response.status, `Failed to print the document (${response.status})`);
  }
  const blob = await response.blob();
  const objectUrl = window.URL.createObjectURL(blob);
  window.open(objectUrl, "_blank", "noopener");
  window.setTimeout(() => window.URL.revokeObjectURL(objectUrl), 60_000);
}

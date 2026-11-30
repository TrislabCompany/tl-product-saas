import { apiFetch } from "@/lib/api-client";
import type { PagedResponse } from "@/lib/api-types";
import type { components } from "./generated/schema";

type Schemas = components["schemas"];

// Mirrors Trislab.Modules.Files.Domain.Visibility — the server serializes this
// enum as its string name (JsonStringEnumConverter) on the FileAssetDto and
// accepts the same string names on request bodies.
export const Visibility = {
  Public: "Public",
  Private: "Private",
} as const;
export type VisibilityValue = (typeof Visibility)[keyof typeof Visibility];

// Mirrors Trislab.Modules.Files.Domain.FileAssetStatus — serialized as string name.
export const FileAssetStatus = {
  PendingUpload: "PendingUpload",
  Available: "Available",
  Quarantined: "Quarantined",
} as const;
export type FileAssetStatusValue = (typeof FileAssetStatus)[keyof typeof FileAssetStatus];

/** `createdByUserId` may be `""` from an older server: guard it before using it as an id. */
export type FileAssetDto = Schemas["FileAssetDto"];

export type PresignedUploadResponse = {
  fileAssetId: string;
  uploadUrl: string;
  requiredHeaders: Record<string, string>;
  expiresAt: string;
};

export type PresignedDownloadResponse = {
  url: string;
  expiresAt: string;
};

export type RequestUploadUrlInput = {
  ownerType: string;
  ownerId?: string | null;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  visibility: VisibilityValue;
  category: string;
};

export function requestUploadUrl(input: RequestUploadUrlInput): Promise<PresignedUploadResponse> {
  return apiFetch<PresignedUploadResponse>("/api/v1/files/upload-url", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function finalizeUpload(fileAssetId: string): Promise<FileAssetDto> {
  return apiFetch<FileAssetDto>(
    `/api/v1/files/${encodeURIComponent(fileAssetId)}/finalize`,
    { method: "POST" },
  );
}

export function getFileMetadata(fileAssetId: string): Promise<FileAssetDto> {
  return apiFetch<FileAssetDto>(`/api/v1/files/${encodeURIComponent(fileAssetId)}`);
}

export function getFileDownloadUrl(
  fileAssetId: string,
  options: { inline?: boolean } = {},
): Promise<PresignedDownloadResponse> {
  const qs = options.inline ? "?inline=true" : "";
  return apiFetch<PresignedDownloadResponse>(
    `/api/v1/files/${encodeURIComponent(fileAssetId)}/url${qs}`,
  );
}

export function listMyFiles(page = 1, pageSize = 20): Promise<FileAssetDto[]> {
  return apiFetch<FileAssetDto[]>(
    `/api/v1/files/mine?page=${page}&pageSize=${pageSize}`,
  );
}

export function listSharedFiles(page = 1, pageSize = 20): Promise<FileAssetDto[]> {
  return apiFetch<FileAssetDto[]>(
    `/api/v1/files/shared?page=${page}&pageSize=${pageSize}`,
  );
}

/** Flip a file's visibility. Server returns the refreshed DTO so the client can patch
 *  its preview/list without a follow-up GET. */
export function changeFileVisibility(
  fileAssetId: string,
  visibility: VisibilityValue,
): Promise<FileAssetDto> {
  return apiFetch<FileAssetDto>(
    `/api/v1/files/${encodeURIComponent(fileAssetId)}/visibility`,
    {
      method: "PATCH",
      body: JSON.stringify({ visibility }),
    },
  );
}

export function deleteFile(fileAssetId: string): Promise<void> {
  return apiFetch<void>(`/api/v1/files/${encodeURIComponent(fileAssetId)}`, {
    method: "DELETE",
  });
}

export function listTrashedFiles(
  pageNumber = 1,
  pageSize = 20,
): Promise<PagedResponse<FileAssetDto>> {
  return apiFetch<PagedResponse<FileAssetDto>>(
    `/api/v1/files/trash?pageNumber=${pageNumber}&pageSize=${pageSize}`,
  );
}

export function restoreFile(fileAssetId: string): Promise<void> {
  return apiFetch<void>(
    `/api/v1/files/${encodeURIComponent(fileAssetId)}/restore`,
    { method: "POST" },
  );
}

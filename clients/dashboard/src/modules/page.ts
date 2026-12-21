import type { ComponentType } from "react";
import type { ModulePage } from "./types";

/**
 * A page of a module whose component is a named export (no default exports in this codebase):
 * `page(() => import("@/pages/tickets/tickets"), "TicketsPage")`.
 */
export function page<T extends Record<string, unknown>, K extends keyof T>(
  importer: () => Promise<T>,
  name: K,
): ModulePage["load"] {
  return async () => ({ default: (await importer())[name] as ComponentType<unknown> });
}

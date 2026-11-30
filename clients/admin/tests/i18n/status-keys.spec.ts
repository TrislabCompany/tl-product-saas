import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { API_ENUMS } from "../../src/api/generated/enums";
import {
  IMPERSONATION_REQUEST_STATUS_KEYS,
  IMPERSONATION_STATUS_KEYS,
  INVOICE_STATUS_KEYS,
  statusKey,
} from "../../src/lib/status-keys";

// Several labels build their catalog key from a value the API sends: `status.${status}`. Catalog
// parity cannot see those — both locales can be missing the same key and still match — so a status
// the backend emits and the catalog never learned about renders as the key itself. That is exactly
// what shipped for top-ups: approving one moves it to `Invoiced`, and the badge read
// "status.invoiced".
//
// The member list comes from src/api/generated/enums.ts, generated from the API's OpenAPI document
// (scripts/api-contract.mjs), so adding a member to the enum without translating it fails a test instead of
// reaching a screen. Where the app maps a
// status to its key (src/lib/status-keys.ts) the test reads that map, so a member the map lacks fails
// too; where it still builds the key from the value, the test applies the same transformation.

function enumMembers(enumName: string): readonly string[] {
  const members = (API_ENUMS as Record<string, readonly string[]>)[enumName];
  expect(members, `${enumName} is not an enum of the API (src/api/generated/enums.ts)`).toBeDefined();
  return members!;
}

const readCatalog = (locale: string, ns: string): Record<string, string> =>
  JSON.parse(readFileSync(path.resolve("src/locales", locale, `${ns}.json`), "utf8"));

/** The transformation the top-up call sites apply: first letter lowered, rest kept. */
const camel = (member: string) => `status.${member.charAt(0).toLowerCase()}${member.slice(1)}`;

/** Looks a member up in the app's map; a member it lacks has no key. */
const mapped = (keys: Record<string, string>) => (member: string) =>
  Object.hasOwn(keys, member) ? keys[member] : `(no entry for ${member} in src/lib/status-keys.ts)`;

const CASES = [
  {
    label: "top-up requests",
    ns: "billing",
    enumName: "TopupRequestStatus",
    key: camel,
  },
  {
    label: "invoices",
    ns: "billing",
    enumName: "InvoiceStatus",
    key: mapped(INVOICE_STATUS_KEYS),
  },
  {
    label: "impersonation grants",
    ns: "impersonation",
    enumName: "ImpersonationGrantStatus",
    key: mapped(IMPERSONATION_STATUS_KEYS),
  },
  {
    label: "impersonation requests",
    ns: "impersonation",
    enumName: "ImpersonationRequestStatus",
    key: mapped(IMPERSONATION_REQUEST_STATUS_KEYS),
  },
];

test.describe("status keys built from backend enums", () => {
  for (const testCase of CASES) {
    test(`${testCase.label}: every member has a label in both locales`, () => {
      const members = enumMembers(testCase.enumName);
      const en = readCatalog("en-US", testCase.ns);
      const sl = readCatalog("sl-SI", testCase.ns);

      const missing = members
        .map((member) => testCase.key(member))
        .filter((key) => !(key in en) || !(key in sl));

      expect(missing).toEqual([]);
    });
  }
});

test("a status the server added after this build has no key, so the badge shows the raw value", () => {
  expect(statusKey(IMPERSONATION_STATUS_KEYS, "Suspended")).toBeUndefined();
  expect(statusKey(INVOICE_STATUS_KEYS, "constructor")).toBeUndefined();
  expect(statusKey(IMPERSONATION_STATUS_KEYS, "Active")).toBe("status.active");
});

// The permission matrix is the other place keys are built at run time, and the largest: eight
// groups and thirty-plus entries, rendered on the role detail screen. The English text stays in
// permissions.ts as the fallback, so a missing key degrades rather than showing "perm.entry.x" —
// but degrading means an English row in a Slovenian table, which is what this catches.
test.describe("permission catalog keys", () => {
  test("every group and entry has a label in both locales", () => {
    const source = readFileSync(path.resolve("src/lib/permissions.ts"), "utf8");
    const groups = [...source.matchAll(/key: "([^"]+)",/g)].map((m) => m[1]);
    // The catalog holds the permission VALUE at run time ("Permissions.Users.Create"), not the
    // identifier it is written with, so resolve the constants the same way the app does.
    const values = new Map<string, string>();
    for (const constant of source.matchAll(
      /export const (\w+) = Object\.freeze\(\{([\s\S]*?)\r?\n\} as const\);/g,
    )) {
      for (const group of constant[2].matchAll(/(\w+): \{([^}]*)\}/g)) {
        for (const entry of group[2].matchAll(/(\w+): "([^"]+)"/g)) {
          values.set(`${constant[1]}.${group[1]}.${entry[1]}`, entry[2]);
        }
      }
      for (const entry of constant[2].matchAll(/^ {2}(\w+): "([^"]+)",/gm)) {
        values.set(`${constant[1]}.${entry[1]}`, entry[2]);
      }
    }
    const entries = [...source.matchAll(/name: ([A-Za-z.]+),\s*description:/g)].map((m) => {
      const value = values.get(m[1]);
      expect(value, `${m[1]} does not resolve to a permission string`).toBeDefined();
      return value!;
    });
    expect(groups.length).toBeGreaterThan(0);
    expect(entries.length).toBeGreaterThan(0);

    const en = readCatalog("en-US", "roles");
    const sl = readCatalog("sl-SI", "roles");
    const expected = [
      ...groups.flatMap((key) => [`perm.group.${key}`, `perm.blurb.${key}`]),
      ...entries.map((name) => `perm.entry.${name}`),
    ];

    expect(expected.filter((key) => !(key in en) || !(key in sl))).toEqual([]);
  });
});

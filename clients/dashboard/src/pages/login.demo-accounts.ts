// Mirrors src/Host/App.DbMigrator/DemoSeed/DemoSeeder.cs (keep in sync).
// Static — no API call — because the login page is unauthenticated and the
// API can't safely advertise demo credentials anyway. The shape is hand-
// curated; if you add a demo account on the backend, add it here too.

export type DemoTier = "tenant-admin" | "manager" | "support" | "basic";

export type DemoAccount = {
  email: string;
  password: string;
  tenant: string;
  tenantLabel: string;
  firstName: string;
  lastName: string;
  /** Pre-baked role for the chip in the row. */
  tier: DemoTier;
  /** One-line persona explainer shown under the name. */
  persona: string;
};

export const DEMO_PASSWORD = "123qweASD1qasw2#ED";

// Each demo user is named for their role or function. The product admin
// (saas@trislab.com) signs in to the admin console only, so it is not listed here.
const member = (
  tenant: string,
  tenantLabel: string,
  email: string,
  firstName: string,
  tier: DemoTier,
  persona: string,
): DemoAccount => ({
  email,
  password: DEMO_PASSWORD,
  tenant,
  tenantLabel,
  firstName,
  lastName: tenantLabel,
  tier,
  persona,
});

const trislab = (email: string, firstName: string, tier: DemoTier, persona: string) =>
  member("trislab", "Trislab", email, firstName, tier, persona);

const example = (email: string, firstName: string, tier: DemoTier, persona: string) =>
  member("example", "Example", email, firstName, tier, persona);

/**
 * Group accounts by tenant for the panel renderer. Trislab comes first: it is
 * the populated demo where most flows make sense.
 */
export const DEMO_ACCOUNT_GROUPS: Array<{
  tenant: string;
  tenantLabel: string;
  blurb: string;
  accounts: DemoAccount[];
}> = [
  {
    tenant: "trislab",
    tenantLabel: "Trislab",
    blurb: "operations · populated catalog",
    accounts: [
      trislab("user@trislab.com", "User", "basic", "Default member"),
      trislab("admin@trislab.com", "Admin", "tenant-admin", "Tenant administrator — full access"),
      trislab("manager@trislab.com", "Manager", "manager", "Catalog + tickets, read-only users"),
      trislab("support@trislab.com", "Support", "support", "Tickets only — support agent"),
    ],
  },
  {
    tenant: "example",
    tenantLabel: "Example",
    blurb: "onboarding · sparse data",
    accounts: [
      example("admin@example.com", "Admin", "tenant-admin", "Tenant administrator — full access"),
      example("user@example.com", "User", "basic", "Default member"),
    ],
  },
];

export const TIER_LABEL: Record<DemoTier, string> = {
  "tenant-admin": "Tenant Admin",
  manager: "Manager",
  support: "Support",
  basic: "Basic",
};

using System.Text.Json;
using System.Text.RegularExpressions;
using Aspire.Hosting.ApplicationModel;

var builder = DistributedApplication.CreateBuilder(args);

// The repository root holds what names this product's local run (docs/local-ports.md): the compose project name in
// docker-compose.yml names the containers, volumes and database, so products never share them, and ports.json holds
// every port on this machine. launchSettings.json repeats the projects' ports.
var root = Path.Combine(builder.AppHostDirectory, "..", "..", "..");
var compose = await File.ReadAllTextAsync(Path.Combine(root, "docker-compose.yml"));
var product = Regex.Match(compose, @"^name:\s*([a-z0-9][a-z0-9_-]*)", RegexOptions.Multiline, TimeSpan.FromSeconds(1)).Groups[1].Value;
if (product.Length == 0)
{
    throw new InvalidOperationException("docker-compose.yml has no name: line.");
}

using var portsFile = JsonDocument.Parse(await File.ReadAllTextAsync(Path.Combine(root, "ports.json")));
int Port(string service) => portsFile.RootElement.GetProperty("ports").GetProperty(service).GetInt32();

// The prefix of the resources' names in the dashboard, from the AppHost assembly name (App.AppHost -> app).
#pragma warning disable CA1308 // resource names are conventionally lowercase
var appPrefix = builder.Environment.ApplicationName
    .Replace(".AppHost", string.Empty, StringComparison.OrdinalIgnoreCase)
    .Replace('.', '-')
    .ToLowerInvariant();
#pragma warning restore CA1308

// Postgres + pgAdmin sidecar (auto-discovers registered databases); persistent so volumes and saved state survive restarts.
var postgresServer = builder.AddPostgres("postgres", port: Port("apphost_postgres"))
    .WithImageTag("17.11-alpine")
    .WithDataVolume($"{product}-postgres-data")
    .WithLifetime(ContainerLifetime.Persistent)
    .WithPgAdmin(pa => pa
        // Aspire's default tag trails pgAdmin's releases, and pgAdmin then shows "a newer version is available".
        .WithImageTag("9.19.0")
        .WithHostPort(Port("pgadmin"))
        .WithLifetime(ContainerLifetime.Persistent));

// The same database name as the compose run's POSTGRES_DB, which init-repo-setup writes (scripts/ports.mjs).
var database = "trislab_" + product.Replace("tl-product-", string.Empty, StringComparison.Ordinal).Replace('-', '_');
var postgres = postgresServer.AddDatabase("tl-db", database);

// Warm pooled-connection floor for the long-running API — Npgsql's default Minimum Pool Size of 0 lets the pool drain to cold, so /readyz's ~10 concurrent DbContext checks cold-open a cohort at once and intermittently stall the probe; a floor keeps connections warm for reuse.
var apiPgConnection = ReferenceExpression.Create(
    $"{postgres.Resource.ConnectionStringExpression};Minimum Pool Size=5");

// Valkey (BSD-3 Redis fork) as a plain container: Aspire 13.4.0 AddRedis() forces TLS-by-default in run mode and never materializes the container, so we drop to plain RESP over TCP. Name stays "redis" so config keys don't churn.
var redis = builder.AddContainer("redis", "valkey/valkey", "9.1.0")
    .WithEndpoint(port: Port("cache"), targetPort: 6379, scheme: "tcp", name: "tcp")
    .WithVolume($"{product}-redis-data", "/data")
    .WithLifetime(ContainerLifetime.Persistent);

var redisEndpoint = redis.GetEndpoint("tcp");
var redisConnectionString = ReferenceExpression.Create(
    $"{redisEndpoint.Property(EndpointProperty.HostAndPort)}");

// RedisInsight cache browser (dev-only) sidecar; RI_REDIS_* pre-registers the Valkey connection via the container-network alias "redis".
// A pinned tag, as for every other image here: "latest" changes under a persistent container without notice.
builder.AddContainer("redis-insight", "redis/redisinsight", "3.10.2")
    .WithHttpEndpoint(port: Port("redisinsight"), targetPort: 5540, name: "http")
    .WithEnvironment("RI_REDIS_HOST0", "redis")
    .WithEnvironment("RI_REDIS_PORT0", "6379")
    .WithEnvironment("RI_REDIS_ALIAS0", "tl-cache")
    .WithEnvironment("RI_ACCEPT_TERMS_AND_CONDITIONS", "true")
    .WithLifetime(ContainerLifetime.Persistent)
    .WaitFor(redis);

// Object storage, S3-compatible, with the image a dev stamp runs. The migrator creates the bucket.
var storageUser = builder.AddParameter("storage-user", "storage-local");
var storagePassword = builder.AddParameter("storage-password", "storage-local-secret", secret: true);

var storage = builder.AddContainer("storage", "rustfs/rustfs", "1.0.3")
    .WithHttpEndpoint(port: Port("storage"), targetPort: 9000, name: "api")
    .WithEnvironment("RUSTFS_ACCESS_KEY", storageUser)
    .WithEnvironment("RUSTFS_SECRET_KEY", storagePassword)
    .WithVolume($"{product}-storage-data", "/data")
    .WithLifetime(ContainerLifetime.Persistent);

var storageEndpoint = storage.GetEndpoint("api");

// The front ends' dev servers. The dashboard proxies /storage, so presigned URLs use its origin.
var adminPort = Port("admin_dev");
var dashboardPort = Port("app_dev");
// A plain string: an interpolated int inside WithEnvironment binds to Aspire's ReferenceExpression overload (CS0315).
var adminOrigin = $"http://localhost:{adminPort}";
var dashboardOrigin = $"http://localhost:{dashboardPort}";
var storagePublicEndpoint = dashboardOrigin;

// The platform's setting names (13-app-templates.md section 6.1), as a stamp sets them.
// PlatformConfiguration.cs maps them onto the options; local values only.
void AddPlatformSettings(IResourceBuilder<ProjectResource> project) => project
    .WithEnvironment("PLATFORM_ENVIRONMENT", "local")
    .WithEnvironment("S3_ENDPOINT", storageEndpoint)
    .WithEnvironment("S3_PUBLIC_ENDPOINT", storagePublicEndpoint)
    .WithEnvironment("S3_ACCESS_KEY", storageUser)
    .WithEnvironment("S3_SECRET_KEY", storagePassword);

// DB migrator: applies pending migrations, seeds the root admin (saas@trislab.com) and the demo tenants, then
// exits; the API waits for its completion so it never starts against an unmigrated DB. Dev-only passwords.
var migrator = builder.AddProject<Projects.App_DbMigrator>($"{appPrefix}-db-migrator")
    .WithReference(postgres)
    .WaitFor(postgres)
    .WaitFor(storage)
    .WithEnvironment("DATABASE_URL", postgres.Resource.ConnectionStringExpression)
    .WithEnvironment("SEED_ADMIN_PASSWORD", "123qweASD1qasw2#ED")
    .WithEnvironment("SEED_DEMO", "true")
    .WithArgs("apply", "--seed");
AddPlatformSettings(migrator);

// API Service. JWT_SIGNING_KEY and HANGFIRE_PASSWORD come from appsettings.Development.json; no SMTP_PASSWORD, so mail is off.
var api = builder.AddProject<Projects.App_Api>($"{appPrefix}-api")
    .WithReference(postgres)
    .WaitFor(postgres)
    .WaitFor(redis)
    .WaitForCompletion(migrator)
    .WithExternalHttpEndpoints()
    .WithEnvironment("DATABASE_URL", apiPgConnection)
    .WithEnvironment("REDIS_URL", redisConnectionString);
AddPlatformSettings(api);

// The admin console's web app, its BFF, as in the image: the same project as the dashboard's, with Bff__App=admin from
// its launch profile and a cache prefix of its own.
var adminWeb = builder.AddProject<Projects.App_Web>($"{appPrefix}-admin-web", launchProfileName: "admin")
    .WithReference(api)
    .WaitFor(api)
    .WaitFor(redis)
    .WithEnvironment("PLATFORM_ENVIRONMENT", "local")
    .WithEnvironment("API_UPSTREAM", api.GetEndpoint("https"))
    .WithEnvironment("STORAGE_UPSTREAM", storageEndpoint)
    .WithEnvironment("REDIS_URL", redisConnectionString)
    .WithEnvironment("CachingOptions__KeyPrefix", "admin")
    .WithEnvironment("PUBLIC_DEFAULT_TENANT", "root")
    .WithEnvironment("PUBLIC_DASHBOARD_URL", dashboardOrigin)
    // The impersonation handoff to the dashboard's BFF (D-46); a stamp derives it from PLATFORM_PUBLIC_URLS.
    .WithEnvironment("Bff__Impersonation__Targets__dashboard__RedeemUrl", dashboardOrigin + "/bff/impersonation/redeem")
    .WithEnvironment("Bff__Impersonation__Targets__dashboard__App", "dashboard");

// Admin console (React + Vite). Vite passes /api, /bff, /storage and /config.json to its web app.
builder.AddJavaScriptApp($"{appPrefix}-admin", "../../../clients/admin", "dev")
    .WithNpm()
    .WithReference(adminWeb)
    .WaitFor(adminWeb)
    .WithHttpEndpoint(port: adminPort, targetPort: adminPort, isProxied: false)
    .WithExternalHttpEndpoints()
    .WithEnvironment("WEB_UPSTREAM", adminWeb.GetEndpoint("http"));

// The dashboard's web app, its backend-for-frontend (BFF, D-46), as in the image: it keeps the session, forwards /api
// to the API with the session's token, and /storage to the storage. Vite's dev server passes /api, /bff, /storage and
// /config.json to it, so the browser holds only the BFF's cookie here too.
var dashboardWeb = builder.AddProject<Projects.App_Web>($"{appPrefix}-dashboard-web", launchProfileName: "dashboard")
    .WithReference(api)
    .WaitFor(api)
    .WaitFor(redis)
    .WithEnvironment("PLATFORM_ENVIRONMENT", "local")
    .WithEnvironment("API_UPSTREAM", api.GetEndpoint("https"))
    .WithEnvironment("STORAGE_UPSTREAM", storageEndpoint)
    .WithEnvironment("REDIS_URL", redisConnectionString)
    .WithEnvironment("CachingOptions__KeyPrefix", "dashboard")
    .WithEnvironment("PUBLIC_DEFAULT_TENANT", "root")
    .WithEnvironment("PUBLIC_DEMO_MODE", "true")
    // The pages of the admin console may post a handoff code to this BFF (D-46).
    .WithEnvironment("Bff__Impersonation__AllowedOrigins__0", adminOrigin);

// Tenant-facing dashboard (React + Vite, with SSE live feed)
builder.AddJavaScriptApp($"{appPrefix}-dashboard", "../../../clients/dashboard", "dev")
    .WithNpm()
    .WithReference(dashboardWeb)
    .WaitFor(dashboardWeb)
    .WithHttpEndpoint(port: dashboardPort, targetPort: dashboardPort, isProxied: false)
    .WithExternalHttpEndpoints()
    .WithEnvironment("WEB_UPSTREAM", dashboardWeb.GetEndpoint("http"));

// A persistent container gets a fixed name with the product's name. Aspire would otherwise suffix it with a hash of
// the AppHost's folder, so the main clone and each worktree would start their own set on the same host ports, and only
// the first set could start. With a fixed name every checkout reuses the same containers, as it already reuses the same
// volumes. Every container carries the compose project label, so Docker Desktop groups it with the product; compose
// itself only acts on containers it created, so `docker compose down` leaves these alone.
foreach (var container in builder.Resources.OfType<ContainerResource>().ToList())
{
    builder.CreateResourceBuilder(container).WithContainerRuntimeArgs("--label", $"com.docker.compose.project={product}");
    if (container.TryGetLastAnnotation<ContainerLifetimeAnnotation>(out var lifetime)
        && lifetime.Lifetime == ContainerLifetime.Persistent)
    {
        container.Annotations.Add(new ContainerNameAnnotation { Name = $"{product}-{container.Name}" });
    }
}

await builder.Build().RunAsync();

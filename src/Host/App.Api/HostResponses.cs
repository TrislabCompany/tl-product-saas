namespace App.Api;

/// <summary>What <c>GET /api/health/info</c> answers. Named, so the OpenAPI document and the front ends' types name it.</summary>
internal sealed record ApiInfo(string Name, string? Version, string? Environment);

/// <summary>What <c>GET /</c> answers.</summary>
internal sealed record Greeting(string Message);

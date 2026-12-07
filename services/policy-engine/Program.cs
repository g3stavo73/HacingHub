using HacingHub.PolicyEngine;

var builder = WebApplication.CreateBuilder(args);
var urls = Environment.GetEnvironmentVariable("POLICY_ENGINE_URL");
if (!string.IsNullOrWhiteSpace(urls))
{
    builder.WebHost.UseUrls(urls);
}

builder.Services.AddSingleton<ToolPolicyEvaluator>();
builder.Services.AddSingleton<GraphValidator>();

var app = builder.Build();

var token = Environment.GetEnvironmentVariable("POLICY_TOKEN");
if (!string.IsNullOrWhiteSpace(token))
{
    app.Use(async (context, next) =>
    {
        if (context.Request.Path != "/health" &&
            !string.Equals(context.Request.Headers["x-policy-token"], token, StringComparison.Ordinal))
        {
            context.Response.StatusCode = StatusCodes.Status401Unauthorized;
            await context.Response.WriteAsJsonAsync(new { error = new { code = "unauthorized", message = "Invalid policy token" } });
            return;
        }
        await next();
    });
}

app.MapGet("/health", () => Results.Ok(new
{
    ok = true,
    service = "hacinghub-policy-engine",
    version = "0.2.0",
    engine = ToolPolicyEvaluator.EngineName,
    graphEngine = GraphValidator.EngineName,
    runtime = Environment.Version.ToString(),
}));

app.MapPost("/v1/tools/decide", (ToolPolicyRequest request, ToolPolicyEvaluator evaluator) =>
    Results.Ok(evaluator.Evaluate(request)));

app.MapPost("/v1/graph/validate", (GraphValidationRequest request, GraphValidator validator) =>
    Results.Ok(validator.Validate(request)));

app.MapGet("/", () => Results.Ok(new
{
    service = "hacinghub-policy-engine",
    endpoints = new[] { "/health", "/v1/tools/decide", "/v1/graph/validate" },
}));

app.Run();

public partial class Program
{
}

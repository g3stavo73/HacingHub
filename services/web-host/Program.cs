using HacingHub.WebHost;

var apiOrigin = ResolveApiOrigin();
var webRoot = WebRoot.Resolve();
var builder = WebApplication.CreateBuilder(new WebApplicationOptions
{
    Args = args,
    WebRootPath = webRoot,
});
builder.WebHost.UseUrls(Environment.GetEnvironmentVariable("ASPNETCORE_URLS") ?? "http://0.0.0.0:12002");
builder.Services.AddSingleton(new BackendProxy(apiOrigin));
builder.Services.AddResponseCompression(options =>
{
    options.EnableForHttps = true;
    options.MimeTypes = new[]
    {
        "text/html",
        "text/css",
        "application/javascript",
        "application/json",
        "image/svg+xml",
    };
});

var app = builder.Build();

app.UseResponseCompression();
app.Use(async (context, next) =>
{
    context.Response.Headers["X-Content-Type-Options"] = "nosniff";
    context.Response.Headers["X-Frame-Options"] = "DENY";
    context.Response.Headers["Referrer-Policy"] = "strict-origin-when-cross-origin";
    context.Response.Headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()";
    await next();
});

app.Use(async (context, next) =>
{
    if (!BackendProxy.IsApiPath(context.Request.Path)
        && !context.Request.Path.StartsWithSegments("/assets"))
    {
        context.Response.Headers.CacheControl = "no-cache";
    }

    await next();
});

app.Use(async (context, next) =>
{
    if (!BackendProxy.IsApiPath(context.Request.Path))
    {
        await next();
        return;
    }

    var proxy = context.RequestServices.GetRequiredService<BackendProxy>();
    await proxy.ForwardAsync(context);
});

app.MapGet("/webhost/health", async (BackendProxy proxy) =>
{
    var api = await proxy.PingAsync();
    return Results.Json(new
    {
        ok = api.Online,
        service = "hacinghub-web-host",
        runtime = Environment.Version.ToString(),
        webRoot = WebRoot.Resolve(),
        apiOrigin = proxy.Origin.ToString(),
        apiOnline = api.Online,
        apiStatus = api.StatusCode,
        apiError = api.Error,
    });
});

app.UseDefaultFiles();
app.UseStaticFiles(new StaticFileOptions
{
    OnPrepareResponse = context =>
    {
        var path = context.Context.Request.Path.Value ?? string.Empty;
        context.Context.Response.Headers.CacheControl = path.StartsWith("/assets/", StringComparison.Ordinal)
            ? "public,max-age=31536000,immutable"
            : "no-cache";
    },
});
app.MapFallbackToFile("index.html");

app.Run();

static Uri ResolveApiOrigin()
{
    var raw = Environment.GetEnvironmentVariable("HACINGHUB_API_ORIGIN") ?? "http://127.0.0.1:12000";
    if (!Uri.TryCreate(raw, UriKind.Absolute, out var uri) || (uri.Scheme != "http" && uri.Scheme != "https"))
    {
        throw new InvalidOperationException("HACINGHUB_API_ORIGIN must be an absolute http or https URL");
    }

    return uri;
}

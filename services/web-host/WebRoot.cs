namespace HacingHub.WebHost;

public static class WebRoot
{
    public static string Resolve()
    {
        var configured = Environment.GetEnvironmentVariable("HACINGHUB_WEB_ROOT");
        if (!string.IsNullOrWhiteSpace(configured))
        {
            return Require(Path.GetFullPath(configured));
        }

        foreach (var start in new[] { AppContext.BaseDirectory, Directory.GetCurrentDirectory() })
        {
            var directory = new DirectoryInfo(start);
            for (var depth = 0; depth < 10 && directory is not null; depth++, directory = directory.Parent)
            {
                var candidate = Path.Combine(directory.FullName, "apps", "web", "dist");
                if (File.Exists(Path.Combine(candidate, "index.html")))
                {
                    return candidate;
                }
            }
        }

        throw new InvalidOperationException(
            "React build not found. Run `npm run build -w @hacinghub/web` or set HACINGHUB_WEB_ROOT to the built apps/web/dist directory.");
    }

    private static string Require(string path)
    {
        if (!File.Exists(Path.Combine(path, "index.html")))
        {
            throw new InvalidOperationException($"HACINGHUB_WEB_ROOT does not contain index.html: {path}");
        }

        return path;
    }
}

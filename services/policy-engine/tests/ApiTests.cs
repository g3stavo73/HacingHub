using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Mvc.Testing;
using Xunit;

namespace HacingHub.PolicyEngine.Tests;

public class ApiTests : IClassFixture<WebApplicationFactory<Program>>
{
    private readonly HttpClient _client;

    public ApiTests(WebApplicationFactory<Program> factory)
    {
        _client = factory.CreateClient();
    }

    [Fact]
    public async Task Health_ReturnsOk()
    {
        var response = await _client.GetAsync("/health");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        using var document = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        Assert.True(document.RootElement.TryGetProperty("engine", out _));
    }

    [Fact]
    public async Task ToolDecision_RequiresApprovalForHighSensitivity()
    {
        var payload = new
        {
            mode = "hybrid",
            allowedTools = new[] { "python_exec" },
            deniedTools = Array.Empty<string>(),
            preApprovedTools = Array.Empty<string>(),
            tool = new { slug = "python_exec", sensitivity = "high", requiresApproval = false, enabled = true },
            callCount = 0,
            maxCalls = 5,
            hasApproval = false,
        };
        var response = await _client.PostAsJsonAsync("/v1/tools/decide", payload);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        using var document = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        Assert.True(document.RootElement.GetProperty("allow").GetBoolean());
        Assert.True(document.RootElement.GetProperty("requiresApproval").GetBoolean());
    }

    [Fact]
    public async Task GraphValidation_RejectsBadGraph()
    {
        var payload = new
        {
            entryAgentKey = "a",
            agents = new[] { new { key = "a", name = "A", modelRecordId = "m", permissionMode = "hybrid", tools = Array.Empty<string>(), deniedTools = Array.Empty<string>() } },
            edges = new[] { new { from = "a", to = "ghost", kind = "delegate" } },
        };
        var response = await _client.PostAsJsonAsync("/v1/graph/validate", payload);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        using var document = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        Assert.False(document.RootElement.GetProperty("valid").GetBoolean());
    }
}

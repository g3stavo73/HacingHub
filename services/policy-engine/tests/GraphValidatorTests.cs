using HacingHub.PolicyEngine;
using Xunit;

namespace HacingHub.PolicyEngine.Tests;

public class GraphValidatorTests
{
    private static AgentNode Agent(string key, string mode = "hybrid", string[]? tools = null, string[]? denied = null) =>
        new(key, $"Agent {key}", $"mdl_{key}", mode, tools, denied);

    private static readonly GraphValidator Validator = new();

    [Fact]
    public void ValidGraph_Passes()
    {
        var result = Validator.Validate(new GraphValidationRequest(
            "a",
            new[] { Agent("a"), Agent("b") },
            new[] { new GraphEdge("a", "b", "delegate") }));
        Assert.True(result.Valid, string.Join(", ", result.Errors.Select(e => e.Code)));
        Assert.Empty(result.Errors);
    }

    [Fact]
    public void EmptyAgents_Fails()
    {
        var result = Validator.Validate(new GraphValidationRequest("a", Array.Empty<AgentNode>(), Array.Empty<GraphEdge>()));
        Assert.False(result.Valid);
        Assert.Contains(result.Errors, e => e.Code == "no_agents");
    }

    [Fact]
    public void DuplicateKeys_Fail()
    {
        var result = Validator.Validate(new GraphValidationRequest(
            "a",
            new[] { Agent("a"), Agent("a") },
            Array.Empty<GraphEdge>()));
        Assert.False(result.Valid);
        Assert.Contains(result.Errors, e => e.Code == "duplicate_key");
    }

    [Fact]
    public void UnknownEntry_Fails()
    {
        var result = Validator.Validate(new GraphValidationRequest(
            "missing",
            new[] { Agent("a") },
            Array.Empty<GraphEdge>()));
        Assert.False(result.Valid);
        Assert.Contains(result.Errors, e => e.Code == "unknown_entry");
    }

    [Fact]
    public void UnknownEdgeTarget_Fails()
    {
        var result = Validator.Validate(new GraphValidationRequest(
            "a",
            new[] { Agent("a") },
            new[] { new GraphEdge("a", "ghost", "delegate") }));
        Assert.False(result.Valid);
        Assert.Contains(result.Errors, e => e.Code == "unknown_edge_target");
    }

    [Fact]
    public void SelfEdge_Fails()
    {
        var result = Validator.Validate(new GraphValidationRequest(
            "a",
            new[] { Agent("a") },
            new[] { new GraphEdge("a", "a", "delegate") }));
        Assert.False(result.Valid);
        Assert.Contains(result.Errors, e => e.Code == "self_edge");
    }

    [Fact]
    public void ToolConflict_Fails()
    {
        var result = Validator.Validate(new GraphValidationRequest(
            "a",
            new[] { Agent("a", tools: new[] { "calculator" }, denied: new[] { "calculator" }) },
            Array.Empty<GraphEdge>()));
        Assert.False(result.Valid);
        Assert.Contains(result.Errors, e => e.Code == "tool_conflict");
    }

    [Fact]
    public void BadPermissionMode_Fails()
    {
        var result = Validator.Validate(new GraphValidationRequest(
            "a",
            new[] { Agent("a", mode: "free_for_all") },
            Array.Empty<GraphEdge>()));
        Assert.False(result.Valid);
        Assert.Contains(result.Errors, e => e.Code == "bad_mode");
    }
}

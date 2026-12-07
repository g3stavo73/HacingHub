using HacingHub.PolicyEngine;
using Xunit;

namespace HacingHub.PolicyEngine.Tests;

public class ToolPolicyTests
{
    private static ToolDescriptor Tool(string sensitivity = "low", bool requiresApproval = false, bool enabled = true) =>
        new("web_search", sensitivity, requiresApproval, enabled);

    private static ToolPolicyRequest Request(
        string mode = "hybrid",
        string[]? allowed = null,
        string[]? denied = null,
        string[]? preApproved = null,
        ToolDescriptor? tool = null,
        int callCount = 0,
        int maxCalls = 10,
        bool hasApproval = false) =>
        new(mode, allowed, denied, preApproved, tool ?? Tool(), callCount, maxCalls, hasApproval);

    private static readonly ToolPolicyEvaluator Evaluator = new();

    [Fact]
    public void DisabledTool_IsDenied()
    {
        var decision = Evaluator.Evaluate(Request(tool: Tool(enabled: false)));
        Assert.False(decision.Allow);
        Assert.Contains("disabled", decision.Reason);
    }

    [Fact]
    public void DeniedTool_IsDenied()
    {
        var decision = Evaluator.Evaluate(Request(denied: new[] { "web_search" }));
        Assert.False(decision.Allow);
        Assert.Contains("denied", decision.Reason);
    }

    [Fact]
    public void ExhaustedBudget_IsDenied()
    {
        var decision = Evaluator.Evaluate(Request(callCount: 10, maxCalls: 10));
        Assert.False(decision.Allow);
        Assert.Contains("budget", decision.Reason);
        Assert.Equal(0, decision.RemainingCalls);
    }

    [Fact]
    public void UserDefinedMode_RequiresAllowlist()
    {
        var decision = Evaluator.Evaluate(Request(mode: "user_defined", allowed: new[] { "calculator" }));
        Assert.False(decision.Allow);
        Assert.Contains("allowlist", decision.Reason);
    }

    [Fact]
    public void UserDefinedMode_AllowsListedTool()
    {
        var decision = Evaluator.Evaluate(Request(mode: "user_defined", allowed: new[] { "web_search" }));
        Assert.True(decision.Allow);
        Assert.False(decision.RequiresApproval);
    }

    [Fact]
    public void AgentDecidesMode_AllowsListedLowRiskTool()
    {
        var decision = Evaluator.Evaluate(Request(mode: "agent_decides", allowed: new[] { "web_search" }));
        Assert.True(decision.Allow);
        Assert.False(decision.RequiresApproval);
    }

    [Fact]
    public void AgentDecidesMode_DeniesUnlistedTool()
    {
        var decision = Evaluator.Evaluate(Request(mode: "agent_decides", allowed: new[] { "calculator" }));
        Assert.False(decision.Allow);
        Assert.Contains("allowlist", decision.Reason);
    }

    [Fact]
    public void HybridMode_DeniesUnlistedTool()
    {
        var decision = Evaluator.Evaluate(Request(mode: "hybrid", allowed: new[] { "calculator" }));
        Assert.False(decision.Allow);
        Assert.Contains("allowlist", decision.Reason);
    }

    [Fact]
    public void HighSensitivity_RequiresApproval_EvenWhenNotFlagged()
    {
        var decision = Evaluator.Evaluate(Request(allowed: new[] { "web_search" }, tool: Tool("high")));
        Assert.True(decision.Allow);
        Assert.True(decision.RequiresApproval);
    }

    [Fact]
    public void PreApprovedTool_SkipsApproval()
    {
        var decision = Evaluator.Evaluate(Request(allowed: new[] { "web_search" }, tool: Tool("high"), preApproved: new[] { "web_search" }));
        Assert.True(decision.Allow);
        Assert.False(decision.RequiresApproval);
    }

    [Fact]
    public void ExistingApproval_SkipsApproval()
    {
        var decision = Evaluator.Evaluate(Request(allowed: new[] { "web_search" }, tool: Tool("high"), hasApproval: true));
        Assert.True(decision.Allow);
        Assert.False(decision.RequiresApproval);
        Assert.Contains("granted", decision.Reason);
    }

    [Fact]
    public void UnknownMode_IsDenied()
    {
        var decision = Evaluator.Evaluate(Request(mode: "anything"));
        Assert.False(decision.Allow);
        Assert.Contains("permission mode", decision.Reason);
    }

    [Fact]
    public void RemainingCalls_IsClampedAtZero()
    {
        var decision = Evaluator.Evaluate(Request(callCount: 99, maxCalls: 5));
        Assert.Equal(0, decision.RemainingCalls);
    }
}

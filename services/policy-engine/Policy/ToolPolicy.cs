namespace HacingHub.PolicyEngine;

public sealed record ToolDescriptor(
    string Slug,
    string Sensitivity,
    bool RequiresApproval,
    bool Enabled);

public sealed record ToolPolicyRequest(
    string Mode,
    string[]? AllowedTools,
    string[]? DeniedTools,
    string[]? PreApprovedTools,
    ToolDescriptor Tool,
    int CallCount,
    int MaxCalls,
    bool HasApproval);

public sealed record ToolPolicyDecision(
    bool Allow,
    bool RequiresApproval,
    string Reason,
    string Engine,
    int RemainingCalls);

public sealed class ToolPolicyEvaluator
{
    public const string EngineName = "dotnet-policy-v1";

    private static readonly HashSet<string> Modes = new(StringComparer.Ordinal)
    {
        "user_defined",
        "agent_decides",
        "hybrid",
    };

    public ToolPolicyDecision Evaluate(ToolPolicyRequest request)
    {
        ArgumentNullException.ThrowIfNull(request);
        ArgumentNullException.ThrowIfNull(request.Tool);

        var allowed = request.AllowedTools ?? Array.Empty<string>();
        var denied = request.DeniedTools ?? Array.Empty<string>();
        var preApproved = request.PreApprovedTools ?? Array.Empty<string>();
        var slug = request.Tool.Slug ?? string.Empty;
        var remaining = Math.Max(0, request.MaxCalls - request.CallCount);

        if (!Modes.Contains(request.Mode))
        {
            return Deny($"Unknown permission mode: {request.Mode}", remaining);
        }

        if (!request.Tool.Enabled)
        {
            return Deny("Tool is disabled in settings", remaining);
        }

        if (denied.Contains(slug, StringComparer.Ordinal))
        {
            return Deny("Tool is explicitly denied for this agent", remaining);
        }

        if (remaining <= 0)
        {
            return Deny("Tool call budget exhausted", remaining);
        }

        if (!allowed.Contains(slug, StringComparer.Ordinal))
        {
            return Deny("Tool is not in the agent allowlist", remaining);
        }

        var highSensitivity = string.Equals(
            request.Tool.Sensitivity,
            "high",
            StringComparison.OrdinalIgnoreCase);
        var needsApproval = request.Tool.RequiresApproval || highSensitivity;
        if (needsApproval && !preApproved.Contains(slug, StringComparer.Ordinal) && !request.HasApproval)
        {
            return new ToolPolicyDecision(
                Allow: true,
                RequiresApproval: true,
                Reason: "Sensitive tool requires explicit approval",
                Engine: EngineName,
                RemainingCalls: remaining);
        }

        var reason = preApproved.Contains(slug, StringComparer.Ordinal)
            ? "Pre-approved for this agent"
            : needsApproval
                ? "Approval already granted"
                : "Allowed by agent permission mode";

        return new ToolPolicyDecision(
            Allow: true,
            RequiresApproval: false,
            Reason: reason,
            Engine: EngineName,
            RemainingCalls: remaining);
    }

    private static ToolPolicyDecision Deny(string reason, int remaining) =>
        new(Allow: false, RequiresApproval: false, Reason: reason, Engine: EngineName, RemainingCalls: remaining);
}

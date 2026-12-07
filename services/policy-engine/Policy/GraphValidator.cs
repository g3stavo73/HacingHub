namespace HacingHub.PolicyEngine;

public sealed record AgentNode(
    string Key,
    string Name,
    string ModelRecordId,
    string PermissionMode,
    string[]? Tools,
    string[]? DeniedTools);

public sealed record GraphEdge(string From, string To, string Kind);

public sealed record GraphValidationRequest(
    string EntryAgentKey,
    AgentNode[]? Agents,
    GraphEdge[]? Edges);

public sealed record ValidationIssue(string Code, string Message, string? Path);

public sealed record GraphValidationResult(bool Valid, ValidationIssue[] Errors);

public sealed class GraphValidator
{
    public const string EngineName = "dotnet-graph-v1";

    private static readonly HashSet<string> EdgeKinds = new(StringComparer.Ordinal)
    {
        "delegate",
        "inform",
        "review",
    };

    private static readonly HashSet<string> Modes = new(StringComparer.Ordinal)
    {
        "user_defined",
        "agent_decides",
        "hybrid",
    };

    public GraphValidationResult Validate(GraphValidationRequest request)
    {
        ArgumentNullException.ThrowIfNull(request);
        var errors = new List<ValidationIssue>();
        var agents = request.Agents ?? Array.Empty<AgentNode>();
        var edges = request.Edges ?? Array.Empty<GraphEdge>();

        if (agents.Length == 0)
        {
            errors.Add(new ValidationIssue("no_agents", "At least one agent is required", "agents"));
            return new GraphValidationResult(false, errors.ToArray());
        }

        var keys = new HashSet<string>(StringComparer.Ordinal);
        for (var index = 0; index < agents.Length; index += 1)
        {
            var agent = agents[index];
            var path = $"agents[{index}]";
            if (string.IsNullOrWhiteSpace(agent.Key))
            {
                errors.Add(new ValidationIssue("blank_key", "Agent key is required", $"{path}.key"));
                continue;
            }
            if (!keys.Add(agent.Key))
            {
                errors.Add(new ValidationIssue("duplicate_key", $"Duplicate agent key: {agent.Key}", $"{path}.key"));
            }
            if (string.IsNullOrWhiteSpace(agent.Name))
            {
                errors.Add(new ValidationIssue("blank_name", "Agent name is required", $"{path}.name"));
            }
            if (string.IsNullOrWhiteSpace(agent.ModelRecordId))
            {
                errors.Add(new ValidationIssue("missing_model", "Agent modelRecordId is required", $"{path}.modelRecordId"));
            }
            if (!Modes.Contains(agent.PermissionMode))
            {
                errors.Add(new ValidationIssue("bad_mode", $"Unknown permission mode: {agent.PermissionMode}", $"{path}.permissionMode"));
            }
            var tools = agent.Tools ?? Array.Empty<string>();
            var denied = agent.DeniedTools ?? Array.Empty<string>();
            if (tools.Intersect(denied, StringComparer.Ordinal).Any())
            {
                errors.Add(new ValidationIssue("tool_conflict", "A tool cannot be both allowed and denied", $"{path}.tools"));
            }
        }

        if (string.IsNullOrWhiteSpace(request.EntryAgentKey))
        {
            errors.Add(new ValidationIssue("missing_entry", "entryAgentKey is required", "entryAgentKey"));
        }
        else if (!keys.Contains(request.EntryAgentKey))
        {
            errors.Add(new ValidationIssue("unknown_entry", $"Entry agent does not exist: {request.EntryAgentKey}", "entryAgentKey"));
        }

        for (var index = 0; index < edges.Length; index += 1)
        {
            var edge = edges[index];
            var path = $"edges[{index}]";
            if (!keys.Contains(edge.From))
            {
                errors.Add(new ValidationIssue("unknown_edge_source", $"Edge source does not exist: {edge.From}", $"{path}.from"));
            }
            if (!keys.Contains(edge.To))
            {
                errors.Add(new ValidationIssue("unknown_edge_target", $"Edge target does not exist: {edge.To}", $"{path}.to"));
            }
            if (string.Equals(edge.From, edge.To, StringComparison.Ordinal))
            {
                errors.Add(new ValidationIssue("self_edge", "Self edges are not allowed", path));
            }
            if (!EdgeKinds.Contains(edge.Kind))
            {
                errors.Add(new ValidationIssue("bad_edge_kind", $"Unknown edge kind: {edge.Kind}", $"{path}.kind"));
            }
        }

        return new GraphValidationResult(errors.Count == 0, errors.ToArray());
    }
}

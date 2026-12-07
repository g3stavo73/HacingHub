<?php

declare(strict_types=1);

namespace HacingHub;

final class GatewayError extends \RuntimeException
{
    public function __construct(
        public readonly string $errorCode,
        string $message,
        public readonly int $statusCode = 502,
        public readonly bool $retryable = false,
    ) {
        parent::__construct($message);
    }
}

function json_body(): array
{
    $length = (int) ($_SERVER['CONTENT_LENGTH'] ?? 0);
    if ($length > 2_000_000) {
        throw new GatewayError('payload_too_large', 'Request body exceeds 2MB', 413);
    }
    $raw = file_get_contents('php://input');
    if ($raw === false || trim($raw) === '') {
        throw new GatewayError('bad_request', 'Request body is required', 400);
    }
    try {
        $decoded = json_decode($raw, true, 64, JSON_THROW_ON_ERROR);
    } catch (\JsonException $exception) {
        throw new GatewayError('bad_request', 'Invalid JSON: ' . $exception->getMessage(), 400);
    }
    if (!is_array($decoded)) {
        throw new GatewayError('bad_request', 'JSON body must be an object', 400);
    }
    return $decoded;
}

function send_json(int $status, array $body): void
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($body, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
}

function require_gateway_token(): void
{
    $expected = getenv('GATEWAY_TOKEN') ?: '';
    if ($expected === '') {
        return;
    }
    $provided = $_SERVER['HTTP_X_GATEWAY_TOKEN'] ?? '';
    if (!hash_equals($expected, (string) $provided)) {
        throw new GatewayError('unauthorized', 'Invalid gateway token', 401);
    }
}

function envelope(array $body): array
{
    $provider = $body['provider'] ?? null;
    $request = $body['request'] ?? null;
    if (!is_array($provider) || !is_array($request)) {
        throw new GatewayError('bad_request', 'provider and request objects are required', 400);
    }
    $kind = (string) ($provider['kind'] ?? '');
    if (!in_array($kind, ['ollama', 'openai'], true)) {
        throw new GatewayError('bad_request', 'Unsupported adapter kind: ' . $kind, 400);
    }
    $baseUrl = (string) ($provider['baseUrl'] ?? '');
    if ($baseUrl === '') {
        $baseUrl = $kind === 'ollama' ? 'http://127.0.0.1:11434' : 'https://api.openai.com/v1';
    }
    $allowPrivate = $kind === 'ollama'
        ? ($provider['config']['allowPrivate'] ?? true)
        : ($provider['config']['allowPrivate'] ?? false);
    assert_safe_url($baseUrl, (bool) $allowPrivate);
    return [
        'kind' => $kind,
        'baseUrl' => rtrim($baseUrl, '/'),
        'apiKey' => (string) ($provider['apiKey'] ?? ''),
        'headers' => is_array($provider['headers'] ?? null) ? $provider['headers'] : [],
        'config' => is_array($provider['config'] ?? null) ? $provider['config'] : [],
        'request' => $request,
    ];
}

function assert_safe_url(string $url, bool $allowPrivate): void
{
    $parts = parse_url($url);
    if (!is_array($parts) || !isset($parts['scheme'], $parts['host'])) {
        throw new GatewayError('bad_request', 'Provider baseUrl must be an absolute URL', 400);
    }
    if (!in_array(strtolower($parts['scheme']), ['http', 'https'], true)) {
        throw new GatewayError('bad_request', 'Only http and https URLs are allowed', 400);
    }
    $host = strtolower($parts['host']);
    if (in_array($host, ['localhost', 'metadata.google.internal'], true)) {
        if (!$allowPrivate) {
            throw new GatewayError('blocked_host', 'Private hosts are blocked for this adapter', 400);
        }
        return;
    }
    $addresses = [];
    if (filter_var($host, FILTER_VALIDATE_IP)) {
        $addresses[] = $host;
    } else {
        $resolved = gethostbynamel($host);
        if (is_array($resolved)) {
            $addresses = $resolved;
        }
        $aaaa = @dns_get_record($host, DNS_AAAA);
        if (is_array($aaaa)) {
            foreach ($aaaa as $record) {
                if (isset($record['ipv6'])) {
                    $addresses[] = $record['ipv6'];
                }
            }
        }
    }
    if ($addresses === []) {
        throw new GatewayError('dns_error', 'Provider host did not resolve', 400);
    }
    foreach ($addresses as $address) {
        $public = filter_var(
            $address,
            FILTER_VALIDATE_IP,
            FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE
        );
        if ($public === false && !$allowPrivate) {
            throw new GatewayError('blocked_host', 'Provider host resolves to a private address', 400);
        }
    }
}

function build_headers(array $provider): array
{
    $headers = ['Content-Type: application/json', 'Accept: application/json, text/event-stream'];
    foreach ($provider['headers'] as $name => $value) {
        if (is_string($name) && is_string($value)) {
            $headers[] = $name . ': ' . $value;
        }
    }
    if ($provider['kind'] === 'openai' && $provider['apiKey'] !== '') {
        $headers[] = 'Authorization: Bearer ' . $provider['apiKey'];
    }
    return $headers;
}

function build_ollama_payload(array $request, bool $stream): array
{
    $options = [];
    if (isset($request['temperature'])) {
        $options['temperature'] = $request['temperature'];
    }
    if (isset($request['topP'])) {
        $options['top_p'] = $request['topP'];
    }
    if (isset($request['maxTokens'])) {
        $options['num_predict'] = $request['maxTokens'];
    }
    if (!empty($request['stop'])) {
        $options['stop'] = array_values($request['stop']);
    }
    return [
        'model' => (string) ($request['model'] ?? ''),
        'messages' => array_values($request['messages'] ?? []),
        'stream' => $stream,
        'options' => $options,
    ];
}

function build_openai_payload(array $request, bool $stream, array $config): array
{
    $payload = [
        'model' => (string) ($request['model'] ?? ''),
        'messages' => array_values($request['messages'] ?? []),
        'stream' => $stream,
    ];
    if (isset($request['temperature'])) {
        $payload['temperature'] = $request['temperature'];
    }
    if (isset($request['topP'])) {
        $payload['top_p'] = $request['topP'];
    }
    if (isset($request['maxTokens'])) {
        $payload['max_tokens'] = $request['maxTokens'];
    }
    if (!empty($request['stop'])) {
        $payload['stop'] = array_values($request['stop']);
    }
    if ($stream && ($config['supportsStreamUsage'] ?? true)) {
        $payload['stream_options'] = ['include_usage' => true];
    }
    return $payload;
}

function normalize_ollama_usage(array $json): ?array
{
    if (!isset($json['prompt_eval_count']) && !isset($json['eval_count'])) {
        return null;
    }
    $input = (int) ($json['prompt_eval_count'] ?? 0);
    $output = (int) ($json['eval_count'] ?? 0);
    return ['inputTokens' => $input, 'outputTokens' => $output, 'totalTokens' => $input + $output];
}

function normalize_openai_usage(?array $usage): ?array
{
    if (!is_array($usage)) {
        return null;
    }
    $input = (int) ($usage['prompt_tokens'] ?? 0);
    $output = (int) ($usage['completion_tokens'] ?? 0);
    return [
        'inputTokens' => $input,
        'outputTokens' => $output,
        'totalTokens' => (int) ($usage['total_tokens'] ?? ($input + $output)),
    ];
}

function normalize_ollama_response(array $json): array
{
    $content = (string) ($json['message']['content'] ?? '');
    $usage = normalize_ollama_usage($json);
    return [
        'content' => $content,
        'usage' => $usage,
        'usageEstimated' => $usage === null,
        'finishReason' => (string) ($json['done_reason'] ?? ($json['done'] ?? false ? 'stop' : 'unknown')),
    ];
}

function normalize_openai_response(array $json): array
{
    $content = $json['choices'][0]['message']['content'] ?? '';
    if (is_array($content)) {
        $content = implode('', array_map(static fn ($part) => is_array($part) ? (string) ($part['text'] ?? '') : (string) $part, $content));
    }
    $usage = normalize_openai_usage($json['usage'] ?? null);
    return [
        'content' => (string) $content,
        'usage' => $usage,
        'usageEstimated' => $usage === null,
        'finishReason' => $json['choices'][0]['finish_reason'] ?? null,
    ];
}

function chat_endpoint(array $provider): array
{
    return $provider['kind'] === 'ollama'
        ? ['url' => $provider['baseUrl'] . '/api/chat', 'payload' => build_ollama_payload($provider['request'], false)]
        : ['url' => $provider['baseUrl'] . '/chat/completions', 'payload' => build_openai_payload($provider['request'], false, $provider['config'])];
}

function models_endpoint(array $provider): string
{
    return $provider['kind'] === 'ollama'
        ? $provider['baseUrl'] . '/api/tags'
        : $provider['baseUrl'] . '/models';
}

function curl_json(string $url, array $headers, ?array $payload, int $timeoutMs): array
{
    $ch = curl_init($url);
    $options = [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT_MS => $timeoutMs,
        CURLOPT_CONNECTTIMEOUT_MS => 5000,
        CURLOPT_HTTPHEADER => $headers,
        CURLOPT_FOLLOWLOCATION => false,
    ];
    if ($payload !== null) {
        $options[CURLOPT_POST] = true;
        $options[CURLOPT_POSTFIELDS] = json_encode($payload, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    }
    curl_setopt_array($ch, $options);
    $raw = curl_exec($ch);
    if ($raw === false) {
        $message = curl_error($ch);
        curl_close($ch);
        throw new GatewayError('network_error', 'Network error: ' . $message, 502, true);
    }
    $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    curl_close($ch);
    if ($status >= 400) {
        throw new GatewayError(
            $status === 429 ? 'rate_limited' : ($status === 401 || $status === 403 ? 'auth_failed' : 'provider_error'),
            'Provider HTTP ' . $status . ': ' . substr((string) $raw, 0, 400),
            $status,
            $status === 429 || $status >= 500
        );
    }
    $decoded = json_decode((string) $raw, true);
    if (!is_array($decoded)) {
        throw new GatewayError('invalid_response', 'Provider returned non-JSON response', 502, true);
    }
    return $decoded;
}

function chat(array $provider): array
{
    $endpoint = chat_endpoint($provider);
    $json = curl_json($endpoint['url'], build_headers($provider), $endpoint['payload'], 120_000);
    return $provider['kind'] === 'ollama'
        ? normalize_ollama_response($json)
        : normalize_openai_response($json);
}

function list_models(array $provider): array
{
    $json = curl_json(models_endpoint($provider), build_headers($provider), null, 30_000);
    if ($provider['kind'] === 'ollama') {
        $models = [];
        foreach (($json['models'] ?? []) as $model) {
            if (!is_array($model) || !isset($model['name'])) {
                continue;
            }
            $models[] = [
                'modelId' => (string) $model['name'],
                'displayName' => (string) ($model['name'] ?? ''),
                'metadata' => ['details' => $model['details'] ?? []],
            ];
        }
        return $models;
    }
    $models = [];
    foreach (($json['data'] ?? []) as $model) {
        if (!is_array($model) || !isset($model['id'])) {
            continue;
        }
        $models[] = [
            'modelId' => (string) $model['id'],
            'displayName' => (string) ($model['id'] ?? ''),
            'metadata' => ['ownedBy' => $model['owned_by'] ?? null],
        ];
    }
    return $models;
}

function test_provider(array $provider): array
{
    $started = microtime(true);
    $models = list_models($provider);
    return [
        'ok' => true,
        'latencyMs' => (int) round((microtime(true) - $started) * 1000),
        'detail' => 'Reachable; ' . count($models) . ' models reported',
    ];
}

/**
 * Streams canonical events. The emitter is injectable so the test suite can
 * assert the event sequence without HTTP.
 */
function stream_chat(array $provider, ?callable $emit = null): void
{
    $emit ??= static function (array $event): void {
        echo 'data: ' . json_encode($event, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE) . "\n\n";
        if (function_exists('ob_flush')) {
            @ob_flush();
        }
        flush();
    };

    $isOllama = $provider['kind'] === 'ollama';
    $url = $isOllama ? $provider['baseUrl'] . '/api/chat' : $provider['baseUrl'] . '/chat/completions';
    $payload = $isOllama
        ? build_ollama_payload($provider['request'], true)
        : build_openai_payload($provider['request'], true, $provider['config']);

    $buffer = '';
    $content = '';
    $usage = null;
    $finish = null;
    $errorBody = '';
    $status = 0;

    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => json_encode($payload, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE),
        CURLOPT_HTTPHEADER => build_headers($provider),
        CURLOPT_TIMEOUT_MS => 300_000,
        CURLOPT_CONNECTTIMEOUT_MS => 5000,
        CURLOPT_FOLLOWLOCATION => false,
        CURLOPT_WRITEFUNCTION => function ($handle, string $chunk) use (
            &$buffer,
            &$content,
            &$usage,
            &$finish,
            &$errorBody,
            &$status,
            $emit,
            $isOllama
        ): int {
            $status = (int) curl_getinfo($handle, CURLINFO_RESPONSE_CODE);
            if ($status >= 400) {
                $errorBody .= $chunk;
                return strlen($chunk);
            }
            $buffer .= $chunk;
            while (($position = strpos($buffer, "\n")) !== false) {
                $line = trim(substr($buffer, 0, $position));
                $buffer = substr($buffer, $position + 1);
                if ($line === '') {
                    continue;
                }
                if (!$isOllama) {
                    if (!str_starts_with($line, 'data:')) {
                        continue;
                    }
                    $payloadLine = trim(substr($line, 5));
                    if ($payloadLine === '[DONE]') {
                        continue;
                    }
                    $json = json_decode($payloadLine, true);
                    if (!is_array($json)) {
                        continue;
                    }
                    $delta = $json['choices'][0]['delta']['content'] ?? '';
                    if (is_string($delta) && $delta !== '') {
                        $content .= $delta;
                        $emit(['type' => 'text', 'text' => $delta]);
                    }
                    if (isset($json['usage'])) {
                        $usage = normalize_openai_usage($json['usage']);
                    }
                    if (isset($json['choices'][0]['finish_reason'])) {
                        $finish = $json['choices'][0]['finish_reason'];
                    }
                } else {
                    $json = json_decode($line, true);
                    if (!is_array($json)) {
                        continue;
                    }
                    $delta = $json['message']['content'] ?? '';
                    if (is_string($delta) && $delta !== '') {
                        $content .= $delta;
                        $emit(['type' => 'text', 'text' => $delta]);
                    }
                    if (!empty($json['done'])) {
                        $usage = normalize_ollama_usage($json);
                        $finish = $json['done_reason'] ?? 'stop';
                    }
                }
            }
            return strlen($chunk);
        },
    ]);
    $executed = curl_exec($ch);
    if ($executed === false) {
        $message = curl_error($ch);
        curl_close($ch);
        throw new GatewayError('network_error', 'Network error: ' . $message, 502, true);
    }
    $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    curl_close($ch);
    if ($status >= 400) {
        throw new GatewayError('provider_error', 'Provider HTTP ' . $status . ': ' . substr($errorBody, 0, 400), $status, $status === 429 || $status >= 500);
    }
    if ($usage !== null) {
        $emit(['type' => 'usage', 'usage' => $usage]);
    }
    $emit(['type' => 'finish', 'reason' => $finish]);
    $emit([
        'type' => 'done',
        'result' => [
            'content' => $content,
            'usage' => $usage,
            'usageEstimated' => $usage === null,
            'finishReason' => $finish,
        ],
    ]);
}

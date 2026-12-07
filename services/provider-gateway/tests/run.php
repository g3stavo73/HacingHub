<?php

declare(strict_types=1);

require_once __DIR__ . '/../src/Gateway.php';

use function HacingHub\assert_safe_url;
use function HacingHub\build_ollama_payload;
use function HacingHub\build_openai_payload;
use function HacingHub\chat;
use function HacingHub\envelope;
use function HacingHub\list_models;
use function HacingHub\normalize_ollama_response;
use function HacingHub\normalize_openai_response;
use function HacingHub\stream_chat;
use function HacingHub\test_provider;

$failures = 0;
$checks = 0;

function check(bool $condition, string $label): void
{
    global $failures, $checks;
    $checks += 1;
    if ($condition) {
        echo "  ok   {$label}\n";
    } else {
        $failures += 1;
        echo "  FAIL {$label}\n";
    }
}

function check_same(mixed $expected, mixed $actual, string $label): void
{
    check($expected === $actual, $label . ' (expected ' . json_encode($expected) . ', got ' . json_encode($actual) . ')');
}

function start_server(string $script, int $port): int
{
    $command = sprintf(
        '%s -S 127.0.0.1:%d %s > /dev/null 2>&1 & echo $!',
        escapeshellarg(PHP_BINARY),
        $port,
        escapeshellarg($script)
    );
    $pid = (int) trim((string) shell_exec($command));
    usleep(600_000);
    return $pid;
}

function stop_server(int $pid): void
{
    if ($pid > 0) {
        @exec('kill ' . $pid . ' > /dev/null 2>&1');
    }
}

$mockPort = (int) (getenv('HACINGHUB_TEST_MOCK_PORT') ?: 13200);
$gatewayPort = (int) (getenv('HACINGHUB_TEST_GATEWAY_PORT') ?: 13201);
$mockPid = start_server(__DIR__ . '/mock-provider.php', $mockPort);
$gatewayPid = start_server(__DIR__ . '/../public/index.php', $gatewayPort);
register_shutdown_function(static function () use ($mockPid, $gatewayPid): void {
    stop_server($mockPid);
    stop_server($gatewayPid);
});

echo "Unit: request building\n";
$ollamaPayload = build_ollama_payload([
    'model' => 'llama3.2',
    'messages' => [['role' => 'user', 'content' => 'hi']],
    'temperature' => 0.2,
    'topP' => 0.9,
    'maxTokens' => 64,
    'stop' => ['END'],
], false);
check_same('llama3.2', $ollamaPayload['model'], 'ollama model');
check_same(false, $ollamaPayload['stream'], 'ollama stream flag');
check_same(64, $ollamaPayload['options']['num_predict'], 'ollama num_predict mapping');
check_same(['END'], $ollamaPayload['options']['stop'], 'ollama stop mapping');

$openAiPayload = build_openai_payload([
    'model' => 'gpt-test',
    'messages' => [['role' => 'user', 'content' => 'hi']],
    'temperature' => 0.1,
    'maxTokens' => 32,
], true, []);
check_same(32, $openAiPayload['max_tokens'], 'openai max_tokens mapping');
check_same(true, $openAiPayload['stream'], 'openai stream flag');
check_same(['include_usage' => true], $openAiPayload['stream_options'], 'openai stream usage option');

echo "Unit: response normalization\n";
$ollama = normalize_ollama_response([
    'message' => ['content' => 'hello'],
    'done' => true,
    'done_reason' => 'stop',
    'prompt_eval_count' => 5,
    'eval_count' => 3,
]);
check_same('hello', $ollama['content'], 'ollama content');
check_same(5, $ollama['usage']['inputTokens'], 'ollama input tokens');
check_same(3, $ollama['usage']['outputTokens'], 'ollama output tokens');
check_same(false, $ollama['usageEstimated'], 'ollama usage is reported');

$openAi = normalize_openai_response([
    'choices' => [['message' => ['content' => 'world'], 'finish_reason' => 'stop']],
    'usage' => ['prompt_tokens' => 8, 'completion_tokens' => 2, 'total_tokens' => 10],
]);
check_same('world', $openAi['content'], 'openai content');
check_same(10, $openAi['usage']['totalTokens'], 'openai total tokens');

echo "Unit: SSRF guard\n";
$blocked = false;
try {
    assert_safe_url('http://127.0.0.1:11434', false);
} catch (\HacingHub\GatewayError) {
    $blocked = true;
}
check($blocked, 'private address blocked when allowPrivate is false');
assert_safe_url('http://127.0.0.1:11434', true);
check(true, 'private address allowed for local Ollama when opted in');

echo "Integration: real HTTP against mock upstream\n";
$provider = envelope([
    'provider' => ['kind' => 'ollama', 'baseUrl' => 'http://127.0.0.1:' . $mockPort, 'config' => ['allowPrivate' => true]],
    'request' => ['model' => 'llama3.2', 'messages' => [['role' => 'user', 'content' => 'hi']]],
]);
$result = chat($provider);
check_same('Hello from Ollama', $result['content'], 'ollama chat via cURL');
check_same(11, $result['usage']['totalTokens'], 'ollama chat usage');

$models = list_models($provider);
check_same(1, count($models), 'ollama model discovery');
check_same('llama3.2:latest', $models[0]['modelId'], 'ollama model id');

$test = test_provider($provider);
check($test['ok'] === true, 'ollama test endpoint');

$events = [];
stream_chat($provider, static function (array $event) use (&$events): void {
    $events[] = $event;
});
$types = array_column($events, 'type');
check(in_array('text', $types, true), 'ollama stream emitted text');
check(in_array('done', $types, true), 'ollama stream emitted done');
$done = null;
foreach ($events as $event) {
    if ($event['type'] === 'done') {
        $done = $event['result'];
    }
}
check_same('Hello from Ollama', $done['content'] ?? null, 'ollama stream assembled content');
check_same(11, $done['usage']['totalTokens'] ?? null, 'ollama stream usage');

$openAiProvider = envelope([
    'provider' => ['kind' => 'openai', 'baseUrl' => 'http://127.0.0.1:' . $mockPort, 'config' => ['allowPrivate' => true]],
    'request' => ['model' => 'mock-gpt', 'messages' => [['role' => 'user', 'content' => 'hi']]],
]);
$openAiResult = chat($openAiProvider);
check_same('Hello from OpenAI', $openAiResult['content'], 'openai chat via cURL');
$openAiModels = list_models($openAiProvider);
check_same('mock-gpt', $openAiModels[0]['modelId'], 'openai model discovery');
$openAiEvents = [];
stream_chat($openAiProvider, static function (array $event) use (&$openAiEvents): void {
    $openAiEvents[] = $event;
});
$openAiDone = null;
foreach ($openAiEvents as $event) {
    if ($event['type'] === 'done') {
        $openAiDone = $event['result'];
    }
}
check_same('Hello from OpenAI', $openAiDone['content'] ?? null, 'openai stream assembled content');
check_same(11, $openAiDone['usage']['totalTokens'] ?? null, 'openai stream usage');

echo "Integration: gateway HTTP surface\n";
$health = json_decode((string) file_get_contents('http://127.0.0.1:' . $gatewayPort . '/health'), true);
check(($health['ok'] ?? false) === true, 'gateway health endpoint');

$payload = json_encode([
    'provider' => ['kind' => 'ollama', 'baseUrl' => 'http://127.0.0.1:' . $mockPort, 'config' => ['allowPrivate' => true]],
    'request' => ['model' => 'llama3.2', 'messages' => [['role' => 'user', 'content' => 'hi']]],
]);
$context = stream_context_create([
    'http' => [
        'method' => 'POST',
        'header' => "Content-Type: application/json\r\n",
        'content' => $payload,
        'timeout' => 20,
        'ignore_errors' => true,
    ],
]);
$gatewayResponse = json_decode((string) file_get_contents('http://127.0.0.1:' . $gatewayPort . '/v1/chat', false, $context), true);
check_same('Hello from Ollama', $gatewayResponse['content'] ?? null, 'gateway /v1/chat proxy');

$streamContext = stream_context_create([
    'http' => [
        'method' => 'POST',
        'header' => "Content-Type: application/json\r\n",
        'content' => $payload,
        'timeout' => 20,
        'ignore_errors' => true,
    ],
]);
$streamBody = (string) file_get_contents('http://127.0.0.1:' . $gatewayPort . '/v1/chat/stream', false, $streamContext);
check(str_contains($streamBody, '"type":"text"'), 'gateway SSE contains text events');
check(str_contains($streamBody, '"type":"done"'), 'gateway SSE contains done event');

echo "\n{$checks} checks, {$failures} failures\n";
exit($failures === 0 ? 0 : 1);

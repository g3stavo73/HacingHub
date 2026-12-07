<?php

declare(strict_types=1);

/**
 * Mock upstream provider used by tests/run.php. It implements just enough of
 * the Ollama and OpenAI-compatible wire formats to exercise the real cURL path.
 */

$path = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$raw = file_get_contents('php://input');
$body = json_decode($raw ?: '{}', true) ?: [];

header('Content-Type: application/json');

if ($method === 'GET' && $path === '/api/tags') {
    echo json_encode([
        'models' => [
            ['name' => 'llama3.2:latest', 'details' => ['parameter_size' => '3B']],
        ],
    ]);
    return;
}

if ($method === 'GET' && $path === '/models') {
    echo json_encode(['data' => [['id' => 'mock-gpt', 'owned_by' => 'test']]]);
    return;
}

if ($method === 'POST' && $path === '/api/chat') {
    if (!empty($body['stream'])) {
        header('Content-Type: application/x-ndjson');
        $chunks = [
            ['message' => ['content' => 'Hello '], 'done' => false],
            ['message' => ['content' => 'from Ollama'], 'done' => false],
            ['message' => ['content' => ''], 'done' => true, 'done_reason' => 'stop', 'prompt_eval_count' => 7, 'eval_count' => 4],
        ];
        foreach ($chunks as $chunk) {
            echo json_encode($chunk) . "\n";
            flush();
        }
        return;
    }
    echo json_encode([
        'message' => ['content' => 'Hello from Ollama'],
        'done' => true,
        'done_reason' => 'stop',
        'prompt_eval_count' => 7,
        'eval_count' => 4,
    ]);
    return;
}

if ($method === 'POST' && $path === '/chat/completions') {
    if (!empty($body['stream'])) {
        header('Content-Type: text/event-stream');
        $chunks = [
            ['choices' => [['delta' => ['content' => 'Hello '], 'finish_reason' => null]]],
            ['choices' => [['delta' => ['content' => 'from OpenAI']], 'finish_reason' => null]],
            ['choices' => [['delta' => [], 'finish_reason' => 'stop']], 'usage' => ['prompt_tokens' => 7, 'completion_tokens' => 4, 'total_tokens' => 11]],
        ];
        foreach ($chunks as $chunk) {
            echo 'data: ' . json_encode($chunk) . "\n\n";
            flush();
        }
        echo "data: [DONE]\n\n";
        return;
    }
    echo json_encode([
        'choices' => [['message' => ['content' => 'Hello from OpenAI'], 'finish_reason' => 'stop']],
        'usage' => ['prompt_tokens' => 7, 'completion_tokens' => 4, 'total_tokens' => 11],
    ]);
    return;
}

http_response_code(404);
echo json_encode(['error' => 'not found']);

<?php

declare(strict_types=1);

require_once __DIR__ . '/../src/Gateway.php';

use function HacingHub\chat;
use function HacingHub\envelope;
use function HacingHub\json_body;
use function HacingHub\list_models;
use function HacingHub\require_gateway_token;
use function HacingHub\send_json;
use function HacingHub\stream_chat;
use function HacingHub\test_provider;

$path = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

header('X-Content-Type-Options: nosniff');

try {
    require_gateway_token();

    if ($method === 'GET' && $path === '/health') {
        send_json(200, [
            'ok' => true,
            'service' => 'hacinghub-provider-gateway',
            'version' => '0.6.0',
            'php' => PHP_VERSION,
            'adapters' => ['ollama', 'openai-compatible'],
        ]);
        return;
    }

    if ($method === 'POST' && in_array($path, ['/v1/chat', '/v1/chat/stream', '/v1/models', '/v1/test'], true)) {
        $body = json_body();
        $provider = envelope($body);

        if ($path === '/v1/chat') {
            send_json(200, chat($provider));
            return;
        }

        if ($path === '/v1/models') {
            send_json(200, ['models' => list_models($provider)]);
            return;
        }

        if ($path === '/v1/test') {
            send_json(200, test_provider($provider));
            return;
        }

        header('Content-Type: text/event-stream; charset=utf-8');
        header('Cache-Control: no-cache, no-transform');
        header('Connection: keep-alive');
        header('X-Accel-Buffering: no');
        echo ': connected' . "\n\n";
        try {
            stream_chat($provider);
        } catch (\Throwable $streamError) {
            $code = $streamError instanceof \HacingHub\GatewayError ? $streamError->errorCode : 'stream_error';
            echo 'data: ' . json_encode(['type' => 'error', 'message' => $streamError->getMessage(), 'code' => $code]) . "\n\n";
            flush();
        }
        return;
    }

    send_json(404, ['error' => ['code' => 'not_found', 'message' => 'Unknown gateway route']]);
} catch (\HacingHub\GatewayError $error) {
    send_json($error->statusCode, [
        'error' => [
            'code' => $error->errorCode,
            'message' => $error->getMessage(),
            'retryable' => $error->retryable,
        ],
    ]);
} catch (\Throwable $error) {
    error_log('[provider-gateway] ' . $error->getMessage());
    send_json(500, ['error' => ['code' => 'internal_error', 'message' => 'Gateway internal error']]);
}

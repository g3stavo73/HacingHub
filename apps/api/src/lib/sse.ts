import type { FastifyReply } from 'fastify';

export function initSse(reply: FastifyReply): void {
  const headers: Record<string, string> = {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-cache, no-transform',
    connection: 'keep-alive',
    'x-accel-buffering': 'no',
  };
  // reply.hijack() bypasses Fastify's normal header pipeline, so carry over the
  // CORS headers that the onRequest hook placed on the reply.
  for (const [name, value] of Object.entries(reply.getHeaders())) {
    const key = name.toLowerCase();
    if ((key.startsWith('access-control-') || key === 'vary') && value !== undefined) {
      headers[key] = Array.isArray(value) ? value.join(', ') : String(value);
    }
  }
  reply.hijack();
  reply.raw.writeHead(200, headers);
  reply.raw.write(': connected\n\n');
}

export function sendSse(reply: FastifyReply, event: string, data: unknown): void {
  if (reply.raw.writableEnded) return;
  reply.raw.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

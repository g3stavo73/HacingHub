export class AppError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export const badRequest = (message: string, details?: unknown) =>
  new AppError(400, 'bad_request', message, details);
export const unauthorized = (message = 'Authentication required') =>
  new AppError(401, 'unauthorized', message);
export const forbidden = (message = 'Not permitted') => new AppError(403, 'forbidden', message);
export const notFound = (message = 'Not found') => new AppError(404, 'not_found', message);
export const conflict = (message: string) => new AppError(409, 'conflict', message);
export const tooMany = (message = 'Rate limit exceeded') => new AppError(429, 'rate_limited', message);
export const upstream = (message: string, details?: unknown) =>
  new AppError(502, 'upstream_error', message, details);
export const unavailable = (message: string, details?: unknown) =>
  new AppError(503, 'unavailable', message, details);

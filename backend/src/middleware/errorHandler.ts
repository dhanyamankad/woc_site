import { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { AppError } from '../utils/AppError';
import { env } from '../config/env';

/**
 * Global error handler returning `{ error, code, details? }` so existing
 * frontend code reading `d.error` and structured API clients both work cleanly.
 */
export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  if(res.headersSent){_next(err);return;}
  const parserError=err as {type?:string};
  if(parserError?.type==='entity.parse.failed'||parserError?.type==='entity.too.large'){
    const large=parserError.type==='entity.too.large';
    res.status(large?413:400).json({error:large?'Request too large.':'Malformed request body.',code:large?'PAYLOAD_TOO_LARGE':'INVALID_JSON'});return;
  }
  if (err instanceof ZodError) {
    res.status(400).json({
      error: err.issues[0]?.message ?? 'Invalid request payload.',
      code: 'VALIDATION_ERROR',
      details: err.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message
      }))
    });
    return;
  }

  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      error: err.message,
      code: err.code,
      ...(err.details !== undefined ? { details: err.details } : {})
    });
    return;
  }

  const message =
    env.nodeEnv === 'production'
      ? 'An unexpected internal error occurred.'
      : err instanceof Error
        ? err.message
        : 'Unknown error';

  if (env.nodeEnv !== 'test') {
    console.error('[UnhandledError]', err instanceof Error ? err.name : 'UnknownError');
  }

  res.status(500).json({
    error: message,
    code: 'INTERNAL_ERROR'
  });
}

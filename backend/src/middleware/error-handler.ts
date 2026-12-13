import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../shared/errors.ts';
import type { Logger } from '../shared/logger.ts';

export function createErrorHandler(logger: Logger) {
  return function errorHandler(
    err: unknown,
    req: Request,
    res: Response,
    _next: NextFunction,
  ): void {
    const requestId = (req as Request & { id?: string }).id;

    if (err instanceof AppError) {
      logger.warn({ err, requestId, code: err.code }, 'domain error');
      res.status(err.httpStatus).json({
        error: {
          code: err.code,
          message: err.message,
          ...(err.details ? { details: err.details } : {}),
          ...(requestId ? { requestId } : {}),
        },
      });
      return;
    }

    logger.error({ err, requestId }, 'unhandled error');
    res.status(500).json({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'An unexpected error occurred.',
        ...(requestId ? { requestId } : {}),
      },
    });
  };
}

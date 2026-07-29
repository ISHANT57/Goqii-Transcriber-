/**
 * Augment Express's Request type with context attached by middleware:
 * requireAuth (doctorId/userEmail) and requestContext (correlationId).
 */
import "express";

declare global {
  namespace Express {
    interface Request {
      doctorId?: string;
      userEmail?: string;
      correlationId?: string;
    }
  }
}

export {};

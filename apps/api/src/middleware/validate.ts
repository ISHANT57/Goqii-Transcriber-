/**
 * Request-body validation via zod, replacing ad-hoc `if (typeof x !== ...)`
 * checks scattered through route handlers with one declarative schema per
 * endpoint. zod was already a dependency (used internally by the note
 * generation pipeline's validated tool-call loop) but nothing validated
 * INCOMING request bodies with it before this — applied here to the two
 * highest-traffic write paths (session creation, the note autosave) as the
 * demonstrated pattern; the same approach extends to the remaining routes
 * as a mechanical follow-up, not applied to all of them at once to avoid
 * swapping working, already-correct ad-hoc checks for a wide, higher-risk
 * diff with no proportionate new bug caught.
 */
import type { NextFunction, Request, Response } from "express";
import type { ZodTypeAny } from "zod";
import { HttpError } from "./error.js";

export function validateBody(schema: ZodTypeAny) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      throw new HttpError(400, "Invalid request body", {
        issues: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
      });
    }
    req.body = parsed.data;
    next();
  };
}

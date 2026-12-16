import type { NextFunction, Request, RequestHandler, Response } from "express";
import { ZodError, type ZodType } from "zod";

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public code = "error",
  ) {
    super(message);
  }
}

/** Express 5 forwards rejected promises, but this keeps handler types tidy. */
export const handler =
  (fn: (req: Request, res: Response) => Promise<unknown>): RequestHandler =>
  (req, res, next) =>
    fn(req, res).catch(next);

export function parse<T>(schema: ZodType<T>, value: unknown): T {
  const r = schema.safeParse(value);
  if (!r.success) {
    throw new HttpError(400, r.error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; "), "invalid_input");
  }
  return r.data;
}

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.code, message: err.message });
  if (err instanceof ZodError) return res.status(400).json({ error: "invalid_input", message: err.message });
  const e = err as { status?: number; type?: string; message?: string; code?: string; name?: string };
  if (e?.name === "MulterError") {
    const tooBig = e.code === "LIMIT_FILE_SIZE";
    return res.status(tooBig ? 413 : 400).json({ error: tooBig ? "too_large" : "invalid_upload", message: tooBig ? "That file is too large." : "Upload one file in the expected field." });
  }
  if (e?.type === "entity.too.large" || e?.status === 413) return res.status(413).json({ error: "too_large", message: "Request is too large." });
  req.log?.error({ err }, "unhandled error");
  return res.status(500).json({ error: "internal", message: "Something went wrong on our side." });
}

import pino from "pino";
import { env } from "../config.js";

export const logger = pino({
  level: env.NODE_ENV === "test" ? "silent" : env.LOG_LEVEL,
  // Never log credentials or personal documents.
  redact: {
    paths: ["req.headers.cookie", "req.headers.authorization", "*.password", "*.resumeText", "*.descriptionText"],
    censor: "[redacted]",
  },
  ...(env.NODE_ENV === "development" ? { transport: { target: "pino-pretty", options: { singleLine: true } } } : {}),
});

// Imported before the app so src/config.ts sees these when it parses the environment.
export const ADMIN_EMAIL = "admin.phase1@example.test";
export const ADMIN2_EMAIL = "admin2.phase1@example.test";
export const ADMIN3_EMAIL = "admin3.flags@example.test";
export const INBOUND_SECRET = "test-inbound-secret-0123456789abcdef0123456789";
export const TELEGRAM_SECRET = "test-telegram-webhook-secret-0123456789";
Object.assign(process.env, {
  ADMIN_EMAILS: `${ADMIN_EMAIL},${ADMIN2_EMAIL},${ADMIN3_EMAIL}`,
  INBOUND_EMAIL_DOMAIN: "in.example.test",
  INBOUND_EMAIL_SECRET: INBOUND_SECRET,
  TELEGRAM_WEBHOOK_SECRET: TELEGRAM_SECRET,
  TELEGRAM_BOT_TOKEN: "",
  RESEND_API_KEY: "",
  LOG_LEVEL: "silent",
});

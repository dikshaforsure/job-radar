// Before the app, so src/config.ts sees the keys. Only this suite has them: no other test may reach Adzuna.
import "./env.js";
Object.assign(process.env, { ADZUNA_APP_ID: "test-id", ADZUNA_APP_KEY: "test-key" });

import "./env.js";
// Providers are faked in the tests; these keys only make them count as "configured".
process.env.GEMINI_API_KEY = "test-gemini";
process.env.GROQ_API_KEY = "test-groq";
process.env.AI_ENABLED = "true";
process.env.AI_ROUTES = JSON.stringify({ t_route: ["gemini:cheap", "gemini:strong", "groq:fallback"] });

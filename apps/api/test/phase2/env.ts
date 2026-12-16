import "../phase1/env.js";
// Phase 2 needs a BYOK master key; fixed so ciphertexts are reproducible within a run.
process.env.BYOK_MASTER_KEY = "test-byok-master-key-0123456789abcdef-0123456789";
// This file signs up ~40 users from one address.
process.env.AUTH_RATE_LIMIT = "1000";

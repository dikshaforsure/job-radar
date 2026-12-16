# 0011: Own AI keys are envelope-encrypted

**Status:** accepted, Dec 2026

## Decision
- A user may add their own Gemini key. It is sealed with AES-256-GCM under a fresh random data key; the data key is sealed under `BYOK_MASTER_KEY`, which lives only in the server's environment. The database holds two ciphertexts and the last 4 characters.
- The key is decrypted only inside `runAiTask`, per call. It is never logged, never returned by the API and left out of the data export. Deleting it is one click. With an own key, a user's AI calls skip the shared daily cap and cost the project nothing.
- Without `BYOK_MASTER_KEY` the feature is off and the UI hides it.

## Consequences
Rotating the master key re-wraps only the small data keys. A database dump without the server environment reveals no keys. GCM's tag check means a tampered value fails to decrypt instead of producing a wrong key.

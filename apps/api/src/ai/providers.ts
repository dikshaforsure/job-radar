import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import { env } from "../config.js";
import { Breaker } from "../lib/breaker.js";
import type { AiTask } from "./runAiTask.js";

export interface ProviderResult {
  text: string;
  inputTokens: number;
  outputTokens: number;
}
export interface CallArgs {
  model: string;
  system: string;
  prompt: string;
  task: AiTask<unknown>;
  ownKey?: string | null;
}
export interface Provider {
  name: string;
  /** Configured for shared (platform-paid) calls. */
  configured(): boolean;
  call(args: CallArgs): Promise<ProviderResult>;
}

/** Errors worth trying the next model for: network, 429, 5xx, timeouts, refusals. */
export class ProviderError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

const jsonSchemaOf = (task: AiTask<unknown>) => z.toJSONSchema(task.schema, { target: "draft-7", io: "input" });

let geminiShared: GoogleGenAI | null = null;
const gemini: Provider = {
  name: "gemini",
  configured: () => !!env.GEMINI_API_KEY,
  async call({ model, system, prompt, task, ownKey }) {
    const client = ownKey ? new GoogleGenAI({ apiKey: ownKey }) : (geminiShared ??= new GoogleGenAI({ apiKey: env.GEMINI_API_KEY! }));
    try {
      const res = await client.models.generateContent({
        model,
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        config: {
          systemInstruction: system,
          responseMimeType: "application/json",
          responseJsonSchema: jsonSchemaOf(task),
          temperature: 0.1,
          maxOutputTokens: task.maxOutputTokens,
          abortSignal: AbortSignal.timeout(45_000),
        },
      });
      return {
        text: res.text ?? "",
        inputTokens: res.usageMetadata?.promptTokenCount ?? 0,
        outputTokens: (res.usageMetadata?.candidatesTokenCount ?? 0) + (res.usageMetadata?.thoughtsTokenCount ?? 0),
      };
    } catch (err) {
      throw new ProviderError((err as Error).message, (err as { status?: number }).status);
    }
  },
};

/** Groq speaks the OpenAI chat API. JSON mode guarantees JSON; the schema is enforced by our Zod check. */
const groq: Provider = {
  name: "groq",
  configured: () => !!env.GROQ_API_KEY,
  async call({ model, system, prompt, task }) {
    const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { authorization: `Bearer ${env.GROQ_API_KEY}`, "content-type": "application/json" },
      signal: AbortSignal.timeout(45_000),
      body: JSON.stringify({
        model,
        temperature: 0.1,
        max_tokens: task.maxOutputTokens,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: `${system}\n\nReply with one JSON object that matches this JSON Schema:\n${JSON.stringify(jsonSchemaOf(task))}` },
          { role: "user", content: prompt },
        ],
      }),
    }).catch((err: Error) => {
      throw new ProviderError(err.message);
    });
    if (!res.ok) throw new ProviderError(`groq ${res.status}`, res.status);
    const body = (await res.json()) as { choices?: { message?: { content?: string } }[]; usage?: { prompt_tokens?: number; completion_tokens?: number } };
    return { text: body.choices?.[0]?.message?.content ?? "", inputTokens: body.usage?.prompt_tokens ?? 0, outputTokens: body.usage?.completion_tokens ?? 0 };
  },
};

let providers: Record<string, Provider> = { gemini, groq };
const breakers = new Map<string, Breaker>();

export const providerOf = (name: string) => providers[name];
export const breakerOf = (name: string) => {
  let b = breakers.get(name);
  if (!b) breakers.set(name, (b = new Breaker()));
  return b;
};
export const breakerStates = () => Object.keys(providers).map((name) => ({ name, state: breakerOf(name).state() }));

/** Tests swap in fake providers. */
export function setProvidersForTest(p: Record<string, Provider> | null) {
  providers = p ?? { gemini, groq };
  breakers.clear();
}

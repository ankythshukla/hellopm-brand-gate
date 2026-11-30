import { readFileSync } from "node:fs";
import path from "node:path";

const API = "https://openrouter.ai/api/v1";

// Shown in the picker when OPENROUTER_MODELS is not set. All of these read images.
const DEFAULT_MODELS = [
  "anthropic/claude-sonnet-5.5",
  "anthropic/claude-fable-5.2",
  "anthropic/claude-haiku-5.5",
  "openai/gpt-6.2-sol",
  "openai/gpt-6.2-astra",
  "openai/gpt-6.1-terra",
  "google/gemini-4-carbon",
  "google/gemini-4-hydrogen",
  "google/gemini-4-neon",
];

export type ModelInfo = {
  id: string;
  name: string;
  provider: string;
  vision: boolean;
  files: boolean;
  structured: boolean;
  priceIn: number | null;
  priceOut: number | null;
};

export function allowedIds(): string[] {
  const fromEnv = (process.env.OPENROUTER_MODELS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return fromEnv.length ? fromEnv : DEFAULT_MODELS;
}

type RawModel = {
  id: string;
  name?: string;
  architecture?: { input_modalities?: string[] };
  supported_parameters?: string[];
  pricing?: { prompt?: string; completion?: string };
};

/** The allowed models, with names, prices and abilities read from OpenRouter's live list. */
export async function listModels(): Promise<ModelInfo[]> {
  const ids = allowedIds();
  let live: RawModel[] = [];
  try {
    const res = await fetch(`${API}/models`, { next: { revalidate: 3600 } });
    if (res.ok) live = ((await res.json()) as { data: RawModel[] }).data || [];
  } catch {
    // Fall through to the plain list below.
  }
  const byId = new Map(live.map((m) => [m.id, m]));
  const out: ModelInfo[] = [];
  for (const id of ids) {
    const m = byId.get(id);
    if (live.length && !m) continue; // No longer on OpenRouter.
    const full = m?.name || id;
    const split = full.indexOf(": ");
    const mods = m?.architecture?.input_modalities || [];
    const price = (v?: string) => (v && Number.isFinite(Number(v)) ? Number(v) * 1e6 : null);
    out.push({
      id,
      name: split > -1 ? full.slice(split + 2) : full,
      provider: split > -1 ? full.slice(0, split) : id.split("/")[0],
      vision: m ? mods.includes("image") : true,
      files: m ? mods.includes("file") : false,
      structured: m ? (m.supported_parameters || []).includes("structured_outputs") : false,
      priceIn: price(m?.pricing?.prompt),
      priceOut: price(m?.pricing?.completion),
    });
  }
  return out;
}

let skillCache: string | null = null;

/** The brand gate skill, read from skill/SKILL.md. Replace that file to update the rules. */
export function loadSkill(): string {
  if (skillCache) return skillCache;
  const raw = readFileSync(path.join(process.cwd(), "skill", "SKILL.md"), "utf8");
  skillCache = raw.replace(/^---[\s\S]*?---\s*/, "").trim();
  return skillCache;
}

export type Part =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string } }
  | { type: "file"; file: { filename: string; file_data: string } };

export class GateError extends Error {
  status: number;
  constructor(message: string, status = 500) {
    super(message);
    this.status = status;
  }
}

export function checkAccess(req: Request) {
  const need = process.env.TEAM_PASSCODE;
  if (need && req.headers.get("x-team-passcode") !== need) {
    throw new GateError("That passcode is not right. Ask Ankit for the team passcode.", 401);
  }
  if (!process.env.OPENROUTER_API_KEY) {
    throw new GateError("OPENROUTER_API_KEY is not set. Add it to .env.local, or to the Vercel project settings.", 500);
  }
}

export async function chat(opts: {
  model: string;
  system: string;
  user: Part[];
  schema?: { name: string; schema: object };
  maxTokens?: number;
}): Promise<string> {
  const body: Record<string, unknown> = {
    model: opts.model,
    temperature: 0.2,
    max_tokens: opts.maxTokens ?? 6000,
    messages: [
      { role: "system", content: opts.system },
      { role: "user", content: opts.user },
    ],
  };
  if (opts.schema) {
    body.response_format = { type: "json_schema", json_schema: { ...opts.schema, strict: true } };
  }

  const send = () =>
    fetch(`${API}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });

  let res = await send();
  if (res.status === 400 && body.response_format) {
    // Some providers reject strict schemas. The prompt also describes the JSON, so retry without.
    delete body.response_format;
    res = await send();
  }

  const data = (await res.json().catch(() => ({}))) as {
    error?: { message?: string };
    choices?: { message?: { content?: string } }[];
  };
  if (!res.ok || data.error) {
    const msg = data.error?.message || `OpenRouter answered with status ${res.status}.`;
    if (res.status === 401) throw new GateError("OpenRouter rejected the API key. Check OPENROUTER_API_KEY.", 502);
    if (res.status === 402) throw new GateError("The OpenRouter account is out of credits. Top it up, then try again.", 502);
    if (res.status === 429) throw new GateError("OpenRouter is rate limiting this model. Wait a minute, or pick another model.", 502);
    throw new GateError(`The model could not run. ${msg}`, 502);
  }
  const content = data.choices?.[0]?.message?.content;
  if (!content) throw new GateError("The model sent back an empty answer. Try again, or pick another model.", 502);
  return content;
}

/** Pull the first JSON object out of a model answer, with or without a code fence. */
export function parseJson(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) throw new GateError("The model did not return a report. Try again, or pick another model.", 502);
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    throw new GateError("The model's report was cut off or malformed. Try again, or pick another model.", 502);
  }
}

import { listModels } from "@/lib/openrouter";

export async function GET() {
  const models = await listModels();
  return Response.json({
    models,
    locked: Boolean(process.env.TEAM_PASSCODE),
    ready: Boolean(process.env.OPENROUTER_API_KEY) || process.env.BRAND_GATE_MOCK === "1",
  });
}

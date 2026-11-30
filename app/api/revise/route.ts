import { readSubmission, toParts } from "@/lib/content";
import { GateError, chat, checkAccess, listModels, loadSkill } from "@/lib/openrouter";
import { reviseSystem } from "@/lib/prompt";

export const maxDuration = 300;

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const sub = readSubmission(body);
    const report = typeof body.reportText === "string" ? body.reportText.slice(0, 12000) : "";

    if (process.env.BRAND_GATE_MOCK === "1") {
      await new Promise((r) => setTimeout(r, 800));
      return Response.json({ revised: "Hello,\n\nThis is where the revised piece appears, ready to paste.\n\nGet the guide" });
    }

    checkAccess(req);
    const model = (await listModels()).find((m) => m.id === sub.model);
    if (!model) throw new GateError("Pick a model from the list first.", 400);

    const { parts } = await toParts(sub, model);
    parts.push({ type: "text", text: `=== BRAND GATE REPORT ===\n${report}\n=== END OF REPORT ===` });
    const revised = await chat({ model: model.id, system: reviseSystem(loadSkill()), user: parts });
    return Response.json({ revised: revised.trim() });
  } catch (e) {
    const status = e instanceof GateError ? e.status : 500;
    const message = e instanceof Error ? e.message : "Something went wrong. Try again.";
    return Response.json({ error: message }, { status });
  }
}

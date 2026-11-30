import { buildReport } from "@/lib/gate";
import { readSubmission, toParts } from "@/lib/content";
import { GateError, chat, checkAccess, listModels, loadSkill, parseJson } from "@/lib/openrouter";
import { REPORT_SCHEMA, reviewSystem } from "@/lib/prompt";
import { SAMPLE } from "@/lib/sample";

export const maxDuration = 300;

export async function POST(req: Request) {
  try {
    const sub = readSubmission(await req.json().catch(() => ({})));

    if (process.env.BRAND_GATE_MOCK === "1") {
      // Local UI work only. Type "ship" as the copy to see a passing report.
      await new Promise((r) => setTimeout(r, 1200));
      const pass = sub.text.trim().toLowerCase() === "ship";
      const sample = pass
        ? { ...SAMPLE, caps: [], deduction: 0, numbers_to_verify: [], fixes: [], criteria: SAMPLE.criteria.map((c) => ({ ...c, score: c.score === null ? null : 9 })), why: "Clear, useful and sourced. Nothing here would stop Ankit." }
        : SAMPLE;
      return Response.json({ report: buildReport(sample, sub.model || "sample") });
    }

    checkAccess(req);
    const model = (await listModels()).find((m) => m.id === sub.model);
    if (!model) throw new GateError("Pick a model from the list first.", 400);

    const { parts } = await toParts(sub, model);
    const answer = await chat({
      model: model.id,
      system: reviewSystem(loadSkill()),
      user: parts,
      schema: model.structured ? REPORT_SCHEMA : undefined,
    });
    return Response.json({ report: buildReport(parseJson(answer), model.name) });
  } catch (e) {
    const status = e instanceof GateError ? e.status : 500;
    const message = e instanceof Error ? e.message : "Something went wrong. Try again.";
    return Response.json({ error: message }, { status });
  }
}

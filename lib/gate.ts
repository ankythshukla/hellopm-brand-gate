// Shared types and the score maths for the HelloPM Brand Gate.
// The model scores each criterion; the final percentage is calculated here,
// so the arithmetic in the skill is applied the same way on every run.

export const CRITERIA = [
  { id: 1, name: "Crisp and concise", weight: 15 },
  { id: 2, name: "Structure", weight: 10 },
  { id: 3, name: "Hook", weight: 15 },
  { id: 4, name: "Outro and CTA", weight: 10 },
  { id: 5, name: "Analogy or story", weight: 5 },
  { id: 6, name: "Smart Brevity", weight: 10 },
  { id: 7, name: "Design quality", weight: 10, visualOnly: true },
  { id: 8, name: "Logo", weight: 5, visualOnly: true },
  { id: 9, name: "Numbers and claims", weight: 10 },
  { id: 10, name: "Helpful to the audience", weight: 10 },
] as const;

export const CAPS = {
  discount: { label: "Offers or implies a discount", cap: 30 },
  fake_urgency: { label: "Fake urgency", cap: 30 },
  competitor: { label: "Badmouths a competitor", cap: 30 },
  unsourced_claim: { label: "A number or claim with no source", cap: 50 },
  logo: { label: "Logo altered or not clearly visible", cap: 50 },
  greeting: { label: "Greeting is Hey or Hi instead of Hello", cap: 70 },
} as const;

export type CapId = keyof typeof CAPS;
export type Verdict = "SHIP" | "FIX" | "ESCALATE";

export type Fix = { title: string; quote: string; rewrite: string; reason: string };

export type Report = {
  model: string;
  piece: { format: string; audience: string; action: string };
  score: number;
  weighted: number;
  deduction: number;
  uncapped: number;
  verdict: Verdict;
  why: string;
  fixes: Fix[];
  working: string[];
  scorecard: { id: number; name: string; weight: number; score: number | null; reason: string }[];
  alsoCheck: string[];
  caps: { id: CapId; label: string; cap: number; evidence: string }[];
  escalation: { trigger: string; evidence: string }[];
  numbersToVerify: { claim: string; ask: string }[];
  notReviewed: string[];
};

const str = (v: unknown, max = 2000) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" ? (v as Record<string, unknown>) : {};
const round5 = (n: number) => Math.max(0, Math.min(100, Math.round(n / 5) * 5));

/** Turn the model's raw JSON into a report, applying the skill's "How to calculate" steps. */
export function buildReport(raw: unknown, model: string): Report {
  const r = obj(raw);

  const byId = new Map<number, Record<string, unknown>>();
  for (const c of arr(r.criteria)) {
    const o = obj(c);
    byId.set(Number(o.id), o);
  }

  const scorecard = CRITERIA.map((c) => {
    const o = byId.get(c.id);
    const n = o && o.score !== null && o.score !== undefined ? Number(o.score) : NaN;
    const score = Number.isFinite(n) ? Math.max(0, Math.min(10, n)) : null;
    return { id: c.id, name: c.name, weight: c.weight, score, reason: str(o?.reason, 400) };
  });

  const scored = scorecard.filter((c) => c.score !== null);
  if (scored.length === 0) throw new Error("The model returned no scores. Try again, or pick another model.");

  // Steps 1 and 2: weighted average over the criteria that were scored.
  const weightSum = scored.reduce((s, c) => s + c.weight, 0);
  const weighted = (scored.reduce((s, c) => s + (c.score as number) * c.weight, 0) / weightSum) * 10;

  // Step 3: up to 10 points off for "Also check" issues.
  const d = Number(r.deduction);
  const deduction = Number.isFinite(d) ? Math.max(0, Math.min(10, d)) : 0;
  const uncapped = round5(weighted - deduction);

  // Step 4: the lowest triggered cap.
  const seen = new Set<string>();
  const caps = arr(r.caps)
    .map((c) => obj(c))
    .filter((c) => {
      const id = String(c.id);
      if (!(id in CAPS) || seen.has(id)) return false;
      seen.add(id);
      return true;
    })
    .map((c) => {
      const id = String(c.id) as CapId;
      return { id, label: CAPS[id].label, cap: CAPS[id].cap, evidence: str(c.evidence, 400) };
    })
    .sort((a, b) => a.cap - b.cap);

  // Step 5: round to the nearest 5.
  const capped = caps.length ? Math.min(weighted - deduction, caps[0].cap) : weighted - deduction;
  const score = round5(capped);

  const escalation = arr(r.escalation)
    .map((e) => obj(e))
    .map((e) => ({ trigger: str(e.trigger, 200), evidence: str(e.evidence, 400) }))
    .filter((e) => e.trigger);

  const verdict: Verdict = escalation.length ? "ESCALATE" : score >= 85 && caps.length === 0 ? "SHIP" : "FIX";

  const piece = obj(r.piece);

  return {
    model,
    piece: { format: str(piece.format, 120), audience: str(piece.audience, 200), action: str(piece.action, 200) },
    score,
    weighted: Math.round(weighted),
    deduction: Math.round(deduction),
    uncapped,
    verdict,
    why: str(r.why, 600),
    fixes: arr(r.fixes)
      .map((f) => obj(f))
      .map((f) => ({
        title: str(f.title, 200),
        quote: str(f.quote, 1200),
        rewrite: str(f.rewrite, 1500),
        reason: str(f.reason, 300),
      }))
      .filter((f) => f.title || f.rewrite)
      .slice(0, 5),
    working: arr(r.working).map((w) => str(w, 300)).filter(Boolean).slice(0, 3),
    scorecard,
    alsoCheck: arr(r.also_check).map((w) => str(w, 300)).filter(Boolean).slice(0, 8),
    caps,
    escalation,
    numbersToVerify: arr(r.numbers_to_verify)
      .map((n) => obj(n))
      .map((n) => ({ claim: str(n.claim, 300), ask: str(n.ask, 300) }))
      .filter((n) => n.claim),
    notReviewed: arr(r.not_reviewed).map((w) => str(w, 300)).filter(Boolean),
  };
}

export const VERDICT_LABEL: Record<Verdict, string> = {
  SHIP: "Ship",
  FIX: "Fix and re-run",
  ESCALATE: "Escalate to Ankit",
};

/** The report as plain text, in the order the skill asks for. */
export function reportToText(r: Report): string {
  const lines: string[] = [
    `Approval likelihood: ${r.score}%`,
    `Verdict: ${VERDICT_LABEL[r.verdict].toUpperCase()}`,
    "",
    "Why this score",
    r.why,
  ];
  for (const c of r.caps) lines.push(`Cap applied: ${c.label} (max ${c.cap}%). ${c.evidence}`);
  for (const e of r.escalation) lines.push(`Escalation trigger: ${e.trigger}. ${e.evidence}`);
  if (r.fixes.length) {
    lines.push("", "Fix these first");
    r.fixes.forEach((f, i) => {
      lines.push(`${i + 1}. ${f.title}`);
      if (f.quote) lines.push(`   Now: ${f.quote}`);
      if (f.rewrite) lines.push(`   Change to: ${f.rewrite}`);
      if (f.reason) lines.push(`   Why: ${f.reason}`);
    });
  }
  if (r.working.length) lines.push("", "What is working", ...r.working.map((w) => `- ${w}`));
  lines.push("", "Scorecard");
  for (const c of r.scorecard) if (c.score !== null) lines.push(`- ${c.name}: ${c.score}/10. ${c.reason}`);
  if (r.numbersToVerify.length)
    lines.push("", "Numbers to verify", ...r.numbersToVerify.map((n) => `- ${n.claim} ${n.ask}`));
  if (r.notReviewed.length) lines.push("", "Not reviewed", ...r.notReviewed.map((n) => `- ${n}`));
  return lines.join("\n");
}

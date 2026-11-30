// A fixed model answer for local UI work. Used only when BRAND_GATE_MOCK=1.
export const SAMPLE = {
  piece: { format: "Email to a webinar list", audience: "Working professionals moving into product", action: "Download the guide" },
  criteria: [
    { id: 1, score: 6, reason: "Two warm-up lines before the point." },
    { id: 2, score: 8, reason: "Short paragraphs, easy to scan." },
    { id: 3, score: 5, reason: "The subject line sounds like an ad." },
    { id: 4, score: 7, reason: "One clear ask, but the button says Click here." },
    { id: 5, score: null, reason: "" },
    { id: 6, score: 6, reason: "A few hard words where plain ones work." },
    { id: 7, score: null, reason: "" },
    { id: 8, score: null, reason: "" },
    { id: 9, score: 3, reason: "One salary figure has no source." },
    { id: 10, score: 8, reason: "The reader gets a usable plan." },
  ],
  also_check: ["Two exclamation marks in the first paragraph."],
  deduction: 2,
  caps: [
    { id: "unsourced_claim", evidence: "The salary figure in paragraph two has no source." },
    { id: "greeting", evidence: "The email opens with Hey." },
  ],
  escalation: [],
  why: "The useful part is strong, but the piece opens slowly and carries a number nobody can check. The unsourced claim caps it at 50%.",
  fixes: [
    { title: "Source the salary figure or cut it", quote: "Our learners earn far more after the course.", rewrite: "Our learners moved to roles paying [figure from placement sheet].", reason: "A number with no source caps the score at 50%." },
    { title: "Open with Hello", quote: "Hey there,", rewrite: "Hello,", reason: "Ankit's standing rule for greetings." },
    { title: "Make the button say what the reader gets", quote: "Click here", rewrite: "Get the guide", reason: "The button should name the action and the reward." },
  ],
  working: ["The 30-day plan tells the reader what to do each day."],
  numbers_to_verify: [{ claim: "The salary figure in paragraph two.", ask: "Share the placement sheet row or the report it comes from." }],
  not_reviewed: ["No visual was attached, so design and logo were not scored."],
};

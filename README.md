# HelloPM Brand Gate

A small web app for the HelloPM team. Paste a creative or upload it, and the app checks it against the HelloPM Brand Gate skill. You get Ankit's likely approval from 0 to 100%, a verdict, and up to five fixes with the exact rewrite.

## What it does

- Takes pasted copy, images (PNG, JPG, WebP, GIF), PDFs, Word files and text files.
- Runs the review on the OpenRouter model you pick in the top bar.
- Shows an interactive report: score, verdict, caps, fixes you can tick off and copy, the scorecard, and numbers to verify.
- Writes the full revised version on request, and lets you re-run the gate on it.

The model scores each criterion. The app does the maths (weights, deductions, caps, rounding) in `lib/gate.ts`, so the score is calculated the same way on every run.

Nothing is stored. Uploads go to OpenRouter for the review and are not saved by the app.

## Run it locally

```bash
npm install
cp .env.example .env.local
npm run dev
```

Add your key to `.env.local`, then open http://localhost:3000.

## Environment variables

| Name | Required | What it does |
| --- | --- | --- |
| `OPENROUTER_API_KEY` | Yes | Your OpenRouter key. It stays on the server and is never sent to the browser. |
| `OPENROUTER_MODELS` | No | Comma-separated model ids for the picker. The first is the default. |
| `TEAM_PASSCODE` | No | If set, the team must enter it before a review runs. Use it on a public URL. |
| `BRAND_GATE_MOCK` | No | Set to `1` for local UI work with a sample report and no API calls. |

## Deploy on Vercel

1. In Vercel, choose Add New, then Project, and import this GitHub repo.
2. Under Environment Variables, add `OPENROUTER_API_KEY` (and `TEAM_PASSCODE` if you want one).
3. Deploy. Every push to `main` redeploys.

## Update the rules

The rules live in `skill/SKILL.md`. Replace that file with a newer version of the skill and push.

If the weights or caps change, update `CRITERIA` and `CAPS` in `lib/gate.ts` to match.

## Limits

- One request can carry about 4 MB. Large images are scaled to 1600px in the browser first.
- A review can run for up to 5 minutes (`maxDuration` in the API routes).
- The app always runs the full gate. It does not do the skill's one-line point check.

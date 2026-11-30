"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CAPS, CRITERIA, VERDICT_LABEL, reportToText, type Report } from "@/lib/gate";

type Model = {
  id: string;
  name: string;
  provider: string;
  vision: boolean;
  files: boolean;
  priceIn: number | null;
  priceOut: number | null;
};
type Upload = { name: string; type: string; dataUrl: string; size: number };
type Status = "idle" | "loading" | "done" | "error";

const CHANNELS = [
  "Email",
  "LinkedIn post",
  "LinkedIn carousel",
  "Newsletter",
  "WhatsApp message",
  "Video script",
  "Ad copy",
  "Graphic or thumbnail",
  "Slides",
  "Landing page",
];

const ACCEPT = "image/png,image/jpeg,image/webp,image/gif,application/pdf,.docx,.txt,.md,.html";
const MAX_PAYLOAD = 4_000_000; // Vercel accepts request bodies up to about 4.5 MB.

const store = {
  get(key: string) {
    try {
      return localStorage.getItem(key) || "";
    } catch {
      return "";
    }
  },
  set(key: string, value: string) {
    try {
      localStorage.setItem(key, value);
    } catch {}
  },
};

const readAs = (file: File, how: "dataUrl" | "text") =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    if (how === "text") reader.readAsText(file);
    else reader.readAsDataURL(file);
  });

/** Large images are scaled to 1600px so several fit in one request. Small ones go as they are. */
async function prepareImage(file: File): Promise<Upload> {
  if (file.size <= 1_200_000) {
    return { name: file.name, type: file.type, dataUrl: await readAs(file, "dataUrl"), size: file.size };
  }
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
  return { name: file.name, type: "image/jpeg", dataUrl, size: Math.round(dataUrl.length * 0.75) };
}

const price = (n: number | null) => (n === null ? "" : `$${n < 1 ? n.toFixed(2) : Math.round(n * 100) / 100}`);

export default function Page() {
  const [models, setModels] = useState<Model[]>([]);
  const [model, setModel] = useState("");
  const [locked, setLocked] = useState(false);
  const [ready, setReady] = useState(true);
  const [passcode, setPasscode] = useState("");

  const [text, setText] = useState("");
  const [channel, setChannel] = useState("");
  const [notes, setNotes] = useState("");
  const [files, setFiles] = useState<Upload[]>([]);
  const [fileNote, setFileNote] = useState("");
  const [dragging, setDragging] = useState(false);

  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState("");
  const [report, setReport] = useState<Report | null>(null);
  const [round, setRound] = useState(0);
  const [done, setDone] = useState<Set<number>>(new Set());
  const [checked, setChecked] = useState<Set<number>>(new Set());
  const [revised, setRevised] = useState<{ status: Status; text: string; error: string }>({
    status: "idle",
    text: "",
    error: "",
  });

  const sheetRef = useRef<HTMLElement>(null);
  const passRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setPasscode(store.get("bg-passcode"));
    fetch("/api/models")
      .then((r) => r.json())
      .then((d: { models: Model[]; locked: boolean; ready: boolean }) => {
        setModels(d.models);
        setLocked(d.locked);
        setReady(d.ready);
        const saved = store.get("bg-model");
        setModel(d.models.some((m) => m.id === saved) ? saved : d.models[0]?.id || "");
      })
      .catch(() => setError("The model list did not load. Refresh the page."));
  }, []);

  const current = models.find((m) => m.id === model);
  const payloadSize = text.length + files.reduce((s, f) => s + f.dataUrl.length, 0);
  const empty = !text.trim() && files.length === 0;

  const addFiles = useCallback(async (list: FileList | File[]) => {
    const notes: string[] = [];
    const added: Upload[] = [];
    for (const file of Array.from(list)) {
      const name = file.name.toLowerCase();
      try {
        if (file.type.startsWith("image/")) {
          added.push(await prepareImage(file));
        } else if (file.type === "application/pdf" || name.endsWith(".docx")) {
          added.push({
            name: file.name,
            type: file.type || "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            dataUrl: await readAs(file, "dataUrl"),
            size: file.size,
          });
        } else if (/\.(txt|md|html?)$/.test(name) || file.type.startsWith("text/")) {
          const body = (await readAs(file, "text")).trim();
          setText((t) => (t.trim() ? `${t.trim()}\n\n${body}` : body));
          notes.push(`${file.name} was added to the text box.`);
        } else {
          notes.push(`${file.name} was skipped. Use an image, PDF, Word file or text file.`);
        }
      } catch {
        notes.push(`${file.name} could not be read.`);
      }
    }
    if (added.length) setFiles((f) => [...f, ...added].slice(0, 10));
    setFileNote(notes.join(" "));
  }, []);

  const payload = () => ({
    model,
    channel,
    notes,
    text,
    files: files.map(({ name, type, dataUrl }) => ({ name, type, dataUrl })),
  });

  const post = async (url: string, body: object) => {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-team-passcode": passcode },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({ error: "The server sent back an unreadable answer. Try again." }));
    if (!res.ok) {
      if (res.status === 401) passRef.current?.focus();
      if (res.status === 413) throw new Error("The files are too large to send. Remove one, or use smaller images.");
      throw new Error(data.error || "Something went wrong. Try again.");
    }
    return data;
  };

  const run = async () => {
    if (status === "loading") return;
    if (empty) {
      setStatus("error");
      setError("There is nothing to review yet. Paste the text, or add an image, PDF or Word file.");
      return;
    }
    if (payloadSize > MAX_PAYLOAD) {
      setStatus("error");
      setError("The files are too large to send in one go. Remove one, or use smaller images.");
      return;
    }
    setStatus("loading");
    setError("");
    setRevised({ status: "idle", text: "", error: "" });
    if (window.matchMedia("(max-width: 60rem)").matches) sheetRef.current?.scrollIntoView({ block: "start" });
    try {
      const data = await post("/api/analyze", payload());
      setReport(data.report);
      setDone(new Set());
      setChecked(new Set());
      setRound((r) => r + 1);
      setStatus("done");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong. Try again.");
      setStatus("error");
    }
  };

  const revise = async () => {
    if (!report || revised.status === "loading") return;
    setRevised({ status: "loading", text: "", error: "" });
    try {
      const data = await post("/api/revise", { ...payload(), reportText: reportToText(report) });
      setRevised({ status: "done", text: data.revised, error: "" });
    } catch (e) {
      setRevised({ status: "error", text: "", error: e instanceof Error ? e.message : "Something went wrong." });
    }
  };

  const toggle = (set: Set<number>, update: (s: Set<number>) => void, i: number) => {
    const next = new Set(set);
    if (next.has(i)) next.delete(i);
    else next.add(i);
    update(next);
  };

  return (
    <>
      <a className="skip" href="#report">
        Skip to the report
      </a>

      <header className="bar">
        <div className="bar__in">
          <p className="bar__name">HelloPM Brand Gate</p>
          <div className="bar__model">
            <label htmlFor="model">Model</label>
            <select
              id="model"
              name="model"
              className="field field--select"
              value={model}
              onChange={(e) => {
                setModel(e.target.value);
                store.set("bg-model", e.target.value);
              }}
            >
              {models.length === 0 && <option value="">Loading models</option>}
              {Array.from(new Set(models.map((m) => m.provider))).map((provider) => (
                <optgroup key={provider} label={provider}>
                  {models
                    .filter((m) => m.provider === provider)
                    .map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                </optgroup>
              ))}
            </select>
            {current && current.priceIn !== null && (
              <p className="bar__price">
                {price(current.priceIn)} in, {price(current.priceOut)} out, per million tokens
              </p>
            )}
          </div>
        </div>
      </header>

      <main className="desk">
        <div className="work">
          <form
            className="compose"
            onSubmit={(e) => {
              e.preventDefault();
              run();
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) run();
            }}
          >
            <h1>Check a creative before it ships</h1>
            <p className="compose__lead">
              Paste the copy, add the visual, and get Ankit&rsquo;s likely approval with the fixes that raise it.
            </p>

            <div className="group">
              <label htmlFor="text">The copy</label>
              <textarea
                id="text"
                name="text"
                className="field field--area"
                rows={9}
                placeholder="Paste the email, post, script or message here."
                value={text}
                onChange={(e) => setText(e.target.value)}
                onPaste={(e) => {
                  const pasted = Array.from(e.clipboardData.files);
                  if (pasted.length) {
                    e.preventDefault();
                    addFiles(pasted);
                  }
                }}
              />
            </div>

            <div className="group">
              <label
                className={dragging ? "drop is-over" : "drop"}
                htmlFor="files"
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragging(false);
                  addFiles(e.dataTransfer.files);
                }}
              >
                <input
                  id="files"
                  name="files"
                  type="file"
                  multiple
                  accept={ACCEPT}
                  onChange={(e) => {
                    if (e.target.files) addFiles(e.target.files);
                    e.target.value = "";
                  }}
                />
                <span className="drop__title">Add the visual or a file</span>
                <span className="drop__help">Drop images, a PDF or a Word file here, or choose them.</span>
              </label>
              {files.length > 0 && (
                <ul className="files">
                  {files.map((f, i) => (
                    <li key={`${f.name}-${i}`}>
                      {f.type.startsWith("image/") ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={f.dataUrl} alt="" width={40} height={40} />
                      ) : (
                        <span className="files__kind">{f.type === "application/pdf" ? "PDF" : "Doc"}</span>
                      )}
                      <span className="files__name">{f.name}</span>
                      <span className="files__size fig">{Math.max(1, Math.round(f.size / 1024))} KB</span>
                      <button
                        type="button"
                        className="link"
                        aria-label={`Remove ${f.name}`}
                        onClick={() => setFiles((all) => all.filter((_, n) => n !== i))}
                      >
                        Remove
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <p className="help" aria-live="polite">
                {fileNote}
                {current && !current.vision && files.some((f) => f.type.startsWith("image/"))
                  ? " This model cannot read images. Pick another model to review the visual."
                  : ""}
                {current && !current.files && files.some((f) => f.type === "application/pdf")
                  ? " This model cannot read PDFs. Pick another model, or paste the text."
                  : ""}
              </p>
            </div>

            <div className="group">
              <label htmlFor="channel">Where it runs</label>
              <select
                id="channel"
                name="channel"
                className="field field--select"
                value={channel}
                onChange={(e) => setChannel(e.target.value)}
              >
                <option value="">Work it out from the piece</option>
                {CHANNELS.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </div>

            <div className="group">
              <label htmlFor="notes">Sources and notes</label>
              <textarea
                id="notes"
                name="notes"
                className="field field--area"
                rows={3}
                placeholder="Where each number comes from, who the piece is for, anything the reviewer should know."
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
              <p className="help">A number with no source caps the score at 50%.</p>
            </div>

            {locked && (
              <div className="group">
                <label htmlFor="passcode">Team passcode</label>
                <input
                  id="passcode"
                  name="passcode"
                  ref={passRef}
                  type="password"
                  autoComplete="current-password"
                  className="field"
                  value={passcode}
                  onChange={(e) => {
                    setPasscode(e.target.value);
                    store.set("bg-passcode", e.target.value);
                  }}
                />
              </div>
            )}

            <div className="compose__go">
              <button className="btn btn--ink" type="submit" aria-busy={status === "loading"}>
                {status === "loading" ? "Running the gate" : round > 0 ? "Run the gate again" : "Run the gate"}
              </button>
              {round > 0 && <p className="help">Round {round} done.</p>}
            </div>
          </form>

          <section className="sheet stock" id="report" ref={sheetRef} aria-live="polite" aria-busy={status === "loading"}>
            {status === "loading" && <Loading model={current?.name || "the model"} />}

            {status === "error" && (
              <div className="state">
                <h2>The review did not run</h2>
                <p>{error}</p>
                <button className="btn btn--card" type="button" onClick={run}>
                  Try again
                </button>
              </div>
            )}

            {status === "idle" && <Empty ready={ready} />}

            {status === "done" && report && (
              <article className="report">
                <header className="verdict">
                  <div>
                    <p className="label">Approval likelihood</p>
                    <p className="verdict__score">
                      {report.score}
                      <span>%</span>
                    </p>
                  </div>
                  {report.verdict === "SHIP" ? (
                    <p className="stamp">Ship</p>
                  ) : (
                    <p className="tag">{VERDICT_LABEL[report.verdict]}</p>
                  )}
                </header>

                <p className="report__why">{report.why}</p>
                {(report.piece.format || report.piece.action) && (
                  <p className="report__piece">
                    Read as: {report.piece.format}
                    {report.piece.audience
                      ? `, for ${report.piece.audience.charAt(0).toLowerCase()}${report.piece.audience.slice(1).replace(/\.$/, "")}`
                      : ""}
                    {report.piece.action ? `. The ask: ${report.piece.action.replace(/\.$/, "")}` : ""}.
                  </p>
                )}

                {report.escalation.map((e, i) => (
                  <p className="notice" key={i}>
                    <strong>Send this to Ankit.</strong> {e.trigger}. {e.evidence}
                  </p>
                ))}
                {report.caps.map((c) => (
                  <p className="notice" key={c.id}>
                    <strong>Capped at {c.cap}%.</strong> {c.label}. {c.evidence}
                    {c === report.caps[0] && report.uncapped > report.score
                      ? ` Fix it and the piece scores about ${report.uncapped}%.`
                      : ""}
                  </p>
                ))}
                {round >= 3 && report.score < 85 && (
                  <p className="notice">
                    <strong>Three rounds and still under 85%.</strong> Stop iterating and send it to Ankit as an ask,
                    with this report attached.
                  </p>
                )}

                {report.fixes.length > 0 && (
                  <section>
                    <div className="sec">
                      <h2>Fix these first</h2>
                      <p className="help fig">
                        {done.size} of {report.fixes.length} done
                      </p>
                    </div>
                    <ol className="fixes">
                      {report.fixes.map((f, i) => (
                        <li key={i} className={done.has(i) ? "fix is-done" : "fix"}>
                          <label className="check">
                            <input type="checkbox" checked={done.has(i)} onChange={() => toggle(done, setDone, i)} />
                            <span className="fix__title">{f.title}</span>
                          </label>
                          <dl className="fix__body">
                            {f.quote && (
                              <>
                                <dt>Now</dt>
                                <dd className="fix__quote">{f.quote}</dd>
                              </>
                            )}
                            {f.rewrite && (
                              <>
                                <dt>Change to</dt>
                                <dd className="fix__new">
                                  <span>{f.rewrite}</span>
                                  <Copy text={f.rewrite} label="Copy" />
                                </dd>
                              </>
                            )}
                            {f.reason && (
                              <>
                                <dt>Why</dt>
                                <dd>{f.reason}</dd>
                              </>
                            )}
                          </dl>
                        </li>
                      ))}
                    </ol>
                  </section>
                )}

                {report.working.length > 0 && (
                  <section>
                    <h2>What is working</h2>
                    <ul className="plain">
                      {report.working.map((w, i) => (
                        <li key={i}>{w}</li>
                      ))}
                    </ul>
                  </section>
                )}

                <section>
                  <h2>Scorecard</h2>
                  <table className="card">
                    <thead>
                      <tr>
                        <th scope="col">Criterion</th>
                        <th scope="col">Score</th>
                        <th scope="col">Reason</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.scorecard
                        .filter((c) => c.score !== null)
                        .map((c) => (
                          <tr key={c.id}>
                            <th scope="row">{c.name}</th>
                            <td>
                              <span className="fig">{c.score}/10</span>
                              <span className="bar10" aria-hidden="true">
                                <i style={{ transform: `scaleX(${(c.score as number) / 10})` }} />
                              </span>
                            </td>
                            <td>{c.reason}</td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                  <p className="help maths">
                    Weighted score {report.weighted}
                    {report.deduction > 0 ? `, minus ${report.deduction} for standing rules` : ""}
                    {report.caps.length ? `, capped at ${report.caps[0].cap}` : ""}, rounded to the nearest 5.
                  </p>
                  {report.alsoCheck.length > 0 && (
                    <ul className="plain plain--small">
                      {report.alsoCheck.map((a, i) => (
                        <li key={i}>{a}</li>
                      ))}
                    </ul>
                  )}
                </section>

                {report.numbersToVerify.length > 0 && (
                  <section>
                    <h2>Numbers to verify</h2>
                    <ul className="verify">
                      {report.numbersToVerify.map((n, i) => (
                        <li key={i}>
                          <label className="check">
                            <input
                              type="checkbox"
                              checked={checked.has(i)}
                              onChange={() => toggle(checked, setChecked, i)}
                            />
                            <span>
                              {n.claim} <span className="muted">{n.ask}</span>
                            </span>
                          </label>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}

                {report.notReviewed.length > 0 && (
                  <section>
                    <h2>Not reviewed</h2>
                    <ul className="plain">
                      {report.notReviewed.map((n, i) => (
                        <li key={i}>{n}</li>
                      ))}
                    </ul>
                  </section>
                )}

                <section className="next">
                  <h2>Want the revised version?</h2>
                  <p>The gate can apply these fixes and write the full piece, in your voice, ready to paste.</p>
                  <div className="next__row">
                    <button
                      className="btn btn--card"
                      type="button"
                      onClick={revise}
                      aria-busy={revised.status === "loading"}
                    >
                      {revised.status === "loading" ? "Writing the revised version" : "Write the revised version"}
                    </button>
                    <Copy text={reportToText(report)} label="Copy the report" button />
                  </div>
                  {revised.status === "error" && <p className="help help--error">{revised.error}</p>}
                  {revised.status === "done" && (
                    <div className="revised">
                      <pre>{revised.text}</pre>
                      <div className="next__row">
                        <Copy text={revised.text} label="Copy the revised version" button />
                        <button
                          className="btn btn--card"
                          type="button"
                          onClick={() => {
                            setText(revised.text);
                            document.getElementById("text")?.focus();
                          }}
                        >
                          Put it in the box to re-run
                        </button>
                      </div>
                    </div>
                  )}
                </section>

                <p className="foot">
                  Reviewed with {report.model}. The percentage is an estimate of Ankit&rsquo;s approval, based on his
                  stated standards. A high score means the piece passed the brand gate, not that Ankit approved it.
                </p>
              </article>
            )}
          </section>
        </div>
      </main>

      <svg className="defs" aria-hidden="true" width="0" height="0">
        <filter id="press" x="-5%" y="-10%" width="110%" height="120%">
          <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="5" result="n" />
          <feColorMatrix in="n" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -1.1 1.25" result="mask" />
          <feComposite in="SourceGraphic" in2="mask" operator="in" />
        </filter>
      </svg>
    </>
  );
}

function Copy({ text, label, button }: { text: string; label: string; button?: boolean }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className={button ? "btn btn--card" : "link"}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1600);
        } catch {}
      }}
    >
      {copied ? "Copied" : label}
    </button>
  );
}

function Loading({ model }: { model: string }) {
  return (
    <div className="state">
      <h2>Running the gate</h2>
      <p>{model} is reading the piece against all ten criteria. This can take up to a minute.</p>
      <div className="skel" aria-hidden="true">
        <span className="skel__score" />
        <span />
        <span />
        <span className="skel__short" />
        <span />
        <span className="skel__short" />
      </div>
    </div>
  );
}

function Empty({ ready }: { ready: boolean }) {
  return (
    <div className="state">
      <h2>Your report lands here</h2>
      <p>
        A score from 0 to 100%, a verdict, and up to five fixes with the exact rewrite. A piece ships at 85% or
        higher.
      </p>
      {!ready && (
        <p className="notice">
          <strong>No API key yet.</strong> Add OPENROUTER_API_KEY to the environment, then reload.
        </p>
      )}
      <table className="card card--two">
        <thead>
          <tr>
            <th scope="col">What gets scored</th>
            <th scope="col">Weight</th>
          </tr>
        </thead>
        <tbody>
          {CRITERIA.map((c) => (
            <tr key={c.id}>
              <th scope="row">
                {c.name}
                {"visualOnly" in c ? <span className="muted"> (visuals only)</span> : null}
              </th>
              <td className="fig">{c.weight}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <table className="card card--two">
        <thead>
          <tr>
            <th scope="col">What caps the score</th>
            <th scope="col">Cap</th>
          </tr>
        </thead>
        <tbody>
          {Object.values(CAPS).map((c) => (
            <tr key={c.label}>
              <th scope="row">{c.label}</th>
              <td className="fig">{c.cap}%</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

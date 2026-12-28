import {
  candidates,
  observed,
  localDrafts,
  relevantData,
  topics,
  type Draft,
} from "./coach-data";
import { localAnswer } from "./coach-answers";
import { validateDrafts } from "../netlify/functions/lib/guard.mjs";
import { coachCode, saveCoachCode, supplementEnabled } from "./model";
import { coachEndpoint } from "./device";
import { useEffect, useRef, useState } from "react";
import { Mic, Send, Sparkles } from "lucide-react";
import {
  clockAt,
  dateAt,
  id as newId,
  schedule,
  shift,
  planned,
} from "./model";
import { parseAmounts } from "./amounts";
import { AmountReview, type AmountRow } from "./AmountReview";
import { onlyDate, parseDay, type Timed } from "./day";
import { DayReview } from "./DayReview";
import { PageTitle, Section, useApp } from "./ui";
type Proposal = { id: string; note: string; date: string };
class CoachError extends Error {
  retryable: boolean;
  code?: string;
  constructor(message: string, retryable: boolean, code?: string) {
    super(message);
    this.code = code;
    this.retryable = retryable;
  }
}
type Sent = { provider: string; parts: { label: string; body: string }[] };
const providerName = (m?: { provider?: string; model?: string }) =>
  (m?.provider === "openai"
    ? "OpenAI"
    : m?.provider === "groq"
      ? "Groq"
      : "the online provider") + (m?.model ? " (" + m.model + ")" : "");
export function Coach() {
  const { db, day, save } = useApp(),
    [text, setText] = useState(""),
    [answer, setAnswer] = useState(""),
    [proposal, setProposal] = useState<Proposal | null>(null),
    [queue, setQueue] = useState<Draft[]>([]),
    [amounts, setAmounts] = useState<AmountRow[]>([]),
    [timed, setTimed] = useState<Timed[]>([]),
    [heard, setHeard] = useState(""),
    [untimed, setUntimed] = useState(""),
    [rest, setRest] = useState(""),
    [clarify, setClarify] = useState<string[]>([]),
    [retry, setRetry] = useState<"ask" | "parse" | null>(null),
    [sending, setSending] = useState(""),
    [sent, setSent] = useState<Sent | null>(null),
    [remote, setRemote] = useState(false),
    [code, setCode] = useState(""),
    [askCode, setAskCode] = useState(false),
    [busy, setBusy] = useState(false),
    [listening, setListening] = useState(false),
    [lang, language] = useState("en-IN"),
    speech = useRef<any>(null),
    box = useRef<HTMLTextAreaElement>(null),
    alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    coachCode()
      .then((c) => alive.current && setCode(c || ""))
      .catch(() => {});
    return () => {
      alive.current = false;
      speech.current?.abort();
    };
  }, []);
  const tasks = schedule(db, day),
    available = proposal ? schedule(db, proposal.date || day) : tasks;
  async function request(mode: string, content: Record<string, unknown>) {
    let response: Response;
    try {
      response = await fetch(coachEndpoint(), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(code ? { "X-Ascend-Code": code } : {}),
        },
        body: JSON.stringify({ mode, ...content }),
        signal: AbortSignal.timeout(40000),
      });
    } catch (err) {
      throw new CoachError(
        err instanceof Error && /needs its HTTPS/.test(err.message)
          ? err.message
          : "Could not reach the online coach. Check your connection and retry.",
        !(err instanceof Error && /needs its HTTPS/.test(err.message)),
      );
    }
    if (!response.ok) {
      const j = await response.json().catch(() => ({}));
      if (j.code === "access_denied") setAskCode(true);
      throw new CoachError(
        j.error || "Online coach returned HTTP " + response.status,
        j.retryable ?? response.status >= 500,
        j.code,
      );
    }
    return response.json();
  }
  function clearDrafts() {
    setProposal(null);
    setQueue([]);
    setAmounts([]);
    setTimed([]);
    setUntimed("");
    setRest("");
    setClarify([]);
    setRetry(null);
  }
  function advance() {
    setProposal(queue[0] || null);
    setQueue(queue.slice(1));
  }
  async function ask(q = text) {
    speech.current?.abort();
    setHeard("");
    clearDrafts();
    setText(q);
    setSent(null);
    if (!q.trim()) return;
    const current = dateAt(db.profile.zone);
    if (!remote) {
      setAnswer(localAnswer(q, db, current));
      return;
    }
    setBusy(true);
    setSending("Sending your question for topic selection…");
    const parts: Sent["parts"] = [
      {
        label: "Question (topic selection)",
        body: JSON.stringify({ question: q }, null, 1),
      },
    ];
    try {
      const picked = await request("topics", { question: q });
      if (!Array.isArray(picked.topics))
        throw new CoachError("Invalid topic selection. Retry.", true);
      const needed: string[] = picked.topics.filter((k: string) =>
        (topics as readonly string[]).includes(k),
      );
      const context = relevantData(db, current, needed);
      setSending(
        "Sending " + (needed.join(", ") || "your question") + " context…",
      );
      parts.push({
        label:
          "Question and context (" + (needed.join(", ") || "no topics") + ")",
        body: JSON.stringify({ question: q, context }, null, 1),
      });
      const reply = await request("coach", { question: q, context });
      if (typeof reply.answer !== "string" || !reply.answer.trim())
        throw new CoachError(
          "The coach returned an empty answer. Retry.",
          true,
        );
      setAnswer(reply.answer);
      setSent({ provider: providerName(reply._meta), parts });
    } catch (err) {
      const e =
        err instanceof CoachError
          ? err
          : new CoachError(
              err instanceof Error ? err.message : "Online coach unavailable",
              true,
            );
      setAnswer(
        e.message + " · On-device answer: " + localAnswer(q, db, current),
      );
      setRetry(e.retryable ? "ask" : null);
      setSent({ provider: "the online provider", parts });
    } finally {
      setSending("");
      setBusy(false);
    }
  }
  async function parse() {
    const t = text.trim();
    if (!t) return;
    speech.current?.abort();
    setHeard("");
    clearDrafts();
    setAnswer("");
    setSent(null);
    const today = dateAt(db.profile.zone);
    // Activity times and amounts are always read here. Only what is left over may go to the online parser.
    const spoken = parseDay(db, t, today),
      found = parseAmounts(db, spoken.rest, today, clockAt(db.profile.zone)),
      left = onlyDate(found.rest) ? "" : found.rest;
    setAmounts(found.entries.map((e) => ({ ...e, key: newId() })));
    setRest(left);
    setTimed(spoken.entries);
    setUntimed(spoken.rest);
    let result = left
      ? localDrafts(db, left, today)
      : { drafts: [], questions: [] };
    if (remote && left) {
      setBusy(true);
      setSending("Sending your update and dated activity choices…");
      const dates = [
        ...new Set([
          today,
          shift(today, -1),
          ...(left.match(/\b\d{4}-\d{2}-\d{2}\b/g) || []).filter(
            (d) => d <= today && Number.isFinite(Date.parse(d)),
          ),
        ]),
      ];
      const activities = dates.flatMap((date) =>
        candidates(db, date).map((x) => ({ ...x, date })),
      );
      const payload = {
        transcript: left,
        context: { date: today, activities },
      };
      const parts: Sent["parts"] = [
        {
          label: "Your update and the activities it may match",
          body: JSON.stringify(payload, null, 1),
        },
      ];
      try {
        const j = await request("batch", payload);
        if (!Array.isArray(j.drafts) || !Array.isArray(j.questions))
          throw new CoachError("Invalid proposal response. Retry.", true);
        // The server already filters; checking again on the device means a bad reply can never reach the review screen.
        result = validateDrafts({
          drafts: j.drafts,
          questions: j.questions,
          transcript: left,
          today,
          activities,
        });
        setSent({ provider: providerName(j._meta), parts });
      } catch (err) {
        const e =
          err instanceof CoachError
            ? err
            : new CoachError(
                err instanceof Error ? err.message : "Online coach unavailable",
                true,
              );
        setAnswer(e.message + " · Offline interpretation below.");
        setRetry(e.retryable ? "parse" : null);
        setSent({ provider: "the online provider", parts });
      } finally {
        setSending("");
        setBusy(false);
      }
    }
    if (left && !result.drafts.length && !result.questions.length)
      result = {
        drafts: [],
        questions: ["Which activity and date should this describe? " + left],
      };
    setProposal(result.drafts[0] || null);
    setQueue(result.drafts.slice(1));
    setClarify([...spoken.questions, ...found.questions, ...result.questions]);
  }
  function dictate() {
    if (listening) {
      speech.current?.stop();
      return;
    }
    // Typing with the keyboard's own microphone always works, so every failure leads there.
    const useKeyboard = (why: string) => {
      setHeard(
        why +
          " Tap the text box and use the microphone on your keyboard instead.",
      );
      box.current?.focus();
    };
    const sr =
      (window as any).SpeechRecognition ||
      (window as any).webkitSpeechRecognition;
    if (!sr) {
      useKeyboard("This browser has no built-in dictation.");
      return;
    }
    const rec = new sr();
    speech.current = rec;
    rec.lang = lang;
    // Keep listening through pauses, and show words as they arrive.
    rec.continuous = true;
    rec.interimResults = true;
    const before = text.trim();
    let got = false,
      failed = false;
    const mine = () => alive.current && speech.current === rec;
    rec.onresult = (e: any) => {
      if (!mine()) return;
      let said = "";
      for (const r of Array.from(e.results as ArrayLike<any>)) {
        const part = String(r[0]?.transcript || "").trim();
        // Some phones repeat everything heard so far in each result.
        said =
          said && part.toLowerCase().startsWith(said.toLowerCase())
            ? part
            : (said + " " + part).trim();
      }
      if (!said) return;
      got = true;
      clearDrafts();
      setText((before + " " + said).trim());
    };
    rec.onend = () => {
      if (!mine()) return;
      speech.current = null;
      setListening(false);
      if (failed) return;
      if (got)
        setHeard(
          "Stopped listening. Check the text, then tap Preview log. Tap Dictate to add more.",
        );
      else useKeyboard("No words were heard.");
    };
    rec.onerror = (e: any) => {
      if (!mine() || e?.error === "aborted" || failed) return;
      // Silence after some speech is a normal ending.
      if (e?.error === "no-speech" && got) return;
      failed = true;
      setListening(false);
      useKeyboard(
        e?.error === "not-allowed" || e?.error === "service-not-allowed"
          ? "Microphone or speech recognition is blocked for ASCEND."
          : e?.error === "network"
            ? "Dictation needs an internet connection."
            : e?.error === "language-not-supported"
              ? "Dictation does not support this language here."
              : e?.error === "no-speech"
                ? "No words were heard."
                : "Dictation is unavailable here.",
      );
    };
    setAnswer("");
    setHeard("Listening… say your update, then tap Stop.");
    setListening(true);
    try {
      rec.start();
    } catch {
      rec.onerror();
    }
  }
  return (
    <>
      <PageTitle title="AI Coach" sub="PERSONAL GUIDANCE" />
      <Section title="Ask ASCEND" action={<Sparkles size={18} />}>
        <p>
          Ask a question, or say what you did and when: “woke up at 11:30,
          started work at 12, gym at 8:30 pm”. Food in grams, water, sleep and
          weight work too.
        </p>
        <label>
          Question or daily update
          <textarea
            ref={box}
            disabled={busy}
            value={text}
            onChange={(e) => {
              // Typing takes over from dictation, so late words cannot overwrite it.
              if (listening) {
                const rec = speech.current;
                speech.current = null;
                rec?.abort();
                setListening(false);
              }
              setHeard("");
              setText(e.target.value);
              clearDrafts();
            }}
            placeholder="200 g paneer, 500 ml water, slept 2 to 9:30"
          />
        </label>
        <label className="inline">
          <input
            type="checkbox"
            disabled={busy}
            checked={remote}
            onChange={(e) => setRemote(e.target.checked)}
          />
          Use online AI for questions and logging
        </label>
        {remote && (askCode || code) && (
          <form
            className="access"
            onSubmit={async (e) => {
              e.preventDefault();
              const next = String(
                new FormData(e.currentTarget).get("code") || "",
              ).trim();
              try {
                await saveCoachCode(next);
                setCode(next);
                setAskCode(!next);
                setAnswer(
                  next
                    ? "Access code saved on this device."
                    : "Access code removed.",
                );
              } catch {
                setAnswer("Could not save the access code.");
              }
            }}
          >
            <label>
              Coach access code
              <input
                key={code}
                name="code"
                type="password"
                autoComplete="off"
                defaultValue={code}
              />
            </label>
            <button className="secondary">Save code</button>
            <small>
              The code you set on your server. It stays on this device, out of
              backups, and is sent only to your own coach address.
            </small>
          </form>
        )}
        {remote && (
          <p>
            Online mode sends your text to the configured provider (Groq on this
            installation). Questions send only selected topic summaries. Logging
            sends the update and dated activity choices, except amounts of food,
            water, sleep and weight, which are read on this device. Photos, test
            results, medication lists and private notes stay local unless you
            type them into your message.
          </p>
        )}
        <div className="actions">
          <button
            className="primary"
            disabled={busy || !text.trim()}
            onClick={() => ask()}
          >
            <Send size={15} />
            {busy ? "Asking…" : "Ask coach"}
          </button>
          <button
            className="secondary"
            disabled={!text.trim() || busy}
            onClick={parse}
          >
            Preview log
          </button>
          <button
            className="secondary"
            aria-pressed={listening}
            disabled={busy}
            onClick={dictate}
          >
            <Mic size={15} />
            {listening ? "Stop" : "Dictate"}
          </button>
        </div>
        {heard && (
          <p className="reply" role="status">
            {heard}
          </p>
        )}
        {sending && <p aria-live="polite">{sending}</p>}
        <div className="chips">
          {[
            "What should I do today?",
            "Is tonight a retinol night?",
            "How much protein remains?",
            "What did I miss this week?",
          ].map((q) => (
            <button
              className="secondary"
              disabled={busy}
              key={q}
              onClick={() => ask(q)}
            >
              {q}
            </button>
          ))}
        </div>
        <label>
          Dictation language
          <select value={lang} onChange={(e) => language(e.target.value)}>
            <option value="en-IN">English (India)</option>
            <option value="hi-IN">Hindi (India)</option>
          </select>
        </label>
        <small>Dictation may use your device’s speech provider.</small>
        {sent && (
          <details className="sent">
            <summary>
              Sent to {sent.provider}. Nothing else left this device.
            </summary>
            {sent.parts.map((x, i) => (
              <div key={i}>
                <small>{x.label}</small>
                <pre>{x.body}</pre>
              </div>
            ))}
            <small>
              Photos, lab results, medicines, conditions and private notes are
              never included unless you typed them.
            </small>
          </details>
        )}
        {clarify.map((q, i) => (
          <p key={i}>{q}</p>
        ))}
        {retry && (
          <button
            className="secondary"
            disabled={busy}
            onClick={() => (retry === "ask" ? ask() : parse())}
          >
            Retry online request
          </button>
        )}
        {answer && (
          <p className="reply" role="status">
            {answer}
          </p>
        )}
      </Section>
      {timed.length > 0 && (
        <DayReview
          rows={timed}
          set={setTimed}
          saved={(message) => {
            // Leave only what is still unsaved in the box, so nothing can be added twice.
            setTimed([]);
            setText(amounts.length ? untimed : rest);
            setAnswer(message);
          }}
        />
      )}
      {amounts.length > 0 && (
        <AmountReview
          rows={amounts}
          set={setAmounts}
          saved={(message) => {
            // Leave only the unlogged part in the box, so nothing can be added twice.
            setAmounts([]);
            setText(
              [...timed.map((r) => r.date + " " + r.source), rest]
                .filter(Boolean)
                .join(". "),
            );
            setAnswer(message);
          }}
        />
      )}
      {proposal && (
        <Section title="Review proposed change">
          {queue.length > 0 && (
            <p>{queue.length} more to review after this change.</p>
          )}
          <label>
            Activity
            <select
              value={proposal.id}
              onChange={(e) => setProposal({ ...proposal, id: e.target.value })}
            >
              <option value="note">Append daily observation</option>
              {observed
                .filter(
                  ([id]) =>
                    !available.some(
                      (r) =>
                        id.startsWith("step/" + r.id + "/") &&
                        r.products.includes(id.split("/")[2]),
                    ),
                )
                .map(([id, label]) => (
                  <option key={id} value={id}>
                    {label} · observed use
                  </option>
                ))}
              {available.flatMap((r) =>
                r.products.map((id) => (
                  <option
                    key={r.id + "/" + id}
                    value={"step/" + r.id + "/" + id}
                  >
                    Record use · {db.products.find((p) => p.id === id)?.name} (
                    {r.title})
                  </option>
                )),
              )}
              {available.map((t) => (
                <option key={t.id} value={t.id}>
                  Mark complete · {t.title}
                </option>
              ))}
            </select>
          </label>
          <label>
            Date
            <input
              type="date"
              value={proposal.date}
              onChange={(e) =>
                setProposal({ ...proposal, date: e.target.value, id: "note" })
              }
            />
          </label>
          <label>
            Observation
            <textarea
              value={proposal.note}
              onChange={(e) =>
                setProposal({ ...proposal, note: e.target.value })
              }
            />
          </label>
          <div className="actions">
            <button
              className="primary"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await save((s) => {
                    const p = proposal;
                    if (
                      !/^\d{4}-\d{2}-\d{2}$/.test(p.date) ||
                      !p.note.trim() ||
                      p.date > dateAt(s.profile.zone)
                    )
                      throw Error(
                        "Enter a valid past or present date and observation.",
                      );
                    if (p.id === "note")
                      s.notes[p.date] = [s.notes[p.date], p.note]
                        .filter(Boolean)
                        .join("\n");
                    else if (p.id.startsWith("step/")) {
                      const [, rid, product] = p.id.split("/");
                      if (
                        !observed.some(([id]) => id === p.id) &&
                        !schedule(s, p.date)
                          .find((t) => t.id === rid)
                          ?.products.includes(product)
                      )
                        throw Error("This product is not scheduled.");
                      const key = p.date + "/" + rid,
                        old = s.tasks[key];
                      s.tasks[key] = {
                        ...old,
                        status: old?.status || "Pending",
                        note: [old?.note, p.note].filter(Boolean).join(" · "),
                        steps: [...new Set([...(old?.steps || []), product])],
                      };
                    } else {
                      if (
                        !schedule(s, p.date).some((t) => t.id === p.id) ||
                        !supplementEnabled(s, p.id, p.date)
                      )
                        throw Error("This activity is unavailable.");
                      s.history[p.date] ??= planned(s, p.date);
                      s.tasks[p.date + "/" + p.id] = {
                        ...s.tasks[p.date + "/" + p.id],
                        status: "Completed",
                        note: p.note,
                      };
                    }
                  });
                  advance();
                  setAnswer("Approved change saved on this device.");
                } catch (e) {
                  setAnswer(String(e));
                } finally {
                  setBusy(false);
                }
              }}
            >
              Approve & save
            </button>
            <button
              className="secondary"
              disabled={busy}
              onClick={() => {
                advance();
                setAnswer("Proposal discarded.");
              }}
            >
              Reject
            </button>
          </div>
        </Section>
      )}
    </>
  );
}

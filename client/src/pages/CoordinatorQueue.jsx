import { useCallback, useEffect, useRef, useState } from "react";
import { api, auth } from "../api";

const CATS = ["Food", "Medicine", "Shelter", "Transport", "Accessibility", "Water", "Other"];
const suggested = (it) => {
  try { const x = JSON.parse(it.outputJson); return { category: CATS.includes(x.category) ? x.category : it.category, urgency: [1, 2, 3, 4, 5].includes(x.urgency) ? x.urgency : 3 }; }
  catch { return { category: it.category, urgency: 3 }; }
};
const pretty = (s) => { try { return JSON.stringify(JSON.parse(s), null, 2); } catch { return s; } };

export default function CoordinatorQueue() {
  const [items, setItems] = useState([]);
  const [waiting, setWaiting] = useState([]);
  const [reasons, setReasons] = useState({});
  const [mods, setMods] = useState({});     // per recommendation: { category, urgency } used by Modify
  const [msg, setMsg] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const isCoord = auth.role === "EmergencyCoordinator";

  const load = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      const [pending, deferred, approvals] = await Promise.allSettled([
        api.pendingRecommendations(), api.deferredRecommendations(),
        isCoord ? api.pendingApproval() : Promise.resolve([]),
      ]);
      if (pending.status === "fulfilled" && deferred.status === "fulfilled") setItems([...pending.value, ...deferred.value]);
      else if (pending.status === "fulfilled") setItems(pending.value);
      if (approvals.status === "fulfilled") setWaiting(approvals.value);
      const errors = [pending, deferred, approvals].filter(x => x.status === "rejected").map(x => x.reason.message);
      setLoadError(errors.join(" · "));
    } finally { setLoading(false); inFlight.current = false; }
  }, [isCoord]);
  useEffect(() => { load(); const timer = setInterval(load, 5000); return () => clearInterval(timer); }, [load]);

  async function decide(it, action) {
    if (busy) return;
    const reason = reasons[it.recommendationId] || "";
    if ((action === "Modify" || action === "Reject") && !reason.trim()) return setMsg({ ok: false, text: "A reason is required to modify or reject." });
    const m = { ...suggested(it), ...mods[it.recommendationId] };
    const finalValue = action === "Modify" ? JSON.stringify({ category: m.category || it.category, urgency: Number(m.urgency || 3) }) : null;
    setBusy(true);
    try {
      const r = await api.decide(it.recommendationId, action, finalValue, reason);
      setMsg({ ok: true, text: r.message });
      setItems(old => old.filter(x => x.recommendationId !== it.recommendationId));
      await load();
    } catch (e) { setMsg({ ok: false, text: e.message }); } finally { setBusy(false); }
  }

  async function second(d, approve) {
    if (busy) return;
    setBusy(true);
    try { await api.secondApproval(d.recommendationId, approve, approve ? "Approved by second coordinator" : "Refused by second coordinator"); setMsg({ ok: true, text: approve ? "Second approval recorded." : "Decision refused." }); setWaiting(old => old.filter(x => x.recommendationId !== d.recommendationId)); await load(); }
    catch (e) { setMsg({ ok: false, text: e.message }); } finally { setBusy(false); }
  }

  return (<>
    <h2>Review queue</h2>
    <button onClick={load} disabled={busy}>Refresh queue</button>
    {loadError && <p className="error">{loadError}</p>}
    {loading && <p className="muted">Loading review queue...</p>}
    {!loading && !loadError && !items.length && !waiting.length && <div className="card">No suggestions waiting. New citizen requests appear after background processing. This page refreshes every 5 seconds.</div>}
    {msg && <p className={msg.ok ? "muted" : "error"}>{msg.text}</p>}
    <p className="muted">{items.length} AI suggestion(s) waiting. AI only suggests: you decide.</p>

    {items.map((it) => {
      const id = it.recommendationId, m = { ...suggested(it), ...mods[id] };
      return (
        <div className="card" key={id}>
          <strong>Request #{it.requestId}</strong> · {it.category} · {it.status} · {it.peopleAffected} people {it.isFallback && <span className="badge warn">Rule-based fallback</span>}
          <p>{it.description}</p>
          <div className="suggestion">
            <div>AI suggestion ({it.type}) · confidence {Math.round((it.confidence ?? 0) * 100)}%</div>
            <pre>{pretty(it.outputJson)}</pre>
            {it.rationale && <p className="muted">{it.rationale}</p>}
          </div>
          <label>Reason (required for Modify / Reject)</label>
          <input value={reasons[id] || ""} onChange={(e) => setReasons({ ...reasons, [id]: e.target.value })} />
          <div className="row">
            <select value={m.category || it.category} onChange={(e) => setMods({ ...mods, [id]: { ...m, category: e.target.value } })}>{CATS.map((c) => <option key={c}>{c}</option>)}</select>
            <select value={m.urgency || 3} onChange={(e) => setMods({ ...mods, [id]: { ...m, urgency: e.target.value } })}>{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>Urgency {n}</option>)}</select>
          </div>
          <div className="row">
            <button className="primary" disabled={busy} onClick={() => decide(it, "Approve")}>Approve</button>
            <button disabled={busy} onClick={() => decide(it, "Modify")}>Modify</button>
            <button disabled={busy} onClick={() => decide(it, "Reject")}>Reject</button>
            <button disabled={busy} onClick={() => decide(it, "Defer")}>Defer</button>
          </div>
        </div>);
    })}

    {isCoord && waiting.length > 0 && (<>
      <h2>Waiting for second approval</h2>
      {waiting.map((d) => (
        <div className="card" key={d.recommendationId}>
          <strong>Request #{d.requestId}</strong> · proposed <span className="badge warn">{d.proposedAction}</span> by {d.proposedBy}
          <p className="muted">{d.reason}</p>
          <div className="row"><button className="primary" disabled={busy} onClick={() => second(d, true)}>Approve</button><button disabled={busy} onClick={() => second(d, false)}>Refuse</button></div>
        </div>))}
    </>)}
  </>);
}

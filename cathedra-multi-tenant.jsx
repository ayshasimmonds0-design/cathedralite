import { useState, useEffect, useRef, useCallback } from "react";

/* ══════════════════════════════════════════════════════════════
   CATHEDRA  ·  Multi-Tenant Edition
   ─────────────────────────────────────────────────────────────
   Architecture:
   • localStorage  = persistent DB (simulates Supabase)
   • BroadcastChannel = real-time sync between tabs (<50ms)
   • Multi-tenant: each teacher owns classes, students, library
   • Master Switch = instant screen freeze for all students
══════════════════════════════════════════════════════════════ */

/* ─── Google Fonts ─── */
const FONT_URL = "https://fonts.googleapis.com/css2?family=Syne:wght@400;600;700;800&family=Outfit:wght@300;400;500;600;700&display=swap";

/* ─── Code generator ─── */
const genCode = (len = 5) => {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let out = "";
  for (let i = 0; i < len; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
};
const genId = () => Math.random().toString(36).slice(2, 10);

/* ══════════════════════════════════════════════════════════════
   GLOBAL DB  (localStorage + BroadcastChannel)
══════════════════════════════════════════════════════════════ */
const DB_KEY = "cathedra_db_v3";
const CHAN = "cathedra_v3";

const SEED_DB = {
  teachers: [
    {
      id: "t1", name: "Ms. Reyes", email: "reyes@cathedra.app", password: "teach123",
      classes: [
        {
          id: "c1", name: "Biology · Period 3", code: "BIO42",
          students: [
            { id: "s1", name: "Marcus R.", password: "mark01", coins: 40 },
            { id: "s2", name: "Priya S.", password: "pri02", coins: 75 },
            { id: "s3", name: "Dev K.", password: "dev03", coins: 50 },
            { id: "s4", name: "Amara T.", password: "ama04", coins: 120 },
            { id: "s5", name: "Lena O.", password: "len05", coins: 30 },
            { id: "s6", name: "Noah C.", password: "noa06", coins: 90 },
          ],
          library: [
            { id: "l1", type: "bellringer", title: "Cell Membrane", content: "Describe the structure and function of the cell membrane using the fluid mosaic model.", createdAt: Date.now() - 86400000 },
            { id: "l2", type: "poll", title: "Mitosis Phases", question: "Which phase comes FIRST in mitosis?", options: ["Prophase", "Metaphase", "Anaphase", "Telophase"], createdAt: Date.now() - 72000000 },
            { id: "l3", type: "timer", title: "Reading Sprint", seconds: 300, createdAt: Date.now() - 36000000 },
            { id: "l4", type: "bellringer", title: "Prokaryote vs Eukaryote", content: "What is the key difference between prokaryotic and eukaryotic cells?", createdAt: Date.now() - 18000000 },
            { id: "l5", type: "poll", title: "Cell Type Vote", question: "Which cell type has a nucleus?", options: ["Prokaryote", "Eukaryote", "Both", "Neither"], createdAt: Date.now() - 9000000 },
          ],
        },
        {
          id: "c2", name: "AP Biology · Period 5", code: "APB77",
          students: [
            { id: "s7", name: "Jordan M.", password: "jor07", coins: 200 },
            { id: "s8", name: "Zara K.", password: "zar08", coins: 155 },
          ],
          library: [
            { id: "l6", type: "bellringer", title: "DNA Replication", content: "Explain the semi-conservative model of DNA replication.", createdAt: Date.now() - 3600000 },
            { id: "l7", type: "timer", title: "Lab Prep", seconds: 600, createdAt: Date.now() - 1800000 },
          ],
        },
      ],
    },
    {
      id: "t2", name: "Mr. Chen", email: "chen@cathedra.app", password: "teach456",
      classes: [
        {
          id: "c3", name: "Algebra II · Block 2", code: "ALG88",
          students: [
            { id: "s9", name: "Riley T.", password: "ril09", coins: 60 },
            { id: "s10", name: "Sam B.", password: "sam10", coins: 80 },
          ],
          library: [
            { id: "l8", type: "poll", title: "Quadratic Method", question: "Which method is easiest to solve x²−5x+6=0?", options: ["Factoring", "Quadratic Formula", "Completing the Square", "Graphing"], createdAt: Date.now() - 7200000 },
          ],
        },
      ],
    },
  ],
  // live session state, keyed by classId
  sessions: {},
};

function buildDefaultSession(cls) {
  return {
    classId: cls.id,
    lessonOpen: true,
    screenFrozen: false,
    frozenMessage: "⛔ Your teacher has paused the class. Please look at the board.",
    whiteboard: { widgets: [], background: "chalk" },
    studentStates: Object.fromEntries(cls.students.map(s => [s.id, { handRaised: false, answers: {}, votes: {}, coins: s.coins }])),
    fulfillmentQueue: [],
    lastUpdated: Date.now(),
  };
}

let _db = (() => {
  try { const r = localStorage.getItem(DB_KEY); if (r) return JSON.parse(r); } catch {}
  return JSON.parse(JSON.stringify(SEED_DB));
})();

let _subs = new Set();

function getDB() { return _db; }

function updateDB(fn) {
  _db = fn(_db);
  _db = { ..._db, _ts: Date.now() };
  try { localStorage.setItem(DB_KEY, JSON.stringify(_db)); } catch {}
  _subs.forEach(fn => fn(_db));
  try {
    const ch = new BroadcastChannel(CHAN);
    ch.postMessage(_db);
    ch.close();
  } catch {}
}

function useDB() {
  const [db, setDb] = useState(() => getDB());
  useEffect(() => {
    _subs.add(setDb);
    let ch;
    try {
      ch = new BroadcastChannel(CHAN);
      ch.onmessage = e => { _db = e.data; setDb(e.data); };
    } catch {}
    return () => { _subs.delete(setDb); try { ch?.close(); } catch {} };
  }, []);
  return [db, updateDB];
}

/* helpers */
function getSession(db, classId) {
  const cls = findClass(db, classId);
  if (!cls) return null;
  return db.sessions[classId] ?? buildDefaultSession(cls);
}
function findClass(db, classId) {
  for (const t of db.teachers) for (const c of t.classes) if (c.id === classId) return c;
  return null;
}
function findTeacherByClass(db, classId) {
  for (const t of db.teachers) for (const c of t.classes) if (c.id === classId) return t;
  return null;
}
function updateSession(classId, fn) {
  updateDB(db => {
    const existing = db.sessions[classId] ?? buildDefaultSession(findClass(db, classId));
    return { ...db, sessions: { ...db.sessions, [classId]: { ...fn(existing), lastUpdated: Date.now() } } };
  });
}
function findClassByCode(db, code) {
  for (const t of db.teachers)
    for (const c of t.classes)
      if (c.code.toUpperCase() === code.toUpperCase()) return { teacher: t, cls: c };
  return null;
}

/* ══════════════════════════════════════════════════════════════
   TIMER TICK HOOK
══════════════════════════════════════════════════════════════ */
function useTimerTicks(classId, widgets) {
  useEffect(() => {
    const running = widgets.filter(w => w.type === "timer" && w.running);
    if (!running.length) return;
    const id = setInterval(() => {
      updateSession(classId, s => ({
        ...s,
        whiteboard: {
          ...s.whiteboard,
          widgets: s.whiteboard.widgets.map(w => {
            if (w.type !== "timer" || !w.running) return w;
            const elapsed = (Date.now() - w.startedAt) / 1000;
            const remaining = Math.max(0, w.totalSeconds - elapsed);
            if (remaining <= 0) return { ...w, running: false, remaining: 0 };
            return { ...w, remaining };
          }),
        },
      }));
    }, 250);
    return () => clearInterval(id);
  }, [classId, widgets.filter(w => w.type === "timer" && w.running).map(w => w.id).join(",")]);
}

/* ══════════════════════════════════════════════════════════════
   GLOBAL STYLES
══════════════════════════════════════════════════════════════ */
function Styles() {
  return (
    <style>{`
      @import url('${FONT_URL}');
      *{box-sizing:border-box;margin:0;padding:0}
      body{font-family:'Outfit',sans-serif;-webkit-font-smoothing:antialiased}
      .syne{font-family:'Syne',sans-serif}
      .outfit{font-family:'Outfit',sans-serif}
      input,textarea,select,button{font-family:'Outfit',sans-serif}
      button{cursor:pointer;border:none;background:none}
      ::-webkit-scrollbar{width:5px;height:5px}
      ::-webkit-scrollbar-track{background:transparent}
      ::-webkit-scrollbar-thumb{background:rgba(128,128,128,.25);border-radius:3px}

      /* MC = Mission Control (teacher dark) */
      .mc{--bg:#0b0f1a;--surf:#111827;--card:#1a2235;--card2:#1e293b;
          --bdr:#2d3748;--bdr2:#374151;--cyan:#06b6d4;--cyan2:#0891b2;
          --green:#10b981;--amber:#f59e0b;--red:#ef4444;--purple:#8b5cf6;
          --txt:#f1f5f9;--muted:#64748b;--muted2:#94a3b8;
          background:var(--bg);color:var(--txt)}
      /* WW = WonderWoods (student light) */
      .ww{--bg:#f0faf4;--surf:#ffffff;--card:#f8fffe;--card2:#ecfdf5;
          --bdr:#bbf7d0;--bdr2:#86efac;--green:#16a34a;--teal:#0d9488;
          --blue:#2563eb;--amber:#d97706;--red:#dc2626;
          --txt:#0f172a;--muted:#4b7a5e;--muted2:#6b9e78;
          background:var(--bg);color:var(--txt)}

      @keyframes fadeUp{from{opacity:0;transform:translateY(12px)}to{opacity:1;transform:translateY(0)}}
      @keyframes fadeIn{from{opacity:0}to{opacity:1}}
      @keyframes pulse{0%,100%{opacity:1}50%{opacity:.45}}
      @keyframes ring{0%,100%{transform:rotate(0)}8%{transform:rotate(-18deg)}16%{transform:rotate(18deg)}24%{transform:rotate(-12deg)}32%{transform:rotate(12deg)}40%{transform:rotate(-6deg)}48%{transform:rotate(0)}}
      @keyframes shake{0%,100%{transform:translateX(0)}20%{transform:translateX(-6px)}40%{transform:translateX(6px)}60%{transform:translateX(-4px)}80%{transform:translateX(4px)}}
      @keyframes freeze{0%{opacity:0;transform:scale(1.04)}100%{opacity:1;transform:scale(1)}}
      @keyframes coinFloat{0%{opacity:1;transform:translateY(0) scale(1)}100%{opacity:0;transform:translateY(-40px) scale(1.3)}}
      @keyframes bob{0%,100%{transform:translateY(0)}50%{transform:translateY(-7px)}}
      @keyframes glow{0%,100%{box-shadow:0 0 20px rgba(6,182,212,.3)}50%{box-shadow:0 0 40px rgba(6,182,212,.7)}}
      @keyframes scanline{0%{transform:translateY(-100%)}100%{transform:translateY(100vh)}}

      .fu{animation:fadeUp .35s cubic-bezier(.22,1,.36,1) both}
      .fi{animation:fadeIn .25s ease both}
      .ring{animation:ring .7s ease}
      .shake{animation:shake .4s ease}
      .bob{animation:bob 2.6s ease-in-out infinite}
      .glow-pulse{animation:glow 2s ease-in-out infinite}
      .pulse-dot{animation:pulse 1.4s ease-in-out infinite}

      .btn-mc{padding:8px 18px;border-radius:9px;font-size:13px;font-weight:600;transition:all .15s;cursor:pointer}
      .btn-mc-primary{background:var(--cyan);color:#fff;border:none}
      .btn-mc-primary:hover{background:var(--cyan2);transform:translateY(-1px)}
      .btn-mc-ghost{background:transparent;border:1px solid var(--bdr);color:var(--muted2)}
      .btn-mc-ghost:hover{border-color:var(--bdr2);color:var(--txt)}
      .btn-mc-danger{background:rgba(239,68,68,.12);border:1px solid rgba(239,68,68,.35);color:var(--red)}
      .btn-mc-danger:hover{background:rgba(239,68,68,.2)}
      .btn-mc-success{background:rgba(16,185,129,.12);border:1px solid rgba(16,185,129,.35);color:var(--green)}

      .card-mc{background:var(--card);border:1px solid var(--bdr);border-radius:14px;padding:20px}
      .card-ww{background:var(--surf);border:1.5px solid var(--bdr);border-radius:18px;padding:20px}

      .tag{display:inline-flex;align-items:center;gap:5px;padding:3px 10px;border-radius:20px;font-size:11px;font-weight:600;letter-spacing:.02em}
      .tag-cyan{background:rgba(6,182,212,.12);border:1px solid rgba(6,182,212,.3);color:var(--cyan)}
      .tag-green{background:rgba(16,185,129,.12);border:1px solid rgba(16,185,129,.3);color:var(--green)}
      .tag-amber{background:rgba(245,158,11,.12);border:1px solid rgba(245,158,11,.3);color:var(--amber)}
      .tag-red{background:rgba(239,68,68,.12);border:1px solid rgba(239,68,68,.3);color:var(--red)}
      .tag-purple{background:rgba(139,92,246,.12);border:1px solid rgba(139,92,246,.3);color:var(--purple)}

      .input-mc{width:100%;padding:9px 13px;border-radius:9px;background:rgba(0,0,0,.25);border:1px solid var(--bdr);color:var(--txt);font-size:14px;outline:none;transition:border .15s}
      .input-mc:focus{border-color:var(--cyan)}
      .input-mc::placeholder{color:var(--muted)}
      .input-ww{width:100%;padding:10px 14px;border-radius:11px;background:#fff;border:1.5px solid var(--bdr);color:var(--txt);font-size:14px;outline:none;transition:border .15s}
      .input-ww:focus{border-color:var(--green)}
    `}</style>
  );
}

/* ══════════════════════════════════════════════════════════════
   ROOT ROUTER
══════════════════════════════════════════════════════════════ */
export default function App() {
  const [view, setView] = useState("landing"); // landing | teacherAuth | teacherDash | studentLogin | studentHub
  const [teacherId, setTeacherId] = useState(null);
  const [activeClassId, setActiveClassId] = useState(null);
  const [studentCtx, setStudentCtx] = useState(null); // {studentId, classId}

  return (
    <>
      <Styles />
      {view === "landing" && <Landing onTeacher={() => setView("teacherAuth")} onStudent={() => setView("studentLogin")} />}
      {view === "teacherAuth" && (
        <TeacherAuth
          onSuccess={(tid, cid) => { setTeacherId(tid); setActiveClassId(cid); setView("teacherDash"); }}
          onBack={() => setView("landing")}
        />
      )}
      {view === "teacherDash" && (
        <TeacherDashboard
          teacherId={teacherId}
          activeClassId={activeClassId}
          setActiveClassId={setActiveClassId}
          onBack={() => setView("landing")}
        />
      )}
      {view === "studentLogin" && (
        <StudentLogin
          onSuccess={(ctx) => { setStudentCtx(ctx); setView("studentHub"); }}
          onBack={() => setView("landing")}
        />
      )}
      {view === "studentHub" && studentCtx && (
        <StudentHub ctx={studentCtx} onBack={() => setView("landing")} />
      )}
    </>
  );
}

/* ══════════════════════════════════════════════════════════════
   LANDING PAGE
══════════════════════════════════════════════════════════════ */
function Landing({ onTeacher, onStudent }) {
  const [email, setEmail] = useState("");
  const [joined, setJoined] = useState(false);

  return (
    <div style={{ minHeight: "100vh", background: "#080d18", position: "relative", overflow: "hidden", display: "flex", flexDirection: "column" }}>
      {/* animated grid */}
      <div style={{ position: "absolute", inset: 0, backgroundImage: "linear-gradient(rgba(6,182,212,.04) 1px,transparent 1px),linear-gradient(90deg,rgba(6,182,212,.04) 1px,transparent 1px)", backgroundSize: "48px 48px" }} />
      {/* scanline effect */}
      <div style={{ position: "absolute", inset: 0, background: "linear-gradient(transparent 50%,rgba(0,0,0,.015) 50%)", backgroundSize: "100% 3px", pointerEvents: "none", opacity: .4 }} />

      {/* nav */}
      <nav style={{ position: "relative", zIndex: 10, display: "flex", alignItems: "center", padding: "20px 40px", borderBottom: "1px solid rgba(6,182,212,.08)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <div style={{ width: 36, height: 36, borderRadius: 10, background: "linear-gradient(135deg,#06b6d4,#3b82f6)", display: "grid", placeItems: "center" }}>
            <span className="syne" style={{ color: "#fff", fontWeight: 800, fontSize: 16 }}>C</span>
          </div>
          <span className="syne" style={{ color: "#f1f5f9", fontSize: 18, fontWeight: 700, letterSpacing: "-.01em" }}>Cathedra</span>
          <span style={{ background: "rgba(6,182,212,.15)", border: "1px solid rgba(6,182,212,.3)", borderRadius: 20, padding: "2px 9px", fontSize: 10, fontWeight: 700, color: "#06b6d4", letterSpacing: ".08em" }}>MULTI-TENANT</span>
        </div>
        <div style={{ marginLeft: "auto", display: "flex", gap: 10 }}>
          <button onClick={onTeacher} className="btn-mc btn-mc-ghost" style={{ fontSize: 13 }}>Teacher Login</button>
          <button onClick={onStudent} style={{ padding: "7px 18px", borderRadius: 9, background: "linear-gradient(135deg,#06b6d4,#3b82f6)", color: "#fff", fontSize: 13, fontWeight: 600, border: "none" }}>Student Login</button>
        </div>
      </nav>

      {/* hero */}
      <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: "60px 24px", position: "relative", zIndex: 5, textAlign: "center" }}>
        <div className="fu" style={{ animationDelay: "0s" }}>
          <div style={{ display: "inline-flex", alignItems: "center", gap: 8, background: "rgba(6,182,212,.1)", border: "1px solid rgba(6,182,212,.25)", borderRadius: 20, padding: "5px 14px", marginBottom: 24 }}>
            <div className="pulse-dot" style={{ width: 7, height: 7, borderRadius: "50%", background: "#10b981" }} />
            <span style={{ fontSize: 12, color: "#06b6d4", fontWeight: 600, letterSpacing: ".06em" }}>LIVE CLASSROOM OS · NOW IN MULTI-TENANT</span>
          </div>
        </div>

        <h1 className="syne fu" style={{ fontSize: "clamp(2.6rem,7vw,5rem)", fontWeight: 800, lineHeight: 1.05, color: "#f1f5f9", marginBottom: 20, animationDelay: ".08s", maxWidth: 800 }}>
          Every teacher.<br />
          <span style={{ background: "linear-gradient(90deg,#06b6d4,#3b82f6)", WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent" }}>Their own classroom.</span>
        </h1>

        <p className="fu" style={{ fontSize: 18, color: "#64748b", lineHeight: 1.7, maxWidth: 560, marginBottom: 40, animationDelay: ".16s" }}>
          Multi-tenant classroom management with real-time sync, an activity library, draggable whiteboard widgets, and a Master Freeze switch for instant attention.
        </p>

        <div className="fu" style={{ display: "flex", gap: 14, justifyContent: "center", flexWrap: "wrap", marginBottom: 60, animationDelay: ".22s" }}>
          <button onClick={onTeacher} style={{ padding: "14px 32px", borderRadius: 12, background: "linear-gradient(135deg,#06b6d4,#3b82f6)", color: "#fff", fontSize: 15, fontWeight: 700, boxShadow: "0 0 32px rgba(6,182,212,.3)" }} className="syne">
            Teacher Command Center →
          </button>
          <button onClick={onStudent} style={{ padding: "14px 32px", borderRadius: 12, border: "1px solid #2d3748", background: "rgba(255,255,255,.04)", color: "#f1f5f9", fontSize: 15, fontWeight: 600 }}>
            Join as Student
          </button>
        </div>

        {/* feature pills */}
        <div className="fu" style={{ display: "flex", gap: 10, flexWrap: "wrap", justifyContent: "center", marginBottom: 48, animationDelay: ".3s" }}>
          {["⚡ &lt;50ms Real-Time Sync", "🏫 Multi-Tenant Architecture", "📚 Pre-Made Activity Library", "🔒 Class Code Isolation", "❄️ Master Screen Freeze", "🪙 Coin Economy", "🐾 Pet Lounge"].map(f => (
            <span key={f} style={{ padding: "6px 14px", borderRadius: 20, background: "rgba(255,255,255,.04)", border: "1px solid rgba(255,255,255,.08)", fontSize: 12, color: "#94a3b8" }} dangerouslySetInnerHTML={{ __html: f }} />
          ))}
        </div>

        {/* waitlist */}
        <div className="fu" style={{ background: "rgba(6,182,212,.06)", border: "1px solid rgba(6,182,212,.18)", borderRadius: 20, padding: "28px 32px", maxWidth: 520, width: "100%", animationDelay: ".38s" }}>
          <div className="syne" style={{ fontSize: 18, fontWeight: 700, color: "#f1f5f9", marginBottom: 6 }}>🚀 Full LMS coming this Fall</div>
          <p style={{ fontSize: 14, color: "#64748b", marginBottom: 18 }}>AI lesson architect, gradebook, district analytics, and parent portal.</p>
          {joined ? (
            <div style={{ color: "#10b981", fontWeight: 600 }}>✓ You're on the waitlist!</div>
          ) : (
            <div style={{ display: "flex", gap: 8 }}>
              <input value={email} onChange={e => setEmail(e.target.value)} placeholder="your@school.edu" className="input-mc" style={{ flex: 1 }} />
              <button onClick={() => { if (email) setJoined(true); }} style={{ padding: "9px 20px", borderRadius: 9, background: "#06b6d4", color: "#fff", fontWeight: 700, fontSize: 13, border: "none", whiteSpace: "nowrap" }}>
                Join Waitlist
              </button>
            </div>
          )}
        </div>
      </div>

      {/* demo hint */}
      <div style={{ position: "relative", zIndex: 5, textAlign: "center", padding: "16px 24px 28px", color: "#374151", fontSize: 13 }}>
        Demo teachers: <strong style={{ color: "#06b6d4" }}>reyes@cathedra.app / teach123</strong> &nbsp;·&nbsp; <strong style={{ color: "#06b6d4" }}>chen@cathedra.app / teach456</strong>
      </div>
    </div>
  );
}

/* ══════════════════════════════════════════════════════════════
   TEACHER AUTH  (login + signup)
══════════════════════════════════════════════════════════════ */
function TeacherAuth({ onSuccess, onBack }) {
  const [db, updateDB] = useDB();
  const [mode, setMode] = useState("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);

  const login = async () => {
    setLoading(true); setErr("");
    await new Promise(r => setTimeout(r, 400));
    const t = db.teachers.find(t => t.email === email && t.password === password);
    if (!t) { setErr("Invalid email or password."); setLoading(false); return; }
    onSuccess(t.id, t.classes[0]?.id);
  };

  const signup = async () => {
    setLoading(true); setErr("");
    await new Promise(r => setTimeout(r, 400));
    if (!name || !email || !password) { setErr("All fields required."); setLoading(false); return; }
    if (db.teachers.find(t => t.email === email)) { setErr("Email already registered."); setLoading(false); return; }
    const tid = genId();
    const classCode = genCode(5);
    const cid = genId();
    const newTeacher = {
      id: tid, name, email, password,
      classes: [{
        id: cid, name: "My First Class", code: classCode,
        students: [], library: [],
      }],
    };
    updateDB(db => ({ ...db, teachers: [...db.teachers, newTeacher] }));
    setTimeout(() => onSuccess(tid, cid), 100);
  };

  return (
    <div className="mc" style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
      <div style={{ maxWidth: 420, width: "100%", background: "var(--card)", border: "1px solid var(--bdr)", borderRadius: 20, padding: 36 }} className="fu">
        <button onClick={onBack} style={{ color: "var(--muted)", fontSize: 13, marginBottom: 24 }}>← Back</button>
        <div style={{ textAlign: "center", marginBottom: 28 }}>
          <div style={{ fontSize: 36, marginBottom: 8 }}>🎓</div>
          <div className="syne" style={{ fontSize: 22, fontWeight: 700, color: "var(--txt)", marginBottom: 4 }}>
            {mode === "login" ? "Teacher Login" : "Create Account"}
          </div>
          <div style={{ fontSize: 14, color: "var(--muted)" }}>
            {mode === "login" ? "Access your Mission Control" : "Start your free Cathedra account"}
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {mode === "signup" && (
            <div>
              <label style={{ fontSize: 11, fontWeight: 600, color: "var(--muted2)", textTransform: "uppercase", letterSpacing: ".08em", display: "block", marginBottom: 5 }}>Full Name</label>
              <input className="input-mc" value={name} onChange={e => setName(e.target.value)} placeholder="Ms. Reyes" />
            </div>
          )}
          <div>
            <label style={{ fontSize: 11, fontWeight: 600, color: "var(--muted2)", textTransform: "uppercase", letterSpacing: ".08em", display: "block", marginBottom: 5 }}>Email</label>
            <input className="input-mc" type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="you@school.edu" />
          </div>
          <div>
            <label style={{ fontSize: 11, fontWeight: 600, color: "var(--muted2)", textTransform: "uppercase", letterSpacing: ".08em", display: "block", marginBottom: 5 }}>Password</label>
            <input className="input-mc" type="password" value={password} onChange={e => setPassword(e.target.value)} placeholder="••••••••" onKeyDown={e => e.key === "Enter" && (mode === "login" ? login() : signup())} />
          </div>
          {err && <div style={{ background: "rgba(239,68,68,.1)", border: "1px solid rgba(239,68,68,.3)", borderRadius: 8, padding: "8px 12px", fontSize: 13, color: "var(--red)" }}>{err}</div>}
          <button onClick={mode === "login" ? login : signup} disabled={loading} className="btn-mc btn-mc-primary" style={{ marginTop: 4, padding: "11px", fontSize: 14, fontWeight: 700, opacity: loading ? .7 : 1 }}>
            {loading ? "Authenticating…" : mode === "login" ? "Sign In →" : "Create Account →"}
          </button>
        </div>

        <div style={{ textAlign: "center", marginTop: 20, fontSize: 13, color: "var(--muted)" }}>
          {mode === "login" ? (
            <>Don't have an account?{" "}<button onClick={() => setMode("signup")} style={{ color: "var(--cyan)", fontWeight: 600 }}>Sign up free</button></>
          ) : (
            <>Already have an account?{" "}<button onClick={() => setMode("login")} style={{ color: "var(--cyan)", fontWeight: 600 }}>Sign in</button></>
          )}
        </div>
        {mode === "login" && (
          <div style={{ marginTop: 16, padding: "10px 14px", background: "rgba(6,182,212,.06)", borderRadius: 10, fontSize: 12, color: "var(--muted)" }}>
            Demo: <strong style={{ color: "var(--cyan)" }}>reyes@cathedra.app</strong> / <strong style={{ color: "var(--cyan)" }}>teach123</strong>
          </div>
        )}
      </div>
    </div>
  );
}

/* ══════════════════════════════════════════════════════════════
   TEACHER DASHBOARD
══════════════════════════════════════════════════════════════ */
function TeacherDashboard({ teacherId, activeClassId, setActiveClassId, onBack }) {
  const [db, setDb] = useDB();
  const [tab, setTab] = useState("whiteboard"); // whiteboard | library | roster | fulfillment | settings
  const [showClassMgr, setShowClassMgr] = useState(false);
  const [coinPops, setCoinPops] = useState({});
  const [freezeAnim, setFreezeAnim] = useState(false);

  const teacher = db.teachers.find(t => t.id === teacherId);
  if (!teacher) return null;
  const cls = teacher.classes.find(c => c.id === activeClassId) || teacher.classes[0];
  if (!cls) return <div className="mc" style={{ minHeight: "100vh", display: "grid", placeItems: "center" }}>No class found.</div>;
  const session = getSession(db, cls.id);

  useTimerTicks(cls.id, session.whiteboard.widgets);

  const awardCoins = (studentId, amount = 10) => {
    updateDB(db => ({
      ...db,
      sessions: {
        ...db.sessions,
        [cls.id]: {
          ...getSession(db, cls.id),
          studentStates: {
            ...getSession(db, cls.id).studentStates,
            [studentId]: {
              ...getSession(db, cls.id).studentStates?.[studentId],
              coins: (getSession(db, cls.id).studentStates?.[studentId]?.coins ?? 0) + amount,
            },
          },
        },
      },
    }));
    setCoinPops(p => ({ ...p, [studentId]: Date.now() }));
    setTimeout(() => setCoinPops(p => { const n = { ...p }; delete n[studentId]; return n; }), 1000);
  };

  const toggleFreeze = () => {
    setFreezeAnim(true);
    setTimeout(() => setFreezeAnim(false), 600);
    updateSession(cls.id, s => ({ ...s, screenFrozen: !s.screenFrozen }));
  };

  const closeLesson = () => updateSession(cls.id, s => ({ ...s, lessonOpen: false }));
  const openLesson = () => updateSession(cls.id, s => ({ ...s, lessonOpen: true }));

  const activateWidget = (libraryItem) => {
    const wid = genId();
    const baseWidget = {
      id: wid, libraryId: libraryItem.id, type: libraryItem.type, title: libraryItem.title,
      x: 40 + Math.random() * 200, y: 40 + Math.random() * 100,
      w: libraryItem.type === "timer" ? 260 : 380,
      h: libraryItem.type === "timer" ? 180 : libraryItem.type === "poll" ? 280 : 220,
      minimized: false,
    };
    let extra = {};
    if (libraryItem.type === "bellringer") extra = { content: libraryItem.content, open: true };
    if (libraryItem.type === "poll") extra = { question: libraryItem.question, options: libraryItem.options, open: true, votes: {} };
    if (libraryItem.type === "timer") extra = { totalSeconds: libraryItem.seconds, remaining: libraryItem.seconds, running: false };

    updateSession(cls.id, s => ({
      ...s,
      whiteboard: { ...s.whiteboard, widgets: [...s.whiteboard.widgets, { ...baseWidget, ...extra }] },
    }));
    setTab("whiteboard");
  };

  const removeWidget = (wid) => updateSession(cls.id, s => ({
    ...s,
    whiteboard: { ...s.whiteboard, widgets: s.whiteboard.widgets.filter(w => w.id !== wid) },
  }));

  const updateWidget = (wid, patch) => updateSession(cls.id, s => ({
    ...s,
    whiteboard: { ...s.whiteboard, widgets: s.whiteboard.widgets.map(w => w.id === wid ? { ...w, ...patch } : w) },
  }));

  const clearHand = (sid) => updateSession(cls.id, s => ({
    ...s,
    studentStates: { ...s.studentStates, [sid]: { ...s.studentStates[sid], handRaised: false } },
  }));

  const approveFulfillment = (fid) => updateSession(cls.id, s => ({
    ...s,
    fulfillmentQueue: s.fulfillmentQueue.map(f => f.id === fid ? { ...f, status: "approved" } : f),
  }));

  const handsRaised = cls.students.filter(st => session.studentStates[st.id]?.handRaised);
  const pendingFulfillment = session.fulfillmentQueue.filter(f => f.status === "pending");
  const totalBadge = handsRaised.length + pendingFulfillment.length;

  return (
    <div className="mc" style={{ minHeight: "100vh", display: "flex", flexDirection: "column" }}>
      {/* ── Top Bar ── */}
      <header style={{ background: "var(--surf)", borderBottom: "1px solid var(--bdr)", height: 54, display: "flex", alignItems: "center", gap: 12, padding: "0 20px", flexShrink: 0 }}>
        <button onClick={onBack} style={{ color: "var(--muted)", fontSize: 13 }}>← Exit</button>
        <div style={{ width: 1, height: 18, background: "var(--bdr)" }} />

        {/* Class selector */}
        <div style={{ position: "relative" }}>
          <button onClick={() => setShowClassMgr(o => !o)} style={{ display: "flex", alignItems: "center", gap: 8, padding: "5px 12px", borderRadius: 8, background: "rgba(6,182,212,.08)", border: "1px solid rgba(6,182,212,.2)", color: "var(--txt)", fontSize: 13, fontWeight: 600 }}>
            <span>{cls.name}</span>
            <span style={{ background: "rgba(6,182,212,.2)", borderRadius: 5, padding: "1px 7px", fontSize: 11, color: "var(--cyan)", fontWeight: 700 }}>{cls.code}</span>
            <span style={{ color: "var(--muted)", fontSize: 10 }}>▾</span>
          </button>
          {showClassMgr && (
            <ClassDropdown
              teacher={teacher}
              activeId={cls.id}
              onSelect={(id) => { setActiveClassId(id); setShowClassMgr(false); }}
              onClose={() => setShowClassMgr(false)}
              onNewClass={() => {
                const cid = genId();
                updateDB(db => ({
                  ...db,
                  teachers: db.teachers.map(t => t.id === teacherId ? {
                    ...t,
                    classes: [...t.classes, { id: cid, name: "New Class", code: genCode(5), students: [], library: [] }],
                  } : t),
                }));
                setActiveClassId(cid);
                setShowClassMgr(false);
              }}
            />
          )}
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <div className="pulse-dot" style={{ width: 7, height: 7, borderRadius: "50%", background: "#10b981" }} />
          <span style={{ fontSize: 12, color: "#10b981" }}>Live · {cls.students.length} students</span>
        </div>

        <div style={{ marginLeft: "auto", display: "flex", gap: 10, alignItems: "center" }}>
          {/* MASTER FREEZE */}
          <button
            onClick={toggleFreeze}
            className={freezeAnim ? "shake" : ""}
            style={{ display: "flex", alignItems: "center", gap: 7, padding: "7px 16px", borderRadius: 10, background: session.screenFrozen ? "rgba(139,92,246,.2)" : "rgba(255,255,255,.05)", border: `1px solid ${session.screenFrozen ? "rgba(139,92,246,.6)" : "rgba(255,255,255,.12)"}`, color: session.screenFrozen ? "#8b5cf6" : "var(--muted2)", fontWeight: 700, fontSize: 13, transition: "all .2s", boxShadow: session.screenFrozen ? "0 0 20px rgba(139,92,246,.35)" : "none" }}
          >
            <span style={{ fontSize: 16 }}>{session.screenFrozen ? "❄️" : "🌡️"}</span>
            {session.screenFrozen ? "SCREENS FROZEN" : "Freeze Screens"}
          </button>

          {totalBadge > 0 && (
            <div className="ring" style={{ display: "flex", alignItems: "center", gap: 6, padding: "6px 14px", borderRadius: 10, background: "rgba(239,68,68,.1)", border: "1px solid rgba(239,68,68,.3)" }}>
              <span style={{ fontSize: 14 }}>🔔</span>
              <span style={{ color: "var(--red)", fontWeight: 700, fontSize: 13 }}>{totalBadge}</span>
            </div>
          )}

          {session.lessonOpen
            ? <button onClick={closeLesson} className="btn-mc btn-mc-danger" style={{ fontSize: 12 }}>Close Lesson</button>
            : <button onClick={openLesson} className="btn-mc btn-mc-success" style={{ fontSize: 12 }}>Reopen Lesson</button>}
        </div>
      </header>

      {/* ── Tab Bar ── */}
      <div style={{ background: "var(--surf)", borderBottom: "1px solid var(--bdr)", display: "flex", padding: "0 20px", flexShrink: 0 }}>
        {[
          ["whiteboard", "🖥 Whiteboard"],
          ["library", "📚 Activity Library"],
          ["roster", "👥 Roster & Coins"],
          ["fulfillment", `📬 Fulfillment${pendingFulfillment.length ? ` (${pendingFulfillment.length})` : ""}`],
          ["settings", "⚙️ Class Settings"],
        ].map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} style={{ padding: "12px 18px", fontSize: 13, fontWeight: 600, color: tab === k ? "var(--cyan)" : "var(--muted)", borderBottom: `2px solid ${tab === k ? "var(--cyan)" : "transparent"}`, transition: "all .2s", whiteSpace: "nowrap" }}>
            {l}
          </button>
        ))}
      </div>

      {/* ── Tab Content ── */}
      <div style={{ flex: 1, overflow: "auto" }}>
        {tab === "whiteboard" && <WhiteboardTab cls={cls} session={session} updateWidget={updateWidget} removeWidget={removeWidget} onGoLibrary={() => setTab("library")} clearHand={clearHand} handsRaised={handsRaised} />}
        {tab === "library" && <LibraryTab cls={cls} teacherId={teacherId} onActivate={activateWidget} />}
        {tab === "roster" && <RosterTab cls={cls} session={session} teacherId={teacherId} awardCoins={awardCoins} coinPops={coinPops} />}
        {tab === "fulfillment" && <FulfillmentTab session={session} cls={cls} onApprove={approveFulfillment} />}
        {tab === "settings" && <SettingsTab cls={cls} session={session} teacherId={teacherId} />}
      </div>
    </div>
  );
}

/* ─── Class Dropdown ─── */
function ClassDropdown({ teacher, activeId, onSelect, onClose, onNewClass }) {
  return (
    <div className="fi" style={{ position: "absolute", top: "calc(100% + 6px)", left: 0, zIndex: 100, background: "var(--card2)", border: "1px solid var(--bdr)", borderRadius: 12, padding: 8, minWidth: 240, boxShadow: "0 8px 32px rgba(0,0,0,.5)" }}>
      {teacher.classes.map(c => (
        <button key={c.id} onClick={() => onSelect(c.id)} style={{ display: "flex", alignItems: "center", gap: 8, width: "100%", padding: "8px 12px", borderRadius: 8, background: c.id === activeId ? "rgba(6,182,212,.1)" : "transparent", color: "var(--txt)", fontSize: 13, textAlign: "left" }}>
          <span style={{ flex: 1, fontWeight: c.id === activeId ? 700 : 400 }}>{c.name}</span>
          <span style={{ background: "rgba(6,182,212,.15)", borderRadius: 5, padding: "1px 7px", fontSize: 11, color: "var(--cyan)", fontWeight: 700 }}>{c.code}</span>
          <span style={{ fontSize: 11, color: "var(--muted)" }}>{c.students.length} students</span>
        </button>
      ))}
      <div style={{ borderTop: "1px solid var(--bdr)", margin: "6px 0" }} />
      <button onClick={onNewClass} style={{ display: "flex", alignItems: "center", gap: 8, width: "100%", padding: "8px 12px", borderRadius: 8, color: "var(--cyan)", fontSize: 13, fontWeight: 600 }}>
        <span>+</span> New Class
      </button>
    </div>
  );
}

/* ══════════════════════════════════════════════════════════════
   WHITEBOARD TAB
══════════════════════════════════════════════════════════════ */
function WhiteboardTab({ cls, session, updateWidget, removeWidget, onGoLibrary, clearHand, handsRaised }) {
  const widgets = session.whiteboard.widgets;

  return (
    <div style={{ display: "grid", gridTemplateColumns: "1fr 300px", height: "calc(100vh - 108px)" }}>
      {/* Canvas */}
      <div style={{ position: "relative", overflow: "hidden", background: "radial-gradient(ellipse at 30% 30%,rgba(6,182,212,.04),transparent 70%),var(--bg)", borderRight: "1px solid var(--bdr)" }}>
        {/* background grid */}
        <div style={{ position: "absolute", inset: 0, backgroundImage: "linear-gradient(rgba(255,255,255,.02) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.02) 1px,transparent 1px)", backgroundSize: "32px 32px", pointerEvents: "none" }} />

        {widgets.length === 0 ? (
          <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", color: "var(--muted)", gap: 12 }}>
            <div style={{ fontSize: 48 }}>🖥️</div>
            <div className="syne" style={{ fontSize: 18, fontWeight: 600 }}>Whiteboard is empty</div>
            <div style={{ fontSize: 14, marginBottom: 8 }}>Activate items from your Activity Library</div>
            <button onClick={onGoLibrary} className="btn-mc btn-mc-primary" style={{ fontSize: 14 }}>Open Library →</button>
          </div>
        ) : (
          widgets.map(w => (
            <DraggableWidget key={w.id} widget={w} onUpdate={patch => updateWidget(w.id, patch)} onRemove={() => removeWidget(w.id)} classId={cls.id} />
          ))
        )}
      </div>

      {/* Right rail */}
      <div style={{ display: "flex", flexDirection: "column", gap: 0, overflow: "auto" }}>
        {/* Active widgets list */}
        <div style={{ padding: 16, borderBottom: "1px solid var(--bdr)" }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: "var(--muted)", textTransform: "uppercase", letterSpacing: ".1em", marginBottom: 10 }}>Active Widgets ({widgets.length})</div>
          {widgets.length === 0 ? (
            <div style={{ fontSize: 12, color: "var(--muted)", fontStyle: "italic" }}>None active</div>
          ) : widgets.map(w => (
            <div key={w.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "7px 0", borderBottom: "1px solid rgba(255,255,255,.04)" }}>
              <span style={{ fontSize: 14 }}>{w.type === "bellringer" ? "📝" : w.type === "poll" ? "📊" : "⏱"}</span>
              <span style={{ flex: 1, fontSize: 13, color: "var(--txt)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{w.title}</span>
              <button onClick={() => updateWidget(w.id, { minimized: !w.minimized })} style={{ fontSize: 11, color: "var(--muted)", padding: "2px 6px", borderRadius: 4, border: "1px solid var(--bdr)" }}>{w.minimized ? "⬆" : "⬇"}</button>
              <button onClick={() => removeWidget(w.id)} style={{ color: "var(--red)", fontSize: 14 }}>✕</button>
            </div>
          ))}
          <button onClick={onGoLibrary} className="btn-mc btn-mc-ghost" style={{ marginTop: 10, width: "100%", fontSize: 12 }}>+ Activate from Library</button>
        </div>

        {/* Hands raised */}
        {handsRaised.length > 0 && (
          <div style={{ padding: 16, borderBottom: "1px solid var(--bdr)" }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: "var(--amber)", textTransform: "uppercase", letterSpacing: ".1em", marginBottom: 10 }}>✋ Raised Hands ({handsRaised.length})</div>
            {handsRaised.map(st => (
              <div key={st.id} style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
                <Avatar name={st.name} size={28} />
                <span style={{ flex: 1, fontSize: 13 }}>{st.name}</span>
                <button onClick={() => clearHand(st.id)} style={{ fontSize: 11, padding: "3px 8px", borderRadius: 5, background: "rgba(245,158,11,.12)", border: "1px solid rgba(245,158,11,.3)", color: "var(--amber)" }}>Clear</button>
              </div>
            ))}
          </div>
        )}

        {/* Live responses */}
        <div style={{ padding: 16, flex: 1, overflow: "auto" }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: "var(--muted)", textTransform: "uppercase", letterSpacing: ".1em", marginBottom: 10 }}>Live Student Responses</div>
          {widgets.filter(w => w.type === "bellringer" || w.type === "poll").map(w => (
            <div key={w.id} style={{ marginBottom: 14 }}>
              <div style={{ fontSize: 12, fontWeight: 600, color: "var(--cyan)", marginBottom: 6 }}>{w.title}</div>
              {cls.students.map(st => {
                const ss = session.studentStates[st.id] || {};
                const answer = ss.answers?.[w.id];
                const vote = ss.votes?.[w.id];
                if (!answer && vote === undefined) return null;
                return (
                  <div key={st.id} style={{ padding: "5px 8px", borderRadius: 7, background: "rgba(255,255,255,.03)", marginBottom: 4, fontSize: 12 }}>
                    <span style={{ color: "var(--muted2)", fontWeight: 600 }}>{st.name}: </span>
                    <span style={{ color: "var(--txt)" }}>
                      {w.type === "bellringer" ? (answer || <em style={{ color: "var(--muted)" }}>No response</em>) : (vote !== undefined ? w.options[vote] : <em style={{ color: "var(--muted)" }}>No vote</em>)}
                    </span>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ─── Draggable Widget ─── */
function DraggableWidget({ widget: w, onUpdate, onRemove, classId }) {
  const dragRef = useRef(null);
  const elRef = useRef(null);

  useEffect(() => {
    const onMove = e => {
      if (!dragRef.current) return;
      const { startX, startY, origX, origY } = dragRef.current;
      onUpdate({ x: Math.max(0, origX + (e.clientX - startX)), y: Math.max(0, origY + (e.clientY - startY)) });
    };
    const onUp = () => { dragRef.current = null; };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => { window.removeEventListener("mousemove", onMove); window.removeEventListener("mouseup", onUp); };
  }, [onUpdate]);

  const startDrag = e => {
    if (e.target.closest("button,input,textarea,select")) return;
    e.preventDefault();
    dragRef.current = { startX: e.clientX, startY: e.clientY, origX: w.x, origY: w.y };
  };

  return (
    <div
      ref={elRef}
      style={{ position: "absolute", left: w.x, top: w.y, width: w.minimized ? 200 : w.w, background: "var(--card)", border: "1px solid var(--bdr)", borderRadius: 14, boxShadow: "0 4px 24px rgba(0,0,0,.5)", cursor: "grab", userSelect: "none", zIndex: 10, transition: "width .2s,height .2s" }}
      onMouseDown={startDrag}
    >
      {/* Handle */}
      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 12px", borderBottom: "1px solid rgba(255,255,255,.06)", background: "rgba(255,255,255,.03)", borderRadius: "14px 14px 0 0" }}>
        <span style={{ fontSize: 12 }}>{w.type === "bellringer" ? "📝" : w.type === "poll" ? "📊" : "⏱"}</span>
        <span style={{ flex: 1, fontSize: 12, fontWeight: 600, color: "var(--muted2)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{w.title}</span>
        <button onMouseDown={e => e.stopPropagation()} onClick={() => onUpdate({ minimized: !w.minimized })} style={{ color: "var(--muted)", fontSize: 12, padding: "1px 5px", borderRadius: 4, border: "1px solid var(--bdr)" }}>{w.minimized ? "⬆" : "⬇"}</button>
        <button onMouseDown={e => e.stopPropagation()} onClick={onRemove} style={{ color: "var(--red)", fontSize: 14, padding: "0 4px" }}>✕</button>
      </div>
      {!w.minimized && (
        <div style={{ padding: 14, height: w.h - 40, overflow: "auto" }} onMouseDown={e => e.stopPropagation()}>
          {w.type === "bellringer" && <BellringerWidget widget={w} onUpdate={onUpdate} classId={classId} />}
          {w.type === "poll" && <PollWidget widget={w} onUpdate={onUpdate} classId={classId} />}
          {w.type === "timer" && <TimerWidget widget={w} onUpdate={onUpdate} classId={classId} />}
        </div>
      )}
    </div>
  );
}

function BellringerWidget({ widget: w, onUpdate, classId }) {
  const [db] = useDB();
  const cls = findClass(db, classId);
  const session = getSession(db, classId);
  const responses = cls ? cls.students.filter(st => session.studentStates[st.id]?.answers?.[w.id]) : [];
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10, height: "100%" }}>
      <div style={{ fontSize: 14, fontWeight: 500, color: "var(--txt)", lineHeight: 1.5 }}>{w.content}</div>
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <button onClick={() => onUpdate({ open: !w.open })} style={{ padding: "4px 12px", borderRadius: 7, fontSize: 11, fontWeight: 700, background: w.open ? "rgba(16,185,129,.12)" : "rgba(239,68,68,.1)", border: `1px solid ${w.open ? "rgba(16,185,129,.3)" : "rgba(239,68,68,.3)"}`, color: w.open ? "var(--green)" : "var(--red)" }}>
          {w.open ? "Open" : "Closed"}
        </button>
        <span style={{ fontSize: 12, color: "var(--muted)" }}>{responses.length} / {cls?.students.length ?? 0} responses</span>
      </div>
      <div style={{ flex: 1, overflow: "auto" }}>
        {responses.map(st => (
          <div key={st.id} style={{ padding: "4px 8px", borderRadius: 6, background: "rgba(255,255,255,.03)", marginBottom: 3, fontSize: 12 }}>
            <strong style={{ color: "var(--cyan)" }}>{st.name}:</strong> <span style={{ color: "var(--txt)" }}>{session.studentStates[st.id]?.answers?.[w.id]}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function PollWidget({ widget: w, onUpdate, classId }) {
  const [db] = useDB();
  const session = getSession(db, classId);
  const totalVotes = Object.keys(session.studentStates).filter(sid => session.studentStates[sid]?.votes?.[w.id] !== undefined).length;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, height: "100%" }}>
      <div style={{ fontSize: 13, fontWeight: 500, color: "var(--txt)" }}>{w.question}</div>
      <div style={{ display: "flex", gap: 6 }}>
        <button onClick={() => onUpdate({ open: !w.open })} style={{ padding: "3px 10px", borderRadius: 6, fontSize: 11, fontWeight: 700, background: w.open ? "rgba(16,185,129,.12)" : "rgba(239,68,68,.1)", border: `1px solid ${w.open ? "rgba(16,185,129,.3)" : "rgba(239,68,68,.3)"}`, color: w.open ? "var(--green)" : "var(--red)" }}>
          {w.open ? "Open" : "Closed"}
        </button>
        <span style={{ fontSize: 11, color: "var(--muted)", alignSelf: "center" }}>{totalVotes} votes</span>
      </div>
      <div style={{ flex: 1, overflow: "auto" }}>
        {(w.options || []).map((opt, i) => {
          const cnt = Object.values(session.studentStates).filter(ss => ss?.votes?.[w.id] === i).length;
          const pct = totalVotes ? Math.round(cnt / totalVotes * 100) : 0;
          const colors = ["#06b6d4", "#10b981", "#f59e0b", "#8b5cf6"];
          return (
            <div key={i} style={{ marginBottom: 6 }}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, marginBottom: 2 }}>
                <span style={{ color: "var(--txt)" }}><b style={{ color: colors[i % 4] }}>{String.fromCharCode(65 + i)}.</b> {opt}</span>
                <span style={{ color: "var(--muted)" }}>{cnt} ({pct}%)</span>
              </div>
              <div style={{ height: 6, background: "rgba(255,255,255,.06)", borderRadius: 3 }}>
                <div style={{ height: "100%", width: `${pct}%`, background: colors[i % 4], borderRadius: 3, transition: "width .4s" }} />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function TimerWidget({ widget: w, onUpdate, classId }) {
  const rem = Math.max(0, w.running ? Math.round(w.remaining ?? w.totalSeconds) : Math.round(w.remaining ?? w.totalSeconds));
  const pct = w.totalSeconds > 0 ? (rem / w.totalSeconds) * 100 : 100;
  const m = Math.floor(rem / 60), s = rem % 60;
  const clr = pct > 50 ? "#06b6d4" : pct > 25 ? "#f59e0b" : "#ef4444";
  const R = 30, circ = 2 * Math.PI * R;

  const startTimer = () => onUpdate({ running: true, startedAt: Date.now() - ((w.totalSeconds - rem) * 1000) });
  const pauseTimer = () => onUpdate({ running: false, remaining: rem });
  const resetTimer = () => onUpdate({ running: false, remaining: w.totalSeconds, startedAt: null });

  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10, height: "100%", justifyContent: "center" }}>
      <div style={{ position: "relative", width: 90, height: 90 }}>
        <svg width={90} height={90} viewBox="0 0 72 72">
          <circle cx={36} cy={36} r={R} fill="none" stroke="rgba(255,255,255,.06)" strokeWidth={5} />
          <circle cx={36} cy={36} r={R} fill="none" stroke={clr} strokeWidth={5} strokeDasharray={circ} strokeDashoffset={circ * (1 - pct / 100)} strokeLinecap="round" transform="rotate(-90 36 36)" style={{ transition: "stroke-dashoffset .3s,stroke .5s" }} />
        </svg>
        <div className="syne" style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 18, fontWeight: 800, color: clr }}>
          {String(m).padStart(2, "0")}:{String(s).padStart(2, "0")}
        </div>
      </div>
      <div style={{ display: "flex", gap: 6 }}>
        {w.running
          ? <button onClick={pauseTimer} style={{ padding: "5px 12px", borderRadius: 7, background: "rgba(245,158,11,.12)", border: "1px solid rgba(245,158,11,.3)", color: "var(--amber)", fontSize: 12, fontWeight: 700 }}>⏸ Pause</button>
          : <button onClick={startTimer} style={{ padding: "5px 12px", borderRadius: 7, background: "rgba(6,182,212,.12)", border: "1px solid rgba(6,182,212,.3)", color: "var(--cyan)", fontSize: 12, fontWeight: 700 }}>▶ Start</button>}
        <button onClick={resetTimer} style={{ padding: "5px 10px", borderRadius: 7, background: "rgba(255,255,255,.05)", border: "1px solid var(--bdr)", color: "var(--muted2)", fontSize: 12 }}>↺</button>
      </div>
    </div>
  );
}

/* ══════════════════════════════════════════════════════════════
   LIBRARY TAB
══════════════════════════════════════════════════════════════ */
function LibraryTab({ cls, teacherId, onActivate }) {
  const [db, setDb] = useDB();
  const [creating, setCreating] = useState(false);
  const [newType, setNewType] = useState("bellringer");
  const [form, setForm] = useState({});
  const [filterType, setFilterType] = useState("all");

  const saveItem = () => {
    if (!form.title) return;
    const item = { id: genId(), type: newType, title: form.title, createdAt: Date.now(), ...form };
    if (newType === "poll" && !item.options) item.options = ["Option A", "Option B", "Option C", "Option D"];
    setDb(db => ({
      ...db,
      teachers: db.teachers.map(t => t.id === teacherId ? {
        ...t,
        classes: t.classes.map(c => c.id === cls.id ? { ...c, library: [...c.library, item] } : c),
      } : t),
    }));
    setCreating(false);
    setForm({});
  };

  const deleteItem = (id) => {
    setDb(db => ({
      ...db,
      teachers: db.teachers.map(t => t.id === teacherId ? {
        ...t,
        classes: t.classes.map(c => c.id === cls.id ? { ...c, library: c.library.filter(l => l.id !== id) } : c),
      } : t),
    }));
  };

  const items = cls.library.filter(l => filterType === "all" || l.type === filterType);
  const typeIcon = { bellringer: "📝", poll: "📊", timer: "⏱" };
  const typeLabel = { bellringer: "Bellringer", poll: "Poll", timer: "Timer" };
  const typeColor = { bellringer: "cyan", poll: "purple", timer: "amber" };

  return (
    <div style={{ padding: 24, maxWidth: 900 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 20 }}>
        <div>
          <div className="syne" style={{ fontSize: 20, fontWeight: 700, color: "var(--txt)" }}>Activity Library</div>
          <div style={{ fontSize: 13, color: "var(--muted)" }}>Pre-build content on your schedule. Activate it live with one click.</div>
        </div>
        <button onClick={() => { setCreating(true); setForm({}); }} className="btn-mc btn-mc-primary" style={{ marginLeft: "auto" }}>+ New Activity</button>
      </div>

      {/* filter */}
      <div style={{ display: "flex", gap: 8, marginBottom: 20 }}>
        {["all", "bellringer", "poll", "timer"].map(t => (
          <button key={t} onClick={() => setFilterType(t)} style={{ padding: "5px 14px", borderRadius: 20, fontSize: 12, fontWeight: 600, background: filterType === t ? "rgba(6,182,212,.15)" : "rgba(255,255,255,.04)", border: `1px solid ${filterType === t ? "rgba(6,182,212,.4)" : "var(--bdr)"}`, color: filterType === t ? "var(--cyan)" : "var(--muted)" }}>
            {t === "all" ? `All (${cls.library.length})` : `${typeIcon[t]} ${typeLabel[t]}s (${cls.library.filter(l => l.type === t).length})`}
          </button>
        ))}
      </div>

      {/* creator panel */}
      {creating && (
        <div className="card-mc fu" style={{ marginBottom: 20, border: "1px solid rgba(6,182,212,.3)" }}>
          <div className="syne" style={{ fontSize: 14, fontWeight: 700, marginBottom: 14 }}>New Activity</div>
          <div style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: 12, alignItems: "start" }}>
            <div>
              <label style={{ fontSize: 11, fontWeight: 600, color: "var(--muted2)", textTransform: "uppercase", display: "block", marginBottom: 5 }}>Type</label>
              <select value={newType} onChange={e => setNewType(e.target.value)} className="input-mc" style={{ width: "auto" }}>
                <option value="bellringer">📝 Bellringer</option>
                <option value="poll">📊 Poll</option>
                <option value="timer">⏱ Timer</option>
              </select>
            </div>
            <div>
              <label style={{ fontSize: 11, fontWeight: 600, color: "var(--muted2)", textTransform: "uppercase", display: "block", marginBottom: 5 }}>Title / Name</label>
              <input className="input-mc" value={form.title || ""} onChange={e => setForm(f => ({ ...f, title: e.target.value }))} placeholder="e.g. DNA Replication Review" />
            </div>
          </div>
          {newType === "bellringer" && (
            <div style={{ marginTop: 10 }}>
              <label style={{ fontSize: 11, fontWeight: 600, color: "var(--muted2)", textTransform: "uppercase", display: "block", marginBottom: 5 }}>Prompt</label>
              <textarea className="input-mc" value={form.content || ""} onChange={e => setForm(f => ({ ...f, content: e.target.value }))} placeholder="Type your bellringer question…" style={{ height: 80, resize: "vertical" }} />
            </div>
          )}
          {newType === "poll" && (
            <div style={{ marginTop: 10 }}>
              <label style={{ fontSize: 11, fontWeight: 600, color: "var(--muted2)", textTransform: "uppercase", display: "block", marginBottom: 5 }}>Question</label>
              <input className="input-mc" style={{ marginBottom: 8 }} value={form.question || ""} onChange={e => setForm(f => ({ ...f, question: e.target.value }))} placeholder="Poll question…" />
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
                {[0, 1, 2, 3].map(i => (
                  <div key={i} style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <span style={{ color: "var(--cyan)", fontWeight: 700, fontSize: 12 }}>{String.fromCharCode(65 + i)}</span>
                    <input className="input-mc" value={(form.options || ["", "", "", ""])[i] || ""} onChange={e => setForm(f => { const opts = [...(f.options || ["", "", "", ""])]; opts[i] = e.target.value; return { ...f, options: opts }; })} placeholder={`Option ${String.fromCharCode(65 + i)}`} />
                  </div>
                ))}
              </div>
            </div>
          )}
          {newType === "timer" && (
            <div style={{ marginTop: 10 }}>
              <label style={{ fontSize: 11, fontWeight: 600, color: "var(--muted2)", textTransform: "uppercase", display: "block", marginBottom: 5 }}>Duration (seconds)</label>
              <input className="input-mc" type="number" value={form.seconds || 300} onChange={e => setForm(f => ({ ...f, seconds: parseInt(e.target.value) || 300 }))} style={{ width: 120 }} />
              <span style={{ fontSize: 12, color: "var(--muted)", marginLeft: 8 }}>{Math.floor((form.seconds || 300) / 60)}m {(form.seconds || 300) % 60}s</span>
            </div>
          )}
          <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
            <button onClick={saveItem} className="btn-mc btn-mc-primary">Save to Library</button>
            <button onClick={() => setCreating(false)} className="btn-mc btn-mc-ghost">Cancel</button>
          </div>
        </div>
      )}

      {/* items grid */}
      {items.length === 0 ? (
        <div style={{ textAlign: "center", padding: "48px 24px", color: "var(--muted)" }}>
          <div style={{ fontSize: 40, marginBottom: 12 }}>📚</div>
          <div style={{ fontSize: 15 }}>No {filterType === "all" ? "activities" : typeLabel[filterType] + "s"} yet. Create one above!</div>
        </div>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(280px,1fr))", gap: 14 }}>
          {items.map(item => (
            <div key={item.id} className="card-mc fu" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
                <span className={`tag tag-${typeColor[item.type]}`}>{typeIcon[item.type]} {typeLabel[item.type]}</span>
                <button onClick={() => deleteItem(item.id)} style={{ marginLeft: "auto", color: "var(--muted)", fontSize: 13 }}>✕</button>
              </div>
              <div className="syne" style={{ fontSize: 14, fontWeight: 700, color: "var(--txt)", lineHeight: 1.3 }}>{item.title}</div>
              {item.type === "bellringer" && <div style={{ fontSize: 12, color: "var(--muted2)", lineHeight: 1.5, flexGrow: 1 }}>{item.content}</div>}
              {item.type === "poll" && <div style={{ fontSize: 12, color: "var(--muted2)" }}>{item.question}<br /><span style={{ color: "var(--muted)", fontStyle: "italic" }}>{item.options?.join(" · ")}</span></div>}
              {item.type === "timer" && <div style={{ fontSize: 12, color: "var(--muted2)" }}>Duration: <strong style={{ color: "var(--amber)" }}>{Math.floor(item.seconds / 60)}m {item.seconds % 60}s</strong></div>}
              <div style={{ fontSize: 11, color: "var(--muted)", marginBottom: 4 }}>{new Date(item.createdAt).toLocaleDateString()}</div>
              <button onClick={() => onActivate(item)} style={{ width: "100%", padding: "9px", borderRadius: 9, background: "rgba(6,182,212,.12)", border: "1px solid rgba(6,182,212,.3)", color: "var(--cyan)", fontSize: 13, fontWeight: 700 }}>
                📌 Activate to Whiteboard
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ══════════════════════════════════════════════════════════════
   ROSTER TAB
══════════════════════════════════════════════════════════════ */
function RosterTab({ cls, session, teacherId, awardCoins, coinPops }) {
  const [db, setDb] = useDB();
  const [addingStudent, setAddingStudent] = useState(false);
  const [newName, setNewName] = useState("");
  const [newPw, setNewPw] = useState("");

  const addStudent = () => {
    if (!newName.trim() || !newPw.trim()) return;
    const sid = genId();
    setDb(db => ({
      ...db,
      teachers: db.teachers.map(t => t.id === teacherId ? {
        ...t,
        classes: t.classes.map(c => c.id === cls.id ? {
          ...c,
          students: [...c.students, { id: sid, name: newName.trim(), password: newPw.trim(), coins: 0 }],
        } : c),
      } : t),
    }));
    setNewName(""); setNewPw(""); setAddingStudent(false);
  };

  const removeStudent = (sid) => {
    setDb(db => ({
      ...db,
      teachers: db.teachers.map(t => t.id === teacherId ? {
        ...t,
        classes: t.classes.map(c => c.id === cls.id ? { ...c, students: c.students.filter(s => s.id !== sid) } : c),
      } : t),
    }));
  };

  const resetPassword = (sid) => {
    const newPwd = genCode(4).toLowerCase();
    setDb(db => ({
      ...db,
      teachers: db.teachers.map(t => t.id === teacherId ? {
        ...t,
        classes: t.classes.map(c => c.id === cls.id ? {
          ...c,
          students: c.students.map(s => s.id === sid ? { ...s, password: newPwd } : s),
        } : c),
      } : t),
    }));
    alert(`Password reset to: ${newPwd}`);
  };

  return (
    <div style={{ padding: 24, maxWidth: 900 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 20 }}>
        <div>
          <div className="syne" style={{ fontSize: 20, fontWeight: 700, color: "var(--txt)" }}>Roster — {cls.name}</div>
          <div style={{ fontSize: 13, color: "var(--muted)" }}>Class Code: <strong style={{ color: "var(--cyan)", fontSize: 15, letterSpacing: ".12em" }}>{cls.code}</strong> · {cls.students.length} students</div>
        </div>
        <button onClick={() => setAddingStudent(o => !o)} className="btn-mc btn-mc-primary" style={{ marginLeft: "auto" }}>+ Add Student</button>
      </div>

      {addingStudent && (
        <div className="card-mc fu" style={{ marginBottom: 16, border: "1px solid rgba(6,182,212,.25)" }}>
          <div style={{ display: "flex", gap: 10, alignItems: "flex-end" }}>
            <div style={{ flex: 2 }}>
              <label style={{ fontSize: 11, fontWeight: 600, color: "var(--muted2)", textTransform: "uppercase", display: "block", marginBottom: 5 }}>Student Name</label>
              <input className="input-mc" value={newName} onChange={e => setNewName(e.target.value)} placeholder="First Last" />
            </div>
            <div style={{ flex: 1 }}>
              <label style={{ fontSize: 11, fontWeight: 600, color: "var(--muted2)", textTransform: "uppercase", display: "block", marginBottom: 5 }}>Password</label>
              <input className="input-mc" value={newPw} onChange={e => setNewPw(e.target.value)} placeholder="e.g. abc01" />
            </div>
            <button onClick={addStudent} className="btn-mc btn-mc-primary">Add</button>
            <button onClick={() => setAddingStudent(false)} className="btn-mc btn-mc-ghost">Cancel</button>
          </div>
        </div>
      )}

      <div style={{ display: "grid", gap: 8 }}>
        {cls.students.map(st => {
          const ss = session.studentStates[st.id] || {};
          const coins = ss.coins ?? st.coins;
          return (
            <div key={st.id} className="fu" style={{ background: "var(--card)", border: "1px solid var(--bdr)", borderRadius: 12, padding: "12px 16px", display: "flex", alignItems: "center", gap: 14, position: "relative" }}>
              {coinPops[st.id] && (
                <div style={{ position: "absolute", top: -18, right: 80, color: "#f59e0b", fontWeight: 800, fontSize: 16, animation: "coinFloat .9s ease forwards", pointerEvents: "none" }}>+10 🪙</div>
              )}
              <Avatar name={st.name} size={36} />
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 600, color: "var(--txt)", fontSize: 14 }}>{st.name}</div>
                <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 1, display: "flex", gap: 8 }}>
                  <span>🔑 {st.password}</span>
                  {ss.handRaised && <span style={{ color: "var(--amber)" }}>✋ Hand up</span>}
                </div>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 6, background: "rgba(245,158,11,.08)", border: "1px solid rgba(245,158,11,.2)", borderRadius: 10, padding: "5px 12px" }}>
                <span>🪙</span>
                <span className="syne" style={{ fontWeight: 800, color: "var(--amber)", fontSize: 17 }}>{coins}</span>
              </div>
              <button onClick={() => awardCoins(st.id)} style={{ padding: "7px 14px", borderRadius: 9, background: "rgba(6,182,212,.1)", border: "1px solid rgba(6,182,212,.3)", color: "var(--cyan)", fontSize: 13, fontWeight: 700 }}>+10 🪙</button>
              <button onClick={() => resetPassword(st.id)} style={{ padding: "6px 10px", borderRadius: 8, background: "rgba(255,255,255,.04)", border: "1px solid var(--bdr)", color: "var(--muted2)", fontSize: 12 }}>🔑 Reset</button>
              <button onClick={() => removeStudent(st.id)} style={{ color: "var(--red)", fontSize: 14, padding: "4px 6px" }}>✕</button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ══════════════════════════════════════════════════════════════
   FULFILLMENT TAB
══════════════════════════════════════════════════════════════ */
function FulfillmentTab({ session, cls, onApprove }) {
  const queue = session.fulfillmentQueue || [];
  return (
    <div style={{ padding: 24, maxWidth: 700 }}>
      <div className="syne" style={{ fontSize: 20, fontWeight: 700, color: "var(--txt)", marginBottom: 6 }}>Fulfillment Queue</div>
      <p style={{ fontSize: 14, color: "var(--muted)", marginBottom: 20 }}>Students who redeemed Quest Coins for a break or reward.</p>
      {queue.length === 0 ? (
        <div style={{ textAlign: "center", padding: "48px", color: "var(--muted)" }}>
          <div style={{ fontSize: 40, marginBottom: 12 }}>📬</div>
          <div style={{ fontSize: 15 }}>No requests yet. Close the lesson to unlock the "Buy Break" button for students.</div>
        </div>
      ) : (
        queue.map(f => {
          const st = cls.students.find(s => s.id === f.studentId);
          return (
            <div key={f.id} className="card-mc fu" style={{ marginBottom: 10, display: "flex", alignItems: "center", gap: 14, border: `1px solid ${f.status === "approved" ? "rgba(16,185,129,.3)" : "var(--bdr)"}`, background: f.status === "approved" ? "rgba(16,185,129,.05)" : "var(--card)" }}>
              <Avatar name={f.studentName} size={40} />
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 600, color: "var(--txt)" }}>{f.studentName}</div>
                <div style={{ fontSize: 12, color: "var(--muted)" }}>10-min break · 50 🪙 · {new Date(f.timestamp).toLocaleTimeString()}</div>
              </div>
              {f.status === "approved"
                ? <span style={{ color: "var(--green)", fontWeight: 700 }}>✓ Fulfilled</span>
                : <button onClick={() => onApprove(f.id)} className="btn-mc btn-mc-success" style={{ fontSize: 12 }}>Mark Fulfilled ✓</button>}
            </div>
          );
        })
      )}
    </div>
  );
}

/* ══════════════════════════════════════════════════════════════
   SETTINGS TAB
══════════════════════════════════════════════════════════════ */
function SettingsTab({ cls, session, teacherId }) {
  const [db, setDb] = useDB();
  const [newName, setNewName] = useState(cls.name);
  const [frozenMsg, setFrozenMsg] = useState(session.frozenMessage || "⛔ Your teacher has paused the class.");
  const [saved, setSaved] = useState(false);

  const save = () => {
    setDb(db => ({
      ...db,
      teachers: db.teachers.map(t => t.id === teacherId ? {
        ...t,
        classes: t.classes.map(c => c.id === cls.id ? { ...c, name: newName } : c),
      } : t),
    }));
    updateSession(cls.id, s => ({ ...s, frozenMessage: frozenMsg }));
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  const regenCode = () => {
    const newCode = genCode(5);
    if (!window.confirm(`Regenerate class code? New code: ${newCode}\nStudents will need the new code to join.`)) return;
    setDb(db => ({
      ...db,
      teachers: db.teachers.map(t => t.id === teacherId ? {
        ...t,
        classes: t.classes.map(c => c.id === cls.id ? { ...c, code: newCode } : c),
      } : t),
    }));
  };

  return (
    <div style={{ padding: 24, maxWidth: 600 }}>
      <div className="syne" style={{ fontSize: 20, fontWeight: 700, color: "var(--txt)", marginBottom: 20 }}>Class Settings</div>

      <div className="card-mc" style={{ marginBottom: 16 }}>
        <div className="syne" style={{ fontSize: 14, fontWeight: 700, marginBottom: 14 }}>Class Details</div>
        <div style={{ marginBottom: 12 }}>
          <label style={{ fontSize: 11, fontWeight: 600, color: "var(--muted2)", textTransform: "uppercase", letterSpacing: ".08em", display: "block", marginBottom: 5 }}>Class Name</label>
          <input className="input-mc" value={newName} onChange={e => setNewName(e.target.value)} />
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <div>
            <div style={{ fontSize: 11, fontWeight: 600, color: "var(--muted2)", textTransform: "uppercase", letterSpacing: ".08em", marginBottom: 5 }}>Class Code</div>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <span className="syne" style={{ fontSize: 28, fontWeight: 800, color: "var(--cyan)", letterSpacing: ".14em" }}>{cls.code}</span>
              <button onClick={regenCode} style={{ padding: "5px 12px", borderRadius: 7, background: "rgba(239,68,68,.1)", border: "1px solid rgba(239,68,68,.3)", color: "var(--red)", fontSize: 12, fontWeight: 600 }}>Regenerate</button>
            </div>
            <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 4 }}>Students enter this code at login</div>
          </div>
        </div>
      </div>

      <div className="card-mc" style={{ marginBottom: 16 }}>
        <div className="syne" style={{ fontSize: 14, fontWeight: 700, marginBottom: 14 }}>❄️ Freeze Screen Message</div>
        <div style={{ marginBottom: 12 }}>
          <label style={{ fontSize: 11, fontWeight: 600, color: "var(--muted2)", textTransform: "uppercase", letterSpacing: ".08em", display: "block", marginBottom: 5 }}>Message shown to students when frozen</label>
          <textarea className="input-mc" value={frozenMsg} onChange={e => setFrozenMsg(e.target.value)} style={{ height: 72, resize: "vertical" }} />
        </div>
      </div>

      <button onClick={save} className="btn-mc btn-mc-primary" style={{ fontSize: 14, padding: "10px 24px" }}>
        {saved ? "✓ Saved!" : "Save Changes"}
      </button>
    </div>
  );
}

/* ══════════════════════════════════════════════════════════════
   STUDENT LOGIN
══════════════════════════════════════════════════════════════ */
function StudentLogin({ onSuccess, onBack }) {
  const [db] = useDB();
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [pw, setPw] = useState("");
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);

  const join = async () => {
    setLoading(true); setErr("");
    await new Promise(r => setTimeout(r, 350));
    const result = findClassByCode(db, code);
    if (!result) { setErr("Class code not found. Check with your teacher."); setLoading(false); return; }
    const { cls } = result;
    const student = cls.students.find(s => s.name.toLowerCase().startsWith(name.trim().toLowerCase()) && s.password === pw.trim());
    if (!student) { setErr("Name or password incorrect. Ask your teacher to reset."); setLoading(false); return; }
    onSuccess({ studentId: student.id, classId: cls.id, studentName: student.name });
  };

  const clsHint = db.teachers[0]?.classes[0];

  return (
    <div className="ww" style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
      <div style={{ maxWidth: 420, width: "100%", background: "var(--surf)", border: "1.5px solid var(--bdr)", borderRadius: 24, padding: 36, boxShadow: "0 8px 40px rgba(0,100,60,.1)" }} className="fu">
        <button onClick={onBack} style={{ color: "var(--muted)", fontSize: 13, marginBottom: 24 }}>← Back</button>
        <div style={{ textAlign: "center", marginBottom: 28 }}>
          <div style={{ fontSize: 48, marginBottom: 8 }}>🌿</div>
          <div className="syne" style={{ fontSize: 22, fontWeight: 800, color: "var(--txt)", marginBottom: 4 }}>Join Your Class</div>
          <div style={{ fontSize: 14, color: "var(--muted)" }}>Enter your class code, name, and password</div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div>
            <label style={{ fontSize: 11, fontWeight: 700, color: "var(--muted)", textTransform: "uppercase", letterSpacing: ".08em", display: "block", marginBottom: 5 }}>Class Code</label>
            <input className="input-ww" value={code} onChange={e => setCode(e.target.value.toUpperCase())} placeholder="e.g. BIO42" style={{ textAlign: "center", fontSize: 22, fontWeight: 800, letterSpacing: ".2em", color: "var(--green)" }} />
          </div>
          <div>
            <label style={{ fontSize: 11, fontWeight: 700, color: "var(--muted)", textTransform: "uppercase", letterSpacing: ".08em", display: "block", marginBottom: 5 }}>Your Name (first few letters)</label>
            <input className="input-ww" value={name} onChange={e => setName(e.target.value)} placeholder="Marcus, Priya…" />
          </div>
          <div>
            <label style={{ fontSize: 11, fontWeight: 700, color: "var(--muted)", textTransform: "uppercase", letterSpacing: ".08em", display: "block", marginBottom: 5 }}>Password</label>
            <input className="input-ww" type="password" value={pw} onChange={e => setPw(e.target.value)} placeholder="Ask your teacher" onKeyDown={e => e.key === "Enter" && join()} />
          </div>
          {err && <div style={{ background: "#fef2f2", border: "1px solid #fca5a5", borderRadius: 9, padding: "8px 12px", fontSize: 13, color: "#dc2626" }}>{err}</div>}
          <button onClick={join} disabled={loading} style={{ padding: "13px", borderRadius: 14, background: "linear-gradient(135deg,#16a34a,#0d9488)", color: "#fff", fontSize: 16, fontWeight: 700, boxShadow: "0 4px 16px rgba(22,163,74,.25)", opacity: loading ? .7 : 1 }} className="syne">
            {loading ? "Joining…" : "Enter Classroom →"}
          </button>
        </div>

        {clsHint && (
          <div style={{ marginTop: 20, padding: "10px 14px", background: "rgba(22,163,74,.06)", borderRadius: 10, fontSize: 12, color: "var(--muted)" }}>
            Demo: Code <strong style={{ color: "var(--green)" }}>{clsHint.code}</strong> · Name <strong style={{ color: "var(--green)" }}>{clsHint.students[0]?.name}</strong> · Password <strong style={{ color: "var(--green)" }}>{clsHint.students[0]?.password}</strong>
          </div>
        )}
      </div>
    </div>
  );
}

/* ══════════════════════════════════════════════════════════════
   STUDENT HUB  — WonderWoods
══════════════════════════════════════════════════════════════ */
function StudentHub({ ctx: { studentId, classId, studentName }, onBack }) {
  const [db, updateDB] = useDB();
  const [panelOpen, setPanelOpen] = useState(false);
  const [petSpeech, setPetSpeech] = useState("");
  const [inPetLounge, setInPetLounge] = useState(false);

  const cls = findClass(db, classId);
  const session = getSession(db, classId);
  const me = cls?.students.find(s => s.id === studentId);
  const ss = session?.studentStates?.[studentId] || {};
  const coins = ss.coins ?? me?.coins ?? 0;

  useTimerTicks(classId, session?.whiteboard?.widgets || []);

  if (!cls || !me) return <div className="ww" style={{ minHeight: "100vh", display: "grid", placeItems: "center" }}>Session ended.</div>;

  /* ── FREEZE SCREEN ── */
  if (session.screenFrozen) {
    return (
      <div className="ww" style={{ minHeight: "100vh", background: "#0d1b2e", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 20, animation: "freeze .4s ease" }}>
        <style>{`@keyframes snowfall{0%{transform:translateY(-20px) rotate(0)}100%{transform:translateY(110vh) rotate(360deg)}}`}</style>
        {Array.from({ length: 18 }).map((_, i) => (
          <div key={i} style={{ position: "fixed", top: -20, left: `${(i * 5.8) % 100}%`, fontSize: `${14 + (i % 5) * 4}px`, animation: `snowfall ${2.5 + (i % 6) * .5}s linear ${(i * .3) % 2}s infinite`, opacity: .7, pointerEvents: "none" }}>❄️</div>
        ))}
        <div style={{ fontSize: 80, animation: "pulse 2s ease-in-out infinite" }}>❄️</div>
        <div className="syne" style={{ fontSize: 28, fontWeight: 800, color: "#e0f2fe", textAlign: "center", maxWidth: 480 }}>
          {session.frozenMessage || "⛔ Your teacher has paused the class.\nPlease look at the board."}
        </div>
        <div style={{ fontSize: 14, color: "#64748b" }}>Your screen is frozen. Waiting for your teacher…</div>
      </div>
    );
  }

  const submitAnswer = (widgetId, answer) => {
    updateSession(classId, s => ({
      ...s,
      studentStates: {
        ...s.studentStates,
        [studentId]: { ...s.studentStates[studentId], answers: { ...(s.studentStates[studentId]?.answers || {}), [widgetId]: answer } },
      },
    }));
  };

  const submitVote = (widgetId, choice) => {
    updateSession(classId, s => ({
      ...s,
      studentStates: {
        ...s.studentStates,
        [studentId]: { ...s.studentStates[studentId], votes: { ...(s.studentStates[studentId]?.votes || {}), [widgetId]: choice } },
      },
    }));
  };

  const raiseHand = () => {
    updateSession(classId, s => ({
      ...s,
      studentStates: { ...s.studentStates, [studentId]: { ...s.studentStates[studentId], handRaised: !ss.handRaised } },
    }));
  };

  const petClick = () => {
    if (session.lessonOpen) {
      setPetSpeech("Keep working to earn your break! 💪");
      setTimeout(() => setPetSpeech(""), 2200);
    }
  };

  const buyBreak = () => {
    if (coins < 50) return;
    updateSession(classId, s => ({
      ...s,
      studentStates: { ...s.studentStates, [studentId]: { ...s.studentStates[studentId], coins: coins - 50 } },
      fulfillmentQueue: [...(s.fulfillmentQueue || []), { id: genId(), studentId, studentName, status: "pending", timestamp: Date.now() }],
    }));
    setInPetLounge(true);
  };

  if (inPetLounge) return <PetLounge studentId={studentId} studentName={studentName} classId={classId} coins={coins} onBack={() => setInPetLounge(false)} />;

  const widgets = session.whiteboard.widgets || [];
  const hasActiveContent = widgets.filter(w => !w.minimized).length > 0;

  return (
    <div className="ww" style={{ minHeight: "100vh", display: "flex", flexDirection: "column" }}>
      {/* Header */}
      <header style={{ background: "rgba(255,255,255,.9)", backdropFilter: "blur(12px)", borderBottom: "1.5px solid var(--bdr)", height: 52, display: "flex", alignItems: "center", gap: 12, padding: "0 18px", flexShrink: 0 }}>
        <button onClick={onBack} style={{ color: "var(--muted)", fontSize: 13 }}>← Exit</button>
        <div style={{ width: 1, height: 18, background: "var(--bdr)" }} />
        <div className="syne" style={{ fontSize: 14, fontWeight: 700, color: "var(--green)" }}>🌿 {cls.name}</div>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <div className="pulse-dot" style={{ width: 6, height: 6, borderRadius: "50%", background: "var(--green)" }} />
          <span style={{ fontSize: 11, color: "var(--green)" }}>Live</span>
        </div>
        <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 10 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 5, background: "rgba(217,119,6,.08)", border: "1px solid rgba(217,119,6,.2)", borderRadius: 16, padding: "4px 11px" }}>
            <span>🪙</span>
            <span className="syne" style={{ fontWeight: 800, color: "var(--amber)", fontSize: 16 }}>{coins}</span>
          </div>
          <button onClick={() => setPanelOpen(o => !o)} style={{ padding: "5px 12px", borderRadius: 9, background: "var(--green)", color: "#fff", fontSize: 12, fontWeight: 700 }}>
            {panelOpen ? "✕" : "📋 Respond"}
          </button>
        </div>
      </header>

      <div style={{ flex: 1, display: "flex", overflow: "hidden" }}>
        {/* Main Stage */}
        <main style={{ flex: 1, overflow: "auto", padding: 20, display: "flex", flexDirection: "column", gap: 16 }}>
          {/* Lesson closed banner */}
          {!session.lessonOpen && (
            <div className="fu" style={{ background: "linear-gradient(135deg,#fef9c3,#fef3c7)", border: "2px solid #fcd34d", borderRadius: 16, padding: "18px 22px", display: "flex", alignItems: "center", gap: 14, justifyContent: "space-between" }}>
              <div>
                <div className="syne" style={{ fontSize: 16, fontWeight: 700, color: "#92400e", marginBottom: 4 }}>🎉 Lesson Complete!</div>
                <div style={{ fontSize: 14, color: "#b45309" }}>Redeem your coins for a break!</div>
              </div>
              {coins >= 50
                ? <button onClick={buyBreak} style={{ padding: "11px 20px", borderRadius: 12, background: "linear-gradient(135deg,#16a34a,#0d9488)", color: "#fff", fontSize: 14, fontWeight: 700, whiteSpace: "nowrap" }} className="syne">Buy 10-Min Break<br /><span style={{ fontSize: 11, opacity: .85 }}>50 🪙</span></button>
                : <div style={{ textAlign: "right", fontSize: 13, color: "#b45309" }}>Need {50 - coins} more 🪙</div>}
            </div>
          )}

          {/* Active widgets (student view) */}
          {!hasActiveContent ? (
            <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", color: "var(--muted)", gap: 10, padding: "60px 0" }}>
              <div style={{ fontSize: 52 }}>🌿</div>
              <div className="syne" style={{ fontSize: 18, fontWeight: 600, color: "var(--muted)" }}>Waiting for your teacher…</div>
              <div style={{ fontSize: 14 }}>Activities will appear here when your teacher activates them.</div>
            </div>
          ) : (
            widgets.filter(w => !w.minimized).map(w => (
              <StudentWidgetCard key={w.id} widget={w} ss={ss} submitAnswer={submitAnswer} submitVote={submitVote} />
            ))
          )}
        </main>

        {/* Sidebar panel */}
        <aside style={{ width: panelOpen ? 280 : 0, flexShrink: 0, overflow: "hidden", transition: "width .3s ease", background: "rgba(255,255,255,.92)", borderLeft: "1.5px solid var(--bdr)", backdropFilter: "blur(12px)" }}>
          <div style={{ width: 280, padding: 18, display: "flex", flexDirection: "column", gap: 16, height: "100%", overflow: "auto" }}>
            <div className="syne" style={{ fontSize: 15, fontWeight: 700, color: "var(--green)" }}>Response Panel</div>

            {widgets.filter(w => !w.minimized && (w.type === "bellringer" || w.type === "poll")).map(w => {
              const myAnswer = ss.answers?.[w.id];
              const myVote = ss.votes?.[w.id];
              return (
                <div key={w.id} style={{ background: "#f0faf4", border: "1.5px solid var(--bdr)", borderRadius: 14, padding: 14 }}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: "var(--green)", marginBottom: 8 }}>{w.type === "bellringer" ? "📝" : "📊"} {w.title}</div>
                  {w.type === "bellringer" && !w.open && <div style={{ fontSize: 12, color: "var(--muted)", fontStyle: "italic" }}>Closed by teacher</div>}
                  {w.type === "bellringer" && w.open && (
                    myAnswer
                      ? <div style={{ fontSize: 13, color: "var(--green)", fontWeight: 600 }}>✅ Submitted: {myAnswer}</div>
                      : <StudentAnswerInput widgetId={w.id} onSubmit={(ans) => submitAnswer(w.id, ans)} />
                  )}
                  {w.type === "poll" && (
                    myVote !== undefined
                      ? <div style={{ fontSize: 13, color: "var(--green)", fontWeight: 600 }}>✅ Voted: {w.options[myVote]}</div>
                      : (
                        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                          {(w.options || []).map((opt, i) => (
                            <button key={i} onClick={() => { if (w.open) submitVote(w.id, i); }} disabled={!w.open} style={{ padding: "7px 12px", borderRadius: 9, border: "1.5px solid var(--bdr)", background: "#fff", textAlign: "left", fontSize: 13, color: "var(--txt)", opacity: !w.open ? .5 : 1 }}>
                              <strong style={{ color: "var(--green)" }}>{String.fromCharCode(65 + i)}.</strong> {opt}
                            </button>
                          ))}
                          {!w.open && <div style={{ fontSize: 11, color: "var(--muted)", fontStyle: "italic", textAlign: "center" }}>Poll is closed</div>}
                        </div>
                      )
                  )}
                </div>
              );
            })}

            {/* Coin balance */}
            <div style={{ background: "linear-gradient(135deg,#fef9c3,#fef3c7)", border: "1px solid #fcd34d", borderRadius: 14, padding: 14, textAlign: "center" }}>
              <div style={{ fontSize: 28 }}>🪙</div>
              <div className="syne" style={{ fontSize: 26, fontWeight: 800, color: "var(--amber)" }}>{coins}</div>
              <div style={{ fontSize: 11, color: "#92400e" }}>Quest Coins · 50 = 10-min break</div>
            </div>
          </div>
        </aside>
      </div>

      {/* Pet preview */}
      <div style={{ position: "fixed", bottom: 76, right: 22, zIndex: 50 }}>
        {petSpeech && (
          <div className="fi" style={{ position: "absolute", bottom: "calc(100% + 8px)", right: 0, background: "#fff", border: "1.5px solid var(--bdr)", borderRadius: 12, padding: "7px 13px", fontSize: 13, color: "var(--txt)", whiteSpace: "nowrap", boxShadow: "0 4px 16px rgba(0,100,60,.12)" }}>
            {petSpeech}
          </div>
        )}
        <button onClick={petClick} className="bob" style={{ width: 54, height: 54, borderRadius: "50%", background: "linear-gradient(135deg,#86efac,#6ee7b7)", border: "2px solid #fff", boxShadow: "0 4px 16px rgba(22,163,74,.25)", fontSize: 26, display: "flex", alignItems: "center", justifyContent: "center", border: "none" }}>
          🐸
        </button>
      </div>

      {/* Raise hand FAB */}
      <button onClick={raiseHand} style={{ position: "fixed", bottom: 22, right: 90, zIndex: 50, width: 48, height: 48, borderRadius: "50%", background: ss.handRaised ? "#f59e0b" : "#16a34a", color: "#fff", fontSize: 20, boxShadow: `0 4px 20px rgba(${ss.handRaised ? "245,158,11" : "22,163,74"},.4)`, border: "none", transition: "all .2s", animation: ss.handRaised ? "pulse 1s ease-in-out infinite" : "none" }}>
        ✋
      </button>
    </div>
  );
}

function StudentAnswerInput({ widgetId, onSubmit }) {
  const [val, setVal] = useState("");
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <textarea value={val} onChange={e => setVal(e.target.value)} placeholder="Type your answer…" className="input-ww" style={{ height: 72, resize: "vertical" }} />
      <button onClick={() => val.trim() && onSubmit(val.trim())} style={{ padding: "8px", borderRadius: 9, background: "var(--green)", color: "#fff", fontWeight: 700, fontSize: 13, border: "none" }}>Submit →</button>
    </div>
  );
}

function StudentWidgetCard({ widget: w, ss, submitAnswer, submitVote }) {
  const myAnswer = ss.answers?.[w.id];
  const myVote = ss.votes?.[w.id];
  const [localAnswer, setLocalAnswer] = useState("");

  return (
    <div className="card-ww fu" style={{ border: "1.5px solid var(--bdr)" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 14 }}>
        <div className="pulse-dot" style={{ width: 7, height: 7, borderRadius: "50%", background: "var(--green)" }} />
        <span style={{ fontSize: 11, fontWeight: 700, color: "var(--green)", textTransform: "uppercase", letterSpacing: ".09em" }}>Live · {w.title}</span>
      </div>

      {w.type === "bellringer" && (
        <div>
          <div style={{ fontSize: 18, fontWeight: 500, color: "var(--txt)", lineHeight: 1.5, marginBottom: 14 }}>{w.content}</div>
          {!w.open ? (
            <div style={{ fontSize: 13, color: "var(--muted)", fontStyle: "italic" }}>This bellringer is closed.</div>
          ) : myAnswer ? (
            <div style={{ background: "#dcfce7", border: "1px solid #86efac", borderRadius: 10, padding: "10px 14px", fontSize: 14, color: "#166534" }}>✅ Answer submitted: {myAnswer}</div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <textarea value={localAnswer} onChange={e => setLocalAnswer(e.target.value)} placeholder="Type your response here…" className="input-ww" style={{ height: 90, resize: "vertical" }} />
              <button onClick={() => localAnswer.trim() && submitAnswer(w.id, localAnswer.trim())} style={{ alignSelf: "flex-start", padding: "9px 20px", borderRadius: 10, background: "var(--green)", color: "#fff", fontWeight: 700, fontSize: 14, border: "none" }}>Submit →</button>
            </div>
          )}
        </div>
      )}

      {w.type === "poll" && (
        <div>
          <div style={{ fontSize: 18, fontWeight: 500, color: "var(--txt)", marginBottom: 14 }}>{w.question}</div>
          {!w.open ? (
            <div style={{ fontSize: 13, color: "var(--muted)", fontStyle: "italic" }}>This poll is closed.</div>
          ) : myVote !== undefined ? (
            <div style={{ background: "#dcfce7", border: "1px solid #86efac", borderRadius: 10, padding: "10px 14px", fontSize: 14, color: "#166534" }}>✅ You voted: {w.options[myVote]}</div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {(w.options || []).map((opt, i) => (
                <button key={i} onClick={() => submitVote(w.id, i)} style={{ padding: "11px 16px", borderRadius: 12, border: "1.5px solid var(--bdr)", background: "#fff", textAlign: "left", fontSize: 15, color: "var(--txt)", display: "flex", alignItems: "center", gap: 10, transition: "all .15s" }}>
                  <span style={{ width: 26, height: 26, borderRadius: "50%", background: "rgba(22,163,74,.1)", border: "1px solid var(--bdr2)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12, fontWeight: 700, color: "var(--green)", flexShrink: 0 }}>{String.fromCharCode(65 + i)}</span>
                  {opt}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {w.type === "timer" && (
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10, padding: "10px 0" }}>
          <StudentTimerDisplay widget={w} />
          <div style={{ fontSize: 13, color: "var(--muted)" }}>{w.running ? "Timer is running" : "Timer is paused"}</div>
        </div>
      )}
    </div>
  );
}

function StudentTimerDisplay({ widget: w }) {
  const rem = Math.max(0, Math.round(w.remaining ?? w.totalSeconds ?? 0));
  const pct = (w.totalSeconds > 0) ? (rem / w.totalSeconds) * 100 : 100;
  const m = Math.floor(rem / 60), s = rem % 60;
  const clr = pct > 50 ? "#16a34a" : pct > 25 ? "#d97706" : "#dc2626";
  const R = 44, circ = 2 * Math.PI * R;

  return (
    <div style={{ position: "relative", width: 120, height: 120 }}>
      <svg width={120} height={120} viewBox="0 0 100 100">
        <circle cx={50} cy={50} r={R} fill="none" stroke="rgba(0,0,0,.07)" strokeWidth={6} />
        <circle cx={50} cy={50} r={R} fill="none" stroke={clr} strokeWidth={6} strokeDasharray={circ} strokeDashoffset={circ * (1 - pct / 100)} strokeLinecap="round" transform="rotate(-90 50 50)" style={{ transition: "stroke-dashoffset .3s,stroke .5s" }} />
      </svg>
      <div className="syne" style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 26, fontWeight: 800, color: clr }}>
        {String(m).padStart(2, "0")}:{String(s).padStart(2, "0")}
      </div>
    </div>
  );
}

/* ══════════════════════════════════════════════════════════════
   PET LOUNGE
══════════════════════════════════════════════════════════════ */
function PetLounge({ studentId, studentName, classId, coins, onBack }) {
  const [actions, setActions] = useState(0);
  const [mood, setMood] = useState("happy");
  const [bonusCoins, setBonusCoins] = useState(0);

  const interact = (m) => {
    setMood(m);
    setActions(a => a + 1);
    setBonusCoins(c => c + 2);
    setTimeout(() => setMood("happy"), 1600);
    updateSession(classId, s => ({
      ...s,
      studentStates: { ...s.studentStates, [studentId]: { ...s.studentStates[studentId], coins: (s.studentStates[studentId]?.coins ?? coins) + 2 } },
    }));
  };

  const moods = { happy: "😊", excited: "🤩", fed: "😋", played: "🥰", sleeping: "😴" };
  const msgs = { happy: `Ribbit! Glad you're here, ${studentName}! 🌿`, excited: "PLAY MORE! RIBBIT RIBBIT! 🎉", fed: "Yum yum yum! So tasty! 😋", played: "Hehe, that tickles! 🥰", sleeping: "Zzzzzz… cozy nap… zzz 💤" };

  return (
    <div className="ww" style={{ minHeight: "100vh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: 24 }}>
      <div style={{ maxWidth: 460, width: "100%", textAlign: "center" }}>
        <button onClick={onBack} style={{ color: "var(--muted)", fontSize: 13, marginBottom: 20, display: "block" }}>← Back to class</button>
        <div className="syne" style={{ fontSize: 26, fontWeight: 800, color: "var(--green)", marginBottom: 4 }}>🌿 Pet Lounge</div>
        <div style={{ fontSize: 14, color: "var(--muted)", marginBottom: 28 }}>Your 10-minute break! Each interaction earns +2 🪙</div>

        <div style={{ background: "linear-gradient(160deg,#dcfce7,#d1fae5,#cffafe)", border: "2px solid var(--bdr)", borderRadius: 28, padding: "36px 40px", marginBottom: 20, position: "relative", overflow: "hidden" }}>
          <div style={{ position: "absolute", bottom: 0, left: 0, right: 0, height: 50, background: "linear-gradient(0deg,rgba(134,239,172,.4),transparent)" }} />
          <div className="bob" style={{ fontSize: 90, display: "inline-block", marginBottom: 12 }}>🐸</div>
          <div style={{ fontSize: 36, marginBottom: 10 }}>{moods[mood]}</div>
          <div className="syne" style={{ fontSize: 16, fontWeight: 600, color: "var(--green)", lineHeight: 1.4 }}>{msgs[mood]}</div>
          <div style={{ marginTop: 10, fontSize: 13, color: "var(--muted)" }}>Interactions: <strong>{actions}</strong> · Bonus earned: <strong style={{ color: "var(--amber)" }}>+{bonusCoins} 🪙</strong></div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 20 }}>
          {[["🍎 Feed", "fed"], ["🎮 Play", "played"], ["💤 Nap", "sleeping"], ["🫂 Pet", "excited"]].map(([l, m]) => (
            <button key={m} onClick={() => interact(m)} style={{ padding: "15px", borderRadius: 16, background: "rgba(255,255,255,.8)", border: "2px solid var(--bdr)", fontSize: 15, fontWeight: 600, color: "var(--green)", backdropFilter: "blur(8px)" }}>
              {l}
            </button>
          ))}
        </div>

        <div style={{ background: "#fff", border: "1.5px solid var(--bdr)", borderRadius: 16, padding: "12px 18px", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div style={{ fontSize: 14, color: "var(--muted)" }}>Your coin balance:</div>
          <div className="syne" style={{ fontSize: 20, fontWeight: 800, color: "var(--amber)" }}>🪙 {coins + bonusCoins}</div>
        </div>
      </div>
    </div>
  );
}

/* ══════════════════════════════════════════════════════════════
   SHARED HELPERS
══════════════════════════════════════════════════════════════ */
function Avatar({ name, size = 32 }) {
  const initials = name.split(" ").map(n => n[0]).join("").slice(0, 2).toUpperCase();
  const hue = name.charCodeAt(0) * 37 % 360;
  return (
    <div style={{ width: size, height: size, borderRadius: "50%", background: `hsl(${hue},55%,35%)`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: size * .38, fontWeight: 700, color: "#fff", flexShrink: 0 }}>
      {initials}
    </div>
  );
}

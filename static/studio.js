const $ = (s) => document.querySelector(s);
const ICONS = { product: "💡", research: "🔎", designer: "🎨", hr: "🤝", examiner: "🧪", launch: "🚀" };
const STATUS = { waiting: "Waiting", running: "Working…", done: "Done ✓" };

let speechLang = "en-US";
let recog = null;
let listening = false;
let timerStart = 0, timerHandle = null;
let currentSite = null, activityHandle = null, seenActivity = new Set(), firstActivityLoad = true;
let es = null;

// ---------------------------------------------------------------- setup
async function init() {
  const cfg = await fetch("/api/config").then((r) => r.json());
  const badge = $("#modeBadge");
  badge.textContent = cfg.mode === "live" ? `● Live · Google ADK · ${cfg.model}` : "● Offline demo crew";
  badge.className = "badge " + cfg.mode;
  if (cfg.warning) { $("#netWarn").textContent = cfg.warning; $("#netWarn").hidden = false; }
  const chips = $("#chips");
  cfg.examples.forEach((ex) => {
    const b = document.createElement("button");
    b.className = "chip";
    b.textContent = ex.length > 52 ? ex.slice(0, 50) + "…" : ex;
    b.title = ex;
    b.onclick = () => { $("#transcript").value = ex; };
    chips.appendChild(b);
  });
  loadGallery();
  setupSpeech();
}

async function loadGallery() {
  const sites = await fetch("/api/sites").then((r) => r.json());
  const ul = $("#galleryList");
  ul.innerHTML = "";
  if (!sites.length) { $("#gallery").hidden = true; return; }
  $("#gallery").hidden = false;
  sites.slice(0, 8).forEach((s) => {
    const li = document.createElement("li");
    const a = document.createElement("a");
    a.href = "#";
    a.innerHTML = `<span>${esc(s.emoji || "✨")} ${esc(s.name)}</span><span>${s.bookings} bookings</span>`;
    a.onclick = (e) => { e.preventDefault(); showExisting(s.id); };
    li.appendChild(a);
    ul.appendChild(li);
  });
}

function setupSpeech() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  document.querySelectorAll(".lang button").forEach((b) => b.onclick = () => {
    document.querySelectorAll(".lang button").forEach((x) => x.classList.remove("on"));
    b.classList.add("on");
    speechLang = b.dataset.lang;
    $("#transcript").dir = speechLang.startsWith("ar") ? "rtl" : "ltr";
  });
  if (!SR) {
    $("#micBtn").disabled = true;
    $("#micHint").textContent = "Voice input needs Chrome or Edge. Type the idea instead.";
    return;
  }
  $("#micBtn").onclick = () => {
    if (listening) { recog.stop(); return; }
    recog = new SR();
    recog.lang = speechLang;
    recog.continuous = true;
    recog.interimResults = true;
    const before = $("#transcript").value.trim();
    recog.onresult = (e) => {
      let text = "";
      for (const r of e.results) text += r[0].transcript;
      $("#transcript").value = (before ? before + " " : "") + text.trim();
    };
    recog.onstart = () => { listening = true; $("#micBtn").classList.add("listening"); $("#micHint").textContent = "Listening… tap again to stop"; };
    recog.onend = () => { listening = false; $("#micBtn").classList.remove("listening"); $("#micHint").textContent = "Tap the mic and describe the business"; };
    recog.onerror = (e) => { $("#micHint").textContent = e.error === "not-allowed" ? "Microphone blocked. Allow it in the address bar." : "Didn't catch that. Try again or type."; };
    recog.start();
  };
}

// ---------------------------------------------------------------- launch
$("#launchBtn").onclick = async () => {
  const transcript = $("#transcript").value.trim();
  if (transcript.length < 8) { toast("Describe the business first (a sentence or two)"); $("#transcript").focus(); return; }
  if (listening) recog.stop();
  $("#launchBtn").disabled = true;
  try {
    const res = await fetch("/api/launch", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ transcript, website_url: $("#website").value.trim() }),
    });
    if (!res.ok) throw new Error(await res.text());
    const { job_id } = await res.json();
    resetRun(transcript);
    startTimer();
    listen(job_id);
  } catch (err) {
    toast("Couldn't start the launch. Is the server running?");
    console.error(err);
  } finally {
    $("#launchBtn").disabled = false;
  }
};

$("#newBtn").onclick = () => {
  if (es) es.close();
  stopTimer(true);
  clearInterval(activityHandle);
  currentSite = null;
  $("#inputView").hidden = false;
  $("#resultView").hidden = true;
  $("#stages").innerHTML = "";
  $("#crewEngine").textContent = "";
  $("#preview").src = "about:blank";
  $("#phoneEmpty").hidden = false;
  $("#transcript").value = "";
  $("#website").value = "";
  loadGallery();
};

function resetRun(transcript) {
  $("#inputView").hidden = true;
  $("#resultView").hidden = false;
  $("#ideaText").textContent = transcript;
  $("#qrCard").hidden = true;
  $("#waitingCard").hidden = false;
  $("#activity").hidden = true;
  $("#activityList").innerHTML = '<li class="empty">Bookings made on phones appear here</li>';
  $("#preview").src = "about:blank";
  $("#phoneEmpty").hidden = false;
  seenActivity = new Set();
  firstActivityLoad = true;
}

function listen(jobId) {
  if (es) es.close();
  es = new EventSource(`/api/jobs/${jobId}/events`);
  es.onmessage = (m) => handle(JSON.parse(m.data));
  es.onerror = () => { /* the stream closes normally when the job ends */ };
}

function handle(ev) {
  switch (ev.type) {
    case "start":
      renderStages(ev.stages);
      $("#crewEngine").textContent = ev.mode === "live" ? "Google ADK SequentialAgent" : "offline crew";
      break;
    case "stage": setStage(ev.agent, ev.status); break;
    case "log": addLog(ev.agent, ev.text); break;
    case "exam": addExam(ev); break;
    case "artifact": artifact(ev); break;
    case "error": toast("Something went wrong: " + ev.text); stopTimer(); break;
    case "end": stopTimer(); if (es) es.close(); break;
  }
}

function renderStages(stages) {
  const ol = $("#stages");
  ol.innerHTML = "";
  stages.forEach((s) => {
    const li = document.createElement("li");
    li.className = "stage";
    li.id = "stage-" + s.key;
    li.innerHTML = `
      <div class="stage-head">
        <div class="stage-icon">${ICONS[s.key] || "•"}</div>
        <div><div class="stage-name">${esc(s.name)}</div><div class="stage-role">${esc(s.role)}</div></div>
        <span class="stage-status">${STATUS.waiting}</span>
      </div>
      <ul class="logs"></ul>
      ${s.key === "examiner" ? '<div class="exam"></div>' : ""}`;
    ol.appendChild(li);
  });
}

function setStage(key, status) {
  const el = $("#stage-" + key);
  if (!el) return;
  el.classList.remove("running", "done");
  el.classList.add(status);
  el.querySelector(".stage-status").textContent = STATUS[status] || status;
  if (status === "running") el.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function addLog(key, text) {
  const ul = document.querySelector(`#stage-${key} .logs`);
  if (!ul) return;
  const li = document.createElement("li");
  li.textContent = text;
  ul.appendChild(li);
  while (ul.children.length > 5) ul.removeChild(ul.firstChild);
}

function addExam(ev) {
  const box = document.querySelector("#stage-examiner .exam");
  if (!box) return;
  const row = document.createElement("div");
  row.className = "exam-row";
  row.innerHTML = `<span class="${ev.pass ? "ok" : "bad"}">${ev.pass ? "✓" : "✗"}</span>
    <div><b>${esc(ev.title)}</b><div class="q">“${esc(ev.question)}”</div><div class="a">${esc(trim(ev.reply, 140))}</div></div>`;
  box.appendChild(row);
}

function artifact(ev) {
  if (ev.kind === "site") {
    currentSite = ev.site_id;
    $("#phoneEmpty").hidden = true;
    $("#preview").src = `/s/${ev.site_id}?embed=1`;
  } else if (ev.kind === "employee") {
    $("#preview").src = `/s/${ev.site_id}?embed=1&t=${Date.now()}`;
  } else if (ev.kind === "launch") {
    showLaunch(ev);
  }
}

function showLaunch(ev) {
  $("#waitingCard").hidden = true;
  $("#qrCard").hidden = false;
  $("#qrImg").src = "/api/qr.svg?data=" + encodeURIComponent(ev.url);
  $("#qrUrl").href = ev.url;
  $("#qrUrl").textContent = ev.url;
  $("#qrEmployee").textContent = ev.employee ? `${ev.employee}, the AI employee` : "your AI employee";
  $("#qrSeconds").textContent = ev.seconds ? `🚀 Idea to live business in ${ev.seconds}s` : "";
  $("#activity").hidden = false;
  startActivity(ev.site_id);
  toast(`${ev.name} is live!`);
}

async function showExisting(siteId) {
  const spec = await fetch(`/api/sites/${siteId}`).then((r) => r.json());
  const cfg = await fetch("/api/config").then((r) => r.json());
  resetRun(`${spec.emoji || ""} ${spec.name}: ${spec.category} in ${spec.area}`);
  $("#stages").innerHTML = '<li class="stage done"><div class="stage-head"><div class="stage-icon">📁</div><div><div class="stage-name">Previously launched</div><div class="stage-role">Built earlier' + (spec.build_seconds ? ` in ${spec.build_seconds}s` : "") + '</div></div><span class="stage-status">Live ✓</span></div></li>';
  $("#phoneEmpty").hidden = true;
  $("#preview").src = `/s/${siteId}?embed=1`;
  showLaunch({ site_id: siteId, url: `${cfg.public_base_url}/s/${siteId}`, name: spec.name, employee: spec.employee && spec.employee.name, seconds: spec.build_seconds });
}

// ---------------------------------------------------------------- live activity
function startActivity(siteId) {
  clearInterval(activityHandle);
  const poll = async () => {
    try {
      const data = await fetch(`/api/sites/${siteId}/activity`).then((r) => r.json());
      const items = [
        ...data.bookings.map((b) => ({ key: "b" + b.ref, cls: "", html: `📅 <b>${esc(b.customer)}</b> booked ${esc(b.service)}<small>${esc(b.day_label)} at ${esc(b.time_label)} · ${esc(b.ref)}</small>`, at: b.created })),
        ...data.messages.map((m, i) => ({ key: "m" + m.created + i, cls: "msg", html: `${m.kind === "message" ? "💬" : "🙋"} ${m.kind === "message" ? "Message for the owner" : "Handed to a human"}<small>${esc(trim(m.message, 90))}</small>`, at: m.created })),
      ].sort((a, b) => (a.at < b.at ? 1 : -1));
      const ul = $("#activityList");
      if (!items.length) return;
      const fresh = items.filter((i) => !seenActivity.has(i.key));
      if (!fresh.length) return;
      ul.innerHTML = "";
      items.slice(0, 8).forEach((i) => {
        const li = document.createElement("li");
        li.className = i.cls + (seenActivity.has(i.key) ? "" : " new");
        li.innerHTML = i.html;
        ul.appendChild(li);
      });
      const freshBookings = fresh.filter((i) => i.key.startsWith("b"));
      if (!firstActivityLoad && freshBookings.length) { chime(); toast("📅 New booking from a phone!"); }
      items.forEach((i) => seenActivity.add(i.key));
      firstActivityLoad = false;
    } catch (_) { /* keep polling */ }
  };
  poll();
  activityHandle = setInterval(poll, 2500);
}

function chime() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    [880, 1320].forEach((f, i) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = f; o.type = "sine";
      g.gain.setValueAtTime(0.0001, ctx.currentTime + i * 0.14);
      g.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + i * 0.14 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + i * 0.14 + 0.35);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + i * 0.14);
      o.stop(ctx.currentTime + i * 0.14 + 0.4);
    });
  } catch (_) {}
}

// ---------------------------------------------------------------- utils
function startTimer() {
  timerStart = performance.now();
  $("#timer").classList.add("running");
  clearInterval(timerHandle);
  timerHandle = setInterval(() => { $("#timer").textContent = fmt(performance.now() - timerStart); }, 100);
}
function stopTimer(reset) {
  clearInterval(timerHandle);
  $("#timer").classList.remove("running");
  if (reset) $("#timer").textContent = "00:00.0";
}
function fmt(ms) {
  const s = ms / 1000, m = Math.floor(s / 60);
  return `${String(m).padStart(2, "0")}:${(s % 60).toFixed(1).padStart(4, "0")}`;
}
function toast(text) {
  const t = $("#toast");
  t.textContent = text;
  t.classList.add("show");
  clearTimeout(t._h);
  t._h = setTimeout(() => t.classList.remove("show"), 3200);
}
function esc(s) { return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
function trim(s, n) { s = String(s || ""); return s.length > n ? s.slice(0, n - 1) + "…" : s; }

init();

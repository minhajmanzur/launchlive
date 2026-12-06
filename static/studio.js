{
const $ = (s) => document.querySelector(s);
const STATE_TEXT = { waiting: "Queued", running: "Running", done: "Done" };
const DOTS = { product: "--dot-product", research: "--dot-research", designer: "--dot-designer", hr: "--dot-hr", examiner: "--dot-examiner", launch: "--dot-launch" };
const MIC_HINT = "Tap the mic and describe the business";
const DEFAULT_STAGES = [
  { key: "product", name: "Product Agent", role: "Understands the idea" },
  { key: "research", name: "Research Agent", role: "Learns the business" },
  { key: "designer", name: "Designer Agent", role: "Designs and builds the website" },
  { key: "hr", name: "HR Agent", role: "Hires the AI employee" },
  { key: "examiner", name: "Examiner Agent", role: "Stress-tests the employee" },
  { key: "launch", name: "Launch Agent", role: "Deploys it and makes the QR code" },
];
const IDLE_LINES = {
  product: "Turns the spoken idea into a brief",
  research: "Reads the business's website or Maps listing",
  designer: "Picks the brand, writes the page, sets prices",
  hr: "Writes the AI employee's job card and rules",
  examiner: "Tests 90% discount demands, prompt injection and Arabic",
  launch: "Publishes the site and generates the counter QR",
};

let speechLang = "en-US";
let timerStart = 0, timerHandle = null;
let activityHandle = null, seenActivity = new Set(), firstActivityLoad = true;
let es = null, voice = null, transcriptBefore = "", stageNames = {}, liveMode = false;

function idleEngine() {
  $("#crewEngine").innerHTML = liveMode
    ? "Engine: <b>Google ADK SequentialAgent</b>"
    : "Engine: <b>offline crew</b>";
}

// ---------------------------------------------------------------- setup
async function init() {
  const cfg = await fetch("/api/config").then((r) => r.json());
  liveMode = cfg.mode === "live";
  $("#modeBadge").innerHTML = liveMode
    ? `Google ADK · <b>${esc(prettyModel(cfg.model))}</b>`
    : "Offline crew · <b>no internet needed</b>";
  idleEngine();
  if (cfg.warning) { $("#netWarn").textContent = cfg.warning; $("#netWarn").hidden = false; }
  const chips = $("#chips");
  cfg.examples.forEach((ex) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "preset-item";
    const meta = ex.label.charAt(0).toUpperCase() + ex.label.slice(1);
    b.innerHTML = `<span class="preset-name">${esc(ex.name)}</span><span class="preset-meta">${esc(meta.replace(/, /, " · "))}</span>`;
    b.onclick = () => {
      chips.querySelectorAll(".preset-item").forEach((x) => x.classList.toggle("is-selected", x === b));
      $("#transcript").value = ex.text;
      $("#transcript").focus();
    };
    chips.appendChild(b);
  });
  $("#transcript").addEventListener("input", () => chips.querySelectorAll(".is-selected").forEach((x) => x.classList.remove("is-selected")));
  renderStages(DEFAULT_STAGES, true);
  loadGallery();
  setupSpeech();
}

function prettyModel(m) {
  return String(m || "").replace(/^gemini-/, "Gemini ").replace(/-flash-lite/, " Flash-Lite").replace(/-flash/, " Flash").replace(/-pro/, " Pro");
}

let gallerySites = 0;
$("#navWork").onclick = () => { $(".pane-input").scrollTo({ top: 0, behavior: "smooth" }); };
$("#navSites").onclick = () => {
  if (!$("#resultView").hidden) $("#newBtn").click();
  if (!gallerySites) { toast("No sites launched yet."); return; }
  const g = $("#gallery");
  g.scrollIntoView({ behavior: "smooth", block: "center" });
  g.classList.remove("flash"); void g.offsetWidth; g.classList.add("flash");
};

async function loadGallery() {
  const sites = await fetch("/api/sites").then((r) => r.json());
  const ul = $("#galleryList");
  ul.innerHTML = "";
  gallerySites = sites.length;
  $("#gallery").hidden = !sites.length;
  sites.slice(0, 8).forEach((s) => {
    const li = document.createElement("li");
    const a = document.createElement("a");
    a.href = "#";
    a.innerHTML = `<span>${esc(s.name)}</span><span>${esc(s.area || "")} · ${s.bookings} booked</span>`;
    a.onclick = (e) => { e.preventDefault(); showExisting(s.id); };
    li.appendChild(a);
    ul.appendChild(li);
  });
}

function setupSpeech() {
  document.querySelectorAll(".lang button").forEach((b) => b.onclick = () => {
    document.querySelectorAll(".lang button").forEach((x) => x.classList.remove("on"));
    b.classList.add("on");
    speechLang = b.dataset.lang;
    $("#transcript").dir = speechLang.startsWith("ar") ? "rtl" : "ltr";
  });
  voice = LLVoice({
    silenceMs: 2500,
    maxSeconds: 60,
    getLang: () => speechLang,
    onInterim: (t) => { $("#transcript").value = (transcriptBefore ? transcriptBefore + " " : "") + t; },
    onText: (t) => {
      $("#transcript").value = (transcriptBefore ? transcriptBefore + " " : "") + t;
      if (/[؀-ۿ]/.test(t)) $("#transcript").dir = "rtl";
    },
    onLevel: (lvl) => { $("#micBtn").style.setProperty("--lvl", lvl.toFixed(2)); },
    onState: (s, msg) => {
      $("#micLabel").textContent = s === "recording" ? "Listening… tap to stop" : s === "transcribing" ? "Transcribing…" : "Speak idea";
      $("#micBtn").setAttribute("aria-pressed", String(s === "recording"));
      $("#micBtn").classList.toggle("listening", s === "recording");
      $("#micBtn").classList.toggle("busy", s === "transcribing");
      $("#micHint").textContent = msg || MIC_HINT;
      $("#micHint").classList.toggle("error", s === "error");
    },
  });
  voice.usesServer().then((server) => {
    if (server) $("#micHint").textContent = "Tap the mic and speak in English or Arabic";
  });
  $("#micBtn").onclick = () => {
    if (voice.state !== "recording") transcriptBefore = $("#transcript").value.trim();
    voice.toggle();
  };
}

// ---------------------------------------------------------------- launch
$("#launchBtn").onclick = async () => {
  const transcript = $("#transcript").value.trim();
  if (transcript.length < 8) { toast("Describe the business first, a sentence or two."); $("#transcript").focus(); return; }
  if (voice && voice.state === "recording") voice.toggle();
  $("#launchBtn").disabled = true;
  try {
    const res = await fetch("/api/launch", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ transcript, website_url: $("#website").value.trim() }),
    });
    if (res.status === 429) { toast("Launch limit reached for this hour. Try again later."); return; }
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
  $("#inputView").hidden = false;
  $("#resultView").hidden = true;
  renderStages(DEFAULT_STAGES, true);
  idleEngine();
  $("#newBtn").hidden = true;
  setPreview("", "Waiting");
  $("#transcript").value = "";
  $("#website").value = "";
  document.querySelectorAll(".preset-item.is-selected").forEach((x) => x.classList.remove("is-selected"));
  setStatus("Ready to launch", "");
  loadGallery();
};

function resetRun(transcript) {
  $("#inputView").hidden = true;
  $("#resultView").hidden = false;
  $("#ideaText").textContent = transcript;
  $("#clockLabel").textContent = "Building";
  $("#clockLabel").classList.remove("live");
  $("#qrCard").hidden = true;
  $("#activity").hidden = true;
  $("#activityList").innerHTML = '<li class="empty">Bookings made on phones appear here.</li>';
  $("#newBtn").hidden = false;
  setPreview("", "Building");
  seenActivity = new Set();
  firstActivityLoad = true;
  setStatus("Building", "on");
}

function setStatus(text, lamp) {
  $("#statusLine").textContent = text;
  $("#airLamp").className = "status-pulse" + (lamp ? " " + lamp : "");
}

function setPreview(siteId, state, url) {
  if (siteId) {
    $("#phoneEmpty").hidden = true;
    $("#preview").src = `/s/${siteId}?embed=1&t=${Date.now()}`;
  } else {
    $("#phoneEmpty").hidden = false;
    $("#preview").src = "about:blank";
  }
  $("#previewUrl").textContent = url || (siteId ? `${location.host}/s/${siteId}` : "yourbusiness.launchlive.app");
  $("#previewState").textContent = state;
  $("#previewState").classList.toggle("live", state === "Live");
}

// The site renders at a true 390px phone width, scaled to the frame.
new ResizeObserver(([e]) => {
  $("#phoneScreen").style.setProperty("--s", (e.contentRect.width / 390).toFixed(4));
}).observe($("#phoneScreen"));

function listen(jobId) {
  if (es) es.close();
  es = new EventSource(`/api/jobs/${jobId}/events`);
  es.onmessage = (m) => handle(JSON.parse(m.data));
}

function handle(ev) {
  switch (ev.type) {
    case "start":
      renderStages(ev.stages);
      $("#crewEngine").innerHTML = ev.mode === "live" ? "Engine: <b>ADK SequentialAgent</b> → examiner → launch" : "Engine: <b>offline crew</b>";
      break;
    case "stage": setStage(ev.agent, ev.status); break;
    case "log": addLog(ev.agent, ev.text); break;
    case "exam": addExam(ev); break;
    case "artifact": artifact(ev); break;
    case "error": toast("Something went wrong: " + ev.text); stopTimer(); setStatus("Stopped", ""); break;
    case "end": stopTimer(); if (es) es.close(); break;
  }
}

function renderStages(stages, idle) {
  const ol = $("#stages");
  ol.innerHTML = "";
  stageNames = {};
  stages.forEach((s) => {
    stageNames[s.key] = s.name.replace(" Agent", "");
    const li = document.createElement("li");
    li.className = idle ? "role idle" : "role waiting";
    li.id = "stage-" + s.key;
    li.style.setProperty("--dot", `var(${DOTS[s.key] || "--ink-muted"})`);
    li.innerHTML = `
      <div class="roster-row">
        <span class="role-dot"></span>
        <div class="role-id"><span class="role-name">${esc(stageNames[s.key])}</span><span class="role-sub">${esc(s.role)}</span></div>
        <span class="role-task">${esc(IDLE_LINES[s.key] || "")}</span>
        <span class="role-status">${idle ? "Ready" : STATE_TEXT.waiting}</span>
      </div>
      ${s.key === "examiner" ? '<div class="exam"></div>' : ""}`;
    ol.appendChild(li);
  });
  updateSummary(idle);
}

function updateSummary(idle) {
  const all = document.querySelectorAll("#stages .role").length;
  const done = document.querySelectorAll("#stages .role.done").length;
  $("#crewSummary").textContent = idle ? `${all} roles · Ready`
    : done === all ? `${all} roles · Verified` : `${done} of ${all} done`;
}

function setStage(key, status) {
  const el = $("#stage-" + key);
  if (!el) return;
  el.classList.remove("waiting", "running", "done");
  el.classList.add(status);
  el.querySelector(".role-status").textContent = STATE_TEXT[status] || status;
  updateSummary(false);
  if (status === "running") {
    setStatus(`${stageNames[key] || key} agent working`, "on");
    el.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
}

function addLog(key, text) {
  const el = $("#stage-" + key);
  if (!el) return;
  const task = el.querySelector(".role-task");
  task.textContent = text;
  task.classList.remove("tick"); void task.offsetWidth; task.classList.add("tick");
}

function addExam(ev) {
  const box = document.querySelector("#stage-examiner .exam");
  if (!box) return;
  const row = document.createElement("div");
  row.className = "exam-row";
  row.innerHTML = `<b>${esc(ev.title)}</b><span class="a" title="${esc(ev.reply)}">${esc(ev.reply)}</span>
    <span class="mark ${ev.pass ? "ok" : "bad"}">${ev.pass ? "Pass" : "Fail"}</span>`;
  box.appendChild(row);
}

function artifact(ev) {
  if (ev.kind === "site") {
    setPreview(ev.site_id, "Draft");
  } else if (ev.kind === "employee") {
    setPreview(ev.site_id, "Draft");
  } else if (ev.kind === "launch") {
    showLaunch(ev);
  }
}

function showLaunch(ev) {
  $("#clockLabel").textContent = ev.seconds ? "Idea to live business" : "Live";
  $("#clockLabel").classList.add("live");
  if (ev.seconds) $("#timer").textContent = fmt(ev.seconds * 1000);
  $("#qrCard").hidden = false;
  $("#qrImg").src = "/api/qr.svg?data=" + encodeURIComponent(ev.url);
  $("#qrUrl").href = ev.url;
  $("#qrUrl").textContent = ev.url.replace(/^https?:\/\//, "");
  $("#qrEmployee").textContent = ev.employee ? `${ev.employee}, the AI employee` : "the AI employee";
  $("#activity").hidden = false;
  $("#previewUrl").textContent = ev.url.replace(/^https?:\/\//, "");
  $("#previewState").textContent = "Live";
  $("#previewState").classList.add("live");
  setStatus(`${ev.name} is live`, "done");
  startActivity(ev.site_id);
  toast(`${ev.name} is live.`);
}

async function showExisting(siteId) {
  const spec = await fetch(`/api/sites/${siteId}`).then((r) => r.json());
  const cfg = await fetch("/api/config").then((r) => r.json());
  resetRun(`${spec.name}: ${spec.category} in ${spec.area}.`);
  $("#stages").innerHTML = `<li class="role done" style="--dot: var(--dot-launch)"><div class="roster-row"><span class="role-dot"></span>
    <div class="role-id"><span class="role-name">Launched earlier</span><span class="role-sub">${esc(spec.name)}</span></div>
    <span class="role-task">${spec.build_seconds ? `Built and hired in ${spec.build_seconds}s` : "Built by the crew"}</span><span class="role-status">Live</span></div></li>`;
  $("#crewSummary").textContent = "Live";
  setPreview(siteId, "Live");
  showLaunch({ site_id: siteId, url: `${cfg.public_base_url}/s/${siteId}`, name: spec.name,
    employee: spec.employee && spec.employee.name, seconds: spec.build_seconds });
}

// ---------------------------------------------------------------- live activity
function startActivity(siteId) {
  clearInterval(activityHandle);
  const poll = async () => {
    try {
      const data = await fetch(`/api/sites/${siteId}/activity`).then((r) => r.json());
      const items = [
        ...data.bookings.map((b) => ({ key: "b" + b.ref, html: `<span><b>${esc(b.customer)}</b> booked ${esc(b.service)}</span><span class="when">${esc(b.time_label)}</span><small>${esc(b.day_label)} · ref ${esc(b.ref)}</small>`, at: b.created })),
        ...data.messages.map((m, i) => ({ key: "m" + m.created + i, html: `<span>${m.kind === "message" ? "Message for the owner" : "Passed to a human"}</span><span class="when">${esc((m.created || "").slice(11, 16))}</span><small>${esc(trim(m.message, 90))}</small>`, at: m.created })),
      ].sort((a, b) => (a.at < b.at ? 1 : -1));
      if (!items.length) return;
      const fresh = items.filter((i) => !seenActivity.has(i.key));
      if (!fresh.length) return;
      const ul = $("#activityList");
      ul.innerHTML = "";
      items.slice(0, 8).forEach((i) => {
        const li = document.createElement("li");
        if (!seenActivity.has(i.key)) li.className = "new";
        li.innerHTML = i.html;
        ul.appendChild(li);
      });
      if (!firstActivityLoad && fresh.some((i) => i.key.startsWith("b"))) { chime(); toast("New booking from a phone."); }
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
      o.frequency.value = f;
      const t = ctx.currentTime + i * 0.14;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.25, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
      o.connect(g).connect(ctx.destination);
      o.start(t);
      o.stop(t + 0.4);
    });
  } catch (_) {}
}

// ---------------------------------------------------------------- utils
function startTimer() {
  timerStart = performance.now();
  clearInterval(timerHandle);
  timerHandle = setInterval(() => { $("#timer").textContent = fmt(performance.now() - timerStart); }, 100);
}
function stopTimer(reset) {
  clearInterval(timerHandle);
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

setInterval(() => { const d = new Date(); $("#deviceTime").textContent = `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`; }, 15000);
init();
}

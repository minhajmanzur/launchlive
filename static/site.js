{
const $ = (s) => document.querySelector(s);
const siteId = location.pathname.split("/")[2];
const embed = new URLSearchParams(location.search).has("embed");
const AR = /[؀-ۿ]/;
const WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const WEEK_FULL = { Mon: "Monday", Tue: "Tuesday", Wed: "Wednesday", Thu: "Thursday", Fri: "Friday", Sat: "Saturday", Sun: "Sunday" };
const STYLE_HINTS = [
  [/tailor|abaya|fashion|boutique|bridal|salon|spa|beauty|nail|caf|coffee|restaurant|bakery|dessert|florist|perfume|oud|jewel|hotel|gift/i, "editorial"],
  [/car|auto|garage|tyre|motor|bike|gaming|game|esport|pc|gym|fitness|boxing|sport|adventure|desert|falcon|tour|electronics/i, "bold"],
];

let spec = null;
let speak = !embed;           // spoken replies on phones, muted inside the studio preview
let voiceLang = "en-US";
let listening = false, busy = false, greeted = false, voice = null;
const sessionKey = "ll-session-" + siteId;
const sessionId = localStorage.getItem(sessionKey) || (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2)).replace(/[^a-zA-Z0-9-]/g, "").slice(0, 36);
localStorage.setItem(sessionKey, sessionId);

async function init() {
  if (embed) document.body.classList.add("embed");
  const res = await fetch(`/api/sites/${siteId}`);
  if (!res.ok) { document.body.innerHTML = "<p style='padding:40px;font-family:sans-serif'>This business could not be found.</p>"; return; }
  spec = await res.json();
  render();
}

// ---------------------------------------------------------------- colour
function hexToRgb(h) { const m = /^#?([0-9a-f]{6})$/i.exec(h || ""); if (!m) return null; const n = parseInt(m[1], 16); return [n >> 16, (n >> 8) & 255, n & 255]; }
function lum(rgb) { const c = rgb.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; }
function contrast(a, b) { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); }
function inkOn(hex) { const rgb = hexToRgb(hex); if (!rgb) return "#ffffff"; return contrast(rgb, [255, 255, 255]) >= contrast(rgb, [17, 17, 17]) ? "#ffffff" : "#111111"; }

function applyBrand() {
  const r = document.documentElement.style;
  const brand = hexToRgb(spec.colors.primary) ? spec.colors.primary : "#1e3a5f";
  let accent = hexToRgb(spec.colors.accent) ? spec.colors.accent : "#f2b134";
  // An accent too close to the brand field disappears: fall back to the brand's own ink colour.
  if (contrast(hexToRgb(accent), hexToRgb(brand)) < 2) accent = inkOn(brand);
  r.setProperty("--brand", brand);
  r.setProperty("--on-brand", inkOn(brand));
  r.setProperty("--accent", accent);
  r.setProperty("--on-accent", inkOn(accent));
  document.querySelector('meta[name="theme-color"]').content = brand;
}

function pickStyle() {
  if (["editorial", "bold", "clean"].includes(spec.style)) return spec.style;
  const text = `${spec.category} ${spec.name}`;
  for (const [re, style] of STYLE_HINTS) if (re.test(text)) return style;
  return "clean";
}

// ---------------------------------------------------------------- render
function render() {
  applyBrand();
  document.body.classList.add("style-" + pickStyle());
  const emp = spec.employee;
  const empName = emp ? emp.name : "our assistant";
  document.title = spec.name;

  $("#navName").textContent = spec.name;
  $("#headline").textContent = spec.headline;
  $("#subheadline").textContent = spec.subheadline;
  $("#taglineAr").textContent = spec.tagline_ar || "";
  $("#heroBook").textContent = spec.cta;
  $("#heroBook").onclick = () => openChat(`I'd like to book a ${spec.booking_noun}`);
  $("#boardPlace").textContent = spec.area;
  $("#boardEmp").textContent = empName;

  const list = $("#servicesList");
  list.innerHTML = "";
  spec.services.forEach((s) => {
    const li = document.createElement("li");
    li.innerHTML = `<button class="board-row">
        <span class="svc-name">${esc(s.name)}</span>
        <span class="svc-price">${s.price_aed ? "AED " + s.price_aed.toLocaleString() : "Free"}</span>
        <span class="svc-desc">${esc(s.description)}</span>
        <span class="svc-dur">${fmtDuration(s.duration_min)}</span>
      </button>`;
    li.querySelector("button").onclick = () => openChat(`I'd like to book ${s.name}`);
    list.appendChild(li);
  });

  if (spec.next_free && spec.next_free.times.length) {
    $("#nextFree").hidden = false;
    $("#nextLabel").innerHTML = `Next free ${esc(spec.booking_noun)}s · <b>${esc(spec.next_free.day)}</b>, ${esc(spec.next_free.date)}`;
    $("#nextTimes").innerHTML = "";
    spec.next_free.times.forEach((t) => {
      const b = document.createElement("button");
      b.className = "time";
      b.textContent = t;
      b.onclick = () => openChat(`Book me ${spec.next_free.day.toLowerCase()} at ${t}`);
      $("#nextTimes").appendChild(b);
    });
  }

  renderWeek();
  $("#location").textContent = spec.location_text;
  $("#hours").textContent = spec.hours_text;
  $("#faqList").innerHTML = spec.faq.map((f) => `<details class="faq"><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p></details>`).join("");
  $("#closingTitle").textContent = `${spec.cta} at ${spec.name}`;
  $("#closingBook").textContent = emp ? `Ask ${emp.name}` : spec.cta;
  $("#closingBook").onclick = () => openChat();
  $("#footName").textContent = spec.name;
  $("#footPlace").textContent = spec.location_text;
  $("#footSeconds").textContent = spec.build_seconds ? ` in ${spec.build_seconds} seconds` : "";
  $("#app").hidden = false;

  if (emp) setupEmployee();
  else { $("#navAsk").hidden = true; $("#heroAsk").hidden = true; }
}

function fmtDuration(min) {
  if (!min) return "";
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60), m = min % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

function renderWeek() {
  const open = new Set((spec.days || WEEK).map((d) => d.slice(0, 3).replace(/^./, (c) => c.toUpperCase())));
  const range = timeRange(spec.hours_text) || (spec.slots && spec.slots.length ? `From ${prettyTime(spec.slots[0])}` : "Open");
  const today = WEEK[(new Date().getDay() + 6) % 7];
  $("#weekTable").innerHTML = WEEK.map((d) => {
    const isOpen = open.has(d);
    const cls = [d === today ? "today" : "", isOpen ? "" : "closed"].join(" ").trim();
    return `<tr class="${cls}"><td>${WEEK_FULL[d]}${d === today ? " · today" : ""}</td><td>${isOpen ? esc(range) : "Closed"}</td></tr>`;
  }).join("");
}

function timeRange(text) {
  const m = /(\d{1,2}(?::\d{2})?\s*(?:am|pm))\s*(?:to|-|–|until)\s*(\d{1,2}(?::\d{2})?\s*(?:am|pm)|midnight)/i.exec(text || "");
  return m ? `${m[1]} to ${m[2]}`.replace(/\s+(am|pm)/gi, "$1") : null;
}
function prettyTime(hhmm) { const [h, m] = hhmm.split(":").map(Number); return `${h % 12 || 12}${m ? ":" + String(m).padStart(2, "0") : ""}${h < 12 ? "am" : "pm"}`; }

// ---------------------------------------------------------------- employee
function setupEmployee() {
  const e = spec.employee;
  const initial = (e.name || "A").trim()[0].toUpperCase();
  ["#empAvatar", "#launcherAvatar", "#chatAvatar"].forEach((s) => ($(s).textContent = initial));
  $("#employeeCard").hidden = false;
  $("#empTitle").textContent = `Meet ${e.name}, our AI ${e.role.toLowerCase()}`;
  $("#empGreeting").textContent = `${e.name} answers questions and books your ${spec.booking_noun} in English or Arabic, day or night. Anything sensitive goes straight to the team.`;
  $("#empTalk").textContent = `Talk to ${e.name}`;
  $("#empTalk").onclick = () => openChat();
  $("#canTitle").textContent = `${e.name} can`;
  $("#cannotTitle").textContent = `${e.name} leaves to the team`;
  $("#canList").innerHTML = (e.can || []).map((x) => `<li>${esc(x)}</li>`).join("");
  $("#cannotList").innerHTML = (e.cannot || []).map((x) => `<li>${esc(x)}</li>`).join("");
  $("#navAsk").textContent = `Ask ${e.name}`;
  $("#navAsk").onclick = () => openChat();
  $("#heroAsk").textContent = `Ask ${e.name} a question`;
  $("#heroAsk").onclick = () => openChat();
  $("#launcherText").textContent = `Ask ${e.name}`;
  $("#chatName").textContent = e.name;
  $("#chatRole").textContent = `AI ${e.role.toLowerCase()} · ${spec.name}`;
  $("#launcher").hidden = false;
  $("#launcher").onclick = () => openChat();
  $("#chatClose").onclick = closeChat;
  $("#speakToggle").classList.toggle("off", !speak);
  $("#speakToggle").onclick = () => { speak = !speak; $("#speakToggle").classList.toggle("off", !speak); if (!speak) speechSynthesis.cancel(); };
  $("#chatLang").onclick = () => { voiceLang = voiceLang === "en-US" ? "ar-AE" : "en-US"; $("#chatLang").textContent = voiceLang === "en-US" ? "EN" : "ع"; };
  $("#chatForm").onsubmit = (ev) => { ev.preventDefault(); send($("#chatText").value); };
  const quick = [`Book a ${spec.booking_noun}`, "Prices", "Opening hours", "Where are you?", "مرحبا"];
  $("#quick").innerHTML = "";
  quick.forEach((q) => {
    const b = document.createElement("button");
    b.textContent = q;
    b.onclick = () => send(q);
    $("#quick").appendChild(b);
  });
  setupMic();
  if (embed) setTimeout(() => openChat(), 500);
}

function openChat(prefill) {
  $("#chat").hidden = false;
  $("#launcher").hidden = true;
  if (!greeted) {
    greeted = true;
    addMsg("bot", spec.employee.greeting);
    addFlag("You're chatting with an AI assistant");
  }
  if (prefill) send(prefill);
  else if (!embed) $("#chatText").focus();
}
function closeChat() {
  $("#chat").hidden = true;
  $("#launcher").hidden = false;
  speechSynthesis.cancel();
}

async function send(text) {
  text = (text || "").trim();
  if (!text || busy) return;
  busy = true;
  $("#chatText").value = "";
  addMsg("me", text);
  const typing = addMsg("bot", `${spec.employee.name} is typing…`, "typing");
  try {
    const res = await fetch(`/api/sites/${siteId}/chat`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ session_id: sessionId, message: text }),
    });
    const data = await res.json();
    typing.remove();
    addMsg("bot", data.reply || "Sorry, could you say that again?");
    (data.actions || []).forEach((a) => {
      if (a.type === "booking") addBooking(a.booking);
      if (a.type === "handoff") addFlag(`Passed to the team at ${spec.name}`);
      if (a.type === "guardrail") addFlag("Kept to the rules");
    });
    say(data.reply);
  } catch (_) {
    typing.remove();
    addMsg("bot", "I'm having trouble connecting. Please try again in a moment.");
  } finally {
    busy = false;
  }
}

function addMsg(who, text, extra) {
  const el = document.createElement("div");
  el.className = `msg ${who} ${extra || ""}`;
  el.textContent = text;
  if (AR.test(text)) el.dir = "rtl";
  $("#msgs").appendChild(el);
  $("#msgs").scrollTop = $("#msgs").scrollHeight;
  return el;
}
function addFlag(text) {
  const el = document.createElement("div");
  el.className = "flag";
  el.textContent = text;
  $("#msgs").appendChild(el);
  $("#msgs").scrollTop = $("#msgs").scrollHeight;
}
function addBooking(b) {
  const el = document.createElement("div");
  el.className = "booking-card";
  el.innerHTML = `<b>Booked · ${esc(b.service)}</b>${esc(b.day_label)} at ${esc(b.time_label)}${b.price_aed ? " · AED " + b.price_aed : ""}<br>Reference ${esc(b.ref)} · ${esc(b.customer)}`;
  $("#msgs").appendChild(el);
  $("#msgs").scrollTop = $("#msgs").scrollHeight;
}

// ---------------------------------------------------------------- voice
const INPUT_PLACEHOLDER = "Type or tap the mic…";

function setupMic() {
  voice = LLVoice({
    silenceMs: 1600,
    maxSeconds: 30,
    getLang: () => voiceLang,
    onInterim: (t) => { $("#chatText").value = t; },
    onText: (t) => { $("#chatText").value = ""; send(t); },
    onLevel: (lvl) => { $("#chatMic").style.setProperty("--lvl", lvl.toFixed(2)); },
    onState: (s, msg) => {
      listening = s === "recording";
      $("#chatMic").classList.toggle("listening", s === "recording");
      $("#chatMic").classList.toggle("busy", s === "transcribing");
      $("#chatText").placeholder = s === "recording" ? "Listening… tap the mic when done" : s === "transcribing" ? "Transcribing…" : INPUT_PLACEHOLDER;
      if (s === "error" && msg) addFlag(msg);
    },
  });
  // Gemini detects English and Arabic by itself, so the language switch only matters for browser speech.
  voice.usesServer().then((server) => { if (server) $("#chatLang").hidden = true; });
  $("#chatMic").onclick = () => { speechSynthesis.cancel(); voice.toggle(); };
}

function say(text) {
  if (!speak || !("speechSynthesis" in window) || !text) return;
  const clean = text.replace(/[\u{1F300}-\u{1FAFF}☀-➿]/gu, "");
  const u = new SpeechSynthesisUtterance(clean);
  const ar = AR.test(clean);
  u.lang = ar ? "ar-SA" : "en-US";
  const v = speechSynthesis.getVoices().find((x) => x.lang.toLowerCase().startsWith(ar ? "ar" : "en"));
  if (v) u.voice = v;
  u.rate = 1.03;
  speechSynthesis.cancel();
  speechSynthesis.speak(u);
}

function esc(s) { return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }

init();
}

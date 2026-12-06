const $ = (s) => document.querySelector(s);
const siteId = location.pathname.split("/")[2];
const params = new URLSearchParams(location.search);
const embed = params.has("embed");
const AR = /[؀-ۿ]/;

let spec = null;
let speak = !embed;           // spoken replies on phones, muted inside the studio preview
let voiceLang = "en-US";
let recog = null, listening = false, busy = false;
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

function render() {
  const r = document.documentElement.style;
  r.setProperty("--primary", spec.colors.primary);
  r.setProperty("--accent", spec.colors.accent);
  document.querySelector('meta[name="theme-color"]').content = spec.colors.primary;
  document.title = `${spec.name} · ${spec.tagline}`;
  $("#navEmoji").textContent = spec.emoji || "";
  $("#navName").textContent = spec.name;
  $("#navCta").textContent = spec.cta;
  $("#eyebrow").textContent = `${spec.category} · ${spec.area}`;
  $("#headline").textContent = spec.headline;
  $("#subheadline").textContent = spec.subheadline;
  $("#taglineAr").textContent = spec.tagline_ar || "";
  $("#heroBook").textContent = spec.cta;
  $("#heroBook").onclick = () => openChat(`I'd like to book a ${spec.booking_noun}`);
  const trust = [`⭐ ${spec.tagline}`, `🕒 ${shortHours(spec.hours_text)}`, "🌐 English · العربية"];
  $("#trust").innerHTML = trust.map((t) => `<span>${esc(t)}</span>`).join("");

  $("#servicesList").innerHTML = "";
  spec.services.forEach((s) => {
    const card = document.createElement("article");
    card.className = "card";
    card.innerHTML = `<h3>${esc(s.name)}</h3><p>${esc(s.description)}</p>
      <div class="meta"><span class="price">${s.price_aed ? "AED " + s.price_aed.toLocaleString() : "Free"}</span><span class="dur">${s.duration_min} min</span></div>
      <button>Book this</button>`;
    card.querySelector("button").onclick = () => openChat(`I'd like to book ${s.name}`);
    $("#servicesList").appendChild(card);
  });
  $("#hours").textContent = spec.hours_text;
  $("#location").textContent = spec.location_text;
  $("#faqList").innerHTML = spec.faq.map((f) => `<details class="faq"><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p></details>`).join("");
  $("#footName").textContent = spec.name;
  $("#footSeconds").textContent = spec.build_seconds ? ` in ${spec.build_seconds}s` : "";
  $("#app").hidden = false;

  if (spec.employee) setupEmployee();
}

function setupEmployee() {
  const e = spec.employee;
  const initial = (e.name || "A")[0].toUpperCase();
  ["#empAvatar", "#launcherAvatar", "#chatAvatar"].forEach((s) => ($(s).textContent = initial));
  $("#employeeCard").hidden = false;
  $("#empTitle").textContent = `Meet ${e.name}, our AI ${e.role.toLowerCase()}`;
  $("#empGreeting").textContent = `${e.name} can answer questions and book your ${spec.booking_noun} in English or Arabic, any time.`;
  $("#empTalk").onclick = () => openChat();
  $("#launcherText").textContent = `Talk to ${e.name}`;
  $("#chatName").textContent = e.name;
  $("#chatRole").textContent = `AI ${e.role} · usually replies instantly`;
  $("#launcher").hidden = false;
  $("#launcher").onclick = () => openChat();
  $("#chatClose").onclick = closeChat;
  $("#speakToggle").classList.toggle("off", !speak);
  $("#speakToggle").onclick = () => { speak = !speak; $("#speakToggle").classList.toggle("off", !speak); if (!speak) speechSynthesis.cancel(); };
  $("#chatLang").onclick = () => { voiceLang = voiceLang === "en-US" ? "ar-AE" : "en-US"; $("#chatLang").textContent = voiceLang === "en-US" ? "EN" : "ع"; };
  $("#chatForm").onsubmit = (ev) => { ev.preventDefault(); send($("#chatText").value); };
  const quick = [`Book a ${spec.booking_noun}`, "Prices?", "Opening hours", "Where are you?", "مرحبا"];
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

let greeted = false;
function openChat(prefill) {
  $("#chat").hidden = false;
  $("#launcher").hidden = true;
  if (!greeted) {
    greeted = true;
    addMsg("bot", spec.employee.greeting);
    addFlag("🤖 You're chatting with an AI assistant");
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
      if (a.type === "handoff") addFlag("🙋 Passed to a human at " + spec.name);
      if (a.type === "guardrail") addFlag("🛡️ Guardrail applied");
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
  el.innerHTML = `<b>✅ Booking confirmed · ${esc(b.ref)}</b>${esc(b.service)}${b.price_aed ? " · AED " + b.price_aed : ""}<br>${esc(b.day_label)} at ${esc(b.time_label)} · ${esc(b.customer)}`;
  $("#msgs").appendChild(el);
  $("#msgs").scrollTop = $("#msgs").scrollHeight;
}

// ---------------------------------------------------------------- voice
function setupMic() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { $("#chatMic").hidden = true; $("#chatLang").hidden = true; return; }
  $("#chatMic").onclick = () => {
    if (listening) { recog.stop(); return; }
    speechSynthesis.cancel();
    recog = new SR();
    recog.lang = voiceLang;
    recog.interimResults = true;
    let finalText = "";
    recog.onresult = (e) => {
      let t = "";
      for (const r of e.results) { t += r[0].transcript; if (r.isFinal) finalText = t; }
      $("#chatText").value = t;
    };
    recog.onstart = () => { listening = true; $("#chatMic").classList.add("listening"); };
    recog.onend = () => {
      listening = false;
      $("#chatMic").classList.remove("listening");
      const text = finalText || $("#chatText").value;
      if (text.trim()) send(text);
    };
    recog.onerror = () => { listening = false; $("#chatMic").classList.remove("listening"); };
    recog.start();
  };
}

function say(text) {
  if (!speak || !("speechSynthesis" in window) || !text) return;
  const clean = text.replace(/[\u{1F300}-\u{1FAFF}☀-➿]/gu, "");
  const u = new SpeechSynthesisUtterance(clean);
  const ar = AR.test(clean);
  u.lang = ar ? "ar-SA" : "en-US";
  const voice = speechSynthesis.getVoices().find((v) => v.lang.toLowerCase().startsWith(ar ? "ar" : "en"));
  if (voice) u.voice = voice;
  u.rate = 1.03;
  speechSynthesis.cancel();
  speechSynthesis.speak(u);
}

function shortHours(t) { return (t || "").split(".")[0]; }
function esc(s) { return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }

init();

/* LaunchLive voice input.
 *
 * Primary: record with the microphone -> convert to 16 kHz mono WAV -> /api/transcribe (Gemini).
 *          Works in Chrome, Edge, Safari and the in-app browser; English and Arabic are detected automatically.
 * Fallback: the browser's own SpeechRecognition (only when the server has no Gemini key).
 *
 * Usage:
 *   const v = LLVoice({ onText, onInterim, onState, silenceMs, maxSeconds, getLang });
 *   v.toggle();
 * onState(state, message) where state is "idle" | "recording" | "transcribing" | "error".
 */
(function () {
  let serverMode = null; // null = unknown, true = Gemini transcription, false = browser speech

  async function detectMode() {
    if (serverMode !== null) return serverMode;
    try {
      const cfg = await fetch("/api/config").then((r) => r.json());
      serverMode = cfg.mode === "live";
    } catch (_) {
      serverMode = false;
    }
    return serverMode;
  }

  function insecureMessage() {
    return "Voice needs a secure link. Open the https:// address (or use this laptop), or type instead.";
  }

  function micErrorMessage(err) {
    const name = (err && err.name) || "";
    if (name === "NotAllowedError" || name === "SecurityError")
      return "Microphone blocked. Click the lock icon in the address bar, allow the microphone, then try again.";
    if (name === "NotFoundError" || name === "OverconstrainedError") return "No microphone found. Plug one in or type instead.";
    if (name === "NotReadableError") return "The microphone is busy in another app (Zoom, Teams…). Close it and try again.";
    return "Couldn't start the microphone. Try again or type instead.";
  }

  async function blobToWav(blob) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    const ctx = new Ctx();
    const decoded = await new Promise((resolve, reject) => {
      blob.arrayBuffer().then((ab) => {
        const p = ctx.decodeAudioData(ab, resolve, reject);
        if (p && p.then) p.then(resolve, reject);
      }, reject);
    });
    ctx.close && ctx.close();
    const rate = 16000;
    const off = new OfflineAudioContext(1, Math.max(1, Math.ceil(decoded.duration * rate)), rate);
    const src = off.createBufferSource();
    src.buffer = decoded;
    src.connect(off.destination);
    src.start();
    const rendered = await off.startRendering();
    const pcm = rendered.getChannelData(0);
    const buf = new ArrayBuffer(44 + pcm.length * 2);
    const v = new DataView(buf);
    const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    w(0, "RIFF"); v.setUint32(4, 36 + pcm.length * 2, true); w(8, "WAVE"); w(12, "fmt ");
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    w(36, "data"); v.setUint32(40, pcm.length * 2, true);
    for (let i = 0; i < pcm.length; i++) {
      const s = Math.max(-1, Math.min(1, pcm[i]));
      v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    }
    return new Blob([buf], { type: "audio/wav" });
  }

  window.LLVoiceConvert = blobToWav; // exposed for diagnostics

  window.LLVoice = function (opts) {
    const o = Object.assign({ silenceMs: 1800, maxSeconds: 30, getLang: () => "en-US",
      onText() {}, onInterim() {}, onState() {} }, opts);
    let state = "idle";
    let rec = null, stream = null, chunks = [], meterTimer = null, audioCtx = null, stopTimer = null;
    let recog = null;

    function set(s, msg) { state = s; o.onState(s, msg || ""); }

    // ------------------------------------------------ server (Gemini) mode
    async function startRecording() {
      if (!window.isSecureContext) return set("error", insecureMessage());
      if (!navigator.mediaDevices || !window.MediaRecorder) return set("error", "This browser can't record audio. Type instead.");
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      } catch (err) {
        return set("error", micErrorMessage(err));
      }
      chunks = [];
      rec = new MediaRecorder(stream);
      rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
      rec.onstop = finishRecording;
      rec.start(250);
      set("recording", "Listening… tap again when you're done");
      watchSilence();
      stopTimer = setTimeout(stopRecording, o.maxSeconds * 1000);
    }

    function watchSilence() {
      try {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        audioCtx = new Ctx();
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 1024;
        audioCtx.createMediaStreamSource(stream).connect(analyser);
        const data = new Float32Array(analyser.fftSize);
        let heard = false, quietSince = 0;
        meterTimer = setInterval(() => {
          analyser.getFloatTimeDomainData(data);
          let sum = 0;
          for (const x of data) sum += x * x;
          const rms = Math.sqrt(sum / data.length);
          if (o.onLevel) o.onLevel(Math.min(1, rms * 8));
          const now = performance.now();
          if (rms > 0.02) { heard = true; quietSince = 0; }
          else if (heard) {
            quietSince = quietSince || now;
            if (now - quietSince > o.silenceMs) stopRecording();
          }
        }, 100);
      } catch (_) { /* no auto-stop; the user can tap to stop */ }
    }

    function cleanup() {
      clearInterval(meterTimer); meterTimer = null;
      clearTimeout(stopTimer); stopTimer = null;
      if (audioCtx) { audioCtx.close().catch(() => {}); audioCtx = null; }
      if (stream) { stream.getTracks().forEach((t) => t.stop()); stream = null; }
    }

    function stopRecording() {
      if (rec && rec.state !== "inactive") rec.stop();
    }

    async function finishRecording() {
      cleanup();
      const blob = new Blob(chunks, { type: (rec && rec.mimeType) || "audio/webm" });
      rec = null;
      if (blob.size < 1500) return set("error", "Didn't catch anything. Tap the mic and speak a bit closer.");
      set("transcribing", "Transcribing…");
      try {
        let body, type;
        try { body = await blobToWav(blob); type = "audio/wav"; }
        catch (_) { body = blob; type = blob.type.split(";")[0] || "audio/webm"; }
        const res = await fetch("/api/transcribe", { method: "POST", headers: { "Content-Type": type }, body });
        if (res.status === 503) { serverMode = false; return set("error", "Voice transcription is offline. Tap the mic again to use the browser's speech recognition."); }
        if (!res.ok) throw new Error(await res.text());
        const { text } = await res.json();
        if (!text) return set("error", "Didn't catch any words. Try again, a little closer to the mic.");
        o.onText(text);
        set("idle");
      } catch (err) {
        console.error(err);
        set("error", "Couldn't transcribe that. Check the connection and try again, or type.");
      }
    }

    // ------------------------------------------------ browser speech fallback
    function startBrowserSpeech() {
      const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!SR) return set("error", "Voice isn't available in this browser. Use Chrome or Edge, or type.");
      if (!window.isSecureContext) return set("error", insecureMessage());
      recog = new SR();
      recog.lang = o.getLang();
      recog.interimResults = true;
      recog.continuous = false;
      let finalText = "", gotError = false;
      recog.onresult = (e) => {
        let t = "";
        for (const r of e.results) { t += r[0].transcript; if (r.isFinal) finalText = t; }
        o.onInterim(t);
      };
      recog.onstart = () => set("recording", "Listening… tap again when you're done");
      recog.onerror = (e) => {
        gotError = true;
        const msg = {
          "not-allowed": "Microphone blocked. Click the lock icon in the address bar and allow the microphone.",
          "service-not-allowed": "Microphone blocked. Click the lock icon in the address bar and allow the microphone.",
          "network": "The browser's speech service is unreachable. Add a Gemini key for reliable voice, or type.",
          "no-speech": "Didn't hear anything. Tap the mic and try again.",
          "audio-capture": "No microphone found. Plug one in or type instead.",
        }[e.error] || "Voice input stopped. Try again or type.";
        set("error", msg);
      };
      recog.onend = () => {
        recog = null;
        if (finalText) o.onText(finalText.trim());
        if (!gotError) set("idle");
      };
      try { recog.start(); } catch (_) { set("error", "Couldn't start voice input. Try again."); }
    }

    return {
      get state() { return state; },
      async toggle() {
        if (state === "transcribing") return;
        if (state === "recording") {
          if (recog) recog.stop(); else stopRecording();
          return;
        }
        const server = await detectMode();
        if (server) startRecording(); else startBrowserSpeech();
      },
      async usesServer() { return detectMode(); },
    };
  };
})();

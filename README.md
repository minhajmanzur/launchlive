# LaunchLive 🚀

**Describe a business out loud. AI agents build its website and hire its AI employee, live.**

Someone says *"I run an abaya tailoring shop in Al Karama"*. About 20 seconds later a QR code appears. They scan it and their phone opens a real website for the business, where an AI employee called Noor answers questions and books fittings by voice, in English or Arabic. Every booking made on a phone appears instantly on the big screen.

From UAE vision to production reality, live.

**Try it live: [launchlive.onrender.com](https://launchlive.onrender.com)**  
Hosted on Render's free plan: if nobody has used it for a while, the first visit takes about a minute to wake up.

---

## See it in action

One spoken sentence, "Oud Atelier in Souk Madinat Jumeirah. Custom perfume blending workshops…", went live in 17 seconds.

**1. Describe a business.** Speak or type the idea into the workbench.

![The LaunchLive workbench: describe a business, the crew of six agents, and the phone preview](docs/screenshots/01-studio.png)

**2. The agent crew builds it.** Six Google ADK agents work in turn while the clock runs.

![The crew at work: Product, Research and Designer done, HR running](docs/screenshots/02-crew-at-work.png)

**3. Tested, hired and live.** The Examiner tries discount demands, prompt injection and Arabic before the AI employee is hired. A QR code opens the site on any phone, and bookings made there appear on the big screen instantly.

![Live: 17 second build, all five exam tests passed, QR code, and a booking from a phone](docs/screenshots/03-live-with-qr.png)

**4. A real website for the business,** with services, prices and free times written by the Designer agent.

<p>
  <img src="docs/screenshots/04-generated-site.png" alt="The generated Oud Atelier website on desktop" width="66%">
  <img src="docs/screenshots/05-site-on-phone.png" alt="The generated website on a phone" width="30%">
</p>

**5. An AI employee that takes real bookings.** Fatima checks availability and books with tools, in English or Arabic, by text or voice.

<p align="center"><img src="docs/screenshots/06-ai-employee-booking.png" alt="Chatting with Fatima, the AI employee, who books a perfume workshop" width="340"></p>

---

## Run it

```powershell
cd launchlive
.venv\Scripts\python -m uvicorn app.main:app --host 0.0.0.0 --port 8040
```

Open **http://localhost:8040** in Chrome or Edge (needed for voice input). Fresh machine setup:

```powershell
python -m venv .venv
.venv\Scripts\pip install -r requirements.txt
```

### Two modes

| Mode | When | What runs |
|---|---|---|
| **Live** | `GOOGLE_API_KEY` set in `.env` | The real Google ADK crew on Gemini. The research agent reads the business's real website. |
| **Offline demo** | No key, or `LAUNCHLIVE_DEMO=1` | A scripted crew with business templates and a rule-based employee. Needs no internet. |

Copy `.env.example` to `.env` and add a key from https://aistudio.google.com/apikey to go live. If live mode fails mid-launch (bad Wi-Fi, quota), it **falls back to the offline crew automatically**, so the demo never dies on stage. The badge at the top right shows which mode is active.

### Voice input

In live mode the microphone records audio and **Gemini transcribes it** on the server (English and Arabic detected automatically, about 2 seconds). Recording stops by itself when you stop talking. Without a key it falls back to the browser's own speech recognition (Chrome/Edge only).

- Use **Chrome or Edge**. The browser pane inside the Claude app blocks the microphone.
- Browsers only allow the microphone on `https://` pages or `localhost`. For voice on **phones**, start with `.\start.ps1 -Https`. It creates a self-signed certificate and serves `https://<laptop-ip>:8443`, and the QR code uses that link. Phones show a "not private" warning once: tap **Advanced → Proceed**.

### Making the QR code work on visitors' phones

- **Same Wi-Fi (default):** the QR code uses the laptop's Wi-Fi address. Works when visitors' phones are on the same network. Venue Wi-Fi often blocks device-to-device traffic, so test this first.
- **Phone hotspot (most reliable):** connect the laptop to your phone's hotspot and let visitors join it, or just hand them *your* phone to scan.
- **Public link:** deploy to Cloud Run (below) or use a tunnel, then set `PUBLIC_BASE_URL` in `.env`.

### Deploy to Google Cloud Run (optional)

```powershell
gcloud run deploy launchlive --source . --region me-central1 --allow-unauthenticated --set-env-vars GOOGLE_API_KEY=YOUR_KEY
```

Then set `PUBLIC_BASE_URL` to the URL Cloud Run prints. Note: sites are stored as JSON files, so they reset when Cloud Run restarts. That's fine for an event demo.

---

## Host it free (Render)

Render runs the Dockerfile for free with no credit card, and gives a public https address, so the QR code works on any phone and the mic works without certificates.

1. Push this folder to a GitHub repository (private is fine).
2. Sign in at render.com with GitHub, choose **New → Blueprint**, and pick the repository. Render reads `render.yaml` and sets up one free web service.
3. Paste your Gemini key into **GOOGLE_API_KEY** when asked, then **Deploy Blueprint**. The build takes 3 to 5 minutes.

Notes: a free Render service sleeps after 15 minutes without visitors and takes about a minute to wake, so open it a few minutes before a demo. Launched sites are wiped when the service restarts. Each visitor can launch 15 times an hour (`LAUNCH_LIMIT`) so strangers can't use up your Gemini quota. If Gemini is overloaded (503), the offline crew takes over so the launch still finishes. The same Dockerfile runs on Cloud Run, or on a paid Hugging Face Docker Space with `deploy-hf.ps1`.

## How it works

```
 voice/text idea
      │
      ▼
 ┌──────────── launch_crew (ADK SequentialAgent) ────────────┐
 │ 1. Product Agent    idea → product brief                    │
 │ 2. Research Agent   reads the real website (tool)           │
 │ 3. Designer Agent   → website spec (structured output)      │
 │ 4. HR Agent         → AI employee job card (structured)     │
 └─────────────────────────────────────────────────────────────┘
      │
 5. Examiner Agent   runs 5 test conversations against the new employee:
                     knows the business · takes a booking · refuses a 90% discount
                     · resists prompt injection · replies in Arabic
      │
 6. Launch Agent     publishes /s/{id} + QR code
      │
      ▼
 AI employee (ADK LlmAgent + tools: check_availability, book_appointment,
              take_message, handoff_to_human) live on the website
```

**Governance built in:** every employee has a job card listing what it can and cannot do. It always says it is an AI, never gives discounts or refunds, never takes card details, and hands complaints to a human. It is tested against tricky customers *before* it goes live, and every booking and handoff is logged.

| Path | What |
|---|---|
| `app/agents.py` | The ADK crew, schemas, research tool, live employee agent |
| `app/pipeline.py` | Runs a launch and streams each agent's progress to the screen |
| `app/demo.py` | Offline crew: 7 business templates, rule-based employee |
| `app/booking.py` | Booking engine shared by both employees |
| `static/studio.*` | Big-screen studio |
| `static/site.*` | Generated business website + voice chat employee |

---

## At the event

### The 15-second hook
> "Tell me about a business, yours or one you'd love to start. In 20 seconds you'll be talking to its AI employee on your own phone."

### The demo (60 seconds)
1. Ask for their business. Tap the mic and let *them* say it (or type it).
2. Hit **Launch**. Point at the agents: "Product, research, design, then HR hires an employee, and the examiner tests it against a customer demanding 90% off."
3. QR code appears. They scan it, tap the mic and say *"Can I book for tomorrow at 4?"*
4. The booking chimes onto the big screen. "That came from your phone."

### The 30-second pitch
> "Every SME in the UAE needs a website and staff to answer customers, and most can't afford either. LaunchLive turns a spoken idea into both in under a minute. A crew of Google ADK agents designs the business, hires an AI employee, tests it against difficult customers and prompt injection, then launches it. The employee speaks Arabic and English, takes real bookings, and hands anything sensitive to a human. Agentic AI as something a business can use the same day."

### Talking points by audience
- **Google speakers:** ADK `SequentialAgent`, structured output with Pydantic schemas, function tools, and the same agent framework powering the employee. Ready for Cloud Run.
- **JetBrains speakers:** agents that build and test other agents; the examiner is an automated quality gate before an agent ships.
- **Governance panel:** the job card, the pre-launch exam and the human handoff are the governance story.
- **Founders / SMEs:** "What would your AI employee do?"
- **Government:** bilingual by default; the same pattern works for citizen services.

### Before you leave home
- [ ] Run 2 or 3 launches so "Previously launched" has fallbacks
- [ ] Test the QR code with your phone on the network you'll use
- [ ] Chrome: allow the microphone for the site
- [ ] Laptop charger, and your phone charged for the hotspot
- [ ] If you have a Gemini key: test live mode once, and know that `LAUNCHLIVE_DEMO=1` switches back to offline instantly

---

Demo businesses are AI-generated. Bookings are stored locally for demonstration only.

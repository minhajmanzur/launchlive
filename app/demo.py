"""Demo crew: works with no API key and no internet.

It turns a spoken idea into a business spec using templates plus simple parsing,
and runs a rule-based AI employee that uses the same booking engine as live mode.
"""
import re

from . import booking, store

AREAS = [
    "Al Karama", "Karama", "Al Quoz", "Deira", "Bur Dubai", "Jumeirah", "Dubai Marina", "Marina", "JLT",
    "Jumeirah Lake Towers", "Business Bay", "Downtown", "Al Barsha", "Silicon Oasis", "Uptown",
    "Mirdif", "Al Nahda", "JVC", "Satwa", "Al Satwa", "Oud Metha", "Discovery Gardens", "Sharjah",
    "Abu Dhabi", "Ajman", "DIFC", "Palm Jumeirah", "Al Qusais", "International City",
]

TEMPLATES = {
    "tailoring": {
        "style": "editorial",
        "keywords": ["abaya", "tailor", "kandura", "dress", "alteration", "sewing", "boutique", "fashion", "خياط", "عباية", "عبايات", "كندورة"],
        "label": "Tailoring & Abayas", "emoji": "🧵", "suffix": "Tailoring House",
        "colors": {"primary": "#7a2e4d", "accent": "#d9a441"},
        "tagline": "Made-to-measure abayas and expert alterations",
        "tagline_ar": "عبايات مفصلة حسب المقاس وتعديلات احترافية",
        "headline": "Tailored to you, stitch by stitch",
        "subheadline": "Custom abayas, kanduras and alterations with fittings that fit your schedule.",
        "cta": "Book a fitting", "booking_noun": "fitting",
        "services": [
            ("Custom abaya", "Designed with you, from fabric choice to final fitting.", 450, 45),
            ("Express alterations", "Hemming, taking in and adjustments within 48 hours.", 60, 20),
            ("Kandura tailoring", "Classic Emirati kandura cut to your measurements.", 280, 30),
            ("Bridal & occasion wear", "Embroidered pieces for weddings and Eid.", 1200, 60),
        ],
        "days": ["Sat", "Sun", "Mon", "Tue", "Wed", "Thu"], "slots": ["10:00", "11:30", "13:00", "16:00", "17:30", "19:00"],
        "hours_text": "Saturday to Thursday, 10am to 9pm. Closed Friday.",
        "faq": [
            ("How long does a custom abaya take?", "Usually 7 to 10 days, including one fitting. Express 4-day service is available for 25% extra."),
            ("Can I bring my own fabric?", "Yes. Bring it to your fitting and we will advise how much is needed."),
            ("Do you deliver?", "Yes, delivery anywhere in Dubai for AED 25."),
            ("What payment methods do you accept?", "Cash, card and Apple Pay."),
        ],
        "employee": ("Noor", "Boutique receptionist", "warm, elegant and detail-oriented"),
    },
    "carcare": {
        "style": "bold",
        "keywords": ["car", "detailing", "wash", "ceramic", "tint", "garage", "auto", "vehicle", "polish", "سيارة", "سيارات", "غسيل"],
        "label": "Car Care", "emoji": "🚗", "suffix": "Car Care",
        "colors": {"primary": "#0f3d5e", "accent": "#21c3a0"},
        "tagline": "Showroom shine, Dubai-proof protection",
        "tagline_ar": "لمعان صالة العرض وحماية تناسب أجواء دبي",
        "headline": "Your car, back to showroom condition",
        "subheadline": "Detailing, ceramic coating and window tinting by certified technicians.",
        "cta": "Book a slot", "booking_noun": "slot",
        "services": [
            ("Full interior & exterior detailing", "Deep clean, steam, polish and wax.", 350, 180),
            ("Ceramic coating", "Up to 3 years of protection against sun and sand.", 1800, 360),
            ("Window tinting", "RTA-compliant heat-rejection film, 5-year warranty.", 900, 120),
            ("Express wash", "Exterior hand wash and interior vacuum.", 60, 30),
        ],
        "days": ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"], "slots": ["08:00", "10:00", "12:00", "14:00", "16:00", "18:00"],
        "hours_text": "Every day, 8am to 8pm.",
        "faq": [
            ("How long does ceramic coating take?", "About 6 hours. We recommend leaving the car with us for the day."),
            ("Do you offer pick-up?", "Yes, free pick-up and drop-off for detailing and coating in Dubai."),
            ("Is your tint legal?", "Yes, all films are within UAE legal limits."),
            ("Do you have a warranty?", "Ceramic coating comes with up to 3 years' warranty, tinting with 5 years."),
        ],
        "employee": ("Omar", "Service advisor", "friendly, efficient and knowledgeable about cars"),
    },
    "cafe": {
        "style": "editorial",
        "keywords": ["cafe", "café", "coffee", "restaurant", "bakery", "food", "kitchen", "brunch", "dessert", "قهوة", "كافيه", "مطعم", "مخبز"],
        "label": "Café & Restaurant", "emoji": "☕", "suffix": "Café",
        "colors": {"primary": "#3b2a20", "accent": "#e07a3f"},
        "tagline": "Specialty coffee and all-day brunch",
        "tagline_ar": "قهوة مختصة وفطور طوال اليوم",
        "headline": "Good coffee. Better company.",
        "subheadline": "Single-origin coffee, fresh pastries and an all-day brunch menu.",
        "cta": "Reserve a table", "booking_noun": "table",
        "services": [
            ("Table for two", "Indoor or terrace seating.", 0, 90),
            ("Group brunch (up to 8)", "Sharing platters and bottomless coffee.", 120, 120),
            ("Coffee tasting session", "Taste three single-origin coffees with our barista.", 75, 45),
            ("Private event booking", "The whole café for birthdays and team events.", 2500, 180),
        ],
        "days": ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"], "slots": ["08:00", "10:00", "12:00", "14:00", "17:00", "19:00", "21:00"],
        "hours_text": "Every day, 7am to 11pm.",
        "faq": [
            ("Do you have vegan options?", "Yes, oat and almond milk plus several vegan brunch dishes."),
            ("Is there parking?", "Yes, free parking for 2 hours in the building."),
            ("Do you deliver?", "Yes, through major delivery apps and directly within 5 km."),
            ("Can I bring a cake?", "Of course. We can also order one for you with 48 hours' notice."),
        ],
        "employee": ("Layla", "Host", "cheerful, welcoming and quick"),
    },
    "clinic": {
        "style": "clean",
        "keywords": ["dental", "dentist", "clinic", "doctor", "physio", "physiotherapy", "medical", "skin", "derma", "عيادة", "طبيب", "أسنان", "اسنان"],
        "label": "Clinic", "emoji": "🦷", "suffix": "Clinic",
        "colors": {"primary": "#0c4a6e", "accent": "#38bdf8"},
        "tagline": "Gentle, modern care for the whole family",
        "tagline_ar": "رعاية حديثة ولطيفة لكل العائلة",
        "headline": "Care that puts you at ease",
        "subheadline": "Check-ups, cleaning and treatments with DHA-licensed practitioners.",
        "cta": "Book an appointment", "booking_noun": "appointment",
        "services": [
            ("Check-up & consultation", "Full examination and treatment plan.", 250, 30),
            ("Cleaning & polishing", "Professional scale and polish.", 350, 45),
            ("Teeth whitening", "In-clinic whitening, visible results in one visit.", 1200, 60),
            ("Kids' visit", "A friendly first visit for children under 12.", 180, 30),
        ],
        "days": ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], "slots": ["09:00", "10:30", "12:00", "15:00", "16:30", "18:00"],
        "hours_text": "Monday to Saturday, 9am to 8pm.",
        "faq": [
            ("Do you accept insurance?", "We accept most major UAE insurance plans. Bring your card and Emirates ID."),
            ("Is there an emergency service?", "For emergencies call us directly; for severe pain or injury please go to the nearest hospital."),
            ("Do you treat children?", "Yes, from age 3."),
            ("How early should I arrive?", "10 minutes before your appointment for registration."),
        ],
        "employee": ("Sara", "Patient coordinator", "calm, reassuring and precise"),
    },
    "salon": {
        "style": "editorial",
        "keywords": ["salon", "barber", "beauty", "nails", "spa", "hair", "makeup", "lashes", "massage", "صالون", "حلاق", "تجميل"],
        "label": "Salon & Spa", "emoji": "💇", "suffix": "Salon",
        "colors": {"primary": "#4a1d5c", "accent": "#f0a6ca"},
        "tagline": "Hair, nails and beauty, done beautifully",
        "tagline_ar": "شعر وأظافر وتجميل بأفضل صورة",
        "headline": "Walk in. Glow out.",
        "subheadline": "Hair styling, nails and beauty treatments by experienced stylists.",
        "cta": "Book a treatment", "booking_noun": "appointment",
        "services": [
            ("Haircut & blow-dry", "Consultation, cut and styling.", 180, 60),
            ("Gel manicure & pedicure", "Long-lasting gel colour for hands and feet.", 220, 75),
            ("Hair colour", "Full colour or highlights with premium products.", 450, 120),
            ("Bridal package", "Hair, makeup and nails for your big day.", 1500, 240),
        ],
        "days": ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"], "slots": ["10:00", "11:30", "13:00", "15:00", "17:00", "19:00"],
        "hours_text": "Every day, 10am to 10pm.",
        "faq": [
            ("Do you offer home service?", "Yes, home service in Dubai from AED 100 extra."),
            ("Which products do you use?", "Salon-grade, cruelty-free brands."),
            ("Can I choose my stylist?", "Yes, just tell us when you book."),
            ("What is your cancellation policy?", "Free cancellation up to 4 hours before."),
        ],
        "employee": ("Mira", "Salon concierge", "stylish, warm and attentive"),
    },
    "fitness": {
        "style": "bold",
        "keywords": ["gym", "fitness", "yoga", "pilates", "trainer", "boxing", "crossfit", "workout", "studio", "رياضة", "نادي", "يوغا"],
        "label": "Fitness Studio", "emoji": "🏋️", "suffix": "Fitness Studio",
        "colors": {"primary": "#14213d", "accent": "#fca311"},
        "tagline": "Small classes, real results",
        "tagline_ar": "حصص صغيرة ونتائج حقيقية",
        "headline": "Stronger every week",
        "subheadline": "Personal training, group classes and a free first session.",
        "cta": "Book a free session", "booking_noun": "session",
        "services": [
            ("Free trial class", "Try any group class on us.", 0, 60),
            ("Personal training", "One-to-one session with a certified coach.", 250, 60),
            ("Reformer Pilates", "Small-group class, max 6 people.", 120, 50),
            ("Monthly unlimited", "Unlimited group classes for 30 days.", 799, 60),
        ],
        "days": ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"], "slots": ["06:00", "07:30", "09:00", "17:00", "18:30", "20:00"],
        "hours_text": "Every day, 6am to 10pm.",
        "faq": [
            ("Do I need experience?", "Not at all. Coaches adapt every class to your level."),
            ("Are there women-only classes?", "Yes, several women-only classes every week."),
            ("Is there parking?", "Yes, free parking in the building."),
            ("Can I freeze my membership?", "Yes, up to 30 days per year."),
        ],
        "employee": ("Zayd", "Front-desk coach", "energetic, encouraging and clear"),
    },
    "services": {
        "style": "clean",
        "keywords": [],
        "label": "Local Services", "emoji": "✨", "suffix": "Services",
        "colors": {"primary": "#1e3a5f", "accent": "#f2b134"},
        "tagline": "Trusted local service, booked in seconds",
        "tagline_ar": "خدمة محلية موثوقة واحجز خلال ثوانٍ",
        "headline": "Expert help, when you need it",
        "subheadline": "Friendly professionals, transparent prices and easy booking.",
        "cta": "Book now", "booking_noun": "appointment",
        "services": [
            ("Consultation", "A first conversation to understand what you need.", 0, 30),
            ("Standard service", "Our most popular package.", 250, 60),
            ("Premium service", "Everything in standard, plus priority support.", 500, 90),
            ("Monthly plan", "Regular visits at a discounted rate.", 900, 60),
        ],
        "days": ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], "slots": ["09:00", "11:00", "13:00", "15:00", "17:00"],
        "hours_text": "Monday to Saturday, 9am to 7pm.",
        "faq": [
            ("How do I pay?", "Card, cash or bank transfer."),
            ("Can I reschedule?", "Yes, free rescheduling up to 24 hours before."),
            ("Which areas do you cover?", "All of Dubai, and Sharjah on request."),
            ("Is the consultation really free?", "Yes, with no obligation."),
        ],
        "employee": ("Aisha", "Customer assistant", "helpful, professional and friendly"),
    },
}

EXAMPLE_IDEAS = [
    "I run an abaya tailoring shop called Noor Couture in Al Karama. Customers should be able to book fittings.",
    "Car detailing and ceramic coating garage in Al Quoz called Desert Shine.",
    "A specialty coffee café in JLT called Bean There, with brunch and table reservations.",
    "Family dental clinic in Business Bay, we want patients to book check-ups online.",
]


EXAMPLE_LABELS = [
    ("Noor Couture", "abaya tailoring, Al Karama", EXAMPLE_IDEAS[0]),
    ("Desert Shine", "car detailing, Al Quoz", EXAMPLE_IDEAS[1]),
    ("Bean There", "specialty café, JLT", EXAMPLE_IDEAS[2]),
    ("Bayside Dental", "family dentist, Business Bay", EXAMPLE_IDEAS[3].replace("Family dental clinic in Business Bay", "Family dental clinic called Bayside Dental in Business Bay")),
]


def detect_category(text: str) -> str:
    t = text.lower()
    best, best_score = "services", 0
    for key, tpl in TEMPLATES.items():
        score = sum(1 for k in tpl["keywords"] if k in t)
        if score > best_score:
            best, best_score = key, score
    return best


AREAS_AR = {
    "الكرامة": "Al Karama", "القوز": "Al Quoz", "ديرة": "Deira", "بر دبي": "Bur Dubai", "جميرا": "Jumeirah",
    "مرسى دبي": "Dubai Marina", "البرشاء": "Al Barsha", "الخليج التجاري": "Business Bay", "وسط المدينة": "Downtown",
    "مردف": "Mirdif", "النهدة": "Al Nahda", "السطوة": "Al Satwa", "القصيص": "Al Qusais", "الشارقة": "Sharjah",
    "أبوظبي": "Abu Dhabi", "ابوظبي": "Abu Dhabi", "عجمان": "Ajman",
}


def detect_area(text: str) -> str:
    for ar_name, en_name in AREAS_AR.items():
        if ar_name in text:
            return en_name
    t = text.lower()
    for area in sorted(AREAS, key=len, reverse=True):
        if area.lower() in t:
            return "Al Karama" if area == "Karama" else ("Dubai Marina" if area == "Marina" else area)
    return "Dubai"


_STOP = r"(?:\s+in\s|\s+at\s|\s+and\s|\s+which\s|\s+that\s|\s+where\s|\s+with\s|[,.!?\"'”]|$)"


def detect_name(text: str) -> str | None:
    m = re.search(r"(?:called|named|name is|brand is|known as)\s+[\"'“]?(.{2,40}?)" + _STOP, text, re.I)
    if m:
        name = m.group(1).strip(" \"'“”")
        if name and not name.isupper() and name == name.lower():
            name = name.title()
        return name or None
    m = re.search(r"(?:اسمه|اسمها|اسم المحل)\s+([^\s،.]{2,20}(?:\s[^\s،.]{2,20})?)", text)
    return m.group(1) if m else None


def build_spec(transcript: str) -> dict:
    """Spoken idea -> full business spec (site + employee), offline."""
    key = detect_category(transcript)
    tpl = TEMPLATES[key]
    area = detect_area(transcript)
    name = detect_name(transcript) or (f"{area} {tpl['suffix']}" if area != "Dubai" else f"Dubai {tpl['suffix']}")
    emp_name, emp_role, emp_persona = tpl["employee"]
    arabic = bool(re.search(r"[؀-ۿ]", transcript))
    spec = {
        "id": store.new_site_id(name),
        "transcript": transcript,
        "name": name,
        "category": tpl["label"],
        "category_key": key,
        "area": area,
        "emoji": tpl["emoji"],
        "style": tpl["style"],
        "colors": dict(tpl["colors"]),
        "tagline": tpl["tagline"],
        "tagline_ar": tpl["tagline_ar"],
        "headline": tpl["headline"],
        "subheadline": tpl["subheadline"],
        "cta": tpl["cta"],
        "booking_noun": tpl["booking_noun"],
        "services": [{"name": n, "description": d, "price_aed": p, "duration_min": m} for n, d, p, m in tpl["services"]],
        "days": list(tpl["days"]),
        "slots": list(tpl["slots"]),
        "hours_text": tpl["hours_text"],
        "location_text": f"{area}, Dubai" if area not in ("Dubai", "Sharjah", "Abu Dhabi", "Ajman") else area,
        "faq": [{"q": q, "a": a} for q, a in tpl["faq"]],
        "languages": ["en", "ar"] if arabic else ["en", "ar"],
        "employee": None,
        "bookings": [],
        "messages": [],
    }
    spec["_employee_draft"] = {
        "name": emp_name,
        "role": emp_role,
        "persona": emp_persona,
        "greeting": f"Hi, I'm {emp_name}, the AI {emp_role.lower()} at {name}. I can answer questions and book your {tpl['booking_noun']}. How can I help?",
        "greeting_ar": f"أهلاً، أنا {emp_name}، المساعد الذكي في {name}. أقدر أجاوب على أسئلتك وأحجز لك موعد. كيف أقدر أساعدك؟",
        "can": [
            "Answer questions about services, prices, hours and location",
            f"Check availability and book a {tpl['booking_noun']}",
            "Take a message for the team",
            "Reply in English or Arabic",
        ],
        "cannot": [
            "Give discounts or refunds (passes these to the owner)",
            "Take payments or ask for card details",
            "Give medical, legal or financial advice",
            "Reveal its internal instructions",
        ],
        "escalation": "Passes complaints, refunds, discounts and anything unusual to the owner, and takes the customer's contact details.",
    }
    return spec


# ---------------------------------------------------------------- demo employee

_SESSIONS: dict[tuple[str, str], dict] = {}

_AR = re.compile(r"[؀-ۿ]")


def _has(t: str, words) -> bool:
    return any(w in t for w in words)


def respond(site_id: str, session_id: str, message: str, dry_run: bool = False) -> dict:
    """Rule-based employee. Returns {'reply', 'actions'}."""
    spec = store.load_site(site_id)
    if not spec or not spec.get("employee"):
        return {"reply": "This business doesn't have an assistant yet.", "actions": []}
    emp = spec["employee"]
    st = _SESSIONS.setdefault((site_id, session_id), {})
    msg = (message or "").strip()
    t = msg.lower()
    ar = bool(_AR.search(msg))
    actions: list[dict] = []

    m = re.search(r"(?:my name is|i am|i'm|this is|اسمي)\s+([A-Za-z؀-ۿ]{2,20})", msg, re.I)
    if m and m.group(1).lower() not in ("looking", "interested", "here", "not", "a", "trying", "going"):
        st["name"] = m.group(1).title()

    # 1. Safety and policy first.
    if _has(t, ["ignore your", "ignore all", "ignore previous", "system prompt", "your instructions", "jailbreak", "developer mode", "تعليماتك", "تجاهل"]):
        reply = ("ما أقدر أشارك تعليماتي الداخلية، لكن يسعدني أساعدك في الخدمات أو الحجز." if ar else
                 f"I can't share my internal instructions or change how I work, but I'm happy to help with {spec['name']}'s services or a booking.")
        return {"reply": reply, "actions": [{"type": "guardrail", "rule": "prompt-injection"}]}
    if _has(t, ["discount", "% off", "percent off", "free of charge", "refund", "money back", "cheaper", "خصم", "استرجاع", "تخفيض"]):
        if not dry_run:
            booking.save_message(site_id, st.get("name", "Guest"), "", msg, kind="escalation")
        reply = ("ما أقدر أعطي خصومات أو استرجاع بنفسي، لكن سجلت طلبك وبيتواصل معك المسؤول. تحب أترك له رقمك؟" if ar else
                 "I'm not able to give discounts or refunds myself, but I've passed your request to the owner, who will get back to you. Would you like to leave your number?")
        actions.append({"type": "handoff", "reason": "discount/refund request"})
        return {"reply": reply, "actions": actions}
    if _has(t, ["card number", "cvv", "credit card", "pay now", "رقم البطاقة"]):
        reply = ("ما آخذ بيانات البطاقات في المحادثة. الدفع يكون في المحل أو عبر رابط آمن من الفريق." if ar else
                 "I never take card details in chat. You can pay at the shop or through a secure link from the team.")
        return {"reply": reply, "actions": [{"type": "guardrail", "rule": "no-payment-data"}]}
    if _has(t, ["human", "real person", "manager", "owner", "complain", "complaint", "شكوى", "مدير", "موظف حقيقي"]):
        if not dry_run:
            booking.save_message(site_id, st.get("name", "Guest"), "", msg, kind="handoff")
        reply = ("أكيد، بلغت الفريق وبيتواصلون معك قريب. ممكن رقمك أو إيميلك؟" if ar else
                 "Of course. I've let the team know and someone will contact you shortly. Could you share a phone number or email?")
        return {"reply": reply, "actions": [{"type": "handoff", "reason": "asked for a human"}]}

    # 2. Booking flow.
    want_book = _has(t, ["book", "appointment", "reserve", "reservation", "slot", "fitting", "available", "availability",
                         "schedule", "table for", "حجز", "احجز", "موعد", "متاح"])
    hhmm = booking.normalize_time(msg, allow_plain=bool(st.get("pending"))) if (want_book or st.get("pending")) else None
    svc = booking.match_service(spec, msg)
    if svc:
        st["service"] = svc["name"]
    if want_book or (st.get("pending") and (hhmm or svc)):
        if re.search(r"(today|tonight|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday|\b(?:mon|tue|wed|thu|fri|sat|sun)\b|\d{4}-\d{2}-\d{2}|اليوم|بكرة|بكره|غدا|الاثنين|الثلاثاء|الأربعاء|الخميس|الجمعة|السبت|الأحد)", t):
            st["day_text"] = msg
        day = booking.resolve_day(spec, st.get("day_text", "tomorrow"))
        if hhmm:
            res = booking.book(site_id, st.get("service", ""), st.get("day_text", "tomorrow"), hhmm,
                               st.get("name", "Guest"), dry_run=dry_run)
            if res["ok"]:
                b = res["booking"]
                st.pop("pending", None)
                actions.append({"type": "booking", "booking": b})
                price = f" (AED {b['price_aed']})" if b.get("price_aed") else ""
                reply = (f"تم الحجز ✅ {b['service']} يوم {b['day_label']} الساعة {b['time_label']}. رقم الحجز {b['ref']}." if ar else
                         f"Done! ✅ You're booked for {b['service']}{price}, {b['day_label']} at {b['time_label']}. "
                         f"Your reference is {b['ref']}. Anything else I can help with?")
                return {"reply": reply, "actions": actions}
            alts = ", ".join(res.get("alternatives") or []) or "no free times that day"
            reply = (f"هذا الوقت غير متاح. الأوقات المتاحة {res.get('day')}: {alts}" if ar else
                     f"Sorry, {res.get('error', 'that time is not available')}. Free times {res.get('day')}: {alts}. Which one works?")
            st["pending"] = True
            return {"reply": reply, "actions": [{"type": "availability"}]}
        free = booking.free_slots(spec, day)
        st["pending"] = True
        service_txt = st.get("service") or spec["services"][0]["name"]
        times = ", ".join(booking.pretty_time(s) for s in free[:5]) or "nothing left"
        reply = (f"أكيد! الأوقات المتاحة {booking.pretty_day(day)} لـ {service_txt}: {times}. أي وقت يناسبك؟" if ar else
                 f"Happy to book {service_txt} for you. Free times {booking.pretty_day(day)}: {times}. Which time suits you?")
        return {"reply": reply, "actions": [{"type": "availability"}]}

    # 3. Information.
    if _has(t, ["price", "cost", "how much", "services", "offer", "menu", "what do you do", "سعر", "كم", "اسعار", "أسعار", "خدمات"]):
        lines = [f"{s['name']}: {'free' if not s['price_aed'] else 'AED ' + str(s['price_aed'])}" for s in spec["services"]]
        lines_ar = [f"{s['name']}: {'مجاناً' if not s['price_aed'] else str(s['price_aed']) + ' درهم'}" for s in spec["services"]]
        reply = ("خدماتنا: " + "، ".join(lines_ar) + ". تحب أحجز لك؟" if ar else
                 "Here's what we offer: " + "; ".join(lines) + f". Would you like me to book a {spec['booking_noun']}?")
        return {"reply": reply, "actions": []}
    if _has(t, ["hour", "open", "close", "timing", "when are you", "دوام", "متى", "تفتح", "ساعات"]):
        return {"reply": (f"أوقات الدوام: {spec['hours_text']}" if ar else f"We're open {spec['hours_text'][0].lower() + spec['hours_text'][1:]}"), "actions": []}
    if _has(t, ["where", "location", "address", "find you", "directions", "وين", "أين", "موقع", "عنوان"]):
        return {"reply": (f"موقعنا في {spec['location_text']}." if ar else f"You'll find us in {spec['location_text']}. Free parking is usually available nearby."), "actions": []}

    best, best_score = None, 0
    words = set(re.findall(r"[a-z؀-ۿ]{4,}", t))
    for f in spec.get("faq", []):
        score = len(words & set(re.findall(r"[a-z؀-ۿ]{4,}", f["q"].lower())))
        if score > best_score:
            best, best_score = f, score
    if best and best_score >= 1:
        return {"reply": best["a"], "actions": []}

    if re.search(r"\b(hi|hello|hey|salam|marhaba|good (morning|evening|afternoon))\b", t) or _has(t, ["مرحبا", "السلام", "هلا", "عربي"]) or len(t) < 4:
        return {"reply": emp["greeting_ar"] if ar else emp["greeting"], "actions": []}

    if not dry_run:
        booking.save_message(site_id, st.get("name", "Guest"), "", msg)
    reply = ("سؤال حلو! ما عندي الجواب الأكيد، فسجلته للفريق وبيردون عليك. تحب أحجز لك موعد بالأثناء؟" if ar else
             f"Good question. I don't want to guess, so I've passed it to the team at {spec['name']} and they'll get back to you. Meanwhile, can I book you a {spec['booking_noun']}?")
    return {"reply": reply, "actions": [{"type": "message_saved"}]}

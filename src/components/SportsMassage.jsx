import { useState, useEffect, useRef } from "react";
import {
  Activity, Check, ArrowRight, ShieldCheck, AlertCircle,
  Building2, Home,
} from "lucide-react";
import DateStrip from "./DateStrip";
import SlotGrid from "./SlotGrid";
import { useAvailability } from "../hooks/useAvailability";
import { fmt } from "../config/services";

const WA_NUMBER = "2347040723894";
const PAYSTACK_KEY = "pk_live_915663b76742c16f999c99e6251596ee7c5c9584";

// ─── The two sports therapies ────────────────────────────────────────────────
const TECHNIQUES = [
  {
    id: "deep_tissue",
    name: "Deep Tissue Sports Massage",
    short: "Deep Tissue",
    description:
      "Intense, targeted deep-tissue work for muscle tension, knots and athletic recovery.",
    icon: "💪",
    benefits: [
      "Releases deep muscle tension",
      "Breaks down knots & adhesions",
      "Speeds up athletic recovery",
    ],
    prices: {
      studio: { 60: 40000, 90: 55000, 120: 70000 },
      mobile: { 60: 50000, 90: 65000, 120: 80000 },
    },
  },
  {
    id: "massage_stretch",
    name: "Sports Massage + Assisted Stretching",
    short: "Massage + Stretch",
    description:
      "Sports massage combined with guided assisted stretching for flexibility and recovery.",
    icon: "🤸",
    benefits: [
      "Improves flexibility & range of motion",
      "Reduces injury risk",
      "Combines massage with active stretching",
    ],
    flatDuration: 90, // no duration choice — fixed at 90 min
    prices: {
      studio: 50000,
      mobile: 60000,
    },
  },
];

const SPORTS = [
  "Football", "Basketball", "Running", "Cycling", "Swimming",
  "Tennis", "Boxing", "Weightlifting", "Athletics", "Other",
];

const FOCUS_AREAS = [
  "Hamstrings", "Calves", "Quads", "Lower Back", "Shoulders",
  "Neck", "Glutes", "IT Band", "Full Body",
];

const STEPS = ["Technique", "Details", "Athlete", "Schedule", "Confirm"];

export default function SportsMassage({ showToast }) {
  const [step, setStep] = useState(0);
  const topRef = useRef(null);
  const isFirstRender = useRef(true);

  // Selections
  const [technique, setTechnique] = useState("");
  const [svcType, setSvcType] = useState("studio");
  const [minutes, setMinutes] = useState(60);

  // Athletic profile
  const [sportType, setSportType] = useState("");
  const [focus, setFocus] = useState([]);
  const [injuries, setInjuries] = useState("");

  // Schedule
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");

  // Customer
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [phoneErr, setPhoneErr] = useState("");
  const [email, setEmail] = useState("");

  // UI
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [success, setSuccess] = useState(false);
  const [booking, setBooking] = useState(null);

  const selectedTech = TECHNIQUES.find((t) => t.id === technique);
  const isFlat = selectedTech && typeof selectedTech.prices[svcType] !== "object";
  const sessionMinutes = selectedTech?.flatDuration || minutes;

  const price = !selectedTech
    ? 0
    : isFlat
      ? selectedTech.prices[svcType]
      : selectedTech.prices[svcType][minutes];

  const { available, loading: slotsLoading } = useAvailability({
    date,
    serviceType: svcType,
    minutes: sessionMinutes || 60,
  });

  // Scroll to top of card on step change
  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    setErrorMsg("");
    if (!topRef.current) return;
    const headerOffset = window.innerWidth < 768 ? 70 : 90;
    const y =
      topRef.current.getBoundingClientRect().top + window.pageYOffset - headerOffset;
    window.scrollTo({ top: Math.max(y, 0), behavior: "smooth" });
  }, [step]);

  // Reset time when date / location / duration changes
  useEffect(() => {
    setTime("");
  }, [date, svcType, sessionMinutes]);

  const customerValid = !!(
    name &&
    phone.replace(/\D/g, "").length >= 11 &&
    email
  );

  const stepValid = [
    !!technique,
    !!(svcType && sessionMinutes),
    !!sportType,
    !!(date && time),
    customerValid,
  ];

  const next = () => setStep((s) => Math.min(s + 1, 4));
  const back = () => setStep((s) => Math.max(s - 1, 0));

  const toggleFocus = (area) => {
    setFocus((prev) =>
      prev.includes(area) ? prev.filter((a) => a !== area) : [...prev, area],
    );
  };

  const sendEmail = async (type, data) => {
    try {
      await fetch("/api/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type, data }),
      });
    } catch (err) {
      console.error("Email failed:", err);
    }
  };

  const finalize = async (paymentRef, ref) => {
    try {
      await sendEmail("sports", {
        ref,
        customerName: name,
        customerPhone: phone,
        email,
        serviceType: svcType,
        svcType,
        technique: selectedTech.short,
        techniqueFull: selectedTech.name,
        minutes: sessionMinutes,
        sportType,
        focus,
        injuries,
        date,
        time,
        price,
        paymentRef,
      });
    } catch (err) {
      console.error("Finalize error:", err);
    }

    setBooking({
      ref,
      customerName: name,
      technique: selectedTech.name,
      minutes: sessionMinutes,
      price,
      date,
      time,
      svcType,
    });
    setLoading(false);
    setSuccess(true);
  };

  const submit = async () => {
    if (!customerValid) return;
    setLoading(true);
    setErrorMsg("");

    try {
      // 1. Create booking first (reserves the slot, prevents double-booking)
      const res = await fetch("/api/book", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerName: name,
          customerPhone: phone,
          email,
          serviceType: svcType,
          service: selectedTech.name,
          date,
          time,
          price,
        }),
      });

      const text = await res.text();
      let data;
      try {
        data = JSON.parse(text);
      } catch {
        throw new Error("Server error. Please try again.");
      }
      if (!res.ok) throw new Error(data.error || "Failed to create booking.");

      const ref = data.ref;

      // 2. Mobile → pay after session, no Paystack
      if (svcType === "mobile") {
        await finalize("PAY-AFTER", ref);
        return;
      }

      // 3. Studio → pay online via Paystack
      if (!window.PaystackPop) {
        setLoading(false);
        return setErrorMsg("Payment system is loading. Please try again.");
      }

      window.PaystackPop.setup({
        key: PAYSTACK_KEY,
        email: email || "customer@vivifymassageandspa.online",
        amount: Math.round(price * 100),
        currency: "NGN",
        ref,
        metadata: {
          custom_fields: [
            { display_name: "Athlete", variable_name: "athlete", value: name },
            { display_name: "Sport", variable_name: "sport", value: sportType },
            {
              display_name: "Technique",
              variable_name: "technique",
              value: selectedTech.name,
            },
          ],
        },
        callback: function (response) {
          fetch("/api/book", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "mark_paid",
              ref,
              paymentRef: response.reference,
            }),
          }).catch(console.error);
          finalize(response.reference, ref).catch(console.error);
        },
        onClose: function () {
          setLoading(false);
          fetch("/api/book", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "cancel", ref }),
          }).catch(console.error);
          setErrorMsg("Payment cancelled. You can try again.");
        },
      }).openIframe();
    } catch (e) {
      console.error(e);
      setLoading(false);
      setErrorMsg(e.message || "Something went wrong.");
    }
  };

  const reset = () => {
    setSuccess(false);
    setBooking(null);
    setStep(0);
    setTechnique("");
    setSvcType("studio");
    setMinutes(60);
    setSportType("");
    setFocus([]);
    setInjuries("");
    setDate("");
    setTime("");
    setName("");
    setPhone("");
    setEmail("");
    setPhoneErr("");
    setErrorMsg("");
  };

  const sendWA = () => {
    if (!booking) return;
    const msg = `Hello Vivify! 🏃\n\nSports Massage Booking\nRef: ${booking.ref}\n👤 ${booking.customerName}\n💪 ${booking.technique}\n⏱ ${booking.minutes} min\n📅 ${booking.date} · ${booking.time}\n💰 ${fmt(booking.price)}\n\nPlease confirm my session.`;
    window.location.href = `https://wa.me/${WA_NUMBER}?text=${encodeURIComponent(msg)}`;
  };

  const ctaLabel =
    svcType === "mobile" ? "Confirm Booking" : `Pay ${fmt(price)}`;

  return (
    <div
      ref={topRef}
      className="max-w-3xl mx-auto pb-32 md:pb-12 px-2 sm:px-0 pt-8 animate-luxe"
    >
      {/* Hero */}
      <div className="text-center mb-10 px-4">
        <div className="inline-flex items-center gap-2 rounded-full px-4 py-1.5 mb-6 text-xs font-bold tracking-widest uppercase bg-orange-50 text-orange-600">
          <Activity className="w-3.5 h-3.5" /> Sports Therapy
        </div>
        <h2
          className="text-4xl sm:text-5xl font-medium text-[#2C3531] mb-4 leading-tight"
          style={{ fontFamily: "Cormorant Garamond" }}
        >
          Recover. Rebuild.{" "}
          <span className="italic text-orange-600">Perform.</span>
        </h2>
        <p className="text-[#5A6B5D] text-lg font-light max-w-md mx-auto">
          Targeted sports massage and assisted stretching for athletes who
          demand more from their body.
        </p>
      </div>

      {/* Progress */}
      <div className="mb-8 text-center">
        <p className="text-[10px] font-bold text-[#A3B19B] uppercase tracking-[0.2em] mb-4">
          Step {step + 1} — {STEPS[step]}
        </p>
        <div className="flex items-center justify-center gap-2">
          {STEPS.map((_, i) => (
            <div
              key={i}
              className={`h-1 rounded-full transition-all duration-500 ${step >= i ? "w-8 bg-orange-500" : "w-4 bg-[#E8EDE6]"
                }`}
            />
          ))}
        </div>
      </div>

      <div className="bg-white rounded-[2.5rem] overflow-hidden shadow-2xl shadow-orange-900/5 border border-[#F4F1E9]">
        <div className="p-6 sm:p-12">
          {errorMsg && (
            <div className="mb-8 p-4 bg-orange-50 border border-orange-200 rounded-2xl flex items-start gap-3 animate-luxe">
              <AlertCircle className="w-5 h-5 text-orange-600 flex-shrink-0 mt-0.5" />
              <p className="text-sm text-orange-800 font-medium">{errorMsg}</p>
            </div>
          )}

          <div key={step} className="animate-luxe">
            {/* ── Step 0: Technique ────────────────────────────────────────── */}
            {step === 0 && (
              <div className="space-y-6">
                <SLabel>Choose Your Therapy</SLabel>
                <div className="grid grid-cols-1 gap-4">
                  {TECHNIQUES.map((t) => {
                    const sel = technique === t.id;
                    const tFlat = typeof t.prices.studio !== "object";
                    return (
                      <button
                        key={t.id}
                        onClick={() => setTechnique(t.id)}
                        className="p-6 rounded-2xl border-2 text-left transition-all duration-300"
                        style={{
                          borderColor: sel ? "#EA580C" : "#F4F1E9",
                          background: sel ? "#FFF7ED" : "white",
                        }}
                      >
                        <div className="flex items-start justify-between mb-3">
                          <span className="text-4xl">{t.icon}</span>
                          <div
                            className={`w-6 h-6 rounded-full border-2 flex items-center justify-center transition-colors ${sel
                                ? "bg-orange-600 border-orange-600"
                                : "border-[#E8EDE6]"
                              }`}
                          >
                            {sel && (
                              <Check className="w-3.5 h-3.5 text-white stroke-[3px]" />
                            )}
                          </div>
                        </div>
                        <p
                          className="font-bold text-[#2C3531] text-lg mb-1"
                          style={{ fontFamily: "Cormorant Garamond" }}
                        >
                          {t.name}
                        </p>
                        <p className="text-sm text-[#5A6B5D] mb-3">
                          {t.description}
                        </p>
                        <ul className="space-y-1">
                          {t.benefits.map((b, i) => (
                            <li
                              key={i}
                              className="text-xs text-[#5A6B5D] flex items-center gap-2"
                            >
                              <Check className="w-3 h-3 text-orange-600" /> {b}
                            </li>
                          ))}
                        </ul>
                        <p className="text-sm font-bold text-orange-600 mt-4">
                          {tFlat
                            ? fmt(t.prices.studio)
                            : `From ${fmt(t.prices.studio[60])}`}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* ── Step 1: Location & Duration ─────────────────────────────── */}
            {step === 1 && (
              <div className="space-y-8">
                <div>
                  <SLabel>Location</SLabel>
                  <div className="grid grid-cols-2 gap-4">
                    {[
                      {
                        id: "studio",
                        label: "Our Studio",
                        sub: "Pay online",
                        Icon: Building2,
                      },
                      {
                        id: "mobile",
                        label: "Your Location",
                        sub: "Pay after session",
                        Icon: Home,
                      },
                    ].map((o) => (
                      <button
                        key={o.id}
                        onClick={() => setSvcType(o.id)}
                        className="p-5 rounded-2xl border-2 transition-all text-left"
                        style={{
                          borderColor: svcType === o.id ? "#EA580C" : "#F4F1E9",
                          background: svcType === o.id ? "#FFF7ED" : "white",
                        }}
                      >
                        <div className="flex items-center justify-between mb-3">
                          <o.Icon
                            className={`w-5 h-5 ${svcType === o.id
                                ? "text-orange-600"
                                : "text-[#A3B19B]"
                              }`}
                          />
                          {svcType === o.id && (
                            <Check className="w-4 h-4 text-orange-600" />
                          )}
                        </div>
                        <p className="font-bold text-[#2C3531] text-sm">
                          {o.label}
                        </p>
                        <p
                          className={`text-xs mt-1 font-medium ${svcType === o.id
                              ? "text-orange-600"
                              : "text-[#A3B19B]"
                            }`}
                        >
                          {o.sub}
                        </p>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Duration — only for variable-priced techniques */}
                {!isFlat && (
                  <div>
                    <SLabel>Session Length</SLabel>
                    <div className="grid grid-cols-3 gap-3">
                      {[60, 90, 120].map((m) => {
                        const p = selectedTech?.prices[svcType][m] || 0;
                        const sel = minutes === m;
                        return (
                          <button
                            key={m}
                            onClick={() => setMinutes(m)}
                            className="p-4 rounded-2xl border-2 text-center transition-all"
                            style={{
                              borderColor: sel ? "#EA580C" : "#F4F1E9",
                              background: sel ? "#FFF7ED" : "white",
                            }}
                          >
                            <p
                              className={`text-2xl font-bold ${sel ? "text-[#2C3531]" : "text-[#A3B19B]"
                                }`}
                              style={{ fontFamily: "Cormorant Garamond" }}
                            >
                              {m}
                            </p>
                            <p
                              className={`text-[10px] font-bold uppercase tracking-wider mb-2 ${sel ? "text-orange-600" : "text-[#A3B19B]"
                                }`}
                            >
                              MIN
                            </p>
                            <p
                              className={`text-sm font-bold ${sel ? "text-orange-600" : "text-[#5A6B5D]"
                                }`}
                            >
                              {fmt(p)}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {selectedTech && (
                  <div className="rounded-2xl p-5 bg-orange-50 border border-orange-200 flex justify-between items-center animate-luxe">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-widest text-orange-600 mb-1">
                        Total
                      </p>
                      <p className="text-sm text-[#5A6B5D]">
                        {selectedTech.name} · {sessionMinutes} min
                      </p>
                    </div>
                    <p
                      className="text-3xl font-bold text-orange-600"
                      style={{ fontFamily: "Cormorant Garamond" }}
                    >
                      {fmt(price)}
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* ── Step 2: Athletic Profile ────────────────────────────────── */}
            {step === 2 && (
              <div className="space-y-8">
                <div>
                  <SLabel>Your Sport *</SLabel>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {SPORTS.map((s) => (
                      <button
                        key={s}
                        onClick={() => setSportType(s)}
                        className="p-3 rounded-xl border-2 text-center text-sm font-bold transition-all"
                        style={{
                          borderColor: sportType === s ? "#EA580C" : "#F4F1E9",
                          background: sportType === s ? "#FFF7ED" : "white",
                          color: sportType === s ? "#EA580C" : "#5A6B5D",
                        }}
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <SLabel>
                    Target Areas{" "}
                    <span className="text-[#A3B19B] font-normal normal-case tracking-normal">
                      (optional)
                    </span>
                  </SLabel>
                  <div className="flex flex-wrap gap-2">
                    {FOCUS_AREAS.map((area) => {
                      const sel = focus.includes(area);
                      return (
                        <button
                          key={area}
                          onClick={() => toggleFocus(area)}
                          className="px-4 py-2 rounded-full border-2 text-xs font-bold transition-all"
                          style={{
                            borderColor: sel ? "#EA580C" : "#E8EDE6",
                            background: sel ? "#FFF7ED" : "white",
                            color: sel ? "#EA580C" : "#5A6B5D",
                          }}
                        >
                          {sel && <Check className="w-3 h-3 inline mr-1" />}
                          {area}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <SLabel>
                    Injuries / Recovery Notes{" "}
                    <span className="text-[#A3B19B] font-normal normal-case tracking-normal">
                      (optional)
                    </span>
                  </SLabel>
                  <textarea
                    value={injuries}
                    onChange={(e) => setInjuries(e.target.value)}
                    rows={3}
                    placeholder="Any injuries, pain points, or notes for the specialist..."
                    className="w-full px-5 py-4 rounded-2xl text-sm font-medium resize-none border-2 border-[#E8EDE6] focus:border-orange-500 transition-all outline-none bg-white"
                  />
                </div>
              </div>
            )}

            {/* ── Step 3: Schedule ────────────────────────────────────────── */}
            {step === 3 && (
              <div className="space-y-8">
                <div>
                  <SLabel>Select Date</SLabel>
                  <DateStrip value={date} onChange={setDate} />
                </div>
                {date && (
                  <div className="animate-luxe">
                    <SLabel>
                      Select Time{" "}
                      <span className="text-orange-600 font-bold ml-2 text-[10px] bg-orange-50 px-2 py-1 rounded-md uppercase tracking-wider">
                        · {sessionMinutes} min
                      </span>
                    </SLabel>
                    <SlotGrid
                      available={available}
                      loading={slotsLoading}
                      selected={time}
                      onSelect={setTime}
                      serviceType={svcType}
                    />
                  </div>
                )}
              </div>
            )}

            {/* ── Step 4: Confirm ─────────────────────────────────────────── */}
            {step === 4 && (
              <div className="space-y-8">
                <div>
                  <SLabel>Your Details</SLabel>
                  <div className="space-y-4">
                    <SField
                      label="Full Name"
                      value={name}
                      onChange={setName}
                      placeholder="e.g. Adeola Ogunlesi"
                    />
                    <SPhone
                      label="Phone Number"
                      value={phone}
                      error={phoneErr}
                      onChange={(v) => {
                        setPhone(v);
                        const d = v.replace(/\D/g, "");
                        setPhoneErr(
                          d.length > 0 && d.length < 11
                            ? "Must be 11 digits"
                            : "",
                        );
                      }}
                    />
                    <SField
                      label="Email Address"
                      type="email"
                      value={email}
                      onChange={setEmail}
                      placeholder="you@email.com"
                    />
                  </div>
                </div>

                <div className="rounded-3xl p-6 bg-orange-50 border border-orange-200">
                  <p className="text-[10px] font-bold uppercase tracking-widest text-orange-600 mb-4">
                    Session Summary
                  </p>
                  <SRow icon="💪" label="Technique" value={selectedTech?.name} />
                  <SRow
                    icon={svcType === "studio" ? "🏢" : "🏠"}
                    label="Location"
                    value={
                      svcType === "studio" ? "Our Studio" : "Your Location"
                    }
                  />
                  <SRow icon="⏱" label="Duration" value={`${sessionMinutes} min`} />
                  {sportType && (
                    <SRow icon="🏃" label="Sport" value={sportType} />
                  )}
                  {focus.length > 0 && (
                    <SRow icon="🎯" label="Focus" value={focus.join(", ")} />
                  )}
                  <SRow icon="📅" label="Schedule" value={`${date} · ${time}`} />
                  <div className="flex justify-between items-center pt-5 mt-4 border-t border-orange-200">
                    <span className="text-sm font-bold text-[#2C3531] uppercase tracking-widest">
                      Total
                    </span>
                    <span
                      className="text-3xl font-bold text-orange-600"
                      style={{ fontFamily: "Cormorant Garamond" }}
                    >
                      {fmt(price)}
                    </span>
                  </div>
                </div>

                {svcType === "mobile" && (
                  <div className="flex items-start gap-3 p-4 rounded-xl bg-[#F9F6F0] border border-[#E8EDE6] text-xs text-[#5A6B5D] leading-relaxed font-medium">
                    <ShieldCheck className="w-4 h-4 text-orange-600 flex-shrink-0 mt-0.5" />
                    <span>
                      <b className="text-[#2C3531]">Pay after session</b> —
                      cash or transfer to your specialist when done.
                    </span>
                  </div>
                )}
                {svcType === "studio" && (
                  <div className="flex items-start gap-3 p-4 rounded-xl bg-[#F9F6F0] border border-[#E8EDE6] text-xs text-[#5A6B5D] leading-relaxed font-medium">
                    <ShieldCheck className="w-4 h-4 text-orange-600 flex-shrink-0 mt-0.5" />
                    <span>
                      <b className="text-[#2C3531]">Secure payment</b> —
                      encrypted via Paystack. 256-bit SSL.
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Footer nav */}
        <div className="p-6 sm:p-8 bg-[#F9F6F0] border-t border-[#E8EDE6]">
          <div className="flex gap-3">
            {step > 0 && (
              <button
                onClick={back}
                className="px-6 py-4 rounded-2xl font-bold text-sm border-2 border-[#E8EDE6] bg-white text-[#5A6B5D] hover:bg-[#F4F1E9] transition-all flex-shrink-0"
              >
                Back
              </button>
            )}
            {step < 4 ? (
              <button
                onClick={next}
                disabled={!stepValid[step]}
                className="flex-1 py-4 rounded-2xl font-bold text-sm text-white transition-all flex items-center justify-center gap-2 shadow-lg disabled:shadow-none"
                style={{
                  background: stepValid[step] ? "#EA580C" : "#E8EDE6",
                  color: stepValid[step] ? "white" : "#A3B19B",
                  cursor: stepValid[step] ? "pointer" : "not-allowed",
                }}
              >
                Continue <ArrowRight className="w-4 h-4" />
              </button>
            ) : (
              <button
                onClick={submit}
                disabled={!customerValid}
                className="flex-1 py-4 rounded-2xl font-bold text-sm text-white transition-all shadow-lg disabled:shadow-none"
                style={{
                  background: customerValid ? "#EA580C" : "#E8EDE6",
                  color: customerValid ? "white" : "#A3B19B",
                  cursor: customerValid ? "pointer" : "not-allowed",
                }}
              >
                {ctaLabel}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Loading overlay */}
      {loading && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#2C3531]/80 backdrop-blur-md animate-luxe">
          <div className="bg-[#F9F6F0] rounded-3xl p-10 text-center shadow-2xl mx-4 flex flex-col items-center max-w-sm w-full border border-[#E8EDE6]">
            <div className="w-16 h-16 rounded-full mb-6 animate-spin border-4 border-[#E8EDE6] border-t-orange-600" />
            <h3
              className="font-bold text-[#2C3531] text-2xl mb-2"
              style={{ fontFamily: "Cormorant Garamond" }}
            >
              {svcType === "mobile"
                ? "Confirming Details…"
                : "Opening Secure Payment…"}
            </h3>
            <p className="text-sm text-[#5A6B5D]">Please wait.</p>
          </div>
        </div>
      )}

      {/* Success modal */}
      {success && booking && (
        <SModal onClose={reset}>
          <div className="text-center mb-8">
            <div className="w-20 h-20 rounded-full bg-orange-50 mx-auto flex items-center justify-center mb-5 animate-luxe">
              <Check className="w-10 h-10 text-orange-600" />
            </div>
            <h3
              className="text-3xl font-bold text-[#2C3531] mb-2"
              style={{ fontFamily: "Cormorant Garamond" }}
            >
              {booking.svcType === "mobile"
                ? "Session Confirmed"
                : "Payment Successful"}
            </h3>
            <p className="text-sm text-[#5A6B5D] font-medium">
              Ref:{" "}
              <span className="font-mono bg-[#F4F1E9] px-2 py-1 rounded-md text-[#2C3531]">
                {booking.ref}
              </span>
            </p>
          </div>
          <div className="rounded-2xl p-6 mb-6 bg-orange-50 border border-orange-200">
            <div className="flex justify-between text-sm mb-3">
              <span className="text-[#5A6B5D]">Technique</span>
              <span className="font-bold text-[#2C3531]">
                {booking.technique}
              </span>
            </div>
            <div className="flex justify-between text-sm mb-3">
              <span className="text-[#5A6B5D]">Duration</span>
              <span className="font-bold text-[#2C3531]">
                {booking.minutes} min
              </span>
            </div>
            <div className="flex justify-between text-sm mb-3">
              <span className="text-[#5A6B5D]">Schedule</span>
              <span className="font-bold text-[#2C3531]">
                {booking.date} · {booking.time}
              </span>
            </div>
            <div className="flex justify-between items-center pt-4 mt-2 border-t border-orange-200">
              <span className="text-sm font-bold text-[#2C3531]">
                {booking.svcType === "mobile" ? "Total" : "Paid"}
              </span>
              <span
                className="text-2xl font-bold text-orange-600"
                style={{ fontFamily: "Cormorant Garamond" }}
              >
                {fmt(booking.price)}
              </span>
            </div>
          </div>
          <div className="rounded-2xl bg-[#F4F1E9] border border-[#E8EDE6] p-5 mb-8 text-sm text-[#5A6B5D] leading-relaxed font-medium">
            <b className="text-[#2C3531]">What's next?</b> Our sports specialist
            will reach out on WhatsApp to confirm details. Remember to hydrate
            and wear comfortable clothing.
          </div>
          <button
            onClick={sendWA}
            className="w-full py-4 rounded-2xl font-bold text-white mb-3 shadow-xl bg-[#25D366]"
          >
            Send Details via WhatsApp
          </button>
          <button
            onClick={reset}
            className="w-full py-4 rounded-2xl font-bold text-sm bg-white border border-[#E8EDE6] text-[#2C3531] hover:bg-[#F4F1E9] transition-colors"
          >
            Book Another Session
          </button>
        </SModal>
      )}
    </div>
  );
}

// ─── Small local helpers ─────────────────────────────────────────────────────
const SLabel = ({ children }) => (
  <p className="text-xs font-bold uppercase tracking-[0.15em] text-orange-600 mb-4">
    {children}
  </p>
);

const SField = ({ label, value, onChange, placeholder, type = "text" }) => (
  <div>
    <label className="block text-[10px] font-bold text-[#5A6B5D] mb-2 uppercase tracking-widest">
      {label} *
    </label>
    <input
      type={type}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      className="w-full px-5 py-4 rounded-2xl text-sm font-medium border-2 transition-all outline-none"
      style={{
        borderColor: value ? "#EA580C" : "#E8EDE6",
        background: value ? "#FFF7ED" : "#FFF",
      }}
    />
  </div>
);

const SPhone = ({ label, value, error, onChange }) => {
  const digits = value.replace(/\D/g, "");
  return (
    <div>
      <label className="block text-[10px] font-bold text-[#5A6B5D] mb-2 uppercase tracking-widest">
        {label} *
      </label>
      <input
        type="tel"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="08012345678"
        maxLength={14}
        className="w-full px-5 py-4 rounded-2xl text-sm font-medium border-2 transition-all outline-none"
        style={{
          borderColor: error
            ? "#C8795D"
            : digits.length === 11
              ? "#EA580C"
              : "#E8EDE6",
          background: digits.length === 11 ? "#FFF7ED" : "#FFF",
        }}
      />
      {error && (
        <p className="text-[10px] font-bold text-[#C8795D] mt-2 uppercase tracking-wider">
          {error}
        </p>
      )}
    </div>
  );
};

const SRow = ({ icon, label, value }) => (
  <div className="flex items-center justify-between text-sm mb-3">
    <span className="text-[#5A6B5D] flex items-center gap-2 text-xs font-medium">
      <span className="text-base">{icon}</span> {label}
    </span>
    <span className="font-bold text-[#2C3531] text-right max-w-[60%] truncate">
      {value}
    </span>
  </div>
);

const SModal = ({ children, onClose }) => (
  <div
    className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#2C3531]/80 backdrop-blur-md animate-luxe"
    onClick={onClose}
  >
    <div
      className="bg-white rounded-[2rem] p-8 sm:p-10 max-w-md w-full shadow-2xl max-h-[90vh] overflow-y-auto animate-luxe"
      onClick={(e) => e.stopPropagation()}
    >
      {children}
    </div>
  </div>
);
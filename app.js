/* ==========================================================================
   صفحة حجز مواعيد — كل المنطق هنا. من غير أي مكتبة خارجية.
   الجزء الأول (Core) حسابي بحت: ساعات العمل + مدة الخدمة + المحجوز = المواعيد
   المتاحة. الجزء التاني بيرسم الصفحة.
   ========================================================================== */
(function (root) {
  "use strict";

  /* ===================== 1) الحساب ===================== */

  var DAY_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
  var DAY_NAMES = ["الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
  var DAY_SHORT = ["أحد", "إثنين", "ثلاثاء", "أربعاء", "خميس", "جمعة", "سبت"];
  var MONTHS = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو",
                "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];

  function pad2(n) { return (n < 10 ? "0" : "") + n; }

  function dateKey(d) {
    return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
  }
  function parseKey(key) {
    var p = String(key).split("-");
    return new Date(+p[0], +p[1] - 1, +p[2]);
  }
  function startOfDay(d) {
    return new Date(d.getFullYear(), d.getMonth(), d.getDate());
  }
  function addDays(d, n) {
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  }
  function minutesOf(hhmm) {
    var p = String(hhmm || "0:0").split(":");
    return (+p[0] || 0) * 60 + (+p[1] || 0);
  }

  function fmtTime(mins) {
    var h = Math.floor(mins / 60), m = mins % 60;
    var suffix = h < 12 ? "ص" : "م";
    var h12 = h % 12;
    if (h12 === 0) h12 = 12;
    return h12 + ":" + pad2(m) + " " + suffix;
  }
  function fmtDateLong(key) {
    var d = parseKey(key);
    return DAY_NAMES[d.getDay()] + " " + d.getDate() + " " + MONTHS[d.getMonth()];
  }
  function fmtDuration(min) {
    var m = +min || 0;
    if (m < 60) return m + " دقيقة";
    var h = Math.floor(m / 60), rest = m % 60;
    return rest ? h + " ساعة و" + rest + " د" : h + " ساعة";
  }
  function fmtMoney(n, currency) {
    return Number(n).toLocaleString("en-US") + " " + (currency || "ج.م");
  }

  /* رقم مصري: نقبل 01xxxxxxxxx أو +201xxxxxxxxx أو 00201xxxxxxxxx */
  function normalizePhone(raw) {
    var v = String(raw == null ? "" : raw).replace(/[^\d+]/g, "").replace(/^\+/, "");
    if (v.indexOf("0020") === 0) v = v.slice(4);
    else if (v.indexOf("20") === 0 && v.length >= 12) v = v.slice(2);
    v = v.replace(/^0*/, "");
    return v ? "0" + v : "";
  }
  function validPhone(raw) {
    return /^01[0125]\d{8}$/.test(normalizePhone(raw));
  }
  function validName(raw) {
    var v = String(raw == null ? "" : raw).trim();
    return v.length >= 3 && /[^\d\s]/.test(v);
  }

  /* نحوّل جدول الحجز لشكل موحّد: التاريخ دايمًا YYYY-MM-DD */
  function normSchedule(raw, now) {
    var s = raw || {};
    var today = startOfDay(now || new Date());
    var booked = (s.booked || []).map(function (b) {
      var key = b && b.date ? String(b.date)
        : (b && typeof b.inDays === "number" ? dateKey(addDays(today, b.inDays)) : null);
      if (!key) return null;
      return {
        date: key,
        start: minutesOf(b.time),
        dur: +b.duration || 30,
        note: b.note || ""
      };
    }).filter(Boolean);

    return {
      step: Math.max(5, +s.slotStepMinutes || 30),
      lead: Math.max(0, +s.leadTimeMinutes || 0),
      windowDays: Math.max(1, +s.bookingWindowDays || 21),
      hours: s.workingHours || {},
      closedDates: (s.closedDates || []).map(String),
      closedWeekdays: (s.closedWeekdays || []).map(String),
      booked: booked
    };
  }

  /* فترات العمل في يوم معين (بعد شيل الإجازات) */
  function blocksFor(sch, key) {
    if (sch.closedDates.indexOf(key) !== -1) return [];
    var dayKey = DAY_KEYS[parseKey(key).getDay()];
    if (sch.closedWeekdays.indexOf(dayKey) !== -1) return [];
    var blocks = sch.hours[dayKey] || [];
    return blocks.map(function (b) {
      return { start: minutesOf(b[0]), end: minutesOf(b[1]) };
    }).filter(function (b) {
      return b.end > b.start;
    });
  }

  /* المواعيد المتاحة فعلًا لخدمة مدتها duration */
  function slotsFor(sch, key, duration, now) {
    var dur = Math.max(5, +duration || 30);
    var blocks = blocksFor(sch, key);
    if (!blocks.length) return [];

    var clock = now || new Date();
    var isToday = key === dateKey(clock);
    var earliest = isToday ? (clock.getHours() * 60 + clock.getMinutes() + sch.lead) : -1;
    var busy = sch.booked.filter(function (b) { return b.date === key; });
    var out = [];

    blocks.forEach(function (block) {
      for (var t = block.start; t + dur <= block.end; t += sch.step) {
        if (t < earliest) continue;
        var clash = busy.some(function (b) {
          return t < b.start + b.dur && b.start < t + dur;
        });
        if (clash) continue;
        out.push(t);
      }
    });

    out.sort(function (a, b) { return a - b; });
    return out;
  }

  function dayInfo(sch, key, duration, now) {
    var slots = slotsFor(sch, key, duration, now);
    return {
      key: key,
      date: parseKey(key),
      closed: blocksFor(sch, key).length === 0,
      slots: slots,
      count: slots.length
    };
  }

  /* أول N يوم من النهاردة، بحساب المواعيد لكل يوم */
  function buildDays(sch, duration, now) {
    var clock = now || new Date();
    var base = startOfDay(clock);
    var out = [];
    for (var i = 0; i < sch.windowDays; i++) {
      out.push(dayInfo(sch, dateKey(addDays(base, i)), duration, clock));
    }
    return out;
  }

  /* نص رسالة الواتساب — كل تفاصيل الحجز */
  function bookingMessage(ctx) {
    var c = ctx || {};
    var biz = c.businessName || "";
    var lines = [];
    lines.push("مرحبًا" + (biz ? " " + biz : "") + " 👋");
    lines.push("عايز أحجز ميعاد.");
    lines.push("");
    lines.push("الخدمة: " + (c.serviceName || "") + (c.duration ? " (" + fmtDuration(c.duration) + ")" : ""));
    if (c.dateKey) lines.push("اليوم: " + fmtDateLong(c.dateKey));
    if (typeof c.time === "number") lines.push("الميعاد: " + fmtTime(c.time));
    if (c.price != null) lines.push("السعر: " + fmtMoney(c.price, c.currency));
    lines.push("");
    lines.push("الاسم: " + (c.name || ""));
    lines.push("الموبايل: " + normalizePhone(c.phone));
    lines.push("");
    lines.push("(الطلب اتبعت من صفحة الحجز — الحجز مؤكد بعد رد العيادة)");
    return lines.join("\n");
  }

  function waLink(phone, text) {
    var digits = String(phone == null ? "" : phone).replace(/\D/g, "");
    return "https://wa.me/" + digits + "?text=" + encodeURIComponent(text);
  }

  var Core = {
    DAY_KEYS: DAY_KEYS, DAY_NAMES: DAY_NAMES, DAY_SHORT: DAY_SHORT, MONTHS: MONTHS,
    dateKey: dateKey, parseKey: parseKey, addDays: addDays, startOfDay: startOfDay,
    minutesOf: minutesOf, fmtTime: fmtTime, fmtDateLong: fmtDateLong,
    fmtDuration: fmtDuration, fmtMoney: fmtMoney,
    normalizePhone: normalizePhone, validPhone: validPhone, validName: validName,
    normSchedule: normSchedule, blocksFor: blocksFor, slotsFor: slotsFor,
    dayInfo: dayInfo, buildDays: buildDays, bookingMessage: bookingMessage, waLink: waLink
  };

  root.BookingCore = Core;

  /* مفيش صفحة (زي وقت الاختبار في Node)؟ نقف هنا */
  if (typeof document === "undefined") return;

  /* ===================== 2) الصفحة ===================== */

  var $ = function (sel) { return document.querySelector(sel); };

  var ICONS = ["tooth", "sparkle", "brush", "sun", "drop", "shield", "braces"];

  var state = {
    biz: null,
    services: [],
    sch: null,
    service: null,
    dayKey: null,
    time: null,
    name: "",
    phone: "",
    renderedOn: null
  };

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function toast(msg) {
    var el = $("#toast");
    el.textContent = msg;
    el.hidden = false;
    requestAnimationFrame(function () { el.classList.add("show"); });
    clearTimeout(toast._t);
    toast._t = setTimeout(function () {
      el.classList.remove("show");
      setTimeout(function () { el.hidden = true; }, 300);
    }, 3200);
  }

  /* ---------- معاينة رسالة واتساب (نسخة تجريبية) ---------- */
  /* الرقم في الملفات placeholder، فبدل ما نفتح واتساب على رقم وهمي بنعرض الرسالة */
  function demoPreview(text, note) {
    var old = document.getElementById("demoPreview");
    if (old && old.parentNode) old.parentNode.removeChild(old);

    var wrap = document.createElement("div");
    wrap.id = "demoPreview";
    wrap.setAttribute("role", "dialog");
    wrap.setAttribute("aria-modal", "true");
    wrap.setAttribute("aria-label", "معاينة رسالة واتساب");
    wrap.style.cssText = "position:fixed;inset:0;z-index:99999;display:flex;align-items:center;justify-content:center;padding:18px;background:rgba(8,7,6,.74)";

    var box = document.createElement("div");
    box.style.cssText = "width:100%;max-width:420px;max-height:85vh;overflow:auto;background:#151311;color:#f5efe4;border:1px solid rgba(233,185,94,.38);border-radius:18px;padding:16px;box-shadow:0 22px 60px rgba(0,0,0,.55);font-family:inherit;direction:rtl;text-align:right";

    var head = document.createElement("div");
    head.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:10px";
    var h = document.createElement("b");
    h.style.cssText = "font-size:15px";
    h.textContent = "معاينة رسالة واتساب";
    var x = document.createElement("button");
    x.type = "button";
    x.setAttribute("aria-label", "قفل");
    x.style.cssText = "background:none;border:0;color:#e9b95e;font:inherit;font-size:22px;line-height:1;cursor:pointer;padding:0 2px";
    x.textContent = "\u00d7";
    x.addEventListener("click", close);
    head.appendChild(h);
    head.appendChild(x);

    var tag = document.createElement("div");
    tag.style.cssText = "font-size:11.5px;font-weight:800;letter-spacing:.3px;color:#e9b95e;margin-bottom:8px";
    tag.textContent = "نسخة تجريبية — مفيش رسالة بتتبعت";

    var pre = document.createElement("div");
    pre.style.cssText = "white-space:pre-wrap;word-break:break-word;background:#0e0d0c;border:1px solid rgba(255,255,255,.09);border-radius:12px;padding:12px;font-size:13.5px;line-height:1.9";
    pre.textContent = text || "";

    var p = document.createElement("p");
    p.style.cssText = "margin:12px 0 0;font-size:12.5px;line-height:1.8;color:#c8bfb1";
    p.textContent = note || "دي معاينة الرسالة اللي بتتبعت. في النسخة الحقيقية الرسالة بتوصل لرقم المحل على واتساب مباشرة — الرقم هنا placeholder مش متظبط.";

    var ok = document.createElement("button");
    ok.type = "button";
    ok.style.cssText = "width:100%;margin-top:14px;padding:12px;border-radius:12px;border:1px solid rgba(233,185,94,.45);background:rgba(233,185,94,.14);color:#e9b95e;font:inherit;font-weight:700;cursor:pointer";
    ok.textContent = "تمام";
    ok.addEventListener("click", close);

    box.appendChild(head);
    box.appendChild(tag);
    box.appendChild(pre);
    box.appendChild(p);
    box.appendChild(ok);
    wrap.appendChild(box);
    document.body.appendChild(wrap);
    wrap.addEventListener("click", function (e) { if (e.target === wrap) close(); });
    document.addEventListener("keydown", onKey);
    try { ok.focus({ preventScroll: true }); } catch (e) {}

    function close() {
      document.removeEventListener("keydown", onKey);
      if (wrap.parentNode) wrap.parentNode.removeChild(wrap);
    }
    function onKey(e) { if (e.key === "Escape") close(); }
  }

  function currency() { return (state.biz && state.biz.currency) || "ج.م"; }

  /* ---------- الهيدر ---------- */
  function paintHero() {
    var b = state.biz || {};
    if (b.name) {
      $("#bizName").textContent = b.name;
      document.title = "نسخة تجريبية · حجز ميعاد · " + b.name;
    }
    var logo = $("#logo");
    if (b.logo) {
      logo.textContent = b.logo;          /* إيموجي أو حرف */
    } else {
      logo.innerHTML = '<svg class="i brand-ico" aria-hidden="true"><use href="#i-tooth"/></svg>';
    }
    $("#tagline").textContent = b.tagline || "";
    var meta = [];
    if (b.address) meta.push(["i-pin", b.address]);
    if (b.hours) meta.push(["i-clock", b.hours]);
    if (b.note) meta.push(["i-chat", "الحجز على واتساب"]);
    $("#meta").innerHTML = meta.map(function (m) {
      return '<li><svg class="i" aria-hidden="true"><use href="#' + m[0] + '"/></svg><span>' + esc(m[1]) + "</span></li>";
    }).join("");
    $("#footNote").textContent = b.note || "";
    $("#footName").textContent = b.name || "";
  }

  /* ---------- الخطوات ---------- */
  function paintSteps() {
    var done = 0;
    if (state.service) done = 1;
    if (state.dayKey && typeof state.time === "number") done = 2;
    if (done === 2 && validName(state.name) && validPhone(state.phone)) done = 3;
    Array.prototype.forEach.call(document.querySelectorAll(".step-dot"), function (el) {
      var n = +el.getAttribute("data-step");
      el.classList.toggle("done", n <= done);
      el.classList.toggle("on", n === done + 1);
    });
  }

  /* ---------- الخدمات ---------- */
  /* أيقونة الخدمة: SVG من الأيقونات الجاهزة، أو إيموجي لو الملف فيه emoji */
  function svcIcon(s) {
    if (s.icon && ICONS.indexOf(s.icon) !== -1) {
      return '<svg class="i" aria-hidden="true"><use href="#i-' + s.icon + '"/></svg>';
    }
    return esc(s.emoji || "•");
  }

  function paintServices() {
    $("#services").innerHTML = state.services.map(function (s) {
      var on = state.service && state.service.id === s.id;
      return '<button class="svc' + (on ? " is-on" : "") + '" type="button" data-id="' + esc(s.id) + '" aria-pressed="' + (on ? "true" : "false") + '">'
        + '<span class="svc-tick" aria-hidden="true">✓</span>'
        + '<span class="svc-ico" aria-hidden="true">' + svcIcon(s) + "</span>"
        + '<span class="svc-main">'
        +   '<span class="svc-name">' + esc(s.name) + "</span>"
        +   (s.desc ? '<span class="svc-desc">' + esc(s.desc) + "</span>" : "")
        +   '<span class="svc-meta"><svg class="i" aria-hidden="true"><use href="#i-clock"/></svg>' + esc(fmtDuration(s.duration)) + "</span>"
        + "</span>"
        + '<span class="svc-price">' + esc(fmtMoney(s.price, currency())) + "</span>"
        + "</button>";
    }).join("");
    $("#svcNote").textContent = state.services.length + " خدمات";
  }

  /* ---------- الأيام ---------- */
  function paintDays() {
    var days = buildDays(state.sch, state.service.duration, new Date());
    var todayKey = dateKey(new Date());
    var any = days.some(function (d) { return d.count > 0; });

    $("#daysEmpty").hidden = any;
    $("#days").innerHTML = days.map(function (d) {
      var cls = "day";
      if (!d.count) cls += " is-off";
      if (d.key === state.dayKey) cls += " is-on";
      if (d.key === todayKey) cls += " today";
      var label = d.closed ? "مقفول"
        : d.count ? d.count + " ميعاد"
        : (d.key === todayKey ? "انتهى" : "كامل");
      return '<button class="' + cls + '" type="button" data-key="' + d.key + '"'
        + (d.count ? "" : " disabled") + ' aria-pressed="' + (d.key === state.dayKey ? "true" : "false") + '">'
        + '<span class="day-name">' + esc(d.key === todayKey ? "النهاردة" : DAY_SHORT[d.date.getDay()]) + "</span>"
        + '<span class="day-num">' + d.date.getDate() + "</span>"
        + '<span class="day-mon">' + esc(MONTHS[d.date.getMonth()]) + "</span>"
        + '<span class="day-count">' + esc(label) + "</span>"
        + "</button>";
    }).join("");

    $("#whenHint").innerHTML = "المواعيد دي محسوبة من إعدادات تجريبية (ساعات العمل، ومدة الخدمة <b>"
      + esc(fmtDuration(state.service.duration)) + "</b>، وأي ميعاد محجوز قبل كده) — مش مواعيد حقيقية متأكدة. "
      + "الحجز بيتبعت كطلب، والعيادة بتأكده بنفسها.";
  }

  /* ---------- المواعيد ---------- */
  function paintSlots() {
    if (!state.dayKey) { $("#slotsWrap").hidden = true; return; }
    var slots = slotsFor(state.sch, state.dayKey, state.service.duration, new Date());
    $("#slotsWrap").hidden = false;
    $("#slotsDay").textContent = "· " + fmtDateLong(state.dayKey);

    if (!slots.length) {
      $("#slots").innerHTML = "";
      $("#slotsEmpty").hidden = false;
      return;
    }
    $("#slotsEmpty").hidden = true;

    var morning = slots.filter(function (t) { return t < 15 * 60; });
    var evening = slots.filter(function (t) { return t >= 15 * 60; });

    function group(label, list) {
      if (!list.length) return "";
      return '<div class="slot-group"><span class="slot-lbl">' + esc(label) + "</span><div class=\"slots\">"
        + list.map(function (t) {
            var on = state.time === t;
            var parts = fmtTime(t).split(" ");
            return '<button class="slot' + (on ? " is-on" : "") + '" type="button" data-t="' + t + '" aria-pressed="' + (on ? "true" : "false") + '">'
              + '<span class="t">' + esc(parts[0]) + "</span><small>" + esc(parts[1] || "") + "</small></button>";
          }).join("")
        + "</div></div>";
    }

    $("#slots").innerHTML = group("صباحًا", morning) + group("مسائي", evening);
  }

  /* ---------- الملخص + الشريط ---------- */
  function paintSummary() {
    var rows = [];
    if (state.service) {
      rows.push(["الخدمة", esc(state.service.name)]);
      rows.push(["المدة", esc(fmtDuration(state.service.duration))]);
    }
    if (state.dayKey) rows.push(["اليوم", esc(fmtDateLong(state.dayKey))]);
    if (typeof state.time === "number") rows.push(["الميعاد", esc(fmtTime(state.time))]);
    if (state.service) rows.push(["السعر", esc(fmtMoney(state.service.price, currency())), "gold"]);
    $("#review").innerHTML = rows.map(function (r) {
      return "<li><span>" + r[0] + "</span><b" + (r[2] ? ' class="gold"' : "") + ">" + r[1] + "</b></li>";
    }).join("");
  }

  function paintBar() {
    var title = "اختار الخدمة";
    var sub = "خطوتين وتكون حجزت";
    var ready = false;

    if (state.service) {
      title = state.service.name;
      sub = fmtDuration(state.service.duration) + " · " + fmtMoney(state.service.price, currency());
    }
    if (state.service && state.dayKey && typeof state.time === "number") {
      title = fmtDateLong(state.dayKey) + " · " + fmtTime(state.time);
      sub = state.service.name;
    }

    if (state.service && !state.dayKey) sub = "دوس على اليوم اللي يناسبك";
    if (state.service && state.dayKey && typeof state.time !== "number") sub = "اختار ميعاد من المتاح";

    var complete = !!(state.service && state.dayKey && typeof state.time === "number");
    ready = complete && validName(state.name) && validPhone(state.phone);
    if (complete && !ready) sub = "اكتب اسمك ورقمك تحت";

    $("#barTitle").textContent = title;
    $("#barSub").textContent = sub;

    var link = $("#send");
    if (ready) {
      link.setAttribute("aria-disabled", "false");
      /* نسخة تجريبية: بنجهّز نص الرسالة بس، مفيش فتح لواتساب على رقم placeholder */
      link.href = "#";
      state.waText = bookingMessage({
        businessName: state.biz && state.biz.name,
        serviceName: state.service.name,
        duration: state.service.duration,
        price: state.service.price,
        currency: currency(),
        dateKey: state.dayKey,
        time: state.time,
        name: state.name.trim(),
        phone: state.phone
      });
    } else {
      link.setAttribute("aria-disabled", "true");
      link.href = "#";
      state.waText = "";
    }
  }

  function paintAll() {
    paintServices();
    paintSteps();
    if (state.service) {
      $("#panelWhen").hidden = false;
      paintDays();
      paintSlots();
    }
    var hasTime = state.dayKey && typeof state.time === "number";
    $("#panelWho").hidden = !hasTime;
    if (hasTime) paintSummary();
    paintBar();
  }

  /* ---------- الأخطاء على الحقول ---------- */
  function validate(showError) {
    var errEl = $("#err");
    var nameOk = validName(state.name);
    var phoneOk = validPhone(state.phone);
    $(".field:nth-of-type(1)").classList.toggle("bad", showError && !nameOk && state.name.length > 0);
    $(".field:nth-of-type(2)").classList.toggle("bad", showError && !phoneOk && state.phone.length > 0);

    var msg = "";
    if (!nameOk && state.name.trim().length) msg = "اكتب اسمك كامل (٣ حروف على الأقل).";
    else if (!phoneOk && state.phone.replace(/\D/g, "").length >= 8) msg = "رقم الموبايل لازم يكون ١١ رقم ويبدأ بـ 010 أو 011 أو 012 أو 015.";
    errEl.textContent = msg;
    errEl.hidden = !(showError && msg);
    return nameOk && phoneOk;
  }

  /* ---------- الأحداث ---------- */
  function bind() {
    $("#services").addEventListener("click", function (e) {
      var btn = e.target.closest(".svc");
      if (!btn) return;
      var id = btn.getAttribute("data-id");
      var svc = state.services.filter(function (s) { return s.id === id; })[0];
      if (!svc) return;
      var same = state.service && state.service.id === svc.id;
      state.service = svc;
      if (!same) { state.dayKey = null; state.time = null; }
      paintAll();
      if (!same) {
        var when = $("#panelWhen");
        when.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    });

    $("#days").addEventListener("click", function (e) {
      var btn = e.target.closest(".day");
      if (!btn || btn.disabled) return;
      var key = btn.getAttribute("data-key");
      if (state.dayKey !== key) state.time = null;
      state.dayKey = key;
      paintAll();
      $("#slotsWrap").scrollIntoView({ behavior: "smooth", block: "nearest" });
    });

    $("#slots").addEventListener("click", function (e) {
      var btn = e.target.closest(".slot");
      if (!btn) return;
      state.time = +btn.getAttribute("data-t");
      paintAll();
      $("#panelWho").scrollIntoView({ behavior: "smooth", block: "start" });
      setTimeout(function () { $("#name").focus({ preventScroll: true }); }, 420);
    });

    $("#changeSvc").addEventListener("click", function () {
      $("#panelService").scrollIntoView({ behavior: "smooth", block: "start" });
    });
    $("#changeTime").addEventListener("click", function () {
      $("#panelWhen").scrollIntoView({ behavior: "smooth", block: "start" });
    });

    $("#name").addEventListener("input", function (e) {
      state.name = e.target.value;
      validate(false);
      paintSteps();
      paintBar();
    });
    $("#phone").addEventListener("input", function (e) {
      state.phone = e.target.value;
      validate(false);
      paintSteps();
      paintBar();
    });
    $("#phone").addEventListener("blur", function () {
      if (state.phone) validate(true);
    });

    $("#send").addEventListener("click", function (e) {
      e.preventDefault();
      if ($("#send").getAttribute("aria-disabled") === "true") return;
      if (!validate(true)) return;
      demoPreview(state.waText, "في النسخة الحقيقية الرسالة دي بتوصل لرقم العيادة على واتساب. النسخة دي تجريبية والرقم placeholder، فمفيش رسالة بتتبعت.");
    });
  }

  /* ---------- البداية ---------- */
  function start(data, schRaw) {
    var svc = data || {};
    state.biz = svc.business || {};
    state.services = svc.services || [];
    state.sch = normSchedule(schRaw, new Date());

    paintHero();
    $("#skeleton").hidden = true;
    $("#app").hidden = false;
    $("#bar").hidden = false;
    state.renderedOn = dateKey(new Date());
    paintServices();
    paintSteps();
    paintBar();
    bind();

    /* لو الصفحة اتسابت مفتوحة ليوم تاني، نعيد حساب المواعيد */
    document.addEventListener("visibilitychange", function () {
      if (document.hidden) return;
      if (state.renderedOn === dateKey(new Date())) return;
      state.renderedOn = dateKey(new Date());
      state.dayKey = null;
      state.time = null;
      paintAll();
    });
  }

  function fail(err) {
    $("#skeleton").hidden = true;
    $("#loadError").hidden = false;
    if (root.console) console.error(err);
  }

  (root.__bookingData || Promise.reject(new Error("no data")))
    .then(function (res) { start(res[0], res[1]); })
    .catch(fail);

})(typeof window !== "undefined" ? window : globalThis);

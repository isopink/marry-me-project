/* Marry Me (marry-me-project) — Main Application Logic */
(() => {
  "use strict";

  const CFG = window.APP_CONFIG || {};
  const KCAL_PER_KG = 7700;
  const SESSION_KEY = "marry_me_session_v1";
  const LAST_CODE_KEY = "marry_me_last_code_v1";
  const DEVICE_ID_KEY = "marry_me_device_id_v1";
  const DEVICE_MEMBER_KEY = "marry_me_device_member_v1";
  const INSTALL_DISMISSED_KEY = "marry_me_install_dismissed_v1";
  const MEALS = [["b", "아침"], ["l", "점심"], ["d", "저녁"], ["s", "간식"]];
  const MACROS = [["p", "단백질"], ["c", "탄수화물"], ["f", "지방"]];
  const WD = "일월화수목금토";
  const WD3 = ["일", "월", "화", "수", "목", "금", "토"];
  const MON = ["1월", "2월", "3월", "4월", "5월", "6월", "7월", "8월", "9월", "10월", "11월", "12월"];

  const DEFAULT_FOODS = [
    { id: "rice", name: "집 밥", unit: "100g", kcal: 145, p: 3.3, c: 31, f: 1 },
    { id: "hetbahn", name: "햇반", unit: "210g", kcal: 305, p: 7, c: 65, f: 2 },
    { id: "chicken", name: "닭가슴살", unit: "1팩", kcal: 136, p: 29.3, c: 0.9, f: 1.5 },
    { id: "egg", name: "계란", unit: "1개", kcal: 72, p: 6.3, c: 0.4, f: 4.8 },
    { id: "yogurt", name: "요거트", unit: "1컵 (90g)", kcal: 61, p: 6, c: 5, f: 1.9 },
    { id: "banana", name: "바나나", unit: "1개", kcal: 107, p: 1.3, c: 27, f: 0.4 },
    { id: "shake", name: "프로틴", unit: "1스쿱", kcal: 103, p: 21, c: 1, f: 1.9 },
    { id: "almond", name: "아몬드", unit: "10g", kcal: 58, p: 2.1, c: 2.2, f: 5 },
    { id: "kimchi", name: "김치", unit: "50g", kcal: 18, p: 1, c: 2.5, f: 0.3 },
  ];
  const DEFAULT_TARGETS = {
    train: { kcal: 1900, p: 160, c: 180, f: 60 },
    rest: { kcal: 1500, p: 160, c: 90, f: 55 },
  };
  const DEFAULT_TDEE = { train: 2600, rest: 2040 };

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
  const r1 = (n) => Math.round((Number(n) || 0) * 10) / 10;
  const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
  const fmt = (n) => Math.round(Number(n) || 0).toLocaleString("ko-KR");
  const num = (v) => { const n = parseFloat(String(v ?? "").replace(",", ".")); return Number.isFinite(n) ? n : 0; };
  const uid8 = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const mealName = (k) => (MEALS.find((m) => m[0] === k) || MEALS[3])[1];
  const nickOf = (m) => {
    if (!m) return "";
    if (m.is_me && S.member) {
      const own = String(S.member.settings?.nickname || "").trim();
      if (own) return own;
    }
    return String(m.nickname || m.settings?.nickname || m.name || "").trim();
  };

  function ymd(d) {
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  function shift(s, k) {
    const [y, m, d] = s.split("-").map(Number);
    return ymd(new Date(y, m - 1, d + k));
  }
  function prettyDate(s) {
    const [y, m, d] = s.split("-").map(Number);
    return `${m}월 ${d}일 (${WD3[new Date(y, m - 1, d).getDay()]})`;
  }
  function guessMeal() {
    const h = new Date().getHours();
    return h < 10 ? "b" : h < 15 ? "l" : h < 21 ? "d" : "s";
  }
  function sum(items) {
    return (items || []).reduce((a, i) => ({
      kcal: a.kcal + (Number(i.kcal) || 0),
      p: a.p + (Number(i.p) || 0),
      c: a.c + (Number(i.c) || 0),
      f: a.f + (Number(i.f) || 0),
    }), { kcal: 0, p: 0, c: 0, f: 0 });
  }
  function startOfWeek(dateStr) {
    const [y, m, d] = dateStr.split("-").map(Number);
    const dt = new Date(y, m - 1, d);
    const day = dt.getDay(); // 0=Sun..6=Sat
    const diff = day === 0 ? -6 : 1 - day; // Monday start
    dt.setDate(dt.getDate() + diff);
    return ymd(dt);
  }
  function relTime(iso) {
    if (!iso) return "";
    const diff = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
    if (diff < 60) return "방금 전";
    if (diff < 3600) return `${Math.floor(diff / 60)}분 전`;
    if (diff < 86400) return `${Math.floor(diff / 3600)}시간 전`;
    return `${Math.floor(diff / 86400)}일 전`;
  }
  function toast(msg) {
    const t = $("toast");
    t.textContent = msg;
    clearTimeout(toast._t);
    clearTimeout(toast._h);
    t.hidden = false;
    requestAnimationFrame(() => t.classList.add("is-shown"));
    toast._t = setTimeout(() => {
      t.classList.remove("is-shown");
      toast._h = setTimeout(() => { t.hidden = true; }, 250);
    }, 2400);
  }

  /* ---------- SHA-256 (WebCrypto + pure-JS fallback for non-HTTPS LAN testing) ---------- */
  function sha256Fallback(ascii) {
    const rightRotate = (v, a) => (v >>> a) | (v << (32 - a));
    const maxWord = 4294967296;
    let result = "";
    const words = [];
    const asciiBitLength = ascii.length * 8;
    const hash = [];
    const k = [];
    let primeCounter = 0;
    const isComposite = {};
    for (let candidate = 2; primeCounter < 64; candidate++) {
      if (!isComposite[candidate]) {
        for (let i = 0; i < 313; i += candidate) isComposite[i] = candidate;
        hash[primeCounter] = (Math.pow(candidate, 0.5) * maxWord) | 0;
        k[primeCounter++] = (Math.pow(candidate, 1 / 3) * maxWord) | 0;
      }
    }
    ascii += "\x80";
    while ((ascii.length % 64) - 56) ascii += "\x00";
    for (let i = 0; i < ascii.length; i++) {
      const j = ascii.charCodeAt(i);
      words[i >> 2] |= j << (((3 - i) % 4) * 8);
    }
    words[words.length] = (asciiBitLength / maxWord) | 0;
    words[words.length] = asciiBitLength;
    for (let j = 0; j < words.length;) {
      const w = words.slice(j, (j += 16));
      const oldHash = hash.slice(0);
      for (let i = 0; i < 64; i++) {
        const w15 = w[i - 15], w2 = w[i - 2];
        const a = hash[0], e = hash[4];
        const temp1 = hash[7]
          + (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25))
          + ((e & hash[5]) ^ ((~e) & hash[6]))
          + k[i]
          + (w[i] = i < 16 ? w[i] : (
            w[i - 16]
            + (rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3))
            + w[i - 7]
            + (rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10))
          ) | 0);
        const temp2 = (rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22))
          + ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));
        hash.unshift((temp1 + temp2) | 0);
        hash[4] = (hash[4] + temp1) | 0;
        hash.pop();
      }
      for (let i = 0; i < 8; i++) hash[i] = (hash[i] + oldHash[i]) | 0;
    }
    for (let i = 0; i < 8; i++) {
      for (let j = 3; j + 1; j--) {
        const b = (hash[i] >> (j * 8)) & 255;
        result += (b < 16 ? "0" : "") + b.toString(16);
      }
    }
    return result;
  }

  async function sha256Hex(raw) {
    if (window.crypto && window.crypto.subtle) {
      const buf = await window.crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw));
      return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
    }
    const utf8 = unescape(encodeURIComponent(raw));
    return sha256Fallback(utf8);
  }

  async function hashPin(name, pin) {
    return sha256Hex(`marry-me:v2:${String(name).trim()}:${String(pin).trim()}`);
  }

  async function hashPinLegacy(code, name, pin) {
    return sha256Hex(`marry-me:${String(code).trim().toUpperCase()}:${String(name).trim()}:${String(pin).trim()}`);
  }

  function genGroupCode() {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let out = "MM";
    for (let i = 0; i < 4; i++) out += chars[Math.floor(Math.random() * chars.length)];
    return out;
  }

  /* ---------- BMR / TDEE / Calorie Target Auto-Calculation (Cut & Bulk) ---------- */
  function isBulkMember(m) {
    if (!m) return false;
    const explicit = m.settings?.goal_mode || m.goal_mode;
    if (explicit === "bulk") return true;
    if (explicit === "cut") return false;
    const sw = Number(m.start_weight);
    const gw = Number(m.goal_weight);
    return Number.isFinite(sw) && Number.isFinite(gw) && gw > sw;
  }

  function calcPlan({ sex, heightCm, startWeight, goalWeight, startDate, goalDate, goalMode }) {
    const h = Number(heightCm) || 170;
    const sw = Number(startWeight) || 70;
    const gw = Number(goalWeight) || sw;
    const isBulk = goalMode ? goalMode === "bulk" : gw > sw;
    const age = 30; // standard default when age is not collected
    const bmr = sex === "female"
      ? (10 * sw + 6.25 * h - 5 * age - 161)
      : (10 * sw + 6.25 * h - 5 * age + 5);

    const tdeeRest = Math.max(1200, Math.round(bmr * 1.2));
    const tdeeTrain = Math.max(1400, Math.round(bmr * 1.55));

    const sDate = startDate || ymd(new Date());
    const gDate = goalDate || shift(sDate, 90);
    const msDiff = new Date(gDate + "T00:00:00").getTime() - new Date(sDate + "T00:00:00").getTime();
    const days = Math.max(1, Math.round(msDiff / 86400000));
    const absDiff = Math.abs(sw - gw);
    const rawDailyDelta = absDiff > 0 ? (absDiff * KCAL_PER_KG) / days : 0;
    const weeklyRateKg = absDiff > 0 ? absDiff / (days / 7) : 0;

    const maxDeltaRest = tdeeRest * 0.25;
    const maxDeltaTrain = tdeeTrain * 0.25;
    const deficitCapped = rawDailyDelta > maxDeltaRest || rawDailyDelta > maxDeltaTrain;
    const fastPace = weeklyRateKg > 1.0;

    const restKcal = isBulk
      ? Math.round(tdeeRest + Math.min(rawDailyDelta, maxDeltaRest))
      : Math.max(1200, Math.round(tdeeRest - Math.min(rawDailyDelta, maxDeltaRest)));
    const trainKcal = isBulk
      ? Math.round(tdeeTrain + Math.min(rawDailyDelta, maxDeltaTrain))
      : Math.max(1300, Math.round(tdeeTrain - Math.min(rawDailyDelta, maxDeltaTrain)));

    const buildMacros = (kcal) => {
      const pTarget = isBulk ? Math.round(sw * 2.0) : Math.round(gw * 1.8);
      const p = Math.min(Math.round((kcal * 0.35) / 4), Math.max(60, pTarget));
      const f = Math.max(35, Math.round((kcal * 0.25) / 9));
      const c = Math.max(50, Math.round((kcal - p * 4 - f * 9) / 4));
      return { kcal, p, c, f };
    };

    const warnings = [];
    if (deficitCapped) {
      warnings.push(
        isBulk
          ? "하루 필요 증량 칼로리가 TDEE의 25%를 넘어 깔끔한 벌크업을 위해 25%로 제한했어요."
          : "하루 필요 감량 결손이 TDEE의 25%를 넘어 안전을 위해 25%로 제한했어요."
      );
    }
    if (fastPace) {
      warnings.push(
        isBulk
          ? `목표 기한 대비 필요 증량 속도가 주당 ${r2(weeklyRateKg)}kg으로 1kg을 초과해요. 기한을 늘리거나 목표를 조정하는 걸 권장해요.`
          : `목표 기한 대비 필요 감량 속도가 주당 ${r2(weeklyRateKg)}kg으로 1kg을 초과해요. 기한을 늘리거나 목표를 조정하는 걸 권장해요.`
      );
    }

    return {
      isBulk,
      bmr: Math.round(bmr),
      tdee: { train: tdeeTrain, rest: tdeeRest },
      targets: { train: buildMacros(trainKcal), rest: buildMacros(restKcal) },
      days,
      weeklyRateKg: r2(weeklyRateKg),
      rawDailyDeficit: Math.round(rawDailyDelta),
      deficitCapped,
      fastPace,
      warnings,
    };
  }

  /* ---------- Supabase Client ---------- */
  const hasSupabaseConfig = !!(CFG.SUPABASE_URL && CFG.SUPABASE_ANON_KEY && !CFG.SUPABASE_URL.includes("<"));
  const supa = (window.supabase && hasSupabaseConfig)
    ? window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY)
    : null;

  const urlParams = new URLSearchParams(location.search);
  const isDemo = urlParams.get("demo") === "1";
  const inviteCodeParam = (urlParams.get("code") || "").trim().toUpperCase().slice(0, 16);

  /* ---------- App State ---------- */
  const S = {
    authTab: "login",
    signupStep: 1,
    signupGoalMode: "cut",
    clubMode: null, // null | "solo" | "join"
    tab: "home",
    token: null,
    group: null,
    member: null,
    logsMap: new Map(), // date -> { date, day_type, items, totals, weight, memo }
    date: ymd(new Date()),
    calMonth: ymd(new Date()).slice(0, 7),
    meal: guessMeal(),
    sel: null,
    qty: 1,
    editing: null,
    openHomeMeal: null,
    openDiaryItem: null,
    reco: [],
    recoMeal: null,
    recoLeft: 0,
    recoN: 0,
    aiItems: [],
    aiTranscript: "",
    aiBusy: false,
    inbodyMetric: "smm",
    club: { members: [], cheers: [] },
    saveChain: Promise.resolve(),
  };

  function getFoods() {
    return Array.isArray(S.member?.settings?.foods) ? S.member.settings.foods : DEFAULT_FOODS.slice();
  }
  function getTargets() {
    const t = S.member?.settings?.targets;
    return {
      train: { ...DEFAULT_TARGETS.train, ...(t?.train || {}) },
      rest: { ...DEFAULT_TARGETS.rest, ...(t?.rest || {}) },
    };
  }
  function getTdee() {
    const td = S.member?.settings?.tdee;
    return {
      train: Number(td?.train) || DEFAULT_TDEE.train,
      rest: Number(td?.rest) || DEFAULT_TDEE.rest,
    };
  }
  function getCurrentDay() {
    return S.logsMap.get(S.date) || { date: S.date, day_type: null, items: [], totals: { kcal: 0, p: 0, c: 0, f: 0 }, weight: null, memo: "" };
  }

  /* ---------- Deficit & Progress Math (Weight-based only) ---------- */
  function computeDeficitMap(logsList, tdee, todayStr) {
    const out = new Map();
    const tdeeOf = (dt) => (dt === "rest" ? tdee.rest : tdee.train);
    for (const d of logsList) {
      if (!d || !d.date || d.date >= todayStr) continue;
      const items = Array.isArray(d.items) ? d.items : [];
      if (!items.length) continue;
      const kcal = d.totals?.kcal != null ? Number(d.totals.kcal) : sum(items).kcal;
      out.set(d.date, tdeeOf(d.day_type) - kcal);
    }
    return out;
  }

  function computeWeightProgress() {
    const todayStr = ymd(new Date());
    const allLogs = Array.from(S.logsMap.values());
    const tdee = getTdee();
    const defMap = computeDeficitMap(allLogs, tdee, todayStr);

    let totalDef = 0;
    defMap.forEach((v) => { totalDef += v; });
    const estLostKg = totalDef / KCAL_PER_KG;

    const weighIns = allLogs
      .filter((d) => d.weight != null && Number(d.weight) > 0)
      .map((d) => ({ date: d.date, w: Number(d.weight) }))
      .sort((a, b) => (a.date < b.date ? -1 : 1));

    const startW = Number(S.member?.start_weight) || 80;
    const goalW = Number(S.member?.goal_weight) || 70;
    const isBulk = isBulkMember(S.member);
    const lastW = weighIns.length ? weighIns[weighIns.length - 1] : null;
    const anchor = lastW || { date: "", w: startW };

    let afterDef = 0;
    defMap.forEach((v, d) => { if (d > anchor.date) afterDef += v; });
    const estCurW = r1(anchor.w - afterDef / KCAL_PER_KG);
    const lostFromStart = r1(startW - estCurW);
    const totalGoalDiff = Math.abs(startW - goalW);
    const progressDiff = isBulk ? (estCurW - startW) : (startW - estCurW);
    const pct = totalGoalDiff > 0 ? Math.max(0, Math.min(100, (progressDiff / totalGoalDiff) * 100)) : 0;
    const remainKg = isBulk ? r1(Math.max(0, goalW - estCurW)) : r1(Math.max(0, estCurW - goalW));

    return {
      isBulk,
      estLostKg,
      estCurW,
      isEst: afterDef !== 0,
      lostFromStart,
      remainKg,
      pct,
      weighIns,
    };
  }

  /* ---------- Session Storage ---------- */
  function saveSession(token, code) {
    try { localStorage.setItem(SESSION_KEY, JSON.stringify({ token })); } catch {}
    if (code) {
      try { localStorage.setItem(LAST_CODE_KEY, String(code).trim().toUpperCase()); } catch {}
    }
  }
  function loadLastCode() {
    try { return localStorage.getItem(LAST_CODE_KEY) || ""; } catch { return ""; }
  }
  function getDeviceId() {
    try {
      let id = localStorage.getItem(DEVICE_ID_KEY);
      if (!id) {
        id = (window.crypto && typeof window.crypto.randomUUID === "function")
          ? window.crypto.randomUUID()
          : ("dev-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 12));
        localStorage.setItem(DEVICE_ID_KEY, id);
      }
      return id;
    } catch {
      return "";
    }
  }
  function loadDeviceMember() {
    try { return JSON.parse(localStorage.getItem(DEVICE_MEMBER_KEY) || "null"); } catch { return null; }
  }
  function saveDeviceMember(info) {
    if (!info || !info.name) return;
    try { localStorage.setItem(DEVICE_MEMBER_KEY, JSON.stringify({ name: info.name, code: info.code || "" })); } catch {}
  }
  function clearDeviceMember() {
    try {
      localStorage.removeItem(DEVICE_MEMBER_KEY);
      localStorage.removeItem(LAST_CODE_KEY);
    } catch {}
  }
  function loadSession() {
    try { return JSON.parse(localStorage.getItem(SESSION_KEY) || "null"); } catch { return null; }
  }
  function clearSession() {
    try { localStorage.removeItem(SESSION_KEY); } catch {}
  }

  /* ---------- RPC Wrapper ---------- */
  async function callRpc(fn, params) {
    if (isDemo) return demoRpc(fn, params);
    if (!supa) throw new Error("Supabase 설정이 비어 있어요. config.js를 확인해 주세요.");
    const { data, error } = await supa.rpc(fn, params);
    if (error) {
      if (error.code === "PGRST202" || String(error.message).includes("Could not find the function")) {
        throw new Error("SCHEMA_MISSING");
      }
      throw new Error(error.message || "서버 요청에 실패했어요.");
    }
    return data;
  }

  /* ---------- Local Demo Mode (?demo=1 for offline/UI testing) ---------- */
  const DEMO_DB = {
    group: { id: "demo-g", code: "MM2026" },
    member: {
      id: "m-me",
      group_id: "demo-g",
      name: "나",
      sex: "male",
      height_cm: 174,
      start_weight: 95,
      goal_weight: 80,
      start_date: "2026-11-15",
      goal_date: "2027-03-15",
      show_weight: false,
      settings: {
        foods: DEFAULT_FOODS.slice(),
        targets: JSON.parse(JSON.stringify(DEFAULT_TARGETS)),
        tdee: { ...DEFAULT_TDEE },
        inbody: [
          { date: shift(ymd(new Date()), -14), smm: 34.2, pbf: 22.4 },
          { date: ymd(new Date()), smm: 34.8, pbf: 21.1 },
        ],
      },
    },
    logs: [
      {
        date: shift(ymd(new Date()), -2),
        day_type: "train",
        items: [
          { id: "d1", meal: "b", name: "닭가슴살", label: "1팩 × 1", kcal: 136, p: 29.3, c: 0.9, f: 1.5, q: 1 },
          { id: "d2", meal: "l", name: "햇반", label: "210g × 1", kcal: 305, p: 7, c: 65, f: 2, q: 1 },
          { id: "d3", meal: "l", name: "닭가슴살", label: "1팩 × 2", kcal: 272, p: 58.6, c: 1.8, f: 3, q: 2 },
          { id: "d4", meal: "d", name: "계란", label: "1개 × 3", kcal: 216, p: 18.9, c: 1.2, f: 14.4, q: 3 },
        ],
        totals: { kcal: 929, p: 113.8, c: 68.9, f: 20.9 },
        weight: 94.6,
        memo: "운동 완료",
      },
      {
        date: shift(ymd(new Date()), -1),
        day_type: "rest",
        items: [
          { id: "d5", meal: "b", name: "계란", label: "1개 × 2", kcal: 144, p: 12.6, c: 0.8, f: 9.6, q: 2 },
          { id: "d6", meal: "l", name: "집 밥", label: "100g × 2", kcal: 290, p: 6.6, c: 62, f: 2, q: 2 },
          { id: "d7", meal: "d", name: "닭가슴살", label: "1팩 × 2", kcal: 272, p: 58.6, c: 1.8, f: 3, q: 2 },
          { id: "d8", meal: "s", name: "요거트", label: "1컵 (90g) × 2", kcal: 122, p: 12, c: 10, f: 3.8, q: 2 },
        ],
        totals: { kcal: 828, p: 89.8, c: 74.6, f: 18.4 },
        weight: 94.1,
        memo: "",
      },
      {
        date: ymd(new Date()),
        day_type: "train",
        items: [
          { id: "d9", meal: "b", name: "바나나", label: "1개 × 1", kcal: 107, p: 1.3, c: 27, f: 0.4, q: 1 },
          { id: "d10", meal: "l", name: "닭가슴살", label: "1팩 × 2", kcal: 272, p: 58.6, c: 1.8, f: 3, q: 2 },
          { id: "d11", meal: "l", name: "햇반", label: "210g × 1", kcal: 305, p: 7, c: 65, f: 2, q: 1 },
        ],
        totals: { kcal: 684, p: 66.9, c: 93.8, f: 5.4 },
        weight: null,
        memo: "",
      },
    ],
    friendLogs: [
      {
        date: shift(ymd(new Date()), -1),
        day_type: "train",
        items: [
          { id: "f1", meal: "l", name: "닭가슴살", label: "1팩 × 1", kcal: 136, p: 29.3, c: 0.9, f: 1.5 },
          { id: "f2", meal: "d", name: "요거트", label: "1컵 (90g) × 2", kcal: 122, p: 12, c: 10, f: 3.8 },
        ],
        totals: { kcal: 1350, p: 112, c: 120, f: 42 },
        weight: null,
        memo: "필라테스 50분",
      },
      {
        date: ymd(new Date()),
        day_type: "rest",
        items: [
          { id: "f3", meal: "b", name: "계란", label: "1개 × 2", kcal: 144, p: 12.6, c: 0.8, f: 9.6 },
          { id: "f4", meal: "l", name: "닭가슴살", label: "1팩 × 1", kcal: 136, p: 29.3, c: 0.9, f: 1.5 },
        ],
        totals: { kcal: 1280, p: 105, c: 110, f: 38 },
        weight: null,
        memo: "",
      },
    ],
    cheers: [
      { id: "c1", from_member: "m-friend", from_name: "친구", to_member: "m-me", to_name: "나", text: "오늘 단백질 목표 꼭 채우자!", created_at: new Date(Date.now() - 3600000).toISOString() },
    ],
  };

  async function demoRpc(fn, p) {
    if (fn === "rpc_get_me" || fn === "rpc_login" || fn === "rpc_create_group" || fn === "rpc_join_group") {
      return { token: "demo-token", group: DEMO_DB.group, member: DEMO_DB.member, logs: DEMO_DB.logs };
    }
    if (fn === "rpc_find_account" || fn === "rpc_reset_pin") {
      return { name: DEMO_DB.member.name };
    }
    if (fn === "rpc_bind_device") return true;
    if (fn === "rpc_upsert_day_log") {
      const idx = DEMO_DB.logs.findIndex((l) => l.date === p.p_date);
      const row = { date: p.p_date, day_type: p.p_day_type, items: p.p_items, totals: p.p_totals, weight: p.p_weight, memo: p.p_memo };
      if (idx >= 0) DEMO_DB.logs[idx] = row; else DEMO_DB.logs.push(row);
      return row;
    }
    if (fn === "rpc_update_profile") {
      Object.assign(DEMO_DB.member, {
        sex: p.p_sex ?? DEMO_DB.member.sex,
        height_cm: p.p_height_cm ?? DEMO_DB.member.height_cm,
        start_weight: p.p_start_weight ?? DEMO_DB.member.start_weight,
        goal_weight: p.p_goal_weight ?? DEMO_DB.member.goal_weight,
        goal_date: p.p_goal_date ?? DEMO_DB.member.goal_date,
        start_date: p.p_start_date ?? DEMO_DB.member.start_date,
        show_weight: p.p_show_weight ?? DEMO_DB.member.show_weight,
        settings: p.p_settings ?? DEMO_DB.member.settings,
      });
      return DEMO_DB.member;
    }
    if (fn === "rpc_get_group_dashboard") {
      const wp = computeWeightProgress();
      const myNick = String(DEMO_DB.member.settings?.nickname || DEMO_DB.member.name).trim();
      return {
        members: [
          {
            id: "m-me", name: myNick, is_me: true, show_weight: DEMO_DB.member.show_weight,
            start_weight: DEMO_DB.member.start_weight, goal_weight: DEMO_DB.member.goal_weight,
            est_current_weight: wp.estCurW, est_lost_kg: r2(wp.estLostKg), progress_pct: r1(wp.pct),
            targets: getTargets(), tdee: getTdee(), logs: Array.from(S.logsMap.values()),
          },
          {
            id: "m-friend", name: "친구", is_me: false, show_weight: false,
            start_weight: null, goal_weight: null, est_current_weight: null,
            est_lost_kg: 0.42, progress_pct: 9.4,
            targets: { train: { kcal: 1650, p: 115, c: 160, f: 50 }, rest: { kcal: 1350, p: 115, c: 105, f: 45 } },
            tdee: { train: 2200, rest: 1750 }, logs: DEMO_DB.friendLogs,
          },
        ],
        cheers: DEMO_DB.cheers.map((c) => ({
          ...c,
          from_name: c.from_member === "m-me" ? myNick : c.from_name,
          to_name: c.to_member === "m-me" ? myNick : c.to_name,
        })),
      };
    }
    if (fn === "rpc_send_cheer") {
      const myNick = String(DEMO_DB.member.settings?.nickname || DEMO_DB.member.name).trim();
      const c = { id: uid8(), from_member: "m-me", from_name: myNick, to_member: p.p_to_member, to_name: p.p_to_member ? "친구" : null, text: p.p_text, created_at: new Date().toISOString() };
      DEMO_DB.cheers.unshift(c);
      return c;
    }
    if (fn === "rpc_switch_group") {
      DEMO_DB.group = { id: "demo-g2", code: String(p.p_new_code || "MM9999").toUpperCase(), name: "함께 달리는 클럽" };
      return { group: DEMO_DB.group, member: DEMO_DB.member };
    }
    if (fn === "rpc_delete_me") {
      return true;
    }
    if (fn === "rpc_get_hot_clubs") {
      return [
        { club_name: "Panopticon 클럽", member_count: 2, week_logs: 12, total_lost_kg: 1.48 },
        { club_name: "여름까지 -10kg", member_count: 3, week_logs: 9, total_lost_kg: 0.95 },
      ];
    }
    return true;
  }

  /* ---------- Persistence Actions ---------- */
  function saveCurrentDay() {
    if (!S.token) return;
    const d = getCurrentDay();
    const t = sum(d.items);
    d.totals = { kcal: r1(t.kcal), p: r1(t.p), c: r1(t.c), f: r1(t.f) };
    S.logsMap.set(S.date, { ...d });

    const payload = {
      p_token: S.token,
      p_date: d.date,
      p_day_type: d.day_type || null,
      p_items: d.items,
      p_totals: d.totals,
      p_weight: d.weight != null ? Number(d.weight) : null,
      p_memo: d.memo || null,
    };
    S.saveChain = S.saveChain
      .then(() => callRpc("rpc_upsert_day_log", payload))
      .then(() => refreshClub(true))
      .catch((e) => toast(e.message || "저장에 실패했어요."));
  }

  async function saveMemberProfile(updates) {
    if (!S.token) return;
    const updated = await callRpc("rpc_update_profile", {
      p_token: S.token,
      p_sex: updates.sex ?? null,
      p_height_cm: updates.height_cm ?? null,
      p_start_weight: updates.start_weight ?? null,
      p_goal_weight: updates.goal_weight ?? null,
      p_goal_date: updates.goal_date ?? null,
      p_start_date: updates.start_date ?? null,
      p_show_weight: updates.show_weight ?? null,
      p_settings: updates.settings ?? null,
    });
    S.member = updated;
    render();
    refreshClub(true);
  }

  async function refreshClub(silent = false) {
    if (!S.token) return;
    try {
      const data = await callRpc("rpc_get_group_dashboard", { p_token: S.token, p_today: ymd(new Date()) });
      S.club = {
        members: Array.isArray(data?.members) ? data.members : [],
        cheers: Array.isArray(data?.cheers) ? data.cheers : [],
      };
      renderClub();
      if (!silent) toast("클럽 정보를 새로고침했어요");
    } catch (e) {
      if (!silent) toast(e.message || "클럽 정보를 불러오지 못했어요");
    }
  }

  /* ---------- Club Metrics Helpers ---------- */
  function calcStreak(logs, todayStr) {
    const loggedDates = new Set(
      (logs || []).filter((l) => Array.isArray(l.items) && l.items.length > 0).map((l) => l.date)
    );
    let cursor = loggedDates.has(todayStr) ? todayStr : shift(todayStr, -1);
    let streak = 0;
    while (loggedDates.has(cursor)) {
      streak++;
      cursor = shift(cursor, -1);
    }
    return streak;
  }

  function calcWeeklyStats(member, todayStr) {
    const weekStart = startOfWeek(todayStr);
    const tdee = {
      train: Number(member.tdee?.train) || DEFAULT_TDEE.train,
      rest: Number(member.tdee?.rest) || DEFAULT_TDEE.rest,
    };
    const targets = {
      train: { ...DEFAULT_TARGETS.train, ...(member.targets?.train || {}) },
      rest: { ...DEFAULT_TARGETS.rest, ...(member.targets?.rest || {}) },
    };
    const bulk = isBulkMember(member);
    let weekDef = 0;
    let loggedDays = 0;
    let compliantDays = 0;

    for (const l of (member.logs || [])) {
      if (!l.date || l.date < weekStart || l.date > todayStr) continue;
      const items = Array.isArray(l.items) ? l.items : [];
      if (!items.length) continue;
      loggedDays++;
      const kcal = Number(l.totals?.kcal ?? sum(items).kcal);
      const dt = l.day_type === "rest" ? "rest" : "train";
      if (bulk ? (kcal >= targets[dt].kcal * 0.95) : (kcal <= targets[dt].kcal * 1.05)) compliantDays++;
      if (l.date < todayStr) {
        weekDef += (dt === "rest" ? tdee.rest : tdee.train) - kcal;
      }
    }
    const weekLostKg = r2(weekDef / KCAL_PER_KG);
    return {
      weekLostKg,
      weekGoalKg: bulk ? r2(-weekLostKg) : weekLostKg,
      compliantDays,
      loggedDays,
    };
  }

  function calcTodayWinner(members, todayStr) {
    const scored = [];
    for (const m of members) {
      const log = (m.logs || []).find((l) => l.date === todayStr && Array.isArray(l.items) && l.items.length > 0);
      if (!log) continue;
      const dt = log.day_type === "rest" ? "rest" : "train";
      const target = m.targets?.[dt] || DEFAULT_TARGETS[dt];
      const kcal = Number(log.totals?.kcal ?? sum(log.items).kcal);
      const p = Number(log.totals?.p ?? sum(log.items).p);
      const kcalErr = Math.abs(kcal - (target.kcal || 1800)) / Math.max(1, target.kcal || 1800);
      const pErr = Math.abs(p - (target.p || 120)) / Math.max(1, target.p || 120);
      const score = kcalErr + pErr;
      scored.push({ member: m, score, kcal, p, target });
    }
    if (!scored.length) return null;
    scored.sort((a, b) => a.score - b.score);
    return scored[0];
  }

  /* ---------- Render ---------- */
  function render() {
    if (!S.member) return;
    const d = getCurrentDay();
    const T = getTargets()[d.day_type || "train"];
    const t = sum(d.items);

    if ($("userBadge")) $("userBadge").textContent = nickOf(S.member);
    $("dateLabel").textContent = prettyDate(S.date);

    // Workout toggle (single clean pill)
    const wtBtn = $("workoutToggle");
    if (wtBtn) {
      const isTrain = d.day_type === "train";
      wtBtn.setAttribute("aria-pressed", String(isTrain));
      const wtTxt = $("workoutToggleText");
      if (wtTxt) wtTxt.textContent = isTrain ? "오늘 운동 완료" : "오늘 운동했어요";
    }

    // Calories & macros
    const bulk = isBulkMember(S.member);
    const kcalPct = T.kcal ? Math.min(100, (t.kcal / T.kcal) * 100) : 0;
    const kcalDiff = Math.round(T.kcal - t.kcal);
    const kcalOver = !bulk && T.kcal > 0 && t.kcal > T.kcal;

    $("kcal").innerHTML = `${fmt(t.kcal)}<small> / ${fmt(T.kcal)} kcal</small>`;
    const remEl = $("kcalRemain");
    if (remEl) {
      if (bulk) {
        remEl.textContent = kcalDiff > 0
          ? `${fmt(kcalDiff)} kcal 더 먹기`
          : "오늘 목표 달성!";
      } else {
        remEl.textContent = kcalOver
          ? `${fmt(Math.abs(kcalDiff))} kcal 초과`
          : kcalDiff === 0
            ? "오늘 목표 달성!"
            : `${fmt(kcalDiff)} kcal 남음`;
      }
      remEl.classList.toggle("is-over", kcalOver);
    }
    const barEl = $("kcalBar");
    if (barEl) {
      barEl.style.width = `${kcalPct}%`;
      barEl.classList.toggle("is-over", kcalOver);
    }

    $("macros").innerHTML = MACROS.map(([k, n]) => {
      const pct = T[k] ? Math.min(100, (t[k] / T[k]) * 100) : 0;
      const ov = T[k] && t[k] > T[k];
      return `<div class="macro"><span class="n">${n}</span><span class="v">${r1(t[k])}g <span>/ ${T[k]}g</span></span><div class="bar macro-${k}${ov ? " is-over" : ""}"><i style="width:${pct}%"></i></div></div>`;
    }).join("");

    if (document.activeElement !== $("weightIn")) $("weightIn").value = d.weight ?? "";
    if (document.activeElement !== $("memoIn")) $("memoIn").value = d.memo ?? "";

    // Meals diary (clean rows, tap to reveal macros & edit)
    const chevDown = `<svg class="chev-row" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>`;
    $("meals").innerHTML = d.items.length
      ? MEALS.filter(([k]) => d.items.some((i) => i.meal === k)).map(([k, n]) => {
        const its = d.items.filter((i) => i.meal === k);
        const mt = sum(its);
        return `<div class="meal"><h3>${n}<span class="num">${fmt(mt.kcal)} kcal</span></h3>${its.map((i) => {
          if (S.editing === i.id) return editRow(i);
          const open = S.openDiaryItem === i.id;
          return `
            <div class="item-wrap${open ? " is-open" : ""}">
              <div class="item">
                <button type="button" class="item-main" data-toggleitem="${esc(i.id)}" aria-expanded="${open}">
                  <span class="nm">${esc(i.name)}<small>${esc(i.label || "")}</small></span>
                  <span class="k">${fmt(i.kcal)} ${chevDown}</span>
                </button>
              </div>
              ${open ? `
                <div class="detail-drawer">
                  <div class="macro-pills num">
                    <div class="macro-pill"><span>단백질</span><b>${r1(i.p)}g</b></div>
                    <div class="macro-pill"><span>탄수화물</span><b>${r1(i.c)}g</b></div>
                    <div class="macro-pill"><span>지방</span><b>${r1(i.f)}g</b></div>
                  </div>
                  <div class="detail-foot">
                    <button type="button" class="detail-edit-btn danger" data-del="${esc(i.id)}">삭제</button>
                    <button type="button" class="detail-edit-btn" data-edit="${esc(i.id)}">수정하기</button>
                  </div>
                </div>
              ` : ""}
            </div>
          `;
        }).join("")}</div>`;
      }).join("")
      : `<div class="empty">아직 기록이 없어요</div>`;

    renderReco();
    renderProgress();
    renderCal();
    renderSettingsForm();
    renderClub();
  }

  function editRow(i) {
    return `<form class="edit form" data-editform="${esc(i.id)}" data-q="${i.q || 1}">
      <label class="half">음식 이름<input id="e_name" value="${esc(i.name)}"></label>
      <label class="half">분량<input id="e_label" value="${esc(i.label || "")}"></label>
      <label class="half">끼니<select id="e_meal">${MEALS.map(([k, n]) => `<option value="${k}"${i.meal === k ? " selected" : ""}>${n}</option>`).join("")}</select></label>
      <label>칼로리<input id="e_kcal" inputmode="decimal" value="${i.kcal}"></label>
      <label>단백질 g<input id="e_p" inputmode="decimal" value="${i.p}"></label>
      <label>탄수화물 g<input id="e_c" inputmode="decimal" value="${i.c}"></label>
      <label>지방 g<input id="e_f" inputmode="decimal" value="${i.f}"></label>
      <div class="actions">
        <button type="button" class="ghost" data-addhalf>분량 +0.5</button>
        <button type="button" class="ghost" data-cancel>취소</button>
        <button class="primary" type="submit">저장</button>
      </div>
    </form>`;
  }

  function getInbody() {
    const raw = S.member?.settings?.inbody;
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((x) => x && x.date && (x.smm != null || x.pbf != null))
      .map((x) => ({
        date: String(x.date).slice(0, 10),
        smm: x.smm != null && x.smm !== "" ? r1(Number(x.smm)) : null,
        pbf: x.pbf != null && x.pbf !== "" ? r1(Number(x.pbf)) : null,
      }))
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  }

  function renderInbody() {
    const statsEl = $("inbodyStats");
    const chartEl = $("inbodyChart");
    const listEl = $("inbodyList");
    const segEl = $("inbodyMetricSeg");
    if (!statsEl || !chartEl || !listEl) return;

    const list = getInbody();
    if (!list.length) {
      statsEl.innerHTML = `<div class="empty">헬스장에서 인바디를 잴 때마다 골격근량과 체지방률을 남겨 보세요</div>`;
      if (segEl) segEl.hidden = true;
      chartEl.innerHTML = "";
      listEl.innerHTML = "";
      return;
    }

    const smmList = list.filter((x) => x.smm != null);
    const pbfList = list.filter((x) => x.pbf != null);
    const latestSmm = smmList.length ? smmList[smmList.length - 1].smm : null;
    const firstSmm = smmList.length > 1 ? smmList[0].smm : null;
    const smmDiff = latestSmm != null && firstSmm != null ? r1(latestSmm - firstSmm) : null;

    const latestPbf = pbfList.length ? pbfList[pbfList.length - 1].pbf : null;
    const firstPbf = pbfList.length > 1 ? pbfList[0].pbf : null;
    const pbfDiff = latestPbf != null && firstPbf != null ? r1(latestPbf - firstPbf) : null;

    const fmtDelta = (d, unit) => {
      if (d == null) return "";
      const sign = d > 0 ? "+" : d < 0 ? "−" : "";
      return `${sign}${Math.abs(d)}${unit}`;
    };

    statsEl.innerHTML = `
      <div class="inbody-tiles num">
        <div class="inbody-tile">
          <span>골격근량</span>
          <b>${latestSmm != null ? `${latestSmm}<small> kg</small>` : "—"}</b>
          ${smmDiff != null ? `<span class="inbody-delta${smmDiff < 0 ? " is-accent" : ""}">${fmtDelta(smmDiff, " kg")}</span>` : ""}
        </div>
        <div class="inbody-tile">
          <span>체지방률</span>
          <b>${latestPbf != null ? `${latestPbf}<small> %</small>` : "—"}</b>
          ${pbfDiff != null ? `<span class="inbody-delta${pbfDiff > 0 ? " is-accent" : ""}">${fmtDelta(pbfDiff, "%")}</span>` : ""}
        </div>
      </div>
    `;

    // Choose metric with >= 2 points if current has < 2
    if (S.inbodyMetric === "smm" && smmList.length < 2 && pbfList.length >= 2) S.inbodyMetric = "pbf";
    if (S.inbodyMetric === "pbf" && pbfList.length < 2 && smmList.length >= 2) S.inbodyMetric = "smm";

    const hasChart = smmList.length >= 2 || pbfList.length >= 2;
    if (segEl) {
      segEl.hidden = !(smmList.length >= 2 && pbfList.length >= 2);
      segEl.querySelectorAll("[data-ibmetric]").forEach((b) => {
        b.setAttribute("aria-pressed", String(b.dataset.ibmetric === S.inbodyMetric));
      });
    }

    const activeList = S.inbodyMetric === "pbf" ? pbfList : smmList;
    if (!hasChart || activeList.length < 2) {
      chartEl.innerHTML = "";
    } else {
      const L = activeList.slice(-30);
      const valOf = (p) => (S.inbodyMetric === "pbf" ? p.pbf : p.smm);
      const W = 380, H = 148, pl = 38, pr = 14, pt = 14, pb = 24;
      const vs = L.map(valOf);
      const lo = Math.floor((Math.min(...vs) - 0.5) * 10) / 10;
      const hi = Math.ceil((Math.max(...vs) + 0.5) * 10) / 10;
      const t0 = new Date(L[0].date + "T00:00").getTime();
      const t1 = new Date(L[L.length - 1].date + "T00:00").getTime() || t0 + 1;
      const X = (dt) => pl + ((new Date(dt + "T00:00").getTime() - t0) / Math.max(1, t1 - t0)) * (W - pl - pr);
      const Y = (v) => pt + ((hi - v) / Math.max(0.1, hi - lo)) * (H - pt - pb);
      const ticks = [lo, (lo + hi) / 2, hi].map((v) => r1(v));
      const path = L.map((p, i) => `${i ? "L" : "M"}${X(p.date).toFixed(1)},${Y(valOf(p)).toFixed(1)}`).join("");
      const area = path + `L${X(L[L.length - 1].date).toFixed(1)},${H - pb}L${X(L[0].date).toFixed(1)},${H - pb}Z`;
      const lab = (dt) => { const [, mm, dd] = dt.split("-").map(Number); return `${mm}/${dd}`; };
      const last = L[L.length - 1];
      const stroke = S.inbodyMetric === "pbf" ? "#E62E2D" : "#111111";

      chartEl.innerHTML = `<svg class="wchart" viewBox="0 0 ${W} ${H}" role="img" aria-label="인바디 추이">
        <defs>
          <linearGradient id="ibAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="${stroke}" stop-opacity="0.16"/>
            <stop offset="100%" stop-color="${stroke}" stop-opacity="0.0"/>
          </linearGradient>
        </defs>
        ${ticks.map((v) => `<line x1="${pl}" x2="${W - pr}" y1="${Y(v)}" y2="${Y(v)}" stroke="#E4E4E7" stroke-width="1" stroke-dasharray="3 3"/><text x="${pl - 8}" y="${Y(v) + 4}" text-anchor="end">${v}</text>`).join("")}
        <path d="${area}" fill="url(#ibAreaGrad)"/>
        <path d="${path}" fill="none" stroke="${stroke}" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"/>
        ${L.map((p) => `<circle cx="${X(p.date)}" cy="${Y(valOf(p))}" r="3" fill="${stroke}"/>`).join("")}
        <circle cx="${X(last.date)}" cy="${Y(valOf(last))}" r="5.2" fill="#FFFFFF" stroke="${stroke}" stroke-width="2.8"/>
        <text x="${pl}" y="${H - 6}">${lab(L[0].date)}</text>
        <text x="${W - pr}" y="${H - 6}" text-anchor="end">${lab(last.date)}</text>
      </svg>`;
    }

    const recent = [...list].reverse().slice(0, 6);
    listEl.innerHTML = recent.map((item) => {
      const parts = [];
      if (item.smm != null) parts.push(`근육 ${item.smm}kg`);
      if (item.pbf != null) parts.push(`체지방 ${item.pbf}%`);
      const [, mm, dd] = item.date.split("-").map(Number);
      return `
        <div class="inbody-row">
          <span class="inbody-row-date num">${mm}/${dd}</span>
          <span class="inbody-row-vals num">
            <span>${parts.join("  ")}</span>
            <button type="button" class="x" data-rminbody="${esc(item.date)}" aria-label="${item.date} 기록 삭제">×</button>
          </span>
        </div>
      `;
    }).join("");
  }

  function renderProgress() {
    const wp = computeWeightProgress();
    const el = $("lostTotal");
    if ($("lossPillLabel")) $("lossPillLabel").textContent = wp.isBulk ? "증량" : "감량";
    // estLostKg > 0 means weight lost (−), estLostKg < 0 means weight gained (+)
    el.innerHTML = `${wp.estLostKg < -0.005 ? "+" : wp.estLostKg > 0.005 ? "−" : ""}${Math.abs(wp.estLostKg).toFixed(2)}<small>kg</small>`;
    const wrongWay = wp.isBulk ? (wp.estLostKg > 0.005) : (wp.estLostKg < -0.005);
    el.style.color = wrongWay ? "var(--red)" : "";

    $("wSub").textContent = wp.weighIns.length ? `기록 ${wp.weighIns.length}회` : `목표 ${S.member.goal_weight}kg`;
    $("wstats").innerHTML = `
      <div><span>현재${wp.isEst ? " (추정)" : ""}</span><b>${wp.estCurW}<small> kg</small></b></div>
      <div><span>${wp.isBulk ? "총 증량" : "총 감량"}</span><b>${(wp.lostFromStart > 0 ? "−" : wp.lostFromStart < 0 ? "+" : "") + Math.abs(wp.lostFromStart)}<small> kg</small></b></div>
      <div><span>목표까지</span><b>${wp.remainKg}<small> kg</small></b></div>
      <div><span>달성률</span><b>${wp.pct < 10 ? r1(wp.pct) : Math.round(wp.pct)}<small> %</small></b></div>
    `;
    renderInbody();

    const list = wp.weighIns;
    if (list.length < 2) { $("wchart").innerHTML = ""; return; }
    const L = list.slice(-60), W = 380, H = 156, pl = 36, pr = 14, pt = 14, pb = 24;
    const ws = L.map((p) => p.w);
    const lo = Math.floor(Math.min(...ws) - 0.5), hi = Math.ceil(Math.max(...ws) + 0.5);
    const t0 = new Date(L[0].date + "T00:00").getTime();
    const t1 = new Date(L[L.length - 1].date + "T00:00").getTime() || t0 + 1;
    const X = (dt) => pl + ((new Date(dt + "T00:00").getTime() - t0) / Math.max(1, t1 - t0)) * (W - pl - pr);
    const Y = (w) => pt + ((hi - w) / Math.max(0.1, hi - lo)) * (H - pt - pb);
    const ticks = [lo, (lo + hi) / 2, hi].map((v) => r1(v));
    const path = L.map((p, i) => `${i ? "L" : "M"}${X(p.date).toFixed(1)},${Y(p.w).toFixed(1)}`).join("");
    const area = path + `L${X(L[L.length - 1].date).toFixed(1)},${H - pb}L${X(L[0].date).toFixed(1)},${H - pb}Z`;
    const lab = (dt) => { const [, mm, dd] = dt.split("-").map(Number); return `${mm}/${dd}`; };
    const last = L[L.length - 1];

    $("wchart").innerHTML = `<svg class="wchart" viewBox="0 0 ${W} ${H}" role="img" aria-label="체중 변화: ${L[0].w}kg → ${last.w}kg">
      <defs>
        <linearGradient id="wAreaGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#E62E2D" stop-opacity="0.18"/>
          <stop offset="100%" stop-color="#E62E2D" stop-opacity="0.0"/>
        </linearGradient>
      </defs>
      ${ticks.map((v) => `<line x1="${pl}" x2="${W - pr}" y1="${Y(v)}" y2="${Y(v)}" stroke="#E4E4E7" stroke-width="1" stroke-dasharray="3 3"/><text x="${pl - 8}" y="${Y(v) + 4}" text-anchor="end">${v}</text>`).join("")}
      <path d="${area}" fill="url(#wAreaGrad)"/>
      <path d="${path}" fill="none" stroke="#E62E2D" stroke-width="2.8" stroke-linejoin="round" stroke-linecap="round"/>
      ${L.map((p) => `<circle cx="${X(p.date)}" cy="${Y(p.w)}" r="3" fill="#E62E2D"/>`).join("")}
      <circle cx="${X(last.date)}" cy="${Y(last.w)}" r="5.5" fill="#FFFFFF" stroke="#E62E2D" stroke-width="3"/>
      <text x="${pl}" y="${H - 6}">${lab(L[0].date)}</text>
      <text x="${W - pr}" y="${H - 6}" text-anchor="end">${lab(last.date)}</text>
    </svg>`;
  }

  function renderCal() {
    const [y, m] = S.calMonth.split("-").map(Number);
    const today = ymd(new Date());
    $("calMonth").textContent = `${y}년 ${MON[m - 1]}`;
    const first = new Date(y, m - 1, 1).getDay();
    const n = new Date(y, m, 0).getDate();
    let cells = WD.split("").map((w) => `<div class="wd">${w}</div>`).join("") + "<div></div>".repeat(first);
    let tr = 0, rs = 0;

    for (let day = 1; day <= n; day++) {
      const ds = `${S.calMonth}-${String(day).padStart(2, "0")}`;
      const h = S.logsMap.get(ds);
      const hasData = h && ((h.items && h.items.length > 0) || h.day_type || h.weight);
      const fut = ds > today;
      const cls = hasData && !fut ? (h.day_type || "logged") : "";
      if (cls === "train") tr++;
      else if (cls === "rest") rs++;
      const kcal = hasData ? (h.totals?.kcal || sum(h.items).kcal) : 0;
      cells += `<button type="button" class="cday ${cls}${fut ? " future" : ""}${ds === S.date ? " sel" : ""}${ds === today ? " today" : ""}" data-go="${ds}" aria-label="${MON[m - 1]} ${day}일"><span class="dn">${day}</span>${kcal ? `<span class="kc">${fmt(kcal)}</span>` : ""}</button>`;
    }
    $("cal").innerHTML = cells;
    $("calSum").textContent = `운동 ${tr}일, 휴식 ${rs}일`;
  }

  function renderClub() {
    if (!S.group) return;
    const todayStr = ymd(new Date());
    const members = S.club.members || [];
    if ($("clubCode")) $("clubCode").textContent = S.group.code;
    $("clubSub").textContent = `${S.group.name ? S.group.name + " " : ""}${members.length}명 참여 중`;

    // Today's winner
    const trophySvg = `<svg class="ic ic-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/></svg>`;
    const flameSvg = `<svg class="ic ic-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2c.5 4-2 6-2 10a4 4 0 0 0 8 0c0-3-2-5-2-8 2 1 5 4 5 9a9 9 0 1 1-18 0c0-4 2.5-7 5-9 .5 2 1.5 3 2 3 0-2 .5-4 2-5z"/></svg>`;
    const winner = calcTodayWinner(members, todayStr);
    if (winner) {
      $("clubWinner").innerHTML = `
        <div>
          <div class="wt">${trophySvg}<span>오늘의 1등</span></div>
          <div class="wn">${esc(nickOf(winner.member))}</div>
        </div>
        <div class="ws num">
          <div>${fmt(winner.kcal)} / ${fmt(winner.target.kcal)} kcal</div>
          <div>단백질 ${r1(winner.p)} / ${winner.target.p}g</div>
        </div>
      `;
    } else {
      $("clubWinner").innerHTML = `
        <div>
          <div class="wt">${trophySvg}<span>오늘의 1등</span></div>
          <div class="wn" style="font-size:17px">아직 오늘 기록이 없어요</div>
        </div>
        <div class="ws">첫 기록을 남겨 보세요</div>
      `;
    }

    // Member progress cards (clean, airy)
    const sorted = [...members].sort((a, b) => (Number(b.progress_pct) || 0) - (Number(a.progress_pct) || 0));
    $("clubMembers").innerHTML = sorted.map((m) => {
      const pct = Math.max(0, Math.min(100, Number(m.progress_pct) || 0));
      const lost = Number(m.est_lost_kg) || 0;
      const streak = calcStreak(m.logs, todayStr);
      const dispName = nickOf(m);
      const weightText = (m.is_me || m.show_weight) && m.est_current_weight != null
        ? `${m.est_current_weight} → ${m.goal_weight}kg`
        : "비공개";
      const streakBadge = streak > 0 ? `<span class="badge good">${flameSvg}${streak}일</span>` : "";
      const lostStr = `${lost > 0 ? "−" : lost < 0 ? "+" : ""}${Math.abs(lost).toFixed(2)}kg`;
      return `
        <button type="button" class="mcard clickable" data-member="${esc(m.id)}">
          <div class="mcard-head">
            <span class="mcard-user">
              <span class="mcard-name">${esc(dispName)}</span>
            </span>
            <span class="mcard-right">${streakBadge}<strong class="mcard-pct num">${pct}%</strong></span>
          </div>
          <div class="pbar"><i style="width:${pct}%"></i></div>
          <div class="mcard-meta num">
            <span>${lostStr}</span>
            <span>${esc(weightText)}</span>
          </div>
        </button>
      `;
    }).join("") || `<div class="empty">아직 참여 멤버가 없어요</div>`;

    // Weekly Leaderboard (minimalist, fair for both cut & bulk)
    const weekStats = members.map((m) => ({
      member: m,
      ...calcWeeklyStats(m, todayStr),
      streak: calcStreak(m.logs, todayStr),
    })).sort((a, b) => (b.weekGoalKg - a.weekGoalKg) || (b.compliantDays - a.compliantDays) || (b.loggedDays - a.loggedDays));

    if ($("lbSub")) $("lbSub").textContent = `${S.group.name ? S.group.name + " " : ""}${members.length}명 순위`;

    $("clubLeaderboard").innerHTML = `
      <div class="card-head">
        <h3>이번 주 순위</h3>
        <span class="head-sub">이번 주</span>
      </div>
      ${weekStats.map((w, idx) => `
        <button type="button" class="lb-row clickable" data-member="${esc(w.member.id)}">
          <div class="lb-rank${idx === 0 ? " top1" : ""}">${idx + 1}</div>
          <div>
            <div><strong>${esc(nickOf(w.member))}</strong></div>
            <div class="lb-sub num">${w.streak > 0 ? `${w.streak}일 연속` : `기록 ${w.loggedDays}일`}</div>
          </div>
          <div class="lb-val num">${w.weekLostKg > 0 ? "−" : w.weekLostKg < 0 ? "+" : ""}${Math.abs(w.weekLostKg).toFixed(2)} kg</div>
        </button>
      `).join("") || `<div class="empty">아직 이번 주 기록이 없어요</div>`}
    `;

    if ($("clubTotalLeaderboard")) {
      const totalSorted = [...members].sort((a, b) =>
        (Number(b.progress_pct) || 0) - (Number(a.progress_pct) || 0) ||
        (Number(b.est_lost_kg) || 0) - (Number(a.est_lost_kg) || 0)
      );
      $("clubTotalLeaderboard").innerHTML = `
        <div class="card-head">
          <h3>누적 달성률 순위</h3>
          <span class="head-sub">전체 기간</span>
        </div>
        ${totalSorted.map((m, idx) => {
          const pct = Math.max(0, Math.min(100, Number(m.progress_pct) || 0));
          const lost = Number(m.est_lost_kg) || 0;
          const lostStr = `${lost > 0 ? "−" : lost < 0 ? "+" : ""}${Math.abs(lost).toFixed(2)} kg`;
          return `
            <button type="button" class="lb-row clickable" data-member="${esc(m.id)}">
              <div class="lb-rank${idx === 0 ? " top1" : ""}">${idx + 1}</div>
              <div>
                <div><strong>${esc(nickOf(m))}</strong></div>
                <div class="lb-sub num">누적 ${lostStr}</div>
              </div>
              <div class="lb-val num">${pct}%</div>
            </button>
          `;
        }).join("") || `<div class="empty">아직 멤버가 없어요</div>`}
      `;
    }

    // Cheer target dropdown
    const prevVal = $("cheerTo").value;
    const others = members.filter((m) => !m.is_me);
    $("cheerTo").innerHTML = `<option value="">클럽 전체</option>` + others.map((m) => `<option value="${esc(m.id)}">${esc(nickOf(m))}에게</option>`).join("");
    if ([...$("cheerTo").options].some((o) => o.value === prevVal)) $("cheerTo").value = prevVal;

    // Cheers feed (1:1 cheers are only visible to sender and receiver)
    const cheers = S.club.cheers || [];
    const myId = S.member?.id;
    $("cheerList").innerHTML = cheers.length
      ? cheers.map((c) => {
        const toMe = c.to_member && c.to_member === myId;
        const target = !c.to_member ? " → 전체" : toMe ? " → 나" : ` → ${esc(c.to_name || "")}`;
        return `
        <div class="cheer-item${c.to_member ? " is-private" : ""}">
          <div class="cheer-meta">
            <span><strong>${esc(c.from_name)}</strong>${target}${c.to_member ? `<em class="cheer-private">둘만 보여요</em>` : ""}</span>
            <span>${relTime(c.created_at)}</span>
          </div>
          <div>${esc(c.text)}</div>
        </div>
      `;
      }).join("")
      : `<div class="empty">아직 응원 메시지가 없어요. 첫 응원을 남겨 보세요!</div>`;
    queueCheerPopups();
  }

  /* ---------- 1:1 Cheer Popup Alerts ---------- */
  const SEEN_CHEERS_KEY = "marry_me_seen_cheers_v1";
  let cheerPopQueue = [];
  let cheerPopOpen = false;

  function loadSeenCheers() {
    try {
      const all = JSON.parse(localStorage.getItem(SEEN_CHEERS_KEY) || "{}");
      return all[S.member?.id] || null;
    } catch { return null; }
  }
  function saveSeenCheers(ids) {
    try {
      const all = JSON.parse(localStorage.getItem(SEEN_CHEERS_KEY) || "{}");
      all[S.member.id] = ids.slice(-100);
      localStorage.setItem(SEEN_CHEERS_KEY, JSON.stringify(all));
    } catch {}
  }

  function queueCheerPopups() {
    if (!S.member?.id || !$("cheerPop")) return;
    const seen = loadSeenCheers() || [];
    const recentLimit = Date.now() - 3 * 86400000;
    const fresh = (S.club.cheers || [])
      .filter((c) => c.to_member === S.member.id && c.from_member !== S.member.id)
      .filter((c) => !seen.includes(String(c.id)) && !cheerPopQueue.some((q) => q.id === c.id))
      .filter((c) => new Date(c.created_at).getTime() >= recentLimit)
      .sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
    if (!fresh.length) return;
    cheerPopQueue.push(...fresh);
    if (!cheerPopOpen) showNextCheerPop();
  }

  function showNextCheerPop() {
    const c = cheerPopQueue.shift();
    const el = $("cheerPop");
    if (!c) {
      cheerPopOpen = false;
      el.classList.remove("is-shown");
      setTimeout(() => { if (!cheerPopOpen) el.hidden = true; }, 250);
      return;
    }
    cheerPopOpen = true;
    $("cheerPopTitle").textContent = `${c.from_name}님이 응원을 보냈어요`;
    $("cheerPopText").textContent = c.text;
    $("cheerPopTime").textContent = relTime(c.created_at);
    $("cheerPopOk").textContent = cheerPopQueue.length ? `다음 응원 보기 (${cheerPopQueue.length})` : "고마워요";
    $("cheerPopOk").dataset.cheerId = String(c.id);
    el.hidden = false;
    el.classList.remove("is-shown");
    void el.offsetWidth;
    el.classList.add("is-shown");
  }

  function ackCheerPop() {
    const id = $("cheerPopOk").dataset.cheerId;
    if (id) {
      const seen = loadSeenCheers() || [];
      if (!seen.includes(id)) saveSeenCheers([...seen, id]);
    }
    showNextCheerPop();
  }

  /* ---------- Rule-Based Meal Recommendations (No AI) ---------- */
  function buildRuleRecommendations() {
    const d = getCurrentDay();
    const T = getTargets()[d.day_type || "train"];
    const t = sum(d.items);
    const left = { kcal: Math.round(T.kcal - t.kcal), p: r1(T.p - t.p), c: r1(T.c - t.c), f: r1(T.f - t.f) };
    const mains = ["b", "l", "d"];
    const cur = S.meal;
    let n = 1, share;
    if (cur === "s") {
      share = Math.min(1, Math.max(0, (T.kcal * 0.15) / Math.max(1, left.kcal)));
    } else {
      n = mains.slice(mains.indexOf(cur)).filter((k) => k === cur || !d.items.some((i) => i.meal === k)).length || 1;
      share = 1 / n;
    }
    const budget = {
      kcal: Math.max(0, Math.round(left.kcal * share)),
      p: Math.max(0, r1(left.p * share)),
    };

    if (budget.kcal < 100) {
      return { budget, n: cur === "s" ? 0 : n, list: [{ name: "물 / 무가당 차 (목표 칼로리 도달)", items: [], kcal: 0, p: 0, c: 0, f: 0 }] };
    }

    const foods = getFoods().filter((f) => Number(f.kcal) > 0);
    const candidates = [];

    // Generate 1-item and 2-item combos from saved foods
    const qtysFor = (f) => (f.name.includes("닭가슴살") ? [1, 2] : [0.5, 1, 1.5, 2]);
    for (let i = 0; i < foods.length; i++) {
      const f1 = foods[i];
      for (const q1 of qtysFor(f1)) {
        const it1 = { name: f1.name, label: `${f1.unit} × ${q1}`, q: q1, kcal: r1(f1.kcal * q1), p: r1(f1.p * q1), c: r1(f1.c * q1), f: r1(f1.f * q1) };
        candidates.push({ items: [it1], kcal: it1.kcal, p: it1.p, c: it1.c, f: it1.f });
        for (let j = i + 1; j < foods.length; j++) {
          const f2 = foods[j];
          for (const q2 of qtysFor(f2)) {
            const it2 = { name: f2.name, label: `${f2.unit} × ${q2}`, q: q2, kcal: r1(f2.kcal * q2), p: r1(f2.p * q2), c: r1(f2.c * q2), f: r1(f2.f * q2) };
            const kcal = r1(it1.kcal + it2.kcal);
            if (kcal > budget.kcal * 1.15) continue;
            candidates.push({
              items: [it1, it2],
              kcal,
              p: r1(it1.p + it2.p),
              c: r1(it1.c + it2.c),
              f: r1(it1.f + it2.f),
            });
          }
        }
      }
    }

    // Score by closeness to kcal budget & protein budget
    const scored = candidates.map((c) => {
      const kErr = Math.abs(c.kcal - budget.kcal) / Math.max(100, budget.kcal);
      const pErr = budget.p > 0 ? Math.abs(c.p - budget.p) / Math.max(10, budget.p) : 0;
      return { ...c, score: kErr * 1.2 + pErr };
    }).sort((a, b) => a.score - b.score);

    // Deduplicate by food name set
    const picked = [];
    const seen = new Set();
    for (const s of scored) {
      const key = s.items.map((x) => x.name).sort().join("+");
      if (seen.has(key)) continue;
      seen.add(key);
      picked.push({
        name: s.items.map((x) => `${x.name} ${x.label}`).join(" + "),
        items: s.items,
        kcal: s.kcal,
        p: s.p,
        c: s.c,
        f: s.f,
      });
      if (picked.length >= 3) break;
    }

    return { budget, n: cur === "s" ? 0 : n, list: picked };
  }

  function renderReco() {
    const el = $("recoList");
    if (!el) return;
    if (!S.reco.length) { el.innerHTML = ""; return; }
    el.innerHTML = `<div class="recohead"><span>${mealName(S.recoMeal)} 추천</span><span class="num">한 끼 ${fmt(S.recoLeft)} kcal${S.recoN ? ` (남은 끼니 ${S.recoN})` : ""}</span></div>` +
      S.reco.map((r, i) => `
        <div class="rcard">
          <div><b>${esc(r.name)}</b></div>
          ${r.items.length ? `<button type="button" class="primary" data-recoadd="${i}">추가</button>` : ""}
          <div class="rm num">${fmt(r.kcal)} kcal / 단 ${r1(r.p)} 탄 ${r1(r.c)} 지 ${r1(r.f)}</div>
        </div>
      `).join("");
  }

  /* ---------- Settings Sheet ---------- */
  function renderSettingsForm() {
    if (!S.member) return;
    if (document.activeElement?.form !== $("targetForm")) {
      if ($("p_goal_mode")) $("p_goal_mode").value = isBulkMember(S.member) ? "bulk" : "cut";
      if ($("p_nickname")) $("p_nickname").value = S.member.settings?.nickname || "";
      $("p_sex").value = S.member.sex || "male";
      $("p_height").value = S.member.height_cm ?? "";
      $("w_start").value = S.member.start_weight ?? "";
      $("w_goal").value = S.member.goal_weight ?? "";
      $("p_start_date").value = S.member.start_date || ymd(new Date());
      $("p_goal_date").value = S.member.goal_date || "";
      $("p_show_weight").checked = !!S.member.show_weight;

      const tdee = getTdee();
      $("tdee_train").value = tdee.train;
      $("tdee_rest").value = tdee.rest;

      const targets = getTargets();
      for (const dt of ["train", "rest"]) {
        for (const k of ["kcal", "p", "c", "f"]) {
          $(`${dt}_${k}`).value = targets[dt][k];
        }
      }
    }

    if ($("flist")) {
      const foods = getFoods();
      $("flist").innerHTML = foods.map((f) => `
        <div class="frow">
          <div>${esc(f.name)} <small>${esc(f.unit)}, ${fmt(f.kcal)} kcal (단 ${f.p} 탄 ${f.c} 지 ${f.f})</small></div>
          <button type="button" class="x" data-rmfood="${esc(f.id)}" aria-label="${esc(f.name)} 삭제">×</button>
        </div>
      `).join("") || `<div class="empty">저장된 음식이 없어요</div>`;
    }

    const disp = nickOf(S.member);
    const loginSuffix = S.member.settings?.nickname && S.member.settings.nickname !== S.member.name
      ? ` (로그인 ID: ${S.member.name})`
      : "";
    $("accountInfo").textContent = `${disp}${loginSuffix} / ${S.group?.name || "클럽"} (${S.group?.code || "—"})`;
  }

  function openSheetEl(el, focusEl) {
    clearTimeout(el._closeT);
    el.hidden = false;
    document.body.style.overflow = "hidden";
    requestAnimationFrame(() => {
      el.classList.add("is-open");
      if (focusEl) focusEl.focus();
    });
  }
  function closeSheetEl(el, returnFocusEl) {
    el.classList.remove("is-open");
    clearTimeout(el._closeT);
    el._closeT = setTimeout(() => {
      el.hidden = true;
      document.body.style.overflow = "";
      if (returnFocusEl) returnFocusEl.focus();
    }, 260);
  }

  function openSettings() {
    renderSettingsForm();
    $("settingsWarn").hidden = true;
    $("deleteAccountWrap")?.classList.remove("is-shown");
    if ($("toggleDeleteBtn")) $("toggleDeleteBtn").hidden = false;
    $("deleteAccountForm")?.reset();
    openSheetEl($("settingsSheet"), $("closeSettings"));
  }
  function closeSettings() {
    closeSheetEl($("settingsSheet"), $("openSettings"));
  }

  /* ---------- Member Read-Only Detail Sheet ---------- */
  function openMemberSheet(memberId) {
    const m = (S.club.members || []).find((x) => x.id === memberId);
    if (!m) return;
    $("memberSheetTitle").textContent = `${nickOf(m)}님의 기록`;

    const todayStr = ymd(new Date());
    const todayLog = (m.logs || []).find((l) => l.date === todayStr);
    const dt = todayLog?.day_type === "rest" ? "rest" : "train";
    const target = m.targets?.[dt] || DEFAULT_TARGETS[dt];
    const items = Array.isArray(todayLog?.items) ? todayLog.items : [];
    const totals = sum(items);

    const recentLogs = (m.logs || []).slice(0, 7);
    const weightInfo = (m.is_me || m.show_weight) && m.est_current_weight != null
      ? `${m.est_current_weight}kg / 목표 ${m.goal_weight}kg`
      : "체중 비공개";

    $("memberSheetBody").innerHTML = `
      <div class="plan-preview" style="margin-bottom:14px">
        <div>진행도 <b>${m.progress_pct}%</b>, 추정 감량 <b>${m.est_lost_kg > 0 ? "−" : m.est_lost_kg < 0 ? "+" : ""}${Math.abs(Number(m.est_lost_kg) || 0).toFixed(2)}kg</b></div>
        <div>${esc(weightInfo)}</div>
      </div>

      <h4 style="margin:0 0 8px;font-size:15px">오늘 식단 (${prettyDate(todayStr)}) ${fmt(totals.kcal)} / ${fmt(target.kcal)} kcal</h4>
      ${items.length
        ? MEALS.filter(([k]) => items.some((i) => i.meal === k)).map(([k, n]) => {
          const its = items.filter((i) => i.meal === k);
          return `<div class="meal"><h3>${n}<span class="num">${fmt(sum(its).kcal)} kcal</span></h3>${its.map((i) =>
            `<div class="item readonly"><div class="nm">${esc(i.name)}<small>${esc(i.label || "")} / 단 ${r1(i.p)} 탄 ${r1(i.c)} 지 ${r1(i.f)}</small></div><span class="k">${fmt(i.kcal)}</span></div>`
          ).join("")}</div>`;
        }).join("")
        : `<div class="empty">오늘 아직 기록이 없어요</div>`
      }

      <div class="sheet-sec">
        <h4>최근 7일 기록</h4>
        ${recentLogs.length
          ? recentLogs.map((l) => {
            const lk = Number(l.totals?.kcal ?? sum(l.items).kcal);
            const ldt = l.day_type === "train" ? "운동" : l.day_type === "rest" ? "휴식" : "미설정";
            return `<div class="shoprow"><span>${prettyDate(l.date)} (${ldt})</span><b class="num">${fmt(lk)} kcal</b></div>`;
          }).join("")
          : `<div class="empty">최근 기록이 없어요</div>`
        }
      </div>
    `;
    openSheetEl($("memberSheet"), $("closeMemberSheet"));
  }
  function closeMemberSheet() {
    closeSheetEl($("memberSheet"));
  }

  /* ---------- Auth UI ---------- */
  async function loadHotClubs(targetElId = "hotClubsList") {
    const el = $(targetElId);
    if (!el) return;
    try {
      const list = await callRpc("rpc_get_hot_clubs", { p_limit: 5, p_today: ymd(new Date()) });
      if (!Array.isArray(list) || !list.length) {
        el.innerHTML = `<div class="empty">아직 활동 중인 클럽이 없어요</div>`;
        return;
      }
      el.innerHTML = list.map((c, idx) => {
        const rankLabel = `${idx + 1}`;
        const lost = Number(c.total_lost_kg) || 0;
        const lostStr = `${lost > 0 ? "−" : lost < 0 ? "+" : ""}${Math.abs(lost).toFixed(2)} kg`;
        return `
          <div class="lb-row">
            <div class="lb-rank${idx === 0 ? " top1" : ""}">${rankLabel}</div>
            <div>
              <div><strong>${esc(c.club_name)}</strong></div>
              <div class="lb-sub num">${c.member_count}명, 최근 7일 기록 ${c.week_logs}회</div>
            </div>
            <div class="lb-val num">${lostStr}</div>
          </div>
        `;
      }).join("");
    } catch {
      el.innerHTML = `<div class="empty">아직 활동 중인 클럽이 없어요</div>`;
    }
  }

  function syncAuthReveals() {
    // Reveal smoothly once the user starts typing, and stay visible while editing (fade out only when cleared)
    const lOk = !!($("l_name")?.value.trim() || $("l_pin")?.value.trim());
    $("loginActionWrap")?.classList.toggle("is-shown", lOk);

    const s1Ok = !!($("s_name")?.value.trim() || $("s_pin")?.value.trim());
    $("step1NextWrap")?.classList.toggle("is-shown", s1Ok);

    const s2Ok = !!($("s_height")?.value.trim() || $("s_weight")?.value.trim() || $("s_goal_weight")?.value.trim());
    $("step2SubmitWrap")?.classList.toggle("is-shown", s2Ok);
  }

  function showAuth(bannerMsg = "") {
    $("appView").hidden = true;
    $("authView").hidden = false;
    const reg = loadDeviceMember();
    if (reg?.name && $("l_name") && !$("l_name").value) $("l_name").value = reg.name;
    if (inviteCodeParam && !reg) {
      S.authTab = "signup";
      S.signupStep = 1;
    } else if (reg) {
      S.authTab = "login";
    }
    if (bannerMsg) {
      $("authBanner").textContent = bannerMsg;
      $("authBanner").hidden = false;
    } else if (inviteCodeParam && !reg) {
      $("authBanner").textContent = "초대 링크로 접속했어요! 가입하면 바로 친구 클럽에 합류돼요.";
      $("authBanner").hidden = false;
    } else {
      $("authBanner").hidden = true;
    }
    setAuthTab(S.authTab);
    syncAuthReveals();
    loadHotClubs();
  }

  function setSignupStep(step) {
    const reg = loadDeviceMember();
    const lockBox = $("deviceLockBox");
    if (reg && !isDemo) {
      if (lockBox) {
        lockBox.hidden = false;
        const desc = $("deviceLockDesc");
        if (desc) desc.textContent = `한 기기당 한 명만 가입할 수 있어요. 기존 계정(${reg.name})으로 로그인해 주세요.`;
      }
      [1, 2].forEach((n) => { const p = $(`signupStep${n}`); if (p) p.hidden = true; });
      return;
    }
    if (lockBox) lockBox.hidden = true;

    S.signupStep = Math.max(1, Math.min(2, step));
    [1, 2].forEach((n) => {
      const pane = $(`signupStep${n}`);
      if (!pane) return;
      const show = S.signupStep === n;
      pane.hidden = !show;
      pane.classList.remove("step-enter");
      if (show) { void pane.offsetWidth; pane.classList.add("step-enter"); }
    });
    if (S.signupStep === 2) {
      if (!$("s_goal_date").value) $("s_goal_date").value = shift(ymd(new Date()), 90);
      if ($("signupSubmit")) $("signupSubmit").textContent = inviteCodeParam ? "클럽 합류하고 시작하기" : "시작하기";
      updateSignupPreview();
    }
    syncAuthReveals();
  }

  function setTab(tab) {
    S.tab = tab || "home";
    document.querySelectorAll("[data-tabpanel]").forEach((p) => {
      const active = p.dataset.tabpanel === S.tab;
      p.hidden = !active;
      p.classList.remove("tab-enter");
      if (active) { void p.offsetWidth; p.classList.add("tab-enter"); }
    });
    document.querySelectorAll("#bottomNav [data-tab]").forEach((b) => {
      if (b.dataset.tab === S.tab) b.setAttribute("aria-current", "page");
      else b.removeAttribute("aria-current");
    });
    const navBar = $("dateNavBar");
    if (navBar) navBar.hidden = S.tab !== "home";
    if (S.tab === "leaderboard") {
      refreshClub(true);
      loadHotClubs("globalHotClubs");
    }
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  function showApp() {
    $("authView").hidden = true;
    $("appView").hidden = false;
    setTab(S.tab);
    render();
    initInstallBanner();
  }

  function setAuthTab(tab) {
    S.authTab = tab === "signup" ? "signup" : "login";
    $("authTabs").querySelectorAll("[data-authtab]").forEach((b) => {
      b.setAttribute("aria-pressed", String(b.dataset.authtab === S.authTab));
    });
    const isLogin = S.authTab === "login";
    $("loginForm").hidden = !isLogin;
    $("signupForm").hidden = isLogin;
    if ($("recoverForm")) $("recoverForm").hidden = true;
    if ($("authTabs")) $("authTabs").hidden = false;
    if (!isLogin) {
      setSignupStep(S.signupStep || 1);
    }
    syncAuthReveals();
  }

  function updateSignupPreview() {
    const h = num($("s_height").value);
    const sw = num($("s_weight").value);
    const gw = num($("s_goal_weight").value);
    const gd = $("s_goal_date").value;
    if (!h || !sw || !gw || !gd) {
      $("signupPreview").hidden = true;
      $("signupWarn").hidden = true;
      return;
    }
    const plan = calcPlan({
      sex: $("s_sex").value,
      heightCm: h,
      startWeight: sw,
      goalWeight: gw,
      startDate: ymd(new Date()),
      goalDate: gd,
      goalMode: S.signupGoalMode,
    });
    $("signupPreview").hidden = false;
    $("signupPreview").innerHTML = `
      <div><b>${plan.isBulk ? "벌크업 플랜" : "다이어트 플랜"}</b> (BMR 약 ${fmt(plan.bmr)} kcal, ${plan.days}일)</div>
      <div>운동한 날 목표: <b>${fmt(plan.targets.train.kcal)} kcal</b> (단 ${plan.targets.train.p}g / 탄 ${plan.targets.train.c}g / 지 ${plan.targets.train.f}g)</div>
      <div>쉬는 날 목표: <b>${fmt(plan.targets.rest.kcal)} kcal</b> (단 ${plan.targets.rest.p}g / 탄 ${plan.targets.rest.c}g / 지 ${plan.targets.rest.f}g)</div>
    `;
    if (plan.warnings.length) {
      $("signupWarn").textContent = plan.warnings.join(" ");
      $("signupWarn").hidden = false;
    } else {
      $("signupWarn").hidden = true;
    }
  }

  /* ---------- Hydrate Session ---------- */
  async function loadMe(token) {
    const data = await callRpc("rpc_get_me", { p_token: token });
    S.token = token;
    S.group = data.group;
    S.member = data.member;
    S.logsMap = new Map();
    for (const l of (data.logs || [])) {
      S.logsMap.set(l.date, {
        date: l.date,
        day_type: l.day_type || null,
        items: Array.isArray(l.items) ? l.items : [],
        totals: l.totals || sum(l.items),
        weight: l.weight != null ? Number(l.weight) : null,
        memo: l.memo || "",
      });
    }
    showApp();
    refreshClub(true);
  }

  /* ---------- Event Listeners ---------- */
  $("authTabs").addEventListener("click", (e) => {
    const b = e.target.closest("[data-authtab]");
    if (b) {
      if (b.dataset.authtab === "signup") S.signupStep = 1;
      setAuthTab(b.dataset.authtab);
    }
  });

  if ($("goLoginFromLock")) {
    $("goLoginFromLock").onclick = () => setAuthTab("login");
  }
  if ($("step1Next")) {
    $("step1Next").onclick = () => {
      const name = $("s_name").value.trim();
      const pin = $("s_pin").value.trim();
      if (!name || !/^\d{4,6}$/.test(pin)) {
        toast("닉네임과 비밀번호(숫자 4~6자리)를 입력해 주세요");
        return;
      }
      setSignupStep(2);
    };
  }
  if ($("step2Back")) $("step2Back").onclick = () => setSignupStep(1);

  ["l_name", "l_pin", "s_name", "s_pin"].forEach((id) => {
    $(id)?.addEventListener("input", syncAuthReveals);
    $(id)?.addEventListener("change", syncAuthReveals);
  });

  if ($("goalModeCards")) {
    $("goalModeCards").addEventListener("click", (e) => {
      const b = e.target.closest("[data-goalmode]");
      if (!b) return;
      S.signupGoalMode = b.dataset.goalmode === "bulk" ? "bulk" : "cut";
      $("goalModeCards").querySelectorAll("[data-goalmode]").forEach((btn) => {
        btn.setAttribute("aria-pressed", String(btn.dataset.goalmode === S.signupGoalMode));
      });
      updateSignupPreview();
    });
  }

  ["s_sex", "s_height", "s_weight", "s_goal_weight", "s_goal_date"].forEach((id) => {
    $(id).addEventListener("input", () => { updateSignupPreview(); syncAuthReveals(); });
    $(id).addEventListener("change", () => { updateSignupPreview(); syncAuthReveals(); });
  });

  $("loginForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = $("l_name").value.trim();
    const pin = $("l_pin").value.trim();
    if (!name || !/^\d{4,6}$/.test(pin)) {
      toast("닉네임과 비밀번호(숫자 4~6자리)를 확인해 주세요");
      return;
    }
    const btn = $("loginSubmit");
    btn.disabled = true;
    try {
      const pinHash = await hashPin(name, pin);
      const lastCode = loadDeviceMember()?.code || loadLastCode() || "";
      const legacyHash = lastCode ? await hashPinLegacy(lastCode, name, pin) : null;
      const res = await callRpc("rpc_login", {
        p_name: name,
        p_pin_hash: pinHash,
        p_legacy_pin_hash: legacyHash,
      });
      const code = res.group?.code || lastCode;
      saveSession(res.token, code);
      saveDeviceMember({ name: res.member?.name || name, code });
      const devId = getDeviceId();
      if (devId) callRpc("rpc_bind_device", { p_token: res.token, p_device_id: devId }).catch(() => {});
      await loadMe(res.token);
      toast(`${nickOf(S.member)}님, 환영해요!`);
    } catch (err) {
      if (err.message === "SCHEMA_MISSING") {
        showAuth("Supabase SQL Editor에서 schema.sql을 먼저 실행해 주세요.");
      } else {
        toast(err.message || "로그인에 실패했어요");
      }
    } finally {
      btn.disabled = false;
    }
  });

  /* ---------- Find Nickname / Reset Password (device-bound) ---------- */
  let recoverMode = "id";
  let recoverName = "";

  function closeRecover() {
    $("recoverForm").hidden = true;
    $("authTabs").hidden = false;
    $("loginForm").hidden = false;
    $("recoverForm").reset();
    syncAuthReveals();
  }

  async function openRecover(mode) {
    recoverMode = mode === "pw" ? "pw" : "id";
    recoverName = "";
    $("authTabs").hidden = true;
    $("loginForm").hidden = true;
    $("signupForm").hidden = true;
    const form = $("recoverForm");
    form.reset();
    form.hidden = false;
    form.classList.remove("step-enter");
    void form.offsetWidth;
    form.classList.add("step-enter");
    $("recoverTitle").textContent = recoverMode === "pw" ? "비밀번호 찾기" : "아이디 찾기";
    $("recoverDesc").textContent = "찾는 중이에요";
    $("recoverResult").hidden = true;
    $("recoverPwBox").hidden = true;
    $("recoverSubmit").hidden = true;

    try {
      const res = await callRpc("rpc_find_account", { p_device_id: getDeviceId() });
      recoverName = res?.name || "";
    } catch (err) {
      if (err.message === "SCHEMA_MISSING") recoverName = loadDeviceMember()?.name || "";
    }

    if (!recoverName) {
      $("recoverDesc").textContent = "이 휴대폰으로 가입된 계정을 찾지 못했어요. 가입할 때 쓴 휴대폰과 브라우저에서 다시 시도해 주세요.";
      return;
    }
    $("recoverName").textContent = recoverName;
    $("recoverResult").hidden = false;
    $("recoverSubmit").hidden = false;
    if (recoverMode === "pw") {
      $("recoverDesc").textContent = "새 비밀번호를 정해 주세요";
      $("recoverPwBox").hidden = false;
      $("recoverSubmit").textContent = "비밀번호 바꾸기";
      setTimeout(() => $("r_pin")?.focus(), 80);
    } else {
      $("recoverDesc").textContent = "가입할 때 쓴 이 휴대폰에서 찾았어요";
      $("recoverSubmit").textContent = "이 닉네임으로 로그인";
    }
  }

  document.querySelectorAll("[data-findmode]").forEach((b) => {
    b.addEventListener("click", () => openRecover(b.dataset.findmode));
  });
  $("recoverBack").onclick = closeRecover;

  $("recoverForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!recoverName) return;
    if (recoverMode === "id") {
      closeRecover();
      $("l_name").value = recoverName;
      $("l_pin").value = "";
      syncAuthReveals();
      $("l_pin").focus();
      return;
    }
    const pin = $("r_pin").value.trim();
    const pin2 = $("r_pin2").value.trim();
    if (!/^\d{4,6}$/.test(pin)) {
      toast("비밀번호는 숫자 4~6자리로 정해 주세요");
      return;
    }
    if (pin !== pin2) {
      toast("비밀번호가 서로 달라요");
      return;
    }
    const btn = $("recoverSubmit");
    btn.disabled = true;
    try {
      const newHash = await hashPin(recoverName, pin);
      await callRpc("rpc_reset_pin", { p_device_id: getDeviceId(), p_new_pin_hash: newHash });
      closeRecover();
      $("l_name").value = recoverName;
      $("l_pin").value = "";
      syncAuthReveals();
      $("l_pin").focus();
      toast("비밀번호를 바꿨어요. 새 비밀번호로 로그인해 주세요");
    } catch (err) {
      if (err.message === "SCHEMA_MISSING") {
        toast("Supabase SQL Editor에서 schema.sql을 한 번 더 실행해 주세요");
      } else {
        toast(err.message || "비밀번호 변경에 실패했어요");
      }
    } finally {
      btn.disabled = false;
    }
  });

  $("signupForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const existingReg = loadDeviceMember();
    if (existingReg && !isDemo) {
      toast(`이 기기에는 이미 ${existingReg.name} 계정으로 가입되어 있어요`);
      setAuthTab("login");
      return;
    }
    const isJoin = !!inviteCodeParam;
    const code = isJoin ? inviteCodeParam : genGroupCode();
    const name = $("s_name").value.trim();
    const pin = $("s_pin").value.trim();
    const sex = $("s_sex").value;
    const heightCm = num($("s_height").value);
    const startWeight = num($("s_weight").value);
    const goalWeight = num($("s_goal_weight").value);
    const goalDate = $("s_goal_date").value;
    const startDate = ymd(new Date());
    const showWeight = false;

    if (!code || !name || !/^\d{4,6}$/.test(pin)) {
      toast("닉네임과 비밀번호(숫자 4~6자리)를 입력해 주세요");
      setSignupStep(1);
      return;
    }
    if (heightCm < 100 || heightCm > 250 || startWeight < 30 || startWeight > 300 || goalWeight < 30 || goalWeight > 300) {
      toast("키와 체중을 정확히 입력해 주세요");
      return;
    }
    if (!goalDate) {
      toast("목표 기한을 선택해 주세요");
      return;
    }

    if (S.signupGoalMode === "cut" && goalWeight > startWeight) {
      toast("다이어트 목표는 목표 체중이 현재 체중보다 낮아야 해요. 벌크업을 원하시면 위에서 벌크업을 선택해 주세요");
      return;
    }
    if (S.signupGoalMode === "bulk" && goalWeight < startWeight) {
      toast("벌크업 목표는 목표 체중이 현재 체중보다 높아야 해요. 다이어트를 원하시면 위에서 다이어트를 선택해 주세요");
      return;
    }

    const plan = calcPlan({ sex, heightCm, startWeight, goalWeight, startDate, goalDate, goalMode: S.signupGoalMode });
    const settings = {
      goal_mode: S.signupGoalMode,
      foods: DEFAULT_FOODS.slice(),
      targets: plan.targets,
      tdee: plan.tdee,
    };

    const btn = $("signupSubmit");
    btn.disabled = true;
    try {
      const pinHash = await hashPin(name, pin);
      const rpcName = isJoin ? "rpc_join_group" : "rpc_create_group";
      const deviceId = getDeviceId();
      const basePayload = {
        p_code: code,
        p_name: name,
        p_pin_hash: pinHash,
        p_sex: sex,
        p_height_cm: r1(heightCm),
        p_start_weight: r1(startWeight),
        p_goal_weight: r1(goalWeight),
        p_goal_date: goalDate,
        p_start_date: startDate,
        p_show_weight: showWeight,
        p_settings: settings,
      };
      if (!isJoin) basePayload.p_club_name = S.signupGoalMode === "bulk" ? `${name}의 벌크업` : `${name}의 다이어트`;

      let res;
      try {
        res = await callRpc(rpcName, deviceId ? { ...basePayload, p_device_id: deviceId } : basePayload);
      } catch (rpcErr) {
        // Fallback cleanly if Supabase schema.sql hasn't been re-run with p_device_id yet
        if (rpcErr.message === "SCHEMA_MISSING" && deviceId) {
          res = await callRpc(rpcName, basePayload);
        } else {
          throw rpcErr;
        }
      }
      const finalCode = res.group?.code || code;
      saveSession(res.token, finalCode);
      saveDeviceMember({ name, code: finalCode });
      await loadMe(res.token);
      toast(isJoin ? "클럽에 참여했어요!" : "시작할 준비가 끝났어요!");
    } catch (err) {
      if (err.message === "SCHEMA_MISSING") {
        showAuth("Supabase에 schema.sql을 먼저 실행해 주세요.");
      } else {
        toast(err.message || "가입에 실패했어요");
      }
    } finally {
      btn.disabled = false;
    }
  });

  function go(dateStr) {
    S.date = dateStr;
    S.calMonth = dateStr.slice(0, 7);
    S.sel = null;
    S.editing = null;
    S.reco = [];
    render();
  }

  function addItems(list, msg) {
    const d = getCurrentDay();
    d.items = [...d.items, ...list.map((it) => ({ id: uid8(), meal: S.meal, ...it }))];
    S.logsMap.set(S.date, d);
    saveCurrentDay();
    render();
    toast(msg);
  }

  document.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    const d = b.dataset;

    if (d.tab) {
      setTab(d.tab);
    } else if (d.meal) {
      S.meal = d.meal;
      S.reco = [];
      render();
    } else if (d.food) {
      S.sel = S.sel === d.food ? null : d.food;
      S.qty = 1;
      render();
    } else if (d.homemeal) {
      S.openHomeMeal = S.openHomeMeal === d.homemeal ? null : d.homemeal;
      render();
    } else if (d.homeedit) {
      S.editing = d.homeedit;
      S.openDiaryItem = null;
      setTab("diet");
      render();
      setTimeout(() => {
        $("meals")?.scrollIntoView({ behavior: "smooth", block: "center" });
        $("e_kcal")?.focus();
      }, 60);
    } else if (d.toggleitem) {
      S.openDiaryItem = S.openDiaryItem === d.toggleitem ? null : d.toggleitem;
      render();
    } else if (d.del) {
      const day = getCurrentDay();
      day.items = day.items.filter((i) => i.id !== d.del);
      if (S.editing === d.del) S.editing = null;
      if (S.openDiaryItem === d.del) S.openDiaryItem = null;
      S.logsMap.set(S.date, day);
      saveCurrentDay();
      render();
    } else if (d.edit) {
      S.openDiaryItem = null;
      S.editing = d.edit;
      render();
      $("e_kcal")?.focus();
    } else if ("cancel" in d) {
      S.editing = null;
      render();
    } else if ("addhalf" in d) {
      const form = b.closest("[data-editform]");
      const q = +form.dataset.q || 1;
      const nq = r1(q + 0.5);
      for (const f of ["kcal", "p", "c", "f"]) {
        const el = $("e_" + f);
        el.value = r1((num(el.value) / q) * nq);
      }
      const lb = $("e_label");
      const base = lb.value.replace(/\s*×\s*[\d.]+$/, "").trim() || "1개";
      lb.value = `${base} × ${nq}`;
      form.dataset.q = nq;
    } else if (d.go) {
      go(d.go);
      setTab("home");
      toast(`${prettyDate(d.go)} 기록으로 이동했어요`);
    } else if (d.dt) {
      const day = getCurrentDay();
      if (day.day_type !== d.dt) {
        day.day_type = d.dt;
        S.logsMap.set(S.date, day);
        saveCurrentDay();
        render();
      }
    } else if (d.rmfood) {
      const nextFoods = getFoods().filter((f) => f.id !== d.rmfood);
      if (S.sel === d.rmfood) S.sel = null;
      const nextSettings = { ...(S.member.settings || {}), foods: nextFoods };
      S.member.settings = nextSettings;
      render();
      saveMemberProfile({ settings: nextSettings }).catch((err) => toast(err.message));
    } else if (d.recoadd != null) {
      const r = S.reco[+d.recoadd];
      if (!r || !r.items.length) return;
      const prevMeal = S.meal;
      S.meal = S.recoMeal || prevMeal;
      addItems(r.items, `${r.name} 추가했어요`);
      S.meal = prevMeal;
      S.reco = [];
      renderReco();
    } else if (d.ibmetric) {
      S.inbodyMetric = d.ibmetric === "pbf" ? "pbf" : "smm";
      renderInbody();
    } else if (d.rminbody) {
      const nextList = getInbody().filter((x) => x.date !== d.rminbody);
      const nextSettings = { ...(S.member.settings || {}), inbody: nextList };
      S.member.settings = nextSettings;
      renderInbody();
      saveMemberProfile({ settings: nextSettings }).catch((err) => toast(err.message));
    } else if (d.member) {
      openMemberSheet(d.member);
    }
  });

  document.addEventListener("submit", (e) => {
    const f = e.target.closest("[data-editform]");
    if (!f) return;
    e.preventDefault();
    const id = f.dataset.editform;
    const day = getCurrentDay();
    day.items = day.items.map((i) => i.id !== id ? i : {
      ...i,
      name: $("e_name").value.trim() || i.name,
      label: $("e_label").value.trim(),
      q: +f.dataset.q || 1,
      meal: $("e_meal").value,
      kcal: r1(num($("e_kcal").value)),
      p: r1(num($("e_p").value)),
      c: r1(num($("e_c").value)),
      f: r1(num($("e_f").value)),
    });
    S.editing = null;
    S.logsMap.set(S.date, day);
    saveCurrentDay();
    render();
    toast("수정했어요");
  });

  $("prev").onclick = () => go(shift(S.date, -1));
  $("next").onclick = () => go(shift(S.date, 1));
  $("calPrev").onclick = () => {
    const [y, m] = S.calMonth.split("-").map(Number);
    S.calMonth = ymd(new Date(y, m - 2, 1)).slice(0, 7);
    renderCal();
  };
  $("calNext").onclick = () => {
    const [y, m] = S.calMonth.split("-").map(Number);
    S.calMonth = ymd(new Date(y, m, 1)).slice(0, 7);
    renderCal();
  };

  if ($("workoutToggle")) {
    $("workoutToggle").onclick = () => {
      const day = getCurrentDay();
      day.day_type = day.day_type === "train" ? "rest" : "train";
      S.logsMap.set(S.date, day);
      saveCurrentDay();
      render();
    };
  }

  // InBody record toggle & form
  const setInbodyOpen = (open) => {
    $("inbodyFormWrap")?.classList.toggle("is-shown", open);
    if ($("toggleInbodyBtn")) $("toggleInbodyBtn").hidden = open;
    if (open) {
      if ($("ib_date") && !$("ib_date").value) $("ib_date").value = ymd(new Date());
      $("ib_smm")?.focus();
    }
  };
  if ($("toggleInbodyBtn")) $("toggleInbodyBtn").onclick = () => setInbodyOpen(true);
  if ($("cancelInbodyBtn")) $("cancelInbodyBtn").onclick = () => {
    $("inbodyForm")?.reset();
    setInbodyOpen(false);
  };
  if ($("inbodyForm")) {
    $("inbodyForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const date = ($("ib_date")?.value || ymd(new Date())).slice(0, 10);
      const smmRaw = $("ib_smm")?.value.trim() || "";
      const pbfRaw = $("ib_pbf")?.value.trim() || "";
      const smm = smmRaw !== "" ? num(smmRaw) : null;
      const pbf = pbfRaw !== "" ? num(pbfRaw) : null;
      if (smm == null && pbf == null) {
        toast("골격근량 또는 체지방률을 입력해 주세요");
        return;
      }
      if (smm != null && (smm < 5 || smm > 100)) {
        toast("골격근량을 kg 단위로 확인해 주세요");
        return;
      }
      if (pbf != null && (pbf < 2 || pbf > 70)) {
        toast("체지방률을 % 단위로 확인해 주세요");
        return;
      }
      const nextList = getInbody().filter((x) => x.date !== date);
      nextList.push({ date, smm: smm != null ? r1(smm) : null, pbf: pbf != null ? r1(pbf) : null });
      nextList.sort((a, b) => (a.date < b.date ? -1 : 1));
      const nextSettings = { ...(S.member.settings || {}), inbody: nextList };
      S.member.settings = nextSettings;
      $("inbodyForm").reset();
      setInbodyOpen(false);
      renderInbody();
      try {
        await saveMemberProfile({ settings: nextSettings });
        toast("인바디 기록을 저장했어요");
      } catch (err) {
        toast(err.message || "저장에 실패했어요");
      }
    });
  }

  $("weightIn").addEventListener("change", (e) => {
    const day = getCurrentDay();
    const raw = e.target.value.trim();
    if (raw === "") {
      day.weight = null;
    } else {
      const v = num(raw);
      if (v < 30 || v > 300) {
        toast("체중을 kg 단위로 입력해 주세요");
        e.target.value = day.weight ?? "";
        return;
      }
      day.weight = r1(v);
    }
    S.logsMap.set(S.date, day);
    saveCurrentDay();
    render();
    if (day.weight) toast(`${day.weight} kg 저장했어요`);
  });

  $("memoIn").addEventListener("change", (e) => {
    const day = getCurrentDay();
    day.memo = e.target.value.trim();
    S.logsMap.set(S.date, day);
    saveCurrentDay();
    toast("메모를 저장했어요");
  });

  $("customForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const name = $("cName").value.trim();
    const kcal = num($("cKcal").value);
    if (!name || !kcal) { toast("이름과 칼로리를 입력해 주세요"); return; }
    const unit = $("cUnit").value.trim() || "1인분";
    const p = num($("cP").value), c = num($("cC").value), f = num($("cF").value);
    addItems([{ name, label: unit, q: 1, kcal: r1(kcal), p: r1(p), c: r1(c), f: r1(f) }], `${name} 추가했어요`);
    e.target.reset();
    $("cUnit").value = "1인분";
    if ($("quickAdd")) $("quickAdd").open = false;
  });

  /* ---------- AI Natural-Language & Voice Meal Logging ---------- */
  const DEMO_EXTRA_FOODS = [
    { keys: ["아메리카노", "아아", "커피"], name: "아메리카노", unit: "1잔", kcal: 10, p: 0.3, c: 2, f: 0 },
    { keys: ["라떼", "카페라떼"], name: "카페라떼", unit: "1잔", kcal: 165, p: 8, c: 16, f: 7.5 },
    { keys: ["제육덮밥", "제육"], name: "제육덮밥", unit: "1그릇", kcal: 720, p: 32, c: 88, f: 24 },
    { keys: ["김치찌개"], name: "김치찌개", unit: "1인분", kcal: 340, p: 18, c: 16, f: 22 },
    { keys: ["샐러드"], name: "닭가슴살 샐러드", unit: "1팩", kcal: 240, p: 24, c: 16, f: 8 },
    { keys: ["계란후라이", "계란프라이", "달걀후라이"], name: "계란후라이", unit: "1개", kcal: 110, p: 6.5, c: 0.6, f: 9 },
    { keys: ["삼겹살"], name: "삼겹살", unit: "1인분 (150g)", kcal: 495, p: 25, c: 0, f: 43 },
    { keys: ["샌드위치"], name: "샌드위치", unit: "1개", kcal: 350, p: 15, c: 42, f: 13 },
    { keys: ["고구마"], name: "군고구마", unit: "1개 (150g)", kcal: 195, p: 2.4, c: 46, f: 0.3 },
    { keys: ["라면"], name: "라면", unit: "1봉", kcal: 500, p: 10, c: 78, f: 16 },
  ];

  function extractQtyFromSnippet(snippet) {
    if (/반\s*(개|그릇|공기|팩|컵|잔|봉|인분)?/.test(snippet)) return 0.5;
    const mNum = snippet.match(/(\d+(?:\.\d+)?)\s*(개|팩|그릇|공기|컵|잔|스쿱|인분|봉|알)?/);
    if (mNum) return Math.max(0.25, Math.min(20, parseFloat(mNum[1])));
    if (/(세\s*개|셋|세\s*팩|세\s*잔)/.test(snippet)) return 3;
    if (/(두\s*개|둘|두\s*팩|두\s*잔|두\s*알)/.test(snippet)) return 2;
    return 1;
  }

  function demoParseMeal(text, fromVoice) {
    const raw = (text || "").trim() || (fromVoice ? "점심에 닭가슴살 2팩이랑 햇반 하나, 아메리카노 먹었어" : "");
    let inferredMeal = S.meal;
    if (raw.includes("아침")) inferredMeal = "b";
    else if (raw.includes("점심")) inferredMeal = "l";
    else if (raw.includes("저녁")) inferredMeal = "d";
    else if (raw.includes("간식") || raw.includes("야식")) inferredMeal = "s";

    const items = [];
    let remaining = raw;
    const pool = [
      ...DEMO_EXTRA_FOODS.flatMap((ex) => ex.keys.map((k) => ({ key: k, name: ex.name, unit: ex.unit, kcal: ex.kcal, p: ex.p, c: ex.c, f: ex.f }))),
      ...getFoods().map((f) => ({ key: f.name, name: f.name, unit: f.unit, kcal: f.kcal, p: f.p, c: f.c, f: f.f })),
    ].sort((a, b) => b.key.length - a.key.length);

    const matchedNames = new Set();
    for (const cand of pool) {
      if (matchedNames.has(cand.name)) continue;
      const idx = remaining.indexOf(cand.key);
      if (idx < 0) continue;
      const snippet = remaining.slice(idx, idx + cand.key.length + 10);
      const q = extractQtyFromSnippet(snippet);
      items.push({
        meal: inferredMeal,
        name: cand.name,
        label: q === 0.5 ? `반 ${cand.unit.replace(/^1/, "")}` : q === 1 ? cand.unit : `${cand.unit} × ${q}`,
        kcal: Math.round(cand.kcal * q),
        p: r1(cand.p * q),
        c: r1(cand.c * q),
        f: r1(cand.f * q),
      });
      matchedNames.add(cand.name);
      remaining = remaining.slice(0, idx) + " ".repeat(cand.key.length) + remaining.slice(idx + cand.key.length);
    }

    if (!items.length && raw) {
      items.push({
        meal: inferredMeal,
        name: raw.slice(0, 20),
        label: "1인분 (추정)",
        kcal: 420,
        p: 22,
        c: 48,
        f: 14,
      });
    }
    return { transcript: raw, items };
  }

  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const s = String(reader.result || "");
        const comma = s.indexOf(",");
        resolve(comma >= 0 ? s.slice(comma + 1) : s);
      };
      reader.onerror = () => reject(new Error("음성 파일을 읽지 못했어요"));
      reader.readAsDataURL(blob);
    });
  }

  let aiAbortCtrl = null;

  async function callParseMealEdge({ text = "", audioBase64 = "", mimeType = "" }) {
    if (isDemo) {
      await new Promise((r) => setTimeout(r, 350));
      return demoParseMeal(text, !!audioBase64);
    }
    if (!hasSupabaseConfig) {
      throw new Error("Supabase 설정을 먼저 확인해 주세요");
    }
    const url = `${CFG.SUPABASE_URL.replace(/\/$/, "")}/functions/v1/parse-meal`;
    aiAbortCtrl = new AbortController();
    const timer = setTimeout(() => aiAbortCtrl?.abort("timeout"), 20000);
    let res;
    try {
      res = await fetch(url, {
        method: "POST",
        signal: aiAbortCtrl.signal,
        headers: {
          "Content-Type": "application/json",
          apikey: CFG.SUPABASE_ANON_KEY,
          Authorization: `Bearer ${CFG.SUPABASE_ANON_KEY}`,
        },
        body: JSON.stringify({
          token: S.token,
          text,
          audioBase64,
          mimeType,
          defaultMeal: S.meal,
          foods: getFoods(),
        }),
      });
    } catch (err) {
      if (err?.name === "AbortError") {
        throw new Error(aiAbortCtrl?.signal?.reason === "user"
          ? "분석을 취소했어요"
          : "응답이 너무 오래 걸려요. 다시 한 번 눌러 주세요");
      }
      throw new Error("네트워크 연결을 확인해 주세요");
    } finally {
      clearTimeout(timer);
      aiAbortCtrl = null;
    }

    if (res.status === 404) {
      throw new Error("AI 분석 서버(parse-meal)가 아직 배포되지 않았어요. README 안내를 참고해 주세요");
    }
    let data = null;
    try { data = await res.json(); } catch {}
    if (!res.ok) {
      throw new Error(data?.error || "AI 식단 분석에 실패했어요");
    }
    return data;
  }

  function renderAiPreview() {
    const box = $("aiPreview");
    if (!box) return;
    if (!S.aiItems.length) {
      box.hidden = true;
      box.innerHTML = "";
      return;
    }
    const checkedCount = S.aiItems.filter((x) => x.checked).length;
    box.hidden = false;
    box.innerHTML = `
      ${S.aiTranscript ? `<div class="ai-transcript">"${esc(S.aiTranscript)}"</div>` : ""}
      <div>
        ${S.aiItems.map((it, idx) => `
          <div class="ai-item">
            <input type="checkbox" data-aicheck="${idx}" ${it.checked ? "checked" : ""} aria-label="${esc(it.name)} 선택">
            <div class="ai-item-main">
              <div class="ai-item-top">
                <input class="ai-inline-name" data-ainame="${idx}" value="${esc(it.name)}" aria-label="음식 이름">
                <select class="ai-item-meal" data-aimeal="${idx}" aria-label="끼니 선택">
                  ${MEALS.map(([k, n]) => `<option value="${k}"${it.meal === k ? " selected" : ""}>${n}</option>`).join("")}
                </select>
              </div>
              <div class="ai-item-sub-row">
                <input class="ai-inline-label" data-ailabel="${idx}" value="${esc(it.label)}" aria-label="분량">
                <span class="ai-item-sub num">단 ${r1(it.p)} 탄 ${r1(it.c)} 지 ${r1(it.f)}</span>
              </div>
            </div>
            <span class="ai-kcal-wrap num">
              <input class="ai-inline-kcal num" inputmode="decimal" data-aikcal="${idx}" value="${Math.round(Number(it.kcal) || 0)}" aria-label="칼로리">
              <span>kcal</span>
            </span>
          </div>
        `).join("")}
      </div>
      <div class="ai-preview-actions">
        <button type="button" class="ghost" id="aiCancelBtn">취소</button>
        <button type="button" class="primary grow" id="aiConfirmBtn" ${checkedCount === 0 ? "disabled" : ""}>${checkedCount}개 식단에 추가</button>
      </div>
    `;
  }

  function renderAiLoading() {
    const box = $("aiPreview");
    if (!box) return;
    box.hidden = false;
    box.innerHTML = `
      <div class="ai-loading" role="status" aria-live="polite">
        <div class="ai-loading-head" style="justify-content:space-between">
          <span style="display:inline-flex;align-items:center;gap:8px">
            <span class="ai-dots" aria-hidden="true"><i></i><i></i><i></i></span>
            <span>영양성분을 계산하고 있어요</span>
          </span>
          <button type="button" class="link-btn" id="aiAbortBtn" style="font-size:12px;color:var(--muted)">취소</button>
        </div>
        <div class="skel-rows" aria-hidden="true">
          <div class="skel-row">
            <div class="skel-lines"><div class="skel-bar w-lg"></div><div class="skel-bar w-md"></div></div>
            <div class="skel-bar w-sm"></div>
          </div>
          <div class="skel-row">
            <div class="skel-lines"><div class="skel-bar w-md"></div><div class="skel-bar w-lg"></div></div>
            <div class="skel-bar w-sm"></div>
          </div>
        </div>
      </div>
    `;
  }

  async function runAiMealParse({ text = "", audioBase64 = "", mimeType = "" }) {
    if (S.aiBusy) return;
    S.aiBusy = true;
    const parseBtn = $("aiParseBtn");
    const voiceBtn = $("voiceBtn");
    if (parseBtn) {
      parseBtn.disabled = true;
      parseBtn.innerHTML = `<span class="btn-spin" aria-hidden="true"></span><span>분석 중</span>`;
    }
    if (voiceBtn) voiceBtn.disabled = true;
    renderAiLoading();

    try {
      const res = await callParseMealEdge({ text, audioBase64, mimeType });
      const items = Array.isArray(res?.items) ? res.items : [];
      if (!items.length) {
        toast("음식을 찾지 못했어요. 메뉴와 양을 조금 더 자세히 알려 주세요");
        S.aiItems = [];
        S.aiTranscript = "";
      } else {
        S.aiTranscript = res.transcript || text || "";
        S.aiItems = items.map((it) => ({ ...it, checked: true }));
        if (res.transcript && $("aiMealInput") && !$("aiMealInput").value.trim()) {
          $("aiMealInput").value = res.transcript;
          syncAiActions();
        }
      }
      renderAiPreview();
    } catch (err) {
      toast(err.message || "식단 분석에 실패했어요");
      renderAiPreview();
    } finally {
      S.aiBusy = false;
      if (parseBtn) { parseBtn.disabled = false; parseBtn.textContent = "분석하기"; }
      if (voiceBtn) voiceBtn.disabled = false;
    }
  }

  let voiceRec = null;
  let voiceStream = null;
  let voiceTimer = null;
  let voiceSec = 0;

  function stopVoiceRecorder() {
    clearInterval(voiceTimer);
    voiceTimer = null;
    const btn = $("voiceBtn");
    const txt = $("voiceBtnText");
    if (btn) btn.setAttribute("aria-pressed", "false");
    if (txt) txt.textContent = "말하기";
    if (voiceRec && voiceRec.state !== "inactive") {
      try { voiceRec.stop(); } catch {}
    }
  }

  async function toggleVoiceRecorder() {
    if (S.aiBusy) return;
    if (voiceRec && voiceRec.state === "recording") {
      stopVoiceRecorder();
      return;
    }
    if (isDemo) {
      await runAiMealParse({ audioBase64: "demo", mimeType: "audio/webm" });
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      toast("이 브라우저에서는 직접 녹음이 안 돼요. 키보드 마이크 받아쓰기로 입력해 주세요");
      $("aiMealInput")?.focus();
      return;
    }

    try {
      voiceStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const candidates = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm", "audio/ogg"];
      const mime = candidates.find((m) => MediaRecorder.isTypeSupported?.(m)) || "";
      voiceRec = mime ? new MediaRecorder(voiceStream, { mimeType: mime }) : new MediaRecorder(voiceStream);
      const chunks = [];

      voiceRec.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };
      voiceRec.onstop = async () => {
        if (voiceStream) {
          voiceStream.getTracks().forEach((t) => t.stop());
          voiceStream = null;
        }
        const finalMime = voiceRec?.mimeType || mime || "audio/webm";
        voiceRec = null;
        if (!chunks.length) return;
        const blob = new Blob(chunks, { type: finalMime });
        if (blob.size < 800) {
          toast("녹음이 너무 짧아요. 먹은 내용을 또렷하게 말해 주세요");
          return;
        }
        try {
          const audioBase64 = await blobToBase64(blob);
          const memoText = $("aiMealInput")?.value.trim() || "";
          await runAiMealParse({ text: memoText, audioBase64, mimeType: finalMime });
        } catch (err) {
          toast(err.message || "음성 처리에 실패했어요");
        }
      };

      voiceRec.start();
      voiceSec = 0;
      const btn = $("voiceBtn");
      const txt = $("voiceBtnText");
      if (btn) btn.setAttribute("aria-pressed", "true");
      if (txt) txt.textContent = "녹음 0:00";
      voiceTimer = setInterval(() => {
        voiceSec++;
        if (txt) txt.textContent = `녹음 0:${String(voiceSec).padStart(2, "0")}`;
        if (voiceSec >= 20) stopVoiceRecorder();
      }, 1000);
    } catch {
      if (voiceStream) {
        voiceStream.getTracks().forEach((t) => t.stop());
        voiceStream = null;
      }
      toast("마이크 권한이 필요해요. 키보드 받아쓰기로 입력해도 좋아요");
    }
  }

  function syncAiActions() {
    const hasText = ($("aiMealInput")?.value.trim().length || 0) > 0;
    $("aiActions")?.classList.toggle("has-text", hasText);
  }
  $("aiMealInput")?.addEventListener("input", syncAiActions);

  if ($("aiParseBtn")) {
    $("aiParseBtn").onclick = () => {
      const text = $("aiMealInput").value.trim();
      if (!text) {
        toast("먹은 내용을 입력하거나 말하기 버튼을 눌러 주세요");
        $("aiMealInput").focus();
        return;
      }
      runAiMealParse({ text });
    };
  }
  if ($("voiceBtn")) {
    $("voiceBtn").onclick = toggleVoiceRecorder;
  }
  if ($("aiPreview")) {
    $("aiPreview").addEventListener("input", (e) => {
      const el = e.target;
      if (el.dataset.ainame != null) {
        const it = S.aiItems[Number(el.dataset.ainame)];
        if (it) it.name = el.value;
      } else if (el.dataset.ailabel != null) {
        const it = S.aiItems[Number(el.dataset.ailabel)];
        if (it) it.label = el.value;
      } else if (el.dataset.aikcal != null) {
        const it = S.aiItems[Number(el.dataset.aikcal)];
        if (it) it.kcal = Math.max(0, num(el.value));
      }
    });
    $("aiPreview").addEventListener("change", (e) => {
      const chk = e.target.closest("[data-aicheck]");
      if (chk) {
        const idx = Number(chk.dataset.aicheck);
        if (S.aiItems[idx]) S.aiItems[idx].checked = chk.checked;
        renderAiPreview();
        return;
      }
      const sel = e.target.closest("[data-aimeal]");
      if (sel) {
        const idx = Number(sel.dataset.aimeal);
        if (S.aiItems[idx]) S.aiItems[idx].meal = sel.value;
      }
    });
    $("aiPreview").addEventListener("click", (e) => {
      if (e.target.closest("#aiAbortBtn")) {
        if (aiAbortCtrl) aiAbortCtrl.abort("user");
        return;
      }
      if (e.target.closest("#aiCancelBtn")) {
        S.aiItems = [];
        S.aiTranscript = "";
        renderAiPreview();
        return;
      }
      if (e.target.closest("#aiConfirmBtn")) {
        const picked = S.aiItems.filter((x) => x.checked);
        if (!picked.length) return;
        const d = getCurrentDay();
        d.items = [
          ...d.items,
          ...picked.map((it) => ({
            id: uid8(),
            meal: it.meal || S.meal,
            name: it.name,
            label: it.label || "1인분",
            q: 1,
            kcal: r1(it.kcal),
            p: r1(it.p),
            c: r1(it.c),
            f: r1(it.f),
          })),
        ];
        S.logsMap.set(S.date, d);
        S.aiItems = [];
        S.aiTranscript = "";
        if ($("aiMealInput")) $("aiMealInput").value = "";
        syncAiActions();
        renderAiPreview();
        saveCurrentDay();
        render();
        toast(`${picked.length}개 음식을 기록했어요`);
      }
    });
  }

  // Club actions
  const copyInviteCode = async () => {
    const code = S.group?.code;
    if (!code) return;
    const shareUrl = location.protocol.startsWith("http")
      ? `${location.origin}${location.pathname}?code=${encodeURIComponent(code)}`
      : code;
    try {
      await navigator.clipboard.writeText(shareUrl);
      toast(location.protocol.startsWith("http")
        ? `초대 링크를 복사했어요 (참여 코드: ${code})`
        : `참여 코드 ${code} 복사했어요`);
    } catch {
      toast(`참여 코드: ${code}`);
    }
  };
  $("copyCodeBtn").onclick = copyInviteCode;
  $("settingsCopyCode").onclick = copyInviteCode;
  $("refreshClubBtn").onclick = () => refreshClub(false);
  if ($("refreshLbBtn")) {
    $("refreshLbBtn").onclick = () => {
      refreshClub(false);
      loadHotClubs("globalHotClubs");
    };
  }

  // Join another club later (from solo or switching club)
  const setJoinClubOpen = (open) => {
    $("joinClubWrap")?.classList.toggle("is-shown", open);
    if ($("toggleJoinClubBtn")) $("toggleJoinClubBtn").hidden = open;
    if (open) $("jc_code")?.focus();
  };
  if ($("toggleJoinClubBtn")) $("toggleJoinClubBtn").onclick = () => setJoinClubOpen(true);
  if ($("cancelJoinClubBtn")) $("cancelJoinClubBtn").onclick = () => {
    $("joinClubForm")?.reset();
    setJoinClubOpen(false);
  };
  if ($("joinClubForm")) {
    $("joinClubForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const newCode = $("jc_code").value.trim().toUpperCase();
      if (!newCode) {
        toast("참여 코드를 입력해 주세요");
        return;
      }
      const btn = $("joinClubSubmit");
      btn.disabled = true;
      try {
        const res = await callRpc("rpc_switch_group", {
          p_token: S.token,
          p_new_code: newCode,
        });
        S.group = res.group;
        S.member = res.member;
        saveSession(S.token, res.group.code);
        saveDeviceMember({ name: S.member.name, code: res.group.code });
        $("joinClubForm").reset();
        setJoinClubOpen(false);
        render();
        await refreshClub(true);
        toast("새 클럽에 합류했어요! 기존 기록도 그대로 유지돼요");
      } catch (err) {
        if (err.message === "SCHEMA_MISSING") {
          toast("Supabase SQL Editor에서 schema.sql을 한 번 더 실행해 주세요");
        } else {
          toast(err.message || "클럽 합류에 실패했어요");
        }
      } finally {
        btn.disabled = false;
      }
    });
  }

  /* ---------- PWA Add-to-Home-Screen Guide Banner ---------- */
  let deferredInstallPrompt = null;
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    initInstallBanner();
  });

  function isStandalonePwa() {
    return window.matchMedia?.("(display-mode: standalone)")?.matches || window.navigator.standalone === true;
  }

  function initInstallBanner() {
    const el = $("installBanner");
    if (!el) return;
    if (isStandalonePwa()) { el.hidden = true; return; }
    try {
      if (localStorage.getItem(INSTALL_DISMISSED_KEY) === "1") { el.hidden = true; return; }
    } catch {}

    const ua = navigator.userAgent || "";
    const isIos = /iPhone|iPad|iPod/i.test(ua);
    const isKakao = /KAKAOTALK/i.test(ua);
    const descEl = $("installDesc");
    const ctaBtn = $("installActionBtn");

    if (deferredInstallPrompt && ctaBtn) {
      if (descEl) descEl.textContent = "한 번만 설치하면 홈 화면에서 바로 열려요";
      ctaBtn.hidden = false;
      ctaBtn.onclick = async () => {
        try {
          deferredInstallPrompt.prompt();
          const res = await deferredInstallPrompt.userChoice;
          if (res?.outcome === "accepted") {
            el.hidden = true;
            try { localStorage.setItem(INSTALL_DISMISSED_KEY, "1"); } catch {}
          }
        } catch {}
        deferredInstallPrompt = null;
      };
    } else if (isKakao) {
      if (descEl) descEl.textContent = "오른쪽 아래 메뉴에서 Safari로 연 뒤 홈 화면에 추가해 주세요";
      if (ctaBtn) ctaBtn.hidden = true;
    } else if (isIos) {
      if (descEl) descEl.textContent = "하단 공유(□↑) 버튼을 눌러 홈 화면에 추가해 보세요";
      if (ctaBtn) ctaBtn.hidden = true;
    } else {
      if (descEl) descEl.textContent = "브라우저 메뉴에서 홈 화면에 추가하면 앱처럼 쓸 수 있어요";
      if (ctaBtn) ctaBtn.hidden = true;
    }
    el.hidden = false;
  }

  if ($("installCloseBtn")) {
    $("installCloseBtn").onclick = () => {
      const el = $("installBanner");
      if (el) el.hidden = true;
      try { localStorage.setItem(INSTALL_DISMISSED_KEY, "1"); } catch {}
    };
  }

  let cheerExpanded = false;
  function syncCheerReveal() {
    const hasText = ($("cheerText")?.value.trim().length || 0) > 0;
    $("cheerControls")?.classList.toggle("is-shown", cheerExpanded || hasText);
  }
  $("cheerText")?.addEventListener("focus", () => { cheerExpanded = true; syncCheerReveal(); });
  $("cheerText")?.addEventListener("click", () => { cheerExpanded = true; syncCheerReveal(); });
  $("cheerText")?.addEventListener("input", () => { cheerExpanded = true; syncCheerReveal(); });
  document.addEventListener("pointerdown", (e) => {
    if (!cheerExpanded) return;
    const form = $("cheerForm");
    if (form && !form.contains(e.target) && !($("cheerText")?.value.trim())) {
      cheerExpanded = false;
      syncCheerReveal();
    }
  });

  $("cheerForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const text = $("cheerText").value.trim();
    if (!text) return;
    const toMember = $("cheerTo").value || null;
    const btn = $("cheerBtn");
    btn.disabled = true;
    try {
      const inserted = await callRpc("rpc_send_cheer", { p_token: S.token, p_to_member: toMember, p_text: text });
      S.club.cheers = [inserted, ...(S.club.cheers || [])].slice(0, 30);
      $("cheerText").value = "";
      $("cheerText").blur();
      cheerExpanded = false;
      syncCheerReveal();
      renderClub();
      toast(toMember ? `${$("cheerTo").selectedOptions[0]?.textContent.replace(/에게$/, "") || "친구"}님에게만 응원을 보냈어요` : "응원을 보냈어요!");
    } catch (err) {
      toast(err.message || "응원 전송에 실패했어요");
    } finally {
      btn.disabled = false;
    }
  });

  // Settings actions
  $("openSettings").onclick = openSettings;
  if ($("openSettingsIcon")) $("openSettingsIcon").onclick = openSettings;
  $("closeSettings").onclick = closeSettings;
  $("settingsBg").onclick = closeSettings;
  $("closeMemberSheet").onclick = closeMemberSheet;
  $("memberBg").onclick = closeMemberSheet;
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (!$("settingsSheet").hidden) closeSettings();
      if (!$("memberSheet").hidden) closeMemberSheet();
    }
  });

  $("recalcBtn").onclick = () => {
    const plan = calcPlan({
      sex: $("p_sex").value,
      heightCm: num($("p_height").value),
      startWeight: num($("w_start").value),
      goalWeight: num($("w_goal").value),
      startDate: $("p_start_date").value,
      goalDate: $("p_goal_date").value,
      goalMode: $("p_goal_mode")?.value || undefined,
    });
    $("tdee_train").value = plan.tdee.train;
    $("tdee_rest").value = plan.tdee.rest;
    for (const dt of ["train", "rest"]) {
      for (const k of ["kcal", "p", "c", "f"]) {
        $(`${dt}_${k}`).value = plan.targets[dt][k];
      }
    }
    const wEl = $("settingsWarn");
    if (plan.warnings.length) {
      wEl.textContent = plan.warnings.join(" ");
      wEl.hidden = false;
    } else {
      wEl.hidden = true;
    }
    toast("자동 계산 값을 채웠어요. 아래 '설정 저장'을 눌러 주세요.");
  };

  $("targetForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const g = (dt) => ({
      kcal: num($(`${dt}_kcal`).value) || DEFAULT_TARGETS[dt].kcal,
      p: num($(`${dt}_p`).value),
      c: num($(`${dt}_c`).value),
      f: num($(`${dt}_f`).value),
    });
    const nextNickname = $("p_nickname") ? $("p_nickname").value.trim().slice(0, 20) : "";
    const nextGoalMode = $("p_goal_mode")?.value === "bulk" ? "bulk" : "cut";
    const nextSettings = {
      ...(S.member.settings || {}),
      goal_mode: nextGoalMode,
      nickname: nextNickname || null,
      foods: getFoods(),
      targets: { train: g("train"), rest: g("rest") },
      tdee: {
        train: num($("tdee_train").value) || DEFAULT_TDEE.train,
        rest: num($("tdee_rest").value) || DEFAULT_TDEE.rest,
      },
    };
    const btn = $("saveSettingsBtn");
    btn.disabled = true;
    try {
      await saveMemberProfile({
        sex: $("p_sex").value,
        height_cm: r1(num($("p_height").value) || S.member.height_cm),
        start_weight: r1(num($("w_start").value) || S.member.start_weight),
        goal_weight: r1(num($("w_goal").value) || S.member.goal_weight),
        start_date: $("p_start_date").value || S.member.start_date,
        goal_date: $("p_goal_date").value || S.member.goal_date,
        show_weight: $("p_show_weight").checked,
        settings: nextSettings,
      });
      document.activeElement?.blur();
      toast("설정을 저장했어요");
      closeSettings();
    } catch (err) {
      toast(err.message || "설정 저장에 실패했어요");
    } finally {
      btn.disabled = false;
    }
  });

  $("logoutBtn").onclick = async () => {
    const tok = S.token;
    clearSession();
    S.token = null;
    S.member = null;
    S.group = null;
    S.logsMap.clear();
    closeSettings();
    showAuth();
    if (tok) callRpc("rpc_logout", { p_token: tok }).catch(() => {});
    toast("로그아웃했어요");
  };

  if ($("toggleDeleteBtn")) {
    $("toggleDeleteBtn").onclick = () => {
      $("deleteAccountWrap")?.classList.add("is-shown");
      $("toggleDeleteBtn").hidden = true;
      $("del_pin")?.focus();
    };
  }
  if ($("cancelDeleteBtn")) {
    $("cancelDeleteBtn").onclick = () => {
      $("deleteAccountWrap")?.classList.remove("is-shown");
      if ($("toggleDeleteBtn")) $("toggleDeleteBtn").hidden = false;
      $("deleteAccountForm")?.reset();
    };
  }
  if ($("deleteAccountForm")) {
    $("deleteAccountForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const pin = $("del_pin").value.trim();
      if (!/^\d{4,6}$/.test(pin)) {
        toast("비밀번호(숫자 4~6자리)를 입력해 주세요");
        return;
      }
      const btn = $("confirmDeleteBtn");
      btn.disabled = true;
      try {
        const name = S.member?.name || "";
        const code = S.group?.code || "";
        const pinHash = await hashPin(name, pin);
        const legacyHash = code ? await hashPinLegacy(code, name, pin) : null;
        await callRpc("rpc_delete_me", {
          p_token: S.token,
          p_pin_hash: pinHash,
          p_legacy_pin_hash: legacyHash,
        });
        clearSession();
        clearDeviceMember();
        S.token = null;
        S.member = null;
        S.group = null;
        S.logsMap.clear();
        if ($("l_name")) $("l_name").value = "";
        if ($("l_pin")) $("l_pin").value = "";
        closeSettings();
        showAuth();
        toast("회원 탈퇴가 완료되었어요");
      } catch (err) {
        if (err.message === "SCHEMA_MISSING") {
          toast("Supabase SQL Editor에서 schema.sql을 먼저 실행해 주세요");
        } else {
          toast(err.message || "회원 탈퇴에 실패했어요");
        }
      } finally {
        btn.disabled = false;
      }
    });
  }

  /* ---------- Cheer popup wiring + periodic club refresh ---------- */
  if ($("cheerPopOk")) $("cheerPopOk").onclick = ackCheerPop;
  if ($("cheerPopBg")) $("cheerPopBg").onclick = ackCheerPop;
  setInterval(() => {
    if (S.token && !document.hidden && !$("appView").hidden) refreshClub(true);
  }, 45000);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && S.token && !$("appView").hidden) refreshClub(true);
  });

  /* ---------- Service Worker Registration ---------- */
  if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }

  /* ---------- Boot ---------- */
  (async function boot() {
    if (isDemo) {
      await loadMe("demo-token");
      $("banner").textContent = "데모 모드예요. 실제 서버에 저장되지 않아요.";
      $("banner").hidden = false;
      return;
    }
    if (!supa) {
      showAuth("config.js에 Supabase URL과 anon key를 설정해 주세요.");
      return;
    }
    const sess = loadSession();
    if (sess && sess.token) {
      try {
        await loadMe(sess.token);
        return;
      } catch (err) {
        clearSession();
        if (err.message === "SCHEMA_MISSING") {
          showAuth("Supabase SQL Editor에서 schema.sql을 먼저 실행해 주세요.");
          return;
        }
      }
    }
    showAuth();
  })();
})();

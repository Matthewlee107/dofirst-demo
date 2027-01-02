/* 做完先玩 / DoFirst V2 — 小魔王一家五口系統 ＋ 答題回饋過場動畫 ＋ 5 項體驗修正 */
(() => {
  const STORAGE_KEY = "dofirst_local_state_v2";
  const DEFAULT_DAILY_QUOTA_MAX = 3;
  const DEFAULT_MAX_ROUND_MIN = 45;
  const FREE_MAX_ROUND_MIN = 30;
  const DEFAULT_DAILY_MAX_MIN = 90;
  const DEFAULT_COOLDOWN_MIN = 30;
  const MIN_PLAY_FOR_STAR_SEC = 5 * 60;
  const ROUND_CAP_OPTIONS = [20, 30, 45, 60];
  const DAILY_CAP_OPTIONS = [30, 60, 90, 120];
  const COOLDOWN_OPTIONS = [15, 30, 45, 60];
  const DAILY_QUOTA_OPTIONS = [1, 2, 3, 4, 5];
  const REWARD_ICON_CHOICES = ["🍔", "🍦", "🎡", "🎁", "🎬", "🧸", "🎨", "⚽", "🚲", "📚", "🍕", "🍰", "🌟", "🏖️", "🎮", "🦕"];
  const DEFAULT_CUSTOM_REWARDS = [
    { id: 1, icon: "🍔", text: "" },
    { id: 2, icon: "🍦", text: "" },
    { id: 3, icon: "🎡", text: "" },
    { id: 4, icon: "🎁", text: "" },
    { id: 5, icon: "🎬", text: "" },
    { id: 6, icon: "🧸", text: "" }
  ];
  const BASIC_FLOOR_MIN = 10;
  const BASIC_PER_CORRECT = 5;
  const BONUS_PER_CORRECT = 10;

  const CORE_SUBJECTS = ["math", "chinese", "english", "science", "humanities"];
  const L23_SUBJECTS = ["geography", "flags", "capitals", "logic", "iq", "daily_life"];
  const ALL_SUBJECTS = [...CORE_SUBJECTS, ...L23_SUBJECTS];
  const SUBJECT_EMOJI = {
    math: "📐", chinese: "📖", english: "🔤", science: "🔬", humanities: "🌏",
    geography: "🗺️", flags: "🚩", capitals: "🏛️", logic: "🧩", iq: "🧠", daily_life: "🏠"
  };

  let DATA = null;
  let tickInterval = null;
  let toastTimer = null;
  let cachedVoices = [];
  const PRELOADED_IMAGES = new Map();

  let view = "home";
  let session = null;

  // ---------- Image / SVG Preloader (Eliminates Q3 IQ blank load & page-switch white flash) ----------
  function preloadImages(urls) {
    urls.forEach(url => {
      if (!url || PRELOADED_IMAGES.has(url)) return;
      const img = new Image();
      img.decoding = "sync";
      img.src = url;
      PRELOADED_IMAGES.set(url, img);
    });
  }

  const ASSET_V = "2.12";
  function assetScene(rel) { return `${rel}?v=${ASSET_V}`; }
  function getHandoverScene(level) {
    if (level === 1) return assetScene("assets/handover_dad_little_sister.jpg");
    if (level === 3) return assetScene("assets/handover_dad_big_brother.jpg");
    return assetScene("assets/handover_mom_middle_brother.jpg");
  }

  function preloadCoreAssets() {
    const urls = [];
    if (DATA.characters?.characters) {
      Object.values(DATA.characters.characters).forEach(c => {
        Object.values(c.expressions || {}).forEach(rel => urls.push(`../assets/${rel}`));
      });
    }
    ["locked", "ready", "open_common", "open_delight", "open_legendary"].forEach(st => {
      urls.push(`../assets/skins/teal_demon/chest/${st}.svg`);
    });
    urls.push(
      assetScene("assets/family_hero_login.jpg"),
      assetScene("assets/little_sister_cooldown.jpg"),
      assetScene("assets/middle_brother_cooldown.jpg"),
      assetScene("assets/big_brother_cooldown.jpg"),
      assetScene("assets/family_bedtime_lock.jpg"),
      assetScene("assets/handover_dad_little_sister.jpg"),
      assetScene("assets/handover_mom_middle_brother.jpg"),
      assetScene("assets/handover_dad_big_brother.jpg"),
      assetScene("assets/middle_brother_gaming.jpg"),
      assetScene("assets/big_brother_gaming.jpg"),
      assetScene("assets/characters/play_sister.jpg")
    );
    preloadImages(urls);
  }

  function preloadSessionAssets(qs) {
    const urls = [];
    qs.forEach(q => {
      if (q.visualImage) urls.push(q.visualImage);
      else if (q.visualAsset) urls.push(`../assets/${q.visualAsset}`);
    });
    preloadImages(urls);
  }

  // ---------- Character Family System (100% driven by /assets/characters/characters.json) ----------
  function getRoleIdForLevel(level) {
    const map = DATA?.characters?.roleMapping || {};
    return map[`level${level}`] || (level === 1 ? "sister" : level === 3 ? "brother" : "hero");
  }

  function getCharObj(roleId) {
    return DATA?.characters?.characters?.[roleId] || null;
  }

  function getCharName(roleId) {
    const c = getCharObj(roleId);
    return c ? loc(c.displayName) : "";
  }

  function getCharImg(roleId, expressionSlot = "idle") {
    const c = getCharObj(roleId);
    const rel = c?.expressions?.[expressionSlot] || c?.expressions?.idle || "characters/hero/idle.svg";
    return `../assets/${rel}`;
  }

  // ---------- Date & Age Helpers ----------
  function todayKey() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }
  function weekKey() {
    const d = new Date();
    const firstJan = new Date(d.getFullYear(), 0, 1);
    const days = Math.floor((d - firstJan) / 86400000);
    const weekNum = Math.ceil((days + firstJan.getDay() + 1) / 7);
    return `${d.getFullYear()}-W${weekNum}`;
  }
  function parseHHMMToMin(hhmm, fallbackMin) {
    if (typeof hhmm !== "string" || !/^\d{1,2}:\d{2}$/.test(hhmm)) return fallbackMin;
    const [h, m] = hhmm.split(":").map(Number);
    if (Number.isNaN(h) || Number.isNaN(m)) return fallbackMin;
    return h * 60 + m;
  }
  function isRealBedtimeNow() {
    const now = new Date();
    const curMin = now.getHours() * 60 + now.getMinutes();
    const startMin = parseHHMMToMin(state?.bedtimeStart || "21:00", 21 * 60);
    const endMin = parseHHMMToMin(state?.bedtimeEnd || "07:00", 7 * 60);
    if (startMin === endMin) return false;
    if (startMin > endMin) return curMin >= startMin || curMin < endMin;
    return curMin >= startMin && curMin < endMin;
  }
  function isProPlan() {
    return (state?.planTier || "pro") === "pro";
  }
  function getEffectiveDailyQuotaMax(s = state) {
    const pro = (s?.planTier || "pro") === "pro";
    if (!pro) return 1;
    const q = parseInt(s?.dailyQuotaMax, 10);
    return Number.isFinite(q) ? Math.min(5, Math.max(1, q)) : DEFAULT_DAILY_QUOTA_MAX;
  }
  function getMaxRoundMinutes(s = state) {
    if ((s?.planTier || "pro") !== "pro") return FREE_MAX_ROUND_MIN;
    const m = parseInt(s?.maxRoundMinutes, 10);
    return ROUND_CAP_OPTIONS.includes(m) ? m : DEFAULT_MAX_ROUND_MIN;
  }
  function getDailyMaxMinutes(s = state) {
    if ((s?.planTier || "pro") !== "pro") return DEFAULT_DAILY_MAX_MIN;
    const m = parseInt(s?.dailyMaxMinutes, 10);
    return DAILY_CAP_OPTIONS.includes(m) ? m : DEFAULT_DAILY_MAX_MIN;
  }
  function getRemainingDailyMinutes(s = state) {
    const maxD = getDailyMaxMinutes(s);
    const used = Math.max(0, parseInt(s?.dailyMinutesUsed, 10) || 0);
    return Math.max(0, maxD - used);
  }
  function getEffectiveRoundCapNow(s = state) {
    return Math.min(getMaxRoundMinutes(s), getRemainingDailyMinutes(s));
  }
  function getCooldownMinutes(s = state) {
    if ((s?.planTier || "pro") !== "pro") return DEFAULT_COOLDOWN_MIN;
    const m = parseInt(s?.cooldownMinutes, 10);
    return COOLDOWN_OPTIONS.includes(m) ? m : DEFAULT_COOLDOWN_MIN;
  }
  function getCustomRewardLabel(slot, idx, lang = state.lang) {
    const txt = (slot?.text || "").trim();
    if (txt) return txt;
    return lang === "zh-Hant" ? `獎勵${idx + 1}` : `Reward ${idx + 1}`;
  }
  function cloneDefaultCustomRewards() {
    return DEFAULT_CUSTOM_REWARDS.map(r => ({ ...r }));
  }
  function ageToGrade(age) {
    const map = { 3: "K1", 4: "K2", 5: "K3", 6: "P1", 7: "P2", 8: "P3", 9: "P4", 10: "P5" };
    return map[Math.min(10, Math.max(3, age))] || "P2";
  }
  function ageToLevel(age) {
    if (age <= 5) return 1;
    if (age <= 8) return 2;
    return 3;
  }
  function getAgeInfo(s) {
    const setDate = new Date(s.ageSetDate || todayKey());
    const now = new Date();
    const realYears = Math.max(0, Math.floor((now - setDate) / (365.25 * 86400000)));
    const totalElapsedYears = realYears + (s.simulatedYearsElapsed || 0);
    const effectiveAge = Math.min(10, Math.max(3, s.baseAge + totalElapsedYears));
    return {
      baseAge: s.baseAge,
      elapsedYears: totalElapsedYears,
      effectiveAge,
      grade: ageToGrade(effectiveAge),
      level: ageToLevel(effectiveAge)
    };
  }

  // ---------- Local Storage (1-to-1 Mirror for Future SwiftUI UserDefaults / @AppStorage) ----------
  function defaultState() {
    return {
      lang: "zh-Hant",
      soundOn: true,
      voicePref: { "zh-Hant": "auto", en: "auto" },
      planTier: "pro",
      maxRoundMinutes: DEFAULT_MAX_ROUND_MIN,
      dailyMaxMinutes: DEFAULT_DAILY_MAX_MIN,
      dailyQuotaMax: DEFAULT_DAILY_QUOTA_MAX,
      cooldownMinutes: DEFAULT_COOLDOWN_MIN,
      bedtimeStart: "21:00",
      bedtimeEnd: "07:00",
      customRewards: cloneDefaultCustomRewards(),
      customLegendaryText: "",
      customDelightText: "",
      vouchers: [],
      baseAge: 7,
      ageSetDate: todayKey(),
      simulatedYearsElapsed: 0,
      enabledSubjects: [...ALL_SUBJECTS],
      seenQuestionIds: [],
      weekendMode: false,
      bedtimeEnabled: true,
      bedtimeManualOverride: null,
      quotaDate: todayKey(),
      quotaUsedToday: 0,
      quotaLeft: DEFAULT_DAILY_QUOTA_MAX,
      dailyPlayedDate: todayKey(),
      dailyMinutesUsed: 0,
      stars: 0,
      cooldownUntil: 0,
      delightDate: todayKey(),
      delightCountToday: 0,
      legendaryWeek: weekKey(),
      legendaryCountThisWeek: 0,
      rewardLog: []
    };
  }

  let state = loadState();

  function syncQuotaLeft(s) {
    const effMax = getEffectiveDailyQuotaMax(s);
    const used = Math.max(0, parseInt(s.quotaUsedToday, 10) || 0);
    s.quotaUsedToday = used;
    s.quotaLeft = Math.max(0, effMax - used);
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      const merged = Object.assign(defaultState(), parsed);
      if (!Array.isArray(merged.enabledSubjects) || merged.enabledSubjects.length === 0) {
        merged.enabledSubjects = [...ALL_SUBJECTS];
      }
      if (!Array.isArray(merged.seenQuestionIds)) merged.seenQuestionIds = [];
      if (!merged.voicePref || typeof merged.voicePref !== "object") {
        merged.voicePref = { "zh-Hant": "auto", en: "auto" };
      }
      if (merged.planTier !== "free" && merged.planTier !== "pro") merged.planTier = "pro";
      if (!ROUND_CAP_OPTIONS.includes(Number(merged.maxRoundMinutes))) merged.maxRoundMinutes = DEFAULT_MAX_ROUND_MIN;
      if (!DAILY_CAP_OPTIONS.includes(Number(merged.dailyMaxMinutes))) merged.dailyMaxMinutes = DEFAULT_DAILY_MAX_MIN;
      if (!COOLDOWN_OPTIONS.includes(Number(merged.cooldownMinutes))) merged.cooldownMinutes = DEFAULT_COOLDOWN_MIN;
      if (!DAILY_QUOTA_OPTIONS.includes(Number(merged.dailyQuotaMax))) merged.dailyQuotaMax = DEFAULT_DAILY_QUOTA_MAX;
      if (!Array.isArray(merged.vouchers)) merged.vouchers = [];
      if (typeof merged.dailyMinutesUsed !== "number" || merged.dailyMinutesUsed < 0) merged.dailyMinutesUsed = 0;
      if (typeof merged.bedtimeStart !== "string" || !/^\d{2}:\d{2}$/.test(merged.bedtimeStart)) merged.bedtimeStart = "21:00";
      if (typeof merged.bedtimeEnd !== "string" || !/^\d{2}:\d{2}$/.test(merged.bedtimeEnd)) merged.bedtimeEnd = "07:00";
      if (!Array.isArray(merged.customRewards) || merged.customRewards.length !== 6) {
        merged.customRewards = cloneDefaultCustomRewards().map((def, idx) => {
          const prev = Array.isArray(merged.customRewards) ? merged.customRewards[idx] : null;
          return {
            id: idx + 1,
            icon: prev?.icon || def.icon,
            text: typeof prev?.text === "string" ? prev.text : ""
          };
        });
      }
      if (typeof merged.customLegendaryText !== "string") merged.customLegendaryText = "";
      if (typeof merged.customDelightText !== "string") merged.customDelightText = "";
      // Migrate legacy quotaLeft -> quotaUsedToday seamlessly
      if (typeof parsed.quotaUsedToday !== "number" && typeof parsed.quotaLeft === "number") {
        merged.quotaUsedToday = Math.max(0, DEFAULT_DAILY_QUOTA_MAX - parsed.quotaLeft);
      }
      return rollOverCalendars(merged);
    } catch {
      return defaultState();
    }
  }

  function rollOverCalendars(s) {
    const t = todayKey();
    if (s.quotaDate !== t) { s.quotaDate = t; s.quotaUsedToday = 0; }
    if (s.dailyPlayedDate !== t) { s.dailyPlayedDate = t; s.dailyMinutesUsed = 0; }
    syncQuotaLeft(s);
    if (s.delightDate !== t) { s.delightDate = t; s.delightCountToday = 0; }
    const w = weekKey();
    if (s.legendaryWeek !== w) { s.legendaryWeek = w; s.legendaryCountThisWeek = 0; }
    return s;
  }

  function saveState() {
    rollOverCalendars(state);
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch {}
  }

  // ---------- Data Loader (Prefer cache-busted DOFIRST_BUNDLE for instant mobile load & zero stale JSON cache) ----------
  const DATA_VERSION = "2.5";
  async function loadAllData() {
    if (window.DOFIRST_BUNDLE || window.DOFIRST_BUNDLE_V2) {
      return window.DOFIRST_BUNDLE || window.DOFIRST_BUNDLE_V2;
    }
    if (location.protocol !== "file:") {
      try {
        const qv = `?v=${DATA_VERSION}`;
        const opts = { cache: "no-store" };
        const [zh, en, bankIndex, act, rew, skin, chars] = await Promise.all([
          fetch(`../i18n/zh-Hant.json${qv}`, opts).then(r => r.json()),
          fetch(`../i18n/en.json${qv}`, opts).then(r => r.json()),
          fetch(`../data/questions/bank_index.json${qv}`, opts).then(r => r.json()),
          fetch(`../data/questions/action_cards.json${qv}`, opts).then(r => r.json()),
          fetch(`../data/questions/rewards_config.json${qv}`, opts).then(r => r.json()),
          fetch(`../assets/skin_manifest.json${qv}`, opts).then(r => r.json()),
          fetch(`../assets/characters/characters.json${qv}`, opts).then(r => r.json())
        ]);
        const banks = {};
        await Promise.all(bankIndex.banks.map(async b => {
          const obj = await fetch(`../data/questions/${b.file}${qv}`, opts).then(r => r.json());
          banks[`${b.subject}_${b.grade}`] = obj;
        }));
        return { i18n: { "zh-Hant": zh, en }, bankIndex, banks, action_cards: act, rewards: rew, skinManifest: skin, characters: chars };
      } catch (e) {
        console.warn("Live fetch unavailable.", e);
      }
    }
    return window.DOFIRST_BUNDLE || window.DOFIRST_BUNDLE_V2;
  }

  // ---------- Question Picker ----------
  function shuffle(arr) {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function availableSubjectsForLevel(level) {
    return level >= 2 ? ALL_SUBJECTS : CORE_SUBJECTS;
  }

  function drawQuestions(grade, level, tier, count) {
    const allowed = availableSubjectsForLevel(level);
    let subjects = state.enabledSubjects.filter(s => allowed.includes(s));
    if (subjects.length === 0) subjects = allowed;
    let pool = [];
    subjects.forEach(subj => {
      const bank = DATA.banks[`${subj}_${grade}`] || DATA.banks[`${subj}_L2-L3`];
      if (bank && Array.isArray(bank.questions)) {
        if (bank.grade === "L2-L3") {
          pool.push(...bank.questions.filter(q => q.level === level && q.tier === tier));
        } else {
          pool.push(...bank.questions.filter(q => q.tier === tier));
        }
      }
    });

    const seenSet = new Set(state.seenQuestionIds);
    let fresh = pool.filter(q => !seenSet.has(q.id));
    if (fresh.length < count) {
      const poolIds = new Set(pool.map(q => q.id));
      state.seenQuestionIds = state.seenQuestionIds.filter(id => !poolIds.has(id));
      fresh = pool;
    }

    const bySubj = {};
    shuffle(fresh).forEach(q => {
      if (!bySubj[q.subject]) bySubj[q.subject] = [];
      bySubj[q.subject].push(q);
    });

    const picked = [];
    const subjKeys = shuffle(Object.keys(bySubj));
    let safety = 0;
    while (picked.length < count && safety < 50) {
      safety++;
      let addedAny = false;
      for (const sk of subjKeys) {
        if (picked.length >= count) break;
        if (bySubj[sk].length > 0) {
          picked.push(bySubj[sk].pop());
          addedAny = true;
        }
      }
      if (!addedAny) break;
    }

    picked.forEach(q => state.seenQuestionIds.push(q.id));
    state.seenQuestionIds = state.seenQuestionIds.slice(-2000);
    saveState();
    return picked;
  }

  // ---------- i18n & Assets ----------
  function t(path, vars = {}) {
    const dict = DATA.i18n[state.lang] || DATA.i18n["zh-Hant"];
    let val = path.split(".").reduce((acc, k) => (acc ? acc[k] : undefined), dict);
    if (typeof val !== "string") return path;
    Object.keys(vars).forEach(k => { val = val.replaceAll(`{${k}}`, vars[k]); });
    return val;
  }
  function loc(obj) {
    if (!obj) return "";
    return obj[state.lang] || obj["zh-Hant"] || "";
  }
  function fmtMinutes(m) {
    return state.lang === "zh-Hant" ? `${m} 分鐘` : `${m} min`;
  }
  function assetChest(name) { return `../assets/skins/teal_demon/chest/${name}.svg`; }
  function assetVisual(relPath) { return `../assets/${relPath}`; }

  // ---------- Smart Web Speech API ----------
  function refreshVoices() {
    if (!("speechSynthesis" in window)) return [];
    const list = window.speechSynthesis.getVoices() || [];
    if (list.length > 0) cachedVoices = list;
    return cachedVoices;
  }

  function scoreVoice(v, locale) {
    const lang = (v.lang || "").toLowerCase().replace("_", "-");
    const name = (v.name || "").toLowerCase();
    let score = 0;
    if (locale === "zh-Hant") {
      if (lang === "zh-hk" || lang.startsWith("yue") || name.includes("cantonese") || name.includes("hong kong") || name.includes("粵") || name.includes("香港")) score += 100;
      else if (lang === "zh-tw" || lang.includes("hant")) score += 30;
      else if (lang.startsWith("zh")) score += 10;
      else return -1;
      if (name.includes("hiumaan")) score += 85;
      if (name.includes("hiugaai")) score += 80;
      if (name.includes("wanlung")) score += 70;
      if (name.includes("natural") || name.includes("neural") || name.includes("online")) score += 60;
      if (name.includes("premium")) score += 55;
      if (name.includes("enhanced")) score += 45;
      if (name.includes("sinji") || name.includes("sin-ji") || name.includes("善怡")) score += 35;
      if (name.includes("google")) score += 25;
      return score;
    } else {
      if (!lang.startsWith("en")) return -1;
      if (lang === "en-us") score += 40;
      else if (lang === "en-gb") score += 35;
      else score += 20;
      if (name.includes("aria") || name.includes("jenny") || name.includes("ana")) score += 70;
      if (name.includes("natural") || name.includes("neural") || name.includes("online")) score += 60;
      if (name.includes("premium") || name.includes("enhanced")) score += 50;
      if (name.includes("samantha") || name.includes("google")) score += 25;
      return score;
    }
  }

  function getCandidateVoices(locale) {
    return refreshVoices()
      .map(v => ({ voice: v, score: scoreVoice(v, locale) }))
      .filter(x => x.score > 0)
      .sort((a, b) => b.score - a.score);
  }

  function pickBestVoice(locale) {
    const candidates = getCandidateVoices(locale);
    if (candidates.length === 0) return null;
    const prefUri = state.voicePref?.[locale] || "auto";
    if (prefUri !== "auto") {
      const match = candidates.find(c => c.voice.voiceURI === prefUri);
      if (match) return match.voice;
    }
    return candidates[0].voice;
  }

  // ---------- Smart Web Speech API (Maps 1:1 to SwiftUI AVSpeechSynthesizer.stopSpeaking(at: .immediate)) ----------
  let speechSessionId = 0;
  let pendingSpeakTimer = null;
  let activeUtterance = null;
  let lastRenderedView = null;

  function stopSpeechImmediately() {
    speechSessionId += 1;
    if (pendingSpeakTimer) {
      clearTimeout(pendingSpeakTimer);
      pendingSpeakTimer = null;
    }
    clearPendingHomeGreeting();
    if (activeUtterance) {
      activeUtterance.onstart = null;
      activeUtterance.onend = null;
      activeUtterance.onerror = null;
      activeUtterance = null;
    }
    if ("speechSynthesis" in window) {
      try { window.speechSynthesis.cancel(); } catch {}
    }
  }

  function speak(text, overrideLang = null, opts = {}) {
    if (!state.soundOn || !("speechSynthesis" in window) || !text) return null;
    // Always cut previous audio & pending callbacks first, then buffer ~110ms so Safari/Chrome never drop new speech
    stopSpeechImmediately();
    const mySessionId = speechSessionId;
    const delayMs = typeof opts.delayMs === "number" ? opts.delayMs : 110;

    const dispatch = () => {
      pendingSpeakTimer = null;
      if (mySessionId !== speechSessionId || !state.soundOn) return;
      try {
        const u = new SpeechSynthesisUtterance(text);
        const locale = overrideLang ? (overrideLang.startsWith("en") ? "en" : "zh-Hant") : state.lang;
        const chosen = pickBestVoice(locale);
        if (chosen) { u.voice = chosen; u.lang = chosen.lang; }
        else u.lang = overrideLang || DATA.i18n[state.lang]?.meta?.speechLang || "zh-HK";
        const isNeural = chosen && /natural|neural|online|premium|enhanced/i.test(chosen.name);
        u.rate = isNeural ? 0.98 : 0.94;
        u.pitch = isNeural ? 1.02 : 1.06;
        u.onstart = () => {
          if (mySessionId !== speechSessionId) return;
          if (typeof opts.onStart === "function") opts.onStart();
        };
        u.onend = () => {
          if (activeUtterance === u) activeUtterance = null;
          if (mySessionId !== speechSessionId) return;
          if (typeof opts.onEnd === "function") opts.onEnd();
        };
        u.onerror = (ev) => {
          if (activeUtterance === u) activeUtterance = null;
          if (mySessionId !== speechSessionId) return;
          if (typeof opts.onError === "function") opts.onError(ev);
        };
        activeUtterance = u;
        window.speechSynthesis.speak(u);
      } catch {}
    };

    if (delayMs > 0) {
      pendingSpeakTimer = setTimeout(dispatch, delayMs);
    } else {
      dispatch();
    }
    return mySessionId;
  }

  // ---------- Home Greeting Auto-Play + Gesture Fallback (Web Speech API -> Future SwiftUI AVSpeechSynthesizer) ----------
  let lastHomeGreetingKey = "";
  let lastHomeHeroSrc = "";
  let lastHomeGreetingText = "";
  let pendingGreetingGestureHandler = null;
  let pendingGreetingTimer = null;

  function clearPendingHomeGreeting() {
    if (pendingGreetingTimer) {
      clearTimeout(pendingGreetingTimer);
      pendingGreetingTimer = null;
    }
    if (pendingGreetingGestureHandler) {
      document.removeEventListener("pointerdown", pendingGreetingGestureHandler, true);
      pendingGreetingGestureHandler = null;
    }
  }

  function armHomeGreetingOnFirstTap(text, expectedSessionId) {
    clearPendingHomeGreeting();
    pendingGreetingGestureHandler = (ev) => {
      clearPendingHomeGreeting();
      if (expectedSessionId !== speechSessionId || view !== "home" || !state.soundOn) return;
      const target = ev.target;
      // Don't fire old home greeting if the user tapped a navigation/action button or Demo bar control
      if (target && target.closest && target.closest("button, a, input, select, #demoBar")) return;
      speak(text, null, { delayMs: 0 });
    };
    document.addEventListener("pointerdown", pendingGreetingGestureHandler, true);
  }

  function triggerHomeGreeting(text, key, force = false) {
    lastHomeGreetingText = text;
    if (!state.soundOn || !text) return;
    if (!force && lastHomeGreetingKey === key) return;
    lastHomeGreetingKey = key;
    clearPendingHomeGreeting();

    let started = false;
    const mySid = speak(text, null, {
      onStart: () => {
        started = true;
        clearPendingHomeGreeting();
      },
      onError: () => {
        if (!started && view === "home" && mySid === speechSessionId) {
          armHomeGreetingOnFirstTap(text, mySid);
        }
      }
    });
    if (!mySid) {
      armHomeGreetingOnFirstTap(text, speechSessionId);
      return;
    }
    // If browser blocks autoplay without firing onerror, arm first-tap fallback after 560ms (110ms buffer + 450ms grace)
    pendingGreetingTimer = setTimeout(() => {
      pendingGreetingTimer = null;
      if (!started && view === "home" && state.soundOn && mySid === speechSessionId) {
        armHomeGreetingOnFirstTap(text, mySid);
      }
    }, 560);
  }

  function showToast(msg) {
    const el = document.getElementById("toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
  }

  function launchConfetti(count = 36) {
    const layer = document.getElementById("confettiLayer");
    layer.innerHTML = "";
    const colors = ["#10B981", "#F5B700", "#FB7185", "#6366F1", "#38BDF8", "#F97316"];
    for (let i = 0; i < count; i++) {
      const piece = document.createElement("div");
      piece.className = "confetti-piece";
      piece.style.left = `${Math.random() * 100}%`;
      piece.style.top = `${-10 - Math.random() * 40}px`;
      piece.style.background = colors[i % colors.length];
      piece.style.animationDelay = `${Math.random() * 0.35}s`;
      layer.appendChild(piece);
    }
    setTimeout(() => (layer.innerHTML = ""), 2000);
  }

  function isBedtimeActive() {
    if (!state.bedtimeEnabled) return false;
    if (state.bedtimeManualOverride !== null) return state.bedtimeManualOverride;
    return isRealBedtimeNow();
  }
  function getCooldownLeftSec() {
    return Math.max(0, Math.ceil((state.cooldownUntil - Date.now()) / 1000));
  }
  function fmtMMSS(totalSec) {
    return `${String(Math.floor(totalSec / 60)).padStart(2, "0")}:${String(totalSec % 60).padStart(2, "0")}`;
  }

  // ---------- Core Flows ----------
  function getUnlockedBonusCount(basicCorrect) {
    // 2基=1進, 3基=2進, 4基=3進 (+ Mystery Chest eligibility), 0-1基=0進
    if (basicCorrect >= 4) return 3;
    if (basicCorrect === 3) return 2;
    if (basicCorrect === 2) return 1;
    return 0;
  }

  function startBasicQuest() {
    stopSpeechImmediately();
    rollOverCalendars(state);
    if (isBedtimeActive() || getCooldownLeftSec() > 0 || state.quotaLeft <= 0 || getRemainingDailyMinutes() <= 0) return;
    const info = getAgeInfo(state);
    const basicQuestions = drawQuestions(info.grade, info.level, "basic", 4);
    const bonusPool = drawQuestions(info.grade, info.level, "bonus", 3);
    // Preload ALL upcoming question visuals right away to prevent blank load or white flashes
    preloadSessionAssets([...basicQuestions, ...bonusPool]);

    const initialFloor = Math.min(BASIC_FLOOR_MIN, getEffectiveRoundCapNow());
    session = {
      level: info.level,
      grade: info.grade,
      basicQuestions,
      bonusPool,
      bonusQuestions: [],
      bonusTargetCount: 0,
      chestEligible: false,
      hiddenChestQIndex: -1,
      chestFound: false,
      qIndex: 0,
      answered: false,
      selectedIdx: null,
      basicCorrect: 0,
      bonusCorrect: 0,
      correctStreak: 0,
      earnedMinutes: Math.max(1, initialFloor),
      actionCard: null,
      chestResult: null,
      chestOpened: false,
      isPityRedeemOnly: false,
      playInitialSec: 0,
      playRemainingSec: 0,
      playElapsedSec: 0,
      playMinutesCommitted: false,
      handBackStarAwarded: false,
      warned5Min: false
    };
    view = "quiz_basic";
    hideFeedbackOverlay();
    render();
    speak(loc(session.basicQuestions[0].speechText));
  }

  function addEarnedMinutes(add) {
    const cap = getEffectiveRoundCapNow();
    const before = session.earnedMinutes || 0;
    session.earnedMinutes = Math.min(cap, before + add);
    return Math.max(0, session.earnedMinutes - before);
  }

  function abandonCurrentRound() {
    stopSpeechImmediately();
    openConfirmModal(t("quiz.abandonBtn"), t("quiz.abandonConfirm"), () => {
      stopSpeechImmediately();
      state.quotaUsedToday = (state.quotaUsedToday || 0) + 1;
      syncQuotaLeft(state);
      saveState();
      session = null;
      hideFeedbackOverlay();
      view = "home";
      render();
      showToast(state.lang === "zh-Hant" ? "已放棄今輪任務並扣除 1 次次數" : "Round abandoned (-1 daily quest)");
    });
  }

  function answerQuestion(idx, isBonus) {
    if (session.answered) return;
    const list = isBonus ? session.bonusQuestions : session.basicQuestions;
    const q = list[session.qIndex];
    session.answered = true;
    session.selectedIdx = idx;
    const isCorrect = idx === q.correctIndex;
    const addMin = isBonus ? BONUS_PER_CORRECT : BASIC_PER_CORRECT;
    let actualAdded = 0;

    let foundHiddenChestNow = false;

    if (isCorrect) {
      if (isBonus) {
        session.bonusCorrect++;
        if (session.chestEligible && !session.chestFound && session.qIndex === session.hiddenChestQIndex) {
          session.chestFound = true;
          foundHiddenChestNow = true;
        }
      } else {
        session.basicCorrect++;
      }
      session.correctStreak = (session.correctStreak || 0) + 1;
      actualAdded = addEarnedMinutes(addMin);
      const speechKey = session.correctStreak >= 2 ? "quiz.correctSpeechStreak" : "quiz.correctSpeechFirst";
      if (foundHiddenChestNow) {
        speak(state.lang === "zh-Hant"
          ? "嘩！搵到神秘寶箱啦！完成埋剩低題目就可以打開！"
          : "Wow! You found the Mystery Chest! Finish the remaining stages to open it!");
        launchConfetti(48);
      } else {
        speak(t(speechKey, { add: actualAdded }));
        launchConfetti(26);
      }
      if (actualAdded < addMin) {
        const roundCap = getMaxRoundMinutes();
        const dailyLeft = getRemainingDailyMinutes();
        const reason = dailyLeft < roundCap
          ? (state.lang === "zh-Hant" ? `已達今日剩餘上限 ${dailyLeft} 分鐘！` : `Daily remaining cap (${dailyLeft} min) reached!`)
          : (state.lang === "zh-Hant" ? `已達單輪上限 ${roundCap} 分鐘！` : `Round cap (${roundCap} min) reached!`);
        showToast(`⏱️ ${reason}`);
      }
    } else {
      session.correctStreak = 0;
      // If child missed the randomly hidden chest question on a 4/4 run, gently slide hidden chest to next remaining question so they still get a fair surprise shot
      if (isBonus && session.chestEligible && !session.chestFound && session.qIndex === session.hiddenChestQIndex && session.qIndex < list.length - 1) {
        session.hiddenChestQIndex = session.qIndex + 1;
      }
      speak(t("quiz.wrongFeedback"));
    }

    // Highlight answer on quiz card behind, then immediately show animated character feedback interstitial!
    render();
    showFeedbackOverlay(q, isCorrect, isCorrect ? actualAdded : addMin, isBonus, foundHiddenChestNow);
  }

  // ---------- Part 三: Answer Feedback Interstitial Transition ----------
  function showFeedbackOverlay(q, isCorrect, addMin, isBonus, foundHiddenChestNow = false) {
    const overlay = document.getElementById("feedbackOverlay");
    const list = isBonus ? session.bonusQuestions : session.basicQuestions;
    const isLast = session.qIndex === list.length - 1;
    const nextLabel = isLast ? t("quiz.seeResultBtn") : t("quiz.nextBtn");
    const isZh = state.lang === "zh-Hant";

    // Current Level assigned character (Level 1 -> sister, Level 2 -> hero, Level 3 -> brother)
    const roleId = getRoleIdForLevel(session.level);
    const charName = getCharName(roleId);
    const slot = isCorrect ? "correct_thumbsup" : "wrong_hug";
    const imgSrc = getCharImg(roleId, slot);

    const correctOptText = (loc(q.options) || [])[q.correctIndex] || "";
    const rawExp = loc(q.explanation);
    const explanationText = rawExp && rawExp.trim().length > 0 ? rawExp : t("quiz.defaultFallbackExp");

    const sparklesHtml = isCorrect
      ? `<span class="fb-sparkle s1">✨</span><span class="fb-sparkle s2">⭐</span><span class="fb-sparkle s3">👍</span>`
      : `<span class="fb-sparkle s1">💛</span><span class="fb-sparkle s2">🤗</span>`;

    const hiddenChestBanner = foundHiddenChestNow
      ? `<div class="fb-chest-found">🎁 ${isZh ? "✨ 搵到神秘寶箱啦！完成埋剩低題目就可以打開！" : "✨ You found the Mystery Chest! Finish the remaining stages to open it!"}</div>`
      : "";

    overlay.innerHTML = `
      <div class="feedback-sheet ${isCorrect ? "is-correct" : "is-wrong"}">
        <div class="fb-char-stage">
          ${sparklesHtml}
          <img class="fb-char-img ${isCorrect ? "anim-correct" : "anim-wrong"}" src="${imgSrc}" width="168" height="168" decoding="sync" alt="${charName}" />
        </div>
        <span class="fb-role-pill ${isCorrect ? "ok" : "hug"}">${charName}</span>
        ${hiddenChestBanner}
        <h3 class="fb-title ${isCorrect ? "ok" : "hug"}">
          ${isCorrect ? t("quiz.correctTitle", { add: addMin }) : t("quiz.wrongTitle")}
        </h3>
        <div class="fb-exp-box">
          <div class="fb-answer-chip">✓ ${t("quiz.correctAnswerLabel")}${correctOptText}</div>
          <div>${explanationText}</div>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1.45fr;gap:8px">
          <button class="btn btn-soft" id="btnReadFbExp" style="font-size:13px">${t("quiz.readExpBtn")}</button>
          <button class="btn btn-primary" id="btnFbNext">${nextLabel} →</button>
        </div>
      </div>
    `;
    overlay.classList.remove("hidden");

    document.getElementById("btnReadFbExp").onclick = () => {
      if (!state.soundOn) { state.soundOn = true; saveState(); renderTopBar(); }
      speak(explanationText);
    };
    document.getElementById("btnFbNext").onclick = () => {
      stopSpeechImmediately();
      hideFeedbackOverlay();
      nextQuestion(isBonus);
    };
  }

  function hideFeedbackOverlay() {
    const overlay = document.getElementById("feedbackOverlay");
    if (overlay) {
      overlay.classList.add("hidden");
      overlay.innerHTML = "";
    }
  }

  function nextQuestion(isBonus) {
    stopSpeechImmediately();
    const list = isBonus ? session.bonusQuestions : session.basicQuestions;
    session.qIndex++;
    session.answered = false;
    session.selectedIdx = null;
    if (session.qIndex < list.length) {
      render();
      speak(loc(list[session.qIndex].speechText));
    } else if (!isBonus) {
      // Cumulative Basic -> Advanced Unlock: 2基=1進, 3基=2進, 4基=3進 + chestEligible
      const unlocked = getUnlockedBonusCount(session.basicCorrect);
      session.bonusTargetCount = unlocked;
      session.chestEligible = session.basicCorrect >= 4;
      const pool = session.bonusPool && session.bonusPool.length > 0 ? session.bonusPool : session.bonusQuestions;
      session.bonusQuestions = pool.slice(0, unlocked);
      session.hiddenChestQIndex = session.chestEligible && unlocked > 0
        ? Math.floor(Math.random() * unlocked)
        : -1;
      session.chestFound = false;

      state.quotaUsedToday = (state.quotaUsedToday || 0) + 1;
      syncQuotaLeft(state);
      saveState();
      view = "basic_summary";
      render();
      launchConfetti(28);
    } else if (session.chestEligible) {
      // Only 4/4 basic + completed all 3 advanced proceeds to Real-Life Action Card -> Parent Confirm -> Mystery Chest!
      pickActionCard();
      view = "action_card";
      render();
      speak(loc(session.actionCard.speechText));
    } else {
      // 2/4 (1 advanced) or 3/4 (2 advanced) finishes directly into Play Timer!
      launchConfetti(32);
      startPlayTimer();
    }
  }

  function startBonusChallenge() {
    stopSpeechImmediately();
    if (!session.bonusQuestions || session.bonusQuestions.length === 0) {
      startPlayTimer();
      return;
    }
    session.qIndex = 0;
    session.answered = false;
    session.selectedIdx = null;
    preloadSessionAssets(session.bonusQuestions);
    view = "quiz_bonus";
    render();
    speak(loc(session.bonusQuestions[0].speechText));
  }

  function pickActionCard() {
    const all = DATA.action_cards.cards;
    const level = session.level;
    let pool = all.filter(c => c.levels.includes(level) && (state.weekendMode ? true : !c.weekendOnly));
    if (state.weekendMode) {
      const weekendPool = pool.filter(c => c.weekendOnly);
      if (weekendPool.length > 0 && Math.random() < 0.65) pool = weekendPool;
    }
    if (pool.length === 0) pool = all;
    session.actionCard = pool[Math.floor(Math.random() * pool.length)];
  }

  // ---------- Mystery Chest Drop Engine ----------
  function prepareChest(isPityRedeem = false) {
    stopSpeechImmediately();
    if (isPityRedeem) {
      session = { earnedMinutes: 0, chestOpened: false, chestResult: null, isPityRedeemOnly: true };
    } else {
      session.chestOpened = false;
      session.chestResult = null;
      session.isPityRedeemOnly = false;
    }
    view = "chest";
    render();
  }

  function openMysteryChest() {
    if (session.chestOpened) return;
    rollOverCalendars(state);
    const cfg = DATA.rewards;
    let tierKey = "common";
    let capShifted = false;
    let pityTriggered = false;

    if (session.isPityRedeemOnly) {
      state.stars = Math.max(0, state.stars - cfg.rules.pityStarsRequired);
      tierKey = "legendary";
      pityTriggered = true;
    } else {
      let wCommon = cfg.tiers.common.baseWeight;
      let wDelight = cfg.tiers.delight.baseWeight;
      let wLegendary = cfg.tiers.legendary.baseWeight;
      if (state.legendaryCountThisWeek >= cfg.rules.legendaryWeeklyCap) { wDelight += wLegendary; wLegendary = 0; capShifted = true; }
      if (state.delightCountToday >= cfg.rules.delightDailyCap) { wCommon += wDelight; wDelight = 0; }
      const roll = Math.random() * 100;
      if (roll < wLegendary) tierKey = "legendary";
      else if (roll < wLegendary + wDelight) tierKey = "delight";
      else tierKey = "common";
    }

    const tierObj = cfg.tiers[tierKey];
    let reward = tierObj.rewards[Math.floor(Math.random() * tierObj.rewards.length)];
    // Apply parent custom Legendary / Delight text if configured (fallback to default examples when blank)
    if (tierKey === "legendary" && state.customLegendaryText && state.customLegendaryText.trim()) {
      const txt = state.customLegendaryText.trim();
      reward = {
        ...reward,
        title: { "zh-Hant": `👑 ${txt}`, en: `👑 ${txt}` },
        desc: { "zh-Hant": "家長預設嘅傳說大獎，快啲搵爸爸媽媽兌現啦！", en: "Your parent's custom Legendary Prize — show Mom or Dad to claim!" }
      };
    } else if (tierKey === "delight" && state.customDelightText && state.customDelightText.trim()) {
      const txt = state.customDelightText.trim();
      reward = {
        ...reward,
        title: { "zh-Hant": `💝 ${txt}`, en: `💝 ${txt}` },
        desc: { "zh-Hant": "家長預設嘅親子小確幸，今日一齊享受！", en: "Your parent's custom Little Delight — enjoy together today!" }
      };
    }

    if (tierKey === "legendary" && !pityTriggered) state.legendaryCountThisWeek++;
    if (tierKey === "delight") state.delightCountToday++;
    let hitRoundCap = false;
    if (reward.effect === "add_minutes") {
      const added = addEarnedMinutes(reward.value);
      if (added < reward.value) hitRoundCap = true;
    } else if (reward.effect === "add_stars" || reward.effect === "cheer_and_star") {
      state.stars = (state.stars || 0) + reward.value;
    }

    state.rewardLog.unshift({ date: todayKey(), tier: tierKey, title: reward.title });
    state.rewardLog = state.rewardLog.slice(0, 12);
    saveState();

    session.chestOpened = true;
    session.chestResult = { tierKey, tierObj, reward, capShifted, pityTriggered, hitRoundCap };
    render();
    launchConfetti(tierKey === "legendary" ? 65 : 35);
    speak(`${loc(tierObj.label)}！${loc(reward.title)}`);
  }

  // ---------- 10-Star Auto-Redemption Modal (Links to Parent Custom Rewards) ----------
  function openTenStarRedeemModal() {
    stopSpeechImmediately();
    if ((state.stars || 0) < 10) return;
    const isZh = state.lang === "zh-Hant";
    const overflow = Math.max(0, state.stars - 10);
    const backdrop = document.getElementById("modalBackdrop");
    const card = document.getElementById("modalCard");
    backdrop.classList.add("blur-bg");
    card.className = "modal-card star-redeem-modal";

    let selectedIdx = 0;
    const rewards = state.customRewards || cloneDefaultCustomRewards();

    function renderRedeemBody() {
      const cardsHtml = rewards.map((slot, idx) => {
        const label = getCustomRewardLabel(slot, idx, state.lang);
        const sel = idx === selectedIdx ? "selected" : "";
        return `
          <button type="button" class="reward-pick-card ${sel}" data-ridx="${idx}">
            <span class="reward-pick-check">${idx === selectedIdx ? "✓" : ""}</span>
            <span class="reward-pick-icon">${slot.icon || "🎁"}</span>
            <span class="reward-pick-label">${label}</span>
          </button>
        `;
      }).join("");

      const chosenSlot = rewards[selectedIdx] || rewards[0];
      const chosenLabel = getCustomRewardLabel(chosenSlot, selectedIdx, state.lang);
      const overflowHint = overflow > 0
        ? (isZh ? `目前 ${state.stars} 粒星，兌換扣 10 粒後保留 ${overflow} 粒星！` : `${state.stars} stars collected — ${overflow} star(s) kept after redeeming!`)
        : (isZh ? "你儲滿 10 粒閃閃星星啦！揀一份最想要嘅獎勵：" : "You collected 10 shiny stars! Pick your reward:");

      card.innerHTML = `
        <div class="modal-scroll">
          <div class="star-redeem-head">
            <img src="${getCharImg("hero", "correct_thumbsup")}" alt="celebrate" />
            <div>
              <h3>⭐ ${isZh ? "滿 10 粒星星！自動兌換獎勵" : "10 Stars Full! Pick Your Reward"}</h3>
              <p>${overflowHint}</p>
            </div>
          </div>

          <div class="reward-pick-grid">${cardsHtml}</div>

          <div style="display:grid;grid-template-columns:1fr 1.6fr;gap:8px;margin-top:12px">
            <button type="button" class="btn btn-soft" id="btnStarRedeemLater" style="font-size:13px">${isZh ? "稍後再揀" : "Later"}</button>
            <button type="button" class="btn btn-gold" id="btnStarRedeemConfirm" style="border-radius:9999px">
              🎁 ${isZh ? `確認兌換「${chosenLabel}」` : `Claim "${chosenLabel}"`}
            </button>
          </div>
        </div>
      `;

      card.querySelectorAll(".reward-pick-card").forEach(btn => {
        btn.onclick = () => {
          selectedIdx = parseInt(btn.dataset.ridx, 10);
          renderRedeemBody();
        };
      });
      document.getElementById("btnStarRedeemLater").onclick = closeModal;
      document.getElementById("btnStarRedeemConfirm").onclick = () => {
        const slot = rewards[selectedIdx] || rewards[0];
        const zhLbl = getCustomRewardLabel(slot, selectedIdx, "zh-Hant");
        const enLbl = getCustomRewardLabel(slot, selectedIdx, "en");
        const icon = slot.icon || "🎁";
        state.stars = Math.max(0, (state.stars || 0) - 10);
        const voucher = {
          id: `V-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          icon,
          labelZh: zhLbl,
          labelEn: enLbl,
          createdDate: todayKey(),
          redeemed: false,
          redeemedDate: null
        };
        if (!Array.isArray(state.vouchers)) state.vouchers = [];
        state.vouchers.unshift(voucher);
        state.vouchers = state.vouchers.slice(0, 20);
        state.rewardLog.unshift({
          date: todayKey(),
          tier: "star_pity",
          title: {
            "zh-Hant": `🎫 ${icon} ${zhLbl}（10星兌換券）`,
            en: `🎫 ${icon} ${enLbl} (10-Star Voucher)`
          }
        });
        state.rewardLog = state.rewardLog.slice(0, 15);
        saveState();
        render();
        launchConfetti(60);

        const chosenShow = isZh ? zhLbl : enLbl;
        const remainNote = isZh
          ? `已扣減 10 粒星，目前保留 ${state.stars} / 10 粒星！`
          : `10 stars used — ${state.stars} / 10 star(s) kept!`;
        card.innerHTML = `
          <div class="modal-scroll" style="text-align:center">
            <div class="voucher-issued-badge">🎫 ${isZh ? "已生成兌換券（等爸爸媽媽安排時間）" : "Voucher Issued (Mom & Dad will schedule!)"}</div>
            <div class="voucher-ticket-card">
              <div class="voucher-ticket-icon">${icon}</div>
              <div class="voucher-ticket-name">${chosenShow}</div>
              <div class="voucher-ticket-sub">${isZh ? "已存入「家長設定 → 待兌換券」，等爸爸媽媽得閒同你安排兌現！" : "Saved under Parent Settings → Pending Vouchers for Mom & Dad to fulfill!"}</div>
            </div>
            <div style="font-size:12.5px;font-weight:800;color:var(--state-focus);margin:10px 0 14px">⭐ ${remainNote}</div>
            <button type="button" class="btn btn-primary" id="btnVoucherDone" style="border-radius:9999px">${isZh ? "太好啦！收好兌換券" : "Yay! Keep Voucher"}</button>
          </div>
        `;
        document.getElementById("btnVoucherDone").onclick = closeModal;
        speak(isZh
          ? `太好啦！已經生成${zhLbl}兌換券，等爸爸媽媽得閒同你安排時間啦！`
          : `Awesome! Your ${enLbl} voucher is ready — Mom and Dad will schedule it for you!`);
      };
    }

    renderRedeemBody();
    backdrop.classList.remove("hidden");
    backdrop.onclick = e => { if (e.target === backdrop) closeModal(); };
    launchConfetti(45);
    speak(isZh ? "嘩！你儲滿十粒星星啦！快啲揀一份心水獎勵啦！" : "Wow! You collected 10 stars! Pick your favorite reward!");
  }

  // ---------- Mock Free -> Pro Upgrade Modal (UI Concept Only · No Real Billing) ----------
  function openMockUpgradeModal(returnToSettings = false) {
    stopSpeechImmediately();
    const isZh = state.lang === "zh-Hant";
    const backdrop = document.getElementById("modalBackdrop");
    const card = document.getElementById("modalCard");
    backdrop.classList.add("blur-bg");
    card.className = "modal-card upgrade-modal";

    card.innerHTML = `
      <div class="modal-scroll">
        <div class="modal-header-char">
          <img src="${getCharImg("hero", "idle")}" alt="Pro" />
          <div>
            <h3>👑 ${isZh ? "升級做完先玩 Pro" : "Upgrade to DoFirst Pro"}</h3>
            <p>${isZh ? "解鎖每日 1–5 次、單輪／每日時間上限、自訂宵禁與 6 款獎勵兌換券" : "Unlock 1–5 daily quests, custom time caps, bedtime & 6 reward vouchers"}</p>
          </div>
        </div>

        <div class="upgrade-mock-note">🧪 ${isZh ? "純 UI 概念測試視窗 · 不會連接真實付款或扣費" : "Mock UI preview only · No real payment or billing"}</div>

        <div class="upgrade-plan-card recommended">
          <div class="upgrade-badge">${isZh ? "最受家長歡迎" : "MOST POPULAR"}</div>
          <div class="upgrade-plan-title">🌟 ${isZh ? "年費訂閱（含 7 日免費試用）" : "Annual Plan (7-Day Free Trial)"}</div>
          <div class="upgrade-plan-desc">${isZh ? "完整解鎖每日 1–5 次任務、單輪 20–60 分／每日 30–120 分上限、自訂宵禁起止時間及 6 款親子兌換券，並包日後新題庫更新。" : "Full access to 1–5 daily quests, custom round & daily limits, bedtime hours, 6 reward vouchers & future content updates."}</div>
          <button type="button" class="btn btn-primary" id="btnMockAnnual" style="border-radius:9999px;margin-top:8px">
            ${isZh ? "模擬開始 7 日免費試用 → 切換 Pro" : "Mock 7-Day Trial → Switch to Pro"}
          </button>
        </div>

        <div class="upgrade-plan-card">
          <div class="upgrade-plan-title">💎 ${isZh ? "終身買斷（一次付費永久解鎖）" : "Lifetime Unlock (One-Time Purchase)"}</div>
          <div class="upgrade-plan-desc">${isZh ? "零月費壓力，永久解鎖全部 Pro 家長時間規則、自訂獎勵清單與小魔王一家主題。" : "Pay once, unlock all Pro rules, custom rewards & Little Demon family forever."}</div>
          <button type="button" class="btn btn-gold" id="btnMockLifetime" style="border-radius:9999px;margin-top:8px">
            ${isZh ? "模擬終身買斷 → 切換 Pro" : "Mock Lifetime Unlock → Switch to Pro"}
          </button>
        </div>

        <button type="button" class="btn btn-soft" id="btnMockClose" style="margin-top:4px">${isZh ? "先繼續用免費版（每日 1 次 · 單輪 30 分鐘）" : "Keep Free Plan (1/day · 30 min max)"}</button>
      </div>
    `;
    backdrop.classList.remove("hidden");
    backdrop.onclick = e => { if (e.target === backdrop) closeModal(); };

    const activateMockPro = (label) => {
      state.planTier = "pro";
      syncQuotaLeft(state);
      saveState();
      closeModal();
      render();
      launchConfetti(36);
      showToast(isZh ? `👑 已模擬啟用「${label}」（Pro 付費版）！` : `👑 Mock "${label}" activated (Pro Plan)!`);
      if (returnToSettings) openParentSettingsModal(false, parentSettingsRoute);
    };
    document.getElementById("btnMockAnnual").onclick = () => activateMockPro(isZh ? "年費訂閱" : "Annual Plan");
    document.getElementById("btnMockLifetime").onclick = () => activateMockPro(isZh ? "終身買斷" : "Lifetime");
    document.getElementById("btnMockClose").onclick = () => {
      closeModal();
      if (returnToSettings) openParentSettingsModal(false, parentSettingsRoute);
    };
  }

  // ---------- Play Timer & Cooldown (With 5-Min Anti-Gaming Floor + Daily Cap Commit) ----------
  function startPlayTimer() {
    stopSpeechImmediately();
    rollOverCalendars(state);
    const capNow = getEffectiveRoundCapNow();
    const cappedMin = Math.min(capNow, Math.max(1, session.earnedMinutes));
    session.earnedMinutes = cappedMin;
    if (!session.playMinutesCommitted) {
      session.playMinutesCommitted = true;
      state.dailyMinutesUsed = (state.dailyMinutesUsed || 0) + cappedMin;
      saveState();
    }
    session.playInitialSec = cappedMin * 60;
    session.playRemainingSec = cappedMin * 60;
    session.playElapsedSec = 0;
    session.handBackStarAwarded = false;
    session.warned5Min = session.playRemainingSec <= 300;
    view = "play_timer";
    render();
  }

  function triggerHandBackEarly() {
    stopSpeechImmediately();
    const playedSec = session?.playElapsedSec || 0;
    const earnedStar = playedSec >= MIN_PLAY_FOR_STAR_SEC;
    session.handBackStarAwarded = earnedStar;
    if (earnedStar) {
      state.stars = (state.stars || 0) + 1;
      saveState();
    }
    view = "handback_proud";
    render();
    launchConfetti(earnedStar ? 42 : 20);
    if (earnedStar && state.stars >= 10) {
      openTenStarRedeemModal();
    } else if (earnedStar) {
      speak(t("playTimer.handBackSuccess"));
    } else {
      speak(state.lang === "zh-Hant"
        ? "你咁乖提早交還手機呀！下次玩滿五分鐘再主動收機就會獲得閃閃星星！"
        : "Great job putting it away early! Play at least 5 minutes before handing back to earn a shiny star!");
    }
  }

  function finishPlayAndStartCooldown() {
    stopSpeechImmediately();
    state.cooldownUntil = Date.now() + getCooldownMinutes() * 60 * 1000;
    saveState();
    session = null;
    view = "home";
    render();
  }

  // ---------- Context-Aware Parental Gate (Fix 3: Settings=Dad vs Action Card=Mom!) ----------
  function openParentalGate(onUnlocked, mode = "settings") {
    stopSpeechImmediately();
    const a = 4 + Math.floor(Math.random() * 6);
    const b = 3 + Math.floor(Math.random() * 7);
    const answer = a * b;
    const isAction = mode === "action_confirm";
    const title = isAction ? t("parentGate.actionTitle") : t("parentGate.title");
    const desc = isAction ? t("parentGate.actionDesc") : t("parentGate.desc");
    const btnText = isAction ? t("parentGate.actionConfirmBtn") : t("parentGate.confirmBtn");
    const roleId = isAction ? "mom" : "dad";
    const slot = isAction ? "approve" : "idle";

    const backdrop = document.getElementById("modalBackdrop");
    const card = document.getElementById("modalCard");
    backdrop.classList.add("blur-bg");
    card.className = "modal-card";
    card.innerHTML = `
      <div class="modal-scroll">
        <div class="modal-header-char">
          <img src="${getCharImg(roleId, slot)}" alt="${getCharName(roleId)}" />
          <div>
            <h3>${isAction ? "✅" : "🛡️"} ${title}</h3>
            <p>${desc}</p>
          </div>
        </div>
        <div class="gate-math">${a} × ${b} = ?</div>
        <input type="number" inputmode="numeric" class="input-box" id="gateInput" placeholder="${t("parentGate.placeholder")}" />
        <div id="gateErr" style="color:var(--state-danger);font-size:12px;font-weight:700;min-height:18px;margin-bottom:8px;text-align:center"></div>
        <div style="display:grid;grid-template-columns:1fr 1.5fr;gap:8px">
          <button class="btn btn-soft" id="gateCancel">${t("parentGate.cancelBtn")}</button>
          <button class="btn ${isAction ? "btn-green" : "btn-primary"}" id="gateOk">${btnText}</button>
        </div>
      </div>
    `;
    backdrop.classList.remove("hidden");
    const inp = document.getElementById("gateInput");
    setTimeout(() => inp.focus(), 40);
    document.getElementById("gateCancel").onclick = closeModal;
    const verify = () => {
      if (parseInt(inp.value, 10) === answer) {
        closeModal();
        onUnlocked();
      } else {
        document.getElementById("gateErr").textContent = t("parentGate.wrongAnswer");
        inp.value = "";
        inp.focus();
      }
    };
    document.getElementById("gateOk").onclick = verify;
    inp.onkeydown = e => { if (e.key === "Enter") verify(); };
  }

  // ---------- Parent Settings Two-Tier NavigationStack (1:1 SwiftUI NavigationStack) ----------
  let parentSettingsRoute = "root";

  function openParentSettingsModal(preserveScroll = false, targetRoute = null) {
    if (typeof targetRoute === "string") parentSettingsRoute = targetRoute;
    else if (!preserveScroll) parentSettingsRoute = "root";

    if (!preserveScroll) stopSpeechImmediately();
    rollOverCalendars(state);
    const info = getAgeInfo(state);
    const isZh = state.lang === "zh-Hant";
    const pro = isProPlan();
    const effQuotaMax = getEffectiveDailyQuotaMax();
    const curRoundCap = getMaxRoundMinutes();
    const curDailyCap = getDailyMaxMinutes();
    const dailyUsed = state.dailyMinutesUsed || 0;
    const curCooldown = getCooldownMinutes();
    const backdrop = document.getElementById("modalBackdrop");
    const card = document.getElementById("modalCard");
    const prevScrollEl = (!backdrop.classList.contains("hidden") && card.dataset.modalType === "parentSettings")
      ? card.querySelector(".modal-scroll")
      : null;
    const savedScrollTop = (preserveScroll && prevScrollEl) ? prevScrollEl.scrollTop : 0;
    backdrop.classList.add("blur-bg");
    card.className = "modal-card parent-nav-modal";
    card.dataset.modalType = "parentSettings";

    const escAttr = (str) => String(str || "").replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
    const allowedSubjs = availableSubjectsForLevel(info.level);
    const vouchers = Array.isArray(state.vouchers) ? state.vouchers : [];
    const pendingVouchers = vouchers.filter(v => !v.redeemed);
    const redeemedVouchers = vouchers.filter(v => v.redeemed).slice(0, 4);

    const routeTitles = {
      root: t("parentSettings.title"),
      child: isZh ? "孩子與題庫" : "Child & Questions",
      time: isZh ? "時間與防沉迷" : "Time & Screen Guard",
      rewards: isZh ? "獎勵與兌換券" : "Rewards & Vouchers",
      rules: isZh ? "規則與方案" : "Rules & Plan",
      advanced: isZh ? "進階與重置" : "Advanced & Reset"
    };
    const activeRoute = routeTitles[parentSettingsRoute] ? parentSettingsRoute : "root";
    const closeLbl = isZh ? "完成" : "Done";
    const backLbl = isZh ? "‹ 返回" : "‹ Back";

    const navBarHtml = activeRoute === "root"
      ? `
        <div class="ps-nav-bar">
          <div class="ps-nav-brand">
            <img src="${getCharImg("dad", "idle")}" alt="${getCharName("dad")}" />
            <span class="ps-nav-brand-title">⚙️ ${routeTitles.root}</span>
          </div>
          <button type="button" class="ps-nav-close" id="psClose">${closeLbl}</button>
        </div>
      `
      : `
        <div class="ps-nav-bar">
          <button type="button" class="ps-nav-back" id="psNavBack">${backLbl}</button>
          <div class="ps-nav-title">${routeTitles[activeRoute]}</div>
          <button type="button" class="ps-nav-close" id="psClose">${closeLbl}</button>
        </div>
      `;

    let bodyHtml = "";

    if (activeRoute === "root") {
      const planBadge = pro
        ? `<span class="ps-ov-pill is-pro">💎 Pro</span>`
        : `<span class="ps-ov-pill is-free">🆓 ${isZh ? "免費版" : "Free"}</span>`;
      const voucherBadge = pendingVouchers.length > 0
        ? `<span class="ps-ov-pill is-voucher">${pendingVouchers.length} ${isZh ? "張待換" : "due"}</span>`
        : `<span class="ps-ov-pill is-zero">${isZh ? "0 張" : "0"}</span>`;

      bodyHtml = `
        <div class="ps-overview-card">
          <button type="button" class="ps-ov-item" data-nav="rules">
            <span class="ps-ov-label">${isZh ? "目前方案" : "Plan"}</span>
            ${planBadge}
          </button>
          <button type="button" class="ps-ov-item" data-nav="time">
            <span class="ps-ov-label">${isZh ? "今日已玩" : "Played"}</span>
            <span class="ps-ov-val">${dailyUsed} / ${curDailyCap}${isZh ? " 分" : "m"}</span>
          </button>
          <button type="button" class="ps-ov-item" data-nav="rewards">
            <span class="ps-ov-label">${isZh ? "待兌換券" : "Vouchers"}</span>
            ${voucherBadge}
          </button>
        </div>

        <div class="ps-cat-list">
          <button type="button" class="ps-cat-row" data-nav="child">
            <span class="ps-cat-icon cat-child">👶</span>
            <span class="ps-cat-text">
              <span class="ps-cat-title">${isZh ? "孩子與題庫" : "Child & Questions"}</span>
              <span class="ps-cat-sub">${isZh ? `年齡 (${info.effectiveAge}歲 ${info.grade})、出題學科、朗讀語音` : `Age (${info.effectiveAge}y ${info.grade}), subjects & voice`}</span>
            </span>
            <span class="ps-cat-chevron">›</span>
          </button>

          <button type="button" class="ps-cat-row" data-nav="time">
            <span class="ps-cat-icon cat-time">⏱️</span>
            <span class="ps-cat-text">
              <span class="ps-cat-title">${isZh ? "時間與防沉迷" : "Time & Screen Guard"}</span>
              <span class="ps-cat-sub">${isZh ? "單輪／每日上限、冷卻、睡前宵禁、週末模式" : "Round & daily caps, cooldown, bedtime & weekend"}</span>
            </span>
            <span class="ps-cat-chevron">›</span>
          </button>

          <button type="button" class="ps-cat-row" data-nav="rewards">
            <span class="ps-cat-icon cat-rewards">🎁</span>
            <span class="ps-cat-text">
              <span class="ps-cat-title">${isZh ? "獎勵與兌換券" : "Rewards & Vouchers"}</span>
              <span class="ps-cat-sub">${isZh ? "待兌換券核銷、自訂獎勵清單、寶箱設定" : "Pending vouchers, custom rewards & chest prizes"}</span>
            </span>
            ${pendingVouchers.length > 0 ? `<span class="ps-cat-badge">${pendingVouchers.length}</span>` : ""}
            <span class="ps-cat-chevron">›</span>
          </button>

          <button type="button" class="ps-cat-row" data-nav="rules">
            <span class="ps-cat-icon cat-rules">💎</span>
            <span class="ps-cat-text">
              <span class="ps-cat-title">${isZh ? "規則與方案" : "Rules & Plan"}</span>
              <span class="ps-cat-sub">${isZh ? "目前方案切換、防沉迷與寶箱規則說明" : "Plan switcher, anti-addiction & chest rules"}</span>
            </span>
            <span class="ps-cat-chevron">›</span>
          </button>

          <button type="button" class="ps-cat-row is-muted" data-nav="advanced">
            <span class="ps-cat-icon cat-advanced">🧰</span>
            <span class="ps-cat-text">
              <span class="ps-cat-title">${isZh ? "進階與重置" : "Advanced & Reset"}</span>
              <span class="ps-cat-sub">${isZh ? "模擬進階、重置今日額度、清空本地紀錄" : "Simulate +1 year, reset today & clear local data"}</span>
            </span>
            <span class="ps-cat-chevron">›</span>
          </button>
        </div>

        <div class="ps-help-note" style="text-align:center;margin-top:12px">🛡️ ${isZh ? "家長專區受算術驗證保護，防止小朋友自行改動規則與時間上限。" : "Protected by adult math gate so kids cannot alter rules or limits."}</div>
      `;
    } else if (activeRoute === "child") {
      const agesHtml = [3,4,5,6,7,8,9,10].map(age =>
        `<button class="age-btn ${state.baseAge === age ? "active" : ""}" data-age="${age}">${age}${isZh ? " 歲" : "y"} (${ageToGrade(age)})</button>`
      ).join("");
      const subjectsHtml = allowedSubjs.map(subj => {
        const active = state.enabledSubjects.includes(subj);
        return `<button class="subj-chip ${active ? "active" : ""}" data-subj="${subj}">${SUBJECT_EMOJI[subj]} ${t(`subjects.${subj}`)}</button>`;
      }).join("");
      const voiceCandidates = getCandidateVoices(state.lang);
      const curVoiceUri = state.voicePref?.[state.lang] || "auto";
      const voiceSelectHtml = voiceCandidates.length === 0
        ? `<div class="setting-hint">${t("parentSettings.voiceNone")}</div>`
        : `<select id="psVoiceSelect" style="width:100%;margin-top:8px;padding:9px 10px;border-radius:10px;border:1px solid var(--border-subtle);font-size:13px;font-weight:700;background:var(--bg-surface);color:var(--text-primary)">
            <option value="auto" ${curVoiceUri === "auto" ? "selected" : ""}>${t("parentSettings.voiceAuto")}</option>
            ${voiceCandidates.map(c => {
              const star = c.score >= 150 ? "⭐ " : "";
              const sel = curVoiceUri === c.voice.voiceURI ? "selected" : "";
              return `<option value="${c.voice.voiceURI.replace(/"/g, "&quot;")}" ${sel}>${star}${c.voice.name} (${c.voice.lang})</option>`;
            }).join("")}
          </select>`;

      bodyHtml = `
        <div class="setting-group">
          <div style="font-size:14px;font-weight:800">🎂 ${t("parentSettings.ageSetting")}</div>
          <div class="age-grid">${agesHtml}</div>
          <div class="setting-hint" style="color:var(--state-focus);font-weight:700;margin-top:8px">
            ${t("parentSettings.ageStatusLabel", { baseAge: info.baseAge, years: info.elapsedYears, effectiveAge: info.effectiveAge, grade: info.grade, level: info.level })}
          </div>
          <div class="ps-help-note">${isZh ? "按實際使用年數自動隨歲數進階題目難度；若重新修改歲數會重置自動升級計時。" : "Difficulty automatically advances each year of use; editing the child's age resets auto-progression."}</div>
        </div>

        <div class="setting-group">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
            <div style="font-size:14px;font-weight:800">📚 ${t("parentSettings.subjectSetting")}</div>
            <div style="display:flex;gap:6px">
              <button class="chip-btn" id="psSubjAll" style="padding:4px 10px;font-size:11px;color:var(--state-focus);border-color:var(--state-focus-border);background:var(--state-focus-soft)">${t("parentSettings.subjectSelectAll")}</button>
              <button class="chip-btn" id="psSubjNone" style="padding:4px 10px;font-size:11px;color:var(--state-danger);border-color:var(--state-danger-border);background:var(--state-danger-soft)">${t("parentSettings.subjectClearAll")}</button>
            </div>
          </div>
          <div class="subject-grid">${subjectsHtml}</div>
          ${state.enabledSubjects.filter(s => allowedSubjs.includes(s)).length === 0 ? `<div class="setting-hint" style="color:var(--state-danger);font-weight:700">⚠️ ${t("parentSettings.subjectMinWarn")}</div>` : ""}
          <div class="ps-help-note">${isZh ? "至少保留 1 個學科，題庫會以隨機不重複方式涵蓋已勾選科目。" : "Keep at least 1 subject selected; questions draw randomly without repeats."}</div>
        </div>

        <div class="setting-group">
          <div style="font-size:14px;font-weight:800">🎙️ ${t("parentSettings.voiceSetting")}</div>
          ${voiceSelectHtml}
          <button class="btn btn-soft" id="psTestVoice" style="margin-top:8px">${t("parentSettings.voiceTestBtn")}</button>
          <div class="setting-hint">${t("parentSettings.voiceTip")}</div>
        </div>
      `;
    } else if (activeRoute === "time") {
      const roundCapBtnsHtml = ROUND_CAP_OPTIONS.map(m => {
        const isActive = curRoundCap === m;
        const isLocked = !pro && m !== FREE_MAX_ROUND_MIN;
        return `<button type="button" class="rule-opt-btn ${isActive ? "active" : ""} ${isLocked ? "pro-locked" : ""}" data-roundcap="${m}">${m}${isZh ? " 分" : "m"}${isLocked ? " 🔒" : ""}</button>`;
      }).join("");
      const dailyCapBtnsHtml = DAILY_CAP_OPTIONS.map(m => {
        const isActive = curDailyCap === m;
        const isLocked = !pro && m !== DEFAULT_DAILY_MAX_MIN;
        return `<button type="button" class="rule-opt-btn ${isActive ? "active" : ""} ${isLocked ? "pro-locked" : ""}" data-dailycap="${m}">${m}${isZh ? " 分" : "m"}${isLocked ? " 🔒" : ""}</button>`;
      }).join("");
      const quotaBtnsHtml = DAILY_QUOTA_OPTIONS.map(q => {
        const isActive = effQuotaMax === q;
        const isLocked = !pro && q > 1;
        return `<button type="button" class="rule-opt-btn ${isActive ? "active" : ""} ${isLocked ? "pro-locked" : ""}" data-quota="${q}">${q}${isZh ? " 次" : "×"}${isLocked ? " 🔒" : ""}</button>`;
      }).join("");
      const cooldownBtnsHtml = COOLDOWN_OPTIONS.map(m => {
        const isActive = curCooldown === m;
        const isLocked = !pro && m !== DEFAULT_COOLDOWN_MIN;
        return `<button type="button" class="rule-opt-btn ${isActive ? "active" : ""} ${isLocked ? "pro-locked" : ""}" data-cooldown="${m}">${m}${isZh ? " 分" : "m"}${isLocked ? " 🔒" : ""}</button>`;
      }).join("");

      bodyHtml = `
        <div class="setting-group">
          <div class="ps-section-head">
            <div class="ps-section-title">⏱️ ${isZh ? "單輪與每日遊玩上限" : "Round & Daily Caps"}</div>
            ${!pro ? `<button type="button" class="chip-btn ps-unlock-pro" style="padding:3px 8px;font-size:11px;background:var(--state-reward-soft);border-color:var(--state-reward-border);color:var(--state-reward-deep)">🔒 ${isZh ? "升級自訂" : "Unlock Pro"}</button>` : ""}
          </div>

          <div class="rule-sub-label"><span>${isZh ? "單輪最高遊玩上限" : "Max Playtime Per Round"}</span>${!pro ? `<span class="ps-free-lock-tag">(${isZh ? "免費版鎖定 30 分鐘" : "Free locked to 30m"})</span>` : ""}</div>
          <div class="rule-opt-grid cols-4">${roundCapBtnsHtml}</div>

          <div class="rule-sub-label" style="margin-top:10px"><span>${isZh ? `每日總遊玩上限（今日已用 ${dailyUsed} / ${curDailyCap} 分鐘）` : `Daily Total Cap (${dailyUsed} / ${curDailyCap}m)`}</span>${!pro ? `<span class="ps-free-lock-tag">(${isZh ? "免費版鎖定 90 分鐘" : "Free locked to 90m"})</span>` : ""}</div>
          <div class="rule-opt-grid cols-4">${dailyCapBtnsHtml}</div>
          <div class="ps-help-note">${isZh ? "單輪上限＋每日總上限雙重把關，防止小朋友答得好就無上限狂玩，超出自動鎖定喺剩餘額度內。" : "Dual round + daily caps prevent unlimited bingeing even on perfect scores, auto-clamping to remaining daily time."}</div>
        </div>

        <div class="setting-group">
          <div class="ps-section-head">
            <div class="ps-section-title">⚡ ${isZh ? "每日次數與玩完冷卻" : "Daily Quests & Cooldown"}</div>
          </div>

          <div class="rule-sub-label"><span>${isZh ? "每日任務上限（1–5 次）" : "Daily Quests Limit (1–5)"}</span>${!pro ? `<span class="ps-free-lock-tag">(${isZh ? "免費版鎖定 1 次" : "Free locked to 1"})</span>` : ""}</div>
          <div class="rule-opt-grid cols-5">${quotaBtnsHtml}</div>

          <div class="rule-sub-label" style="margin-top:10px"><span>${isZh ? "每次玩完冷卻時間" : "Cooldown After Play"}</span>${!pro ? `<span class="ps-free-lock-tag">(${isZh ? "免費版鎖定 30 分鐘" : "Free locked to 30m"})</span>` : ""}</div>
          <div class="rule-opt-grid cols-4">${cooldownBtnsHtml}</div>
          <div class="ps-help-note">${isZh ? "每日次數與冷卻時間幫家長自然分隔遊玩時段、讓眼睛休息，由 App 代做醜人減少爭執。" : "Daily attempts and cooldown breaks naturally space out screen sessions and rest eyes with fewer arguments."}</div>
        </div>

        <div class="setting-group">
          <div class="setting-row">
            <span>🌙 ${isZh ? "睡前宵禁" : "Bedtime Lock"} (${state.bedtimeStart}–${state.bedtimeEnd})</span>
            <button type="button" class="toggle-switch ${isBedtimeActive() ? "on" : ""}" id="psToggleBedtime"></button>
          </div>
          <div class="bedtime-range-row ${!pro ? "pro-locked-zone" : ""}" id="psBedtimeZone">
            <label>
              <span>${isZh ? "開始" : "Start"}</span>
              <input type="time" id="psBedStart" value="${state.bedtimeStart}" ${!pro ? "disabled" : ""} />
            </label>
            <span class="bedtime-arrow">→</span>
            <label>
              <span>${isZh ? "結束" : "End"}</span>
              <input type="time" id="psBedEnd" value="${state.bedtimeEnd}" ${!pro ? "disabled" : ""} />
            </label>
          </div>
          <div class="ps-help-note">${isZh ? "設定時段內 App 自動切換護眼深藍夜間模式並拒絕派任務，交由魔王媽媽準時熄燈陪瞓。" : "During bedtime hours the app switches to night mode and stops issuing quests so Mom Demon handles lights-out."}</div>
        </div>

        <div class="setting-group">
          <div class="setting-row">
            <span>🎉 ${t("parentSettings.weekendSetting")}</span>
            <button class="toggle-switch ${state.weekendMode ? "on" : ""}" id="psToggleWeekend"></button>
          </div>
          <div class="ps-help-note">${isZh ? "開啟後才會出現週末限定長任務卡，把週末親子互動與平日返學分開，減少平日忙亂。" : "Separates weekend-only action cards from busy school days to keep weekday routines calm."}</div>
        </div>
      `;
    } else if (activeRoute === "rewards") {
      const rewardsList = state.customRewards || cloneDefaultCustomRewards();
      const rewardSlotsHtml = rewardsList.map((slot, idx) => {
        const ph = isZh ? `留空顯示「獎勵${idx + 1}」` : `Blank → "Reward ${idx + 1}"`;
        const iconOpts = REWARD_ICON_CHOICES.map(ic =>
          `<option value="${ic}" ${slot.icon === ic ? "selected" : ""}>${ic}</option>`
        ).join("");
        return `
          <div class="reward-edit-row ${!pro ? "pro-locked-row" : ""}">
            <span class="reward-slot-num">${idx + 1}</span>
            <select class="reward-icon-sel" data-ridx="${idx}" ${!pro ? "disabled" : ""}>${iconOpts}</select>
            <input type="text" class="reward-text-inp" data-ridx="${idx}" maxlength="24" value="${escAttr(slot.text)}" placeholder="${ph}" ${!pro ? "disabled" : ""} />
          </div>
        `;
      }).join("");

      const vouchersHtml = vouchers.length === 0
        ? `<div class="setting-hint" style="margin-top:4px">${isZh ? "暫未有 10 星兌換券；儲滿 10 粒星後會自動生成待安排兌換券。" : "No 10-star vouchers yet — they appear here once your child collects 10 stars."}</div>`
        : [
            ...pendingVouchers.map(v => `
              <div class="voucher-row pending">
                <div class="voucher-row-info">
                  <span class="voucher-row-title">${v.icon || "🎁"} ${isZh ? v.labelZh : v.labelEn}</span>
                  <span class="voucher-row-date">${isZh ? "待安排 · " : "Pending · "}${v.createdDate}</span>
                </div>
                <button type="button" class="voucher-mark-btn" data-vid="${v.id}">✅ ${isZh ? "標記已兌現" : "Mark Done"}</button>
              </div>
            `),
            ...redeemedVouchers.map(v => `
              <div class="voucher-row done">
                <div class="voucher-row-info">
                  <span class="voucher-row-title">${v.icon || "🎁"} ${isZh ? v.labelZh : v.labelEn}</span>
                  <span class="voucher-row-date">${isZh ? "已兌現 · " : "Redeemed · "}${v.redeemedDate || v.createdDate}</span>
                </div>
                <span class="voucher-done-pill">✓ ${isZh ? "已兌現" : "Done"}</span>
              </div>
            `)
          ].join("");

      const logsHtml = state.rewardLog.length === 0
        ? `<div class="setting-hint">${t("parentSettings.rewardLogEmpty")}</div>`
        : state.rewardLog.slice(0, 8).map(item =>
            `<div class="reward-log-item"><span>${loc(item.title)}</span><span style="color:var(--muted);white-space:nowrap">${item.date}</span></div>`
          ).join("");

      bodyHtml = `
        <div class="setting-group">
          <div class="ps-section-head">
            <div class="ps-section-title">🎫 ${isZh ? `待兌換券（${pendingVouchers.length} 張待安排）` : `Pending Vouchers (${pendingVouchers.length})`}</div>
          </div>
          ${vouchersHtml}
        </div>

        <div class="setting-group">
          <div class="ps-section-head">
            <div class="ps-section-title">⭐ ${isZh ? "自訂獎勵清單（10星兌換券）" : "Custom Rewards (10-Star Voucher)"}</div>
            ${!pro ? `<button type="button" class="chip-btn ps-unlock-pro" style="padding:3px 8px;font-size:11px;background:var(--state-reward-soft);border-color:var(--state-reward-border);color:var(--state-reward-deep)">🔒 Pro</button>` : ""}
          </div>
          <div class="ps-help-note" style="margin-top:0;margin-bottom:8px">${isZh ? "玩滿 5 分鐘主動收機獎 1 粒星；滿 10 星自動生成待安排兌換券（可填零成本親子互動）；留空自動顯示「獎勵1」至「獎勵6」。" : "Play ≥5 min & hand back early for +1 star; 10 stars auto-issue a schedulable voucher; blank slots display Reward 1–6."}</div>
          <div class="${!pro ? "pro-locked-zone" : ""}" id="psRewardsZone">
            <div class="reward-edit-list">${rewardSlotsHtml}</div>
          </div>
        </div>

        <div class="setting-group">
          <div class="ps-section-head">
            <div class="ps-section-title">📦 ${isZh ? "寶箱獎勵自訂與上限統計" : "Chest Prizes & Weekly Caps"}</div>
            ${!pro ? `<button type="button" class="chip-btn ps-unlock-pro" style="padding:3px 8px;font-size:11px;background:var(--state-reward-soft);border-color:var(--state-reward-border);color:var(--state-reward-deep)">🔒 Pro</button>` : ""}
          </div>
          <div class="${!pro ? "pro-locked-zone" : ""}" id="psChestRewardsZone">
            <div class="rule-sub-label" style="margin-top:0">👑 ${isZh ? "寶箱「傳說大獎」自訂（留空用預設）" : "Custom Legendary Chest Prize (optional)"}</div>
            <input type="text" class="reward-text-inp full" id="psCustomLegendary" maxlength="32" value="${escAttr(state.customLegendaryText)}" placeholder="${isZh ? "例如：週末食麥當勞／買心水貼紙" : "e.g. Weekend treat / favorite sticker pack"}" ${!pro ? "disabled" : ""} />

            <div class="rule-sub-label" style="margin-top:8px">💝 ${isZh ? "寶箱「小確幸」自訂（留空用預設）" : "Custom Little Delight Prize (optional)"}</div>
            <input type="text" class="reward-text-inp full" id="psCustomDelight" maxlength="32" value="${escAttr(state.customDelightText)}" placeholder="${isZh ? "例如：聽日揀早餐／多講 1 個故事" : "e.g. Pick tomorrow's breakfast / +1 bedtime story"}" ${!pro ? "disabled" : ""} />
          </div>
          <div style="margin-top:10px;padding-top:8px;border-top:1px dashed var(--border-subtle);font-size:12.5px">
            <div style="display:flex;justify-content:space-between;margin-bottom:4px">
              <span>👑 ${t("parentSettings.weeklyLegendaryStatus")}</span>
              <strong>${state.legendaryCountThisWeek} / 1</strong>
            </div>
            <div style="display:flex;justify-content:space-between">
              <span>💝 ${t("parentSettings.dailyDelightStatus")}</span>
              <strong>${state.delightCountToday} / 1</strong>
            </div>
          </div>
        </div>

        <details class="ps-details-card">
          <summary>
            <span>📜 ${t("parentSettings.rewardLogTitle")} (${state.rewardLog.length})</span>
            <span class="ps-details-chevron">▾</span>
          </summary>
          <div class="ps-details-body">${logsHtml}</div>
        </details>
      `;
    } else if (activeRoute === "rules") {
      bodyHtml = `
        <div class="setting-group plan-switch-box ${pro ? "is-pro" : "is-free"}">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px">
            <span style="font-size:14px;font-weight:800">${pro ? "💎" : "🆓"} ${isZh ? "目前方案（Demo 測試切換）" : "Current Plan (Demo Switcher)"}</span>
            ${!pro ? `<button type="button" class="chip-btn" id="psOpenUpgradeTop" style="padding:3px 10px;font-size:11px;background:var(--state-reward-soft);border-color:var(--state-reward);color:var(--state-reward-deep)">👑 ${isZh ? "睇升級方案" : "View Pro"}</button>` : `<span style="font-size:11px;font-weight:800;color:var(--state-focus);background:var(--state-focus-soft);padding:2px 8px;border-radius:999px">PRO ${isZh ? "已解鎖" : "Active"}</span>`}
          </div>
          <div class="plan-pill-row">
            <button type="button" class="plan-pill-btn ${!pro ? "active" : ""}" id="psPlanFree">🆓 ${isZh ? "免費版 (1次·30分)" : "Free (1× · 30m)"}</button>
            <button type="button" class="plan-pill-btn ${pro ? "active" : ""}" id="psPlanPro">💎 ${isZh ? "付費版 Pro (全開)" : "Pro (Full)"}</button>
          </div>
          <div class="ps-help-note">${isZh ? "免費版鎖定每日 1 次、單輪 30 分鐘、每日 90 分鐘、冷卻 30 分鐘及預設宵禁／獎勵；Pro 完整解鎖全部彈性自訂。" : "Free locks 1/day, 30m round, 90m daily, 30m cooldown & default bedtime/rewards; Pro unlocks all customization."}</div>
        </div>

        <div class="setting-group">
          <div style="font-size:14px;font-weight:800">📖 ${isZh ? "防沉迷與獎賞完整規則說明" : "Complete Rules & Safeguards"}</div>
          <div class="ps-rule-list">
            <div class="ps-rule-item">
              <div class="ps-rule-item-title">🎯 ${isZh ? "累計答中解鎖進階題（2基=1進、3基=2進、4基=3進）" : "Cumulative Unlock (2→1, 3→2, 4→3 Advanced)"}</div>
              <div class="ps-rule-item-desc">${isZh ? "基礎必答 4 題（保底 10 分鐘，每答中 +5 分鐘，答錯不扣時）。答中 2／3／4 題分別解鎖 1／2／3 題進階題（每答中 +10 分鐘），總時長自動受單輪與每日上限把關。" : "4 Basic questions (10m floor, +5m each). Getting 2/3/4 right unlocks 1/2/3 Advanced questions (+10m each), strictly clamped by round & daily caps."}</div>
            </div>
            <div class="ps-rule-item">
              <div class="ps-rule-item-title">📦 ${isZh ? "神秘寶箱解鎖條件（隨機藏於進階題）" : "Mystery Chest Unlock Condition"}</div>
              <div class="ps-rule-item-desc">${isZh ? "只有基礎 4/4 全中時才具備寶箱資格，並於 3 題進階題中隨機出現驚喜提示；小朋友必須完成全部 3 題進階 ＋ 現實行動卡 ＋ 家長算術驗證確認後先可以正式開箱。" : "Triggered only on 4/4 Basic: a hidden surprise appears during the 3 Advanced stages, requiring all 3 stages + Real-Life Action Card + Parent verification to open."}</div>
            </div>
            <div class="ps-rule-item">
              <div class="ps-rule-item-title">🎲 ${isZh ? "寶箱出箱率與每週防爆表機制" : "Drop Odds & Weekly Parent Cap"}</div>
              <div class="ps-rule-item-desc">${isZh ? "普通箱 70%（加時／星星）／ 小確幸 25%（每日上限 1 次，零成本互動）／ 傳說大獎 5%（每週強制上限 1 次，抽中後當週自動併入小確幸，避免家長大獎爆表）。" : "Common 70% / Little Delight 25% (max 1/day) / Legendary 5% (hard cap 1/week, auto-shifts into Delight once won)."}</div>
            </div>
            <div class="ps-rule-item">
              <div class="ps-rule-item-title">⭐ ${isZh ? "5 分鐘防刷星 ＋ 10 星自動兌換券" : "5-Min Anti-Gaming Star & 10-Star Voucher"}</div>
              <div class="ps-rule-item-desc">${isZh ? "實際玩滿 5 分鐘後主動撳「我準備好收機」先會獎 +1 粒星，杜絕秒收機刷星。儲滿 10 粒自動生成待安排「兌換券」，等大人得閒再兌現，唔會造成即時壓力。" : "Must play at least 5 minutes before early hand-back awards +1 star. Collecting 10 stars auto-issues a schedulable voucher with zero instant-fulfillment pressure."}</div>
            </div>
            <div class="ps-rule-item">
              <div class="ps-rule-item-title">🛡️ ${isZh ? "家長專區驗證保護" : "Adult Math Gate Protection"}</div>
              <div class="ps-rule-item-desc">${isZh ? "進入設定與確認行動卡均需通過成人乘法驗證，所有規則由 App 代做醜人執行，家長做隊友陪小朋友闖關。" : "Adult multiplication gate protects all settings and action confirmations so the app enforces boundaries gently."}</div>
            </div>
          </div>
        </div>
      `;
    } else if (activeRoute === "advanced") {
      bodyHtml = `
        <div class="setting-group">
          <div style="font-size:14px;font-weight:800">⏩ ${isZh ? "自動升級測試工具" : "Auto-Progression Test"}</div>
          <div class="setting-hint" style="color:var(--state-focus);font-weight:700;margin-top:6px">
            ${t("parentSettings.ageStatusLabel", { baseAge: info.baseAge, years: info.elapsedYears, effectiveAge: info.effectiveAge, grade: info.grade, level: info.level })}
          </div>
          <div class="ps-help-note">${isZh ? "模擬使用 App 滿 1 年，測試題目學級與角色（妹妹→二哥→大哥）自動進階效果。" : "Simulate +1 year of usage to test automatic grade & character progression."}</div>
          <button class="btn btn-soft" id="psSimYear" style="margin-top:10px">⏩ ${t("parentSettings.simulateYearBtn")}</button>
        </div>

        <div class="setting-group">
          <div style="font-size:14px;font-weight:800">🔄 ${isZh ? "重置今日測試狀態" : "Reset Today's Limits"}</div>
          <div class="ps-help-note">${isZh ? "將今日已用任務次數、今日已玩分鐘、冷卻倒數與手動宵禁狀態歸零（不會清除星星、兌換券或自訂獎勵）。" : "Resets today's quests, minutes used, cooldown & manual bedtime without touching stars, vouchers or custom rewards."}</div>
          <button class="btn btn-soft" id="psResetToday" style="margin-top:10px">🔄 ${t("parentSettings.resetTodayBtn")}</button>
        </div>

        <div class="setting-group danger-zone">
          <div style="font-size:14px;font-weight:800;color:var(--state-danger)">⚠️ ${isZh ? "清空所有本地紀錄" : "Clear All Local Data"}</div>
          <div class="ps-help-note">${isZh ? "會刪除本機儲存嘅星星、兌換券、自訂獎勵與年齡設定並還原為出廠預設值（點擊後會有二次確認視窗防誤觸）。" : "Removes all locally stored stars, vouchers, custom rewards & age settings (includes a confirmation dialog)."}</div>
          <button class="btn btn-danger-outline" id="psResetAll" style="margin-top:10px;background:var(--bg-surface)">🗑️ ${t("parentSettings.resetAllBtn")}</button>
        </div>
      `;
    }

    card.innerHTML = `
      ${navBarHtml}
      <div class="modal-scroll ps-nav-body">
        ${bodyHtml}
      </div>
    `;
    backdrop.classList.remove("hidden");
    backdrop.onclick = null;
    if (preserveScroll && savedScrollTop > 0) {
      const newScrollEl = card.querySelector(".modal-scroll");
      if (newScrollEl) {
        newScrollEl.scrollTop = savedScrollTop;
        requestAnimationFrame(() => { newScrollEl.scrollTop = savedScrollTop; });
      }
    }

    // NavigationStack Bar & Category Row Bindings
    const backBtn = document.getElementById("psNavBack");
    if (backBtn) {
      backBtn.onclick = () => {
        stopSpeechImmediately();
        openParentSettingsModal(false, "root");
      };
    }
    card.querySelectorAll("[data-nav]").forEach(btn => {
      btn.onclick = () => {
        stopSpeechImmediately();
        openParentSettingsModal(false, btn.dataset.nav);
      };
    });
    const closeBtn = document.getElementById("psClose");
    if (closeBtn) {
      closeBtn.onclick = () => {
        if (state.enabledSubjects.filter(s => allowedSubjs.includes(s)).length === 0) {
          showToast(t("parentSettings.subjectMinWarn"));
          if (activeRoute !== "child") openParentSettingsModal(false, "child");
          return;
        }
        parentSettingsRoute = "root";
        closeModal();
      };
    }

    // Sub-page: Rules & Plan bindings
    const planFreeBtn = document.getElementById("psPlanFree");
    if (planFreeBtn) {
      planFreeBtn.onclick = () => {
        state.planTier = "free";
        syncQuotaLeft(state);
        saveState();
        openParentSettingsModal(true, activeRoute);
        render();
        showToast(isZh ? "🆓 已切換為「免費版 Free」（每日 1 次 · 單輪 30 分鐘）" : "🆓 Switched to Free Plan (1/day · 30m cap)");
      };
    }
    const planProBtn = document.getElementById("psPlanPro");
    if (planProBtn) {
      planProBtn.onclick = () => {
        state.planTier = "pro";
        syncQuotaLeft(state);
        saveState();
        openParentSettingsModal(true, activeRoute);
        render();
        showToast(isZh ? "💎 已切換為「付費版 Pro」（完整解鎖）" : "💎 Switched to Pro Plan (Full Unlock)");
      };
    }
    const topUpBtn = document.getElementById("psOpenUpgradeTop");
    if (topUpBtn) topUpBtn.onclick = () => openMockUpgradeModal(true);
    card.querySelectorAll(".ps-unlock-pro").forEach(b => {
      b.onclick = () => openMockUpgradeModal(true);
    });
    if (!pro) {
      const bedZone = document.getElementById("psBedtimeZone");
      if (bedZone) bedZone.onclick = () => openMockUpgradeModal(true);
      const rewZone = document.getElementById("psRewardsZone");
      if (rewZone) rewZone.onclick = () => openMockUpgradeModal(true);
      const chestRewZone = document.getElementById("psChestRewardsZone");
      if (chestRewZone) chestRewZone.onclick = () => openMockUpgradeModal(true);
    }

    // Sub-page: Time & Screen Guard bindings
    card.querySelectorAll("[data-roundcap]").forEach(btn => {
      btn.onclick = () => {
        const val = parseInt(btn.dataset.roundcap, 10);
        if (!pro && val !== FREE_MAX_ROUND_MIN) { openMockUpgradeModal(true); return; }
        state.maxRoundMinutes = val;
        saveState();
        openParentSettingsModal(true, activeRoute);
        render();
        showToast(isZh ? `⏱️ 單輪遊玩上限已設為 ${val} 分鐘` : `⏱️ Round cap set to ${val} min`);
      };
    });
    card.querySelectorAll("[data-dailycap]").forEach(btn => {
      btn.onclick = () => {
        const val = parseInt(btn.dataset.dailycap, 10);
        if (!pro && val !== DEFAULT_DAILY_MAX_MIN) { openMockUpgradeModal(true); return; }
        state.dailyMaxMinutes = val;
        saveState();
        openParentSettingsModal(true, activeRoute);
        render();
        showToast(isZh ? `📅 每日總遊玩上限已設為 ${val} 分鐘` : `📅 Daily total cap set to ${val} min`);
      };
    });
    card.querySelectorAll("[data-quota]").forEach(btn => {
      btn.onclick = () => {
        const val = parseInt(btn.dataset.quota, 10);
        if (!pro && val > 1) { openMockUpgradeModal(true); return; }
        state.dailyQuotaMax = val;
        syncQuotaLeft(state);
        saveState();
        openParentSettingsModal(true, activeRoute);
        render();
        showToast(isZh ? `⚡ 每日任務上限已設為 ${val} 次` : `⚡ Daily limit set to ${val}`);
      };
    });
    card.querySelectorAll("[data-cooldown]").forEach(btn => {
      btn.onclick = () => {
        const val = parseInt(btn.dataset.cooldown, 10);
        if (!pro && val !== DEFAULT_COOLDOWN_MIN) { openMockUpgradeModal(true); return; }
        state.cooldownMinutes = val;
        saveState();
        openParentSettingsModal(true, activeRoute);
        render();
        showToast(isZh ? `💤 玩完冷卻時間已設為 ${val} 分鐘` : `💤 Cooldown set to ${val} min`);
      };
    });
    const bedStartInp = document.getElementById("psBedStart");
    const bedEndInp = document.getElementById("psBedEnd");
    if (bedStartInp && pro) {
      bedStartInp.onchange = () => {
        state.bedtimeStart = bedStartInp.value || "21:00";
        state.bedtimeManualOverride = null;
        saveState();
        render();
      };
    }
    if (bedEndInp && pro) {
      bedEndInp.onchange = () => {
        state.bedtimeEnd = bedEndInp.value || "07:00";
        state.bedtimeManualOverride = null;
        saveState();
        render();
      };
    }
    const bedToggleBtn = document.getElementById("psToggleBedtime");
    if (bedToggleBtn) {
      bedToggleBtn.onclick = () => {
        stopSpeechImmediately();
        state.bedtimeEnabled = true;
        state.bedtimeManualOverride = !isBedtimeActive();
        saveState();
        openParentSettingsModal(true, activeRoute);
        render();
      };
    }
    const wkToggleBtn = document.getElementById("psToggleWeekend");
    if (wkToggleBtn) {
      wkToggleBtn.onclick = () => {
        state.weekendMode = !state.weekendMode;
        saveState();
        openParentSettingsModal(true, activeRoute);
        render();
      };
    }

    // Sub-page: Rewards & Vouchers bindings (preserves scrollTop on Mark Done!)
    card.querySelectorAll(".voucher-mark-btn").forEach(btn => {
      btn.onclick = () => {
        const vid = btn.dataset.vid;
        const target = (state.vouchers || []).find(v => v.id === vid);
        if (target && !target.redeemed) {
          target.redeemed = true;
          target.redeemedDate = todayKey();
          saveState();
          openParentSettingsModal(true, activeRoute);
          showToast(isZh ? `✅ 已標記「${target.labelZh}」為已兌現！` : `✅ Marked "${target.labelEn}" as redeemed!`);
        }
      };
    });
    card.querySelectorAll(".reward-icon-sel").forEach(sel => {
      sel.onchange = () => {
        const idx = parseInt(sel.dataset.ridx, 10);
        if (state.customRewards[idx]) {
          state.customRewards[idx].icon = sel.value;
          saveState();
        }
      };
    });
    card.querySelectorAll(".reward-text-inp[data-ridx]").forEach(inp => {
      inp.oninput = () => {
        const idx = parseInt(inp.dataset.ridx, 10);
        if (state.customRewards[idx]) {
          state.customRewards[idx].text = inp.value;
          saveState();
        }
      };
    });
    const custLeg = document.getElementById("psCustomLegendary");
    if (custLeg) {
      custLeg.oninput = () => { state.customLegendaryText = custLeg.value; saveState(); };
    }
    const custDel = document.getElementById("psCustomDelight");
    if (custDel) {
      custDel.oninput = () => { state.customDelightText = custDel.value; saveState(); };
    }

    // Sub-page: Child & Questions bindings
    card.querySelectorAll(".age-btn").forEach(btn => {
      btn.onclick = () => {
        stopSpeechImmediately();
        const newAge = parseInt(btn.dataset.age, 10);
        state.baseAge = newAge;
        state.ageSetDate = todayKey();
        state.simulatedYearsElapsed = 0;
        saveState();
        showToast(t("parentSettings.ageResetToast", { age: newAge, grade: ageToGrade(newAge), level: ageToLevel(newAge) }));
        openParentSettingsModal(true, activeRoute);
        render();
      };
    });
    const subjAllBtn = document.getElementById("psSubjAll");
    if (subjAllBtn) {
      subjAllBtn.onclick = () => {
        state.enabledSubjects = [...allowedSubjs];
        saveState();
        openParentSettingsModal(true, activeRoute);
        render();
      };
    }
    const subjNoneBtn = document.getElementById("psSubjNone");
    if (subjNoneBtn) {
      subjNoneBtn.onclick = () => {
        state.enabledSubjects = [];
        saveState();
        openParentSettingsModal(true, activeRoute);
        render();
      };
    }
    card.querySelectorAll(".subj-chip").forEach(btn => {
      btn.onclick = () => {
        const s = btn.dataset.subj;
        if (state.enabledSubjects.includes(s)) state.enabledSubjects = state.enabledSubjects.filter(x => x !== s);
        else state.enabledSubjects.push(s);
        saveState();
        openParentSettingsModal(true, activeRoute);
        render();
      };
    });
    const voiceSel = document.getElementById("psVoiceSelect");
    if (voiceSel) {
      voiceSel.onchange = () => {
        if (!state.voicePref) state.voicePref = { "zh-Hant": "auto", en: "auto" };
        state.voicePref[state.lang] = voiceSel.value;
        saveState();
        speak(t("parentSettings.voiceSample"));
      };
    }
    const voiceTestBtn = document.getElementById("psTestVoice");
    if (voiceTestBtn) {
      voiceTestBtn.onclick = () => {
        if (!state.soundOn) { state.soundOn = true; saveState(); renderTopBar(); }
        speak(t("parentSettings.voiceSample"));
      };
    }

    // Sub-page: Advanced & Reset bindings
    const simYearBtn = document.getElementById("psSimYear");
    if (simYearBtn) {
      simYearBtn.onclick = () => {
        stopSpeechImmediately();
        state.simulatedYearsElapsed = (state.simulatedYearsElapsed || 0) + 1;
        saveState();
        const updated = getAgeInfo(state);
        showToast(t("parentSettings.ageStatusLabel", { baseAge: updated.baseAge, years: updated.elapsedYears, effectiveAge: updated.effectiveAge, grade: updated.grade, level: updated.level }));
        openParentSettingsModal(true, activeRoute);
        render();
      };
    }
    const resetTodayBtn = document.getElementById("psResetToday");
    if (resetTodayBtn) {
      resetTodayBtn.onclick = () => {
        stopSpeechImmediately();
        state.quotaUsedToday = 0;
        state.dailyMinutesUsed = 0;
        syncQuotaLeft(state);
        state.cooldownUntil = 0;
        state.bedtimeManualOverride = false;
        saveState();
        showToast(isZh ? "已重置今日次數、遊玩時長與冷卻！" : "Daily quota, minutes & cooldown reset!");
        openParentSettingsModal(true, activeRoute);
        render();
      };
    }
    const resetAllBtn = document.getElementById("psResetAll");
    if (resetAllBtn) {
      resetAllBtn.onclick = () => {
        openConfirmModal(
          isZh ? "確認清空全部紀錄" : "Clear All Local Data",
          isZh
            ? "確定要刪除所有本地儲存嘅星星、待兌換券、自訂獎勵與設定並還原為出廠預設嗎？此動作無法復原。"
            : "Delete all locally saved stars, vouchers, custom rewards and settings? This cannot be undone.",
          () => {
            localStorage.removeItem(STORAGE_KEY);
            state = defaultState();
            saveState();
            parentSettingsRoute = "root";
            session = null;
            view = "home";
            render();
            showToast(isZh ? "已清空所有本地紀錄" : "All local data cleared");
          },
          () => openParentSettingsModal(false, "advanced")
        );
      };
    }
  }

  function openPromptModal(promptText, speechText) {
    stopSpeechImmediately();
    const backdrop = document.getElementById("modalBackdrop");
    const card = document.getElementById("modalCard");
    backdrop.classList.add("blur-bg");
    card.className = "modal-card hint-popup";
    card.innerHTML = `
      <div class="modal-scroll">
        <h3 style="margin:0;color:var(--state-focus)">${t("quiz.promptModalTitle")}</h3>
        <div class="hint-popup-text">${promptText}</div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
          <button class="btn btn-soft" id="btnSpeakPromptModal" style="font-size:13px">🔊 ${t("quiz.readAloud")}</button>
          <button class="btn btn-primary" id="btnClosePromptModal" style="font-size:14px">${t("quiz.hintCloseBtn")}</button>
        </div>
      </div>
    `;
    backdrop.classList.remove("hidden");
    document.getElementById("btnSpeakPromptModal").onclick = () => {
      if (!state.soundOn) { state.soundOn = true; saveState(); renderTopBar(); }
      speak(speechText);
    };
    document.getElementById("btnClosePromptModal").onclick = closeModal;
    backdrop.onclick = e => { if (e.target === backdrop) closeModal(); };
  }

  function openConfirmModal(title, message, onConfirm, onCancel = null) {
    stopSpeechImmediately();
    const backdrop = document.getElementById("modalBackdrop");
    const card = document.getElementById("modalCard");
    backdrop.classList.add("blur-bg");
    card.className = "modal-card";
    card.innerHTML = `
      <div class="modal-scroll">
        <h3 style="margin:0 0 8px">${title}</h3>
        <p style="font-size:14px;line-height:1.55;color:var(--text-secondary);margin:0 0 14px">${message}</p>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
          <button class="btn btn-soft" id="cfCancel">${t("parentGate.cancelBtn")}</button>
          <button class="btn btn-danger-outline" id="cfOk" style="background:var(--state-danger-soft);font-weight:800">${title}</button>
        </div>
      </div>
    `;
    backdrop.classList.remove("hidden");
    document.getElementById("cfCancel").onclick = () => { closeModal(); if (typeof onCancel === "function") onCancel(); };
    document.getElementById("cfOk").onclick = () => { closeModal(); onConfirm(); };
  }

  function closeModal() {
    stopSpeechImmediately();
    const backdrop = document.getElementById("modalBackdrop");
    const card = document.getElementById("modalCard");
    backdrop.classList.add("hidden");
    backdrop.classList.remove("blur-bg");
    backdrop.onclick = null;
    card.className = "modal-card";
    card.dataset.modalType = "";
  }

  // ---------- Render Views ----------
  function renderTopBar() {
    document.getElementById("appName").textContent = t("app.name");
    document.getElementById("appSub").textContent = t("app.subtitle");
    document.getElementById("btnLangToggle").textContent = t("app.switchLang");
    document.getElementById("lblParentBtn").textContent = t("home.parentZoneBtn");
    const nightOn = isBedtimeActive();
    document.body.classList.toggle("night-active", nightOn);
    const brandDot = document.querySelector(".brand-dot");
    if (brandDot) brandDot.textContent = nightOn ? "🌙" : "✓";
    const soundBtn = document.getElementById("btnSoundToggle");
    soundBtn.textContent = state.soundOn ? "🔊" : "🔇";
    soundBtn.title = view === "home"
      ? (state.lang === "zh-Hant" ? "點一下重播歡迎語／朗讀中點一下靜音" : "Tap to replay greeting / tap while speaking to mute")
      : (state.lang === "zh-Hant" ? "語音開關" : "Toggle Voice");

    document.getElementById("demoBarTitle").textContent = t("demoTools.barTitle");
    document.getElementById("dtSkipCooldown").textContent = `⏩ ${t("demoTools.fastForwardCooldown")}`;
    document.getElementById("dtJump5Min").textContent = `⏱️ ${t("demoTools.jumpTo5Min")}`;
    document.getElementById("dtJump10Sec").textContent = `⚡ ${t("demoTools.jumpTo10Sec")}`;
    document.getElementById("dtToggleBedtime").textContent = `🌙 ${t("demoTools.toggleBedtime")}`;
    document.getElementById("dtAddStars").textContent = `⭐ ${t("demoTools.add3Stars")}`;
    document.getElementById("dtAddYear").textContent = `🎂 ${t("demoTools.add1Year")}`;
    const planBtn = document.getElementById("dtTogglePlan");
    if (planBtn) {
      const pro = isProPlan();
      planBtn.textContent = pro
        ? "💎 方案切換：付費版 Pro（點切免費版 Free）"
        : "🆓 方案切換：免費版 Free（點切付費版 Pro）";
      planBtn.style.background = pro ? "rgba(245,158,11,0.22)" : "rgba(148,163,184,0.22)";
      planBtn.style.borderColor = pro ? "rgba(251,191,36,0.6)" : "rgba(148,163,184,0.55)";
      planBtn.style.color = pro ? "#FEF08A" : "#E2E8F0";
    }
  }

  function render() {
    rollOverCalendars(state);
    if (lastRenderedView !== null && lastRenderedView !== view) {
      stopSpeechImmediately();
      if (view === "home") lastHomeGreetingKey = "";
    }
    lastRenderedView = view;
    renderTopBar();
    const shell = document.getElementById("phoneShell");
    const screen = document.getElementById("screen");
    shell.classList.remove("mode-day-home", "mode-warn", "mode-sleep", "mode-rest", "mode-rest-morning", "mode-rest-day", "mode-rest-sunset", "mode-night");
    screen.classList.remove("is-home");
    if (isBedtimeActive()) shell.classList.add("mode-night");

    if (view === "home") renderHome(screen, shell);
    else {
      clearPendingHomeGreeting();
      lastHomeGreetingKey = "";
      if (view === "quiz_basic") renderQuiz(screen, false);
      else if (view === "basic_summary") renderBasicSummary(screen);
      else if (view === "quiz_bonus") renderQuiz(screen, true);
      else if (view === "action_card") renderActionCard(screen);
      else if (view === "chest") renderChest(screen);
      else if (view === "play_timer") renderPlayTimer(screen, shell);
      else if (view === "handback_proud") renderHandBackProud(screen, shell);
    }
  }

  function renderHome(screen, shell) {
    screen.classList.add("is-home");
    const bedtime = isBedtimeActive();
    const cooldownSec = getCooldownLeftSec();
    const pro = isProPlan();
    const effMax = getEffectiveDailyQuotaMax();
    const dailyLeftMin = getRemainingDailyMinutes();
    const canStart = !bedtime && cooldownSec === 0 && state.quotaLeft > 0 && dailyLeftMin > 0;
    const isZh = state.lang === "zh-Hant";

    const ageInfo = getAgeInfo(state);
    let greeting = t("home.greetingIdle");
    let greetMode = "idle";
    if (bedtime) {
      greeting = t("home.greetingBedtime");
      greetMode = "bedtime";
      shell.classList.add("mode-night");
    } else if (cooldownSec > 0) {
      greeting = t("home.greetingCooldown");
      greetMode = `cooldown-L${ageInfo.level}`;
      shell.classList.add("mode-rest");
      if (ageInfo.level === 1) shell.classList.add("mode-rest-sunset");
      else if (ageInfo.level === 2) shell.classList.add("mode-rest-morning");
      else shell.classList.add("mode-rest-day");
    } else if (dailyLeftMin <= 0) {
      greeting = isZh
        ? "今日總遊玩時間已經達標啦！休息下聽日再一齊闖關！"
        : "Today's total playtime limit is reached! Rest up and play again tomorrow!";
      greetMode = "dailycap";
      shell.classList.add("mode-rest");
    } else if (state.quotaLeft <= 0) {
      greeting = t("home.greetingNoQuota");
      greetMode = "noquota";
      shell.classList.add("mode-rest");
    } else {
      shell.classList.add("mode-day-home");
    }

    // Top-left: Lightning icons ONLY (no text / no "3/3")
    // Warm Amber Gold (#E09F3E) for active; Low-Contrast Warm Gray (#DDD4C6) for used/locked (muted twilight gray in night mode)
    const inactiveStroke = bedtime ? "#475569" : "#DDD4C6";
    const activeFill = bedtime ? "#F6C177" : "#E09F3E";
    const activeStroke = bedtime ? "#E09F3E" : "#C48324";
    const displaySlots = pro ? effMax : 3;
    const boltSvgs = Array.from({ length: displaySlots }, (_, i) => {
      const isLockedSlot = !pro && i >= 1;
      const active = !isLockedSlot && i < state.quotaLeft;
      const cls = isLockedSlot ? "locked" : (active ? "active" : "used");
      const lockBadge = isLockedSlot
        ? `<span class="hud-bolt-lock" aria-hidden="true"><svg viewBox="0 0 16 16" width="11" height="11"><path d="M5 7V5a3 3 0 0 1 6 0v2h1a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1h1zm1.5 0h3V5a1.5 1.5 0 0 0-3 0v2z" fill="${bedtime ? "#94A3B8" : "#6E6A63"}"/></svg></span>`
        : "";
      return `
        <span class="hud-bolt ${cls}" ${isLockedSlot ? 'data-locked-bolt="1"' : ""} aria-hidden="true">
          <svg viewBox="0 0 24 24" width="24" height="24">
            <path d="M13.2 2L4.5 13.2h6.1L9.6 22l9.9-12.1h-6.3L13.2 2z"
              fill="${active ? activeFill : "none"}"
              stroke="${active ? activeStroke : inactiveStroke}"
              stroke-width="2"
              stroke-linejoin="round"
              stroke-linecap="round"/>
          </svg>
          ${lockBadge}
        </span>`;
    }).join("");

    // Top-right: 10 stars in 2 rows x 5 cols ONLY (no text / no "7/10")
    const starSvgs = Array.from({ length: 10 }, (_, i) => {
      const filled = i < Math.min(10, state.stars || 0);
      return `
        <span class="hud-star ${filled ? "filled" : "empty"}" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="18" height="18">
            <path d="M12 2.4l2.85 5.77 6.37.93-4.61 4.49 1.09 6.35L12 16.95l-5.7 2.99 1.09-6.35-4.61-4.49 6.37-.93L12 2.4z"
              fill="${filled ? activeFill : "none"}"
              stroke="${filled ? activeStroke : inactiveStroke}"
              stroke-width="1.9"
              stroke-linejoin="round"/>
          </svg>
        </span>`;
    }).join("");

    let lockBlock = "";
    if (bedtime) {
      const bedLabel = isZh
        ? `睡前宵禁中（${state.bedtimeStart}–${state.bedtimeEnd} 不派任務）`
        : `Bedtime Lock Active (${state.bedtimeStart}–${state.bedtimeEnd})`;
      lockBlock = `<div class="lock-card home-lock-card is-bedtime"><div style="font-size:13.5px;font-weight:800;color:var(--text-night-primary)"><span class="night-amber-dot" aria-hidden="true"></span>🌙 ${bedLabel}</div></div>`;
    } else if (cooldownSec > 0) {
      lockBlock = `<div class="lock-card home-lock-card is-rest"><div style="font-size:12.5px;font-weight:800;color:var(--state-rest)">💤 ${t("home.cooldownRemaining")} <span class="lock-time-inline" id="cooldownClock">${fmtMMSS(cooldownSec)}</span></div></div>`;
    } else if (dailyLeftMin <= 0) {
      const capLabel = isZh
        ? `今日總遊玩上限（${getDailyMaxMinutes()} 分鐘）已達標，聽日再玩啦！`
        : `Daily playtime cap (${getDailyMaxMinutes()} min) reached — see you tomorrow!`;
      lockBlock = `<div class="lock-card home-lock-card is-rest"><div style="font-size:13px;font-weight:800;color:var(--state-rest)">⏳ ${capLabel}</div></div>`;
    }

    const pityBtn = state.stars >= 10
      ? `<button class="btn btn-gold btn-capsule-pity" id="btnRedeemStars">⭐ ${isZh ? "儲滿 10 粒星！撳我揀自訂獎勵" : "10 Stars Full! Pick Custom Reward"}</button>`
      : "";

    const startLabel = isZh ? "開始" : "Start";

    // Home Hero Visual Priority: Bedtime Lock > Cooldown Rest (by Level 1/2/3) > Daytime Family Hero
    let heroSrc = assetScene("assets/family_hero_login.jpg");
    let heroCardCls = "";
    let heroAlt = "DoFirst Family";
    if (bedtime) {
      heroSrc = assetScene("assets/family_bedtime_lock.jpg");
      heroCardCls = "is-bedtime-scene";
      heroAlt = isZh ? "睡前宵禁：爸爸媽媽望住三兄妹熟睡" : "Bedtime Lock: Parents watching the kids sleep";
    } else if (cooldownSec > 0) {
      const cooldownArtMap = {
        1: { src: assetScene("assets/little_sister_cooldown.jpg"), altZh: "妹妹黃昏冷卻休息中", altEn: "Little Sister resting at sunset" },
        2: { src: assetScene("assets/middle_brother_cooldown.jpg"), altZh: "二哥清晨冷卻休息中", altEn: "Middle Brother resting in the morning" },
        3: { src: assetScene("assets/big_brother_cooldown.jpg"), altZh: "大哥日間冷卻休息中", altEn: "Big Brother resting during daytime" }
      };
      const pickedArt = cooldownArtMap[ageInfo.level] || cooldownArtMap[2];
      heroSrc = pickedArt.src;
      heroCardCls = "is-cooldown-scene";
      heroAlt = isZh ? pickedArt.altZh : pickedArt.altEn;
    }
    const heroFadeCls = (lastHomeHeroSrc && lastHomeHeroSrc !== heroSrc) ? " scene-fade" : "";
    lastHomeHeroSrc = heroSrc;

    // SwiftUI-ready VStack layout: HUD HStack -> Center scaledToFit Hero -> Capsule Start CTA
    screen.innerHTML = `
      <div class="home-stage">
        <div class="home-hud-row">
          <div class="hud-bolts ${!pro ? "has-locked" : ""}" id="hudBolts" role="${!pro ? "button" : "img"}" aria-label="${t("home.quotaLabel")}: ${state.quotaLeft}/${effMax}">
            ${boltSvgs}
          </div>
          <div class="hud-stars ${state.stars >= 10 ? "pity-ready" : ""}" id="hudStars" role="${state.stars >= 10 ? "button" : "img"}" aria-label="${t("home.starsLabel")}: ${state.stars}/10">
            ${starSvgs}
          </div>
        </div>

        <div class="home-hero-frame">
          <div class="home-hero-card ${heroCardCls}">
            <img class="home-hero-img${heroFadeCls}" src="${heroSrc}" decoding="sync" loading="eager" alt="${heroAlt}" />
          </div>
        </div>

        ${lockBlock}

        <div class="home-cta-dock">
          ${pityBtn}
          <button class="btn btn-primary btn-capsule-start" id="btnStartTask" ${canStart ? "" : "disabled"}>
            ${startLabel}
          </button>
        </div>
      </div>
    `;

    const startBtn = document.getElementById("btnStartTask");
    if (startBtn && canStart) startBtn.onclick = startBasicQuest;
    const redeemBtn = document.getElementById("btnRedeemStars");
    if (redeemBtn) redeemBtn.onclick = openTenStarRedeemModal;
    const hudStars = document.getElementById("hudStars");
    if (hudStars && state.stars >= 10) {
      hudStars.onclick = openTenStarRedeemModal;
    }
    const hudBolts = document.getElementById("hudBolts");
    if (hudBolts && !pro) {
      hudBolts.onclick = () => openMockUpgradeModal(false);
    }

    // Auto-speak welcome greeting via Web Speech API (skip if a modal like Parent Settings is currently open)
    const modalOpen = !document.getElementById("modalBackdrop")?.classList.contains("hidden");
    if (!modalOpen) {
      triggerHomeGreeting(greeting, `${state.lang}:${greetMode}`);
    }
  }

  // Convert Regional Indicator flag emoji (e.g. 🇨🇦 -> "ca") into real full-color SVG flags (fixes Windows "CA"/"US" text bug!)
  const AVAILABLE_FLAG_CODES = new Set(["cn","jp","kr","gb","fr","it","de","ch","ca","us","au","nz","sg","th","my","vn","id","ph","in","es","pt","nl","be","br","ar","se","no","fi","dk","gr","at","pl","cz","ie","tr","eg","za","ke","ma","mx","cl","pe","co","ru","sa","ae","np","kh","la","mn"]);
  function flagEmojiToCode(str) {
    const cps = [...str].map(ch => ch.codePointAt(0));
    if (cps.length === 2 && cps[0] >= 0x1F1E6 && cps[0] <= 0x1F1FF && cps[1] >= 0x1F1E6 && cps[1] <= 0x1F1FF) {
      return String.fromCharCode(cps[0] - 0x1F1E6 + 97) + String.fromCharCode(cps[1] - 0x1F1E6 + 97);
    }
    return null;
  }
  function renderIconToken(tok, inline = false) {
    const code = flagEmojiToCode(tok);
    if (code && AVAILABLE_FLAG_CODES.has(code)) {
      return `<img class="inline-flag-svg${inline ? " sm" : ""}" src="../assets/question-visuals/flags/${code}.svg" alt="${code.toUpperCase()}" />`;
    }
    if (inline) {
      return `<span class="q-inline-emoji" aria-hidden="true">${tok}</span>`;
    }
    return `<span class="q-emoji-glyph" aria-hidden="true">${tok}</span>`;
  }

  function escapeHtml(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  function buildRichVisualFallback(q) {
    const raw = (q.visualEmoji || SUBJECT_EMOJI[q.subject] || "✨").trim();
    const emojiRegex = /(?:[\u{1F1E6}-\u{1F1FF}]{2}|[0-9#*]\uFE0F?\u20E3|\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*)/gu;
    const foundEmojis = raw.match(emojiRegex) || [];
    const cueRaw = raw
      .replace(emojiRegex, " ")
      .replace(/[\uFE0F\u200D]/g, "")
      .replace(/\s+/g, " ")
      .trim();

    // Case 1: Pure icons / operators only (e.g., 🍎🍎🍎 + 🍌🍌 or 🧊 + ☀️ ➡️ 💧)
    const onlyOperators = cueRaw && !/[A-Za-z0-9\u4e00-\u9fff]/.test(cueRaw);
    if (onlyOperators || !cueRaw) {
      const tokens = [];
      let lastIdx = 0;
      for (const m of raw.matchAll(emojiRegex)) {
        const before = raw.slice(lastIdx, m.index).trim();
        if (before) tokens.push(`<span class="q-rich-op">${escapeHtml(before)}</span>`);
        tokens.push(renderIconToken(m[0], false));
        lastIdx = m.index + m[0].length;
      }
      const after = raw.slice(lastIdx).trim();
      if (after) tokens.push(`<span class="q-rich-op">${escapeHtml(after)}</span>`);
      const manyCls = foundEmojis.length >= 4 ? " many" : "";
      return `
        <div class="q-rich-card theme-${q.subject || "math"}">
          <div class="q-rich-icons${manyCls}">${tokens.join("") || renderIconToken(SUBJECT_EMOJI[q.subject] || "✨", false)}</div>
        </div>
      `;
    }

    // Detect if emojis are inline meaning-bearing symbols inside equations / grids / comparisons (LOG / MATH / SCI / DLF)
    const hasInlineFormulaOrGrid =
      (/(?:[＋+\-－×÷＝=＞＜]|第\d行|行\d|上排\[|①|②|③|：|→)/.test(raw) &&
        (q.subject === "logic" || q.subject === "math" || q.subject === "science")) ||
      /(?:🅰|🅱)/.test(raw);

    // Deduplicate top hero icons cleanly so Layer 1 stays crisp & uncluttered
    const uniqueIcons = [];
    for (const em of foundEmojis) {
      if (!uniqueIcons.includes(em)) uniqueIcons.push(em);
      if (uniqueIcons.length >= 5) break;
    }
    const heroIcons = uniqueIcons.length > 0 ? uniqueIcons : [SUBJECT_EMOJI[q.subject] || "✨"];

    let cueLines = [];
    if (hasInlineFormulaOrGrid) {
      // Preserve inline emojis inside each pipe-separated line so zero logic/math clues are ever lost!
      const rawParts = raw.split(/[｜|]+/).map(s => s.trim()).filter(Boolean);
      cueLines = rawParts.map(part => {
        let html = "";
        let last = 0;
        for (const m of part.matchAll(emojiRegex)) {
          html += escapeHtml(part.slice(last, m.index));
          html += renderIconToken(m[0], true);
          last = m.index + m[0].length;
        }
        html += escapeHtml(part.slice(last));
        return html;
      });
    } else {
      // Standard layered card: clean emojis on top, full untruncated natural-wrapping text below
      const textParts = cueRaw.split(/[｜|]+/).map(s => s.trim()).filter(Boolean);
      if (textParts.length >= 2 && cueRaw.length <= 22) {
        cueLines = [textParts.map(escapeHtml).join(`<span class="cue-sep">｜</span>`)];
      } else {
        cueLines = textParts.map(escapeHtml);
      }
    }

    const totalTextLen = cueRaw.length;
    const isLong = totalTextLen > 24 || cueLines.length >= 3;
    let cueSizeCls = "";
    if (totalTextLen >= 44 || cueLines.length >= 3) cueSizeCls = " cue-lg";
    else if (totalTextLen >= 22 || cueLines.length === 2) cueSizeCls = " cue-md";

    const iconRowCls = isLong ? " compact" : (heroIcons.length >= 4 ? " many" : "");
    const iconHtml = (isLong ? heroIcons.slice(0, 4) : heroIcons).map(em => renderIconToken(em, false)).join("");
    const cueInnerHtml = cueLines.map(line => `<div class="cue-line">${line}</div>`).join("");

    return `
      <div class="q-rich-card theme-${q.subject || "math"}${isLong ? " layered-long" : ""}">
        <div class="q-rich-icons${iconRowCls}">${iconHtml}</div>
        ${cueInnerHtml ? `<div class="q-rich-cue${cueSizeCls}">${cueInnerHtml}</div>` : ""}
      </div>
    `;
  }

  function renderQuiz(screen, isBonus) {
    const list = isBonus ? session.bonusQuestions : session.basicQuestions;
    const q = list[session.qIndex];
    const opts = loc(q.options);
    const header = isBonus
      ? (state.lang === "zh-Hant"
          ? `追加挑戰・第 ${session.qIndex + 1} / ${list.length} 關（進階應用）`
          : `Bonus Challenge · Stage ${session.qIndex + 1} / ${list.length} (Advanced)`)
      : t("quiz.basicHeader", { current: session.qIndex + 1, total: list.length });

    // Preload next question's 3D visualImage or asset proactively too
    if (list[session.qIndex + 1]) preloadSessionAssets([list[session.qIndex + 1]]);

    const is3DPhoto = q.visualAsset && /\.(jpg|jpeg|png|webp)$/i.test(q.visualAsset);
    const visualBlock = q.visualImage
      ? `<img class="q-visual-img" id="qVisualImg" src="${q.visualImage}" decoding="sync" loading="eager" alt="question 3D illustration" />`
      : q.visualAsset
        ? `<div class="q-visual-wrap" id="qVisualWrap"><img class="q-visual ${is3DPhoto ? "scene-3d" : "iq-hero"}" id="qVisualImg" src="${assetVisual(q.visualAsset)}" width="360" height="270" decoding="sync" loading="eager" alt="question illustration" /></div>`
        : buildRichVisualFallback(q);

    const maxOptLen = Math.max(...opts.map(o => String(o).length));
    // Unified 2x2 grid for ALL 4-option questions (regardless of text length!), 3-col for short 3-option K1-K3
    let gridCls = "options-grid";
    if (opts.length === 3 && maxOptLen <= 8) gridCls += " compact-3col";
    if (maxOptLen >= 13) gridCls += " long-text";

    const optionsHtml = opts.map((label, idx) => {
      let cls = "opt-btn";
      if (session.answered) {
        if (idx === q.correctIndex) cls += " correct";
        else if (idx === session.selectedIdx) cls += " wrong";
      }
      return `<button class="${cls}" data-idx="${idx}" ${session.answered ? "disabled" : ""}>${label}</button>`;
    }).join("");

    const shortSubjName = t(`subjects.${q.subject}`).replace(/[（(]L2[–-]3[）)]/g, "").trim();

    const pct = Math.round(((session.qIndex + 1) / Math.max(1, list.length)) * 100);

    screen.innerHTML = `
      <div class="quiz-top">
        <span class="progress-pill ${isBonus ? "bonus" : ""}">${header}</span>
        <span class="earned-pill">⏱️ ${fmtMinutes(session.earnedMinutes)}</span>
      </div>
      <div class="quiz-progress-track" aria-hidden="true">
        <div class="quiz-progress-fill ${isBonus ? "bonus" : ""}" style="width:${pct}%"></div>
      </div>

      <div class="q-card">
        <div class="q-meta">
          <span class="subject-pill">${SUBJECT_EMOJI[q.subject] || "📘"} ${shortSubjName} · ${q.grade}</span>
          <div class="q-meta-actions">
            <button class="meta-action-btn replay" id="btnReplayIQ">${t("quiz.replayAudioBtn")}</button>
            <button class="meta-action-btn prompt" id="btnShowPrompt">${t("quiz.showPromptBtn")}</button>
          </div>
        </div>
        ${visualBlock}
        <div class="${gridCls}">${optionsHtml}</div>
      </div>

      <div style="display:flex;justify-content:space-between;align-items:center;margin-top:auto;padding-top:4px">
        <span style="font-size:11px;color:var(--text-secondary)">${isBonus ? "" : t("quiz.floorHint")}</span>
        ${!isBonus ? `<button class="chip-btn abandon-chip" id="btnAbandon">${t("quiz.abandonBtn")}</button>` : ""}
      </div>
    `;

    // Safe image error fallback so visual cards NEVER render blank
    const vImg = document.getElementById("qVisualImg");
    if (vImg) {
      vImg.onerror = () => {
        const wrap = document.getElementById("qVisualWrap");
        if (wrap) wrap.outerHTML = buildRichVisualFallback(q);
        else vImg.outerHTML = buildRichVisualFallback(q);
      };
    }

    document.getElementById("btnReplayIQ").onclick = () => {
      if (!state.soundOn) { state.soundOn = true; saveState(); renderTopBar(); }
      speak(loc(q.speechText));
    };
    document.getElementById("btnShowPrompt").onclick = () => openPromptModal(loc(q.prompt), loc(q.speechText));
    screen.querySelectorAll(".opt-btn").forEach(b => {
      b.onclick = () => answerQuestion(parseInt(b.dataset.idx, 10), isBonus);
    });
    const abandonBtn = document.getElementById("btnAbandon");
    if (abandonBtn) abandonBtn.onclick = abandonCurrentRound;
  }

  function renderBasicSummary(screen) {
    const levelRoleId = getRoleIdForLevel(session.level);
    const isZh = state.lang === "zh-Hant";
    const unlockedCount = session.bonusTargetCount || 0;
    const roundCap = getMaxRoundMinutes();
    const dailyLeft = getRemainingDailyMinutes();
    const capNow = getEffectiveRoundCapNow();
    const floorNotice = session.basicCorrect === 0
      ? `<div style="background:var(--state-reward-soft);color:var(--state-reward-deep);border:1px solid var(--state-reward-border);padding:8px 12px;border-radius:12px;font-size:13px;font-weight:700;margin-top:8px">💛 ${t("basicSummary.floorApplied")}</div>`
      : "";

    let bonusBlock = "";
    if (unlockedCount > 0) {
      const potentialAdd = unlockedCount * BONUS_PER_CORRECT;
      const bonusBtnLabel = isZh
        ? (unlockedCount === 3
            ? `✨ 挑戰 ${unlockedCount} 題進階應用（隨時有神秘驚喜！）`
            : `🚀 挑戰 ${unlockedCount} 題進階應用（再賺最高 +${potentialAdd} 分鐘）`)
        : (unlockedCount === 3
            ? `✨ Try ${unlockedCount} Advanced Questions (Mystery Surprise!)`
            : `🚀 Try ${unlockedCount} Advanced Questions (Up to +${potentialAdd} min)`);
      const bonusSubDesc = isZh
        ? `已解鎖 ${unlockedCount} 題進階應用題，每答中 1 題 +10 分鐘（上限 ${capNow} 分鐘）`
        : `${unlockedCount} advanced question(s) unlocked — +10 min each (capped at ${capNow} min)`;
      bonusBlock = `
        <button class="btn btn-gold" id="btnGoBonus">${bonusBtnLabel}</button>
        <div style="font-size:12px;color:var(--muted);text-align:center;margin-top:-6px;text-wrap:balance">${bonusSubDesc}</div>
      `;
    }

    const capHint = isZh
      ? `單輪上限 ${roundCap} 分鐘 ｜ 今日剩餘額度 ${dailyLeft} 分鐘`
      : `Round cap ${roundCap} min | Daily left ${dailyLeft} min`;

    screen.innerHTML = `
      <div class="hero-box">
        <img class="mascot-img" src="${getCharImg(levelRoleId, "correct_thumbsup")}" width="164" height="164" decoding="sync" alt="celebrate" />
        <h2 style="margin:4px 0 6px;font-size:21px">${t("basicSummary.title")}</h2>
        <div style="font-size:15px;font-weight:700;color:var(--teal-dark)">${t("basicSummary.scoreText", { correct: session.basicCorrect })}</div>
        ${floorNotice}
      </div>

      <div class="stat-card focus-highlight" style="text-align:center">
        <div style="font-size:13px;color:var(--state-focus);font-weight:700">${t("basicSummary.totalMinutes", { minutes: session.earnedMinutes })}</div>
        <div style="font-size:38px;font-weight:900;color:var(--state-focus);margin-top:2px">${fmtMinutes(session.earnedMinutes)}</div>
        <div style="font-size:11.5px;color:var(--text-secondary);font-weight:700;margin-top:2px">${capHint}</div>
      </div>

      ${bonusBlock}

      <button class="btn btn-primary" id="btnPlayNow">🎮 ${t("basicSummary.startPlayBtn", { minutes: session.earnedMinutes })}</button>
    `;

    const bonusBtn = document.getElementById("btnGoBonus");
    if (bonusBtn) bonusBtn.onclick = startBonusChallenge;
    document.getElementById("btnPlayNow").onclick = startPlayTimer;
  }

  function renderActionCard(screen) {
    const card = session.actionCard;
    const cat = DATA.action_cards.categories[card.category];
    // Sports / Bonus challenge led by Big Bro Demon!
    const guideRole = card.category === "exercise" ? "brother" : "brother";

    screen.innerHTML = `
      <div class="quiz-top">
        <span class="progress-pill bonus">${t("actionCard.badge")}</span>
        <span class="earned-pill">⏱️ ${fmtMinutes(session.earnedMinutes)}</span>
      </div>

      <div class="action-card-box">
        ${card.weekendOnly ? `<div class="weekend-tag">🎉 ${t("actionCard.weekendBadge")}</div>` : ""}
        <img src="${getCharImg(guideRole, "idle")}" width="110" height="110" decoding="sync" style="display:block;margin:0 auto 4px;object-fit:contain" alt="${getCharName(guideRole)}" />
        <div style="font-size:12px;font-weight:800;color:var(--state-reward-deep);margin-bottom:4px">${cat.emoji} ${loc(cat)} · ${getCharName(guideRole)}</div>
        <div class="action-title">${loc(card.title)}</div>
        <div class="action-desc">${loc(card.instruction)}</div>
        <button class="meta-action-btn replay" id="btnSpeakAct">🔊 ${t("quiz.readAloud")}</button>
      </div>

      <div style="background:var(--state-rest-soft);border:1px solid var(--state-rest-border);border-radius:16px;padding:12px;text-align:center">
        <div style="font-size:13px;font-weight:700;color:var(--state-rest);margin-bottom:10px;text-wrap:balance">👨‍👩‍👧 ${t("actionCard.parentPrompt")}</div>
        <button class="btn btn-green" id="btnParentConfirmAct">✅ ${t("actionCard.parentConfirmBtn")}</button>
      </div>

      <button class="btn btn-soft" id="btnSkipAct">${t("actionCard.skipToPlayBtn")}</button>
    `;

    document.getElementById("btnSpeakAct").onclick = () => speak(loc(card.speechText));
    // Fix 3: Pass mode "action_confirm" so Parental Gate shows "確認小朋友已完成任務" + "確認並開寶箱" + Mom!
    document.getElementById("btnParentConfirmAct").onclick = () => {
      openParentalGate(() => prepareChest(false), "action_confirm");
    };
    document.getElementById("btnSkipAct").onclick = startPlayTimer;
  }

  function renderChest(screen) {
    const isZh = state.lang === "zh-Hant";
    const tenStarHint = isZh
      ? "⭐ 儲滿 10 粒星星可自動獲得自訂獎勵兌換券"
      : "⭐ Collect 10 stars to auto-earn a custom reward voucher";

    if (!session.chestOpened) {
      screen.innerHTML = `
        <div class="chest-stage">
          ${session.isPityRedeemOnly ? `<div class="warn-banner" style="margin-bottom:12px">${t("chest.pityBanner")}</div>` : ""}
          <h2 style="margin:6px 0">${t("chest.readyTitle")}</h2>
          <p style="font-size:14px;color:var(--muted);margin:0 0 12px">${t("chest.readyHint")}</p>
          <img class="chest-img wobble" id="imgChestTap" src="${assetChest("ready")}" alt="ready chest" />
          <button class="btn btn-gold" id="btnOpenChest">✨ ${t("chest.tapToOpen")}</button>
          <p style="font-size:11px;color:var(--muted);margin:12px 0 4px">${t("chest.ratesHint")}</p>
          <p class="chest-star-hint">${tenStarHint}</p>
        </div>
      `;
      document.getElementById("imgChestTap").onclick = openMysteryChest;
      document.getElementById("btnOpenChest").onclick = openMysteryChest;
    } else {
      const { tierKey, tierObj, reward, capShifted, pityTriggered, hitRoundCap } = session.chestResult;
      const tierCls = tierKey === "legendary" ? "tier-legendary" : (tierKey === "delight" ? "tier-delight" : "tier-common");
      const btnText = session.isPityRedeemOnly
        ? t("chest.collectOnlyBtn")
        : t("chest.collectBtn", { minutes: session.earnedMinutes });

      screen.innerHTML = `
        <div class="chest-stage">
          <img class="chest-img pop" src="${assetChest(tierObj.chestAsset)}" alt="opened chest" />
          <div class="reward-banner">
            <span class="tier-badge ${tierCls}">${loc(tierObj.label)}</span>
            <h2 style="margin:4px 0 8px;font-size:20px">${loc(reward.title)}</h2>
            <p style="margin:0;font-size:14px;color:var(--text-secondary);line-height:1.5">${loc(reward.desc)}</p>
            ${hitRoundCap ? `<div style="margin-top:8px;font-size:12px;color:var(--state-focus);font-weight:700">⏱️ ${isZh ? `已達單輪上限 ${getMaxRoundMinutes()} 分鐘` : `Capped at ${getMaxRoundMinutes()} min round max`}</div>` : ""}
            ${pityTriggered ? `<div style="margin-top:8px;font-size:12px;color:var(--state-reward-deep);font-weight:700">${t("chest.pityBanner")}</div>` : ""}
            ${capShifted ? `<div style="margin-top:8px;font-size:11px;color:var(--text-secondary)">${t("chest.capShiftedNotice")}</div>` : ""}
          </div>
          <p class="chest-star-hint" style="margin-top:10px">${tenStarHint}</p>
          <button class="btn btn-primary" id="btnCollectChest" style="margin-top:12px">🎉 ${btnText}</button>
        </div>
      `;
      document.getElementById("btnCollectChest").onclick = () => {
        if (session.isPityRedeemOnly) {
          session = null;
          view = "home";
          render();
        } else {
          startPlayTimer();
        }
        if (state.stars >= 10) openTenStarRedeemModal();
      };
    }
  }

  function renderPlayTimer(screen, shell) {
    const isWarn = session.playRemainingSec <= 300 && session.playRemainingSec > 0;
    const isOver = session.playRemainingSec <= 0;
    if (isWarn) shell.classList.add("mode-warn");

    const levelRoleId = getRoleIdForLevel(session.level);

    if (isOver) {
      const isZh = state.lang === "zh-Hant";
      const cdMin = getCooldownMinutes();
      const handoverSrc = getHandoverScene(session.level);
      const backBtn = isZh ? `交還手機（進入 ${cdMin} 分鐘冷卻）` : `Hand Back Device (${cdMin}-Min Cooldown)`;
      if (!isBedtimeActive()) shell.classList.add("mode-day-home");
      screen.innerHTML = `
        <div class="handover-stage">
          <div class="handover-hero-frame">
            <div class="handover-hero-card">
              <img class="handover-hero-img scene-fade" src="${handoverSrc}" decoding="sync" loading="eager" alt="${isZh ? "交還裝置給爸爸媽媽" : "Hand back device to parents"}" />
            </div>
          </div>
          <div class="play-bottom-dock">
            <button class="btn btn-primary btn-capsule-handover" id="btnFinishPlay">🌙 ${backBtn}</button>
          </div>
        </div>
      `;
      document.getElementById("btnFinishPlay").onclick = finishPlayAndStartCooldown;
      return;
    }

    const playingSceneMap = {
      1: { src: assetScene("assets/characters/play_sister.jpg"), cls: "mode-sister" },
      2: { src: assetScene("assets/middle_brother_gaming.jpg"), cls: "mode-hero" },
      3: { src: assetScene("assets/big_brother_gaming.jpg"), cls: "mode-brother" }
    };
    const activeScene = playingSceneMap[session.level] || playingSceneMap[2];
    const playingSceneSrc = activeScene.src;
    const screenModeCls = activeScene.cls;
    const dadWarnBadge = isWarn
      ? `<img class="play-scene-dad ${session.level === 3 ? "pos-left" : ""}" src="${getCharImg("dad", "gentle_warn")}" alt="${getCharName("dad")}" />`
      : "";
    const miniLabel = state.lang === "zh-Hant" ? "剩餘時間" : "TIME LEFT";

    screen.innerHTML = `
      <div class="play-room-wrap">
        <div class="play-scene-header">
          <span class="play-scene-pill ${isWarn ? "warn" : ""}">🎮 ${t("playTimer.remainingLabel")}</span>
          <span class="mascot-role-tag" style="margin:0">${getCharName(levelRoleId)}</span>
        </div>

        <div class="play-center-stage">
          <div class="play-scene-card">
            <img class="play-scene-img" src="${playingSceneSrc}" decoding="sync" loading="eager" alt="${getCharName(levelRoleId)}" />
            <div class="play-screen-overlay ${screenModeCls} ${isWarn ? "warn" : ""}">
              <div class="play-screen-mini-lbl">${miniLabel}</div>
              <div class="play-screen-digits" id="playClock">${fmtMMSS(session.playRemainingSec)}</div>
            </div>
            ${dadWarnBadge}
          </div>
        </div>

        <!-- Stop Button Pinned at Very Bottom (5-Min Anti-Gaming Floor for +1 Star) -->
        <div class="play-bottom-dock">
          ${isWarn ? `<div class="warn-banner">⏳ ${t("playTimer.gentleWarnBanner")}</div>` : ""}
          ${(() => {
            const elapsed = session.playElapsedSec || 0;
            const leftForStar = Math.max(0, MIN_PLAY_FOR_STAR_SEC - elapsed);
            const isZh = state.lang === "zh-Hant";
            const readyStar = leftForStar <= 0;
            const subNote = readyStar
              ? ""
              : `<div class="star-floor-note" id="starFloorNote">🔒 ${isZh ? `玩滿 5 分鐘主動收機先獎 ⭐ +1 星（仲差 ${fmtMMSS(leftForStar)}）` : `Play 5 min to unlock ⭐ +1 star (${fmtMMSS(leftForStar)} left)`}</div>`;
            const btnLabel = readyStar
              ? `🌟 ${t("playTimer.readyToStopBtn")}`
              : (isZh ? "📱 我準備好收機啦！（未滿 5 分鐘不計星）" : "📱 Ready to Put Away! (< 5 min: no star)");
            return `${subNote}<button class="btn ${isWarn ? "btn-gold" : "btn-green"}" id="btnReadyStop">${btnLabel}</button>`;
          })()}
        </div>
      </div>
    `;

    document.getElementById("btnReadyStop").onclick = triggerHandBackEarly;
  }

  function renderHandBackProud(screen, shell) {
    const isZh = state.lang === "zh-Hant";
    const cdMin = getCooldownMinutes();
    const handoverSrc = getHandoverScene(session?.level || getAgeInfo(state).level);
    const backBtn = isZh ? `交還手機（進入 ${cdMin} 分鐘冷卻）` : `Hand Back Device (${cdMin}-Min Cooldown)`;
    if (shell && !isBedtimeActive()) shell.classList.add("mode-day-home");

    screen.innerHTML = `
      <div class="handover-stage">
        <div class="handover-hero-frame">
          <div class="handover-hero-card">
            <img class="handover-hero-img scene-fade" src="${handoverSrc}" decoding="sync" loading="eager" alt="${isZh ? "乖乖交還裝置" : "Hand back device"}" />
          </div>
        </div>
        <div class="play-bottom-dock">
          <button class="btn btn-primary btn-capsule-handover" id="btnProudDone">🌙 ${backBtn}</button>
        </div>
      </div>
    `;
    document.getElementById("btnProudDone").onclick = finishPlayAndStartCooldown;
  }

  // ---------- Heartbeat ----------
  function startTicker() {
    clearInterval(tickInterval);
    tickInterval = setInterval(() => {
      if (view === "home") {
        const left = getCooldownLeftSec();
        const clock = document.getElementById("cooldownClock");
        if (clock) {
          if (left <= 0) render();
          else clock.textContent = fmtMMSS(left);
        }
      } else if (view === "play_timer" && session && session.playRemainingSec > 0) {
        session.playRemainingSec--;
        session.playElapsedSec = (session.playElapsedSec || 0) + 1;
        if (session.playElapsedSec === MIN_PLAY_FOR_STAR_SEC) {
          render();
          return;
        }
        if (session.playRemainingSec === 300 && !session.warned5Min) {
          session.warned5Min = true;
          speak(t("playTimer.gentleWarnBanner"));
          render();
          return;
        }
        if (session.playRemainingSec <= 0) {
          stopSpeechImmediately();
          render();
          speak(state.lang === "zh-Hant"
            ? `${t("playTimer.timeUpTitle")} ${t("playTimer.timeUpDesc")}`
            : `${t("playTimer.timeUpTitle")} ${t("playTimer.timeUpDesc")}`);
          return;
        }
        const clock = document.getElementById("playClock");
        if (clock) clock.textContent = fmtMMSS(session.playRemainingSec);
        const floorEl = document.getElementById("starFloorNote");
        if (floorEl) {
          const leftForStar = Math.max(0, MIN_PLAY_FOR_STAR_SEC - session.playElapsedSec);
          floorEl.textContent = state.lang === "zh-Hant"
            ? `🔒 玩滿 5 分鐘主動收機先獎 ⭐ +1 星（仲差 ${fmtMMSS(leftForStar)}）`
            : `🔒 Play 5 min to unlock ⭐ +1 star (${fmtMMSS(leftForStar)} left)`;
        }
      }
    }, 1000);
  }

  // ---------- Controls ----------
  function bindStaticControls() {
    document.getElementById("btnLangToggle").onclick = () => {
      stopSpeechImmediately();
      lastHomeGreetingKey = "";
      state.lang = state.lang === "zh-Hant" ? "en" : "zh-Hant";
      saveState();
      render();
    };
    document.getElementById("btnSoundToggle").onclick = () => {
      if (view === "home") {
        const isSpeakingNow = Boolean(pendingSpeakTimer) || (("speechSynthesis" in window) && window.speechSynthesis.speaking);
        if (!state.soundOn) {
          state.soundOn = true;
          saveState();
          renderTopBar();
          triggerHomeGreeting(lastHomeGreetingText || t("home.greetingIdle"), `${state.lang}:manual`, true);
          showToast(state.lang === "zh-Hant" ? "🔊 已開啟並朗讀歡迎語" : "🔊 Voice on — playing greeting");
        } else if (isSpeakingNow) {
          stopSpeechImmediately();
          state.soundOn = false;
          saveState();
          renderTopBar();
          showToast(state.lang === "zh-Hant" ? "🔇 語音朗讀已靜音" : "🔇 Voice muted");
        } else {
          triggerHomeGreeting(lastHomeGreetingText || t("home.greetingIdle"), `${state.lang}:replay`, true);
          showToast(state.lang === "zh-Hant" ? "🔊 重播歡迎語中…" : "🔊 Replaying welcome greeting...");
        }
        return;
      }
      state.soundOn = !state.soundOn;
      if (!state.soundOn) stopSpeechImmediately();
      saveState();
      renderTopBar();
      showToast(state.soundOn ? "🔊 語音朗讀已開啟" : "🔇 語音朗讀已靜音");
    };

    const planBtn = document.getElementById("dtTogglePlan");
    if (planBtn) {
      planBtn.onclick = () => {
        state.planTier = isProPlan() ? "free" : "pro";
        syncQuotaLeft(state);
        saveState();
        render();
        showToast(isProPlan()
          ? "💎 已切換為「付費版 Pro」（每日額度＋時間與獎勵自訂全開）"
          : "🆓 已切換為「免費版 Free」（每日鎖定 1 次，點鎖頭閃電睇升級窗）");
      };
    }

    const viewportBtn = document.getElementById("dtToggleViewport");
    if (viewportBtn) {
      viewportBtn.onclick = () => {
        const stage = document.querySelector(".stage");
        const isIpad = stage.classList.toggle("preview-ipad");
        viewportBtn.textContent = isIpad
          ? "📱 切換返 iPhone 直向 (390×844)"
          : "📲 預覽 iPad 橫向 (1024×768)";
        showToast(isIpad
          ? "📲 已切換為 iPad 橫向預覽（1024×768 · scaledToFit）"
          : "📱 已切換回 iPhone 直向預覽（390×844）");
      };
    }
    document.getElementById("btnParentZone").onclick = () => {
      openParentalGate(openParentSettingsModal, "settings");
    };

    document.getElementById("demoBarToggle").onclick = () => {
      const body = document.getElementById("demoBarBody");
      body.classList.toggle("collapsed");
      document.getElementById("demoChevron").textContent = body.classList.contains("collapsed") ? "▸" : "▾";
    };

    const demoLongBtn = document.getElementById("dtDemoLongCue");
    if (demoLongBtn) {
      demoLongBtn.onclick = () => {
        hideFeedbackOverlay();
        closeModal();
        const sampleIds = ["GEO-L3-08", "LOG-L2-14", "CAP-L2-09", "DLF-L3-24"];
        const found = [];
        sampleIds.forEach(id => {
          Object.values(DATA.banks || {}).forEach(bank => {
            const match = (bank.questions || []).find(item => item.id === id);
            if (match) {
              found.push({
                ...match,
                subject: match.subject || bank.subject,
                grade: match.grade || (bank.grade === "L2-L3" ? `L${match.level || 2}` : bank.grade)
              });
            }
          });
        });
        if (found.length === 0) return;
        preloadSessionAssets(found);
        session = {
          grade: "P4",
          level: 3,
          basicQuestions: found,
          bonusQuestions: [],
          qIndex: 0,
          basicCorrect: 0,
          bonusCorrect: 0,
          correctStreak: 0,
          earnedMinutes: BASIC_FLOOR_MIN,
          answered: false,
          selectedIdx: null,
          actionCard: null,
          chestResult: null,
          chestOpened: false,
          playRemainingSec: 0,
          warned5Min: false
        };
        view = "quiz_basic";
        render();
        document.getElementById("phoneShell")?.scrollIntoView({ behavior: "smooth", block: "start" });
        showToast("🔎 已載入 4 條原截斷長題（GEO-L3-08 / LOG / CAP / DLF）！");
      };
    }

    const demo3dBtn = document.getElementById("dtDemo3D");
    if (demo3dBtn) {
      demo3dBtn.onclick = () => {
        hideFeedbackOverlay();
        closeModal();
        const pool = [];
        Object.values(DATA.banks || {}).forEach(bank => {
          (bank.questions || []).forEach(item => {
            if (item.visualImage) {
              pool.push({
                ...item,
                subject: item.subject || bank.subject,
                grade: item.grade || (bank.grade === "L2-L3" ? `L${item.level || 2}` : bank.grade)
              });
            }
          });
        });
        if (pool.length === 0) {
          showToast("⚠️ 未載入 3D 圖庫，請下拉重新整理網頁再試！");
          return;
        }
        const shuffled = shuffle(pool);
        const picked = shuffled.slice(0, 4);
        const pickedBonus = shuffled.slice(4, 7);
        preloadSessionAssets([...picked, ...pickedBonus]);
        const info = getAgeInfo(state);
        session = {
          grade: info.grade,
          level: info.level,
          basicQuestions: picked,
          bonusPool: pickedBonus,
          bonusQuestions: [],
          bonusTargetCount: 0,
          chestEligible: false,
          hiddenChestQIndex: -1,
          chestFound: false,
          qIndex: 0,
          basicCorrect: 0,
          bonusCorrect: 0,
          correctStreak: 0,
          earnedMinutes: Math.min(BASIC_FLOOR_MIN, Math.max(1, getEffectiveRoundCapNow())),
          answered: false,
          selectedIdx: null,
          actionCard: null,
          chestResult: null,
          chestOpened: false,
          playInitialSec: 0,
          playRemainingSec: 0,
          playElapsedSec: 0,
          playMinutesCommitted: false,
          handBackStarAwarded: false,
          warned5Min: false
        };
        view = "quiz_basic";
        render();
        if (picked[0]) speak(loc(picked[0].speechText));
        document.getElementById("phoneShell")?.scrollIntoView({ behavior: "smooth", block: "start" });
        showToast(state.lang === "zh-Hant"
          ? `🖼️ 已從 ${pool.length} 張 3D 題庫隨機抽出 4 題！`
          : `🖼️ Picked 4 random 3D-illustrated questions (out of ${pool.length})!`);
      };
    }

    const previewPlayBtn = document.getElementById("dtPreviewPlay");
    if (previewPlayBtn) {
      let nextPreviewLevel = 1;
      previewPlayBtn.onclick = () => {
        hideFeedbackOverlay();
        closeModal();
        const useLv = nextPreviewLevel;
        nextPreviewLevel = useLv === 1 ? 2 : useLv === 2 ? 3 : 1;
        session = {
          grade: useLv === 1 ? "K2" : useLv === 2 ? "P2" : "P5",
          level: useLv,
          basicQuestions: [],
          bonusQuestions: [],
          qIndex: 0,
          basicCorrect: 4,
          bonusCorrect: 0,
          earnedMinutes: 30,
          streak: 0,
          answered: false,
          selectedIdx: -1,
          bonusStage: 0,
          actionCard: null,
          chestResult: null,
          chestOpened: false,
          playRemainingSec: 30 * 60,
          warned5Min: false
        };
        view = "play_timer";
        render();
        document.getElementById("phoneShell")?.scrollIntoView({ behavior: "smooth", block: "start" });
        const toastMap = {
          1: "🎮 預覽：小魔王妹妹（Level 1 · 平板倒數）— 再撳切換 Level 2 主角！",
          2: "🎮 預覽：小魔王主角（Level 2 · 電視倒數）— 再撳切換 Level 3 大哥！",
          3: "🎮 預覽：小魔王大哥（Level 3 · 公園戶外倒數）— 再撳返回 Level 1！"
        };
        showToast(toastMap[useLv] || toastMap[2]);
      };
    }

    const previewCooldownBtn = document.getElementById("dtPreviewCooldown");
    if (previewCooldownBtn) {
      let nextCdLevel = 1;
      previewCooldownBtn.onclick = () => {
        stopSpeechImmediately();
        lastHomeGreetingKey = "";
        hideFeedbackOverlay();
        closeModal();
        const useLv = nextCdLevel;
        nextCdLevel = useLv === 1 ? 2 : useLv === 2 ? 3 : 1;
        state.bedtimeManualOverride = false;
        state.baseAge = useLv === 1 ? 4 : useLv === 2 ? 7 : 10;
        state.ageSetDate = todayKey();
        state.simulatedYearsElapsed = 0;
        state.cooldownUntil = Date.now() + getCooldownMinutes() * 60 * 1000;
        saveState();
        session = null;
        view = "home";
        render();
        document.getElementById("phoneShell")?.scrollIntoView({ behavior: "smooth", block: "start" });
        const cdToastMap = {
          1: "🌅 冷卻休息預覽：L1 妹妹（黃昏斜陽）— 再撳切換 L2 清晨二哥！",
          2: "🌤️ 冷卻休息預覽：L2 二哥（清晨飛鳥）— 再撳切換 L3 日間大哥！",
          3: "☀️ 冷卻休息預覽：L3 大哥（日間窗紗）— 再撳返回 L1 妹妹（或按「跳過冷卻」回日間合照）！"
        };
        showToast(cdToastMap[useLv] || cdToastMap[2]);
      };
    }

    document.getElementById("dtSkipCooldown").onclick = () => {
      stopSpeechImmediately();
      lastHomeGreetingKey = "";
      state.cooldownUntil = 0;
      saveState();
      if (view === "home") render();
      const cdm = getCooldownMinutes();
      showToast(state.lang === "zh-Hant" ? `⏩ 已跳過 ${cdm} 分鐘冷卻！` : `⏩ ${cdm}-min cooldown skipped!`);
    };
    document.getElementById("dtJump5Min").onclick = () => {
      if (view === "play_timer" && session) {
        session.playRemainingSec = 300;
        session.playElapsedSec = Math.max(session.playElapsedSec || 0, MIN_PLAY_FOR_STAR_SEC);
        session.warned5Min = true;
        speak(t("playTimer.gentleWarnBanner"));
        render();
        showToast(state.lang === "zh-Hant" ? "⏱️ 已快轉至剩餘 5 分鐘（已滿 5 分鐘可測試主動收機得星！）" : "⏱️ Jumped to 5-min left (5-min star floor unlocked!)");
      } else {
        showToast(state.lang === "zh-Hant" ? "請先完成任務進入「遊戲倒數畫面」再用此掣" : "Start playtime first to test 5-min warning");
      }
    };
    document.getElementById("dtJump10Sec").onclick = () => {
      if (view === "play_timer" && session) {
        session.playRemainingSec = 10;
        session.playElapsedSec = Math.max(session.playElapsedSec || 0, MIN_PLAY_FOR_STAR_SEC);
        session.warned5Min = true;
        render();
      } else {
        showToast(state.lang === "zh-Hant" ? "請先進入「遊戲倒數畫面」再用此掣" : "Start playtime first to test 10s countdown");
      }
    };
    document.getElementById("dtToggleBedtime").onclick = () => {
      stopSpeechImmediately();
      lastHomeGreetingKey = "";
      state.bedtimeEnabled = true;
      state.bedtimeManualOverride = !isBedtimeActive();
      saveState();
      if (view === "home") render();
      showToast(isBedtimeActive() ? "🌙 睡前宵禁：已開啟（魔王媽媽登場）" : "☀️ 睡前宵禁：已解除");
    };
    document.getElementById("dtAddStars").onclick = () => {
      state.stars = (state.stars || 0) + 3;
      saveState();
      render();
      if (state.stars >= 10) {
        openTenStarRedeemModal();
      } else {
        showToast(`⭐ 目前星星：${state.stars} / 10`);
      }
    };
    document.getElementById("dtAddYear").onclick = () => {
      stopSpeechImmediately();
      lastHomeGreetingKey = "";
      state.simulatedYearsElapsed = (state.simulatedYearsElapsed || 0) + 1;
      saveState();
      const info = getAgeInfo(state);
      render();
      showToast(t("parentSettings.ageStatusLabel", { baseAge: info.baseAge, years: info.elapsedYears, effectiveAge: info.effectiveAge, grade: info.grade, level: info.level }));
    };
  }

  async function init() {
    DATA = await loadAllData();
    preloadCoreAssets();
    if ("speechSynthesis" in window) {
      refreshVoices();
      window.speechSynthesis.onvoiceschanged = () => refreshVoices();
    }
    window.addEventListener("pagehide", stopSpeechImmediately);
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) stopSpeechImmediately();
    });
    bindStaticControls();
    render();
    startTicker();
  }

  init();
})();

/* 做完先玩 / DoFirst V2 — 小魔王一家五口系統 ＋ 答題回饋過場動畫 ＋ 5 項體驗修正 */
(() => {
  const STORAGE_KEY = "dofirst_local_state_v2";
  const DAILY_QUOTA_MAX = 3;
  const COOLDOWN_SECONDS = 30 * 60;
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
      "assets/family_hero_login.jpg",
      "assets/characters/play_sister.jpg",
      "assets/characters/play_hero.jpg",
      "assets/characters/play_brother.jpg"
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
  function isRealBedtimeNow() {
    const h = new Date().getHours();
    return h >= 21 || h < 7;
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

  // ---------- Local Storage ----------
  function defaultState() {
    return {
      lang: "zh-Hant",
      soundOn: true,
      voicePref: { "zh-Hant": "auto", en: "auto" },
      baseAge: 7,
      ageSetDate: todayKey(),
      simulatedYearsElapsed: 0,
      enabledSubjects: [...ALL_SUBJECTS],
      seenQuestionIds: [],
      weekendMode: false,
      bedtimeEnabled: true,
      bedtimeManualOverride: null,
      quotaDate: todayKey(),
      quotaLeft: DAILY_QUOTA_MAX,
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

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const merged = Object.assign(defaultState(), raw ? JSON.parse(raw) : {});
      if (!Array.isArray(merged.enabledSubjects) || merged.enabledSubjects.length === 0) {
        merged.enabledSubjects = [...ALL_SUBJECTS];
      }
      if (!Array.isArray(merged.seenQuestionIds)) merged.seenQuestionIds = [];
      if (!merged.voicePref || typeof merged.voicePref !== "object") {
        merged.voicePref = { "zh-Hant": "auto", en: "auto" };
      }
      return rollOverCalendars(merged);
    } catch {
      return defaultState();
    }
  }

  function rollOverCalendars(s) {
    const t = todayKey();
    if (s.quotaDate !== t) { s.quotaDate = t; s.quotaLeft = DAILY_QUOTA_MAX; }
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

  function speak(text, overrideLang = null, opts = {}) {
    if (!state.soundOn || !("speechSynthesis" in window) || !text) return null;
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      const locale = overrideLang ? (overrideLang.startsWith("en") ? "en" : "zh-Hant") : state.lang;
      const chosen = pickBestVoice(locale);
      if (chosen) { u.voice = chosen; u.lang = chosen.lang; }
      else u.lang = overrideLang || DATA.i18n[state.lang]?.meta?.speechLang || "zh-HK";
      const isNeural = chosen && /natural|neural|online|premium|enhanced/i.test(chosen.name);
      u.rate = isNeural ? 0.98 : 0.94;
      u.pitch = isNeural ? 1.02 : 1.06;
      if (typeof opts.onStart === "function") u.onstart = opts.onStart;
      if (typeof opts.onError === "function") u.onerror = opts.onError;
      window.speechSynthesis.speak(u);
      return u;
    } catch { return null; }
  }

  // ---------- Home Greeting Auto-Play + Gesture Fallback (Web Speech API -> Future SwiftUI AVSpeechSynthesizer) ----------
  let lastHomeGreetingKey = "";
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

  function armHomeGreetingOnFirstTap(text) {
    clearPendingHomeGreeting();
    pendingGreetingGestureHandler = (ev) => {
      clearPendingHomeGreeting();
      if (view !== "home" || !state.soundOn) return;
      const target = ev.target;
      // Don't interrupt if user tapped Start (which speaks Q1) or Sound button (which replays/mutes itself)
      if (target && target.closest && (target.closest("#btnStartTask") || target.closest("#btnSoundToggle"))) return;
      speak(text);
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
    const u = speak(text, null, {
      onStart: () => {
        started = true;
        clearPendingHomeGreeting();
      },
      onError: () => {
        if (!started && view === "home") armHomeGreetingOnFirstTap(text);
      }
    });
    if (!u) {
      armHomeGreetingOnFirstTap(text);
      return;
    }
    // If browser blocks autoplay without firing onerror, arm first-tap fallback after 450ms
    pendingGreetingTimer = setTimeout(() => {
      pendingGreetingTimer = null;
      if (!started && view === "home" && state.soundOn) {
        armHomeGreetingOnFirstTap(text);
      }
    }, 450);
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
  function startBasicQuest() {
    rollOverCalendars(state);
    if (isBedtimeActive() || getCooldownLeftSec() > 0 || state.quotaLeft <= 0) return;
    const info = getAgeInfo(state);
    const basicQuestions = drawQuestions(info.grade, info.level, "basic", 4);
    const bonusQuestions = drawQuestions(info.grade, info.level, "bonus", 2);
    // Preload ALL 6 upcoming question SVGs right away to prevent Q3 IQ blank load or white flashes
    preloadSessionAssets([...basicQuestions, ...bonusQuestions]);

    session = {
      level: info.level,
      grade: info.grade,
      basicQuestions,
      bonusQuestions,
      qIndex: 0,
      answered: false,
      selectedIdx: null,
      basicCorrect: 0,
      bonusCorrect: 0,
      correctStreak: 0,
      earnedMinutes: BASIC_FLOOR_MIN,
      actionCard: null,
      chestResult: null,
      chestOpened: false,
      isPityRedeemOnly: false,
      playRemainingSec: 0,
      warned5Min: false
    };
    view = "quiz_basic";
    hideFeedbackOverlay();
    render();
    speak(loc(session.basicQuestions[0].speechText));
  }

  function abandonCurrentRound() {
    openConfirmModal(t("quiz.abandonBtn"), t("quiz.abandonConfirm"), () => {
      state.quotaLeft = Math.max(0, state.quotaLeft - 1);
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

    if (isCorrect) {
      if (isBonus) session.bonusCorrect++;
      else session.basicCorrect++;
      session.correctStreak = (session.correctStreak || 0) + 1;
      session.earnedMinutes += addMin;
      const speechKey = session.correctStreak >= 2 ? "quiz.correctSpeechStreak" : "quiz.correctSpeechFirst";
      speak(t(speechKey, { add: addMin }));
      launchConfetti(26);
    } else {
      session.correctStreak = 0;
      speak(t("quiz.wrongFeedback"));
    }

    // Highlight answer on quiz card behind, then immediately show animated character feedback interstitial!
    render();
    showFeedbackOverlay(q, isCorrect, addMin, isBonus);
  }

  // ---------- Part 三: Answer Feedback Interstitial Transition ----------
  function showFeedbackOverlay(q, isCorrect, addMin, isBonus) {
    const overlay = document.getElementById("feedbackOverlay");
    const list = isBonus ? session.bonusQuestions : session.basicQuestions;
    const isLast = session.qIndex === list.length - 1;
    const nextLabel = isLast ? t("quiz.seeResultBtn") : t("quiz.nextBtn");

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

    overlay.innerHTML = `
      <div class="feedback-sheet ${isCorrect ? "is-correct" : "is-wrong"}">
        <div class="fb-char-stage">
          ${sparklesHtml}
          <img class="fb-char-img ${isCorrect ? "anim-correct" : "anim-wrong"}" src="${imgSrc}" width="168" height="168" decoding="sync" alt="${charName}" />
        </div>
        <span class="fb-role-pill ${isCorrect ? "ok" : "hug"}">${charName}</span>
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
    const list = isBonus ? session.bonusQuestions : session.basicQuestions;
    session.qIndex++;
    session.answered = false;
    session.selectedIdx = null;
    if (session.qIndex < list.length) {
      render();
      speak(loc(list[session.qIndex].speechText));
    } else if (!isBonus) {
      state.quotaLeft = Math.max(0, state.quotaLeft - 1);
      saveState();
      view = "basic_summary";
      render();
      launchConfetti(28);
    } else {
      pickActionCard();
      view = "action_card";
      render();
      speak(loc(session.actionCard.speechText));
    }
  }

  function startBonusChallenge() {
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
    const reward = tierObj.rewards[Math.floor(Math.random() * tierObj.rewards.length)];

    if (tierKey === "legendary" && !pityTriggered) state.legendaryCountThisWeek++;
    if (tierKey === "delight") state.delightCountToday++;
    if (reward.effect === "add_minutes") session.earnedMinutes += reward.value;
    else if (reward.effect === "add_stars" || reward.effect === "cheer_and_star") state.stars = Math.min(10, state.stars + reward.value);

    state.rewardLog.unshift({ date: todayKey(), tier: tierKey, title: reward.title });
    state.rewardLog = state.rewardLog.slice(0, 12);
    saveState();

    session.chestOpened = true;
    session.chestResult = { tierKey, tierObj, reward, capShifted, pityTriggered };
    render();
    launchConfetti(tierKey === "legendary" ? 65 : 35);
    speak(`${loc(tierObj.label)}！${loc(reward.title)}`);
  }

  // ---------- Play Timer & Cooldown ----------
  function startPlayTimer() {
    session.playRemainingSec = Math.max(1, session.earnedMinutes) * 60;
    session.warned5Min = session.playRemainingSec <= 300;
    view = "play_timer";
    render();
  }

  function triggerHandBackEarly() {
    state.stars = Math.min(10, state.stars + 1);
    saveState();
    view = "handback_proud";
    render();
    launchConfetti(40);
    speak(t("playTimer.handBackSuccess"));
  }

  function finishPlayAndStartCooldown() {
    state.cooldownUntil = Date.now() + COOLDOWN_SECONDS * 1000;
    saveState();
    session = null;
    view = "home";
    render();
  }

  // ---------- Context-Aware Parental Gate (Fix 3: Settings=Dad vs Action Card=Mom!) ----------
  function openParentalGate(onUnlocked, mode = "settings") {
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
        <div id="gateErr" style="color:#BE123C;font-size:12px;font-weight:700;min-height:18px;margin-bottom:8px;text-align:center"></div>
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

  function openParentSettingsModal() {
    rollOverCalendars(state);
    const info = getAgeInfo(state);
    const backdrop = document.getElementById("modalBackdrop");
    const card = document.getElementById("modalCard");
    backdrop.classList.add("blur-bg");
    card.className = "modal-card";

    const agesHtml = [3,4,5,6,7,8,9,10].map(age =>
      `<button class="age-btn ${state.baseAge === age ? "active" : ""}" data-age="${age}">${age}${state.lang === "zh-Hant" ? " 歲" : "y"} (${ageToGrade(age)})</button>`
    ).join("");

    const allowedSubjs = availableSubjectsForLevel(info.level);
    const subjectsHtml = allowedSubjs.map(subj => {
      const active = state.enabledSubjects.includes(subj);
      return `<button class="subj-chip ${active ? "active" : ""}" data-subj="${subj}">${SUBJECT_EMOJI[subj]} ${t(`subjects.${subj}`)}</button>`;
    }).join("");

    const voiceCandidates = getCandidateVoices(state.lang);
    const curVoiceUri = state.voicePref?.[state.lang] || "auto";
    const voiceSelectHtml = voiceCandidates.length === 0
      ? `<div class="setting-hint">${t("parentSettings.voiceNone")}</div>`
      : `<select id="psVoiceSelect" style="width:100%;margin-top:8px;padding:9px 10px;border-radius:10px;border:1.5px solid #CBD5E1;font-size:13px;font-weight:700;background:#fff;color:#1E293B">
          <option value="auto" ${curVoiceUri === "auto" ? "selected" : ""}>${t("parentSettings.voiceAuto")}</option>
          ${voiceCandidates.map(c => {
            const star = c.score >= 150 ? "⭐ " : "";
            const sel = curVoiceUri === c.voice.voiceURI ? "selected" : "";
            return `<option value="${c.voice.voiceURI.replace(/"/g, "&quot;")}" ${sel}>${star}${c.voice.name} (${c.voice.lang})</option>`;
          }).join("")}
        </select>`;

    const logsHtml = state.rewardLog.length === 0
      ? `<div class="setting-hint">${t("parentSettings.rewardLogEmpty")}</div>`
      : state.rewardLog.slice(0, 5).map(item =>
          `<div class="reward-log-item"><span>${loc(item.title)}</span><span style="color:var(--muted)">${item.date}</span></div>`
        ).join("");

    card.innerHTML = `
      <div class="modal-scroll">
        <div class="modal-header-char">
          <img src="${getCharImg("dad", "idle")}" alt="${getCharName("dad")}" />
          <div>
            <h3>⚙️ ${t("parentSettings.title")}</h3>
            <p>${getCharName("dad")} · ${loc(getCharObj("dad")?.roleTitle)}</p>
          </div>
        </div>

        <div class="setting-group">
          <div style="font-size:14px;font-weight:800">🎂 ${t("parentSettings.ageSetting")}</div>
          <div class="age-grid">${agesHtml}</div>
          <div class="setting-hint" style="color:#047857;font-weight:700;margin-top:8px">
            ${t("parentSettings.ageStatusLabel", { baseAge: info.baseAge, years: info.elapsedYears, effectiveAge: info.effectiveAge, grade: info.grade, level: info.level })}
          </div>
          <div class="setting-hint">${t("parentSettings.ageAutoHint")}</div>
          <button class="btn btn-soft" id="psSimYear" style="margin-top:8px">⏩ ${t("parentSettings.simulateYearBtn")}</button>
        </div>

        <div class="setting-group">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
            <div style="font-size:14px;font-weight:800">📚 ${t("parentSettings.subjectSetting")}</div>
            <div style="display:flex;gap:6px">
              <button class="chip-btn" id="psSubjAll" style="padding:4px 10px;font-size:11px;color:#047857;border-color:#A7F3D0;background:#ECFDF5">${t("parentSettings.subjectSelectAll")}</button>
              <button class="chip-btn" id="psSubjNone" style="padding:4px 10px;font-size:11px;color:#BE123C;border-color:#FECDD3;background:#FFF1F2">${t("parentSettings.subjectClearAll")}</button>
            </div>
          </div>
          <div class="subject-grid">${subjectsHtml}</div>
          ${state.enabledSubjects.filter(s => allowedSubjs.includes(s)).length === 0 ? `<div class="setting-hint" style="color:#BE123C;font-weight:700">⚠️ ${t("parentSettings.subjectMinWarn")}</div>` : ""}
        </div>

        <div class="setting-group">
          <div style="font-size:14px;font-weight:800">🎙️ ${t("parentSettings.voiceSetting")}</div>
          ${voiceSelectHtml}
          <button class="btn btn-soft" id="psTestVoice" style="margin-top:8px">${t("parentSettings.voiceTestBtn")}</button>
          <div class="setting-hint">${t("parentSettings.voiceTip")}</div>
        </div>

        <div class="setting-group">
          <div class="setting-row">
            <span>🌙 ${t("parentSettings.bedtimeSetting")}</span>
            <button class="toggle-switch ${isBedtimeActive() ? "on" : ""}" id="psToggleBedtime"></button>
          </div>
        </div>

        <div class="setting-group">
          <div class="setting-row">
            <span>🎉 ${t("parentSettings.weekendSetting")}</span>
            <button class="toggle-switch ${state.weekendMode ? "on" : ""}" id="psToggleWeekend"></button>
          </div>
        </div>

        <div class="setting-group" style="font-size:13px">
          <div style="display:flex;justify-content:space-between;margin-bottom:4px">
            <span>👑 ${t("parentSettings.weeklyLegendaryStatus")}</span>
            <strong>${state.legendaryCountThisWeek} / 1</strong>
          </div>
          <div style="display:flex;justify-content:space-between">
            <span>💝 ${t("parentSettings.dailyDelightStatus")}</span>
            <strong>${state.delightCountToday} / 1</strong>
          </div>
        </div>

        <div class="setting-group">
          <div style="font-size:13px;font-weight:800;margin-bottom:4px">🎁 ${t("parentSettings.rewardLogTitle")}</div>
          ${logsHtml}
        </div>

        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px">
          <button class="btn btn-soft" id="psResetToday" style="font-size:12px">${t("parentSettings.resetTodayBtn")}</button>
          <button class="btn btn-danger-outline" id="psResetAll" style="font-size:12px">${t("parentSettings.resetAllBtn")}</button>
        </div>

        <button class="btn btn-primary" id="psClose">${t("parentSettings.closeBtn")}</button>
      </div>
    `;
    backdrop.classList.remove("hidden");

    card.querySelectorAll(".age-btn").forEach(btn => {
      btn.onclick = () => {
        const newAge = parseInt(btn.dataset.age, 10);
        state.baseAge = newAge;
        state.ageSetDate = todayKey();
        state.simulatedYearsElapsed = 0;
        saveState();
        showToast(t("parentSettings.ageResetToast", { age: newAge, grade: ageToGrade(newAge), level: ageToLevel(newAge) }));
        openParentSettingsModal();
        render();
      };
    });

    document.getElementById("psSubjAll").onclick = () => {
      state.enabledSubjects = [...allowedSubjs];
      saveState();
      openParentSettingsModal();
      render();
    };
    document.getElementById("psSubjNone").onclick = () => {
      state.enabledSubjects = [];
      saveState();
      openParentSettingsModal();
      render();
    };
    card.querySelectorAll(".subj-chip").forEach(btn => {
      btn.onclick = () => {
        const s = btn.dataset.subj;
        if (state.enabledSubjects.includes(s)) state.enabledSubjects = state.enabledSubjects.filter(x => x !== s);
        else state.enabledSubjects.push(s);
        saveState();
        openParentSettingsModal();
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

    document.getElementById("psSimYear").onclick = () => {
      state.simulatedYearsElapsed = (state.simulatedYearsElapsed || 0) + 1;
      saveState();
      const updated = getAgeInfo(state);
      showToast(t("parentSettings.ageStatusLabel", { baseAge: updated.baseAge, years: updated.elapsedYears, effectiveAge: updated.effectiveAge, grade: updated.grade, level: updated.level }));
      openParentSettingsModal();
      render();
    };
    document.getElementById("psToggleBedtime").onclick = () => {
      state.bedtimeEnabled = true;
      state.bedtimeManualOverride = !isBedtimeActive();
      saveState();
      openParentSettingsModal();
      render();
    };
    document.getElementById("psToggleWeekend").onclick = () => {
      state.weekendMode = !state.weekendMode;
      saveState();
      openParentSettingsModal();
      render();
    };
    document.getElementById("psResetToday").onclick = () => {
      state.quotaLeft = DAILY_QUOTA_MAX;
      state.cooldownUntil = 0;
      state.bedtimeManualOverride = false;
      saveState();
      showToast(state.lang === "zh-Hant" ? "已重置今日次數與冷卻！" : "Daily quota & cooldown reset!");
      openParentSettingsModal();
      render();
    };
    document.getElementById("psResetAll").onclick = () => {
      localStorage.removeItem(STORAGE_KEY);
      state = defaultState();
      saveState();
      closeModal();
      session = null;
      view = "home";
      render();
      showToast(state.lang === "zh-Hant" ? "已清空所有本地紀錄" : "All local data cleared");
    };
    document.getElementById("psClose").onclick = () => {
      if (state.enabledSubjects.filter(s => allowedSubjs.includes(s)).length === 0) {
        showToast(t("parentSettings.subjectMinWarn"));
        return;
      }
      closeModal();
    };
  }

  function openPromptModal(promptText, speechText) {
    const backdrop = document.getElementById("modalBackdrop");
    const card = document.getElementById("modalCard");
    backdrop.classList.add("blur-bg");
    card.className = "modal-card hint-popup";
    card.innerHTML = `
      <div class="modal-scroll">
        <h3 style="margin:0;color:#047857">${t("quiz.promptModalTitle")}</h3>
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

  function openConfirmModal(title, message, onConfirm) {
    const backdrop = document.getElementById("modalBackdrop");
    const card = document.getElementById("modalCard");
    backdrop.classList.add("blur-bg");
    card.className = "modal-card";
    card.innerHTML = `
      <div class="modal-scroll">
        <h3 style="margin:0 0 8px">${title}</h3>
        <p style="font-size:14px;line-height:1.55;color:#475569;margin:0 0 14px">${message}</p>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
          <button class="btn btn-soft" id="cfCancel">${t("parentGate.cancelBtn")}</button>
          <button class="btn btn-danger-outline" id="cfOk" style="background:#FFF1F2;font-weight:800">${title}</button>
        </div>
      </div>
    `;
    backdrop.classList.remove("hidden");
    document.getElementById("cfCancel").onclick = closeModal;
    document.getElementById("cfOk").onclick = () => { closeModal(); onConfirm(); };
  }

  function closeModal() {
    const backdrop = document.getElementById("modalBackdrop");
    const card = document.getElementById("modalCard");
    backdrop.classList.add("hidden");
    backdrop.classList.remove("blur-bg");
    backdrop.onclick = null;
    card.className = "modal-card";
  }

  // ---------- Render Views ----------
  function renderTopBar() {
    document.getElementById("appName").textContent = t("app.name");
    document.getElementById("appSub").textContent = t("app.subtitle");
    document.getElementById("btnLangToggle").textContent = t("app.switchLang");
    document.getElementById("lblParentBtn").textContent = t("home.parentZoneBtn");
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
  }

  function render() {
    rollOverCalendars(state);
    renderTopBar();
    const shell = document.getElementById("phoneShell");
    const screen = document.getElementById("screen");
    shell.classList.remove("mode-warn", "mode-sleep");
    screen.classList.remove("is-home");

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
      else if (view === "handback_proud") renderHandBackProud(screen);
    }
  }

  function renderHome(screen, shell) {
    screen.classList.add("is-home");
    const bedtime = isBedtimeActive();
    const cooldownSec = getCooldownLeftSec();
    const canStart = !bedtime && cooldownSec === 0 && state.quotaLeft > 0;

    let greeting = t("home.greetingIdle");
    let greetMode = "idle";
    if (bedtime) {
      greeting = t("home.greetingBedtime");
      greetMode = "bedtime";
      shell.classList.add("mode-sleep");
    } else if (cooldownSec > 0) {
      greeting = t("home.greetingCooldown");
      greetMode = "cooldown";
      shell.classList.add("mode-sleep");
    } else if (state.quotaLeft <= 0) {
      greeting = t("home.greetingNoQuota");
      greetMode = "noquota";
    }

    // Top-left: 3 lightning icons ONLY (no text / no "3/3")
    const boltSvgs = [0, 1, 2].map(i => {
      const active = i < state.quotaLeft;
      return `
        <span class="hud-bolt ${active ? "active" : "used"}" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="24" height="24">
            <path d="M13.2 2L4.5 13.2h6.1L9.6 22l9.9-12.1h-6.3L13.2 2z"
              fill="${active ? "#FACC15" : "none"}"
              stroke="${active ? "#D97706" : "#64748B"}"
              stroke-width="2"
              stroke-linejoin="round"
              stroke-linecap="round"/>
          </svg>
        </span>`;
    }).join("");

    // Top-right: 10 stars in 2 rows x 5 cols ONLY (no text / no "7/10")
    const starSvgs = Array.from({ length: 10 }, (_, i) => {
      const filled = i < state.stars;
      return `
        <span class="hud-star ${filled ? "filled" : "empty"}" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="18" height="18">
            <path d="M12 2.4l2.85 5.77 6.37.93-4.61 4.49 1.09 6.35L12 16.95l-5.7 2.99 1.09-6.35-4.61-4.49 6.37-.93L12 2.4z"
              fill="${filled ? "#FACC15" : "none"}"
              stroke="${filled ? "#D97706" : "#94A3B8"}"
              stroke-width="1.9"
              stroke-linejoin="round"/>
          </svg>
        </span>`;
    }).join("");

    let lockBlock = "";
    if (bedtime) {
      lockBlock = `<div class="lock-card home-lock-card"><div style="font-size:13.5px;font-weight:800;color:#4338CA">🌙 ${t("home.bedtimeNotice")}</div></div>`;
    } else if (cooldownSec > 0) {
      lockBlock = `<div class="lock-card home-lock-card"><div style="font-size:12px;font-weight:700;color:#4338CA">💤 ${t("home.cooldownRemaining")} <span class="lock-time-inline" id="cooldownClock">${fmtMMSS(cooldownSec)}</span></div></div>`;
    }

    const pityBtn = state.stars >= 10
      ? `<button class="btn btn-gold btn-capsule-pity" id="btnRedeemStars">👑 ${t("home.redeemStarBtn")}</button>`
      : "";

    const startLabel = state.lang === "zh-Hant" ? "開始" : "Start";

    // SwiftUI-ready VStack layout: HUD HStack -> Center scaledToFit Hero -> Capsule Start CTA
    screen.innerHTML = `
      <div class="home-stage">
        <div class="home-hud-row">
          <div class="hud-bolts" role="img" aria-label="${t("home.quotaLabel")}: ${state.quotaLeft}/${DAILY_QUOTA_MAX}">
            ${boltSvgs}
          </div>
          <div class="hud-stars ${state.stars >= 10 ? "pity-ready" : ""}" id="hudStars" role="${state.stars >= 10 ? "button" : "img"}" aria-label="${t("home.starsLabel")}: ${state.stars}/10">
            ${starSvgs}
          </div>
        </div>

        <div class="home-hero-frame">
          <img class="home-hero-img" src="assets/family_hero_login.jpg" decoding="sync" loading="eager" alt="DoFirst Family" />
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
    if (redeemBtn) redeemBtn.onclick = () => prepareChest(true);
    const hudStars = document.getElementById("hudStars");
    if (hudStars && state.stars >= 10) {
      hudStars.onclick = () => prepareChest(true);
    }

    // Auto-speak welcome greeting via Web Speech API (with automatic first-tap fallback if browser blocks autoplay)
    triggerHomeGreeting(greeting, `${state.lang}:${greetMode}`);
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
      ? t("quiz.bonusHeader", { current: session.qIndex + 1 })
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

    screen.innerHTML = `
      <div class="quiz-top">
        <span class="progress-pill ${isBonus ? "bonus" : ""}">${header}</span>
        <span class="earned-pill">⏱️ ${fmtMinutes(session.earnedMinutes)}</span>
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
        <span style="font-size:11px;color:var(--muted)">${isBonus ? "" : t("quiz.floorHint")}</span>
        ${!isBonus ? `<button class="chip-btn" id="btnAbandon" style="color:#BE123C;border-color:#FDA4AF">${t("quiz.abandonBtn")}</button>` : ""}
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
    const floorNotice = session.basicCorrect === 0
      ? `<div style="background:#FFFBEB;color:#B45309;padding:8px 12px;border-radius:12px;font-size:13px;font-weight:700;margin-top:8px">💛 ${t("basicSummary.floorApplied")}</div>`
      : "";

    screen.innerHTML = `
      <div class="hero-box">
        <img class="mascot-img" src="${getCharImg(levelRoleId, "correct_thumbsup")}" width="164" height="164" decoding="sync" alt="celebrate" />
        <h2 style="margin:4px 0 6px;font-size:21px">${t("basicSummary.title")}</h2>
        <div style="font-size:15px;font-weight:700;color:var(--teal-dark)">${t("basicSummary.scoreText", { correct: session.basicCorrect })}</div>
        ${floorNotice}
      </div>

      <div class="stat-card" style="text-align:center;border:2px solid #A7F3D0;background:#ECFDF5">
        <div style="font-size:13px;color:#047857;font-weight:700">${t("basicSummary.totalMinutes", { minutes: session.earnedMinutes })}</div>
        <div style="font-size:38px;font-weight:900;color:#047857;margin-top:2px">${fmtMinutes(session.earnedMinutes)}</div>
      </div>

      <button class="btn btn-gold" id="btnGoBonus">🎁 ${t("basicSummary.tryBonusBtn")}</button>
      <div style="font-size:12px;color:var(--muted);text-align:center;margin-top:-6px;text-wrap:balance">${t("basicSummary.bonusDesc")}</div>

      <button class="btn btn-primary" id="btnPlayNow">🎮 ${t("basicSummary.startPlayBtn", { minutes: session.earnedMinutes })}</button>
    `;

    document.getElementById("btnGoBonus").onclick = startBonusChallenge;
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
        <div style="font-size:12px;font-weight:800;color:#B45309;margin-bottom:4px">${cat.emoji} ${loc(cat)} · ${getCharName(guideRole)}</div>
        <div class="action-title">${loc(card.title)}</div>
        <div class="action-desc">${loc(card.instruction)}</div>
        <button class="meta-action-btn replay" id="btnSpeakAct">🔊 ${t("quiz.readAloud")}</button>
      </div>

      <div style="background:#F0F9FF;border:1.5px solid #BAE6FD;border-radius:16px;padding:12px;text-align:center">
        <div style="font-size:13px;font-weight:700;color:#0369A1;margin-bottom:10px;text-wrap:balance">👨‍👩‍👧 ${t("actionCard.parentPrompt")}</div>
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
    if (!session.chestOpened) {
      screen.innerHTML = `
        <div class="chest-stage">
          ${session.isPityRedeemOnly ? `<div class="warn-banner" style="margin-bottom:12px">${t("chest.pityBanner")}</div>` : ""}
          <h2 style="margin:6px 0">${t("chest.readyTitle")}</h2>
          <p style="font-size:14px;color:var(--muted);margin:0 0 12px">${t("chest.readyHint")}</p>
          <img class="chest-img wobble" id="imgChestTap" src="${assetChest("ready")}" alt="ready chest" />
          <button class="btn btn-gold" id="btnOpenChest">✨ ${t("chest.tapToOpen")}</button>
          <p style="font-size:11px;color:var(--muted);margin-top:12px">${t("chest.ratesHint")}</p>
        </div>
      `;
      document.getElementById("imgChestTap").onclick = openMysteryChest;
      document.getElementById("btnOpenChest").onclick = openMysteryChest;
    } else {
      const { tierKey, tierObj, reward, capShifted, pityTriggered } = session.chestResult;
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
            <p style="margin:0;font-size:14px;color:#475569;line-height:1.5">${loc(reward.desc)}</p>
            ${pityTriggered ? `<div style="margin-top:8px;font-size:12px;color:#B45309;font-weight:700">${t("chest.pityBanner")}</div>` : ""}
            ${capShifted ? `<div style="margin-top:8px;font-size:11px;color:#64748B">${t("chest.capShiftedNotice")}</div>` : ""}
          </div>
          <button class="btn btn-primary" id="btnCollectChest" style="margin-top:16px">🎉 ${btnText}</button>
        </div>
      `;
      document.getElementById("btnCollectChest").onclick = () => {
        if (session.isPityRedeemOnly) { session = null; view = "home"; render(); }
        else startPlayTimer();
      };
    }
  }

  function renderPlayTimer(screen, shell) {
    const isWarn = session.playRemainingSec <= 300 && session.playRemainingSec > 0;
    const isOver = session.playRemainingSec <= 0;
    if (isWarn) shell.classList.add("mode-warn");

    const levelRoleId = getRoleIdForLevel(session.level);

    if (isOver) {
      screen.innerHTML = `
        <div class="play-room-wrap">
          <div class="hero-box" style="margin:auto 0">
            <img class="mascot-img" src="${getCharImg("mom", "bedtime")}" alt="${getCharName("mom")}" />
            <div class="mascot-role-tag">${getCharName("mom")}</div>
            <h2 style="margin:4px 0 6px">${t("playTimer.timeUpTitle")}</h2>
            <p style="font-size:14px;color:var(--muted);line-height:1.55">${t("playTimer.timeUpDesc")}</p>
          </div>
          <div class="play-bottom-dock">
            <button class="btn btn-primary" id="btnFinishPlay">🌙 ${t("playTimer.backHomeBtn")}</button>
          </div>
        </div>
      `;
      document.getElementById("btnFinishPlay").onclick = finishPlayAndStartCooldown;
      return;
    }

    const playingSceneMap = {
      1: { src: "assets/characters/play_sister.jpg", cls: "mode-sister" },
      2: { src: "assets/characters/play_hero.jpg", cls: "mode-hero" },
      3: { src: "assets/characters/play_brother.jpg", cls: "mode-brother" }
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

        <!-- Stop Button Pinned at Very Bottom -->
        <div class="play-bottom-dock">
          ${isWarn ? `<div class="warn-banner">⏳ ${t("playTimer.gentleWarnBanner")}</div>` : ""}
          <button class="btn ${isWarn ? "btn-gold" : "btn-green"}" id="btnReadyStop">
            🌟 ${t("playTimer.readyToStopBtn")}
          </button>
        </div>
      </div>
    `;

    document.getElementById("btnReadyStop").onclick = triggerHandBackEarly;
  }

  function renderHandBackProud(screen) {
    const levelRoleId = getRoleIdForLevel(session.level);
    screen.innerHTML = `
      <div class="hero-box" style="margin-top:12px">
        <img class="mascot-img" src="${getCharImg(levelRoleId, "correct_thumbsup")}" alt="proud" />
        <div class="mascot-role-tag">${getCharName(levelRoleId)}</div>
        <div class="speech-bubble" style="border-color:#FDE68A;background:#FFFBEB">
          ⭐ ${t("playTimer.handBackSuccess")}
        </div>
      </div>
      <div class="stat-card" style="text-align:center">
        <div class="stat-label" style="justify-content:center">⭐ ${t("home.starsLabel")}</div>
        <div class="stat-value">${state.stars} / 10</div>
      </div>
      <button class="btn btn-primary" id="btnProudDone">🌙 ${t("playTimer.backHomeBtn")}</button>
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
        if (session.playRemainingSec === 300 && !session.warned5Min) {
          session.warned5Min = true;
          speak(t("playTimer.gentleWarnBanner"));
          render();
          return;
        }
        if (session.playRemainingSec <= 0) {
          speak(t("playTimer.timeUpTitle"));
          render();
          return;
        }
        const clock = document.getElementById("playClock");
        if (clock) clock.textContent = fmtMMSS(session.playRemainingSec);
      }
    }, 1000);
  }

  // ---------- Controls ----------
  function bindStaticControls() {
    document.getElementById("btnLangToggle").onclick = () => {
      state.lang = state.lang === "zh-Hant" ? "en" : "zh-Hant";
      saveState();
      render();
    };
    document.getElementById("btnSoundToggle").onclick = () => {
      if (view === "home") {
        const isSpeakingNow = ("speechSynthesis" in window) && window.speechSynthesis.speaking;
        if (!state.soundOn) {
          state.soundOn = true;
          saveState();
          renderTopBar();
          triggerHomeGreeting(lastHomeGreetingText || t("home.greetingIdle"), `${state.lang}:manual`, true);
          showToast(state.lang === "zh-Hant" ? "🔊 已開啟並朗讀歡迎語" : "🔊 Voice on — playing greeting");
        } else if (isSpeakingNow) {
          window.speechSynthesis.cancel();
          clearPendingHomeGreeting();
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
      if (!state.soundOn && ("speechSynthesis" in window)) window.speechSynthesis.cancel();
      saveState();
      renderTopBar();
      showToast(state.soundOn ? "🔊 語音朗讀已開啟" : "🔇 語音朗讀已靜音");
    };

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
        const pickedBonus = shuffled.slice(4, 6);
        preloadSessionAssets([...picked, ...pickedBonus]);
        const info = getAgeInfo(state);
        session = {
          grade: info.grade,
          level: info.level,
          basicQuestions: picked,
          bonusQuestions: pickedBonus,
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

    document.getElementById("dtSkipCooldown").onclick = () => {
      state.cooldownUntil = 0;
      saveState();
      if (view === "home") render();
      showToast(state.lang === "zh-Hant" ? "⏩ 已跳過 30 分鐘冷卻！" : "⏩ 30-min cooldown skipped!");
    };
    document.getElementById("dtJump5Min").onclick = () => {
      if (view === "play_timer" && session) {
        session.playRemainingSec = 300;
        session.warned5Min = true;
        speak(t("playTimer.gentleWarnBanner"));
        render();
        showToast(state.lang === "zh-Hant" ? "⏱️ 已快轉至剩餘 5 分鐘溫柔預告！" : "⏱️ Jumped to 5-min gentle warning!");
      } else {
        showToast(state.lang === "zh-Hant" ? "請先完成任務進入「遊戲倒數畫面」再用此掣" : "Start playtime first to test 5-min warning");
      }
    };
    document.getElementById("dtJump10Sec").onclick = () => {
      if (view === "play_timer" && session) {
        session.playRemainingSec = 10;
        session.warned5Min = true;
        render();
      } else {
        showToast(state.lang === "zh-Hant" ? "請先進入「遊戲倒數畫面」再用此掣" : "Start playtime first to test 10s countdown");
      }
    };
    document.getElementById("dtToggleBedtime").onclick = () => {
      state.bedtimeEnabled = true;
      state.bedtimeManualOverride = !isBedtimeActive();
      saveState();
      if (view === "home") render();
      showToast(isBedtimeActive() ? "🌙 睡前宵禁：已開啟（魔王媽媽登場）" : "☀️ 睡前宵禁：已解除");
    };
    document.getElementById("dtAddStars").onclick = () => {
      state.stars = Math.min(10, state.stars + 3);
      saveState();
      render();
      showToast(`⭐ 目前星星：${state.stars} / 10`);
    };
    document.getElementById("dtAddYear").onclick = () => {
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
    bindStaticControls();
    render();
    startTicker();
  }

  init();
})();

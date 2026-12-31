/* 做完先玩 / DoFirst — 純網頁試玩引擎 v2.0（支援 5 大學科 × 8 學年 ＝ 800 題、100% 本地儲存） */
(() => {
  const STORAGE_KEY = "dofirst_local_state_v2";
  const DAILY_QUOTA_MAX = 3;
  const COOLDOWN_SECONDS = 30 * 60; // 30 minutes
  const BASIC_FLOOR_MIN = 10;
  const BASIC_PER_CORRECT = 5;
  const BONUS_PER_CORRECT = 10;
  const CORE_SUBJECTS = ["math", "chinese", "english", "science", "humanities"];
  const L23_SUBJECTS = ["geography", "flags", "capitals", "logic", "iq", "daily_life"];
  const ALL_SUBJECTS = [...CORE_SUBJECTS, ...L23_SUBJECTS];
  const SUBJECT_EMOJI = {
    math: "📐",
    chinese: "📖",
    english: "🔤",
    science: "🔬",
    humanities: "🌏",
    geography: "🗺️",
    flags: "🚩",
    capitals: "🏛️",
    logic: "🧩",
    iq: "🧠",
    daily_life: "🏠"
  };

  let DATA = null;
  let tickInterval = null;
  let toastTimer = null;
  let cachedVoices = [];

  let view = "home"; // home | quiz_basic | basic_summary | quiz_bonus | action_card | chest | play_timer | handback_proud
  let session = null;

  // ---------- Date Helpers ----------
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

  // ---------- Age -> Grade & Level Auto Progression ----------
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

  // ---------- Local Storage (Simulates future iOS SwiftData) ----------
  function defaultState() {
    return {
      lang: "zh-Hant",
      soundOn: true,
      voicePref: { "zh-Hant": "auto", en: "auto" },
      baseAge: 7, // Default 7 yrs -> P2 (Level 2)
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
    if (s.quotaDate !== t) {
      s.quotaDate = t;
      s.quotaLeft = DAILY_QUOTA_MAX;
    }
    if (s.delightDate !== t) {
      s.delightDate = t;
      s.delightCountToday = 0;
    }
    const w = weekKey();
    if (s.legendaryWeek !== w) {
      s.legendaryWeek = w;
      s.legendaryCountThisWeek = 0;
    }
    return s;
  }

  function saveState() {
    rollOverCalendars(state);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // ignore storage errors
    }
  }

  // ---------- Data Loader (Live HTTP fetch OR instant offline data_bundle.js) ----------
  async function loadAllData() {
    if (location.protocol !== "file:") {
      try {
        const [zh, en, bankIndex, act, rew, skin] = await Promise.all([
          fetch("../i18n/zh-Hant.json").then(r => r.json()),
          fetch("../i18n/en.json").then(r => r.json()),
          fetch("../data/questions/bank_index.json").then(r => r.json()),
          fetch("../data/questions/action_cards.json").then(r => r.json()),
          fetch("../data/questions/rewards_config.json").then(r => r.json()),
          fetch("../assets/skin_manifest.json").then(r => r.json())
        ]);
        const banks = {};
        await Promise.all(bankIndex.banks.map(async b => {
          const obj = await fetch(`../data/questions/${b.file}`).then(r => r.json());
          banks[`${b.subject}_${b.grade}`] = obj;
        }));
        return {
          i18n: { "zh-Hant": zh, en },
          bankIndex,
          banks,
          action_cards: act,
          rewards: rew,
          skinManifest: skin
        };
      } catch (e) {
        console.warn("Live fetch unavailable, falling back to bundled 800-question data.", e);
      }
    }
    return window.DOFIRST_BUNDLE;
  }

  // ---------- Smart Question Picker (Non-Repeating + Subject Balanced) ----------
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
      // Reset seen history for this pool so questions stay endless
      const poolIds = new Set(pool.map(q => q.id));
      state.seenQuestionIds = state.seenQuestionIds.filter(id => !poolIds.has(id));
      fresh = pool;
    }

    // Try to diversify subjects within one round when multiple subjects are enabled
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

  // ---------- i18n & Assets Helpers ----------
  function t(path, vars = {}) {
    const dict = DATA.i18n[state.lang] || DATA.i18n["zh-Hant"];
    let val = path.split(".").reduce((acc, k) => (acc ? acc[k] : undefined), dict);
    if (typeof val !== "string") return path;
    Object.keys(vars).forEach(k => {
      val = val.replaceAll(`{${k}}`, vars[k]);
    });
    return val;
  }

  function loc(obj) {
    if (!obj) return "";
    return obj[state.lang] || obj["zh-Hant"] || "";
  }

  function assetChar(name) {
    return `../assets/skins/teal_demon/character/${name}.svg`;
  }
  function assetChest(name) {
    return `../assets/skins/teal_demon/chest/${name}.svg`;
  }
  function assetVisual(relPath) {
    return `../assets/${relPath}`;
  }

  // ---------- Smart Web Speech API (Auto-Prioritizes Natural HK Cantonese & Neural Voices) ----------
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
      // Strongly prefer Hong Kong Cantonese (zh-HK / yue)
      if (lang === "zh-hk" || lang.startsWith("yue") || name.includes("cantonese") || name.includes("hong kong") || name.includes("粵") || name.includes("香港")) {
        score += 100;
      } else if (lang === "zh-tw" || lang.includes("hant")) {
        score += 30;
      } else if (lang.startsWith("zh")) {
        score += 10;
      } else {
        return -1;
      }
      // Huge bonus for Microsoft Edge Natural Cantonese & Apple Enhanced/Premium voices
      if (name.includes("hiumaan")) score += 85; // 曉曼 (warm friendly HK Cantonese)
      if (name.includes("hiugaai")) score += 80; // 曉佳 (bright HK Cantonese)
      if (name.includes("wanlung")) score += 70; // 雲龍 (natural HK male)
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
    const all = refreshVoices();
    return all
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

  function speak(text, overrideLang = null) {
    if (!state.soundOn || !("speechSynthesis" in window) || !text) return;
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      const locale = overrideLang ? (overrideLang.startsWith("en") ? "en" : "zh-Hant") : state.lang;
      const chosen = pickBestVoice(locale);
      if (chosen) {
        u.voice = chosen;
        u.lang = chosen.lang;
      } else {
        u.lang = overrideLang || DATA.i18n[state.lang]?.meta?.speechLang || "zh-HK";
      }
      // Keep Natural neural voices at crisp natural pitch; nudge legacy voices slightly warmer
      const isNeural = chosen && /natural|neural|online|premium|enhanced/i.test(chosen.name);
      u.rate = isNeural ? 0.98 : 0.94;
      u.pitch = isNeural ? 1.02 : 1.06;
      window.speechSynthesis.speak(u);
    } catch {
      // ignore
    }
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
    const colors = ["#2EC4B6", "#F5B700", "#FB7185", "#6366F1", "#10B981", "#F97316"];
    for (let i = 0; i < count; i++) {
      const piece = document.createElement("div");
      piece.className = "confetti-piece";
      piece.style.left = `${Math.random() * 100}%`;
      piece.style.top = `${-10 - Math.random() * 40}px`;
      piece.style.background = colors[i % colors.length];
      piece.style.animationDelay = `${Math.random() * 0.45}s`;
      layer.appendChild(piece);
    }
    setTimeout(() => (layer.innerHTML = ""), 2200);
  }

  // ---------- Status Checks ----------
  function isBedtimeActive() {
    if (!state.bedtimeEnabled) return false;
    if (state.bedtimeManualOverride !== null) return state.bedtimeManualOverride;
    return isRealBedtimeNow();
  }

  function getCooldownLeftSec() {
    return Math.max(0, Math.ceil((state.cooldownUntil - Date.now()) / 1000));
  }

  function fmtMMSS(totalSec) {
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }

  // ---------- Core Flows ----------
  function startBasicQuest() {
    rollOverCalendars(state);
    if (isBedtimeActive() || getCooldownLeftSec() > 0 || state.quotaLeft <= 0) return;
    const info = getAgeInfo(state);
    const basicQuestions = drawQuestions(info.grade, info.level, "basic", 4);
    const bonusQuestions = drawQuestions(info.grade, info.level, "bonus", 2);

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
    render();
    speak(loc(session.basicQuestions[0].speechText));
  }

  function abandonCurrentRound() {
    openConfirmModal(t("quiz.abandonBtn"), t("quiz.abandonConfirm"), () => {
      state.quotaLeft = Math.max(0, state.quotaLeft - 1);
      saveState();
      session = null;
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
    } else {
      session.correctStreak = 0;
      speak(t("quiz.wrongFeedback"));
    }
    render();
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
      session = {
        earnedMinutes: 0,
        chestOpened: false,
        chestResult: null,
        isPityRedeemOnly: true
      };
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

      if (state.legendaryCountThisWeek >= cfg.rules.legendaryWeeklyCap) {
        wDelight += wLegendary;
        wLegendary = 0;
        capShifted = true;
      }
      if (state.delightCountToday >= cfg.rules.delightDailyCap) {
        wCommon += wDelight;
        wDelight = 0;
      }

      const roll = Math.random() * 100;
      if (roll < wLegendary) tierKey = "legendary";
      else if (roll < wLegendary + wDelight) tierKey = "delight";
      else tierKey = "common";
    }

    const tierObj = cfg.tiers[tierKey];
    const reward = tierObj.rewards[Math.floor(Math.random() * tierObj.rewards.length)];

    if (tierKey === "legendary" && !pityTriggered) state.legendaryCountThisWeek++;
    if (tierKey === "delight") state.delightCountToday++;

    if (reward.effect === "add_minutes") {
      session.earnedMinutes += reward.value;
    } else if (reward.effect === "add_stars" || reward.effect === "cheer_and_star") {
      state.stars = Math.min(10, state.stars + reward.value);
    }

    state.rewardLog.unshift({
      date: todayKey(),
      tier: tierKey,
      title: reward.title
    });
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

  // ---------- Parental Gate & Parent Settings ----------
  function openParentalGate(onUnlocked) {
    const a = 4 + Math.floor(Math.random() * 6);
    const b = 3 + Math.floor(Math.random() * 7);
    const answer = a * b;
    const backdrop = document.getElementById("modalBackdrop");
    const card = document.getElementById("modalCard");
    card.innerHTML = `
      <h3>🛡️ ${t("parentGate.title")}</h3>
      <p style="margin:0 0 8px;font-size:13px;color:var(--muted)">${t("parentGate.desc")}</p>
      <div class="gate-math">${a} × ${b} = ?</div>
      <input type="number" inputmode="numeric" class="input-box" id="gateInput" placeholder="${t("parentGate.placeholder")}" />
      <div id="gateErr" style="color:#BE123C;font-size:12px;font-weight:700;min-height:18px;margin-bottom:8px;text-align:center"></div>
      <div style="display:grid;grid-template-columns:1fr 1.5fr;gap:8px">
        <button class="btn btn-soft" id="gateCancel">${t("parentGate.cancelBtn")}</button>
        <button class="btn btn-primary" id="gateOk">${t("parentGate.confirmBtn")}</button>
      </div>
    `;
    backdrop.classList.remove("hidden");
    const inp = document.getElementById("gateInput");
    setTimeout(() => inp.focus(), 60);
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

    const agesHtml = [3,4,5,6,7,8,9,10].map(age =>
      `<button class="age-btn ${state.baseAge === age ? "active" : ""}" data-age="${age}">${age}${state.lang === "zh-Hant" ? " 歲" : "y"} (${ageToGrade(age)})</button>`
    ).join("");

    const allowedSubjs = availableSubjectsForLevel(info.level);
    const subjectsHtml = allowedSubjs.map(subj => {
      const active = state.enabledSubjects.includes(subj);
      return `<button class="subj-chip ${active ? "active" : ""}" data-subj="${subj}">${SUBJECT_EMOJI[subj]} ${t(`subjects.${subj}`)}</button>`;
    }).join("");

    const logsHtml = state.rewardLog.length === 0
      ? `<div class="setting-hint">${t("parentSettings.rewardLogEmpty")}</div>`
      : state.rewardLog.slice(0, 5).map(item =>
          `<div class="reward-log-item"><span>${loc(item.title)}</span><span style="color:var(--muted)">${item.date}</span></div>`
        ).join("");

    const voiceCandidates = getCandidateVoices(state.lang);
    const curVoiceUri = state.voicePref?.[state.lang] || "auto";
    const voiceSelectHtml = voiceCandidates.length === 0
      ? `<div class="setting-hint">${t("parentSettings.voiceNone")}</div>`
      : `<select id="psVoiceSelect" style="width:100%;margin-top:8px;padding:9px 10px;border-radius:10px;border:1.5px solid #CBD5E1;font-size:13px;font-weight:700;background:#fff;color:#1E293B">
          <option value="auto" ${curVoiceUri === "auto" ? "selected" : ""}>${t("parentSettings.voiceAuto")}</option>
          ${voiceCandidates.map(c => {
            const star = c.score >= 150 ? "⭐ " : "";
            const label = `${star}${c.voice.name} (${c.voice.lang})`;
            const sel = curVoiceUri === c.voice.voiceURI ? "selected" : "";
            return `<option value="${c.voice.voiceURI.replace(/"/g, "&quot;")}" ${sel}>${label}</option>`;
          }).join("")}
        </select>`;

    card.innerHTML = `
      <h3>⚙️ ${t("parentSettings.title")}</h3>

      <div class="setting-group">
        <div style="font-size:14px;font-weight:800">🎂 ${t("parentSettings.ageSetting")}</div>
        <div class="age-grid">${agesHtml}</div>
        <div class="setting-hint" style="color:#0F766E;font-weight:700;margin-top:8px">
          ${t("parentSettings.ageStatusLabel", {
            baseAge: info.baseAge,
            years: info.elapsedYears,
            effectiveAge: info.effectiveAge,
            grade: info.grade,
            level: info.level
          })}
        </div>
        <div class="setting-hint">${t("parentSettings.ageAutoHint")}</div>
        <button class="btn btn-soft" id="psSimYear" style="margin-top:8px">⏩ ${t("parentSettings.simulateYearBtn")}</button>
      </div>

      <div class="setting-group">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
          <div style="font-size:14px;font-weight:800">📚 ${t("parentSettings.subjectSetting")}</div>
          <div style="display:flex;gap:6px">
            <button class="chip-btn" id="psSubjAll" style="padding:4px 10px;font-size:11px;color:#0F766E;border-color:#99F6E4;background:#F0FDFA">${t("parentSettings.subjectSelectAll")}</button>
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
    `;
    backdrop.classList.remove("hidden");

    card.querySelectorAll(".age-btn").forEach(btn => {
      btn.onclick = () => {
        const newAge = parseInt(btn.dataset.age, 10);
        state.baseAge = newAge;
        state.ageSetDate = todayKey();
        state.simulatedYearsElapsed = 0;
        saveState();
        showToast(t("parentSettings.ageResetToast", {
          age: newAge,
          grade: ageToGrade(newAge),
          level: ageToLevel(newAge)
        }));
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
        if (state.enabledSubjects.includes(s)) {
          state.enabledSubjects = state.enabledSubjects.filter(x => x !== s);
        } else {
          state.enabledSubjects.push(s);
        }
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
        if (!state.soundOn) {
          state.soundOn = true;
          saveState();
          renderTopBar();
        }
        speak(t("parentSettings.voiceSample"));
      };
    }

    document.getElementById("psSimYear").onclick = () => {
      state.simulatedYearsElapsed = (state.simulatedYearsElapsed || 0) + 1;
      saveState();
      const updated = getAgeInfo(state);
      showToast(t("parentSettings.ageStatusLabel", {
        baseAge: updated.baseAge,
        years: updated.elapsedYears,
        effectiveAge: updated.effectiveAge,
        grade: updated.grade,
        level: updated.level
      }));
      openParentSettingsModal();
      render();
    };

    document.getElementById("psToggleBedtime").onclick = () => {
      const next = !isBedtimeActive();
      state.bedtimeEnabled = true;
      state.bedtimeManualOverride = next;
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
      const validSelected = state.enabledSubjects.filter(s => allowedSubjs.includes(s));
      if (validSelected.length === 0) {
        showToast(t("parentSettings.subjectMinWarn"));
        return;
      }
      closeModal();
    };
  }

  function openConfirmModal(title, message, onConfirm) {
    const backdrop = document.getElementById("modalBackdrop");
    const card = document.getElementById("modalCard");
    card.innerHTML = `
      <h3>${title}</h3>
      <p style="font-size:14px;line-height:1.55;color:#475569;margin:0 0 14px">${message}</p>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
        <button class="btn btn-soft" id="cfCancel">${t("parentGate.cancelBtn")}</button>
        <button class="btn btn-danger-outline" id="cfOk" style="background:#FFF1F2;font-weight:800">${title}</button>
      </div>
    `;
    backdrop.classList.remove("hidden");
    document.getElementById("cfCancel").onclick = closeModal;
    document.getElementById("cfOk").onclick = () => { closeModal(); onConfirm(); };
  }

  function openPromptModal(promptText, speechText) {
    const backdrop = document.getElementById("modalBackdrop");
    const card = document.getElementById("modalCard");
    backdrop.classList.add("blur-bg");
    card.className = "modal-card hint-popup";
    card.innerHTML = `
      <h3 style="margin:0;color:#0F766E">${t("quiz.promptModalTitle")}</h3>
      <div class="hint-popup-text" style="font-size:16px;font-weight:700;color:#1E293B">${promptText}</div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
        <button class="btn btn-soft" id="btnSpeakPromptModal" style="font-size:13px">🔊 ${t("quiz.readAloud")}</button>
        <button class="btn btn-primary" id="btnClosePromptModal" style="font-size:14px">${t("quiz.hintCloseBtn")}</button>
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

  function openHintModal(explanationText) {
    const backdrop = document.getElementById("modalBackdrop");
    const card = document.getElementById("modalCard");
    backdrop.classList.add("blur-bg");
    card.className = "modal-card hint-popup";
    card.innerHTML = `
      <h3 style="margin:0;color:#B45309">${t("quiz.hintModalTitle")}</h3>
      <div class="hint-popup-text">${explanationText}</div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
        <button class="btn btn-soft" id="btnSpeakHint" style="font-size:13px">${t("quiz.hintReadBtn")}</button>
        <button class="btn btn-primary" id="btnCloseHint" style="font-size:14px">${t("quiz.hintCloseBtn")}</button>
      </div>
    `;
    backdrop.classList.remove("hidden");
    document.getElementById("btnSpeakHint").onclick = () => speak(explanationText);
    document.getElementById("btnCloseHint").onclick = closeModal;
    backdrop.onclick = e => { if (e.target === backdrop) closeModal(); };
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
    document.getElementById("btnSoundToggle").textContent = state.soundOn ? "🔊" : "🔇";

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

    if (view === "home") renderHome(screen, shell);
    else if (view === "quiz_basic") renderQuiz(screen, false);
    else if (view === "basic_summary") renderBasicSummary(screen);
    else if (view === "quiz_bonus") renderQuiz(screen, true);
    else if (view === "action_card") renderActionCard(screen);
    else if (view === "chest") renderChest(screen);
    else if (view === "play_timer") renderPlayTimer(screen, shell);
    else if (view === "handback_proud") renderHandBackProud(screen);
  }

  function renderHome(screen, shell) {
    const bedtime = isBedtimeActive();
    const cooldownSec = getCooldownLeftSec();
    const info = getAgeInfo(state);
    const canStart = !bedtime && cooldownSec === 0 && state.quotaLeft > 0;

    let charState = "idle";
    let greeting = t("home.greetingIdle");
    if (bedtime) {
      charState = "sleeping";
      greeting = t("home.greetingBedtime");
      shell.classList.add("mode-sleep");
    } else if (cooldownSec > 0) {
      charState = "sleeping";
      greeting = t("home.greetingCooldown");
      shell.classList.add("mode-sleep");
    } else if (state.quotaLeft <= 0) {
      charState = "proud";
      greeting = t("home.greetingNoQuota");
    }

    const quotaDots = [0,1,2].map(i => `<div class="q-dot ${i < state.quotaLeft ? "active" : ""}"></div>`).join("");
    const starPct = Math.min(100, (state.stars / 10) * 100);
    const allowedNow = availableSubjectsForLevel(info.level);
    const activeNow = state.enabledSubjects.filter(s => allowedNow.includes(s));
    const activeSubjIcons = activeNow.map(s => SUBJECT_EMOJI[s]).join(" ");

    let lockBlock = "";
    if (bedtime) {
      lockBlock = `
        <div class="lock-card">
          <div style="font-size:15px;font-weight:800;color:#4338CA">🌙 ${t("home.bedtimeNotice")}</div>
          <div style="font-size:12px;color:#64748B;margin-top:6px">${state.lang === "zh-Hant" ? "（可用下方 Demo 工具列即時切換開關測試）" : "(Toggle anytime via the Demo bar below)"}</div>
        </div>
      `;
    } else if (cooldownSec > 0) {
      lockBlock = `
        <div class="lock-card">
          <div style="font-size:13px;font-weight:700;color:#4338CA">💤 ${t("home.cooldownRemaining")}</div>
          <div class="lock-time" id="cooldownClock">${fmtMMSS(cooldownSec)}</div>
          <div style="font-size:12px;color:#64748B">${state.lang === "zh-Hant" ? "（按下方「跳過 30 分鐘冷卻」可即時測試下一輪）" : "(Use 'Skip 30m Cooldown' below to test right away)"}</div>
        </div>
      `;
    }

    const pityBtn = state.stars >= 10
      ? `<button class="btn btn-gold" id="btnRedeemStars">👑 ${t("home.redeemStarBtn")}</button>`
      : "";

    screen.innerHTML = `
      <div class="hero-box">
        <img class="mascot-img" src="${assetChar(charState)}" alt="mascot" />
        <div class="speech-bubble">${greeting}</div>
      </div>

      <div class="level-pill">
        <div>
          <strong>${info.grade} · ${t(`levels.${info.level}`)}</strong>
          <div style="font-size:11px;color:var(--muted);margin-top:2px">${activeSubjIcons} (${activeNow.length}/${allowedNow.length})</div>
        </div>
        <span class="age-tag">${info.effectiveAge}${state.lang === "zh-Hant" ? " 歲" : "y"}${info.elapsedYears > 0 ? ` (+${info.elapsedYears})` : ""}</span>
      </div>

      <div class="stats-row">
        <div class="stat-card">
          <div class="stat-label">⚡ ${t("home.quotaLabel")}</div>
          <div class="stat-value">${state.quotaLeft} / ${DAILY_QUOTA_MAX}</div>
          <div class="quota-dots">${quotaDots}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">⭐ ${t("home.starsLabel")}</div>
          <div class="stat-value">${state.stars} / 10</div>
          <div class="star-bar-track"><div class="star-bar-fill" style="width:${starPct}%"></div></div>
        </div>
      </div>

      ${lockBlock}
      ${pityBtn}

      <button class="btn btn-primary" id="btnStartTask" ${canStart ? "" : "disabled"}>
        🚀 ${t("home.startTaskBtn")}
      </button>
    `;

    const startBtn = document.getElementById("btnStartTask");
    if (startBtn && canStart) startBtn.onclick = startBasicQuest;
    const redeemBtn = document.getElementById("btnRedeemStars");
    if (redeemBtn) redeemBtn.onclick = () => prepareChest(true);
  }

  function renderQuiz(screen, isBonus) {
    const list = isBonus ? session.bonusQuestions : session.basicQuestions;
    const q = list[session.qIndex];
    const opts = loc(q.options);
    const header = isBonus
      ? t("quiz.bonusHeader", { current: session.qIndex + 1 })
      : t("quiz.basicHeader", { current: session.qIndex + 1, total: list.length });

    // 新版預覽：全 11 科統一套用 IQ 純語音出題＋超大精緻插畫卡片模式（唔顯示文字題目）
    function buildRichVisualCard(q) {
      if (q.visualAsset) {
        return `<img class="q-visual iq-hero" src="${assetVisual(q.visualAsset)}" alt="question illustration" />`;
      }
      const raw = (q.visualEmoji || SUBJECT_EMOJI[q.subject] || "✨").trim();
      const emojiRegex = /(?:[\u{1F1E6}-\u{1F1FF}]{2}|[0-9#*]\uFE0F?\u20E3|\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*)/gu;
      const foundEmojis = raw.match(emojiRegex) || [];
      const iconStr = foundEmojis.length > 0 ? foundEmojis.slice(0, 6).join(" ") : (SUBJECT_EMOJI[q.subject] || "✨");
      const cueClean = raw
        .replace(emojiRegex, " ")
        .replace(/[\uFE0F\u200D]/g, "")
        .replace(/[｜|]+/g, " · ")
        .replace(/^[\s·]+|[\s·]+$/g, "")
        .replace(/\s+/g, " ")
        .trim();
      const manyCls = foundEmojis.length >= 4 ? " many" : "";
      return `
        <div class="q-rich-card theme-${q.subject || "math"}">
          <div class="q-rich-icons${manyCls}">${iconStr}</div>
          ${cueClean ? `<div class="q-rich-cue">${cueClean}</div>` : ""}
        </div>
      `;
    }

    const visualBlock = buildRichVisualCard(q);

    // Auto-select compact 2-col or 3-col grid when option labels are short
    const maxOptLen = Math.max(...opts.map(o => String(o).length));
    let gridCls = "options-grid";
    if (opts.length === 3 && maxOptLen <= 6) gridCls += " compact-3col";
    else if (opts.length === 4 && maxOptLen <= 12) gridCls += " compact-2col";

    const optionsHtml = opts.map((label, idx) => {
      let cls = "opt-btn";
      if (session.answered) {
        if (idx === q.correctIndex) cls += " correct";
        else if (idx === session.selectedIdx) cls += " wrong";
      }
      return `<button class="${cls}" data-idx="${idx}" ${session.answered ? "disabled" : ""}>${label}</button>`;
    }).join("");

    let feedbackHtml = "";
    if (session.answered) {
      const ok = session.selectedIdx === q.correctIndex;
      const isLast = session.qIndex === list.length - 1;
      const nextLabel = (!isBonus && isLast) ? t("quiz.finishBasicBtn") : t("quiz.nextBtn");
      if (ok) {
        feedbackHtml = `<button class="btn btn-primary" id="btnNextQ">${nextLabel} →</button>`;
      } else {
        feedbackHtml = `
          <div class="post-answer-row">
            <button class="btn btn-hint" id="btnShowHint">${t("quiz.hintBtn")}</button>
            <button class="btn btn-primary" id="btnNextQ">${nextLabel} →</button>
          </div>
        `;
      }
    }

    const shortSubjName = t(`subjects.${q.subject}`).replace(/[（(]L2[–-]3[）)]/g, "").trim();

    screen.innerHTML = `
      <div class="quiz-top">
        <span class="progress-pill ${isBonus ? "bonus" : ""}">${header}</span>
        <span class="earned-pill">⏱️ ${t("quiz.earnedMinutes", { minutes: session.earnedMinutes })}</span>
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

      ${feedbackHtml}

      <div style="display:flex;justify-content:space-between;align-items:center;margin-top:auto;padding-top:4px">
        <span style="font-size:11px;color:var(--muted)">${isBonus ? "" : t("quiz.floorHint")}</span>
        ${!isBonus ? `<button class="chip-btn" id="btnAbandon" style="color:#BE123C;border-color:#FDA4AF">${t("quiz.abandonBtn")}</button>` : ""}
      </div>
    `;

    const replayIQBtn = document.getElementById("btnReplayIQ");
    if (replayIQBtn) replayIQBtn.onclick = () => {
      if (!state.soundOn) { state.soundOn = true; saveState(); renderTopBar(); }
      speak(loc(q.speechText));
    };
    const showPromptBtn = document.getElementById("btnShowPrompt");
    if (showPromptBtn) showPromptBtn.onclick = () => openPromptModal(loc(q.prompt), loc(q.speechText));
    const hintBtn = document.getElementById("btnShowHint");
    if (hintBtn) hintBtn.onclick = () => openHintModal(loc(q.explanation));
    screen.querySelectorAll(".opt-btn").forEach(b => {
      b.onclick = () => answerQuestion(parseInt(b.dataset.idx, 10), isBonus);
    });
    const nextBtn = document.getElementById("btnNextQ");
    if (nextBtn) nextBtn.onclick = () => nextQuestion(isBonus);
    const abandonBtn = document.getElementById("btnAbandon");
    if (abandonBtn) abandonBtn.onclick = abandonCurrentRound;
  }

  function renderBasicSummary(screen) {
    const floorNotice = session.basicCorrect === 0
      ? `<div style="background:#FFFBEB;color:#B45309;padding:8px 12px;border-radius:12px;font-size:13px;font-weight:700;margin-top:8px">💛 ${t("basicSummary.floorApplied")}</div>`
      : "";

    screen.innerHTML = `
      <div class="hero-box">
        <img class="mascot-img" src="${assetChar("happy")}" alt="happy" />
        <h2 style="margin:4px 0 6px;font-size:22px">${t("basicSummary.title")}</h2>
        <div style="font-size:15px;font-weight:700;color:var(--teal-dark)">${t("basicSummary.scoreText", { correct: session.basicCorrect })}</div>
        ${floorNotice}
      </div>

      <div class="stat-card" style="text-align:center;border:2px solid #99F6E4;background:#F0FDFA">
        <div style="font-size:13px;color:#0F766E;font-weight:700">${t("basicSummary.totalMinutes", { minutes: session.earnedMinutes })}</div>
        <div style="font-size:40px;font-weight:900;color:#0F766E;margin-top:2px">${session.earnedMinutes} min</div>
      </div>

      <button class="btn btn-gold" id="btnGoBonus">🎁 ${t("basicSummary.tryBonusBtn")}</button>
      <div style="font-size:12px;color:var(--muted);text-align:center;margin-top:-6px">${t("basicSummary.bonusDesc")}</div>

      <button class="btn btn-primary" id="btnPlayNow">🎮 ${t("basicSummary.startPlayBtn", { minutes: session.earnedMinutes })}</button>
    `;

    document.getElementById("btnGoBonus").onclick = startBonusChallenge;
    document.getElementById("btnPlayNow").onclick = startPlayTimer;
  }

  function renderActionCard(screen) {
    const card = session.actionCard;
    const cat = DATA.action_cards.categories[card.category];

    screen.innerHTML = `
      <div class="quiz-top">
        <span class="progress-pill bonus">${t("actionCard.badge")}</span>
        <span class="earned-pill">⏱️ ${session.earnedMinutes} min</span>
      </div>

      <div class="action-card-box">
        ${card.weekendOnly ? `<div class="weekend-tag">🎉 ${t("actionCard.weekendBadge")}</div>` : ""}
        <div class="action-emoji">${cat.emoji}</div>
        <div style="font-size:12px;font-weight:700;color:#B45309;margin-bottom:4px">${loc(cat)}</div>
        <div class="action-title">${loc(card.title)}</div>
        <div class="action-desc">${loc(card.instruction)}</div>
        <button class="speak-btn" id="btnSpeakAct">🔊 ${t("quiz.readAloud")}</button>
      </div>

      <div style="background:#F0F9FF;border:1.5px solid #BAE6FD;border-radius:16px;padding:12px;text-align:center">
        <div style="font-size:13px;font-weight:700;color:#0369A1;margin-bottom:10px">👨‍👩‍👧 ${t("actionCard.parentPrompt")}</div>
        <button class="btn btn-green" id="btnParentConfirmAct">✅ ${t("actionCard.parentConfirmBtn")}</button>
      </div>

      <button class="btn btn-soft" id="btnSkipAct">${t("actionCard.skipToPlayBtn")}</button>
    `;

    document.getElementById("btnSpeakAct").onclick = () => speak(loc(card.speechText));
    document.getElementById("btnParentConfirmAct").onclick = () => {
      openParentalGate(() => prepareChest(false));
    };
    document.getElementById("btnSkipAct").onclick = startPlayTimer;
  }

  function renderChest(screen) {
    if (!session.chestOpened) {
      screen.innerHTML = `
        <div class="chest-stage">
          ${session.isPityRedeemOnly ? `<div class="warn-banner" style="margin-bottom:12px">${t("chest.pityBanner")}</div>` : ""}
          <h2 style="margin:6px 0">${t("chest.readyTitle")}</h2>
          <p style="font-size:14px;color:var(--muted);margin:0 0 14px">${t("chest.readyHint")}</p>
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
        if (session.isPityRedeemOnly) {
          session = null;
          view = "home";
          render();
        } else {
          startPlayTimer();
        }
      };
    }
  }

  function renderPlayTimer(screen, shell) {
    const isWarn = session.playRemainingSec <= 300 && session.playRemainingSec > 0;
    const isOver = session.playRemainingSec <= 0;
    if (isWarn) shell.classList.add("mode-warn");

    const charImg = isOver ? assetChar("sleeping") : (isWarn ? assetChar("gentle_warn") : assetChar("happy"));

    if (isOver) {
      screen.innerHTML = `
        <div class="hero-box">
          <img class="mascot-img" src="${charImg}" alt="time up" />
          <h2 style="margin:6px 0">${t("playTimer.timeUpTitle")}</h2>
          <p style="font-size:14px;color:var(--muted);line-height:1.55">${t("playTimer.timeUpDesc")}</p>
        </div>
        <button class="btn btn-primary" id="btnFinishPlay">🌙 ${t("playTimer.backHomeBtn")}</button>
      `;
      document.getElementById("btnFinishPlay").onclick = finishPlayAndStartCooldown;
      return;
    }

    screen.innerHTML = `
      <div class="hero-box" style="padding-bottom:0">
        <img class="mascot-img sm" src="${charImg}" alt="playing" />
      </div>

      <div class="timer-ring ${isWarn ? "warn" : ""}">
        <div style="font-size:13px;font-weight:700;color:var(--muted)">🎮 ${t("playTimer.remainingLabel")}</div>
        <div class="timer-digits" id="playClock">${fmtMMSS(session.playRemainingSec)}</div>
      </div>

      ${isWarn ? `<div class="warn-banner">⏳ ${t("playTimer.gentleWarnBanner")}</div>` : ""}

      <button class="btn ${isWarn ? "btn-gold" : "btn-green"}" id="btnReadyStop">
        🌟 ${t("playTimer.readyToStopBtn")}
      </button>
    `;

    document.getElementById("btnReadyStop").onclick = triggerHandBackEarly;
  }

  function renderHandBackProud(screen) {
    screen.innerHTML = `
      <div class="hero-box" style="margin-top:16px">
        <img class="mascot-img" src="${assetChar("proud")}" alt="proud" />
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

  // ---------- 1-Second Heartbeat ----------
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

  // ---------- Wire Global & Demo Controls ----------
  function bindStaticControls() {
    document.getElementById("btnLangToggle").onclick = () => {
      state.lang = state.lang === "zh-Hant" ? "en" : "zh-Hant";
      saveState();
      render();
    };
    document.getElementById("btnSoundToggle").onclick = () => {
      state.soundOn = !state.soundOn;
      saveState();
      renderTopBar();
      showToast(state.soundOn ? "🔊 語音朗讀已開啟" : "🔇 語音朗讀已靜音");
    };
    document.getElementById("btnParentZone").onclick = () => {
      openParentalGate(openParentSettingsModal);
    };

    document.getElementById("demoBarToggle").onclick = () => {
      const body = document.getElementById("demoBarBody");
      body.classList.toggle("collapsed");
      document.getElementById("demoChevron").textContent = body.classList.contains("collapsed") ? "▸" : "▾";
    };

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
      showToast(isBedtimeActive() ? "🌙 睡前宵禁：已開啟" : "☀️ 睡前宵禁：已解除");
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
      showToast(t("parentSettings.ageStatusLabel", {
        baseAge: info.baseAge,
        years: info.elapsedYears,
        effectiveAge: info.effectiveAge,
        grade: info.grade,
        level: info.level
      }));
    };
  }

  async function init() {
    DATA = await loadAllData();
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

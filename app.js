// ==================== 1. EMBEDDED MASSIVE DICTIONARY & STUDY DATA ====================
    // Loaded from dictionary.js (COMPRESSED_DICT & BUILTIN_STUDY_VOCAB)

    const CATEGORY_LABELS = {
      nature: "🌿 Природа",
      travel: "✈️ Путешествия",
      tech: "💻 Технологии",
      food: "🍎 Еда",
      life: "🏠 Жизнь",
      verbs: "⚡ Действия",
      traits: "✨ Качества",
      custom: "⭐ Мои слова"
    };

    // Decompress 61,900+ words into a Set & Letter Index in ~15ms
    const ALPH = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
    const BASE_DICT_SET = new Set();
    const WORDS_BY_LETTER = {};
    for (let i = 97; i <= 122; i++) WORDS_BY_LETTER[String.fromCharCode(i)] = [];

    (function decompressDict() {
      const tokens = COMPRESSED_DICT.split(" ");
      let prev = "";
      for (let i = 0; i < tokens.length; i++) {
        const t = tokens[i];
        if (!t) continue;
        const prefixLen = ALPH.indexOf(t[0]);
        const word = prev.slice(0, prefixLen) + t.slice(1);
        BASE_DICT_SET.add(word);
        const first = word[0];
        if (WORDS_BY_LETTER[first]) WORDS_BY_LETTER[first].push(word);
        prev = word;
      }
    })();

    // Fast lookup map for EN -> RU translations
    const TRANSLATION_MAP = new Map();
    BUILTIN_STUDY_VOCAB.forEach(([en, ru, cat, ex]) => {
      TRANSLATION_MAP.set(en.toLowerCase(), { en: en.toLowerCase(), ru, cat, ex });
    });

    // ==================== 2. PERSISTENT STATE (localStorage safe) ====================
    const STORAGE_KEYS = {
      customWords: "lexichain_custom_words_v1",
      learned: "lexichain_learned_v1",
      stats: "lexichain_stats_v1",
      prefs: "lexichain_prefs_v1"
    };

    function safeReadJSON(key, fallback) {
      try {
        const raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : fallback;
      } catch (e) {
        return fallback;
      }
    }
    function safeWriteJSON(key, val) {
      try {
        localStorage.setItem(key, JSON.stringify(val));
      } catch (e) {}
    }

    let customWords = safeReadJSON(STORAGE_KEYS.customWords, []);
    let learnedWords = new Set(safeReadJSON(STORAGE_KEYS.learned, []));
    let savedStats = safeReadJSON(STORAGE_KEYS.stats, { bestScore: 0, bestStreak: 0 });
    let prefs = safeReadJSON(STORAGE_KEYS.prefs, { sound: true, autoSpeak: false, theme: "dark" });

    // Build Set for custom words
    const CUSTOM_DICT_SET = new Set();
    function syncCustomIndex() {
      CUSTOM_DICT_SET.clear();
      customWords.forEach(item => {
        const w = item.en.toLowerCase();
        CUSTOM_DICT_SET.add(w);
        if (item.ru) {
          TRANSLATION_MAP.set(w, { en: w, ru: item.ru, cat: "custom", ex: "Добавлено вами в базу LEXICHAIN." });
        }
      });
    }
    syncCustomIndex();

    // ==================== 3. AUDIO SYNTH & TTS ====================
    let audioCtx = null;
    function playTone(type) {
      if (!prefs.sound) return;
      try {
        if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        if (audioCtx.state === "suspended") audioCtx.resume();
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        const now = audioCtx.currentTime;
        if (type === "success") {
          osc.type = "sine";
          osc.frequency.setValueAtTime(520, now);
          osc.frequency.exponentialRampToValueAtTime(780, now + 0.12);
          gain.gain.setValueAtTime(0.11, now);
          gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
          osc.start(now);
          osc.stop(now + 0.19);
        } else if (type === "bot") {
          osc.type = "triangle";
          osc.frequency.setValueAtTime(380, now);
          osc.frequency.exponentialRampToValueAtTime(480, now + 0.1);
          gain.gain.setValueAtTime(0.08, now);
          gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
          osc.start(now);
          osc.stop(now + 0.15);
        } else if (type === "error") {
          osc.type = "sawtooth";
          osc.frequency.setValueAtTime(210, now);
          osc.frequency.linearRampToValueAtTime(140, now + 0.18);
          gain.gain.setValueAtTime(0.08, now);
          gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
          osc.start(now);
          osc.stop(now + 0.21);
        } else if (type === "add") {
          osc.type = "sine";
          osc.frequency.setValueAtTime(440, now);
          osc.frequency.setValueAtTime(660, now + 0.08);
          osc.frequency.setValueAtTime(880, now + 0.16);
          gain.gain.setValueAtTime(0.1, now);
          gain.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
          osc.start(now);
          osc.stop(now + 0.34);
        }
      } catch (e) {}
    }

    let currentAudioEl = null;
    let cachedVoices = [];
    const dictAudioCache = new Map();

    function loadSpeechVoices() {
      try {
        if ("speechSynthesis" in window) {
          cachedVoices = window.speechSynthesis.getVoices() || [];
        }
      } catch (e) {}
    }
    if ("speechSynthesis" in window) {
      loadSpeechVoices();
      window.speechSynthesis.onvoiceschanged = loadSpeechVoices;
    }

    function speakViaWebSpeech(cleanWord) {
      return new Promise((resolve) => {
        try {
          if (!("speechSynthesis" in window)) return resolve(false);
          loadSpeechVoices();
          const synth = window.speechSynthesis;
          const runSpeak = () => {
            const utter = new SpeechSynthesisUtterance(cleanWord);
            utter.lang = "en-US";
            utter.rate = 0.92;
            utter.volume = 1;
            const enVoice =
              cachedVoices.find(v => /^en[-_]US/i.test(v.lang)) ||
              cachedVoices.find(v => /^en[-_]GB/i.test(v.lang)) ||
              cachedVoices.find(v => /^en/i.test(v.lang));
            if (enVoice) utter.voice = enVoice;
            let settled = false;
            const finish = (ok) => {
              if (!settled) { settled = true; resolve(ok); }
            };
            utter.onstart = () => finish(true);
            utter.onend = () => finish(true);
            utter.onerror = () => finish(false);
            synth.speak(utter);
            setTimeout(() => finish(synth.speaking || synth.pending), 900);
          };
          if (synth.speaking || synth.pending) {
            synth.cancel();
            setTimeout(runSpeak, 50);
          } else {
            runSpeak();
          }
        } catch (e) {
          resolve(false);
        }
      });
    }

    function playAudioUrl(url) {
      return new Promise((resolve) => {
        try {
          if (currentAudioEl) {
            currentAudioEl.pause();
            currentAudioEl.src = "";
          }
          const audio = new Audio();
          audio.preload = "auto";
          currentAudioEl = audio;
          let settled = false;
          const finish = (ok) => {
            if (!settled) { settled = true; resolve(ok); }
          };
          const timer = setTimeout(() => finish(false), 3500);
          audio.onplaying = () => { clearTimeout(timer); finish(true); };
          audio.onerror = () => { clearTimeout(timer); finish(false); };
          audio.src = url;
          const p = audio.play();
          if (p && typeof p.then === "function") {
            p.then(() => { clearTimeout(timer); finish(true); }).catch(() => { clearTimeout(timer); finish(false); });
          }
        } catch (e) {
          resolve(false);
        }
      });
    }

    async function fetchDictionaryAudioUrl(cleanWord) {
      if (dictAudioCache.has(cleanWord)) return dictAudioCache.get(cleanWord);
      try {
        const resp = await fetch("https://api.dictionaryapi.dev/api/v2/entries/en/" + encodeURIComponent(cleanWord));
        if (!resp.ok) { dictAudioCache.set(cleanWord, null); return null; }
        const data = await resp.json();
        if (Array.isArray(data)) {
          for (const entry of data) {
            if (Array.isArray(entry.phonetics)) {
              const found = entry.phonetics.find(p => p.audio && p.audio.startsWith("http"));
              if (found) {
                dictAudioCache.set(cleanWord, found.audio);
                return found.audio;
              }
            }
          }
        }
      } catch (e) {}
      dictAudioCache.set(cleanWord, null);
      return null;
    }

    async function speakWord(word, triggerBtn = null) {
      const clean = String(word || "").trim().toLowerCase();
      if (!clean) return;

      if (triggerBtn) {
        triggerBtn.classList.add("ring-2", "ring-cyan-400", "scale-105");
        setTimeout(() => triggerBtn.classList.remove("ring-2", "ring-cyan-400", "scale-105"), 700);
      }

      // Tier 1: Direct native US English MP3 audio
      const directUrl = "https://dict.youdao.com/dictvoice?audio=" + encodeURIComponent(clean) + "&type=2";
      const okDirect = await playAudioUrl(directUrl);
      if (okDirect) return;

      // Tier 2: Free Dictionary API real studio MP3 fallback
      const apiUrl = await fetchDictionaryAudioUrl(clean);
      if (apiUrl) {
        const okApi = await playAudioUrl(apiUrl);
        if (okApi) return;
      }

      // Tier 3: Browser Web Speech API (offline fallback)
      const okSpeech = await speakViaWebSpeech(clean);
      if (!okSpeech) {
        showToast("Озвучка недоступна без интернета или голосов TTS в браузере.", "warn");
      }
    }

    function showToast(msg, tone = "info") {
      const container = document.getElementById("toastContainer");
      const el = document.createElement("div");
      const colors = {
        info: "border-indigo-500/40 bg-slate-900/95 text-slate-100",
        success: "border-emerald-500/45 bg-emerald-950/95 text-emerald-200",
        error: "border-rose-500/45 bg-rose-950/95 text-rose-200",
        warn: "border-amber-500/45 bg-amber-950/95 text-amber-200"
      };
      el.className = `pointer-events-auto px-4 py-2.5 rounded-xl border text-xs font-semibold shadow-xl animate-pop ${colors[tone] || colors.info}`;
      el.textContent = msg;
      container.appendChild(el);
      setTimeout(() => {
        el.style.opacity = "0";
        el.style.transition = "opacity 0.25s ease";
        setTimeout(() => el.remove(), 260);
      }, 2800);
    }

    // ==================== 4. SMART ENGLISH DICTIONARY VALIDATION ====================
    function isKnownWord(rawWord) {
      const w = rawWord.toLowerCase().trim();
      if (BASE_DICT_SET.has(w) || CUSTOM_DICT_SET.has(w)) return true;
      // Check standard English morphological inflections (plurals, -ed, -ing, -er, -est, -ly)
      if (w.length >= 4) {
        if (w.endsWith("s") && BASE_DICT_SET.has(w.slice(0, -1))) return true;
        if (w.endsWith("es") && BASE_DICT_SET.has(w.slice(0, -2))) return true;
        if (w.endsWith("ies") && BASE_DICT_SET.has(w.slice(0, -3) + "y")) return true;
        if (w.endsWith("ed") && (BASE_DICT_SET.has(w.slice(0, -2)) || BASE_DICT_SET.has(w.slice(0, -1)))) return true;
        if (w.endsWith("ied") && BASE_DICT_SET.has(w.slice(0, -3) + "y")) return true;
        if (w.endsWith("ing") && (BASE_DICT_SET.has(w.slice(0, -3)) || BASE_DICT_SET.has(w.slice(0, -3) + "e"))) return true;
        if (w.endsWith("ing") && w.length >= 6 && w[w.length - 4] === w[w.length - 5] && BASE_DICT_SET.has(w.slice(0, -4))) return true;
        if (w.endsWith("er") && (BASE_DICT_SET.has(w.slice(0, -2)) || BASE_DICT_SET.has(w.slice(0, -1)))) return true;
        if (w.endsWith("est") && (BASE_DICT_SET.has(w.slice(0, -3)) || BASE_DICT_SET.has(w.slice(0, -2)))) return true;
        if (w.endsWith("ly") && BASE_DICT_SET.has(w.slice(0, -2))) return true;
      }
      return false;
    }

    // ==================== 5. GAME ENGINE ====================
    const game = {
      mode: "bot-easy", // bot-easy | bot-medium | bot-hard | blitz | pvp
      chain: [],        // { word, owner: 'player'|'bot'|'p2', points, time }
      usedSet: new Set(),
      requiredLetter: null,
      turn: "player",   // 'player' | 'p2' | 'bot'
      score: 0,
      streak: 0,
      hintsLeft: 3,
      isOver: false,
      blitzSeconds: 15,
      blitzInterval: null,
      pendingUnknownWord: null
    };

    function clearBlitzTimer() {
      if (game.blitzInterval) {
        clearInterval(game.blitzInterval);
        game.blitzInterval = null;
      }
    }

    function startBlitzTimer() {
      clearBlitzTimer();
      if (game.mode !== "blitz" || game.isOver) return;
      game.blitzSeconds = 15;
      updateBlitzUI();
      game.blitzInterval = setInterval(() => {
        game.blitzSeconds--;
        updateBlitzUI();
        if (game.blitzSeconds <= 0) {
          clearBlitzTimer();
          endGame("Время вышло!", `Вы собрали цепочку из ${game.chain.length} слов и набрали ${game.score} очков.`);
        }
      }, 1000);
    }

    function updateBlitzUI() {
      const wrap = document.getElementById("blitzTimerWrap");
      const track = document.getElementById("blitzBarTrack");
      if (game.mode === "blitz") {
        wrap.classList.remove("hidden");
        wrap.classList.add("flex");
        track.classList.remove("hidden");
        document.getElementById("blitzTimeText").textContent = `${Math.max(0, game.blitzSeconds)}s`;
        const pct = Math.max(0, Math.min(100, (game.blitzSeconds / 15) * 100));
        document.getElementById("blitzBarFill").style.width = `${pct}%`;
      } else {
        wrap.classList.add("hidden");
        wrap.classList.remove("flex");
        track.classList.add("hidden");
      }
    }

    function endGame(title, desc) {
      game.isOver = true;
      clearBlitzTimer();
      playTone("error");
      document.getElementById("gameOverTitle").textContent = title;
      document.getElementById("gameOverDesc").textContent = desc;
      document.getElementById("gameOverBanner").classList.remove("hidden");
      document.getElementById("wordInput").disabled = true;
      document.getElementById("btnSubmitWord").disabled = true;
    }

    function resetGame(newMode = game.mode) {
      clearBlitzTimer();
      game.mode = newMode;
      game.chain = [];
      game.usedSet.clear();
      game.requiredLetter = null;
      game.turn = "player";
      game.score = 0;
      game.streak = 0;
      game.hintsLeft = 3;
      game.isOver = false;
      game.pendingUnknownWord = null;

      document.getElementById("gameOverBanner").classList.add("hidden");
      document.getElementById("feedbackBox").classList.add("hidden");
      const inp = document.getElementById("wordInput");
      inp.disabled = false;
      inp.value = "";
      document.getElementById("btnSubmitWord").disabled = false;

      // Update mode buttons UI
      document.querySelectorAll(".mode-btn").forEach(btn => {
        const active = btn.dataset.mode === game.mode;
        btn.className = active
          ? "mode-btn px-3 py-1.5 rounded-lg text-xs font-semibold transition border bg-indigo-500/20 text-indigo-400 border-indigo-400/40"
          : "mode-btn px-3 py-1.5 rounded-lg text-xs font-semibold transition border border-transparent text-slate-400 hover:bg-slate-500/10";
      });

      updateBlitzUI();
      renderGameUI();
      inp.focus();
    }

    function pickBotWord(letter) {
      const studyCandidates = BUILTIN_STUDY_VOCAB
        .map(v => v[0].toLowerCase())
        .filter(w => w[0] === letter && !game.usedSet.has(w));
      const customCandidates = customWords
        .map(c => c.en.toLowerCase())
        .filter(w => w[0] === letter && !game.usedSet.has(w));
      const allLetterWords = (WORDS_BY_LETTER[letter] || []).filter(w => !game.usedSet.has(w));

      if (game.mode === "bot-easy") {
        const pool = [...studyCandidates, ...customCandidates];
        if (pool.length > 0) return pool[Math.floor(Math.random() * pool.length)];
        const shortPool = allLetterWords.filter(w => w.length >= 3 && w.length <= 6);
        if (shortPool.length > 0) return shortPool[Math.floor(Math.random() * shortPool.length)];
      } else if (game.mode === "bot-medium" || game.mode === "blitz") {
        if (studyCandidates.length > 0 && Math.random() < 0.45) {
          return studyCandidates[Math.floor(Math.random() * studyCandidates.length)];
        }
        const medPool = allLetterWords.filter(w => w.length >= 4 && w.length <= 9);
        if (medPool.length > 0) return medPool[Math.floor(Math.random() * medPool.length)];
      } else if (game.mode === "bot-hard") {
        const trickyEnds = new Set(["x", "y", "k", "z", "v", "w", "q", "e", "t"]);
        const hardPool = allLetterWords.filter(w => w.length >= 6 && trickyEnds.has(w[w.length - 1]));
        if (hardPool.length > 0) return hardPool[Math.floor(Math.random() * hardPool.length)];
        const longPool = allLetterWords.filter(w => w.length >= 7);
        if (longPool.length > 0) return longPool[Math.floor(Math.random() * longPool.length)];
      }

      if (allLetterWords.length > 0) return allLetterWords[Math.floor(Math.random() * allLetterWords.length)];
      return null;
    }

    function commitWord(word, owner) {
      const clean = word.toLowerCase().trim();
      const pts = owner === "bot" ? 0 : (10 + Math.max(0, clean.length - 3) * 3 + (game.streak >= 5 ? 5 : 0));
      game.usedSet.add(clean);
      game.chain.push({ word: clean, owner, points: pts });
      game.requiredLetter = clean[clean.length - 1];

      if (owner !== "bot") {
        game.score += pts;
        game.streak += 1;
        if (game.score > savedStats.bestScore) savedStats.bestScore = game.score;
        if (game.streak > savedStats.bestStreak) savedStats.bestStreak = game.streak;
        safeWriteJSON(STORAGE_KEYS.stats, savedStats);
        playTone("success");
        if (game.streak > 0 && game.streak % 10 === 0 && typeof confetti === "function") {
          confetti({ particleCount: 55, spread: 60, origin: { y: 0.7 } });
          showToast(`🔥 Невероятная серия: ${game.streak} слов подряд!`, "success");
        }
      } else {
        playTone("bot");
        if (prefs.autoSpeak) speakWord(clean);
      }

      hideFeedback();

      if (game.mode === "pvp") {
        game.turn = owner === "player" ? "p2" : "player";
        renderGameUI();
      } else if (owner === "player") {
        game.turn = "bot";
        clearBlitzTimer();
        renderGameUI();
        // Bot responds after short natural delay
        setTimeout(() => {
          if (game.isOver) return;
          const botWord = pickBotWord(game.requiredLetter);
          if (!botWord) {
            if (typeof confetti === "function") confetti({ particleCount: 90, spread: 75 });
            endGame("Вы победили бота! 🏆", `У бота закончились слова на букву «${game.requiredLetter.toUpperCase()}»! Ваш счёт: ${game.score}.`);
            return;
          }
          commitWord(botWord, "bot");
          game.turn = "player";
          renderGameUI();
          if (game.mode === "blitz") startBlitzTimer();
          document.getElementById("wordInput").focus();
        }, 420);
      }
    }

    function showFeedback(html, variant = "error") {
      const box = document.getElementById("feedbackBox");
      const styles = {
        error: "bg-rose-500/12 border border-rose-500/35 text-rose-300",
        unknown: "bg-amber-500/12 border border-amber-500/40 text-amber-200",
        hint: "bg-cyan-500/12 border border-cyan-500/35 text-cyan-200"
      };
      box.className = `mt-3 rounded-xl p-3 text-xs sm:text-sm animate-pop ${styles[variant] || styles.error}`;
      box.innerHTML = html;
      box.classList.remove("hidden");
    }

    function hideFeedback() {
      document.getElementById("feedbackBox").classList.add("hidden");
    }

    function handleWordSubmit(e) {
      e.preventDefault();
      if (game.isOver || game.turn === "bot") return;

      const inp = document.getElementById("wordInput");
      const raw = inp.value.trim().toLowerCase();

      if (!raw) return;

      // 1. Only English letters
      if (!/^[a-z]+$/.test(raw)) {
        playTone("error");
        inp.classList.add("animate-shake");
        setTimeout(() => inp.classList.remove("animate-shake"), 350);
        showFeedback("Используйте только английские буквы <strong>A–Z</strong> без пробелов, цифр и кириллицы.", "error");
        return;
      }

      // 2. Minimum length
      if (raw.length < 2) {
        playTone("error");
        showFeedback("Слово должно состоять минимум из <strong>2 букв</strong>.", "error");
        return;
      }

      // 3. Starting letter rule
      if (game.requiredLetter && raw[0] !== game.requiredLetter) {
        playTone("error");
        inp.classList.add("animate-shake");
        setTimeout(() => inp.classList.remove("animate-shake"), 350);
        showFeedback(`Слово должно начинаться на букву <strong class="font-mono text-base uppercase text-amber-300">${game.requiredLetter.toUpperCase()}</strong>! Вы ввели на «${raw[0].toUpperCase()}».`, "error");
        return;
      }

      // 4. No duplicates rule
      if (game.usedSet.has(raw)) {
        playTone("error");
        inp.classList.add("animate-shake");
        setTimeout(() => inp.classList.remove("animate-shake"), 350);
        showFeedback(`Слово <strong class="font-mono uppercase">${raw}</strong> уже было использовано в этой игре! Одно слово нельзя писать дважды.`, "error");
        return;
      }

      // 5. Dictionary check (with Add to Database option if unknown!)
      if (!isKnownWord(raw)) {
        playTone("error");
        game.pendingUnknownWord = raw;
        showFeedback(`
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div>
              <div class="font-bold">Слово <span class="font-mono uppercase text-amber-300">«${raw}»</span> не найдено в базе программы.</div>
              <div class="text-[11px] opacity-85 mt-0.5">Если это настоящее английское слово, вы можете добавить его в базу данных сайта!</div>
            </div>
            <button type="button" id="btnOpenAddModalInline" class="shrink-0 px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold shadow transition">
              + Добавить в базу
            </button>
          </div>
        `, "unknown");
        const inlineBtn = document.getElementById("btnOpenAddModalInline");
        if (inlineBtn) {
          inlineBtn.addEventListener("click", () => openAddWordModal(raw));
        }
        return;
      }

      // Valid word!
      inp.value = "";
      updateInputMatchIndicator();
      const owner = game.mode === "pvp" ? game.turn : "player";
      commitWord(raw, owner);
    }

    function openAddWordModal(word) {
      game.pendingUnknownWord = word;
      document.getElementById("modalWordEn").value = word;
      document.getElementById("modalWordRu").value = "";
      const modal = document.getElementById("addWordModal");
      modal.classList.remove("hidden");
      modal.classList.add("flex");
      document.getElementById("modalWordRu").focus();
    }

    function closeAddWordModal() {
      const modal = document.getElementById("addWordModal");
      modal.classList.add("hidden");
      modal.classList.remove("flex");
    }

    function addWordToCustomDB(enRaw, ruRaw) {
      const en = enRaw.trim().toLowerCase();
      const ru = ruRaw.trim();
      if (!/^[a-z]{2,24}$/.test(en)) return { ok: false, reason: "Только английские буквы (2–24 символа)." };
      const existingIdx = customWords.findIndex(c => c.en === en);
      if (existingIdx >= 0) {
        if (ru) customWords[existingIdx].ru = ru;
      } else {
        customWords.unshift({ en, ru: ru || "", addedAt: new Date().toLocaleDateString("ru-RU") });
      }
      safeWriteJSON(STORAGE_KEYS.customWords, customWords);
      syncCustomIndex();
      updateDbCounts();
      renderCustomWordsList();
      renderStudyView();
      playTone("add");
      return { ok: true };
    }

    function formatWordHighlight(word) {
      if (word.length <= 1) return `<span class="text-amber-300 font-black">${word}</span>`;
      const first = word[0];
      const mid = word.slice(1, -1);
      const last = word[word.length - 1];
      return `<span class="text-cyan-400 font-black">${first}</span><span>${mid}</span><span class="text-amber-400 font-black underline decoration-amber-400/50 underline-offset-4">${last}</span>`;
    }

    function renderGameUI() {
      // Target letter & Headline
      const letterDisp = document.getElementById("targetLetterDisplay");
      const ownerBadge = document.getElementById("turnOwnerBadge");
      const headline = document.getElementById("turnHeadline");
      const subtext = document.getElementById("turnSubtext");

      document.getElementById("chainCountBadge").textContent = `Цепочка: ${game.chain.length}`;
      document.getElementById("statScore").textContent = game.score;
      document.getElementById("statBestScore").textContent = savedStats.bestScore;
      document.getElementById("statStreak").textContent = game.streak;
      document.getElementById("statBestStreak").textContent = savedStats.bestStreak;
      document.getElementById("hintCountLabel").textContent = game.hintsLeft;

      if (!game.requiredLetter) {
        letterDisp.textContent = "A-Z";
        ownerBadge.textContent = game.mode === "pvp" ? "Ход Игрока 1" : "Ваш ход";
        headline.textContent = "Напишите любое английское слово, чтобы начать!";
        subtext.innerHTML = `Например: <button type="button" class="quick-start-word underline decoration-dotted text-cyan-400 hover:text-cyan-300 font-mono">cat</button>, <button type="button" class="quick-start-word underline decoration-dotted text-cyan-400 hover:text-cyan-300 font-mono">apple</button> или <button type="button" class="quick-start-word underline decoration-dotted text-cyan-400 hover:text-cyan-300 font-mono">dragon</button>`;
        subtext.querySelectorAll(".quick-start-word").forEach(btn => {
          btn.addEventListener("click", () => {
            document.getElementById("wordInput").value = btn.textContent;
            document.getElementById("wordForm").requestSubmit();
          });
        });
      } else {
        const L = game.requiredLetter.toUpperCase();
        letterDisp.textContent = L;
        if (game.turn === "bot") {
          ownerBadge.textContent = "🤖 Бот думает...";
          headline.textContent = `Бот подбирает слово на букву «${L}»...`;
          subtext.textContent = "Секунду...";
        } else if (game.mode === "pvp") {
          ownerBadge.textContent = game.turn === "player" ? "👤 Ход Игрока 1" : "👤 Ход Игрока 2";
          headline.textContent = `Введите слово на букву «${L}»`;
          subtext.textContent = `Последнее слово: ${game.chain[game.chain.length - 1].word}`;
        } else {
          ownerBadge.textContent = "Ваш ход";
          headline.textContent = `Введите английское слово на букву «${L}»`;
          subtext.textContent = `Предыдущее слово: ${game.chain[game.chain.length - 1].word}`;
        }
      }

      // Render Chain Stream
      const stream = document.getElementById("chainStream");
      if (game.chain.length === 0) {
        stream.innerHTML = `
          <div class="m-auto text-center py-10 px-4 max-w-sm">
            <div class="w-14 h-14 mx-auto rounded-2xl bg-indigo-500/15 border border-indigo-400/25 flex items-center justify-center mb-3">
              <i data-lucide="sparkles" class="w-7 h-7 text-indigo-400"></i>
            </div>
            <div class="font-bold text-sm">Арена готова к игре!</div>
            <p class="text-xs text-slate-400 mt-1.5 leading-relaxed">Напишите первое слово — например, <span class="font-mono text-cyan-400">cat</span>. Бот ответит словом на <span class="font-mono text-amber-400">T</span> (например, <span class="font-mono text-emerald-400">ticket</span>) и цепочка пойдёт дальше!</p>
          </div>
        `;
      } else {
        stream.innerHTML = game.chain.map((item, idx) => {
          const isBot = item.owner === "bot";
          const isP2 = item.owner === "p2";
          const alignClass = isBot || isP2 ? "self-start" : "self-end";
          const bubbleStyle = isBot
            ? "bg-emerald-500/12 border-emerald-500/30"
            : isP2
              ? "bg-cyan-500/12 border-cyan-500/30"
              : "bg-indigo-500/15 border-indigo-500/35";
          const label = isBot ? "🤖 AI Бот" : isP2 ? "👤 Игрок 2" : "⚡ Вы";
          const tr = TRANSLATION_MAP.get(item.word);
          const ruHtml = tr ? `<div class="text-[11px] text-slate-400 mt-0.5">🇷🇺 ${tr.ru}</div>` : "";
          const ptsHtml = item.points > 0 ? `<span class="text-[10px] font-mono font-bold text-emerald-400 bg-emerald-500/15 px-1.5 py-0.5 rounded">+${item.points}</span>` : "";

          return `
            <div class="${alignClass} max-w-[88%] sm:max-w-[75%] rounded-2xl border px-3.5 py-2.5 animate-pop ${bubbleStyle}">
              <div class="flex items-center justify-between gap-3 text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                <span>#${idx + 1} · ${label}</span>
                ${ptsHtml}
              </div>
              <div class="flex items-center justify-between gap-3">
                <div class="text-lg sm:text-xl font-mono font-bold tracking-wide">${formatWordHighlight(item.word)}</div>
                <button type="button" data-speak="${item.word}" class="speak-word-btn w-7 h-7 rounded-lg bg-slate-500/15 hover:bg-indigo-500/25 flex items-center justify-center text-slate-300 transition shrink-0" title="Произнести слово">
                  <i data-lucide="volume-2" class="w-3.5 h-3.5"></i>
                </button>
              </div>
              ${ruHtml}
            </div>
          `;
        }).join("");
        stream.scrollTop = stream.scrollHeight;
      }

      // Render Used Words Vault
      document.getElementById("usedWordsCount").textContent = game.usedSet.size;
      const pillsWrap = document.getElementById("usedWordsPills");
      if (game.chain.length === 0) {
        pillsWrap.innerHTML = `<span class="text-xs text-slate-500 italic">Пока нет сыгранных слов...</span>`;
      } else {
        pillsWrap.innerHTML = [...game.chain].reverse().map(c =>
          `<span class="px-2 py-0.5 rounded-md text-[11px] font-mono bg-slate-500/15 text-slate-300 border border-slate-500/15">${c.word}</span>`
        ).join("");
      }

      if (window.lucide) lucide.createIcons();
    }

    function updateInputMatchIndicator() {
      const val = document.getElementById("wordInput").value.trim().toLowerCase();
      const pill = document.getElementById("inputMatchPill");
      if (!val) {
        pill.textContent = game.requiredLetter ? game.requiredLetter.toUpperCase() + "..." : "EN";
        pill.className = "absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-bold px-2 py-0.5 rounded-md bg-slate-500/15 text-slate-400";
        return;
      }
      if (!/^[a-z]+$/.test(val)) {
        pill.textContent = "Только A-Z";
        pill.className = "absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-bold px-2 py-0.5 rounded-md bg-rose-500/20 text-rose-400";
      } else if (game.requiredLetter && val[0] !== game.requiredLetter) {
        pill.textContent = `Нужно «${game.requiredLetter.toUpperCase()}»`;
        pill.className = "absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-bold px-2 py-0.5 rounded-md bg-rose-500/20 text-rose-400";
      } else if (game.usedSet.has(val)) {
        pill.textContent = "Было!";
        pill.className = "absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-bold px-2 py-0.5 rounded-md bg-rose-500/20 text-rose-400";
      } else {
        pill.textContent = "OK ✓";
        pill.className = "absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-bold px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-400";
      }
    }

    function giveHint() {
      if (game.isOver || game.turn === "bot") return;
      if (game.hintsLeft <= 0) {
        showToast("Подсказки на эту игру закончились!", "warn");
        return;
      }
      const target = game.requiredLetter || "a";
      // Prefer a study word so it also has a Russian translation!
      const studyMatch = BUILTIN_STUDY_VOCAB.find(([en]) => en[0] === target && !game.usedSet.has(en));
      let hintWord = studyMatch ? studyMatch[0] : null;
      if (!hintWord) {
        hintWord = (WORDS_BY_LETTER[target] || []).find(w => w.length >= 3 && w.length <= 8 && !game.usedSet.has(w));
      }
      if (!hintWord) {
        showToast("Нет доступных подсказок для этой буквы.", "warn");
        return;
      }
      game.hintsLeft--;
      document.getElementById("hintCountLabel").textContent = game.hintsLeft;
      const tr = TRANSLATION_MAP.get(hintWord);
      const ruPart = tr ? ` (${tr.ru})` : "";
      showFeedback(`💡 Подсказка: попробуйте слово <button type="button" id="btnUseHintWord" class="font-mono font-black underline text-cyan-300 uppercase mx-1">${hintWord}</button>${ruPart}`, "hint");
      const btn = document.getElementById("btnUseHintWord");
      if (btn) {
        btn.addEventListener("click", () => {
          document.getElementById("wordInput").value = hintWord;
          updateInputMatchIndicator();
          document.getElementById("wordInput").focus();
        });
      }
    }

    // ==================== 6. STUDY HUB (EN -> RU) ====================
    let studyMode = "dictionary"; // dictionary | flashcards | quiz
    let fcIndex = 0;
    let quizScore = 0;
    let quizStreak = 0;
    let currentQuizTarget = null;

    function getAllStudyWords() {
      const base = BUILTIN_STUDY_VOCAB.map(([en, ru, cat, ex]) => ({ en, ru, cat, ex }));
      const custom = customWords.map(c => ({
        en: c.en,
        ru: c.ru || "(без перевода)",
        cat: "custom",
        ex: "Слово добавлено вами в базу LEXICHAIN."
      }));
      return [...custom, ...base];
    }

    function getFilteredStudyWords() {
      const cat = document.getElementById("studyCategorySelect").value;
      const q = document.getElementById("studySearchInput").value.trim().toLowerCase();
      return getAllStudyWords().filter(item => {
        if (cat !== "all" && item.cat !== cat) return false;
        if (q && !item.en.includes(q) && !item.ru.toLowerCase().includes(q)) return false;
        return true;
      });
    }

    function updateStudyProgress() {
      const all = getAllStudyWords();
      const learnedCount = all.filter(w => learnedWords.has(w.en)).length;
      const pct = all.length ? Math.round((learnedCount / all.length) * 100) : 0;
      document.getElementById("studyProgressText").textContent = `${learnedCount} / ${all.length} (${pct}%)`;
      document.getElementById("studyProgressBar").style.width = `${pct}%`;
    }

    function toggleLearned(word) {
      if (learnedWords.has(word)) learnedWords.delete(word);
      else learnedWords.add(word);
      safeWriteJSON(STORAGE_KEYS.learned, [...learnedWords]);
      updateStudyProgress();
      renderStudyView();
    }

    function renderStudyView() {
      updateStudyProgress();
      const list = getFilteredStudyWords();

      // Dictionary Grid
      const grid = document.getElementById("studyCardsGrid");
      const empty = document.getElementById("studyEmptyState");
      if (list.length === 0) {
        grid.innerHTML = "";
        empty.classList.remove("hidden");
      } else {
        empty.classList.add("hidden");
        grid.innerHTML = list.map(item => {
          const isLearned = learnedWords.has(item.en);
          return `
            <div class="glass-panel rounded-2xl p-4 flex flex-col justify-between gap-3 transition hover:border-indigo-400/40 ${isLearned ? 'border-emerald-500/35' : ''}">
              <div>
                <div class="flex items-center justify-between gap-2 mb-2">
                  <span class="px-2 py-0.5 rounded-md text-[10px] font-bold bg-indigo-500/15 text-indigo-400">${CATEGORY_LABELS[item.cat] || item.cat}</span>
                  <div class="flex items-center gap-1">
                    <button type="button" data-speak="${item.en}" class="speak-word-btn w-7 h-7 rounded-lg bg-slate-500/15 hover:bg-cyan-500/20 text-cyan-400 flex items-center justify-center transition" title="Произнести">
                      <i data-lucide="volume-2" class="w-3.5 h-3.5"></i>
                    </button>
                    <button type="button" data-learn="${item.en}" class="learn-toggle-btn px-2 h-7 rounded-lg text-[10px] font-bold flex items-center gap-1 transition ${isLearned ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/35' : 'bg-slate-500/15 text-slate-400 hover:text-emerald-400'}">
                      <i data-lucide="check" class="w-3 h-3"></i>
                      <span>${isLearned ? 'Выучено' : 'Учу'}</span>
                    </button>
                  </div>
                </div>
                <div class="text-xl font-black font-mono tracking-tight">${item.en}</div>
                <div class="text-sm font-semibold text-emerald-400 mt-0.5">${item.ru}</div>
                <p class="text-[11px] text-slate-400 mt-2 leading-relaxed italic">«${item.ex}»</p>
              </div>
            </div>
          `;
        }).join("");
      }

      // Flashcards
      renderFlashcard(list);

      if (window.lucide) lucide.createIcons();
    }

    function renderFlashcard(list) {
      const inner = document.getElementById("flashcardInner");
      inner.classList.remove("is-flipped");
      if (!list || list.length === 0) {
        document.getElementById("fcCounter").textContent = "0 / 0";
        document.getElementById("fcWordEn").textContent = "—";
        document.getElementById("fcWordRu").textContent = "Нет слов в категории";
        document.getElementById("fcExample").textContent = "";
        return;
      }
      if (fcIndex >= list.length) fcIndex = 0;
      if (fcIndex < 0) fcIndex = list.length - 1;
      const item = list[fcIndex];
      document.getElementById("fcCounter").textContent = `${fcIndex + 1} / ${list.length}`;
      document.getElementById("fcCatBadge").textContent = CATEGORY_LABELS[item.cat] || item.cat;
      document.getElementById("fcWordEn").textContent = item.en;
      document.getElementById("fcWordRu").textContent = item.ru;
      document.getElementById("fcExample").textContent = `«${item.ex}»`;
      const isLearned = learnedWords.has(item.en);
      document.getElementById("fcLearnedBtnText").textContent = isLearned ? "Выучено ✓ (снять)" : "Отметить выученным";
    }

    function nextQuizQuestion() {
      const pool = BUILTIN_STUDY_VOCAB.map(([en, ru]) => ({ en, ru }));
      const target = pool[Math.floor(Math.random() * pool.length)];
      currentQuizTarget = target;
      const distractors = [];
      while (distractors.length < 3) {
        const cand = pool[Math.floor(Math.random() * pool.length)];
        if (cand.en !== target.en && !distractors.some(d => d.ru === cand.ru) && cand.ru !== target.ru) {
          distractors.push(cand);
        }
      }
      const options = [target, ...distractors].sort(() => Math.random() - 0.5);
      document.getElementById("quizPromptWord").textContent = target.en;
      document.getElementById("quizFeedback").textContent = "";
      const wrap = document.getElementById("quizOptions");
      wrap.innerHTML = options.map(opt => `
        <button type="button" data-ans="${opt.en}" class="quiz-opt-btn p-3.5 rounded-xl glass-panel hover:border-indigo-400/60 text-sm font-bold transition text-center">
          ${opt.ru}
        </button>
      `).join("");
    }

    // ==================== 7. DATABASE MANAGER ====================
    function updateDbCounts() {
      const total = BASE_DICT_SET.size + customWords.length;
      document.getElementById("headerDbCount").textContent = total.toLocaleString("ru-RU");
      document.getElementById("dbBuiltInCount").textContent = BASE_DICT_SET.size.toLocaleString("ru-RU");
      document.getElementById("dbStudyCount").textContent = BUILTIN_STUDY_VOCAB.length;
      document.getElementById("dbCustomCount").textContent = customWords.length;
    }

    function renderCustomWordsList() {
      const wrap = document.getElementById("customWordsList");
      if (customWords.length === 0) {
        wrap.innerHTML = `
          <div class="text-center py-10 text-xs text-slate-400">
            <p class="font-semibold text-sm text-slate-300">Вы пока не добавляли свои слова</p>
            <p class="mt-1">Добавьте слово слева или прямо во время игры, если программа его не узнает.</p>
          </div>
        `;
        return;
      }
      wrap.innerHTML = customWords.map(item => `
        <div class="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-900/10 dark:bg-slate-950/60 border border-slate-500/15">
          <div>
            <div class="flex items-center gap-2">
              <span class="font-mono font-bold text-sm text-indigo-400">${item.en}</span>
              ${item.ru ? `<span class="text-xs text-emerald-400">— ${item.ru}</span>` : `<span class="text-[11px] text-slate-500">(без перевода)</span>`}
            </div>
            <div class="text-[10px] text-slate-500 mt-0.5">Добавлено: ${item.addedAt || "сегодня"}</div>
          </div>
          <div class="flex items-center gap-1.5">
            <button type="button" data-speak="${item.en}" class="speak-word-btn w-8 h-8 rounded-lg bg-slate-500/15 hover:bg-cyan-500/20 text-cyan-400 flex items-center justify-center transition">
              <i data-lucide="volume-2" class="w-3.5 h-3.5"></i>
            </button>
            <button type="button" data-del-custom="${item.en}" class="del-custom-btn w-8 h-8 rounded-lg bg-rose-500/15 hover:bg-rose-500/30 text-rose-400 flex items-center justify-center transition" title="Удалить">
              <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
            </button>
          </div>
        </div>
      `).join("");
      if (window.lucide) lucide.createIcons();
    }

    // ==================== 8. EVENT LISTENERS & INIT ====================
    function applyPrefsUI() {
      document.documentElement.classList.toggle("dark", prefs.theme === "dark");
      const soundBtn = document.getElementById("btnSoundToggle");
      soundBtn.innerHTML = `<i data-lucide="${prefs.sound ? 'volume-2' : 'volume-x'}" class="w-4 h-4"></i>`;
      soundBtn.classList.toggle("text-indigo-400", prefs.sound);

      const speakBtn = document.getElementById("btnAutoSpeak");
      speakBtn.classList.toggle("text-cyan-400", prefs.autoSpeak);
      speakBtn.classList.toggle("border-cyan-400/50", prefs.autoSpeak);

      const themeBtn = document.getElementById("btnThemeToggle");
      themeBtn.innerHTML = `<i data-lucide="${prefs.theme === 'dark' ? 'sun' : 'moon'}" class="w-4 h-4"></i>`;
      if (window.lucide) lucide.createIcons();
    }

    window.addEventListener("DOMContentLoaded", () => {
      applyPrefsUI();
      updateDbCounts();
      renderCustomWordsList();
      renderStudyView();
      nextQuizQuestion();
      resetGame("bot-easy");

      // Top nav tab switching
      document.querySelectorAll(".nav-tab-btn").forEach(btn => {
        btn.addEventListener("click", () => {
          const target = btn.dataset.tab;
          document.querySelectorAll(".tab-view").forEach(sec => sec.classList.add("hidden"));
          document.getElementById(`view-${target}`).classList.remove("hidden");
          document.querySelectorAll(".nav-tab-btn").forEach(b => {
            const active = b.dataset.tab === target;
            b.className = active
              ? "nav-tab-btn px-3 sm:px-4 py-1.5 rounded-lg text-xs sm:text-sm font-semibold flex items-center gap-1.5 transition-all bg-indigo-600 text-white shadow-md shadow-indigo-500/25"
              : "nav-tab-btn px-3 sm:px-4 py-1.5 rounded-lg text-xs sm:text-sm font-semibold flex items-center gap-1.5 transition-all text-slate-500 dark:text-slate-300 hover:text-indigo-400";
          });
          if (target === "study") renderStudyView();
          if (target === "database") renderCustomWordsList();
        });
      });

      // Header utility toggles
      document.getElementById("btnSoundToggle").addEventListener("click", () => {
        prefs.sound = !prefs.sound;
        safeWriteJSON(STORAGE_KEYS.prefs, prefs);
        applyPrefsUI();
        showToast(prefs.sound ? "Звуки включены" : "Звуки выключены");
      });
      document.getElementById("btnAutoSpeak").addEventListener("click", () => {
        prefs.autoSpeak = !prefs.autoSpeak;
        safeWriteJSON(STORAGE_KEYS.prefs, prefs);
        applyPrefsUI();
        showToast(prefs.autoSpeak ? "Авто-озвучка слов бота включена" : "Авто-озвучка выключена");
      });
      document.getElementById("btnThemeToggle").addEventListener("click", () => {
        prefs.theme = prefs.theme === "dark" ? "light" : "dark";
        safeWriteJSON(STORAGE_KEYS.prefs, prefs);
        applyPrefsUI();
      });

      // Game mode buttons
      document.querySelectorAll(".mode-btn").forEach(btn => {
        btn.addEventListener("click", () => resetGame(btn.dataset.mode));
      });
      document.getElementById("btnNewGame").addEventListener("click", () => resetGame(game.mode));
      document.getElementById("btnPlayAgain").addEventListener("click", () => resetGame(game.mode));
      document.getElementById("btnHint").addEventListener("click", giveHint);
      document.getElementById("wordForm").addEventListener("submit", handleWordSubmit);
      document.getElementById("wordInput").addEventListener("input", updateInputMatchIndicator);

      // Modal Add Word during gameplay
      document.getElementById("btnCloseModal").addEventListener("click", closeAddWordModal);
      document.getElementById("btnCancelModal").addEventListener("click", closeAddWordModal);
      document.getElementById("modalAddForm").addEventListener("submit", (e) => {
        e.preventDefault();
        const en = document.getElementById("modalWordEn").value;
        const ru = document.getElementById("modalWordRu").value;
        const res = addWordToCustomDB(en, ru);
        if (!res.ok) {
          showToast(res.reason, "error");
          return;
        }
        closeAddWordModal();
        showToast(`Слово «${en}» добавлено в базу данных!`, "success");
        document.getElementById("wordInput").value = "";
        updateInputMatchIndicator();
        const owner = game.mode === "pvp" ? game.turn : "player";
        commitWord(en, owner);
      });

      // Study sub-mode switcher
      document.querySelectorAll(".study-mode-btn").forEach(btn => {
        btn.addEventListener("click", () => {
          studyMode = btn.dataset.studyMode;
          document.querySelectorAll(".study-panel").forEach(p => p.classList.add("hidden"));
          document.getElementById(`study-panel-${studyMode}`).classList.remove("hidden");
          document.querySelectorAll(".study-mode-btn").forEach(b => {
            const active = b.dataset.studyMode === studyMode;
            b.className = active
              ? "study-mode-btn px-3.5 py-2 rounded-lg text-xs sm:text-sm font-bold bg-indigo-600 text-white transition flex items-center gap-1.5"
              : "study-mode-btn px-3.5 py-2 rounded-lg text-xs sm:text-sm font-bold text-slate-400 hover:text-indigo-400 transition flex items-center gap-1.5";
          });
          document.getElementById("studySearchWrap").classList.toggle("hidden", studyMode === "quiz");
          if (studyMode === "flashcards") renderFlashcard(getFilteredStudyWords());
        });
      });

      document.getElementById("studyCategorySelect").addEventListener("change", () => {
        fcIndex = 0;
        renderStudyView();
      });
      document.getElementById("studySearchInput").addEventListener("input", () => {
        fcIndex = 0;
        renderStudyView();
      });

      // Flashcard interactions
      document.getElementById("flashcardBox").addEventListener("click", (e) => {
        if (e.target.closest("#btnFcSpeak")) return;
        document.getElementById("flashcardInner").classList.toggle("is-flipped");
      });
      document.getElementById("btnFcSpeak").addEventListener("click", (e) => {
        e.stopPropagation();
        const w = document.getElementById("fcWordEn").textContent;
        if (w && w !== "—") speakWord(w, e.currentTarget);
      });
      document.getElementById("btnFcPrev").addEventListener("click", () => {
        fcIndex--;
        renderFlashcard(getFilteredStudyWords());
      });
      document.getElementById("btnFcNext").addEventListener("click", () => {
        fcIndex++;
        renderFlashcard(getFilteredStudyWords());
      });
      document.getElementById("btnFcToggleLearned").addEventListener("click", () => {
        const list = getFilteredStudyWords();
        if (list[fcIndex]) toggleLearned(list[fcIndex].en);
      });

      // Quiz interactions
      document.getElementById("btnQuizSpeak").addEventListener("click", (e) => {
        if (currentQuizTarget) speakWord(currentQuizTarget.en, e.currentTarget);
      });
      document.getElementById("quizOptions").addEventListener("click", (e) => {
        const btn = e.target.closest(".quiz-opt-btn");
        if (!btn || !currentQuizTarget) return;
        const chosen = btn.dataset.ans;
        const fb = document.getElementById("quizFeedback");
        if (chosen === currentQuizTarget.en) {
          quizScore += 10;
          quizStreak += 1;
          playTone("success");
          btn.classList.add("border-emerald-400", "bg-emerald-500/20", "text-emerald-300");
          fb.innerHTML = `<span class="text-emerald-400">✓ Верно! ${currentQuizTarget.en} — ${currentQuizTarget.ru}</span>`;
        } else {
          quizStreak = 0;
          playTone("error");
          btn.classList.add("border-rose-400", "bg-rose-500/20", "text-rose-300");
          fb.innerHTML = `<span class="text-rose-400">✗ Неверно. Правильно: ${currentQuizTarget.ru}</span>`;
        }
        document.getElementById("quizScore").textContent = quizScore;
        document.getElementById("quizStreak").textContent = quizStreak;
        document.querySelectorAll(".quiz-opt-btn").forEach(b => b.disabled = true);
        setTimeout(nextQuizQuestion, 900);
      });

      // Database Checker & Manual Add
      function runDbCheck() {
        const raw = document.getElementById("dbCheckInput").value.trim().toLowerCase();
        const out = document.getElementById("dbCheckResult");
        if (!raw) { out.innerHTML = ""; return; }
        if (!/^[a-z]+$/.test(raw)) {
          out.innerHTML = `<span class="text-rose-400 font-semibold">Введите только английские буквы A–Z.</span>`;
          return;
        }
        if (isKnownWord(raw)) {
          const tr = TRANSLATION_MAP.get(raw);
          const source = CUSTOM_DICT_SET.has(raw) ? "вашей пользовательской базе" : "основной базе (61 900+ слов)";
          out.innerHTML = `<span class="text-emerald-400 font-semibold">✓ Слово «${raw}» найдено в ${source}!</span>${tr ? ` Перевод: <strong class="text-cyan-300">${tr.ru}</strong>` : ""}`;
        } else {
          out.innerHTML = `<span class="text-amber-400 font-semibold">✗ Слово «${raw}» отсутствует в базе. Вы можете добавить его ниже!</span>`;
          document.getElementById("dbNewEn").value = raw;
        }
      }
      document.getElementById("btnDbCheck").addEventListener("click", runDbCheck);
      document.getElementById("dbCheckInput").addEventListener("keydown", (e) => {
        if (e.key === "Enter") { e.preventDefault(); runDbCheck(); }
      });

      document.getElementById("dbAddForm").addEventListener("submit", (e) => {
        e.preventDefault();
        const enEl = document.getElementById("dbNewEn");
        const ruEl = document.getElementById("dbNewRu");
        const res = addWordToCustomDB(enEl.value, ruEl.value);
        if (!res.ok) {
          showToast(res.reason, "error");
          return;
        }
        showToast(`Слово «${enEl.value.trim().toLowerCase()}» сохранено в базу!`, "success");
        enEl.value = "";
        ruEl.value = "";
      });

      // Export & Import JSON
      document.getElementById("btnExportDb").addEventListener("click", () => {
        const blob = new Blob([JSON.stringify(customWords, null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "lexichain_custom_words.json";
        a.click();
        URL.revokeObjectURL(url);
        showToast("Файл lexichain_custom_words.json скачан!", "success");
      });

      document.getElementById("inputImportDb").addEventListener("change", (e) => {
        const file = e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
          try {
            const parsed = JSON.parse(reader.result);
            if (!Array.isArray(parsed)) throw new Error("Неверный формат");
            let added = 0;
            parsed.forEach(item => {
              if (item && typeof item.en === "string" && /^[a-z]{2,24}$/i.test(item.en.trim())) {
                addWordToCustomDB(item.en, item.ru || "");
                added++;
              }
            });
            showToast(`Импортировано слов: ${added}`, "success");
          } catch (err) {
            showToast("Ошибка чтения JSON файла.", "error");
          }
        };
        reader.readAsText(file);
        e.target.value = "";
      });

      // Delegated clicks for Speak, Learn Toggle, and Delete Custom Word
      document.body.addEventListener("click", (e) => {
        const speakBtn = e.target.closest(".speak-word-btn");
        if (speakBtn && speakBtn.dataset.speak) {
          speakWord(speakBtn.dataset.speak, speakBtn);
          return;
        }
        const learnBtn = e.target.closest(".learn-toggle-btn");
        if (learnBtn && learnBtn.dataset.learn) {
          toggleLearned(learnBtn.dataset.learn);
          return;
        }
        const delBtn = e.target.closest(".del-custom-btn");
        if (delBtn && delBtn.dataset.delCustom) {
          const target = delBtn.dataset.delCustom;
          customWords = customWords.filter(c => c.en !== target);
          safeWriteJSON(STORAGE_KEYS.customWords, customWords);
          syncCustomIndex();
          updateDbCounts();
          renderCustomWordsList();
          renderStudyView();
          showToast(`Слово «${target}» удалено из пользовательской базы.`);
        }
      });
    });

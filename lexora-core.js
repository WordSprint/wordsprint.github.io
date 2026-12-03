/**
 * LEXORA CORE ENGINE v2.2 (Чистая стабильная сборка)
 */
(function (global) {
  'use strict';

  const SUPABASE_URL = 'https://lbmyaivuprfdetdymioj.supabase.co/';
  const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImxibXlhaXZ1cHJmZGV0ZHltaW9qIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU2MjQ0MTAsImV4cCI6MjExMTIwMDQxMH0.N4322pYJVQGyRjtiNXg231XG_hvZvGqb-0GXjnWtzWE';
  const SESSION_KEY = 'lexora_auth_session_v2';

  function getStoredSession() {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      const s = JSON.parse(raw);
      if (s.expires_at && Date.now() / 1000 > s.expires_at - 30) {
        localStorage.removeItem(SESSION_KEY);
        return null;
      }
      return s;
    } catch { return null; }
  }

  function setStoredSession(session) {
    if (!session) localStorage.removeItem(SESSION_KEY);
    else localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  }

  function authHeaders(extra = {}) {
    const s = getStoredSession();
    return {
      'apikey': SUPABASE_ANON_KEY,
      'Authorization': 'Bearer ' + (s?.access_token || SUPABASE_ANON_KEY),
      'Content-Type': 'application/json',
      ...extra
    };
  }

  class QueryBuilder {
    constructor(table) {
      this.table = table;
      this.method = 'GET';
      this.selectCols = '*';
      this.filters = [];
      this.orderBy = '';
      this.limitVal = null;
      this.rangeHeader = null;
      this.bodyData = null;
      this.prefer = [];
      this.singleMode = null;
      this.headOnly = false;
    }
    select(cols = '*', opts = {}) {
      this.selectCols = cols.replace(/\s+/g, '');
      if (opts.count === 'exact') this.prefer.push('count=exact');
      if (opts.head) this.headOnly = true;
      return this;
    }
        insert(data, returnData = true) {
      this.method = 'POST';
      this.bodyData = data;
      if (returnData) this.prefer.push('return=representation');
      return this;
    }

    upsert(data, opts = {}) {
      this.method = 'POST'; this.bodyData = data;
      this.prefer.push('resolution=merge-duplicates', 'return=representation');
      if (opts.onConflict) this.onConflictCol = opts.onConflict;
      return this;
    }
    update(data) { this.method = 'PATCH'; this.bodyData = data; this.prefer.push('return=representation'); return this; }
    delete() { this.method = 'DELETE'; return this; }
    eq(col, val) { this.filters.push(`${col}=eq.${encodeURIComponent(val)}`); return this; }
    gte(col, val) { this.filters.push(`${col}=gte.${encodeURIComponent(val)}`); return this; }
    order(col, opts = {}) { this.orderBy = `order=${col}.${opts.ascending === false ? 'desc' : 'asc'}`; return this; }
    limit(n) { this.limitVal = n; return this; }
    range(from, to) { this.rangeHeader = `${from}-${to}`; return this; }
    single() { this.singleMode = 'single'; return this; }
    maybeSingle() { this.singleMode = 'maybeSingle'; return this; }

    async then(resolve) {
      try {
        const params = [];
        if (this.method === 'GET' || this.prefer.includes('return=representation')) params.push(`select=${this.selectCols}`);
        if (this.onConflictCol) params.push(`on_conflict=${encodeURIComponent(this.onConflictCol)}`);
        params.push(...this.filters);
        if (this.orderBy) params.push(this.orderBy);
        if (this.limitVal) params.push(`limit=${this.limitVal}`);

        const url = `${SUPABASE_URL}/rest/v1/${this.table}${params.length ? '?' + params.join('&') : ''}`;
        const headers = authHeaders();
        if (this.prefer.length) headers['Prefer'] = this.prefer.join(',');
        if (this.rangeHeader) headers['Range'] = this.rangeHeader;

        const res = await fetch(url, {
          method: this.headOnly ? 'HEAD' : this.method,
          headers,
          body: this.bodyData ? JSON.stringify(this.bodyData) : undefined
        });

        let count = null;
        const cr = res.headers.get('content-range');
        if (cr && cr.includes('/')) count = Number(cr.split('/')[1]);

        if (!res.ok) {
          const errObj = await res.json().catch(() => ({ message: res.statusText }));
          return resolve({ data: null, error: { message: errObj.message || errObj.hint || res.statusText }, count });
        }

        if (this.headOnly || res.status === 204) return resolve({ data: null, error: null, count });

        let data = await res.json();
                if (this.singleMode === 'single') data = Array.isArray(data) ? (data[0] || null) : data;
        if (this.singleMode === 'maybeSingle') data = Array.isArray(data) ? (data[0] || null) : data;

        resolve({ data, error: null, count });
      } catch (e) {
        resolve({ data: null, error: { message: e.message }, count: null });
      }
    }
  }

  const sb = {
    from: (table) => new QueryBuilder(table),
    async rpc(fnName, args = {}) {
      try {
        const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fnName}`, {
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify(args)
        });
        const data = await res.json().catch(() => null);
        if (!res.ok) return { data: null, error: { message: data?.message || res.statusText } };
        return { data, error: null };
      } catch (e) {
        return { data: null, error: { message: e.message } };
      }
    },
    auth: {
      async signUp({ email, password, options }) {
        const res = await fetch(`${SUPABASE_URL}/auth/v1/signup`, {
          method: 'POST',
          headers: { 'apikey': SUPABASE_ANON_KEY, 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password, data: options?.data || {} })
        });
        const data = await res.json();
        if (!res.ok) return { data: null, error: { message: data.msg || data.error_description || 'Ошибка регистрации' } };
        if (data.access_token) setStoredSession(data);
        return { data, error: null };
      },
      async signInWithPassword({ email, password }) {
        const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
          method: 'POST',
          headers: { 'apikey': SUPABASE_ANON_KEY, 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password })
        });
        const data = await res.json();
        if (!res.ok) return { data: null, error: { message: data.msg || data.error_description || 'Неверный логин или пароль' } };
        setStoredSession(data);
        return { data, error: null };
      },
      async signOut() {
        const s = getStoredSession();
        if (s?.access_token) {
          await fetch(`${SUPABASE_URL}/auth/v1/logout`, { method: 'POST', headers: authHeaders() }).catch(() => {});
        }
        setStoredSession(null);
        return { error: null };
      },
      async getSession() {
        const s = getStoredSession();
        return { data: { session: s ? { access_token: s.access_token, user: s.user } : null } };
      },
      async getUser() {
        const s = getStoredSession();
        return { data: { user: s ? s.user : null } };
      }
    }
  };

  // IndexedDB для 100% офлайн-кэша словарей
  const IDB_NAME = 'LexoraOfflineDB_v1';
  const IDB_STORE = 'language_packs';

  function openIDB() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE, { keyPath: 'packKey' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function savePackToIDB(packKey, payload) {
    const db = await openIDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put({ packKey, updatedAt: Date.now(), data: payload });
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  }

  async function loadPackFromIDB(packKey) {
    const db = await openIDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(packKey);
      req.onsuccess = () => resolve(req.result ? req.result.data : null);
      req.onerror = () => reject(req.error);
    });
  }
  const LexoraContent = {
    getActiveTargetLang() { return localStorage.getItem('lexora_target_lang') || 'en'; },
    getNativeLang() { return localStorage.getItem('lexora_native_lang') || 'ru'; },
    setActiveTargetLang(langCode) {
      localStorage.setItem('lexora_target_lang', langCode);
      window.dispatchEvent(new CustomEvent('lexora:languageChanged', { detail: { targetLang: langCode } }));
    },

    async getAvailableLanguages() {
      try {
        const { data, error } = await sb.from('languages').select('*').eq('is_active', true).order('code');
        if (error) throw error;
        localStorage.setItem('lexora_languages_cache', JSON.stringify(data));
        return data;
      } catch {
        const cached = localStorage.getItem('lexora_languages_cache');
        return cached ? JSON.parse(cached) : [{ code: 'en', name_native: 'English', name_ru: 'Английский', flag_emoji: '🇬🇧', tts_locale: 'en-US' }];
      }
    },

    async loadLanguagePack(targetLang = this.getActiveTargetLang(), nativeLang = this.getNativeLang(), forceRefresh = false) {
      const packKey = `${targetLang}_${nativeLang}`;
      if (!forceRefresh) {
        const cached = await loadPackFromIDB(packKey);
        if (cached && cached.vocabulary && cached.vocabulary.length > 0) {
          if (navigator.onLine) this.syncLanguagePackFromServer(targetLang, nativeLang).catch(() => {});
          return cached;
        }
      }
      return await this.syncLanguagePackFromServer(targetLang, nativeLang);
    },

        async fetchAllRows(buildQuery) {
      let all = [];
      let from = 0;
      const step = 1000;
      while (true) {
        const { data, error } = await buildQuery().range(from, from + step - 1);
        if (error) throw error;
        if (!data || data.length === 0) break;
        all = all.concat(data);
        if (data.length < step) break;
        from += step;
      }
      return all;
    },

    async syncLanguagePackFromServer(targetLang, nativeLang) {
      const packKey = `${targetLang}_${nativeLang}`;
      const [topicsRes, vocabulary, storiesRes, dialoguesRes, dictRows, examRes] = await Promise.all([
        sb.from('course_topics').select('*').eq('target_lang', targetLang).eq('native_lang', nativeLang).eq('is_active', true).order('sort_order'),
        this.fetchAllRows(() => sb.from('vocabulary').select('*').eq('target_lang', targetLang).eq('native_lang', nativeLang)),
        sb.from('stories').select('*').eq('target_lang', targetLang).eq('native_lang', nativeLang).eq('is_active', true),
        sb.from('dialogues').select('*').eq('target_lang', targetLang).eq('native_lang', nativeLang).eq('is_active', true),
        this.fetchAllRows(() => sb.from('click_dictionary').select('word_lower, translation').eq('target_lang', targetLang).eq('native_lang', nativeLang)),
        sb.from('exam_questions').select('*').eq('target_lang', targetLang).eq('native_lang', nativeLang).eq('is_active', true)
      ]);

      const clickDict = {};
      for (const row of dictRows) clickDict[row.word_lower] = row.translation;

      const pack = {
        targetLang, nativeLang,
        topics: topicsRes.data || [],
        vocabulary,
        stories: storiesRes.data || [],
        dialogues: dialoguesRes.data || [],
        clickDict,
        examQuestions: examRes.data || []
      };
      await savePackToIDB(packKey, pack);
      return pack;
    },


    // Внутри LexoraContent:
    speak(text, targetLang = this.getActiveTargetLang(), rate = 0.95) {
      if (window.LexoraTTS) {
        window.LexoraTTS.speak(text, targetLang, rate);
      }
    }


    
  };

  const LexoraAuth = {
    async signUp({ email, password, username, displayName, nativeLang = 'ru', targetLang = 'en' }) {
      const { data, error } = await sb.auth.signUp({
        email, password,
        options: { data: { username, display_name: displayName || username, native_lang: nativeLang, target_lang: targetLang } }
      });
      if (error) throw error;
      return data;
    },
    async signIn(email, password) {
      const { data, error } = await sb.auth.signInWithPassword({ email, password });
      if (error) throw error;
      return data;
    },
    async signOut() {
      const { error } = await sb.auth.signOut();
      if (error) throw error;
    },
    async getCurrentUserBundle() {
      const { data: { session } } = await sb.auth.getSession();
      if (!session || !session.user) return null;
      const uid = session.user.id;
      const [profRes, rolesRes, studRes, teachRes, langProgRes] = await Promise.all([
        sb.from('user_profiles').select('*').eq('user_id', uid).maybeSingle(),
        sb.from('user_roles').select('role').eq('user_id', uid),
        sb.from('student_profiles').select('*').eq('user_id', uid).maybeSingle(),
        sb.from('teacher_profiles').select('*').eq('user_id', uid).maybeSingle(),
        sb.from('user_language_progress').select('*').eq('user_id', uid)
      ]);
      return {
        authUser: session.user,
        profile: profRes.data,
        roles: (rolesRes.data || []).map((r) => r.role),
        studentProfile: studRes.data,
        teacherProfile: teachRes.data,
        languageProgress: langProgRes.data || []
      };
    },
    async migrateLegacyAccount(legacyUserId, legacyPin) {
      const { data, error } = await sb.rpc('migrate_legacy_account', { p_legacy_user_id: legacyUserId, p_legacy_pin: legacyPin });
      if (error) throw error;
      return data;
    },
    async redeemPlusKey(keyCode) {
      const { data, error } = await sb.rpc('redeem_plus_key', { p_key_code: keyCode });
      if (error) throw error;
      return data;
    },
    async submitPartnerApplication({ partnerType, displayTitle, cityFormat, subjects, qualifications, experienceYears, bio, contactLink, proofUrl }) {
      const { data: { user } } = await sb.auth.getUser();
      if (!user) throw new Error('Требуется авторизация');
      const { data, error } = await sb.from('teacher_profiles').upsert({
        user_id: user.id,
        partner_type: partnerType || 'tutor',
        display_title: displayTitle,
        city_format: cityFormat,
        subjects: subjects || ['en'],
        qualifications,
        experience_years: Number(experienceYears) || 0,
        bio,
        contact_link: contactLink,
        proof_url: proofUrl,
        verification_status: 'pending'
      }).select().single();
      if (error) throw error;
      return data;
    }
  };
  const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

  class LexoraExamSession {
    constructor(pack, options = {}) {
      this.pack = pack;
      this.mode = options.mode || 'placement';
      this.totalQuestions = this.mode === 'full_exam' ? 20 : 12;
      this.currentLevelIdx = 2;
      this.step = 0;
      this.usedIds = new Set();
      this.history = [];
      this.skillStats = { V: { correct: 0, total: 0 }, G: { correct: 0, total: 0 }, L: { correct: 0, total: 0 }, P: { correct: 0, total: 0 } };
    }
    getCurrentLevel() { return LEVELS[this.currentLevelIdx]; }
    getNextSkill() {
      const skillsOrder = this.mode === 'full_exam' ? ['V', 'G', 'L', 'P'] : ['V', 'G', 'L'];
      return skillsOrder[this.step % skillsOrder.length];
    }
    nextQuestion() {
      if (this.step >= this.totalQuestions) return null;
      const level = this.getCurrentLevel();
      const skill = this.getNextSkill();
      let question = null;
      if (skill === 'G') question = this._pickGrammarQuestion(level);
      else if (skill === 'L') question = this._pickListeningQuestion(level);
      else if (skill === 'P') question = this._pickPronunciationQuestion(level);
      if (!question) question = this._pickVocabularyQuestion(level, skill);
      if (question) this.usedIds.add(question.id);
      return question;
    }
    _pickVocabularyQuestion(level, displaySkill = 'V') {
      const pool = this.pack.vocabulary.filter((w) => w.cefr_level === level && !this.usedIds.has(w.id));
      const fallbackPool = pool.length ? pool : this.pack.vocabulary.filter((w) => !this.usedIds.has(w.id));
      if (!fallbackPool.length) return null;
      const item = fallbackPool[Math.floor(Math.random() * fallbackPool.length)];
      const options = this._shuffle([item.translation, ...(item.wrong_options || [])]).slice(0, 4);
      return {
        id: item.id, skill: displaySkill, level: item.cefr_level, type: 'choice',
        prompt: 'Выберите точный перевод слова:', targetText: item.word, transcription: item.transcription,
        options, correctAnswer: item.translation, explanation: item.example_sentence ? `Пример: ${item.example_sentence}` : ''
      };
    }
    _pickGrammarQuestion(level) {
      const pool = (this.pack.examQuestions || []).filter((q) => q.skill === 'grammar' && q.cefr_level === level && !this.usedIds.has(q.id));
      if (!pool.length) return null;
      const q = pool[Math.floor(Math.random() * pool.length)];
      return {
        id: q.id, skill: 'G', level: q.cefr_level, type: 'choice',
        prompt: 'Выберите грамматически верный вариант:', targetText: q.question_text,
        options: this._shuffle([...q.options]), correctAnswer: q.correct_answer, explanation: q.explanation || ''
      };
    }
    _pickListeningQuestion(level) {
      const pool = this.pack.vocabulary.filter((w) => w.cefr_level === level && !this.usedIds.has('L_' + w.id));
      if (!pool.length) return null;
      const item = pool[Math.floor(Math.random() * pool.length)];
      const options = this._shuffle([item.translation, ...(item.wrong_options || [])]).slice(0, 4);
      return {
        id: 'L_' + item.id, skill: 'L', level: item.cefr_level, type: 'listening',
        prompt: 'Прослушайте фразу и выберите её перевод:', audioText: item.word,
        options, correctAnswer: item.translation, explanation: `${item.word} — ${item.translation}`
      };
    }
    _pickPronunciationQuestion(level) {
      const pool = this.pack.vocabulary.filter((w) => w.cefr_level === level && !this.usedIds.has('P_' + w.id));
      if (!pool.length) return null;
      const item = pool[Math.floor(Math.random() * pool.length)];
      return {
        id: 'P_' + item.id, skill: 'P', level: item.cefr_level, type: 'pronunciation',
        prompt: 'Произнесите слово или фразу вслух:', targetText: item.example_sentence || item.word,
        transcription: item.transcription, correctAnswer: item.example_sentence || item.word, explanation: `Перевод: ${item.translation}`
      };
    }
    submitAnswer(question, userAnswer) {
      const normalize = (s) => String(s || '').toLowerCase().replace(/[.,!?'"-]/g, '').trim();
      const isCorrect = normalize(userAnswer) === normalize(question.correctAnswer);
      const skill = question.skill;
      if (this.skillStats[skill]) {
        this.skillStats[skill].total += 1;
        if (isCorrect) this.skillStats[skill].correct += 1;
      }
      if (isCorrect && this.currentLevelIdx < LEVELS.length - 1) this.currentLevelIdx += 1;
      else if (!isCorrect && this.currentLevelIdx > 0) this.currentLevelIdx -= 1;
      this.step += 1;
      this.history.push({ question, userAnswer, isCorrect });
      return { isCorrect, correctAnswer: question.correctAnswer, explanation: question.explanation, nextLevel: this.getCurrentLevel(), isFinished: this.step >= this.totalQuestions };
    }
    async finishAndSave() {
      const estimatedCefr = this.getCurrentLevel();
      const baseScores = { A1: 25, A2: 50, B1: 75, B2: 105, C1: 130, C2: 150 };
      const calcSkillPct = (s) => {
        const st = this.skillStats[s];
        if (!st || st.total === 0) return Math.round((baseScores[estimatedCefr] / 160) * 100);
        return Math.round((st.correct / st.total) * 100);
      };
      const skillsBreakdown = { V: calcSkillPct('V'), G: calcSkillPct('G'), L: calcSkillPct('L'), P: calcSkillPct('P') };
      const avgAccuracy = this.history.length > 0 ? this.history.filter((h) => h.isCorrect).length / this.history.length : 0.5;
      const overallScore = Math.min(160, Math.max(10, Math.round(baseScores[estimatedCefr] + (avgAccuracy - 0.5) * 20)));
      const result = { targetLang: this.pack.targetLang, nativeLang: this.pack.nativeLang, mode: this.mode, estimatedCefr, overallScore, skillsBreakdown };

      const { data: { session } } = await sb.auth.getSession();
      if (session && session.user) {
        await sb.from('exam_attempts').insert({
          user_id: session.user.id, target_lang: result.targetLang, native_lang: result.nativeLang,
          mode: result.mode, estimated_cefr: result.estimatedCefr, overall_score: result.overallScore, skills_breakdown: result.skillsBreakdown
        });
        await sb.from('user_language_progress').upsert(
          { user_id: session.user.id, target_lang: result.targetLang, native_lang: result.nativeLang, estimated_cefr: result.estimatedCefr, updated_at: new Date().toISOString() },
          { onConflict: 'user_id,target_lang,native_lang' }
        );
      }
      return result;
    }
    _shuffle(arr) {
      for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
      }
      return arr;
    }
  }

  // Защищённая аналитика без спама и дублей
  const ANALYTICS_QUEUE_KEY = 'lexora_analytics_queue_v1';
  let isFlushingAnalytics = false;
  let lastFlushTime = 0;

  function getDeviceId() {
    let id = localStorage.getItem('lexora_device_id');
    if (!id) {
      id = 'dev_' + Math.random().toString(36).slice(2, 11) + Date.now().toString(36);
      localStorage.setItem('lexora_device_id', id);
    }
    return id;
  }

  const LexoraAnalytics = {
    async track(eventName, eventMeta = {}) {
      const isCapacitor = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
      const payload = {
        device_id: getDeviceId(),
        platform: isCapacitor ? 'android' : 'web',
        app_version: localStorage.getItem('lexora_app_version') || '2.0.0',
        event_name: eventName,
        event_meta: eventMeta,
        created_at: new Date().toISOString()
      };
      const queue = JSON.parse(localStorage.getItem(ANALYTICS_QUEUE_KEY) || '[]');
      const last = queue[queue.length - 1];
      if (last && last.event_name === eventName && (Date.now() - new Date(last.created_at).getTime()) < 3000) return;
      queue.push(payload);
      if (queue.length > 50) queue.shift();
      localStorage.setItem(ANALYTICS_QUEUE_KEY, JSON.stringify(queue));
      if (navigator.onLine && (Date.now() - lastFlushTime > 8000)) await this.flush();
    },
    async flush() {
      if (isFlushingAnalytics) return;
      const queue = JSON.parse(localStorage.getItem(ANALYTICS_QUEUE_KEY) || '[]');
      if (!queue.length || !sb) return;
      isFlushingAnalytics = true;
      lastFlushTime = Date.now();
      localStorage.removeItem(ANALYTICS_QUEUE_KEY);
      try {
        const { data: { session } } = await sb.auth.getSession();
        const uid = session?.user?.id || null;
       await sb.from('app_analytics').insert(queue.map((item) => ({ ...item, user_id: uid })), false);

      } catch {
        localStorage.setItem(ANALYTICS_QUEUE_KEY, JSON.stringify(queue));
      } finally {
        isFlushingAnalytics = false;
      }
    }
  };

  global.Lexora = {
    sb,
    Auth: LexoraAuth,
    Content: LexoraContent,
    Analytics: LexoraAnalytics,
    createExamSession: (pack, options) => new LexoraExamSession(pack, options)
  };
 
window.LexoraTTS = (function () {
  let currentAudio = null;
  const LANG_MAP = { en: 'en', es: 'es', de: 'de', fr: 'fr' };
  const LOCALE_MAP = { en: 'en-US', es: 'es-ES', de: 'de-DE', fr: 'fr-FR' };

  function fallbackBrowserTTS(text, langCode, rate) {
    if (!('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = LOCALE_MAP[langCode] || 'en-US';
    utter.rate = rate;
    const voices = window.speechSynthesis.getVoices();
    const best = voices.find(v => v.lang.toLowerCase().startsWith(langCode) && /natural|google|samantha|premium/i.test(v.name))
              || voices.find(v => v.lang.toLowerCase().startsWith(langCode));
    if (best) utter.voice = best;
    setTimeout(() => window.speechSynthesis.speak(utter), 30);
  }

  async function speak(text, langCode = 'en', rate = 0.95) {
    const clean = String(text || '').trim();
    if (!clean) return;

    if (currentAudio) {
      currentAudio.pause();
      currentAudio = null;
    }
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();

    const tl = LANG_MAP[langCode] || 'en';
    const locale = LOCALE_MAP[tl] || 'en-US';

    // 1. Нативный TTS для Android (работает стабильно и 100% офлайн)
    const capTTS = window.Capacitor?.Plugins?.TextToSpeech;
    if (window.Capacitor?.isNativePlatform?.() && capTTS) {
      try {
        await capTTS.stop().catch(() => {});
        await capTTS.speak({ text: clean, lang: locale, rate, pitch: 1.0, volume: 1.0 });
        return;
      } catch {}
    }

    // 2. Онлайн-озвучка для веба (исправленный URL)
    if (clean.length <= 200 && navigator.onLine) {
      const url = `https://google.com{tl}&q=${encodeURIComponent(clean)}`;
      const audio = new Audio();
      audio.referrerPolicy = 'no-referrer';
      audio.src = url;
      audio.playbackRate = rate;
      currentAudio = audio;

      audio.play().catch(() => {
        fallbackBrowserTTS(clean, tl, rate);
      });
      return;
    }

    // 3. Офлайн-фоллбэк для браузера
    fallbackBrowserTTS(clean, tl, rate);
  }

  return { speak };
})();



})(window);

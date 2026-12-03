/**
 * LEXORA UI ENGINE v1.0
 * Единая шапка, переключатель языков, модальное окно Auth (Email + перенос WSU-XXXX)
 */
(function (global) {
  'use strict';

  // Защита от XSS при выводе любых данных из БД (ники, имена учителей, идеи)
  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  const LexoraUI = {
    esc,
    currentBundle: null,

    async init() {
      this.injectAuthModal();
      await this.renderLangSelector();
      await this.refreshAuthUI();
      this.bindAnalyticsClicks();

      // Фиксируем открытие страницы для DAU/MAU в админке
      if (window.Lexora?.Analytics) {
        window.Lexora.Analytics.track('page_view', { page: location.pathname.split('/').pop() || 'index.html' });
      }
    },

    /**
     * Встраивает переключатель изучаемого языка в элемент #lexoraLangBar (или в шапку)
     */
    async renderLangSelector() {
      const container = document.getElementById('lexoraLangBar');
      if (!container || !window.Lexora?.Content) return;

      const langs = await window.Lexora.Content.getAvailableLanguages();
      const active = window.Lexora.Content.getActiveTargetLang();

      container.innerHTML = `
        <select id="globalTargetLangSelect" aria-label="Изучаемый язык"
          style="padding:7px 12px; border-radius:10px; border:1px solid rgba(148,163,184,0.3); background:rgba(15,23,42,0.85); color:#f8fafc; font-weight:600; font-size:13px; cursor:pointer;">
          ${langs.map(l => `<option value="${esc(l.code)}" ${l.code === active ? 'selected' : ''}>${esc(l.flag_emoji)} ${esc(l.name_ru)}</option>`).join('')}
        </select>
      `;

      document.getElementById('globalTargetLangSelect').addEventListener('change', (e) => {
        window.Lexora.Content.setActiveTargetLang(e.target.value);
      });
    },

    /**
     * Обновляет кнопку профиля в шапке (#lexoraAuthBar)
     */
    async refreshAuthUI() {
      const bar = document.getElementById('lexoraAuthBar');
      if (!bar || !window.Lexora?.Auth) return;

      this.currentBundle = await window.Lexora.Auth.getCurrentUserBundle();
      if (this.currentBundle && this.currentBundle.profile) {
        const p = this.currentBundle.profile;
        const isOwner = this.currentBundle.roles.includes('owner');
        bar.innerHTML = `
          <a href="profile.html" style="padding:7px 13px; border-radius:10px; background:rgba(59,130,246,0.18); border:1px solid rgba(59,130,246,0.4); color:#93c5fd; font-weight:700; font-size:13px; text-decoration:none;">
            👤 ${esc(p.display_name || p.username)} (${esc(p.public_code || 'WSU')}) • ⚡${p.total_xp || 0}
          </a>
          ${isOwner ? '<a href="admin.html" style="padding:7px 11px; border-radius:10px; background:rgba(16,185,129,0.2); color:#6ee7b7; font-weight:700; font-size:12px; text-decoration:none;">OWNER</a>' : ''}
        `;
      } else {
        bar.innerHTML = `
          <button onclick="LexoraUI.openAuthModal('login')" style="padding:8px 15px; border-radius:10px; border:none; background:#3b82f6; color:#fff; font-weight:700; font-size:13px; cursor:pointer;">
            🔐 Войти / Регистрация
          </button>
        `;
      }
      window.dispatchEvent(new CustomEvent('lexora:authUpdated', { detail: this.currentBundle }));
    },
    injectAuthModal() {
      if (document.getElementById('lexoraGlobalAuthModal')) return;
      const modal = document.createElement('div');
      modal.id = 'lexoraGlobalAuthModal';
      modal.style.cssText = 'display:none; position:fixed; inset:0; background:rgba(2,6,23,0.8); z-index:9999; align-items:center; justify-content:center; padding:16px;';
      modal.innerHTML = `
        <div style="background:#131c31; border:1px solid #243252; border-radius:18px; max-width:430px; width:100%; padding:26px; color:#f1f5f9; position:relative; font-family:system-ui,sans-serif;">
          <button onclick="LexoraUI.closeAuthModal()" style="position:absolute; top:14px; right:16px; background:none; border:none; color:#94a3b8; font-size:20px; cursor:pointer;">✕</button>
          <div style="display:flex; gap:8px; margin-bottom:18px;">
            <button id="authTabLogin" onclick="LexoraUI.switchAuthTab('login')" style="flex:1; padding:9px; border-radius:9px; border:none; font-weight:700; cursor:pointer; background:#3b82f6; color:#fff;">Вход</button>
            <button id="authTabReg" onclick="LexoraUI.switchAuthTab('register')" style="flex:1; padding:9px; border-radius:9px; border:none; font-weight:700; cursor:pointer; background:#1e293b; color:#94a3b8;">Регистрация</button>
            <button id="authTabMig" onclick="LexoraUI.switchAuthTab('migrate')" style="flex:1; padding:9px; border-radius:9px; border:none; font-weight:700; cursor:pointer; background:#1e293b; color:#94a3b8;">Перенос WSU</button>
          </div>

          <form id="authFormLogin" onsubmit="LexoraUI.handleLogin(event)">
            <input type="email" id="lxLoginEmail" placeholder="Ваш Email" required style="width:100%; padding:11px; margin-bottom:10px; border-radius:10px; border:1px solid #334155; background:#090e1a; color:#fff; box-sizing:border-box;">
            <input type="password" id="lxLoginPass" placeholder="Пароль" required style="width:100%; padding:11px; margin-bottom:14px; border-radius:10px; border:1px solid #334155; background:#090e1a; color:#fff; box-sizing:border-box;">
            <button type="submit" style="width:100%; padding:12px; border-radius:10px; border:none; background:#3b82f6; color:#fff; font-weight:700; cursor:pointer;">Войти в аккаунт</button>
          </form>

          <form id="authFormReg" onsubmit="LexoraUI.handleRegister(event)" style="display:none;">
            <input type="text" id="lxRegName" placeholder="Ваше имя или никнейм" required style="width:100%; padding:11px; margin-bottom:10px; border-radius:10px; border:1px solid #334155; background:#090e1a; color:#fff; box-sizing:border-box;">
            <input type="email" id="lxRegEmail" placeholder="Ваш Email" required style="width:100%; padding:11px; margin-bottom:10px; border-radius:10px; border:1px solid #334155; background:#090e1a; color:#fff; box-sizing:border-box;">
            <input type="password" id="lxRegPass" placeholder="Придумайте пароль (от 6 символов)" minlength="6" required style="width:100%; padding:11px; margin-bottom:14px; border-radius:10px; border:1px solid #334155; background:#090e1a; color:#fff; box-sizing:border-box;">
            <button type="submit" style="width:100%; padding:12px; border-radius:10px; border:none; background:#10b981; color:#fff; font-weight:700; cursor:pointer;">Создать единый профиль Lexora</button>
          </form>

          <form id="authFormMig" onsubmit="LexoraUI.handleMigrate(event)" style="display:none;">
            <p style="font-size:13px; color:#94a3b8; margin-bottom:12px;">Сначала войдите в новый Email-аккаунт, а затем введите старый ID из приложения, чтобы перенести весь опыт (XP) и победы.</p>
            <input type="text" id="lxMigId" placeholder="Старый ID (например, WSU-4821)" required style="width:100%; padding:11px; margin-bottom:10px; border-radius:10px; border:1px solid #334155; background:#090e1a; color:#fff; box-sizing:border-box;">
            <input type="password" id="lxMigPin" placeholder="Старый PIN-код профиля" required style="width:100%; padding:11px; margin-bottom:14px; border-radius:10px; border:1px solid #334155; background:#090e1a; color:#fff; box-sizing:border-box;">
            <button type="submit" style="width:100%; padding:12px; border-radius:10px; border:none; background:#8b5cf6; color:#fff; font-weight:700; cursor:pointer;">Перенести прогресс в новый аккаунт</button>
          </form>

          <div id="lxAuthMsg" style="margin-top:12px; font-size:13px; color:#38bdf8;"></div>
        </div>
      `;
      document.body.appendChild(modal);
    },

    openAuthModal(tab = 'login') {
      document.getElementById('lexoraGlobalAuthModal').style.display = 'flex';
      this.switchAuthTab(tab);
    },

    closeAuthModal() {
      document.getElementById('lexoraGlobalAuthModal').style.display = 'none';
    },

    switchAuthTab(tab) {
      ['Login', 'Reg', 'Mig'].forEach(t => {
        const isMatch = (t === 'Login' && tab === 'login') || (t === 'Reg' && tab === 'register') || (t === 'Mig' && tab === 'migrate');
        document.getElementById('authForm' + t).style.display = isMatch ? 'block' : 'none';
        const btn = document.getElementById('authTab' + t);
        btn.style.background = isMatch ? '#3b82f6' : '#1e293b';
        btn.style.color = isMatch ? '#fff' : '#94a3b8';
      });
      document.getElementById('lxAuthMsg').textContent = '';
    },

    async handleLogin(e) {
      e.preventDefault();
      const msg = document.getElementById('lxAuthMsg');
      msg.textContent = 'Входим...';
      try {
        await window.Lexora.Auth.signIn(document.getElementById('lxLoginEmail').value.trim(), document.getElementById('lxLoginPass').value);
        await this.refreshAuthUI();
        this.closeAuthModal();
      } catch (err) { msg.style.color = '#f87171'; msg.textContent = err.message; }
    },

        async handleRegister(e) {
      e.preventDefault();
      const msg = document.getElementById('lxAuthMsg');
      msg.style.color = '#38bdf8';
      msg.textContent = 'Создаём профиль...';
      try {
        const name = document.getElementById('lxRegName').value.trim();
        const data = await window.Lexora.Auth.signUp({
          email: document.getElementById('lxRegEmail').value.trim(),
          password: document.getElementById('lxRegPass').value,
          username: name.toLowerCase().replace(/[^a-z0-9_]/g, '') || 'user_' + Date.now(),
          displayName: name,
          targetLang: window.Lexora.Content.getActiveTargetLang()
        });
        await this.refreshAuthUI();
        if (data?.access_token) {
          this.closeAuthModal();
        } else {
          msg.style.color = '#34d399';
          msg.textContent = '✅ Профиль создан! Проверьте почту для подтверждения или войдите.';
        }
      } catch (err) { msg.style.color = '#f87171'; msg.textContent = err.message; }
    },


    async handleMigrate(e) {
      e.preventDefault();
      const msg = document.getElementById('lxAuthMsg');
      msg.textContent = 'Переносим данные...';
      try {
        const res = await window.Lexora.Auth.migrateLegacyAccount(
          document.getElementById('lxMigId').value,
          document.getElementById('lxMigPin').value
        );
        if (!res?.success) throw new Error(res?.error || 'Ошибка переноса');
        msg.style.color = '#34d399';
        msg.textContent = `🎉 Успешно! Перенесено +${res.migrated_xp} XP из профиля ${res.nickname}!`;
        await this.refreshAuthUI();
      } catch (err) { msg.style.color = '#f87171'; msg.textContent = err.message; }
    },

    bindAnalyticsClicks() {
      document.addEventListener('click', (e) => {
        const trackEl = e.target.closest('[data-track-store]');
        if (trackEl && window.Lexora?.Analytics) {
          window.Lexora.Analytics.track('apk_download_click', { store: trackEl.getAttribute('data-track-store') });
        }
      });
    }
  };

  global.LexoraUI = LexoraUI;
})(window);

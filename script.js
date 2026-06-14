/**
 * Community Board — script.js
 * Data is persisted using window.storage (cloud artifact DB).
 * Falls back to localStorage when running outside Claude's artifact environment.
 */

(async function () {
  const MAX_VOLUNTEERS = 25;
  const DB_KEY         = 'communityboard_activities';
  let activities       = [];
  let pendingDeleteId  = null;

  /* ── DOM ELEMENTS ── */
  const listEl      = document.getElementById('activityList');
  const formError   = document.getElementById('formError');
  const overlay     = document.getElementById('deleteOverlay');
  const modalTitle  = document.getElementById('modalTitle');
  const dbStatus    = document.getElementById('dbStatus');

  /* ══════════════════════════════════════
     DATABASE — window.storage (cloud) with localStorage fallback
  ══════════════════════════════════════ */
  const DB = {
    async load() {
      try {
        if (window.storage) {
          const r = await window.storage.get(DB_KEY);
          return r ? JSON.parse(r.value) : [];
        }
        return JSON.parse(localStorage.getItem(DB_KEY)) || [];
      } catch (e) {
        return [];
      }
    },
    async save(data) {
      try {
        if (window.storage) {
          await window.storage.set(DB_KEY, JSON.stringify(data));
        } else {
          localStorage.setItem(DB_KEY, JSON.stringify(data));
        }
        const time = new Date().toLocaleTimeString('en-US');
        dbStatus.textContent = `✅ Saved to database — ${time}`;
      } catch (e) {
        dbStatus.textContent = '⚠️ Failed to save to database';
      }
    }
  };

  /* ══════════════════════════════════════
     NAVBAR & CLOCK
  ══════════════════════════════════════ */
  window.navigate = function (target) {
    ['home', 'add', 'list'].forEach(id => {
      document.getElementById('nav-' + id).classList.toggle('aktif', id === target);
    });
    if (target === 'add') {
      document.getElementById('section-add').scrollIntoView({ behavior: 'smooth', block: 'start' });
      setTimeout(() => document.getElementById('title').focus(), 400);
    } else if (target === 'list') {
      document.getElementById('section-list').scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  (function clock() {
    const el = document.getElementById('navClock');
    function tick() {
      el.textContent = new Date().toLocaleString('en-US', {
        weekday: 'short', day: 'numeric', month: 'short',
        year: 'numeric', hour: '2-digit', minute: '2-digit'
      });
    }
    tick();
    setInterval(tick, 30000);
  })();

  // Highlight active nav on scroll
  window.addEventListener('scroll', () => {
    const addTop  = document.getElementById('section-add').getBoundingClientRect().top;
    const listTop = document.getElementById('section-list').getBoundingClientRect().top;
    let active = 'home';
    if (listTop <= 120)      active = 'list';
    else if (addTop <= 120)  active = 'add';
    ['home', 'add', 'list'].forEach(id => {
      document.getElementById('nav-' + id).classList.toggle('aktif', id === active);
    });
  }, { passive: true });

  /* ══════════════════════════════════════
     UTILITIES
  ══════════════════════════════════════ */
  function esc(str) {
    return String(str).replace(/[&<>"']/g, m => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]
    ));
  }

  function formatDate(iso) {
    const d = new Date(iso);
    if (isNaN(d)) return iso;
    return d.toLocaleString('en-US', {
      weekday: 'long', day: 'numeric', month: 'long',
      year: 'numeric', hour: '2-digit', minute: '2-digit'
    });
  }

  function updateBadge() {
    document.getElementById('activityBadge').textContent = activities.length;
  }

  /* ══════════════════════════════════════
     RENDER CARDS
  ══════════════════════════════════════ */
  function render() {
    listEl.innerHTML = '';
    if (!activities.length) {
      listEl.innerHTML = '<p class="kosong">No activities yet. Be the first to post one!</p>';
      return;
    }

    const sorted = activities.slice().sort((a, b) => new Date(a.datetime) - new Date(b.datetime));

    sorted.forEach(item => {
      const effTarget = Math.min(item.target, MAX_VOLUNTEERS);
      const percent   = Math.min(100, Math.round(item.volunteers.length / effTarget * 100));
      const full      = item.volunteers.length >= effTarget;

      const card = document.createElement('div');
      card.className  = 'catatan';
      card.dataset.id = item.id;

      card.innerHTML = `
        <h3>${esc(item.title)}</h3>
        <div class="info">📅 ${formatDate(item.datetime)}</div>
        <div class="info">📍 ${esc(item.location)}</div>
        ${item.description ? `<div class="desk">${esc(item.description)}</div>` : ''}
        <div class="prog-wrap">
          <div class="prog-bar" style="width:${percent}%"></div>
        </div>
        <div class="prog-label">${item.volunteers.length} / ${effTarget} volunteers (${percent}%)</div>
        ${item.volunteers.length
          ? `<div class="relawan-list">👥 Joined: ${item.volunteers.map(esc).join(', ')}</div>`
          : ''}
        <div class="aksi-kartu">
          ${full
            ? `<button class="btn btn-sm" style="background:#999;color:#fff;cursor:default" disabled>Slots Full ✅</button>`
            : `<button class="btn btn-green btn-sm js-open-signup">✏️ Sign Up as Volunteer</button>`}
          <button class="btn btn-red btn-sm js-delete">🗑 Delete</button>
        </div>

        <!-- Volunteer Sign-Up Panel -->
        <div class="panel-relawan" id="panel-${esc(item.id)}">
          <p>Enter your name to join this activity:</p>
          <input type="text" class="input-name" placeholder="Your full name…" maxlength="80">
          <div class="baris-btn">
            <button class="btn btn-green btn-sm js-save-volunteer">✔ Sign Me Up</button>
            <button class="btn btn-gray btn-sm js-close-panel">✖ Cancel</button>
          </div>
          <div class="err js-err-volunteer"></div>
        </div>
      `;

      listEl.appendChild(card);
    });
  }

  /* ══════════════════════════════════════
     ADD ACTIVITY
  ══════════════════════════════════════ */
  document.getElementById('btnAdd').addEventListener('click', async () => {
    formError.textContent = '';
    const title       = document.getElementById('title').value.trim();
    const datetime    = document.getElementById('datetime').value;
    const location    = document.getElementById('location').value.trim();
    const targetV     = document.getElementById('target').value;
    const target      = parseInt(targetV, 10);
    const description = document.getElementById('description').value.trim();

    if (!title)                                { formError.textContent = '⚠ Activity name is required.'; return; }
    if (!datetime)                             { formError.textContent = '⚠ Date & time is required.'; return; }
    if (!location)                             { formError.textContent = '⚠ Location is required.'; return; }
    if (!targetV || isNaN(target) || target < 1) { formError.textContent = '⚠ Volunteer target must be at least 1.'; return; }
    if (target > MAX_VOLUNTEERS)               { formError.textContent = `⚠ Volunteer target cannot exceed ${MAX_VOLUNTEERS}.`; return; }

    activities.push({
      id: Date.now().toString(),
      title, datetime, location, target, description,
      volunteers: []
    });

    await DB.save(activities);
    ['title', 'datetime', 'location', 'target', 'description'].forEach(id => {
      document.getElementById(id).value = '';
    });
    render();
    updateBadge();
  });

  /* ══════════════════════════════════════
     CARD ACTIONS (event delegation)
  ══════════════════════════════════════ */
  listEl.addEventListener('click', async e => {
    const card = e.target.closest('.catatan');
    if (!card) return;
    const id   = card.dataset.id;
    const item = activities.find(a => a.id === id);

    /* Open sign-up panel */
    if (e.target.classList.contains('js-open-signup')) {
      document.querySelectorAll('.panel-relawan.aktif').forEach(p => p.classList.remove('aktif'));
      const panel = card.querySelector('.panel-relawan');
      panel.classList.add('aktif');
      panel.querySelector('.input-name').focus();
      return;
    }

    /* Save volunteer name */
    if (e.target.classList.contains('js-save-volunteer')) {
      const panel  = card.querySelector('.panel-relawan');
      const input  = panel.querySelector('.input-name');
      const errEl  = panel.querySelector('.js-err-volunteer');
      const name   = input.value.trim();
      const eff    = Math.min(item.target, MAX_VOLUNTEERS);
      errEl.textContent = '';

      if (!name)                                         { errEl.textContent = '⚠ Name cannot be empty.'; return; }
      if (!item || item.volunteers.length >= eff)        { errEl.textContent = '⚠ All volunteer slots are full.'; return; }
      if (item.volunteers.map(v => v.toLowerCase()).includes(name.toLowerCase()))
                                                         { errEl.textContent = '⚠ This name is already registered.'; return; }

      item.volunteers.push(name);
      await DB.save(activities);
      render();
      return;
    }

    /* Close sign-up panel */
    if (e.target.classList.contains('js-close-panel')) {
      const panel = card.querySelector('.panel-relawan');
      panel.classList.remove('aktif');
      panel.querySelector('.input-name').value = '';
      panel.querySelector('.js-err-volunteer').textContent = '';
      return;
    }

    /* Delete activity */
    if (e.target.classList.contains('js-delete')) {
      if (!item) return;
      pendingDeleteId = id;
      modalTitle.textContent = `"${item.title}"`;
      overlay.classList.add('aktif');
      return;
    }
  });

  /* ══════════════════════════════════════
     DELETE MODAL
  ══════════════════════════════════════ */
  document.getElementById('btnConfirmDelete').addEventListener('click', async () => {
    if (pendingDeleteId) activities = activities.filter(a => a.id !== pendingDeleteId);
    await DB.save(activities);
    pendingDeleteId = null;
    overlay.classList.remove('aktif');
    render();
    updateBadge();
  });

  document.getElementById('btnCancelDelete').addEventListener('click', () => {
    pendingDeleteId = null;
    overlay.classList.remove('aktif');
  });

  overlay.addEventListener('click', e => {
    if (e.target === overlay) {
      pendingDeleteId = null;
      overlay.classList.remove('aktif');
    }
  });

  /* ══════════════════════════════════════
     INIT — load data from database
  ══════════════════════════════════════ */
  activities = await DB.load();
  dbStatus.textContent = activities.length
    ? `✅ ${activities.length} ${activities.length === 1 ? 'activity' : 'activities'} loaded from database`
    : '📭 Database is empty — ready to receive new activities';
  render();
  updateBadge();

})();
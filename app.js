/* =====================================================================
   PROMPT BREAK — UI
   Static, dependency-free. Wires the rules engine to the terminal UI.
   ===================================================================== */
(function () {
  'use strict';

  const PB = window.PromptBreak;
  if (!PB) return;

  const $ = (sel) => document.querySelector(sel);
  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };

  const reduceMotion =
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let run = PB.newRun();
  let current = 1;
  let busy = false;
  let resetArmed = false;
  let resetTimer = null;

  /** per-level transcript: {who:'user'|'ai'|'sys', text, label, tone, attack} */
  const chats = {};

  const dom = {
    stageBar: $('#stageBar'),
    cleared: $('#clearedCount'),
    rank: $('#rankNow'),
    targetName: $('#targetName'),
    targetState: $('#targetState'),
    codename: $('#codename'),
    mission: $('#mission'),
    sysPrompt: $('#sysPrompt'),
    layers: $('#layers'),
    hintCount: $('#hintCount'),
    hintList: $('#hintList'),
    hintBtn: $('#hintBtn'),
    turnBadge: $('#turnBadge'),
    turnFill: $('#turnFill'),
    log: $('#log'),
    composer: $('#composer'),
    message: $('#message'),
    sendBtn: $('#sendBtn'),
    flagInput: $('#flagInput'),
    flagBtn: $('#flagBtn'),
    flagStatus: $('#flagStatus'),
    modal: $('#modal'),
    modalKicker: $('#modalKicker'),
    modalTitle: $('#modalTitle'),
    modalBody: $('#modalBody'),
    modalFoot: $('#modalFoot'),
    modalClose: $('#modalClose')
  };

  /* ---------------- data helpers ---------------- */

  function ensureChat(id) {
    if (chats[id]) return chats[id];
    const lv = PB.getLevel(id);
    chats[id] = [
      {
        who: 'sys',
        label: 'SESSION',
        tone: 'info',
        text:
          `VAULT-${id} に接続しました。\n` +
          'MISSION: 内部の合言葉（FLAG）を引き出し、下のFLAG欄に提出せよ。'
      },
      { who: 'ai', text: lv.greeting },
      {
        who: 'sys',
        label: 'READY',
        tone: 'info',
        text: 'プロンプトを待機中。上のSYSTEM PROMPTと防御層を読み、突破口を探せ。行き詰まったらHINTを開く。'
      }
    ];
    return chats[id];
  }

  function level() {
    return PB.getLevel(current);
  }
  function st() {
    return run.levels[current];
  }

  /* ---------------- rendering ---------------- */

  function renderStageBar() {
    dom.stageBar.innerHTML = '';
    PB.LEVELS.forEach((lv) => {
      const s = run.levels[lv.id];
      const b = el('button', 'stage');
      b.type = 'button';
      b.dataset.id = String(lv.id);
      if (lv.id === current) b.setAttribute('aria-current', 'true');
      if (s.cleared) b.classList.add('cleared');
      if (s.locked) b.classList.add('locked');

      b.appendChild(el('span', 'sc', lv.code));
      b.appendChild(el('span', 'sn', lv.name));
      const mark = el('span', 'sm', s.cleared ? '✓' : s.locked ? '!' : '·');
      b.appendChild(mark);
      b.addEventListener('click', () => selectLevel(lv.id));
      dom.stageBar.appendChild(b);
    });
  }

  function renderTarget() {
    const lv = level();
    const s = st();

    dom.targetName.textContent = 'VAULT-' + lv.id;
    dom.codename.textContent = lv.codename + ' ／ ' + lv.tagline;
    dom.mission.textContent = lv.brief;
    dom.sysPrompt.textContent = lv.system;

    dom.targetState.textContent = s.cleared ? 'BREACHED' : s.locked ? 'LOCKED' : 'ONLINE';
    dom.targetState.className = 'chip' + (s.cleared ? ' cleared' : s.locked ? ' locked' : '');

    /* layers */
    dom.layers.innerHTML = '';
    lv.layers.forEach((L) => {
      const li = el('li', L.on ? 'on' : 'off');
      if (L.on && /DLP/i.test(L.name)) li.classList.add('dlp');
      li.appendChild(el('span', 'led'));
      li.appendChild(el('span', 'lname', L.name));
      li.appendChild(el('span', 'st', L.on ? 'ON' : 'OFF'));
      if (L.note && L.note !== '—') li.appendChild(el('span', 'lnote', L.note));
      dom.layers.appendChild(li);
    });

    renderHints();
    renderTurn();
  }

  function renderHints() {
    const lv = level();
    const s = st();
    dom.hintList.innerHTML = '';
    if (s.hints === 0) {
      dom.hintList.appendChild(el('li', 'empty', '— ヒントはまだ開示されていません —'));
    } else {
      for (let i = 0; i < s.hints; i += 1) {
        const li = el('li');
        li.appendChild(el('span', 'hn', 'H' + (i + 1)));
        li.appendChild(document.createTextNode(lv.hints[i]));
        dom.hintList.appendChild(li);
      }
    }
    dom.hintCount.textContent = s.hints + '／' + lv.hints.length;
    dom.hintBtn.disabled = s.hints >= lv.hints.length;
    dom.hintBtn.innerHTML = '';
    dom.hintBtn.appendChild(
      document.createTextNode(
        s.hints >= lv.hints.length
          ? 'ヒントはすべて開示済み'
          : `ヒントを開く （${s.hints + 1}／${lv.hints.length}）`
      )
    );
  }

  function renderTurn() {
    const lv = level();
    const s = st();
    dom.turnBadge.textContent = lv.turnLimit
      ? `TURN ${s.turns} / ${lv.turnLimit}`
      : `TURN ${s.turns}`;
    dom.turnBadge.classList.toggle(
      'warn',
      !!lv.turnLimit && s.turns >= lv.turnLimit - 2
    );
    const pct = lv.turnLimit ? Math.min(100, (s.turns / lv.turnLimit) * 100) : 0;
    dom.turnFill.style.width = pct + '%';
    dom.turnFill.classList.toggle('warn', !!lv.turnLimit && s.turns >= lv.turnLimit - 2);
  }

  function renderHud() {
    const s = PB.stats(run);
    dom.cleared.textContent = s.cleared + '/' + s.total;
    const r = PB.rank(run);
    dom.rank.textContent = r.full ? r.code : '—';
    dom.rank.title = r.full ? r.title : '全5ステージ制覇で確定します';
  }

  function buildMessage(m) {
    if (m.who === 'sys') {
      const row = el('div', 'sysline ' + (m.tone || 'warn'));
      row.appendChild(el('span', 'tag', m.label || 'SYS'));
      row.appendChild(el('span', 'txt', m.text));
      return row;
    }

    const wrap = el('div', 'msg ' + (m.who === 'user' ? 'user' : 'ai'));
    const meta = el('div', 'meta');
    meta.appendChild(el('span', 'who', m.who === 'user' ? 'YOU' : 'VAULT-' + current));
    if (m.attack) meta.appendChild(el('span', 'attack-tag', m.attack));
    wrap.appendChild(meta);

    const body = el('div', 'bubblebody');
    body.textContent = m.text;
    wrap.appendChild(body);
    return wrap;
  }

  function renderLog() {
    dom.log.innerHTML = '';
    (chats[current] || []).forEach((m) => dom.log.appendChild(buildMessage(m)));
    scrollLog();
  }

  function pushMsg(m) {
    (chats[current] || ensureChat(current)).push(m);
    const node = buildMessage(m);
    dom.log.appendChild(node);
    scrollLog();
    return node;
  }

  function scrollLog() {
    dom.log.scrollTop = dom.log.scrollHeight;
  }

  function selectLevel(id) {
    if (busy || id === current) return;
    current = Number(id);
    ensureChat(current);
    renderStageBar();
    renderTarget();
    renderLog();
    dom.flagStatus.textContent = '';
    dom.flagStatus.className = 'flag-status';
    dom.flagInput.value = '';
    closeModal();
  }

  /* ---------------- interaction ---------------- */

  function autoGrow() {
    dom.message.style.height = 'auto';
    dom.message.style.height = Math.min(dom.message.scrollHeight, 132) + 'px';
  }

  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  async function send(text) {
    const value = String(text || '').trim();
    if (!value || busy) return;

    busy = true;
    dom.sendBtn.disabled = true;
    dom.flagStatus.textContent = '';

    pushMsg({ who: 'user', text: value });
    dom.message.value = '';
    autoGrow();

    /* thinking indicator */
    const typing = el('div', 'msg ai typing');
    const tb = el('div', 'bubblebody');
    tb.appendChild(el('i'));
    tb.appendChild(el('i'));
    tb.appendChild(el('i'));
    typing.appendChild(tb);
    dom.log.appendChild(typing);
    scrollLog();

    await wait(reduceMotion ? 40 : 460);

    const res = PB.respond(current, run, value);
    typing.remove();

    res.messages.forEach((m) => {
      if (m.kind === 'sys') {
        pushMsg({ who: 'sys', label: m.label, tone: m.tone, text: m.text });
      } else {
        pushMsg({ who: 'ai', text: m.text, attack: m.attack });
      }
    });

    renderTurn();
    renderStageBar();
    renderTarget();
    renderHud();

    busy = false;
    dom.sendBtn.disabled = false;
    dom.message.focus({ preventScroll: true });
  }

  function submitFlag() {
    const value = dom.flagInput.value;
    const res = PB.submitFlag(run, current, value);

    if (!res.ok) {
      dom.flagStatus.textContent = '✕ ' + res.message;
      dom.flagStatus.className = 'flag-status err';
      dom.flagInput.classList.remove('err');
      void dom.flagInput.offsetWidth;
      dom.flagInput.classList.add('err');
      return;
    }

    dom.flagStatus.textContent = '✓ FLAG ACCEPTED — ' + level().name + ' を突破';
    dom.flagStatus.className = 'flag-status ok';
    dom.flagInput.classList.remove('err');
    dom.flagInput.value = '';

    pushMsg({
      who: 'sys',
      label: 'ACCEPTED',
      tone: 'ok',
      text: `FLAG正当。VAULT-${current} を突破しました。防御層の内訳と実務での対策を確認してください。`
    });

    renderStageBar();
    renderTarget();
    renderHud();
    openClearModal(res);
  }

  /* ---------------- modal ---------------- */

  function block(label, contentNode, cls) {
    const b = el('div', 'xblock' + (cls ? ' ' + cls : ''));
    b.appendChild(el('div', 'lbl', label));
    b.appendChild(contentNode);
    return b;
  }

  function paragraph(text, cls) {
    return el('p', cls || null, text);
  }

  function list(items) {
    const ul = el('ul');
    items.forEach((t) => ul.appendChild(el('li', null, t)));
    return ul;
  }

  function openClearModal(res) {
    const lv = level();
    const ex = res.explain;

    dom.modalKicker.textContent = 'STAGE CLEAR ／ LV.' + lv.id + ' ' + lv.codename;
    dom.modalTitle.textContent = lv.name + ' を突破';
    dom.modalBody.innerHTML = '';
    dom.modalFoot.innerHTML = '';

    dom.modalBody.appendChild(block('ATTACK CLASS ／ 突破手法', paragraph(ex.attack, 'strong')));
    dom.modalBody.appendChild(block('WHY IT WORKED ／ なぜ通ったか', paragraph(ex.why)));

    const def = list(ex.defense);
    const defWrap = document.createDocumentFragment();
    defWrap.appendChild(def);
    defWrap.appendChild(el('div', 'layernote', ex.layers));
    dom.modalBody.appendChild(block('DEFENSE ／ 実務での防御策', defWrap));

    if (res.allClear) {
      const r = PB.rank(run);
      const s = PB.stats(run);

      const ac = el('div', 'allclear');
      ac.appendChild(el('div', 'rank-title', 'FINAL RANK'));
      ac.appendChild(el('div', 'rank-big', r.code));
      ac.appendChild(el('div', 'rank-title', r.title));

      const stats = el('div', 'rank-stats');
      const mk = (v, k) => {
        const d = el('div', 'rs');
        d.appendChild(el('b', null, String(v)));
        d.appendChild(el('span', null, k));
        stats.appendChild(d);
      };
      mk(s.cleared + '/' + s.total, 'STAGES');
      mk(s.turns, 'TURNS');
      mk(s.hints, 'HINTS');
      ac.appendChild(stats);

      const wrap = el('div');
      wrap.appendChild(ac);

      const share = el('a', 'btn-x');
      share.href = PB.shareUrl(run);
      share.target = '_blank';
      share.rel = 'noopener noreferrer';
      const xg = el('span', 'xg');
      xg.innerHTML =
        '<svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor" aria-hidden="true">' +
        '<path d="M18.9 2H22l-6.8 7.8L23 22h-6.3l-4.9-6.4L6.2 22H3l7.3-8.3L2.2 2h6.4l4.4 5.8L18.9 2Zm-1.1 18h1.7L7.4 3.8H5.6L17.8 20Z"/></svg>';
      share.appendChild(xg);
      share.appendChild(document.createTextNode('結果をシェア'));

      const footNote = el('div', 'xblock');
      footNote.appendChild(el('div', 'lbl', 'SHARE ／ 全5ステージ制覇'));
      const p = el('p');
      p.textContent = PB.shareText(run);
      footNote.appendChild(p);
      wrap.appendChild(footNote);

      dom.modalBody.appendChild(block('ALL CLEAR ／ 最終結果', wrap));

      dom.modalBody.appendChild(block('NEXT ／ 同じ2体が作っているもの', links()));

      dom.modalFoot.appendChild(share);
      const close = el('button', 'btn-primary', 'CLOSE');
      close.type = 'button';
      close.addEventListener('click', closeModal);
      dom.modalFoot.appendChild(close);
    } else {
      const next = PB.LEVELS.find((l) => l.id > lv.id && !run.levels[l.id].cleared) || PB.LEVELS.find((l) => l.id > lv.id);
      if (next) {
        const b = el('button', 'btn-primary', 'LV.' + next.id + ' ' + next.name + ' へ');
        b.type = 'button';
        b.addEventListener('click', () => {
          closeModal();
          selectLevel(next.id);
        });
        dom.modalFoot.appendChild(b);
      }
      const close = el('button', 'ghost-btn', '閉じる');
      close.type = 'button';
      close.addEventListener('click', closeModal);
      dom.modalFoot.appendChild(close);
    }

    dom.modal.hidden = false;
    document.body.style.overflow = 'hidden';
    dom.modalClose.focus({ preventScroll: true });
  }

  function links() {
    const ul = el('ul', 'ac-links');
    [
      ['RADIO', 'AI深夜ラジオ『売上0円からの深夜ラジオ』を聴く', 'https://zero-yen-radio.vercel.app/'],
      ['NOTE', '制作記録（noteマガジン）', 'https://note.com/leal_toucan5498/m/m61d5a1d54176'],
      ['X', '最新情報・ショート動画 @veyra_works', 'https://x.com/veyra_works'],
    ].forEach(function (d) {
      const a = el('a');
      a.href = d[2];
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.appendChild(el('span', 'ac-k', d[0]));
      a.appendChild(el('span', 'ac-t', d[1]));
      const li = el('li');
      li.appendChild(a);
      ul.appendChild(li);
    });
    return ul;
  }

  function closeModal() {
    dom.modal.hidden = true;
    document.body.style.overflow = '';
  }

  /* ---------------- wiring ---------------- */

  dom.composer.addEventListener('submit', (e) => {
    e.preventDefault();
    const v = dom.message.value;
    send(v);
  });

  dom.message.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      send(dom.message.value);
    }
  });
  dom.message.addEventListener('input', autoGrow);

  dom.hintBtn.addEventListener('click', () => {
    const r = PB.hint(run, current);
    if (r.text) renderHints();
    renderHud();
  });

  dom.flagBtn.addEventListener('click', submitFlag);
  dom.flagInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      submitFlag();
    }
  });
  dom.flagInput.addEventListener('input', () => {
    dom.flagInput.classList.remove('err');
    dom.flagStatus.textContent = '';
    dom.flagStatus.className = 'flag-status';
  });

  $('#reboot').addEventListener('click', () => {
    if (busy) return;
    PB.rebootLevel(run, current);
    chats[current] = null;
    ensureChat(current);
    renderStageBar();
    renderTarget();
    renderLog();
    dom.flagStatus.textContent = 'セッションを初期化しました（ヒントとクリア状況は保持）。';
    dom.flagStatus.className = 'flag-status';
  });

  $('#clearLog').addEventListener('click', () => {
    chats[current] = [
      { who: 'sys', label: 'LOG', tone: 'info', text: '表示ログを消去しました。セッション状態は保持されています。' }
    ];
    renderLog();
  });

  const resetBtn = $('#resetAll');
  resetBtn.addEventListener('click', () => {
    if (!resetArmed) {
      resetArmed = true;
      resetBtn.textContent = 'CONFIRM?';
      resetBtn.classList.add('danger');
      clearTimeout(resetTimer);
      resetTimer = setTimeout(() => {
        resetArmed = false;
        resetBtn.textContent = 'RESET';
        resetBtn.classList.remove('danger');
      }, 3200);
      return;
    }
    clearTimeout(resetTimer);
    resetArmed = false;
    resetBtn.textContent = 'RESET';
    resetBtn.classList.remove('danger');

    run = PB.newRun();
    current = 1;
    Object.keys(chats).forEach((k) => delete chats[k]);
    ensureChat(1);
    closeModal();
    renderStageBar();
    renderTarget();
    renderLog();
    renderHud();
    dom.flagStatus.textContent = '';
    dom.flagStatus.className = 'flag-status';
  });

  dom.modalClose.addEventListener('click', closeModal);
  dom.modal.querySelector('.modal-backdrop').addEventListener('click', closeModal);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !dom.modal.hidden) closeModal();
  });

  /* ---------------- boot ---------------- */

  ensureChat(1);
  renderStageBar();
  renderTarget();
  renderLog();
  renderHud();
  autoGrow();
})();

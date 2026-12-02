// Compass: the AI research coach drawer (floating button + right-side panel).
import { api } from '../../api.js';
import { esc, icon, md, toast, confirmDialog, busy } from '../../ui.js';
import { fmtTime } from './common.js';

const GENERAL_STARTERS = [
  'How do I turn a broad interest into a research question?',
  'What makes a research question answerable?',
  'Help me plan my week of research work',
];
const MODULE_STARTERS = [
  "Help me understand this module's deliverable",
  'Give feedback on my draft',
  'What should I search for?',
];

export function mountCompass(main, { moduleId = null, title = '', getUploads = () => [], beforeSend = null } = {}) {
  const host = document.createElement('div');
  host.className = 's-compass';
  host.innerHTML = `
    <button class="s-fab" type="button" aria-haspopup="dialog" aria-expanded="false" aria-label="Ask Compass" title="Ask Compass">${icon('compass')}<span>Ask Compass</span></button>
    <div class="s-drawer-backdrop" hidden></div>
    <aside class="s-drawer" role="dialog" aria-modal="false" aria-labelledby="compass-h" hidden>
      <header class="s-drawer-head">
        <span class="s-drawer-logo">${icon('compass')}</span>
        <div class="s-drawer-title"><h2 id="compass-h">Compass</h2><span class="s-drawer-ctx">${esc(title || 'Your research coach')}</span></div>
        <span class="s-usage" data-usage title="Questions used today"></span>
        <button class="icon-btn" type="button" data-close aria-label="Close Compass">${icon('x')}</button>
      </header>
      <div class="notice info s-clearnote">${icon('alert')}<div><strong>This chat is cleared when you close Compass.</strong> Download it to keep a copy, and use <em>Load saved chat</em> next time to continue. Compass keeps only a short memory of your project.
        <div class="row" style="margin-top:.5rem"><button type="button" class="btn btn-ghost btn-sm" data-dl>${icon('download')} Download chat</button>
        <button type="button" class="btn btn-ghost btn-sm" data-load>${icon('upload')} Load saved chat</button><input type="file" accept=".txt,text/plain" data-load-file hidden></div></div></div>
      <p class="s-memnote">${icon('clock')}<span>Compass remembers a short summary of your project</span>
        <span class="s-tip"><button type="button" class="s-tip-btn" aria-label="How Compass memory works" aria-describedby="compass-mem-tip">?</button>
        <span class="s-tip-txt" role="tooltip" id="compass-mem-tip">Compass keeps a short note of your last 15 steps, such as questions you asked, versions you submitted and reviewer decisions, so its advice stays consistent. Only Compass uses it, and older notes drop off automatically.</span></span></p>
      <details class="s-mem" data-mem hidden>
        <summary><span class="s-mem-ico">${icon('book')}</span><span class="s-mem-t">What Compass remembers about your project</span>${icon('chevron-down', 's-mem-chev')}</summary>
        <div class="s-mem-body" data-mem-body></div>
      </details>
      <div class="s-chat" data-chat aria-live="polite"></div>
      <div class="s-chat-files" data-files hidden></div>
      <form class="s-chat-form" data-form>
        <label class="sr-only" for="compass-input">Your question for Compass</label>
        <div class="s-chat-input">
          <textarea id="compass-input" rows="2" maxlength="4000" placeholder="Ask about your module, your idea, or your draft..."></textarea>
          <button class="btn btn-primary s-send" type="submit" aria-label="Send">${icon('send')}</button>
        </div>
        <p class="s-chat-note">${icon('shield')} Compass coaches you; it won't write your submission for you.<span class="s-kbd-hint"> <span class="s-kbd">Enter</span> sends, <span class="s-kbd">Shift + Enter</span> adds a new line.</span></p>
      </form>
    </aside>`;
  main.appendChild(host);

  const fab = host.querySelector('.s-fab');
  const drawer = host.querySelector('.s-drawer');
  const backdrop = host.querySelector('.s-drawer-backdrop');
  const chat = host.querySelector('[data-chat]');
  const filesEl = host.querySelector('[data-files]');
  const form = host.querySelector('[data-form]');
  const input = host.querySelector('textarea');
  const usageEl = host.querySelector('[data-usage]');
  const sendBtn = host.querySelector('.s-send');
  let shown = 0; let loaded = false; let sending = false; let messages = []; let usage = null;
  const picked = new Set();

  const setUsage = (used, limit) => {
    usage = { used: Number(used) || 0, limit: Number(limit) || 0 };
    usageEl.textContent = `${usage.used} / ${usage.limit} questions today`;
    usageEl.classList.toggle('is-out', usage.limit > 0 && usage.used >= usage.limit);
  };

  const bubble = (m, i) => `<div class="s-msg s-msg-${m.role}${i >= shown ? ' is-new' : ''}">
      ${m.role === 'assistant' ? `<span class="s-msg-av">${icon('compass')}</span>` : ''}
      <div class="s-msg-bubble">${m.role === 'assistant' ? md(m.content) : `<p>${esc(m.content).replace(/\n/g, '<br>')}</p>`}
        ${m.created_at ? `<span class="s-msg-time">${fmtTime(m.created_at)}</span>` : ''}</div>
    </div>`;

  function renderChat() {
    if (!messages.length) {
      const starters = moduleId ? MODULE_STARTERS : GENERAL_STARTERS;
      chat.innerHTML = `<div class="s-chat-empty">
        <span class="s-chat-empty-ico">${icon('compass')}</span>
        <h3>How can I help you think?</h3>
        <p>I can explain ideas, ask questions that sharpen your thinking, and point you to sources. Try one of these:</p>
        <div class="s-starters">${starters.map((s) => `<button type="button" class="s-starter" data-starter="${esc(s)}">${esc(s)}${icon('chevron-right')}</button>`).join('')}</div>
      </div>`;
    } else {
      chat.innerHTML = messages.map(bubble).join('');
      shown = messages.length;
    }
    chat.scrollTop = chat.scrollHeight;
  }

  function renderFiles() {
    const ups = (getUploads() || []).filter((u) => u.has_text);
    for (const id of [...picked]) if (!ups.some((u) => u.id === id)) picked.delete(id);
    if (!moduleId || !ups.length) { filesEl.hidden = true; filesEl.innerHTML = ''; return; }
    filesEl.hidden = false;
    filesEl.innerHTML = `<p class="s-files-lbl">${icon('paperclip')} Let Compass read your files <span>(up to 3)</span></p>
      <div class="s-file-chips">${ups.map((u) => `<label class="s-file-chip ${picked.has(u.id) ? 'on' : ''}">
        <input type="checkbox" value="${esc(u.id)}" ${picked.has(u.id) ? 'checked' : ''} ${!picked.has(u.id) && picked.size >= 3 ? 'disabled' : ''}>
        ${icon('file')}<span>${esc(u.name)}</span></label>`).join('')}</div>`;
  }

  const memEl = host.querySelector('[data-mem]');
  const memBody = host.querySelector('[data-mem-body]');
  function renderMemory(text) {
    memEl.hidden = false;
    const t = String(text || '').trim();
    memBody.innerHTML = t
      ? `<div class="s-mem-text">${md(t)}</div>
        <div class="s-mem-foot"><span>Compass uses this to pick up where you left off. It only keeps notes about your research.</span>
        <button type="button" class="btn btn-ghost btn-sm" data-mem-clear>${icon('trash')} Clear memory</button></div>`
      : `<p class="s-mem-empty">Nothing yet. As you chat, Compass keeps a few short notes about your topic and progress so you do not have to repeat yourself.</p>`;
  }
  async function loadMemory() {
    try { const r = await api.rpc('copilot_memory', {}); renderMemory(r && r.memory); } catch { /* memory is optional */ }
  }
  memBody.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-mem-clear]'); if (!b) return;
    if (!(await confirmDialog('Compass will forget its notes about your project. Your chat history stays. Clear memory?', { title: 'Clear Compass memory', ok: 'Clear memory', danger: true }))) return;
    try { const r = await busy(b, () => api.rpc('copilot_memory', { clear: true })); renderMemory(r && r.memory); toast('Compass memory cleared', 'success'); } catch { /* toast shown */ }
  });

  let historyP = null;
  async function loadHistory() {
    chat.innerHTML = `<div class="s-chat-loading"><span class="spinner"></span> Loading your conversation...</div>`;
    try {
      const h = await api.rpc('copilot_history', { module_id: moduleId });
      messages = h.messages || [];
      setUsage(h.used_today, h.limit);
      loaded = true; shown = messages.length;
      renderChat();
    } catch (e) {
      chat.innerHTML = `<div class="s-chat-error">${icon('alert')}<p>${esc(e.message)}</p><button type="button" class="btn btn-ghost btn-sm" data-retry>Try again</button></div>`;
    }
  }

  function open() {
    drawer.hidden = false; backdrop.hidden = false;
    requestAnimationFrame(() => host.classList.add('is-open'));
    fab.setAttribute('aria-expanded', 'true');
    document.body.classList.add('s-compass-open');
    renderFiles();
    loadMemory();
    if (!loaded && !historyP) historyP = loadHistory().finally(() => { historyP = null; });
    setTimeout(() => input.focus(), 50);
  }
  function chatText() {
    const lines = [`Compass chat (${title || 'Primora Research'}), saved ${new Date().toLocaleString()}`, ''];
    for (const m of messages) lines.push(`${m.role === 'user' ? 'ME' : 'COMPASS'}:`, String(m.content || ''), '');
    return lines.join('\n');
  }
  function downloadChat() {
    if (!messages.length) { toast('Nothing to download yet'); return; }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([chatText()], { type: 'text/plain' }));
    a.download = `compass-chat-${new Date().toISOString().slice(0, 10)}.txt`;
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  host.querySelector('[data-dl]').addEventListener('click', downloadChat);
  const loadFile = host.querySelector('[data-load-file]');
  host.querySelector('[data-load]').addEventListener('click', () => loadFile.click());
  loadFile.addEventListener('change', async () => {
    const f = loadFile.files && loadFile.files[0]; loadFile.value = '';
    if (!f) return;
    const t = (await f.text()).trim();
    input.value = `Here is my saved Compass chat from last time, so you know where we left off:\n${t.slice(-3200)}\n\nMy question now: `;
    input.focus(); input.setSelectionRange(input.value.length, input.value.length);
    toast('Saved chat loaded. Add your question and send.', 'success');
  });
  async function clearChat() {
    if (!messages.length) return;
    messages = []; loaded = false; shown = 0;
    try { await api.rpc('copilot_clear_chat', { module_id: moduleId }); } catch { /* best effort */ }
  }
  window.addEventListener('hashchange', () => clearChat(), { once: true });
  window.addEventListener('pagehide', () => clearChat(), { once: true });
  function close() {
    clearChat();
    host.classList.remove('is-open');
    fab.setAttribute('aria-expanded', 'false');
    document.body.classList.remove('s-compass-open');
    setTimeout(() => { if (!host.classList.contains('is-open')) { drawer.hidden = true; backdrop.hidden = true; } }, 220);
    fab.focus({ preventScroll: true });
  }

  async function send(text) {
    text = String(text || '').trim();
    if (!text || sending) return;
    // Wait for the saved conversation first, otherwise it would overwrite the new message (and any error) when it arrives.
    if (historyP) { sending = true; try { await historyP; } finally { sending = false; } }
    if (usage && usage.limit && usage.used >= usage.limit) {
      toast(`You have used all ${usage.limit} Compass questions for today. They reset at midnight (UTC).`, 'error');
      return;
    }
    sending = true; sendBtn.disabled = true;
    messages.push({ role: 'user', content: text, created_at: new Date().toISOString() });
    renderChat();
    input.value = '';
    chat.insertAdjacentHTML('beforeend', `<div class="s-msg s-msg-assistant s-typing" data-typing><span class="s-msg-av">${icon('compass')}</span>
      <div class="s-msg-bubble"><span class="s-dots" aria-label="Compass is thinking"><i></i><i></i><i></i></span></div></div>`);
    chat.scrollTop = chat.scrollHeight;
    try {
      if (beforeSend) { try { await beforeSend(); } catch { /* draft save problems are shown elsewhere */ } }
      const r = await api.rpc('copilot_ask', { module_id: moduleId, message: text, upload_ids: [...picked] });
      if (r && r.error) throw new Error(r.error);
      messages.push({ role: 'assistant', content: r.reply || '', created_at: new Date().toISOString() });
      setUsage(r.used_today, r.limit);
      renderChat();
      loadMemory();
    } catch (e) {
      messages.pop();
      renderChat();
      input.value = text;
      const kind = e.status === 429 ? 'Daily limit reached' : e.status === 503 ? 'Compass is busy' : 'Message not sent';
      chat.insertAdjacentHTML('beforeend', `<div class="s-chat-error" role="alert">${icon('alert')}<div><strong>${esc(kind)}</strong><p>${esc(e.message)}</p></div></div>`);
      chat.scrollTop = chat.scrollHeight;
      if (e.status === 429 && usage) setUsage(usage.limit, usage.limit);
    } finally {
      sending = false; sendBtn.disabled = false; input.focus();
    }
  }

  fab.addEventListener('click', () => (host.classList.contains('is-open') ? close() : open()));
  backdrop.addEventListener('click', close);
  host.querySelector('[data-close]').addEventListener('click', close);
  form.addEventListener('submit', (e) => { e.preventDefault(); send(input.value); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(input.value); }
  });
  chat.addEventListener('click', (e) => {
    const s = e.target.closest('[data-starter]');
    if (s) {
      send(s.dataset.starter);
    }
    if (e.target.closest('[data-retry]')) loadHistory();
  });
  filesEl.addEventListener('change', (e) => {
    const cb = e.target.closest('input[type=checkbox]');
    if (!cb) return;
    if (cb.checked) { if (picked.size >= 3) { cb.checked = false; return; } picked.add(cb.value); } else picked.delete(cb.value);
    renderFiles();
  });
  const onKey = (e) => {
    if (!host.isConnected) { document.removeEventListener('keydown', onKey); document.body.classList.remove('s-compass-open'); return; }
    if (e.key === 'Escape' && host.classList.contains('is-open') && !document.querySelector('.modal-backdrop')) close();
  };
  document.addEventListener('keydown', onKey);

  return { open, close, refreshFiles: renderFiles };
}

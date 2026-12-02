// Compass AI keys and status card for #/admin/settings. Keys are write-only: the page never reads them back.
import { api } from '../../api.js';
import { esc, icon, busy, toast, md } from '../../ui.js';

export async function mountAiCard(host) {
  const draw = async () => {
    const s = await api.rpc('admin_ai_status');
    host.innerHTML = `<section class="card">
      <div class="card-head"><div><h3>${icon('compass')} Compass AI</h3><p class="muted small adm-m0">Free AI keys. Groq answers first; Gemini is the backup when Groq's free limit is used up.</p></div>
        <span class="badge ${s.groq || s.gemini ? 'badge-success' : 'badge-warn'}">${s.mock ? 'Test mode' : s.groq || s.gemini ? 'Ready' : 'No key yet'}</span></div>
      <div class="card-body">
        ${[['groq_api_key', 'Groq API key', s.groq, s.groq_hint, 'console.groq.com > API Keys (free, no card)'],
           ['gemini_api_key', 'Google Gemini API key (backup, optional)', s.gemini, s.gemini_hint, 'aistudio.google.com > Get API key (free tier)']].map(([k, label, set, hint, where]) => `
          <form class="field" data-key="${k}"><span>${esc(label)} ${set ? `<span class="badge badge-success">${icon('check')} saved ${esc(hint || '')}</span>` : '<span class="badge badge-neutral">not set</span>'}</span>
            <div class="row"><input type="password" autocomplete="off" placeholder="${set ? 'Paste a new key to replace it' : 'Paste the key'}" style="flex:1;min-width:200px">
              <button class="btn btn-primary btn-sm" type="submit">Save</button>${set ? '<button class="btn btn-ghost btn-sm" type="button" data-clear>Remove</button>' : ''}</div>
            <small>${esc(where)}. Stored in the database, never shown again.</small></form>`).join('')}
        <div class="row"><button class="btn btn-ghost btn-sm" data-test>${icon('send')} Test Compass now</button><span class="small muted" data-test-out></span></div>
        <p class="small muted" style="margin-top:.8rem">Models tried in order: ${esc(String(s.groq_models || ''))}${s.gemini ? `, then ${esc(String(s.gemini_model || ''))}` : ''}.</p>
      </div></section>`;
    host.querySelectorAll('form[data-key]').forEach((f) => {
      f.onsubmit = async (e) => {
        e.preventDefault();
        const v = f.querySelector('input').value.trim();
        if (!v) return toast('Paste a key first', 'error');
        await busy(f.querySelector('button[type=submit]'), () => api.rpc('admin_ai_status', { set_key: f.dataset.key, value: v }));
        toast('Key saved', 'success'); draw();
      };
      const c = f.querySelector('[data-clear]');
      if (c) c.onclick = async () => { await busy(c, () => api.rpc('admin_ai_status', { set_key: f.dataset.key, value: '' })); toast('Key removed'); draw(); };
    });
    const tb = host.querySelector('[data-test]'); const out = host.querySelector('[data-test-out]');
    tb.onclick = async () => {
      out.textContent = '';
      const r = await busy(tb, () => api.rpc('admin_test_ai'));
      out.innerHTML = r.ok ? `<span class="badge badge-success">${icon('check')} ${esc(r.provider)}</span> ${md(r.reply || '')}`
        : `<span class="badge badge-danger">Failed</span> ${esc(r.errors || 'no answer')}`;
    };
  };
  try { await draw(); } catch (e) { host.innerHTML = `<div class="notice danger">${esc(e.message)}</div>`; }
}

// Library: program guide, worksheet, integrity rules, resource library (and staff-only pages).
import { api } from '../api.js';
import { esc, icon, emptyState } from '../ui.js';
import { mountReader } from '../reader.js';

export function register({ route }) {
  route('/library', { title: 'Library' }, async (main) => {
    const pages = await api.rpc('list_pages');
    main.innerHTML = `<div class="page-head"><div><p class="eyebrow">Library</p><h1>Guides and toolkits</h1>
      <p class="muted">Everything that sits around the modules: how the program works, the Narrowing Worksheet, how stars are awarded, and curated videos.</p></div></div>
      ${pages.length ? `<div class="grid cards-3">${pages.map((p) => `<a class="card link-card" href="#/library/${esc(p.slug)}">
        ${icon('book', 'card-ico')}<h3>${esc(p.title)}</h3><span class="more">Open ${icon('chevron-right')}</span></a>`).join('')}</div>` : emptyState('No guides yet')}`;
  });

  route('/library/:slug', { title: 'Library' }, async (main, ctx) => {
    const page = await api.rpc('get_page', { slug: ctx.params.slug });
    main.innerHTML = `<a class="back" href="#/library">${icon('chevron-left')} Library</a>
      <article class="card pad-lg lib-page"><h1>${esc(page.title)}</h1><div data-reader></div></article>`;
    mountReader(main.querySelector('[data-reader]'), page.html);
  });
}

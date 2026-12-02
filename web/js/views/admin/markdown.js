// Small Markdown <-> HTML converter for curriculum sections written by admins.
// Supports: headings, bold, italics, inline code, links, bullet and numbered lists,
// blockquotes, fenced code blocks, pipe tables, horizontal rules and paragraphs.
// Text is escaped, so raw HTML typed in Markdown mode shows as text (use "Edit as HTML" for that).

const escHtml = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function safeUrl(u) {
  const url = u.trim();
  if (/^(https?:|mailto:|#|\/|\.\/|[a-z0-9_-]+(\/|\.html|$))/i.test(url) && !/^javascript:/i.test(url)) return url;
  return '#';
}

export function inline(src) {
  const codes = [];
  let s = String(src).replace(/`([^`]+)`/g, (_, c) => { codes.push(c); return `\u0000${codes.length - 1}\u0000`; });
  s = escHtml(s);
  const tags = [];
  const stash = (html) => { tags.push(html); return `\u0001${tags.length - 1}\u0001`; };
  s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_, alt, u) => stash(`<img src="${escHtml(safeUrl(u))}" alt="${alt}">`));
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)(?:\s+&quot;[^&]*&quot;)?\)/g, (_, t, u) => `${stash(`<a href="${escHtml(safeUrl(u))}">`)}${t}${stash('</a>')}`);
  s = s.replace(/(^|[\s(])(https?:\/\/[^\s<\u0001]+[^\s<.,;:!?)\u0001])/g, (_, pre, u) => `${pre}${stash(`<a href="${u}">${u}</a>`)}`);
  s = s.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/__(.+?)__/g, '<strong>$1</strong>');
  s = s.replace(/(^|[^*\w])\*(?!\s)(.+?)\*(?!\*)/g, '$1<em>$2</em>').replace(/(^|[^_\w])_(?!\s)(.+?)_(?!\w)/g, '$1<em>$2</em>');
  s = s.replace(/~~(.+?)~~/g, '<del>$1</del>');
  s = s.replace(/ {2,}$/g, '<br>');
  s = s.replace(/\u0001(\d+)\u0001/g, (_, i) => tags[Number(i)]);
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${escHtml(codes[Number(i)])}</code>`);
}

const splitRow = (line) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
const isTableSep = (line) => /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(line || '') && /-/.test(line) && /\|/.test(line);

export function mdToHtml(src) {
  const lines = String(src ?? '').replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let i = 0;
  const listRe = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;

  function parseList(start) {
    // Builds a (possibly nested) list starting at line `start`; returns [html, nextIndex].
    const first = listRe.exec(lines[start]);
    const indent = first[1].length;
    const ordered = /\d/.test(first[2]);
    const startNum = ordered ? parseInt(first[2], 10) : 1;
    let html = ordered ? `<ol${startNum !== 1 ? ` start="${startNum}"` : ''}>` : '<ul>';
    let j = start;
    while (j < lines.length) {
      const m = listRe.exec(lines[j]);
      if (!m) {
        // continuation line (indented text) belongs to the previous item
        if (lines[j].trim() && /^\s{2,}/.test(lines[j]) && html.endsWith('</li>')) {
          html = html.slice(0, -5) + ' ' + inline(lines[j].trim()) + '</li>'; j++; continue;
        }
        break;
      }
      const ind = m[1].length;
      if (ind < indent) break;
      if (ind > indent) {
        const [inner, next] = parseList(j);
        html = html.endsWith('</li>') ? html.slice(0, -5) + inner + '</li>' : html + `<li>${inner}</li>`;
        j = next; continue;
      }
      if (/\d/.test(m[2]) !== ordered) break;
      let text = m[3];
      const task = /^\[([ xX])\]\s+(.*)$/.exec(text);
      if (task) text = `${task[1].trim() ? '&#9745;' : '&#9744;'} ${inline(task[2])}`; else text = inline(text);
      html += `<li>${text}</li>`;
      j++;
    }
    return [html + (ordered ? '</ol>' : '</ul>'), j];
  }

  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    let m;
    // fenced code
    if ((m = /^\s*(```|~~~)\s*([\w-]*)\s*$/.exec(line))) {
      const fence = m[1]; const body = []; i++;
      while (i < lines.length && !lines[i].trim().startsWith(fence)) { body.push(lines[i]); i++; }
      i++;
      out.push(`<pre><code${m[2] ? ` class="language-${escHtml(m[2])}"` : ''}>${escHtml(body.join('\n'))}</code></pre>`);
      continue;
    }
    if ((m = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line))) {
      const n = m[1].length; out.push(`<h${n}>${inline(m[2])}</h${n}>`); i++; continue;
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { out.push('<hr>'); i++; continue; }
    if (/^\s*>/.test(line)) {
      const body = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) { body.push(lines[i].replace(/^\s*>\s?/, '')); i++; }
      out.push(`<blockquote>${mdToHtml(body.join('\n'))}</blockquote>`);
      continue;
    }
    if (line.includes('|') && isTableSep(lines[i + 1])) {
      const head = splitRow(line);
      const aligns = splitRow(lines[i + 1]).map((c) => (/^:-+:$/.test(c) ? 'center' : /-+:$/.test(c) ? 'right' : ''));
      const al = (k) => (aligns[k] ? ` style="text-align:${aligns[k]}"` : '');
      i += 2;
      let html = `<table><thead><tr>${head.map((c, k) => `<th${al(k)}>${inline(c)}</th>`).join('')}</tr></thead><tbody>`;
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
        const cells = splitRow(lines[i]);
        html += `<tr>${head.map((_, k) => `<td${al(k)}>${inline(cells[k] || '')}</td>`).join('')}</tr>`;
        i++;
      }
      out.push(html + '</tbody></table>');
      continue;
    }
    if (listRe.test(line)) { const [html, next] = parseList(i); out.push(html); i = next; continue; }
    // paragraph: gather until blank line or a block start
    const para = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,6})\s/.test(lines[i]) && !/^\s*>/.test(lines[i])
      && !/^\s*(```|~~~)/.test(lines[i]) && !(para.length && listRe.test(lines[i]))
      && !(lines[i].includes('|') && isTableSep(lines[i + 1]))) {
      para.push(lines[i]); i++;
    }
    if (!para.length) { para.push(lines[i]); i++; }
    out.push(`<p>${para.map((l) => inline(l.replace(/^\s+/, ''))).join('\n').replace(/ {2,}\n/g, '<br>\n')}</p>`);
  }
  return out.join('\n');
}

// Best-effort HTML -> Markdown, used when an admin switches an existing HTML section to Markdown.
export function htmlToMd(html) {
  const doc = new DOMParser().parseFromString(`<div>${html || ''}</div>`, 'text/html');
  const root = doc.body.firstElementChild;
  const inl = (node) => Array.from(node.childNodes).map(inlineNode).join('');
  function inlineNode(n) {
    if (n.nodeType === 3) return n.textContent.replace(/\s+/g, ' ');
    if (n.nodeType !== 1) return '';
    const t = n.tagName.toLowerCase();
    const inner = inl(n);
    if (t === 'strong' || t === 'b') return inner.trim() ? `**${inner.trim()}**` : '';
    if (t === 'em' || t === 'i') return inner.trim() ? `*${inner.trim()}*` : '';
    if (t === 'code') return '`' + n.textContent + '`';
    if (t === 'del' || t === 's') return `~~${inner}~~`;
    if (t === 'br') return '  \n';
    if (t === 'a') { const href = n.getAttribute('href') || ''; return href && href !== inner.trim() ? `[${inner.trim()}](${href})` : inner; }
    if (t === 'img') return `![${n.getAttribute('alt') || ''}](${n.getAttribute('src') || ''})`;
    return inner;
  }
  function block(node, depth = 0) {
    const parts = [];
    for (const n of Array.from(node.childNodes)) {
      if (n.nodeType === 3) { if (n.textContent.trim()) parts.push(n.textContent.trim()); continue; }
      if (n.nodeType !== 1) continue;
      const t = n.tagName.toLowerCase();
      if (/^h[1-6]$/.test(t)) parts.push(`${'#'.repeat(Number(t[1]))} ${inl(n).trim()}`);
      else if (t === 'p') parts.push(inl(n).trim());
      else if (t === 'ul' || t === 'ol') parts.push(list(n, depth));
      else if (t === 'blockquote') parts.push(block(n).split('\n').map((l) => `> ${l}`.trimEnd()).join('\n'));
      else if (t === 'pre') parts.push('```\n' + n.textContent.replace(/\n$/, '') + '\n```');
      else if (t === 'hr') parts.push('---');
      else if (t === 'table') parts.push(table(n));
      else if (['div', 'section', 'article', 'figure', 'details', 'aside', 'header', 'footer'].includes(t)) { const b = block(n, depth); if (b) parts.push(b); }
      else { const s = inlineNode(n).trim(); if (s) parts.push(s); }
    }
    return parts.filter(Boolean).join('\n\n');
  }
  function list(el, depth) {
    const ordered = el.tagName.toLowerCase() === 'ol';
    let k = Number(el.getAttribute('start') || 1);
    return Array.from(el.children).filter((li) => li.tagName.toLowerCase() === 'li').map((li) => {
      const nested = Array.from(li.children).filter((c) => /^(ul|ol)$/i.test(c.tagName));
      const clone = li.cloneNode(true);
      Array.from(clone.children).filter((c) => /^(ul|ol)$/i.test(c.tagName)).forEach((c) => c.remove());
      const text = Array.from(clone.childNodes).map((c) => (c.nodeType === 1 && c.tagName.toLowerCase() === 'p' ? inl(c) : inlineNode(c))).join(' ').replace(/\s+/g, ' ').trim();
      const bullet = ordered ? `${k++}.` : '-';
      const pad = '  '.repeat(depth);
      return `${pad}${bullet} ${text}` + nested.map((n) => '\n' + list(n, depth + 1)).join('');
    }).join('\n');
  }
  function table(el) {
    const rows = Array.from(el.querySelectorAll('tr')).map((tr) => Array.from(tr.children).map((c) => inl(c).replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim()));
    if (!rows.length) return '';
    const w = Math.max(...rows.map((r) => r.length));
    const fmt = (r) => `| ${Array.from({ length: w }, (_, k) => r[k] || '').join(' | ')} |`;
    return [fmt(rows[0]), `| ${Array(w).fill('---').join(' | ')} |`, ...rows.slice(1).map(fmt)].join('\n');
  }
  return block(root).replace(/\n{3,}/g, '\n\n').trim();
}

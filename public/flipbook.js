// The flipbook: the interview script on the left (with [name]/[company]/[city] filled in), the
// résumé or LinkedIn on the right.
import { $, esc, newTab, listItems } from './common.js';
import { state, scripts, brand, mark, candidate, savePatch } from './app.js';

function filledMarkdown(text, c) {
  return esc(text)
    .replace(
      /\[(name|company|city)\]/g,
      (_, k) =>
        `<span class="fill">${esc(k === 'name' ? c.firstName : k === 'company' ? c.recentCompany || 'your last role' : c.city || 'your city')}</span>`,
    )
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*\w])\*([^*\n]+?)\*(?![*\w])/g, '$1<em>$2</em>');
}

/* Splits a script into its "## " sections, dropping frontmatter and HTML comments. */
function scriptSections(text) {
  return text
    .replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .split(/^## /m)
    .slice(1)
    .map((s, i) => {
      const n = s.indexOf('\n');
      return { id: 'section-' + i, title: s.slice(0, n).trim(), body: s.slice(n + 1).trim() };
    });
}

const sectionsDone = (c, sections = scriptSections(scripts.get(c.scriptSlug) || '')) =>
  `${Object.values(c.checklist).filter(Boolean).length} / ${sections.length} sections done`;

/* Ticking a script section saves it and updates the "n / m sections done" line without a redraw. */
export async function toggleChecklistItem(checkbox) {
  const c = candidate();
  await savePatch(c.id, { checklist: { [checkbox.dataset.check]: checkbox.checked } });
  checkbox.closest('.sblock').classList.toggle('done', checkbox.checked);
  $('.script-footer small').textContent = sectionsDone(c);
}

const plainTitle = t => t.replace(/^Question \d+ — /, '').replace(/^\d+\.\s+/, '');
const isListItem = l => /^\s*(- |\d+\.\s)/.test(l);

function tableHtml(lines, c) {
  const [head, ...body] = lines
    .filter(l => l.trim().startsWith('|') && !/^\|?[\s:|-]+\|?$/.test(l.trim()))
    .map(l =>
      l
        .trim()
        .replace(/^\||\|$/g, '')
        .split('|'),
    );
  const cells = (row, tag) =>
    row.map(x => `<${tag}>${filledMarkdown(x.trim(), c)}</${tag}>`).join('');
  return `<table class="stable"><thead><tr>${cells(head, 'th')}</tr></thead><tbody>${body.map(r => `<tr>${cells(r, 'td')}</tr>`).join('')}</tbody></table>`;
}

function noteHtml(lines, c) {
  return `<aside class="note">${lines
    .map(l => l.replace(/^>\s?/, ''))
    .join('\n')
    .split(/\n(?=\s*\n)|\n\n/)
    .map(x => x.trim())
    .filter(Boolean)
    .map(x => `<p>${filledMarkdown(x, c).replaceAll('\n', '<br>')}</p>`)
    .join('')}</aside>`;
}

function listHtml(lines, c, quote) {
  const items = lines.filter(isListItem),
    tag = items.every(l => /^\s*\d+\.\s/.test(l)) ? 'ol' : 'ul';
  return `<div class="followups">${lines
    .filter(l => !isListItem(l))
    .map(l => `<span class="fu-label">${filledMarkdown(l, c)}</span>`)
    .join(
      '',
    )}<${tag}>${items.map(l => `<li>${quote(l.replace(/^\s*(- |\d+\.\s)/, ''))}</li>`).join('')}</${tag}></div>`;
}

/* One section's body: paragraphs become lines to say; tables, notes (>), sub-headings and lists keep their shape. */
function scriptBody(text, c) {
  const quote = s => filledMarkdown(s.replace(/^"|"$/g, ''), c);
  return text
    .split(/\n\s*\n/)
    .map(p => {
      const lines = p.split('\n').filter(l => l.trim());
      if (!lines.length) return '';
      const first = lines[0].trim();
      if (/^-{3,}$/.test(first)) return '';
      if (/^###\s/.test(first))
        return (
          `<h4 class="sub">${filledMarkdown(first.replace(/^###\s+/, ''), c)}</h4>` +
          (lines.length > 1 ? scriptBody(lines.slice(1).join('\n'), c) : '')
        );
      if (/^\*\*[^*]+\*\*$/.test(first) && lines.length === 1)
        return `<h4 class="sub">${filledMarkdown(first, c)}</h4>`;
      if (first.startsWith('>')) return noteHtml(lines, c);
      if (first.startsWith('|')) return tableHtml(lines, c);
      if (lines.some(isListItem)) return listHtml(lines, c, quote);
      const whole = lines.join('\n');
      if (/^\*[^*].*[^*]\*$/s.test(whole.trim()))
        return `<p class="say meta">${filledMarkdown(whole.trim(), c).replaceAll('\n', '<br>')}</p>`;
      return `<p class="say">${quote(whole).replaceAll('\n', '<br>')}</p>`;
    })
    .join('');
}

/* A screen with no script, write-up style or job matching its role says so, and offers a one-click fix. */
export function roleBanner(c) {
  const w = c.warnings || [];
  if (!w.length) return '';
  return `<div class="role-warn" role="alert">${w.map(x => `<div class="role-warn-row"><b>⚠ ${esc(x.message)}</b>${x.options.length ? ` <select data-role-pick="${esc(x.kind)}" aria-label="Which ${esc(x.noun)}">${x.options.map(o => `<option value="${esc(o.slug)}">${esc(o.label)}</option>`).join('')}</select> <button type="button" class="secondary" data-action="role-alias" data-kind="${esc(x.kind)}">Use this one for "${esc(x.role)}"</button>` : ''}</div>`).join('')}</div>`;
}

function scriptPane(c, sections) {
  const jobButton = state.jobList.some(j => j.slug === c.jobSlug)
    ? '<button type="button" class="secondary job-details-button" data-job-details aria-haspopup="dialog" aria-controls="job-details">Job details</button>'
    : '';
  const blocks = sections.length
    ? sections
        .map(
          s =>
            `<section class="sblock ${c.checklist[s.id] ? 'done' : ''}" id="${s.id}"><div class="sblock-head"><span class="eyebrow">${esc(plainTitle(s.title))}</span><label class="check"><input type="checkbox" data-check="${s.id}" ${c.checklist[s.id] ? 'checked' : ''} aria-label="Mark ${esc(s.title)} done"><span class="mark"></span></label></div>${scriptBody(s.body, c)}</section>`,
        )
        .join('')
    : `<p class="muted">No script for ${esc(c.client)} · ${esc(c.role)} yet.</p><button class="secondary" data-setup="script">Set one up</button>`;
  return `<section class="script-pane"><header class="script-header"><div class="script-topbar">${mark(brand(c.client))}<div><div class="role-tag">${esc(c.client)} · ${esc(c.role)}</div><div class="now-prepping"><strong>${esc(c.name)}</strong> <span class="time">${esc(c.time)}</span></div></div>${jobButton}</div><nav class="section-nav" aria-label="Script sections">${sections.map(s => `<button class="navpill" data-scroll="${s.id}">${esc(plainTitle(s.title))}</button>`).join('')}</nav></header><div class="script-scroll" id="scriptScroll">${blocks}</div><footer class="script-footer"><small>${sectionsDone(c, sections)}</small><span class="footer-actions"><button class="text-button" data-action="no-show">No show</button><button data-action="screened">Mark screened</button></span></footer></section>`;
}

const roleAt = c => (c.title && c.company ? c.title + ' @ ' + c.company : '');

function resume(c) {
  const head = `<div class="resume-head"><h2>${esc(c.name)}</h2>${roleAt(c) ? `<p class="resume-role">${esc(roleAt(c))}</p>` : ''}<p class="resume-meta">${[c.location, c.email, c.phone, c.source].filter(Boolean).map(esc).join(' · ')}</p></div>`;
  if (c.noResumeOnFile)
    return `<div class="resume">${head}<div class="no-resume-card"><div class="no-resume-title">No résumé on file in Ashby</div><p class="no-resume-note">${esc(c.referralNote || 'No background details have been added for this candidate yet.')}</p></div></div>`;
  const jobs = c.experience
    .map(
      job =>
        `<div class="job"><div class="job-head"><span class="job-title">${esc(job.title)}</span><span class="job-dates">${esc(job.dates)}</span></div><div class="job-company">${esc(job.company)}${job.location ? ' · ' + esc(job.location) : ''}${job.note ? ` <span class="job-note">— ${esc(job.note)}</span>` : ''}</div>${job.bullets?.length ? `<ul class="job-bullets">${listItems(job.bullets)}</ul>` : ''}</div>`,
    )
    .join('');
  const schools = c.education
    .map(
      ed =>
        `<div class="edu"><span class="edu-school">${esc(ed.school)}</span>${ed.degree ? `<span>${esc(ed.degree)}</span>` : ''}${ed.dates ? `<span>${esc(ed.dates)}</span>` : ''}</div>`,
    )
    .join('');
  const skills = c.skills?.length
    ? `<div class="resume-section"><h3>Skills</h3><div class="chips">${c.skills.map(s => `<span class="chip">${esc(s)}</span>`).join('')}</div></div>`
    : '';
  return `<div class="resume">${head}${c.summary ? `<p class="resume-summary">${esc(c.summary)}</p>` : ''}<div class="resume-section"><h3>Experience</h3>${jobs}</div><div class="resume-section"><h3>Education</h3>${schools}</div>${skills}${c.extra ? `<p class="resume-extra">${esc(c.extra)}</p>` : ''}</div>`;
}

function linkedIn(c) {
  const note =
    c.linkedinSource === 'search'
      ? '<p class="li-note">Matched by name + employer via search, not pulled directly from Ashby — worth a glance before you click, just in case.</p>'
      : '';
  return `<div class="linkedin-card"><div class="li-badge">in</div><h2>${esc(c.name)}</h2><p class="li-role">${esc(roleAt(c))}</p>${note}${newTab(c.linkedin, `Open ${esc(c.firstName)}'s LinkedIn ↗`, 'li-button')}</div>`;
}

function candidatePane(c) {
  const view = state.resumeView;
  return `<section class="candidate-pane"><div class="segrow"><div class="seg"><button class="segbtn ${view === 'resume' ? 'active' : ''}" data-view="resume">Résumé</button><button class="segbtn ${view === 'linkedin' ? 'active' : ''}" data-view="linkedin">LinkedIn</button></div>${c.ashby ? newTab(c.ashby, 'Open in Ashby ↗', 'ashbylink') : ''}</div><div class="candidate-scroll">${view === 'resume' ? resume(c) : c.linkedin ? linkedIn(c) : '<p>No LinkedIn URL on file.</p>'}</div></section>`;
}

export function flipbook(c) {
  const sections = scriptSections(scripts.get(c.scriptSlug) || '');
  return (
    roleBanner(c) +
    `<div class="binder">${scriptPane(c, sections)}<div class="spine" aria-hidden="true"><i class="hole"></i><i class="hole"></i><i class="hole"></i></div>${candidatePane(c)}</div>`
  );
}

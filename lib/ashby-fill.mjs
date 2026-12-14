import {clientWindow,signedInUrl} from './client-window.mjs';
import { runClaude } from './claude.mjs';
export const attach=(client)=>clientWindow(client).attach();
const NEVER = /overall recommendation|recommend/i;
const COMP = /compensation|salary|\bcomp\b/i;
const MONEY = /\$\s?\d|\b\d{2,3}\s?[kK]\b/;
const PAY = /\b(comp|compensation|salary|salaries|base|equity|ote|bonus|pay|paid|offer|total cash|cash comp|range)\b/i;
const SALARY_K = /\$?\b[1-9]\d{2}\s?[kK]\b/;
const BUSINESS = /\b(arr|mrr|revenue|budget|saved|savings|sales|deal|contract|funding|raised|valuation|cost|spend|gmv|pipeline)\b/i;
export const hasPayNumber = (text)=>text.split(/(?<=[.!?])\s+|\n+/).some((s)=>MONEY.test(s) && PAY.test(s) || SALARY_K.test(s) && !BUSINESS.test(s));
export async function readForm(page) {
    return page.evaluate(()=>[
            ...document.querySelectorAll('.input-wrapper')
        ].map((w, n)=>{
            const box = w.parentElement;
            const head = box.innerText.replace(w.innerText, '').split('\n').map((s)=>s.trim()).filter(Boolean);
            const radios = [
                ...w.querySelectorAll('input[type=radio]')
            ];
            const rich = w.querySelector('.ProseMirror');
            const text = w.querySelector('input[type=text], textarea');
            const kind = rich ? 'rich' : radios.length ? 'radio' : text ? 'text' : w.querySelector('button') ? 'picker' : 'other';
            const options = radios.map((r)=>r.parentElement.innerText.trim());
            const current = rich ? rich.innerText.trim() : text ? text.value.trim() : radios.length ? options[radios.findIndex((r)=>r.checked)] ?? '' : '';
            return {
                n,
                label: head[0] ?? '',
                hint: head.slice(1).join(' '),
                kind,
                options,
                current
            };
        }));
}
export const mapPrompt = (writeUp, fields)=>`You are filling an Ashby interview feedback form from a finished write-up. Move the write-up's text into the form's fields. Don't rewrite it, don't summarize it, don't drop lines, don't add anything that isn't in the write-up. Only the fields listed below are yours; the others are already filled.

Form fields (n, label, hint, kind, options):
${fields.map((f)=>JSON.stringify({
            n: f.n,
            label: f.label,
            hint: f.hint || undefined,
            kind: f.kind,
            options: f.options.length ? f.options : undefined
        })).join('\n')}

Rules:
- Use the write-up's own wording and keep every line that belongs to a field, including lines starting with (+) or (–). You may reorder or split it to fit a field (e.g. a Logistics section feeds Location, Work Authorization and Search Status fields; Direct Feedback and Ownership notes feed a "Feedback & Ownership Notes" field). Keep facts exactly as written.
- Leave out any field the write-up has nothing for. Never fill Overall Recommendation. Never fill anything the write-up marks "(you pick)".
- Radio fields: the value must be exactly one of the options, and only when the write-up states it plainly (e.g. "Yellow", "P4"). "No color", "not asked" or unclear: leave it out.
- Compensation numbers and expectations go only in the compensation field, nowhere else.
- Skip the "ADD TO RECRUITER SUMMARY" block at the top; it is not part of this form.
- Plain text. In rich fields you may use "- " bullets and blank lines between paragraphs; no markdown headings.
- Skip "picker" fields.

Reply with only a JSON object mapping field number to value, like {"3": "text", "5": "Yellow"}. No other text.

Write-up:
${writeUp}`;
export function parseReply(raw) {
    try {
        return JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1));
    } catch  {
        throw new Error('Claude did not return a usable field list. Try again.');
    }
}
const norm = (s)=>s.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, ' ').trim();
export function sections(writeUp) {
    const out = new Map();
    const parts = writeUp.split(/^##\s+(.+)$/m);
    for(let i = 1; i < parts.length; i += 2){
        const text = parts[i + 1].split('\n').filter((l)=>!/^\(you pick\)\s*$/.test(l.trim())).join('\n').replace(/\n-{3,}\s*$/, '').trim();
        out.set(norm(parts[i]), text);
    }
    return out;
}
export async function planValues(writeUp, fields, map) {
    const secs = sections(writeUp);
    const exactObj = {};
    for (const f of fields){
        if ((f.kind === 'rich' || f.kind === 'text') && !NEVER.test(f.label)) {
            const t = secs.get(norm(f.label));
            if (t) exactObj[f.n] = t;
        }
    }
    const rest = fields.filter((f)=>!(f.n in exactObj) && !NEVER.test(f.label) && (f.kind === 'rich' || f.kind === 'text' || f.kind === 'radio'));
    const claude = rest.length ? parseReply(await map(mapPrompt(writeUp, rest))) : {};
    for (const k of Object.keys(claude))if (!rest.some((f)=>String(f.n) === k)) delete claude[k];
    const { values, notes } = checkValues({
        ...claude,
        ...exactObj
    }, fields);
    return {
        values,
        notes,
        exact: Object.keys(exactObj).map((k)=>fields[Number(k)].label)
    };
}
export function checkValues(obj, fields) {
    const values = new Map();
    const notes = [];
    for (const [k, v] of Object.entries(obj)){
        const f = fields[Number(k)];
        const value = typeof v === 'string' ? v.trim() : '';
        if (!f || !value) continue;
        if (/\(you pick\)/i.test(value)) {
            notes.push(`${f.label}: left for you.`);
            continue;
        }
        if (NEVER.test(f.label)) {
            notes.push(`${f.label}: left for you.`);
            continue;
        }
        if (f.kind === 'picker' || f.kind === 'other') continue;
        if (f.kind === 'radio' && !f.options.includes(value)) {
            notes.push(`${f.label}: "${value.slice(0, 30)}" isn't one of the choices, so it's blank.`);
            continue;
        }
        if (!COMP.test(f.label) && hasPayNumber(value)) {
            notes.push(`${f.label}: had a comp number in it, so it's blank (comp goes only in Compensation Expectations).`);
            continue;
        }
        values.set(f.n, value.slice(0, 20_000));
    }
    return {
        values,
        notes
    };
}
const esc = (s)=>s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
export function toHtml(text) {
    const out = [];
    let list = [];
    const flush = ()=>{
        if (list.length) out.push(`<ul>${list.map((l)=>`<li><p>${l}</p></li>`).join('')}</ul>`);
        list = [];
    };
    for (const line of text.split('\n')){
        const t = line.trim();
        if (/^[-•*]\s+/.test(t)) list.push(esc(t.replace(/^[-•*]\s+/, '')));
        else {
            flush();
            if (t) out.push(`<p>${esc(t)}</p>`);
        }
    }
    flush();
    return out.join('');
}
async function typeInto(page, f, value) {
    const wrap = page.locator('.input-wrapper').nth(f.n);
    if (f.kind === 'text') {
        await wrap.locator('input[type=text], textarea').first().fill(value);
        return;
    }
    if (f.kind === 'radio') {
        await wrap.locator('input[type=radio]').nth(f.options.indexOf(value)).check({
            force: true
        });
        return;
    }
    const editor = wrap.locator('.ProseMirror').first();
    await editor.click();
    await editor.evaluate((el, [html, plain])=>{
        const dt = new DataTransfer();
        dt.setData('text/html', html);
        dt.setData('text/plain', plain);
        el.dispatchEvent(new ClipboardEvent('paste', {
            clipboardData: dt,
            bubbles: true,
            cancelable: true
        }));
    }, [
        toHtml(value),
        value
    ]);
}
async function openForm(url, connection, client) {
    const { context } = connection;
    const target = `${url.replace(/\/feedback\/?$/, '')}/feedback`;
    const page = context.pages().find((p)=>p.url().startsWith(target)) ?? await context.newPage();
    if (!page.url().startsWith(target)) await page.goto(target, {
        waitUntil: 'domcontentloaded',
        timeout: 30_000
    });
    await page.bringToFront();
    if (!signedInUrl(page.url(),client)) throw new Error(`Sign in to Ashby in the ${client.name} window, then try again.`);
    await page.locator('.input-wrapper').first().waitFor({
        timeout: 20_000
    }).catch(()=>{});
    if (!await page.locator('.input-wrapper').count()) {
        const enter = page.getByText('Enter Feedback', {
            exact: true
        }).first();
        if (await enter.count()) {
            await enter.click();
            await page.locator('.input-wrapper').first().waitFor({
                timeout: 20_000
            }).catch(()=>{});
        }
    }
    if (!signedInUrl(page.url(),client)) throw new Error(`Sign in to Ashby in the ${client.name} window, then try again.`);
    if (!await page.locator('.input-wrapper').count()) throw new Error('No open feedback form on that briefing (maybe it was already submitted). Nothing was filled.');
    return page;
}
let busy = false;
export async function fillAshby(briefingUrl, writeUp, map = (p)=>runClaude({
        prompt: p,
        model: 'sonnet',
        timeoutMs: 240000
    }), client) {
    if (busy) throw new Error('Already filling a form. Wait for it to finish.');
    busy = true;
    let connection;
    try {
        if (!/^https:\/\/app\.ashbyhq\.com\/interview-briefings\/[\w-]+\/?$/.test(briefingUrl)) throw new Error('No valid Ashby briefing link on this screen.');
        connection=await attach(client);
        const page = await openForm(briefingUrl, connection, client);
        return await fillPage(page, writeUp, map);
    } finally{
        busy = false;
        await connection?.browser.close();
    }
}
export async function fillPage(page, writeUp, map) {
    const fields = await readForm(page);
    const { values, notes } = await planValues(writeUp, fields, map);
    const filled = [];
    const skipped = [];
    for (const f of fields){
        const v = values.get(f.n);
        if (f.kind === 'picker' && !NEVER.test(f.label)) {
            skipped.push(`${f.label} (a dropdown: Daily Screens never picks from dropdowns, so choose it yourself before you submit)`);
            continue;
        }
        if (v === undefined) continue;
        if ((await readForm(page))[f.n]?.current) {
            skipped.push(`${f.label} (already had something, left it)`);
            continue;
        }
        try {
            await typeInto(page, f, v);
            filled.push(f.label);
        } catch (e) {
            skipped.push(`${f.label} (couldn't type into it: ${e.message.split('\n')[0].slice(0, 80)})`);
        }
    }
    await page.locator('.input-wrapper').first().scrollIntoViewIfNeeded().catch(()=>{});
    return {
        filled,
        skipped,
        notes
    };
}

/* ── Open-form mode: fill a feedback form the recruiter already opened in Robot Chrome ──
   Used for "Feedback without Interview" (or any feedback form opened by hand). Finds the tab whose
   feedback form has a visible Submit button, marks the fields INSIDE that form only (never notes or
   other editors on the page), then reuses the same rules as fillPage: never Submit, never overwrite,
   never Overall Recommendation or scores. Fields fill one at a time so people can watch. */
export const openPlanFields = (fields) => fields.map(f => f.kind === 'radio' ? { ...f, kind: 'other' } : f);
const cleanLabels = (fields) => fields.map(f => ({ ...f, label: f.label.replace(/\s*Saved$/, '').trim() }));
async function markOpenForm(page) {
    return page.evaluate(() => {
        document.querySelectorAll('.input-wrapper[data-ds-open]').forEach(w => { w.classList.remove('input-wrapper'); w.removeAttribute('data-ds-open'); });
        const submit = [...document.querySelectorAll('button')].find(b => b.getClientRects().length && /^submit$/i.test(b.innerText.trim()));
        if (!submit) return 0;
        let root = submit.parentElement;
        while (root && !root.querySelector('.ProseMirror[contenteditable=true]')) root = root.parentElement;
        if (!root) return 0;
        const label = el => { let w = el; for (let d = 0; d < 8 && w && w !== root; d++) { const prev = w.previousElementSibling; if (prev && prev.innerText && prev.innerText.trim() && prev.innerText.trim().length < 400) return w; w = w.parentElement; } return null; };
        const wraps = new Set();
        root.querySelectorAll('.ProseMirror[contenteditable=true], input[type=text], textarea').forEach(el => { const w = label(el); if (w) wraps.add(w); });
        // radios (recommendation, scores) are never filled in open-form mode, so they aren't marked
        const ordered = [...wraps].filter(w => ![...wraps].some(o => o !== w && w.contains(o)))
            .sort((a, b) => a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1);
        ordered.forEach(w => { w.classList.add('input-wrapper'); w.setAttribute('data-ds-open', '1'); });
        return ordered.length;
    });
}

export async function fillOpenForm(writeUp, map = (p) => runClaude({ prompt: p, model: 'sonnet', timeoutMs: 240000 }), client) {
    if (busy) throw new Error('Already filling a form. Wait for it to finish.');
    busy = true;
    let connection;
    try {
        connection = await attach(client);
        let page = null;
        for (const pg of connection.context.pages()) {
            if (!/app\.ashbyhq\.com/.test(pg.url())) continue;
            if ((await markOpenForm(pg).catch(() => 0)) >= 3) { page = pg; break; }
        }
        if (!page) throw new Error('Open the feedback form in Robot Chrome first (click Edit or Add Feedback so the fields are editable).');
        await page.bringToFront().catch(() => {});
        const fields = cleanLabels(await readForm(page));
        const { values, notes } = await planValues(writeUp, openPlanFields(fields), map);
        const filled = [], skipped = [];
        for (const f of fields) {
            const v = values.get(f.n);
            if (f.kind === 'radio' || NEVER.test(f.label)) continue;
            if (v === undefined) continue;
            if ((await readForm(page))[f.n]?.current) { skipped.push(`${f.label} (already had something, left it)`); continue; }
            try {
                await page.locator('.input-wrapper').nth(f.n).scrollIntoViewIfNeeded().catch(() => {});
                await page.waitForTimeout(450);
                await typeInto(page, f, v);
                filled.push(f.label);
                await page.waitForTimeout(650);
            } catch (e) { skipped.push(`${f.label} (couldn't type into it: ${e.message.split('\n')[0].slice(0, 80)})`); }
        }
        return { filled, skipped, notes };
    } finally {
        busy = false;
        await connection?.browser.close();
    }
}

/* Dry run: which open form would be filled, and its fields. Reads only. */
export async function previewOpenForm(client) {
    const connection = await attach(client);
    try {
        for (const pg of connection.context.pages()) {
            if (!/app\.ashbyhq\.com/.test(pg.url())) continue;
            if ((await markOpenForm(pg).catch(() => 0)) >= 3) return { url: pg.url(), fields: cleanLabels(await readForm(pg)) };
        }
        return null;
    } finally { await connection.browser.close(); }
}

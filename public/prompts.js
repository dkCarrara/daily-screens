// The feedback-prompt and script editor (#tab=prompts). It overlaps with Settings on /setup; both
// are kept on purpose. Each card edits one part; leaving with unsaved changes asks Save / Discard /
// Keep editing.
import { $, api, message, esc, statusP, options } from './common.js';
import { state, render, candidate, setDay, loadScripts, brand, mark, sameClient } from './app.js';

export const editorState = {
  promptClient: null, // client name whose prompts are shown
  promptSlug: '',
  editor: null, // key of the card being edited, e.g. 'instructions' or 'script:<slug>'
  editorInitial: '', // its values when editing began, to tell whether anything changed
  editorNext: null, // what to do once the Save / Discard question is answered
  settingsSaved: '', // key of the card that shows "Saved" for a moment
  newPrompt: null,
  newScript: null,
};
const E = editorState;
const TITLES = {
  assignment: 'Assigned to',
  instructions: 'Instructions',
  reference: 'Reference',
  name: 'Name',
  notetaker: 'Note taker',
};

const scopedPrompts = () =>
  state.promptData.prompts.filter(p => sameClient(p, activePromptClient().name));
const promptClients = () =>
  state.clients.filter(c =>
    [...state.promptData.prompts, ...state.scriptList].some(p => sameClient(p, c.name)),
  );

export const activePromptClient = () =>
  brand(
    E.promptClient || candidate()?.client || promptClients()[0]?.name || state.clients[0]?.name,
  );

export function scopePrompts(client) {
  E.promptClient = brand(client).name;
  E.newPrompt = null;
  E.newScript = null;
  E.promptSlug = scopedPrompts()[0]?.slug || '';
}

const promptCurrent = () =>
  (E.newPrompt && sameClient(E.newPrompt, activePromptClient().name) ? E.newPrompt : null) ||
  scopedPrompts().find(p => p.slug === E.promptSlug) ||
  scopedPrompts()[0];

const chips = roles => (roles || []).map(r => `<span class="status">${esc(r)}</span>`).join(' ');
const preview = text =>
  `<div class="component-preview">${esc((text || '').split('\n').slice(0, 3).join('\n'))}</div><small>${(text || '').trim().split(/\s+/).filter(Boolean).length.toLocaleString()} words</small>`;

function component(key, title, summary, fields) {
  const editing = E.editor === key;
  return `<section class="card locked-component" data-component="${esc(key)}"><div class="card-head"><h2>${esc(title)}</h2>${editing ? '' : `<button class="secondary" data-edit="${esc(key)}">Edit</button>`}</div>${editing ? `<form id="component-form">${fields}<div class="actions"><button type="submit">Save</button><button type="button" class="secondary" data-cancel-editor>Cancel</button></div>${statusP('component-message')}</form>` : summary}${E.settingsSaved === key ? '<span class="autosave" role="status" data-saved>Saved</span>' : ''}</section>`;
}

const roleChip = r =>
  `<span class="status" data-role="${esc(r)}">${esc(r)} <button type="button" class="text-button" data-remove-role aria-label="Remove ${esc(r)}">×</button></span>`;
const chosenRoles = () =>
  [...document.querySelectorAll('#assignment-roles [data-role]')].map(el => el.dataset.role);

export const roleSuggestions = client =>
  [
    ...new Set([
      ...(state.promptData.clientRoles?.[client] || []),
      ...state.day.candidates.filter(c => c.client === client).map(c => c.role),
    ]),
  ]
    .map(r => `<option value="${esc(r)}"></option>`)
    .join('');

function promptCards(p) {
  const names = state.clients.map(c => c.name),
    clientChoices = options(names, p.client);
  return [
    component(
      'assignment',
      TITLES.assignment,
      `<div class="assignment-summary">${mark(brand(p.client))}<span class="status">${esc(p.client)}</span>${chips(p.roles)}</div>`,
      `<label>Client<select name="client" id="assignment-client">${clientChoices}</select></label><div id="assignment-roles">${(p.roles || []).map(roleChip).join('')}</div><label>Add role<input id="add-role" list="role-suggestions" autocomplete="off"></label><datalist id="role-suggestions">${roleSuggestions(p.client)}</datalist><button type="button" class="secondary" data-add-role>Add role</button>`,
    ),
    component(
      'instructions',
      TITLES.instructions,
      preview(p.instructions),
      `<label>Instructions<textarea name="instructions" required>${esc(p.instructions)}</textarea></label>`,
    ),
    component(
      'reference',
      TITLES.reference,
      p.reference
        ? preview(p.reference)
        : '<p class="muted">Optional: hiring manager notes, rubric</p>',
      `<label>Optional: hiring manager notes, rubric<textarea name="reference">${esc(p.reference)}</textarea></label>`,
    ),
    component(
      'name',
      TITLES.name,
      `<p>${esc(p.name)}</p>`,
      `<label>Name<input name="name" value="${esc(p.name)}" maxlength="200" required></label>`,
    ),
  ].join('');
}

function noteTakerCard() {
  const { noteTakerName, noteTakerPrefix } = state.config;
  return component(
    'notetaker',
    TITLES.notetaker,
    `<p>${esc(noteTakerName)} · connector ready</p>`,
    `<label>Preset<select id="note-preset">${options(['Granola', 'Fireflies', 'Otter', 'Other'], noteTakerName)}</select></label><label>Connector name<input name="noteTakerName" value="${esc(noteTakerName)}" required></label><label>Tool prefix<input name="noteTakerPrefix" value="${esc(noteTakerPrefix)}" required></label>`,
  );
}

function scriptCards(client) {
  const scriptPreview = text =>
    (text || '')
      .replace(/^﻿?---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, '')
      .replace(/<!--[\s\S]*?-->/g, '')
      .trim();
  return [
    ...state.scriptList.filter(s => sameClient(s, client.name)),
    ...(E.newScript ? [E.newScript] : []),
  ]
    .map(s =>
      component(
        'script:' + s.slug,
        s.role_title || 'New script',
        `<p>${esc(s.client || '')} · ${chips(s.roles)}</p>${preview(scriptPreview(s.text))}`,
        `${s.slug === '' ? '<label>Short name<input name="slug" pattern="[a-z0-9-]+" required></label>' : ''}<label>Markdown<textarea name="text" rows="14" required>${esc(s.text)}</textarea></label>`,
      ),
    )
    .join('');
}

export function promptsPage() {
  const client = activePromptClient(),
    p = promptCurrent();
  const clientTabs = promptClients()
    .map(
      c =>
        `<button class="secondary ${c.key === client.key ? 'active' : ''}" data-prompt-client="${esc(c.name)}" aria-pressed="${c.key === client.key}">${mark(c)}${esc(c.name)}</button>`,
    )
    .join('');
  const promptList = scopedPrompts()
    .map(
      x =>
        `<button data-prompt="${esc(x.slug)}" class="${x.slug === p?.slug && !E.newPrompt ? 'active' : ''}">${mark(brand(x.client))}<span>${esc(x.name)}<span class="role-chips">${chips(x.roles)}</span></span></button>`,
    )
    .join('');
  return `<div class="settings prompts-settings"><h1 class="prompts-title">${mark(client)}Feedback prompts · ${esc(client.name)}</h1><p class="intro">Each prompt turns a screen's transcript into your write-up, in the client's Ashby form order. Edit one and every write-up after follows it.</p><nav class="client-tabs" aria-label="Prompt clients">${clientTabs}</nav><div class="prompt-layout"><aside class="prompt-select">${promptList}<button class="secondary" data-new-prompt>+ New feedback prompt</button></aside><div class="selected-prompt">${p ? promptCards(p) : ''}<section class="card"><h2>Always applies</h2><details><summary>House rules</summary><div class="house-rules">${esc(state.promptData.houseRules)}</div></details></section>
 ${noteTakerCard()}
 <h2>Scripts</h2><p class="form-help">Assign a client and exact roles in the markdown frontmatter.</p>${scriptCards(client)}<button class="secondary" data-new-script>+ New script</button></div></div></div>`;
}

function editorValue() {
  const f = $('#component-form');
  if (!f) return {};
  const data = Object.fromEntries(new FormData(f));
  if (E.editor === 'assignment') data.roles = chosenRoles();
  return data;
}

export const editorDirty = () =>
  !!E.editor &&
  (JSON.stringify(editorValue()) !== E.editorInitial || !!$('#add-role')?.value.trim());

export function beginEditor(key) {
  E.editor = key;
  render();
  E.editorInitial = JSON.stringify(editorValue());
  $('#component-form input, #component-form textarea, #component-form select')?.focus();
}

/* Runs `next` now, or first asks Save / Discard / Keep editing when a card has unsaved changes. */
export function settingsTransition(next) {
  if (!editorDirty()) {
    E.editor = null;
    next();
    return true;
  }
  if (E.editorNext) return false;
  E.editorNext = next;
  const modal = document.createElement('dialog');
  modal.id = 'editor-confirm-host';
  modal.className = 'editor-confirm';
  modal.setAttribute('aria-labelledby', 'editor-question');
  modal.innerHTML = `<h2 id="editor-question">Save changes to ${esc(TITLES[E.editor] || 'Script')}?</h2><div class="actions"><button data-editor-choice="save">Save</button><button class="secondary" data-editor-choice="discard">Discard</button><button class="secondary" data-editor-choice="keep">Keep editing</button></div>${statusP('confirm-message')}`;
  modal.addEventListener('cancel', () => {
    E.editorNext = null;
    modal.remove();
  });
  $('#root').append(modal);
  modal.showModal();
  return false;
}

export function addRole() {
  const input = $('#add-role'),
    role = input?.value.trim();
  if (!role) return;
  if (!chosenRoles().some(r => r.toLowerCase() === role.toLowerCase()))
    $('#assignment-roles').insertAdjacentHTML('beforeend', roleChip(role));
  input.value = '';
}

export function createPrompt(c = { client: activePromptClient().name }) {
  scopePrompts(c.client);
  E.newPrompt = {
    slug: 'prompt-' + Date.now().toString(36),
    name: c.role ? c.role + ' screen' : 'New feedback prompt',
    client: c.client || state.clients[0]?.name || '',
    roles: c.role ? [c.role] : [],
    instructions: 'Write interview feedback from the transcript in the client’s Ashby form order.',
    reference: '',
  };
  state.page = 'prompts';
  beginEditor('assignment');
}

export function createScript(c = { client: activePromptClient().name }) {
  scopePrompts(c.client);
  const role = JSON.stringify(c.role);
  E.newScript = {
    slug: '',
    role_title: c.role || 'New script',
    client: c.client || state.clients[0]?.name,
    roles: c.role ? [c.role] : [],
    text: `---\nrole_title: ${role}\nclient: ${JSON.stringify(c.client)}\nroles:\n  - ${role}\njob_title_in_ashby: ${role}\n---\n\n## Open\nHi [name], thanks for joining.`,
  };
  state.page = 'prompts';
  beginEditor('script:');
}

async function saveComponent() {
  if (E.editor === 'assignment') addRole();
  const key = E.editor,
    data = editorValue();
  if (key === 'notetaker') state.config = await api('/api/config', data);
  else if (key.startsWith('script:')) {
    await api('/api/scripts/' + encodeURIComponent(data.slug || key.slice(7)), { text: data.text });
    E.newScript = null;
    await loadScripts();
  } else {
    const p = promptCurrent(),
      updated = { ...p, ...data },
      prompts = state.promptData.prompts,
      at = prompts.findIndex(x => x.slug === p.slug);
    await api('/api/prompts/' + encodeURIComponent(p.slug), updated);
    if (at < 0) prompts.push(updated);
    else prompts[at] = updated;
    E.promptClient = updated.client;
    E.promptSlug = p.slug;
    E.newPrompt = null;
  }
  setDay(await api('/api/day'));
  E.editor = null;
  E.settingsSaved = key;
  render();
  setTimeout(() => {
    if (E.settingsSaved !== key) return;
    E.settingsSaved = '';
    document.querySelectorAll('[data-saved]').forEach(el => el.remove());
  }, 2000);
}

/* The Save / Discard / Keep editing answer. */
export async function answerEditorQuestion(choice) {
  const next = E.editorNext;
  if (choice === 'save') {
    try {
      await saveComponent();
    } catch (error) {
      message('#confirm-message', error.message, true);
      return;
    }
  }
  if (choice !== 'keep') E.editor = null;
  E.editorNext = null;
  $('#editor-confirm-host')?.remove();
  if (choice !== 'keep') next();
}

export function choosePreset(name) {
  $('#component-form [name=noteTakerName]').value = name;
  $('#component-form [name=noteTakerPrefix]').value =
    'mcp__claude_ai_' + (name === 'Other' ? '' : name);
}

export async function submitComponentForm(form) {
  const button = form.querySelector('[type=submit]');
  button.disabled = true;
  try {
    await saveComponent();
  } catch (error) {
    message('#component-message', error.message, true);
  } finally {
    button.disabled = false;
  }
}

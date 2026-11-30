// plugins/outreach/lib/ui.js — the building blocks the five tabs share, made
// from the admin's own h(). Three rules hold for all of them:
//
// - No `style` attribute and no <style> element: the look is admin.css, so the
//   screen works under a Content-Security-Policy of style-src 'self'.
// - Nothing reads the page back (no querySelector, no FormData): a block keeps
//   the elements it made, so it can be driven by a test with a fake h().
// - Every control has a label, and whatever changes says so (role=status/alert).

/**
 * Remembers the controls of a region that gets drawn again (after an action,
 * or by the auto-refresh), so the keyboard focus can be put back instead of
 * falling to the top of the page. Also counts the small forms open in the
 * region, so a refresh can wait for them.
 */
export function focusKeeper() {
  let marks = new Map();
  const keeper = {
    /** Small forms open in the region: while there is one, don't redraw under it. */
    open: 0,
    mark(key, el) { marks.set(key, el); return el; },
    /** Focus the first of `keys` that exists. */
    focus(keys = []) {
      const el = keys.map((key) => marks.get(key)).find(Boolean);
      el?.focus();
      return Boolean(el);
    },
    /** Draw again (`draw` marks the new controls), then focus the first of `prefer` that exists, else the control that had it. */
    redraw(draw, prefer = []) {
      const active = globalThis.document?.activeElement;
      const had = active ? [...marks].find(([, el]) => el === active)?.[0] : null;
      marks = new Map();
      keeper.open = 0;
      draw();
      keeper.focus([...prefer, ...(had ? [had] : [])]);
    },
  };
  return keeper;
}

/** The blocks, bound to the admin's h(). */
export function kit(h) {
  /** replaceChildren that takes nested lists and skips null. */
  const put = (el, ...children) => { el.replaceChildren(...children.flat(Infinity).filter((c) => c != null && c !== false)); return el; };
  const notice = (text, kind) => h('p', kind === 'error' ? { class: 'outreach-error', role: 'alert' } : { class: 'muted', role: 'status' }, text);
  const actions = (...buttons) => h('span', { class: 'outreach-actions' }, buttons);
  const link = (href, text, attrs = {}) => h('a', { href, ...attrs }, text);
  /** A table cell with a class of its own: cell(text, 'muted'). */
  const cell = (content, cls) => ({ cell: true, content, cls });

  /**
   * A number with its label and, when given, the sentence that explains it —
   * printed under the label, not left in a tooltip a touch screen never shows.
   */
  const tile = (label, value, hint, level) => h('div', { class: level ? `stat outreach-stat stat-${level}` : 'stat outreach-stat' },
    h('div', { class: 'stat-value' }, value), h('div', { class: 'stat-label' }, label),
    hint ? h('div', { class: 'outreach-hint' }, hint) : null);

  /** A fold-out line under a table row, for a small form: closed until open(form). */
  const drawer = (keeper) => {
    const d = { slot: h('div', { class: 'outreach-drawer' }), row: null, isOpen: false,
      open(...children) { put(d.slot, children); if (d.row) d.row.hidden = false; if (!d.isOpen && keeper) keeper.open++; d.isOpen = true; },
      close() { put(d.slot); if (d.row) d.row.hidden = true; if (d.isOpen && keeper) keeper.open--; d.isOpen = false; } };
    return d;
  };

  /**
   * A table that turns into stacked cards on a narrow screen (admin.css): each
   * cell carries its column's name as data-label.
   *
   * heads: 'Label', '#Label' (a column of numbers), '~Label' (a column of
   *   buttons or boxes: the name is read out but not shown).
   * rows: a list of cells, or { cells, drawer } for a row with a fold-out line.
   *   A cell is text, an element, a list of both, or cell(content, class).
   */
  const table = (heads, rows, empty, kind = '') => {
    const head = heads.map((x) => ({ text: x.replace(/^[#~]/, ''), num: x[0] === '#', quiet: x[0] === '~' }));
    const span = String(head.length);
    const td = (c, i) => {
      const spec = c && c.cell ? c : { content: c };
      const cls = [head[i].num ? 'num' : '', spec.cls || ''].filter(Boolean).join(' ');
      return h('td', { class: cls || null, 'data-label': head[i].quiet ? null : head[i].text }, spec.content);
    };
    const body = rows.map((row) => {
      const cells = Array.isArray(row) ? row : row.cells;
      const main = h('tr', {}, cells.map(td));
      if (!row.drawer) return main;
      row.drawer.row = h('tr', { class: 'outreach-detail', hidden: '' }, h('td', { colspan: span }, row.drawer.slot));
      return [main, row.drawer.row];
    });
    return h('div', { class: 'outreach-scroll' }, h('table', { class: `data-table outreach-table${kind ? ` ${kind}` : ''}` },
      h('thead', {}, h('tr', {}, head.map((x) => h('th', { scope: 'col', class: x.num ? 'num' : null }, x.quiet ? h('span', { class: 'outreach-sr' }, x.text) : x.text)))),
      h('tbody', {}, rows.length ? body : h('tr', {}, h('td', { class: 'muted outreach-none', colspan: span }, empty)))));
  };

  /** A control under its label. */
  const field = (label, control, cls = '') => h('label', { class: `outreach-field${cls ? ` ${cls}` : ''}` }, h('span', {}, label), control);

  /** The <option>s of a select: `any` is the text of an empty first choice (null: none); `value` stays chosen even when the list lacks it. */
  const fill = (el, values, value = '', any = null) => {
    const all = value && !values.includes(value) ? [...values, value] : values;
    return put(el, any === null ? null : h('option', { value: '', selected: value ? null : '' }, any),
      all.map((v) => h('option', { value: v, selected: v === value ? '' : null }, v)));
  };
  const select = (values, value = '', any = null, attrs = {}) => fill(h('select', attrs), values, value, any);

  /** A group of tick boxes under a legend; values() gives the ticked ones. */
  const checks = (legend, values, picked = [], hint = '') => {
    const boxes = values.map((v) => [v, h('input', { type: 'checkbox', value: v, checked: picked.includes(v) ? '' : null })]);
    return {
      el: h('fieldset', { class: 'outreach-checks' }, h('legend', {}, legend),
        boxes.map(([v, box]) => h('label', { class: 'outreach-check' }, box, v)),
        hint ? h('span', { class: 'outreach-hint' }, hint) : null),
      values: () => boxes.filter(([, box]) => box.checked).map(([v]) => v),
    };
  };

  /**
   * A small form where the browser's prompt() used to be. Save runs `run`,
   * which closes the form itself when it worked; what it throws is shown beside
   * the buttons and the form stays. Cancel and Escape call `close`.
   */
  const smallForm = ({ title, controls, save = 'Save', run, close }) => {
    const error = h('p', { class: 'outreach-error', role: 'alert' });
    const submit = h('button', { class: 'primary', type: 'submit' }, save);
    return h('form', { class: 'outreach-small-form', 'aria-label': title,
      onsubmit: async (e) => {
        e.preventDefault();
        submit.disabled = true;
        put(error);
        try { await run(); } catch (err) { put(error, err.message); } finally { submit.disabled = false; }
      },
      onkeydown: (e) => { if (e.key === 'Escape') close(); } },
    controls, h('div', { class: 'outreach-actions' }, submit, h('button', { type: 'button', onclick: close }, 'Cancel')), error);
  };

  /**
   * The five tabs as a real tablist: one tab stop, arrow keys move between the
   * tabs, Enter or Space opens one. Each tab is a link, so it can be copied or
   * opened in another window; opening one changes the address, and the admin
   * then opens the screen again on that tab.
   */
  const tablist = (tabs, current, hrefOf, onopen) => {
    const els = tabs.map(([id, label]) => h('a', { role: 'tab', id: `outreach-tab-${id}`, href: hrefOf(id), class: id === current ? 'outreach-tab current' : 'outreach-tab',
      'aria-selected': String(id === current), 'aria-controls': 'outreach-panel', tabindex: id === current ? '0' : '-1' }, label));
    const el = h('div', { class: 'outreach-tabs', role: 'tablist', 'aria-label': 'Outreach',
      onclick: (e) => { if (els.includes(e.target)) onopen(); },
      onkeydown: (e) => {
        const at = els.indexOf(e.target);
        if (at < 0) return;
        const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: els.length - 1 }[e.key];
        if (to !== undefined) { e.preventDefault(); els[(to + els.length) % els.length].focus(); }
        if (e.key === ' ') { e.preventDefault(); onopen(); globalThis.location.hash = hrefOf(tabs[at][0]); }
        if (e.key === 'Enter') onopen();
      } }, els);
    return { el, current: els[tabs.findIndex(([id]) => id === current)] };
  };

  return { h, put, notice, actions, link, cell, tile, drawer, table, field, fill, select, checks, smallForm, tablist };
}

// tests/plugin-admin-screen.test.js — a plugin's screen, opened by the real admin.
//
// tests/plugin-admin.test.js covers the two halves separately: what the build
// publishes, and backend-data.js on its own. This one joins them. It builds the
// fixture site (whose "stamp" plugin contributes a screen) with this engine's
// admin beside it, then boots the built admin (dist/admin/js/app.js — it
// imports ../lib/, which exists only after the build) against just enough of a
// browser, and looks at what the screen was handed.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from '../build.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '.tmp-admin-screen');
const dist = path.join(root, 'dist');
fs.rmSync(root, { recursive: true, force: true });
fs.cpSync(path.join(here, 'fixtures', 'site'), root, { recursive: true });
for (const dir of ['admin', 'lib']) fs.cpSync(path.join(here, '..', dir), path.join(root, dir), { recursive: true });
await build({ root, outDir: dist, quiet: true });
const published = JSON.parse(fs.readFileSync(path.join(dist, 'api', 'site.json'), 'utf8'));

/** Just enough of an element for h(), show() and the dialogs, with its tree inspectable. */
function fakeElement(tag) {
  const el = { tag, attrs: {}, children: [], listeners: {}, classList: { add() {}, remove() {} },
    setAttribute(k, v) { el.attrs[k] = String(v); },
    addEventListener(type, fn) { (el.listeners[type] ||= []).push(fn); },
    append(...c) { el.children.push(...c); }, replaceChildren(...c) { el.children = c; },
    remove() {}, focus() {}, showModal() {}, close() { for (const fn of el.listeners.close || []) fn(); },
    querySelector(selector) { return all(el).find((c) => selector === `link[href="${c.attrs.href}"]`) || null; } };
  return el;
}
const all = (el) => (typeof el === 'object' && el ? [el, ...el.children.flatMap(all)] : []);
const byClass = (el, name) => all(el).find((c) => c.attrs.class === name);

const app = fakeElement('div');
const head = fakeElement('head');
const body = fakeElement('body');
const windowListeners = {};
const store = { 'plain.token': 'gho_live', 'plain.repo': 'o/r' };
globalThis.localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };
globalThis.sessionStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.document = { head, body, createElement: fakeElement, getElementById: () => app };
globalThis.window = { addEventListener: (type, fn) => { windowListeners[type] = fn; } };
globalThis.location = { hash: '#/stamp', search: '', hostname: 'fixture.test' };
// The admin reads ../api/site.json and imports each screen's module by the URL
// in it. That URL is site-absolute, which a browser resolves against the site
// and Node against the disk root — so point it at the same published file.
globalThis.fetch = async (url) => (String(url) === '../api/site.json'
  ? new Response(JSON.stringify({ ...published, adminScreens: published.adminScreens.map((s) => ({ ...s, module: pathToFileURL(path.join(dist, s.module.split('?')[0])).href + '?' + s.module.split('?')[1] })) }))
  : new Response('', { status: 404 }));

/** Go to a hash the way a browser does, and wait for the screen to be shown. */
const realSetTimeout = globalThis.setTimeout;
async function open(hash) {
  if (hash) { globalThis.location.hash = hash; windowListeners.hashchange(); }
  for (let i = 0; i < 200 && !byClass(app, 'stamp-screen'); i++) await new Promise((resolve) => realSetTimeout(resolve, 5));
  return byClass(app, 'stamp-screen');
}

// index.html loads js/app.js with the build's ?v= stamp, and the admin's other
// modules import it by that same URL — any other spelling would boot it twice.
const stamp = fs.readFileSync(path.join(dist, 'admin', 'index.html'), 'utf8').match(/js\/app\.js(\?v=[0-9a-f]{8})/)[1];
await import(pathToFileURL(path.join(dist, 'admin', 'js', 'app.js')).href + stamp);

test('a screen receives its plugin’s resolved options: manifest defaults under pluginOptions.<name>', async () => {
  // The fixture's manifest says note: "default-note", its site.config.json says "from-config".
  assert.deepEqual(published.pluginOptions, { stamp: { note: 'from-config', unchanged: 'keep' } });
  const screen = await open();
  assert.ok(screen, 'the stamp screen is shown');
  assert.equal(screen.attrs['data-note'], 'from-config');
  assert.ok(all(app).some((el) => el.tag === 'a' && el.attrs.href === '#/stamp' && el.attrs.class === 'current'), 'its sidebar link is current');
});

test('the plugin’s stylesheet is linked once, with the build’s stamp, however often its screen opens', async () => {
  const [entry] = published.adminScreens;
  assert.equal(entry.css, `/plugins/stamp/admin.css${stamp}`, 'stamped like the module, so a deploy refreshes it');
  assert.equal(entry.module, `/plugins/stamp/admin.js${stamp}`);
  assert.ok(fs.existsSync(path.join(dist, 'plugins', 'stamp', 'admin.css')));

  await open('#/stamp');
  await open('#/stamp');
  const links = all(head).filter((el) => el.tag === 'link');
  assert.deepEqual(links.map((el) => el.attrs), [{ rel: 'stylesheet', href: entry.css }]);
});

test('a screen can import a sibling module published through admin.files, stamped like every admin import', async () => {
  const module = fs.readFileSync(path.join(dist, 'plugins', 'stamp', 'admin.js'), 'utf8');
  assert.ok(module.includes(`from './admin-label.js${stamp}'`), 'the relative import carries the stamp, so the sibling is refreshed with the module');
  const screen = await open('#/stamp');
  assert.deepEqual(screen.children, ['stamp'], 'the label came from admin-label.js');
});

// --- sub-routes ---------------------------------------------------------------
// #/<id>/<rest…> reaches the screen as ctx.path. The admin does not keep a
// screen alive across hash changes: each one opens the screen again with the
// new path. Module scope is what survives (the module is imported once).

test('the rest of the hash reaches the screen as path: decoded segments, [] when there are none', async () => {
  assert.equal((await open('#/stamp')).attrs['data-path'], '[]');
  assert.equal((await open('#/stamp/campaigns/42')).attrs['data-path'], '["campaigns","42"]');
  assert.equal((await open('#/stamp/tag/caf%C3%A9%20%2F%20bar')).attrs['data-path'], '["tag","café / bar"]', 'each segment is decoded, so an encoded slash stays inside its segment');
  assert.equal((await open('#/stamp/')).attrs['data-path'], '[]', 'a trailing slash adds no empty segment');
  assert.ok(all(app).some((el) => el.tag === 'a' && el.attrs.href === '#/stamp' && el.attrs.class === 'current'), 'the sidebar link stays current on a sub-route');
});

test('a hash change inside a screen opens it again: a new element, the same module', async () => {
  const first = await open('#/stamp/a');
  const second = await open('#/stamp/b');
  assert.notEqual(first, second, 'the screen function ran again and returned a new element');
  assert.equal(Number(second.attrs['data-opened']), Number(first.attrs['data-opened']) + 1, 'module-level state carried over');
});

// --- toast, confirm, askText ----------------------------------------------------
// The admin's own message and dialogs, handed to the screen so it has no reason
// to call alert(), confirm() or prompt(). The fixture screen asks before it
// "stamps", then reports the outcome in a toast.

const text = (el) => (typeof el === 'string' ? el : el.children.map(text).join(''));
const dialogs = () => body.children.filter((el) => el.tag === 'dialog');
const toasts = () => body.children.filter((el) => el.tag === 'div' && /^toast /.test(el.attrs.class)).map((el) => `${el.attrs.class}: ${text(el)}`);
const settle = () => new Promise((resolve) => setImmediate(resolve));

test('confirm asks in the admin’s dialog and resolves true only for the confirming button', async (t) => {
  // toast() removes itself with timers; don't let them hold the test process open.
  globalThis.setTimeout = (fn, ms) => realSetTimeout(fn, ms).unref();
  t.after(() => { globalThis.setTimeout = realSetTimeout; });

  const screen = await open('#/stamp');
  const click = screen.listeners.click[0];

  click();
  const [dialog] = dialogs();
  assert.equal(dialog.attrs.class, 'ask');
  assert.equal(text(all(dialog).find((el) => el.tag === 'h2')), 'Stamp it?');
  assert.equal(text(all(dialog).find((el) => el.tag === 'p')), 'Ink is permanent.');
  const buttons = all(dialog).filter((el) => el.tag === 'button');
  assert.deepEqual(buttons.map((el) => [text(el), el.attrs.class]), [['Cancel', ''], ['Stamp', 'danger']]);
  buttons[1].listeners.click[0]();
  await settle();
  assert.deepEqual(toasts(), ['toast toast-success: Stamped.'], 'true → the screen’s toast');

  click();
  all(dialogs()[1]).find((el) => el.tag === 'button').listeners.click[0](); // Cancel
  await settle();
  click();
  dialogs()[2].close(); // Escape closes the dialog without choosing
  await settle();
  assert.deepEqual(toasts().slice(1), ['toast toast-success: Left blank.', 'toast toast-success: Left blank.'], 'Cancel and Escape are both false');
});

test('askText is the admin’s one-line prompt: the text, or null when cancelled', async () => {
  // The whole context, by name — the screen API is exactly this and nothing else.
  assert.equal((await open('#/stamp')).attrs['data-context'], 'apiFetch askText confirm dataScreen h options path siteInfo toast');
  const { askText } = await import(pathToFileURL(path.join(dist, 'admin', 'js', 'ui.js')).href + stamp);
  const before = dialogs().length;
  const answer = askText({ title: 'Name this stamp', value: 'Received' });
  const dialog = dialogs()[before];
  assert.equal(all(dialog).find((el) => el.tag === 'input').attrs.value, 'Received');
  all(dialog).filter((el) => el.tag === 'button').find((el) => text(el) === 'Cancel').listeners.click[0]();
  assert.equal(await answer, null);
});

test.after(() => fs.rmSync(root, { recursive: true, force: true }));

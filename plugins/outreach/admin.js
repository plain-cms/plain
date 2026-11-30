// plugins/outreach/admin.js — the Outreach screen: the owner's place for the
// emails a site sends to people it wants to reach (press, schools, partners).
// One sidebar link, five tabs:
//
//   Overview        what to do next, deliverability, the campaigns, what bounced
//   Contacts        the list, the import, what can be done to one contact
//   Campaigns       who gets it → draft → start → progress
//   Templates       preview an email, send yourself a test
//   Do not contact  addresses and domains that are never written to
//
// Everything lives in the site's own backend, which must speak the contract in
// README.md (GET /outreach/summary and nineteen more routes). dataScreen signs
// in and loads the summary; every other read and write goes through apiFetch,
// which attaches the same sign-in. This plugin never sees a token. Nothing is
// sent until a campaign is started, and then only by the backend's own sender.
//
// The address remembers the tab and the open record (#/outreach/campaigns/42).
// The admin opens the screen again on every change of the address, so what
// must outlive that is kept in `state` below; the files in lib/ hold one tab each.

import { TABS, settings, route, href, errorMessage, autoRefresh } from './lib/core.js';
import { kit } from './lib/ui.js';
import { overview } from './lib/overview.js';
import { contacts } from './lib/contacts.js';
import { campaigns } from './lib/campaigns.js';
import { templates } from './lib/templates.js';
import { suppressions } from './lib/suppressions.js';

const VIEWS = { overview, contacts, campaigns, templates, 'do-not-contact': suppressions };

// What outlives a re-open of the screen (this module is imported once per page load).
const state = {
  filter: {},          // the Contacts tab's filter
  offset: 0,           // …and its page
  selected: null,      // contact ids ticked for "New campaign from selected"
  previewSeen: false,  // a contact carried a `preview` field: the backend has per-contact site links
  catalog: null,       // GET /outreach/templates, asked once (a Promise)
  focusTab: false,     // a tab was just opened: put the focus back on it once the screen is drawn
};

const storage = {
  get(key) { try { return localStorage.getItem(key) || ''; } catch { return ''; } },
  set(key, value) { try { localStorage.setItem(key, value); } catch { /* private mode */ } },
};

export default {
  screens: {
    outreach: (ctx) => {
      const cfg = settings(ctx.options, ctx.siteInfo, globalThis.location?.host);
      const recall = (key) => storage.get(`${cfg.prefix}.outreach.${key}`);
      const remember = (key, value) => storage.set(`${cfg.prefix}.outreach.${key}`, value);
      // The address decides the tab; the one remembered is only for "#/outreach" with nothing after it.
      const { tab, rest } = route(ctx.path, recall('tab'));
      remember('tab', tab);

      /** GET (no body) or POST JSON. Resolves the parsed answer (null for a 204); rejects with the backend's own words and the status. */
      async function call(path, body) {
        const init = body === undefined ? { service: cfg.service }
          : { service: cfg.service, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
        const response = await ctx.apiFetch(path, init);
        const text = await response.text();
        let data = null;
        try { data = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
        if (!response.ok) throw Object.assign(new Error(errorMessage(data, response.status)), { status: response.status });
        return data;
      }

      const ui = kit(ctx.h);
      const { h, put } = ui;
      // What went wrong with the last action, kept on the page: a toast is gone in eight seconds, a list of blockers takes longer to read.
      const problem = h('p', { class: 'outreach-error outreach-problem', role: 'alert' });
      const app = {
        ...ui, cfg, state, call, recall, remember,
        summary: null,
        toast: ctx.toast, confirm: ctx.confirm,
        go: (hash) => { globalThis.location.hash = hash; },
        /** The backend's templates, asked once per page load; `fresh` asks again (the Templates tab). A failure is not kept. */
        catalog(fresh = false) {
          if (fresh || !state.catalog) {
            const asked = call('/outreach/templates');
            state.catalog = asked;
            asked.catch(() => { if (state.catalog === asked) state.catalog = null; });
          }
          return state.catalog;
        },
        /** Run a button's work with the button disabled; a failure is said in a toast and stays in the line above the tab. */
        async busy(button, work) {
          button.disabled = true;
          put(problem);
          try { return await work(); } catch (error) { put(problem, error.message); ctx.toast(error.message, 'error'); } finally { button.disabled = false; }
        },
        /** After an action changed a campaign: fetch the figures again, draw them, and keep refreshing if something now sends. */
        changed: async () => {},
        /** A view that learns late that a campaign is sending (one campaign, fetched after the screen is drawn) starts the refreshing with this. */
        watch: () => {},
      };

      return ctx.dataScreen({
        title: 'Outreach',
        path: '/outreach/summary',
        service: cfg.service,
        hint: 'Your backend decides who may see this: a GitHub sign-in with push access to the site’s repository, or the backend’s own admin token.',
        // Called with the summary on the first load and on every Refresh.
        render: (summary) => {
          app.summary = summary || {};
          const view = VIEWS[tab](app, app.summary, rest);
          const tabs = ui.tablist(TABS, tab, (id) => href(id), () => { state.focusTab = true; });
          const root = h('div', { class: 'outreach' }, tabs.el, problem,
            h('div', { id: 'outreach-panel', role: 'tabpanel', 'aria-labelledby': `outreach-tab-${tab}` }, view.el));
          if (view.refresh) {
            // While a campaign is sending, its figures refresh by themselves. The loop belongs to this drawing of the
            // screen and ends itself once `root` has left the page (another screen, another tab, a Refresh).
            const loop = autoRefresh({ sending: view.sending, alive: () => root.isConnected !== false, tick: () => (view.idle() ? view.refresh() : null) });
            app.changed = async (prefer) => { await view.refresh(prefer); loop.start(); };
            app.watch = loop.start;
          }
          if (state.focusTab) { state.focusTab = false; setTimeout(() => tabs.current.focus(), 0); }
          return root;
        },
      });
    },
  },
};

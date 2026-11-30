// fixture admin module — the admin imports this by the URL in api/site.json.
import { label } from './admin-label.js';

export default { screens: { stamp: ({ h, options }) => h('p', { class: 'stamp-screen', 'data-note': options.note }, label) } };

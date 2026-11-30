// fixture admin module — the admin imports this by the URL in api/site.json.
import { label } from './admin-label.js?v=0d856478';

export default { screens: { stamp: ({ h, options }) => h('p', { class: 'stamp-screen', 'data-note': options.note }, label) } };

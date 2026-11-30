// fixture admin module — the admin imports this by the URL in api/site.json.
import { label } from './admin-label.js';

let opened = 0; // module scope survives a re-mount; the element does not

export default { screens: { stamp: ({ h, options, path }) =>
  h('p', { class: 'stamp-screen', 'data-note': options.note, 'data-path': JSON.stringify(path), 'data-opened': ++opened }, label) } };

// Every menu the admin can switch on or off. A tool added to tools.js shows up in the admin panel by itself.
import { TOOLS } from './tools.js';

export const MENUS = [
  { id: 'verify', name: 'Verify a signed PDF', grp: 'Verify', sort: 0 },
  { id: 'library', name: 'Find your document', grp: 'Verify', sort: 1 },
  ...TOOLS.map((t, i) => ({ id: t.id, name: t.name, grp: t.group, sort: 10 + i })),
];

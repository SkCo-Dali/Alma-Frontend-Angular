// Las fuentes de Angular importan sin extensión ('./hl-core'); Node en ESM la exige.
import { register } from 'node:module';

register('./resolver-hook.mjs', import.meta.url);

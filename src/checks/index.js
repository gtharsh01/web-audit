import accessibility from './accessibility.js';
import links from './links.js';
import performance from './performance.js';
import security from './security.js';
import seo from './seo.js';

/** All check categories. Categories with `optIn: true` only run when requested. */
export const categories = [seo, security, accessibility, performance, links];

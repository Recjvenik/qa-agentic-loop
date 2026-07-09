// Class-prefix conventions for this CMS app (nirfShared.js / otherDetailsPages.js
// use "nirf-*" for structural elements and "nirf-select" as react-select's
// classNamePrefix). Overridable via QA_APP_PREFIX so these helpers can be
// reused against a different panel/app that follows the same BEM-ish
// convention with a different prefix, without editing the helpers themselves.
export const APP_PREFIX = process.env.QA_APP_PREFIX || 'nirf';
export const SELECT_PREFIX = `${APP_PREFIX}-select`;

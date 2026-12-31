// Small helpers the page scripts share.

/** The visitor asked for less motion. */
export const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
/** Resolves after ms milliseconds. */
export const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** The element with this id, if there is one. */
export const $ = (id: string) => document.getElementById(id);

// Browser adapters for @voisynk/core: audio through an <audio> element, and the local speech engine over HTTP.
// Used by every interface that runs in a web view: the Day 3 experiment page and the desktop app.
export { createHtmlAudio } from "./htmlAudio";
export { createHttpCache, createHttpEngine, type CacheCleared, type CacheStats } from "./httpEngine";
export { voiceLabel } from "./voices";

// Only the local Vite build defines this. Published sources keep all desktop features.
declare const __STUDIO_NOTES_STANDALONE__: boolean;
export const standaloneBuild = typeof __STUDIO_NOTES_STANDALONE__ !== "undefined" && __STUDIO_NOTES_STANDALONE__;

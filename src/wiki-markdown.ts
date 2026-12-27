// Wiki titles and aliases are literal text, even when converted to ordinary
// Markdown links for the reader, a completion or a folder import.
export function wikiLabel(value: string) {
  return value.trim().replace(/[\\[\]|\x60*_~&<>:]|%(?=%)/g, "\\$&");
}

export function wikiTitleUrl(title: string) {
  // The renderer applies emphasis before parsing destinations and ends a
  // destination at the first ')'. encodeURIComponent leaves these symbols raw.
  const encoded = encodeURIComponent(title).replace(/[()*_~]/g, ch => "%" + ch.charCodeAt(0).toString(16).toUpperCase());
  return "zicode-note://" + encoded;
}

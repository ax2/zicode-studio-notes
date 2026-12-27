// The picker is portalled out of the scrolling notebook tree. Keep the
// anchor visible when possible and let the grid scroll in short windows.
export function positionEmojiPicker(anchor: HTMLElement, picker: HTMLElement) {
  const place = () => {
    const box = anchor.getBoundingClientRect();
    const size = picker.getBoundingClientRect();
    const gap = parseFloat(getComputedStyle(picker).paddingInlineStart) || 0;
    const width = document.documentElement.clientWidth || window.innerWidth;
    const height = window.innerHeight;
    const below = Math.max(0, Math.min(height, height - box.bottom));
    const above = Math.max(0, Math.min(height, box.top));
    const flipped = size.height + 2 * gap > below && above > below;
    const room = flipped ? above : below;
    const left = Math.max(gap, Math.min(box.left, width - size.width - gap));
    picker.toggleAttribute("data-above", flipped);
    picker.style.left = `${left}px`;
    picker.style.setProperty("--notes-picker-edge", `${height - room}px`);
    picker.style.setProperty("--notes-picker-room", `${room}px`);
  };
  const resize = () => {
    place();
    const focused = document.activeElement;
    if (focused && picker.contains(focused)) focused.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  };
  place();
  const observer = typeof ResizeObserver === "function" ? new ResizeObserver(resize) : null;
  observer?.observe(anchor);
  observer?.observe(picker);
  window.addEventListener("resize", resize);
  window.addEventListener("scroll", place, true);
  return () => {
    observer?.disconnect();
    window.removeEventListener("resize", resize);
    window.removeEventListener("scroll", place, true);
  };
}

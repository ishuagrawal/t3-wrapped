/**
 * Follows the system's light or dark appearance, and tints the browser's own bars to match. Runs
 * before the first paint, so the page never flashes the wrong one.
 */
export function applySystemTheme() {
  const root = document.documentElement;
  root.classList.toggle("dark", matchMedia("(prefers-color-scheme: dark)").matches);
  const background = getComputedStyle(document.body).backgroundColor;
  root.style.backgroundColor = background;
  document.body.style.backgroundColor = background;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", background);
}

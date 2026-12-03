// Light / dark / system theme, remembered in localStorage. Applies class "dark" on <html>.
const KEY = 'downme-tema';
const MODES = ['sistema', 'claro', 'escuro'];
const media = window.matchMedia('(prefers-color-scheme: dark)');

export function getThemeMode() {
  const saved = localStorage.getItem(KEY);
  return MODES.includes(saved) ? saved : 'sistema';
}

function apply(mode) {
  const dark = mode === 'escuro' || (mode === 'sistema' && media.matches);
  document.documentElement.classList.toggle('dark', dark);
}

export function setThemeMode(mode) {
  localStorage.setItem(KEY, mode);
  apply(mode);
}

export function nextThemeMode(mode) {
  return MODES[(MODES.indexOf(mode) + 1) % MODES.length];
}

apply(getThemeMode());
media.addEventListener('change', () => apply(getThemeMode()));

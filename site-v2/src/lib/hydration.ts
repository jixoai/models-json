// Distinguishes the first client render after hydrating prerendered HTML from a
// fresh CSR mount. Providers use it to render the same initial (English/light)
// state as the static HTML, then sync URL/storage/theme in effects.

let hydrating = false;

export function beginHydration(): void {
  hydrating = true;
}

export function endHydration(): void {
  hydrating = false;
}

export function isHydrating(): boolean {
  return hydrating;
}

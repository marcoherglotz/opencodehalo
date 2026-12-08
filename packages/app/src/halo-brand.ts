// The server injects data-halo-name on <html> when halo.name is configured (see
// cli/services/web-ui.ts). The label turns each fleet machine into a distinct window title and
// installed-PWA name, e.g. "OpenCodeHalo - L9"; unset keeps the plain brand.
export function haloBrand() {
  const name = document.documentElement.dataset.haloName
  return name ? `OpenCodeHalo - ${name}` : "OpenCodeHalo"
}

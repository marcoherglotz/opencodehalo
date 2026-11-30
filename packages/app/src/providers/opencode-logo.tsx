// Halo brand mark: the "h" glyph of the OpenCodeHalo wordmark (fire-gradient brand asset
// lives in packages/app/public/brand/); rendered in currentColor so it adapts to the theme.
export function OpenCodeLogo(props: { class?: string }) {
  return (
    <svg
      data-component="opencode-logo"
      aria-hidden="true"
      class={props.class}
      viewBox="0 0 73.846 110.143"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <path
        d="M55.384 36.429H18.461L18.261 110.143H55.384ZM73.846 110.143H0V0H18.461V18H73.846Z"
        fill="currentColor"
        fill-rule="evenodd"
      />
    </svg>
  )
}

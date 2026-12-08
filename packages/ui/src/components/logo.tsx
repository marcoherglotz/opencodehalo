import { createUniqueId, type ComponentProps } from "solid-js"

// Halo brand mark: the "h" of the OpenCodeHalo wordmark.
export const Mark = (props: { class?: string }) => {
  return (
    <svg
      data-component="logo-mark"
      classList={{ [props.class ?? ""]: !!props.class }}
      viewBox="0 0 73.846 110.143"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <path
        data-slot="logo-logo-mark-shadow"
        d="M55.384 110.143H18.461V36.429H55.384V110.143Z"
        fill="var(--icon-weak-base)"
      />
      <path
        data-slot="logo-logo-mark-h"
        d="M55.384 36.429H18.461L18.261 110.143H55.384ZM73.846 110.143H0V0H18.461V18H73.846Z"
        fill="var(--icon-strong-base)"
      />
    </svg>
  )
}

export const Splash = (props: Pick<ComponentProps<"svg">, "ref" | "class">) => {
  return (
    <svg
      ref={props.ref}
      data-component="logo-splash"
      classList={{ [props.class ?? ""]: !!props.class }}
      viewBox="0 0 80 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <path d="M60 80H20V40H60V80Z" fill="var(--icon-base)" />
      <path d="M60 20H20V80H60V20ZM80 100H0V0H80V100Z" fill="var(--icon-strong-base)" />
    </svg>
  )
}

// The 354×42 OpenCodeHalo wordmark: "open" and "code" in theme tokens, "halo" in the fire gradient.
export const Logo = (props: { class?: string }) => {
  const fire = createUniqueId()

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 354 42"
      fill="none"
      classList={{ [props.class ?? ""]: !!props.class }}
    >
      <defs>
        <linearGradient id={fire} x1="0" y1="0" x2="0" y2="36" gradientUnits="userSpaceOnUse">
          <stop offset="0" stop-color="var(--halo-fire-top)" />
          <stop offset="0.45" stop-color="var(--halo-fire-mid)" />
          <stop offset="1" stop-color="var(--halo-fire-bottom)" />
        </linearGradient>
      </defs>
      <g>
        <path d="M18 30H6V18H18V30Z" fill="#282828" />
        <path d="M18 12H6V30H18V12ZM24 36H0V6H24V36Z" fill="#5a5858" />
        <path d="M48 30H36V18H48V30Z" fill="#282828" />
        <path d="M36 30H48V12H36V30ZM54 36H36V42H30V6H54V36Z" fill="#5a5858" />
        <path d="M84 24V30H66V24H84Z" fill="#282828" />
        <path d="M84 24H66V30H84V36H60V6H84V24ZM66 18H78V12H66V18Z" fill="#5a5858" />
        <path d="M108 36H96V18H108V36Z" fill="#282828" />
        <path d="M108 12H96V36H90V6H108V12ZM114 36H108V12H114V36Z" fill="#5a5858" />
        <path d="M144 30H126V18H144V30Z" fill="#282828" />
        <path d="M144 12H126V30H144V36H120V6H144V12Z" fill="#5a5858" />
        <path d="M168 30H156V18H168V30Z" fill="#282828" />
        <path d="M168 12H156V30H168V12ZM174 36H150V6H174V36Z" fill="#5a5858" />
        <path d="M198 30H186V18H198V30Z" fill="#282828" />
        <path d="M198 12H186V30H198V12ZM204 36H180V6H198V0H204V36Z" fill="#5a5858" />
        <path d="M234 24V30H216V24H234Z" fill="#282828" />
        <path d="M216 12V18H228V12H216ZM234 24H216V30H234V36H210V6H234V24Z" fill="#5a5858" />
        <path d="M240 36H264V18H240Z" fill="#282828" />
        <path d="M258 12H246L246 36H258ZM264 36H240V0H246V6H264Z" fill={`url(#${fire})`} />
        <path d="M288 30H276V24H288V30Z" fill="#282828" />
        <path
          d="M288 30V24L276 24V30ZM270 18H276L279 18L283 18L288 18V12L270 12V6H276L282 6L288 6L294 6V36H270V32V27V24Z"
          fill={`url(#${fire})`}
        />
        <path d="M300 36H324V18H300Z" fill="#282828" />
        <path d="M306 12V18ZM306 24V30H324V36H300V0H306Z" fill={`url(#${fire})`} />
        <path d="M348 30H336V18H348V30Z" fill="#282828" />
        <path d="M348 12H336V30H348ZM354 36H330V6H354Z" fill={`url(#${fire})`} />
      </g>
    </svg>
  )
}

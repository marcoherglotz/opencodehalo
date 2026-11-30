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
      <path data-slot="logo-logo-mark-shadow" d="M55.384 110.143H18.461V36.429H55.384V110.143Z" fill="var(--icon-weak-base)" />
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

// The 352×42 OpenCodeHalo wordmark: "open" and "code" in theme tokens, "halo" in the fire gradient.
export const Logo = (props: { class?: string }) => {
  const fire = createUniqueId()

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 352 42"
      fill="none"
      classList={{ [props.class ?? ""]: !!props.class }}
    >
      <defs>
        <linearGradient id={fire} x1="0" y1="0" x2="0" y2="36" gradientUnits="userSpaceOnUse">
          <stop offset="0" stop-color="#ff5400" />
          <stop offset="0.45" stop-color="#d90429" />
          <stop offset="1" stop-color="#660708" />
        </linearGradient>
      </defs>
      <g>
        <path d="M18 30H6V18H18V30Z" fill="var(--icon-weak-base)" />
        <path d="M18 12H6V30H18V12ZM24 36H0V6H24V36Z" fill="var(--icon-base)" />
        <path d="M48 30H36V18H48V30Z" fill="var(--icon-weak-base)" />
        <path d="M36 30H48V12H36V30ZM54 36H36V42H30V6H54V36Z" fill="var(--icon-base)" />
        <path d="M84 24V30H66V24H84Z" fill="var(--icon-weak-base)" />
        <path d="M84 24H66V30H84V36H60V6H84V24ZM66 18H78V12H66V18Z" fill="var(--icon-base)" />
        <path d="M108 36H96V18H108V36Z" fill="var(--icon-weak-base)" />
        <path d="M108 12H96V36H90V6H108V12ZM114 36H108V12H114V36Z" fill="var(--icon-base)" />
        <path d="M144 30H126V18H144V30Z" fill="var(--icon-weak-base)" />
        <path d="M144 12H126V30H144V36H120V6H144V12Z" fill="var(--icon-strong-base)" />
        <path d="M168 30H156V18H168V30Z" fill="var(--icon-weak-base)" />
        <path d="M168 12H156V30H168V12ZM174 36H150V6H174V36Z" fill="var(--icon-strong-base)" />
        <path d="M198 30H186V18H198V30Z" fill="var(--icon-weak-base)" />
        <path d="M198 12H186V30H198V12ZM204 36H180V6H198V0H204V36Z" fill="var(--icon-strong-base)" />
        <path d="M234 24V30H216V24H234Z" fill="var(--icon-weak-base)" />
        <path d="M216 12V18H228V12H216ZM234 24H216V30H234V36H210V6H234V24Z" fill="var(--icon-strong-base)" />
        <path d="M257.66 35.86H245.57V11.86H257.66V35.86Z" fill="var(--icon-weak-base)" />
        <path d="M257.66 11.86H245.64L245.57 35.86H257.66ZM263.67 35.86H239.63V0H245.64V5.86H263.67Z" fill={`url(#${fire})`} />
        <path d="M286.96 30.14H274.94V24.14H286.96V30.14Z" fill="var(--icon-weak-base)" />
        <path
          d="M286.96 30.14V24.14L274.94 24.14V30.14ZM268.93 18.14H274.94L277.95 18.14L282.45 18.14L286.96 18.14V12.14L268.93 12.14V6.14H274.94L280.95 6.14L286.96 6.14L292.97 6.14V36.14H268.93V31.64V27.14V24.14Z"
          fill={`url(#${fire})`}
        />
        <path d="M304.24 24.23V30.23H322.28V36.23H298.23V0H304.24Z" fill={`url(#${fire})`} />
        <path d="M345.57 30.14H333.55V12.14H345.57V30.14Z" fill="var(--icon-weak-base)" />
        <path d="M345.57 12.14H333.55V30.14H345.57ZM351.58 36.14H327.53V6.14H351.58Z" fill={`url(#${fire})`} />
      </g>
    </svg>
  )
}

import { createUniqueId, For, Show, type ComponentProps } from "solid-js"

// OpenCodeHalo wordmark: "open" and "code" in brand grey, "halo" in the fire gradient
// (orange -> red -> dark red, after the Halogen runtime). Geometry, counter shadows and
// kerning follow the approved brand SVGs in packages/app/public/brand/.
const GREY = "#5a5858"
const SHADOW = "#282828"

const COUNTERS = [
  [0.057, 55.025],
  [92.115, 54.475],
  [185.076, 54.786],
  [276.964, 54.761],
  [368.936, 54.938],
  [462.016, 54.689],
  [553.987, 55.034],
  [646.035, 54.813],
  [735.656, 54.689],
  [825.967, 55.512],
  [916.01, 55.902],
  [1005.893, 54.958],
] as const

const OPEN = [
  "M55.3846 36.4286H18.4615V91.7143H55.3846V36.4286ZM73.8462 110.143H0V18H73.8462V110.143Z",
  "M110.462 91.7143H147.385V36.4286H110.462V91.7143ZM165.846 110.143H110.462V128.571H92V18H165.846V110.143Z",
  "M258.846 73.2857H203.462V91.7143H258.846V110.143H185V18H258.846V73.2857ZM203.462 54.8571H240.385V36.4286H203.462V54.8571Z",
  "M332.385 36.4286H295.462V110.143H277V18H332.385V36.4286ZM350.846 110.143H332.385V36.4286H350.846V110.143Z",
] as const

const CODE = [
  "M442.846 36.4286H387.462V91.7143H442.846V110.143H369V18H442.846V36.4286Z",
  "M517.385 36.4286H480.462V91.7143H517.385V36.4286ZM535.846 110.143H462V18H535.846V110.143Z",
  "M609.385 36.8571H572.462V92.1429H609.385V36.8571ZM627.846 110.571H554V18.4286H609.385V0H627.846V110.571Z",
  "M664.462 36.4286V54.8571H701.385V36.4286H664.462ZM719.846 73.2857H664.462V91.7143H719.846V110.143H646V18H719.846V73.2857Z",
] as const

const HALO = [
  "M791.384 36.4286H754.461L754.262 110.143H791.385ZM809.846 110.143H736V0H754.461V18H809.846Z",
  "M881.384 92.5719V74.1434L844.461 74.1435V92.5719ZM826 55.7148H844.461L853.692 55.7148L867.538 55.7148L881.384 55.7148V37.2865L826 37.2862V18.8575H844.462L862.923 18.8575L881.385 18.8575L899.846 18.8575V111.001H826V97.1791V83.3577V74.1435Z",
  "M934.462 37.5663V55.9944ZM934.462 74.423V92.8516H989.846V111.28H916V0H934.462Z",
  "M1061.384 37.2866H1024.461V92.5723H1061.384ZM1079.846 111.001H1006V18.858H1079.846Z",
] as const

export function Wordmark(
  props: Pick<ComponentProps<"svg">, "class"> & { fade?: boolean; muted?: boolean; outline?: boolean },
) {
  const mask = createUniqueId()
  const maskGradient = createUniqueId()
  const fire = createUniqueId()
  const solid = !props.outline
  const pathLength = props.outline ? 1 : undefined

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 1079.846 129"
      fill="none"
      classList={{
        [props.class ?? ""]: !!props.class,
        "overflow-visible [&_path]:[vector-effect:non-scaling-stroke]": props.outline,
      }}
    >
      <g opacity={props.muted === false ? 1 : 0.6} class="[[data-color-scheme=dark]_&]:opacity-100">
        <g mask={props.fade === false ? undefined : `url(#${mask})`}>
          <g
            opacity={props.muted === false ? 1 : 0.16 * 0.7}
            fill={solid ? undefined : "none"}
            stroke={solid ? undefined : "currentColor"}
            stroke-width={solid ? undefined : 1}
          >
            <Show when={solid}>
              <g fill={SHADOW}>
                <For each={COUNTERS}>
                  {([x, y]) => <rect x={x} y={y} width={73.733} height={55.346} />}
                </For>
              </g>
            </Show>
            <g fill={solid ? GREY : undefined}>
              <For each={[...OPEN, ...CODE]}>
                {(d) => (
                  <path pathLength={pathLength} d={d} />
                )}
              </For>
            </g>
            <g fill={solid ? `url(#${fire})` : undefined}>
              <For each={HALO}>
                {(d) => (
                  <path pathLength={pathLength} d={d} />
                )}
              </For>
            </g>
          </g>
        </g>
      </g>
      <defs>
        <linearGradient
          id={fire}
          x1="0"
          y1="0"
          x2="0"
          y2="110.143"
          gradientUnits="userSpaceOnUse"
          gradientTransform="translate(738.462)"
        >
          <stop stop-color="#ff5400" offset="0" />
          <stop stop-color="#d90429" offset="0.45" />
          <stop stop-color="#660708" offset="1" />
        </linearGradient>
        <mask id={mask} style="mask-type:alpha" maskUnits="userSpaceOnUse" x="0" y="0" width="1079.846" height="129">
          <rect width="1079.846" height="129" fill={`url(#${maskGradient})`} />
        </mask>
        <linearGradient id={maskGradient} x1="539.923" y1="68" x2="539.923" y2="129" gradientUnits="userSpaceOnUse">
          <stop stop-color="white" stop-opacity="0.7" />
          <stop offset="1" stop-color="white" stop-opacity="0" />
        </linearGradient>
      </defs>
    </svg>
  )
}

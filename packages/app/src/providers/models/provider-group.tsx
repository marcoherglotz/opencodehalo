import { Icon } from "@opencode/ui/icon"
import { IconButton } from "@opencode/ui/icon-button"
import { Menu } from "@opencode/ui/menu"
import { ProviderIcon } from "@opencode/ui/provider-icon"
import type { JSX } from "solid-js"
import { createMemo, For, Match, Show, Switch } from "solid-js"
import { providerIconID } from "@/providers/provider-icon"
import { useLanguage } from "@/runtime/i18n/language"
import customManagedProvider from "@/providers/custom-managed-provider.svg"
import "@/settings/settings.css"

type ModelProvider = { id: string; canonical?: string; name: string }

type ModelItem = { provider: ModelProvider; cost?: { input: number } }

type ModelGroup<T> = { category: string; items: T[] }

function CustomManagedProviderIcon(props: { class?: string }) {
  return <img data-component="custom-managed-provider-icon" src={customManagedProvider} alt="" class={props.class} />
}

export function ProviderModelIcon(props: { provider: ModelProvider; class?: string }) {
  const icon = () => providerIconID(props.provider)

  return (
    <Switch>
      <Match when={icon()} keyed>
        {(id) => <ProviderIcon id={id} width={16} height={16} class={props.class} />}
      </Match>
      <Match when={true}>
        <CustomManagedProviderIcon class={`size-4 ${props.class ?? ""}`} />
      </Match>
    </Switch>
  )
}

/** Provider sections for a model list, one per provider, in the order the picker lists them. */
export function ProviderModelSections<T extends ModelItem>(props: {
  groups: ModelGroup<T>[]
  expanded: (key: string) => boolean
  disabled: boolean
  onExpandedChange: (key: string, expanded: boolean) => void
  rows: (items: T[]) => JSX.Element
  /** Trailing control in a direct provider's header. */
  action?: (group: ModelGroup<T>) => JSX.Element
  /** Shows direct providers as cards like the Console's providers, instead of section headers. */
  cards?: boolean
  onSetVisibility?: (providerID: string, visible: boolean) => void
  ref?: (providerID: string, element: HTMLElement) => void
}) {
  const sections = createMemo(() => props.groups)

  function Header(input: { id: string; icon: JSX.Element; title: JSX.Element; action?: JSX.Element }) {
    return (
      <h3 class="settings-models-group-header justify-between">
        <button
          type="button"
          class="settings-models-group-trigger"
          aria-expanded={props.expanded(input.id)}
          disabled={props.disabled}
          onClick={() => props.onExpandedChange(input.id, !props.expanded(input.id))}
        >
          <span class="settings-models-group-chevron">
            <Icon name="chevron-down" classList={{ collapsed: !props.expanded(input.id) }} />
          </span>
          <span class="settings-models-group-label">
            {input.icon}
            <bdi class="settings-models-group-title">{input.title}</bdi>
          </span>
        </button>
        {input.action}
      </h3>
    )
  }

  return (
    <For each={sections()}>
      {(group) => (
        <Show
          when={props.cards}
          fallback={
            <section
              ref={(element) => props.ref?.(group.category, element)}
              class="settings-section"
              data-component="settings-models-provider"
              data-expanded={props.expanded(group.category) ? "" : undefined}
            >
              <Header
                id={group.category}
                icon={<ProviderModelIcon provider={group.items[0].provider} class="shrink-0" />}
                title={group.items[0].provider.name}
                action={
                  <Show
                    when={props.action}
                    fallback={
                      <Show when={props.onSetVisibility} keyed>
                        {(setVisibility) => (
                          <ProviderVisibilityMenu
                            onSelect={(visible) => setVisibility(group.items[0].provider.id, visible)}
                          />
                        )}
                      </Show>
                    }
                  >
                    {(action) => action()(group)}
                  </Show>
                }
              />
              <Show when={props.expanded(group.category)}>{props.rows(group.items)}</Show>
            </section>
          }
        >
          <ProviderModelGroup
            ref={(element) => props.ref?.(group.category, element)}
            provider={group.items[0].provider}
            expanded={props.expanded(group.category)}
            disabled={props.disabled}
            onSetVisibility={
              props.onSetVisibility ? (visible) => props.onSetVisibility?.(group.items[0].provider.id, visible) : undefined
            }
            onExpandedChange={(value) => props.onExpandedChange(group.category, value)}
          >
            {props.rows(group.items)}
          </ProviderModelGroup>
        </Show>
      )}
    </For>
  )
}

function ProviderVisibilityMenu(props: { onSelect: (visible: boolean) => void }) {
  const language = useLanguage()

  return (
    <Menu gutter={4} modal={false} placement="bottom-end">
      <Menu.Trigger
        as={IconButton}
        variant="ghost-muted"
        size="small"
        class="shrink-0"
        icon={<Icon name="outline-dots" />}
        aria-label={language.t("common.moreOptions")}
      />
      <Menu.Portal>
        <Menu.Content>
          <Menu.Item onSelect={() => props.onSelect(true)}>{language.t("settings.models.enableAll")}</Menu.Item>
          <Menu.Item onSelect={() => props.onSelect(false)}>{language.t("settings.models.disableAll")}</Menu.Item>
        </Menu.Content>
      </Menu.Portal>
    </Menu>
  )
}

export function ProviderModelGroup(props: {
  provider: ModelProvider
  name?: string
  expanded: boolean
  disabled?: boolean
  onSetVisibility?: (visible: boolean) => void
  children: JSX.Element
  ref?: (element: HTMLElement) => void
  onExpandedChange: (expanded: boolean) => void
}) {
  return (
    <section
      ref={props.ref}
      class="provider-model-group"
      data-component="provider-model-group"
      data-provider={props.provider.id}
      data-expanded={props.expanded ? "" : undefined}
    >
      <h3 class="provider-model-group-header">
        <button
          type="button"
          class="provider-model-group-trigger"
          aria-expanded={props.expanded}
          disabled={props.disabled}
          onClick={() => props.onExpandedChange(!props.expanded)}
        >
          <span class="provider-model-group-label">
            <ProviderModelIcon provider={props.provider} class="shrink-0" />
            <bdi class="provider-model-group-title">{props.name ?? props.provider.name}</bdi>
            <Icon
              name="chevron-down"
              classList={{ "provider-model-group-chevron": true, collapsed: !props.expanded }}
            />
          </span>
        </button>
        <Show when={props.onSetVisibility} keyed>
          {(setVisibility) => (
            <div class="provider-model-group-actions">
              <ProviderVisibilityMenu onSelect={setVisibility} />
            </div>
          )}
        </Show>
      </h3>
      <Show when={props.expanded}>
        <div class="provider-model-group-models">{props.children}</div>
      </Show>
    </section>
  )
}

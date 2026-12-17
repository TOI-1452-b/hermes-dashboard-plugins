/**
 * Hermes Dashboard — desktop half.
 *
 * Adds a "Dashboard" entry to the sidebar and a page at /hermes-dashboard.
 * A gear button in the page header opens a small overview of the widgets
 * that can be added to (or removed from) the dashboard; the choice is saved
 * per user with ctx.storage.
 *
 * Styling rule: everything is drawn with Hermes' own SDK components, page
 * classes and theme tokens (--ui-*, --portal-*), never hardcoded colors, so
 * the page follows every theme / appearance change made in Hermes.
 *
 * Plain ESM loaded uncompiled by the desktop app: UI is jsx() calls, and only
 * @hermes/plugin-sdk, react and react/jsx-runtime may be imported.
 */

import {
  atom,
  Button,
  Codicon,
  cn,
  compactNumber,
  EmptyState,
  haptic,
  host,
  PALETTE_AREA,
  Popover,
  PopoverContent,
  PopoverTrigger,
  ROUTES_AREA,
  SIDEBAR_NAV_AREA,
  Switch,
  Tip,
  usePluginI18n,
  useValue
} from '@hermes/plugin-sdk'
import { useEffect, useState } from 'react'
import { jsx, jsxs } from 'react/jsx-runtime'

const ID = 'hermes-dashboard'
const PATH = '/hermes-dashboard'
const STORAGE_KEY = 'widgets'

// ---------------------------------------------------------------------------
// Theme-aware surface styles. Portal tokens exist in the redesigned shell; the
// --ui-* fallbacks keep the classic shell themed too.
// ---------------------------------------------------------------------------

const CARD_STYLE = {
  background: 'var(--portal-surface-card, var(--ui-bg-quaternary))',
  borderRadius: 'var(--portal-radius-card, 0.75rem)',
  boxShadow: 'inset 0 0 0 1px var(--portal-stroke-hairline, var(--ui-stroke-secondary))'
}

const COLLECTION_STYLE = {
  background: 'var(--portal-surface-collection, transparent)',
  borderRadius: 'var(--portal-radius-surface, 1rem)'
}

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

function show(value) {
  if (value === null || value === undefined || value === '') return '—'
  if (typeof value === 'object') {
    return value.name || value.label || value.id || value.model || '—'
  }
  return String(value)
}

function totalTokens(usage) {
  if (!usage || typeof usage !== 'object') return null
  const direct = usage.total_tokens ?? usage.totalTokens ?? usage.total
  if (typeof direct === 'number') return direct
  const input = usage.input_tokens ?? usage.inputTokens ?? usage.prompt_tokens ?? 0
  const output = usage.output_tokens ?? usage.outputTokens ?? usage.completion_tokens ?? 0
  const sum = (Number(input) || 0) + (Number(output) || 0)
  return sum > 0 ? sum : null
}

function lastSegment(path) {
  if (!path || typeof path !== 'string') return null
  const parts = path.split(/[\\/]/).filter(Boolean)
  return parts[parts.length - 1] || path
}

// ---------------------------------------------------------------------------
// Widget values — each reads one host atom in its own leaf component.
// ---------------------------------------------------------------------------

function GatewayValue() {
  const t = usePluginI18n(ID)
  const state = useValue(host.state.gateway)
  const open = state === 'open'
  return jsxs('span', {
    className: 'inline-flex items-center gap-2',
    children: [
      jsx('span', {
        'aria-hidden': true,
        className: 'size-2 rounded-full',
        style: { background: open ? 'var(--ui-accent, var(--dt-primary))' : 'var(--ui-text-quaternary)' }
      }),
      open ? t('values.connected') : show(state)
    ]
  })
}

function ModelValue() {
  return show(useValue(host.state.model))
}

function ProfileValue() {
  return show(useValue(host.state.profile))
}

function AgentValue() {
  const t = usePluginI18n(ID)
  return useValue(host.state.busy) ? t('values.working') : t('values.idle')
}

function SessionValue() {
  const t = usePluginI18n(ID)
  const id = useValue(host.state.focusedStoredSessionId)
  return id ? String(id).slice(0, 8) : t('values.noSession')
}

function UsageValue() {
  const t = usePluginI18n(ID)
  const total = totalTokens(useValue(host.state.focusedUsage))
  return total === null ? '—' : t('values.tokens', compactNumber(total))
}

function WorkspaceValue() {
  const cwd = useValue(host.state.cwd)
  return jsx('span', { title: cwd || undefined, children: show(lastSegment(cwd)) })
}

function ClockValue() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(timer)
  }, [])
  return jsxs('span', {
    className: 'flex flex-col',
    children: [
      jsx('span', {
        className: 'tabular-nums',
        children: now.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      }),
      jsx('span', {
        className: 'text-xs font-normal text-(--ui-text-tertiary)',
        children: now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })
      })
    ]
  })
}

/** Every widget the user can add. `id` is what gets saved, so never rename one. */
const WIDGETS = [
  { id: 'gateway', icon: 'radio-tower', Value: GatewayValue },
  { id: 'model', icon: 'sparkle', Value: ModelValue },
  { id: 'profile', icon: 'account', Value: ProfileValue },
  { id: 'agent', icon: 'robot', Value: AgentValue },
  { id: 'session', icon: 'comment-discussion', Value: SessionValue },
  { id: 'usage', icon: 'graph', Value: UsageValue },
  { id: 'workspace', icon: 'folder', Value: WorkspaceValue },
  { id: 'clock', icon: 'clock', Value: ClockValue }
]
const WIDGET_IDS = new Set(WIDGETS.map(w => w.id))
const DEFAULT_LAYOUT = ['gateway', 'model', 'profile', 'agent']

// ---------------------------------------------------------------------------
// Layout state: a plugin-local atom, persisted with ctx.storage.
// ---------------------------------------------------------------------------

const $layout = atom(DEFAULT_LAYOUT)
let storage = null

function sanitize(list) {
  if (!Array.isArray(list)) return null
  const seen = new Set()
  return list.filter(id => WIDGET_IDS.has(id) && !seen.has(id) && seen.add(id))
}

function saveLayout(next) {
  $layout.set(next)
  try {
    const pending = storage?.set(STORAGE_KEY, next)
    if (pending && typeof pending.catch === 'function') pending.catch(() => {})
  } catch {
    // Storage is a convenience; the in-memory layout still works.
  }
}

function loadLayout() {
  try {
    Promise.resolve(storage?.get(STORAGE_KEY))
      .then(saved => {
        const list = sanitize(saved)
        if (list) $layout.set(list)
      })
      .catch(() => {})
  } catch {
    // Keep the default layout.
  }
}

function toggleWidget(id, on) {
  const current = $layout.get()
  const next = on ? (current.includes(id) ? current : [...current, id]) : current.filter(w => w !== id)
  saveLayout(next)
}

// ---------------------------------------------------------------------------
// UI
// ---------------------------------------------------------------------------

function WidgetCard({ widget }) {
  const t = usePluginI18n(ID)
  return jsxs('div', {
    className: 'group relative flex min-h-24 flex-col justify-between gap-3 p-4',
    style: CARD_STYLE,
    children: [
      jsxs('div', {
        className: 'flex items-center gap-2 text-xs text-(--ui-text-tertiary)',
        children: [
          jsx(Codicon, { name: widget.icon, size: '0.875rem' }),
          jsx('span', { className: 'min-w-0 flex-1 truncate', children: t(`widgets.${widget.id}.name`) }),
          jsx(Tip, {
            label: t('remove'),
            children: jsx(Button, {
              'aria-label': t('remove'),
              className: 'opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100',
              onClick: () => {
                haptic('tap')
                toggleWidget(widget.id, false)
              },
              size: 'icon-xs',
              type: 'button',
              variant: 'ghost',
              children: jsx(Codicon, { name: 'close' })
            })
          })
        ]
      }),
      jsx('div', {
        className: 'min-w-0 truncate text-base font-medium text-(--ui-text-primary)',
        children: jsx(widget.Value, {})
      })
    ]
  })
}

function WidgetPickerRow({ widget, enabled }) {
  const t = usePluginI18n(ID)
  const labelId = `${ID}-picker-${widget.id}`
  return jsxs('label', {
    className: 'flex cursor-pointer items-center gap-3 rounded-md px-2 py-2 hover:bg-(--chrome-action-hover)',
    htmlFor: labelId,
    children: [
      jsx('span', {
        className: 'grid size-8 shrink-0 place-items-center rounded-md text-(--ui-text-secondary)',
        style: { background: 'var(--portal-surface-control, var(--ui-bg-quaternary))' },
        children: jsx(Codicon, { name: widget.icon })
      }),
      jsxs('span', {
        className: 'flex min-w-0 flex-1 flex-col',
        children: [
          jsx('span', {
            className: 'truncate text-sm text-(--ui-text-primary)',
            children: t(`widgets.${widget.id}.name`)
          }),
          jsx('span', {
            className: 'truncate text-xs text-(--ui-text-tertiary)',
            children: t(`widgets.${widget.id}.description`)
          })
        ]
      }),
      jsx(Switch, {
        checked: enabled,
        id: labelId,
        onCheckedChange: on => {
          haptic('tap')
          toggleWidget(widget.id, on)
        },
        size: 'xs'
      })
    ]
  })
}

function WidgetPicker() {
  const t = usePluginI18n(ID)
  const layout = useValue($layout)
  const active = new Set(layout)

  return jsxs(Popover, {
    children: [
      jsx(Tip, {
        label: t('customize'),
        children: jsx(PopoverTrigger, {
          asChild: true,
          children: jsx(Button, {
            'aria-label': t('customize'),
            size: 'icon-sm',
            type: 'button',
            variant: 'ghost',
            children: jsx(Codicon, { name: 'settings-gear', size: '1rem' })
          })
        })
      }),
      jsxs(PopoverContent, {
        align: 'end',
        className: 'w-80 p-2',
        children: [
          jsxs('div', {
            className: 'flex items-baseline justify-between gap-2 px-2 pt-1 pb-2',
            children: [
              jsx('div', { className: 'text-sm font-medium text-(--ui-text-primary)', children: t('picker.title') }),
              jsx('div', {
                className: 'text-xs tabular-nums text-(--ui-text-tertiary)',
                children: t('picker.count', layout.length, WIDGETS.length)
              })
            ]
          }),
          jsx('div', {
            className: 'flex max-h-[22rem] flex-col overflow-y-auto',
            children: WIDGETS.map(widget =>
              jsx(WidgetPickerRow, { enabled: active.has(widget.id), widget }, widget.id)
            )
          }),
          jsx('div', {
            className: 'mt-1 flex justify-end border-t border-(--ui-stroke-secondary) px-1 pt-2',
            children: jsx(Button, {
              onClick: () => saveLayout(DEFAULT_LAYOUT),
              size: 'xs',
              type: 'button',
              variant: 'ghost',
              children: t('picker.reset')
            })
          })
        ]
      })
    ]
  })
}

function WidgetGrid() {
  const t = usePluginI18n(ID)
  const layout = useValue($layout)
  const widgets = layout.map(id => WIDGETS.find(w => w.id === id)).filter(Boolean)

  if (widgets.length === 0) {
    return jsx('div', {
      style: COLLECTION_STYLE,
      children: jsx(EmptyState, {
        description: t('empty.description'),
        title: t('empty.title')
      })
    })
  }

  return jsx('div', {
    className: 'grid gap-3 p-3',
    style: { ...COLLECTION_STYLE, gridTemplateColumns: 'repeat(auto-fill, minmax(14rem, 1fr))' },
    children: widgets.map(widget => jsx(WidgetCard, { widget }, widget.id))
  })
}

function DashboardPage() {
  const t = usePluginI18n(ID)

  // Same wrapper the built-in pages use, so the active Hermes theme styles it.
  return jsx('section', {
    className: cn('page-redesigned flex h-full min-w-0 flex-col overflow-hidden bg-(--ui-chat-surface-background)'),
    'data-page-surface': '',
    children: jsx('div', {
      className: 'h-full overflow-y-auto',
      children: jsxs('div', {
        className: 'management-panel',
        children: [
          jsx('header', {
            className: 'portal-page-header',
            children: jsx('div', {
              className: 'portal-page-header-block',
              children: jsxs('div', {
                className: 'portal-page-header-title',
                children: [
                  jsx('h1', { children: t('title') }),
                  jsx('div', { className: 'portal-page-header-description', children: t('subtitle') }),
                  jsx('div', { className: 'portal-page-header-actions', children: jsx(WidgetPicker, {}) })
                ]
              })
            })
          }),
          jsx(WidgetGrid, {})
        ]
      })
    })
  })
}

// ---------------------------------------------------------------------------
// Strings
// ---------------------------------------------------------------------------

const EN = {
  nav: 'Dashboard',
  title: 'Dashboard',
  subtitle: 'An overview of your Hermes Agent.',
  customize: 'Customize dashboard',
  remove: 'Remove widget',
  open: 'Open Dashboard',
  picker: {
    title: 'Widgets',
    count: (n, total) => `${n} of ${total}`,
    reset: 'Reset to default'
  },
  empty: {
    title: 'No widgets yet',
    description: 'Use the gear button to add widgets.'
  },
  values: {
    connected: 'Connected',
    working: 'Working',
    idle: 'Idle',
    noSession: 'No chat open',
    tokens: n => `${n} tokens`
  },
  widgets: {
    gateway: { name: 'Gateway', description: 'Connection to the Hermes gateway' },
    model: { name: 'Model', description: 'The model in use' },
    profile: { name: 'Profile', description: 'The active agent profile' },
    agent: { name: 'Agent', description: 'Whether the agent is working' },
    session: { name: 'Current chat', description: 'The chat in focus' },
    usage: { name: 'Usage', description: 'Tokens used in the current chat' },
    workspace: { name: 'Workspace', description: 'The working folder' },
    clock: { name: 'Clock', description: 'Time and date' }
  }
}

const DE = {
  nav: 'Dashboard',
  title: 'Dashboard',
  subtitle: 'Ein Überblick über deinen Hermes Agent.',
  customize: 'Dashboard anpassen',
  remove: 'Widget entfernen',
  open: 'Dashboard öffnen',
  picker: {
    title: 'Widgets',
    count: (n, total) => `${n} von ${total}`,
    reset: 'Auf Standard zurücksetzen'
  },
  empty: {
    title: 'Noch keine Widgets',
    description: 'Füge über das Zahnrad Widgets hinzu.'
  },
  values: {
    connected: 'Verbunden',
    working: 'Arbeitet',
    idle: 'Bereit',
    noSession: 'Kein Chat offen',
    tokens: n => `${n} Tokens`
  },
  widgets: {
    gateway: { name: 'Gateway', description: 'Verbindung zum Hermes-Gateway' },
    model: { name: 'Modell', description: 'Das verwendete Modell' },
    profile: { name: 'Profil', description: 'Das aktive Agentenprofil' },
    agent: { name: 'Agent', description: 'Ob der Agent gerade arbeitet' },
    session: { name: 'Aktueller Chat', description: 'Der Chat im Fokus' },
    usage: { name: 'Verbrauch', description: 'Tokens im aktuellen Chat' },
    workspace: { name: 'Arbeitsordner', description: 'Der aktuelle Ordner' },
    clock: { name: 'Uhr', description: 'Uhrzeit und Datum' }
  }
}

// ---------------------------------------------------------------------------
// Registration
// ---------------------------------------------------------------------------

export default {
  id: ID, // must match the installed folder name
  name: 'Dashboard',
  register(ctx) {
    storage = ctx.storage ?? null
    loadLayout()

    ctx.i18n.register({ en: EN, de: DE })

    // The page, mounted in the main workspace pane.
    ctx.register({
      id: 'page',
      area: ROUTES_AREA,
      title: 'Dashboard',
      data: { path: PATH },
      render: () => jsx(DashboardPage, {})
    })

    // The sidebar entry (a nav row in classic, a rail button in the redesign).
    ctx.register({
      id: 'nav',
      area: SIDEBAR_NAV_AREA,
      data: { path: PATH, label: 'Dashboard', codicon: 'dashboard' }
    })

    // ⌘K → "Open Dashboard".
    ctx.register({
      id: 'open',
      area: PALETTE_AREA,
      data: {
        label: 'Open Dashboard',
        run: () => host.navigate(PATH)
      }
    })
  }
}

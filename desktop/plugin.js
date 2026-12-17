/**
 * Hermes Dashboard — desktop half.
 *
 * Adds a "Dashboard" entry to the sidebar navigation and a full page at
 * /hermes-dashboard. Plain ESM loaded uncompiled by the Hermes desktop app:
 * UI is written with jsx() calls, and only @hermes/plugin-sdk, react and
 * react/jsx-runtime may be imported.
 */

import {
  host,
  ROUTES_AREA,
  SIDEBAR_NAV_AREA,
  PALETTE_AREA,
  usePluginI18n,
  useValue
} from '@hermes/plugin-sdk'
import { jsx, jsxs } from 'react/jsx-runtime'

const ID = 'hermes-dashboard'
const PATH = '/hermes-dashboard'

function show(value) {
  if (value === null || value === undefined || value === '') return '—'
  if (typeof value === 'object') {
    return value.name || value.id || value.model || JSON.stringify(value)
  }
  return String(value)
}

function StatCard({ label, children }) {
  return jsxs('div', {
    className:
      'flex flex-col gap-1 rounded-lg border border-(--ui-stroke-secondary) p-4',
    children: [
      jsx('div', {
        className: 'text-xs uppercase tracking-wide text-(--ui-text-tertiary)',
        children: label
      }),
      jsx('div', {
        className: 'truncate text-base font-medium',
        children
      })
    ]
  })
}

function GatewayValue() {
  return show(useValue(host.state.gateway))
}

function ModelValue() {
  return show(useValue(host.state.model))
}

function ProfileValue() {
  return show(useValue(host.state.profile))
}

function BusyValue() {
  const t = usePluginI18n(ID)
  return useValue(host.state.busy) ? t('working') : t('idle')
}

function DashboardPage() {
  const t = usePluginI18n(ID)

  return jsx('div', {
    className: 'h-full overflow-auto',
    children: jsxs('div', {
      className: 'mx-auto flex max-w-5xl flex-col gap-6 p-8',
      children: [
        jsxs('header', {
          className: 'flex flex-col gap-1',
          children: [
            jsx('h1', { className: 'text-2xl font-semibold', children: t('title') }),
            jsx('p', {
              className: 'text-sm text-(--ui-text-secondary)',
              children: t('subtitle')
            })
          ]
        }),
        jsxs('section', {
          className: 'grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4',
          children: [
            jsx(StatCard, { label: t('gateway'), children: jsx(GatewayValue, {}) }),
            jsx(StatCard, { label: t('model'), children: jsx(ModelValue, {}) }),
            jsx(StatCard, { label: t('profile'), children: jsx(ProfileValue, {}) }),
            jsx(StatCard, { label: t('agent'), children: jsx(BusyValue, {}) })
          ]
        }),
        jsx('section', {
          className:
            'rounded-lg border border-dashed border-(--ui-stroke-secondary) p-8 text-center text-sm text-(--ui-text-tertiary)',
          children: t('placeholder')
        })
      ]
    })
  })
}

export default {
  id: ID, // must match the installed folder name
  name: 'Dashboard',
  register(ctx) {
    ctx.i18n.register({
      en: {
        nav: 'Dashboard',
        title: 'Dashboard',
        subtitle: 'An overview of your Hermes Agent.',
        gateway: 'Gateway',
        model: 'Model',
        profile: 'Profile',
        agent: 'Agent',
        working: 'Working',
        idle: 'Idle',
        placeholder: 'More widgets are coming soon.',
        open: 'Open Dashboard'
      },
      de: {
        nav: 'Dashboard',
        title: 'Dashboard',
        subtitle: 'Ein Überblick über deinen Hermes Agent.',
        gateway: 'Gateway',
        model: 'Modell',
        profile: 'Profil',
        agent: 'Agent',
        working: 'Arbeitet',
        idle: 'Bereit',
        placeholder: 'Weitere Widgets folgen bald.',
        open: 'Dashboard öffnen'
      }
    })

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

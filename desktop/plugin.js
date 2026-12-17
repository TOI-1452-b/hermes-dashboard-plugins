/**
 * Hermes Dashboard — desktop half.
 *
 * Adds a "Dashboard" entry to the sidebar and a page at /hermes-dashboard.
 * The gear in the page header opens the widget overview (add/remove widgets).
 *
 * Widgets:
 * - News Feed: a list of article links (title + link, no summaries) delivered
 *   by Hermes agents. Each feed agent gets sources (sites, RSS feeds, topics)
 *   and a routine that runs it on a schedule; the agent reads its sources with
 *   `news_feed_sources` and posts articles with `news_feed_add` (agent half,
 *   ../__init__.py). The feed is served by ../dashboard/plugin_api.py.
 *
 * Styling rule: only Hermes SDK components, page classes and theme tokens
 * (--ui-*, --portal-*), never hardcoded colors, so the page follows every
 * theme / appearance change in Hermes.
 *
 * Plain ESM loaded uncompiled: UI is jsx() calls, and only @hermes/plugin-sdk,
 * react and react/jsx-runtime may be imported.
 */

import {
  atom,
  Button,
  Codicon,
  cn,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  haptic,
  host,
  openExternalLink,
  PALETTE_AREA,
  Popover,
  PopoverContent,
  PopoverTrigger,
  ROUTES_AREA,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SIDEBAR_NAV_AREA,
  Skeleton,
  Switch,
  Textarea,
  Tip,
  usePluginI18n,
  useQuery,
  useQueryClient,
  useValue
} from '@hermes/plugin-sdk'
import { useEffect, useMemo, useState } from 'react'
import { jsx, jsxs } from 'react/jsx-runtime'

const ID = 'hermes-dashboard'
const PATH = '/hermes-dashboard'
const LAYOUT_KEY = 'widgets.v2' // v1 held the old status widgets
const NEWS_QUERY_KEY = ['plugin', ID, 'news']
const SCHEDULES = ['every 1h', 'every 3h', 'every 6h', 'every 12h', 'every 24h']
const DEFAULT_SCHEDULE = 'every 3h'

/** Set in register(): the plugin context (rest, storage, os). */
let pluginCtx = null

// ---------------------------------------------------------------------------
// Theme-aware surfaces (portal tokens in the redesign, --ui-* fallbacks in classic)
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

const DIVIDER = 'var(--portal-stroke-divider, var(--ui-stroke-secondary))'

// ---------------------------------------------------------------------------
// Backend + gateway helpers
// ---------------------------------------------------------------------------

async function rest(path, options) {
  if (!pluginCtx?.rest) throw new Error('Plugin backend unavailable')
  const response = await pluginCtx.rest(path, options)
  return response && typeof response.json === 'function' ? response.json() : response
}

const enc = encodeURIComponent

function routineName(agent) {
  return `Dashboard News · ${agent}`
}

function routinePrompt(agent) {
  return [
    `You curate the Hermes Dashboard News Feed as the feed agent "${agent}".`,
    `1. Call news_feed_sources with agent="${agent}" to get your sources and the URLs you already delivered.`,
    '2. Visit each source (a website, an RSS feed or a topic to search for) and find recent articles.',
    '3. Pick up to 15 of the most relevant new articles. Skip anything you already delivered.',
    `4. Call news_feed_add with agent="${agent}" and those articles: title and direct link only, no summaries.`,
    'Reply with one short line saying how many articles you added.'
  ].join('\n')
}

async function removeRoutine(agent) {
  try {
    await host.request('cron.manage', { action: 'remove', name: routineName(agent), profile: agent })
  } catch {
    // No routine yet — nothing to remove.
  }
}

async function saveRoutine(agent, schedule) {
  await removeRoutine(agent)
  await host.request('cron.manage', {
    action: 'add',
    deliver: 'local',
    name: routineName(agent),
    profile: agent,
    prompt: routinePrompt(agent),
    schedule
  })
}

function domainOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

function timeAgo(seconds) {
  if (!seconds) return ''
  const diff = Math.round(seconds - Date.now() / 1000)
  const units = [
    ['day', 86400],
    ['hour', 3600],
    ['minute', 60]
  ]
  const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto', style: 'short' })
  for (const [unit, size] of units) {
    if (Math.abs(diff) >= size) return rtf.format(Math.round(diff / size), unit)
  }
  return rtf.format(0, 'minute')
}

function openArticle(url) {
  haptic('tap')
  if (pluginCtx?.os?.openExternal) {
    pluginCtx.os.openExternal(url).then(ok => ok || openExternalLink?.(url))
  } else {
    openExternalLink?.(url)
  }
}

// ---------------------------------------------------------------------------
// Layout (which widgets are on the dashboard), persisted with ctx.storage
// ---------------------------------------------------------------------------

const DEFAULT_LAYOUT = ['news']
const $layout = atom(DEFAULT_LAYOUT)

function saveLayout(next) {
  $layout.set(next)
  try {
    pluginCtx?.storage?.set(LAYOUT_KEY, next)
  } catch {
    // In-memory layout still works.
  }
}

function toggleWidget(id, on) {
  const current = $layout.get()
  saveLayout(on ? (current.includes(id) ? current : [...current, id]) : current.filter(w => w !== id))
}

// ---------------------------------------------------------------------------
// News Feed widget
// ---------------------------------------------------------------------------

function useNews() {
  return useQuery({
    queryKey: NEWS_QUERY_KEY,
    queryFn: () => rest('/news?limit=200'),
    refetchInterval: 60_000
  })
}

function ArticleRow({ article, onRemove }) {
  const t = usePluginI18n(ID)
  const domain = domainOf(article.url)
  return jsxs('li', {
    className: 'group flex items-center gap-3 px-4 py-3',
    style: { borderTop: `1px solid ${DIVIDER}` },
    children: [
      jsxs('a', {
        className: 'flex min-w-0 flex-1 flex-col gap-0.5 no-underline',
        href: article.url,
        onClick: event => {
          event.preventDefault()
          openArticle(article.url)
        },
        rel: 'noreferrer',
        title: article.url,
        children: [
          jsx('span', {
            className: 'truncate text-sm font-medium text-(--ui-text-primary) group-hover:underline',
            children: article.title
          }),
          jsx('span', {
            className: 'truncate text-xs text-(--ui-text-tertiary)',
            children: [article.source || domain, article.agent, timeAgo(article.added_at)].filter(Boolean).join(' · ')
          })
        ]
      }),
      jsx(Tip, {
        label: t('news.hide'),
        children: jsx(Button, {
          'aria-label': t('news.hide'),
          className: 'opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100',
          onClick: () => onRemove(article.id),
          size: 'icon-xs',
          type: 'button',
          variant: 'ghost',
          children: jsx(Codicon, { name: 'close' })
        })
      })
    ]
  })
}

function AgentFilter({ agents, value, onChange }) {
  const t = usePluginI18n(ID)
  if (agents.length < 2) return null
  return jsxs(Select, {
    onValueChange: onChange,
    value,
    children: [
      jsx(SelectTrigger, { className: 'h-7 w-auto min-w-32 text-xs', children: jsx(SelectValue, {}) }),
      jsxs(SelectContent, {
        children: [
          jsx(SelectItem, { value: '*', children: t('news.allAgents') }),
          ...agents.map(agent => jsx(SelectItem, { value: agent.name, children: agent.name }, agent.name))
        ]
      })
    ]
  })
}

function NewsFeedWidget() {
  const t = usePluginI18n(ID)
  const queryClient = useQueryClient()
  const { data, error, isLoading, isFetching, refetch } = useNews()
  const [manageOpen, setManageOpen] = useState(false)
  const [filter, setFilter] = useState('*')

  const agents = data?.agents ?? []
  const articles = (data?.articles ?? []).filter(a => filter === '*' || a.agent === filter)

  const removeArticle = async id => {
    haptic('tap')
    queryClient.setQueryData(NEWS_QUERY_KEY, old =>
      old ? { ...old, articles: old.articles.filter(a => a.id !== id) } : old
    )
    try {
      await rest(`/news/articles/${id}`, { method: 'DELETE' })
    } finally {
      queryClient.invalidateQueries({ queryKey: NEWS_QUERY_KEY })
    }
  }

  let body
  if (isLoading) {
    body = jsx('div', {
      className: 'flex flex-col gap-3 p-4',
      children: [0, 1, 2].map(i => jsx(Skeleton, { className: 'h-9 w-full' }, i))
    })
  } else if (error) {
    body = jsx(EmptyState, {
      action: jsx(Button, { onClick: () => refetch(), size: 'sm', variant: 'outline', children: t('news.retry') }),
      description: t('news.errorDescription'),
      title: t('news.errorTitle')
    })
  } else if (agents.length === 0) {
    body = jsx(EmptyState, {
      action: jsx(Button, {
        onClick: () => setManageOpen(true),
        size: 'sm',
        variant: 'default',
        children: t('news.addAgent')
      }),
      description: t('news.noAgentsDescription'),
      title: t('news.noAgentsTitle')
    })
  } else if (articles.length === 0) {
    body = jsx(EmptyState, {
      description: t('news.noArticlesDescription'),
      title: t('news.noArticlesTitle')
    })
  } else {
    body = jsx('ul', {
      className: 'm-0 flex list-none flex-col p-0',
      children: articles.map(article => jsx(ArticleRow, { article, onRemove: removeArticle }, article.id))
    })
  }

  return jsxs('div', {
    className: 'flex flex-col overflow-hidden',
    style: { ...CARD_STYLE, gridColumn: '1 / -1' },
    children: [
      jsxs('div', {
        className: 'flex items-center gap-2 px-4 py-3',
        children: [
          jsx(Codicon, { className: 'text-(--ui-text-tertiary)', name: 'rss', size: '1rem' }),
          jsx('span', { className: 'text-sm font-medium text-(--ui-text-primary)', children: t('widgets.news.name') }),
          articles.length > 0 &&
            jsx('span', { className: 'text-xs tabular-nums text-(--ui-text-tertiary)', children: articles.length }),
          jsx('span', { className: 'flex-1' }),
          jsx(AgentFilter, { agents, onChange: setFilter, value: filter }),
          jsx(Tip, {
            label: t('news.refresh'),
            children: jsx(Button, {
              'aria-label': t('news.refresh'),
              onClick: () => refetch(),
              size: 'icon-sm',
              type: 'button',
              variant: 'ghost',
              children: jsx(Codicon, { name: 'refresh', spinning: isFetching })
            })
          }),
          jsxs(Button, {
            onClick: () => setManageOpen(true),
            size: 'sm',
            type: 'button',
            variant: 'outline',
            children: [jsx(Codicon, { name: 'robot' }), t('news.agents', agents.length)]
          })
        ]
      }),
      body,
      jsx(ManageAgentsDialog, { agents, onOpenChange: setManageOpen, open: manageOpen })
    ]
  })
}

// ---------------------------------------------------------------------------
// Manage feed agents
// ---------------------------------------------------------------------------

function useProfiles(enabled) {
  return useQuery({
    enabled,
    queryKey: ['plugin', ID, 'profiles'],
    queryFn: async () => {
      const result = await host.request('profiles.list', {})
      return (result?.profiles ?? []).map(p => ({ label: p.display_name || p.name, name: p.name, model: p.model }))
    },
    staleTime: 30_000
  })
}

function ScheduleSelect({ value, onChange }) {
  const t = usePluginI18n(ID)
  return jsxs(Select, {
    onValueChange: onChange,
    value,
    children: [
      jsx(SelectTrigger, { className: 'h-8 w-40 text-xs', children: jsx(SelectValue, {}) }),
      jsx(SelectContent, {
        children: SCHEDULES.map(s => jsx(SelectItem, { value: s, children: t(`schedules.${s.replace('every ', '')}`) }, s))
      })
    ]
  })
}

function AgentEditor({ draft, onChange, onRemove, model }) {
  const t = usePluginI18n(ID)
  return jsxs('div', {
    className: 'flex flex-col gap-2 p-3',
    style: CARD_STYLE,
    children: [
      jsxs('div', {
        className: 'flex items-center gap-2',
        children: [
          jsx(Codicon, { className: 'text-(--ui-text-tertiary)', name: 'robot' }),
          jsx('span', { className: 'min-w-0 flex-1 truncate text-sm font-medium', children: draft.name }),
          jsx(ScheduleSelect, { onChange: schedule => onChange({ ...draft, schedule }), value: draft.schedule }),
          jsx(Tip, {
            label: t('manage.remove'),
            children: jsx(Button, {
              'aria-label': t('manage.remove'),
              onClick: onRemove,
              size: 'icon-sm',
              type: 'button',
              variant: 'ghost',
              children: jsx(Codicon, { name: 'trash' })
            })
          })
        ]
      }),
      jsx(Textarea, {
        className: 'min-h-24 text-xs',
        onChange: event => onChange({ ...draft, sourcesText: event.target.value }),
        placeholder: t('manage.sourcesPlaceholder'),
        value: draft.sourcesText
      }),
      jsx('div', {
        className: 'text-xs text-(--ui-text-tertiary)',
        children: model === null ? t('manage.noModel') : t('manage.sourcesHint')
      })
    ]
  })
}

function toDraft(agent) {
  return { name: agent.name, schedule: agent.schedule || DEFAULT_SCHEDULE, sourcesText: (agent.sources || []).join('\n') }
}

function draftSources(draft) {
  return draft.sourcesText
    .split('\n')
    .map(s => s.trim())
    .filter(Boolean)
}

function ManageAgentsDialog({ agents, open, onOpenChange }) {
  const t = usePluginI18n(ID)
  const queryClient = useQueryClient()
  const profiles = useProfiles(open)
  const [drafts, setDrafts] = useState([])
  const [picked, setPicked] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (open) {
      setDrafts(agents.map(toDraft))
      setPicked('')
    }
  }, [open])

  const available = useMemo(
    () => (profiles.data ?? []).filter(p => !drafts.some(d => d.name === p.name)),
    [profiles.data, drafts]
  )
  const modelOf = name => {
    const profile = (profiles.data ?? []).find(p => p.name === name)
    return profile ? profile.model ?? null : undefined
  }

  const addPicked = () => {
    if (!picked) return
    haptic('tap')
    setDrafts(list => [...list, { name: picked, schedule: DEFAULT_SCHEDULE, sourcesText: '' }])
    setPicked('')
  }

  const save = async () => {
    setSaving(true)
    try {
      const before = new Map(agents.map(a => [a.name, a]))
      for (const agent of agents) {
        if (!drafts.some(d => d.name === agent.name)) {
          await rest(`/news/agents/${enc(agent.name)}`, { method: 'DELETE' })
          await removeRoutine(agent.name)
        }
      }
      for (const draft of drafts) {
        const sources = draftSources(draft)
        const old = before.get(draft.name)
        const changed =
          !old || old.schedule !== draft.schedule || JSON.stringify(old.sources) !== JSON.stringify(sources)
        if (!changed) continue
        await rest(`/news/agents/${enc(draft.name)}`, {
          body: { schedule: draft.schedule, sources },
          method: 'PUT'
        })
        if (!old || old.schedule !== draft.schedule) await saveRoutine(draft.name, draft.schedule)
      }
      host.notify({ kind: 'success', message: t('manage.saved') })
      onOpenChange(false)
    } catch (err) {
      host.notify({ kind: 'error', message: t('manage.saveFailed', err?.message || String(err)) })
    } finally {
      setSaving(false)
      queryClient.invalidateQueries({ queryKey: NEWS_QUERY_KEY })
    }
  }

  return jsx(Dialog, {
    onOpenChange,
    open,
    children: jsxs(DialogContent, {
      className: 'flex max-h-[85vh] flex-col gap-4 sm:max-w-xl',
      children: [
        jsxs(DialogHeader, {
          children: [
            jsx(DialogTitle, { children: t('manage.title') }),
            jsx(DialogDescription, { children: t('manage.description') })
          ]
        }),
        jsxs('div', {
          className: 'flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto',
          children: [
            drafts.length === 0 &&
              jsx('div', {
                className: 'py-6 text-center text-sm text-(--ui-text-tertiary)',
                children: t('manage.empty')
              }),
            ...drafts.map((draft, index) =>
              jsx(
                AgentEditor,
                {
                  draft,
                  model: modelOf(draft.name),
                  onChange: next => setDrafts(list => list.map((d, i) => (i === index ? next : d))),
                  onRemove: () => setDrafts(list => list.filter((_, i) => i !== index))
                },
                draft.name
              )
            ),
            jsxs('div', {
              className: 'flex items-center gap-2',
              children: [
                jsxs(Select, {
                  disabled: available.length === 0,
                  onValueChange: setPicked,
                  value: picked,
                  children: [
                    jsx(SelectTrigger, {
                      className: 'h-8 flex-1 text-xs',
                      children: jsx(SelectValue, {
                        placeholder: profiles.isLoading
                          ? t('manage.loadingAgents')
                          : available.length === 0
                            ? t('manage.noMoreAgents')
                            : t('manage.pickAgent')
                      })
                    }),
                    jsx(SelectContent, {
                      children: available.map(p => jsx(SelectItem, { value: p.name, children: p.label }, p.name))
                    })
                  ]
                }),
                jsxs(Button, {
                  disabled: !picked,
                  onClick: addPicked,
                  size: 'sm',
                  type: 'button',
                  variant: 'outline',
                  children: [jsx(Codicon, { name: 'add' }), t('manage.add')]
                })
              ]
            })
          ]
        }),
        jsxs(DialogFooter, {
          children: [
            jsx(Button, {
              onClick: () => onOpenChange(false),
              size: 'sm',
              type: 'button',
              variant: 'ghost',
              children: t('manage.cancel')
            }),
            jsx(Button, {
              disabled: saving,
              onClick: save,
              size: 'sm',
              type: 'button',
              variant: 'default',
              children: saving ? t('manage.saving') : t('manage.save')
            })
          ]
        })
      ]
    })
  })
}

// ---------------------------------------------------------------------------
// Widget catalog + picker (the gear)
// ---------------------------------------------------------------------------

/** Every widget the user can add. `id` is what gets saved, so never rename one. */
const WIDGETS = [{ id: 'news', icon: 'rss', Component: NewsFeedWidget }]

function WidgetPickerRow({ widget, enabled }) {
  const t = usePluginI18n(ID)
  const inputId = `${ID}-picker-${widget.id}`
  return jsxs('label', {
    className: 'flex cursor-pointer items-center gap-3 rounded-md px-2 py-2 hover:bg-(--chrome-action-hover)',
    htmlFor: inputId,
    children: [
      jsx('span', {
        className: 'grid size-8 shrink-0 place-items-center rounded-md text-(--ui-text-secondary)',
        style: { background: 'var(--portal-surface-control, var(--ui-bg-quaternary))' },
        children: jsx(Codicon, { name: widget.icon })
      }),
      jsxs('span', {
        className: 'flex min-w-0 flex-1 flex-col',
        children: [
          jsx('span', { className: 'truncate text-sm text-(--ui-text-primary)', children: t(`widgets.${widget.id}.name`) }),
          jsx('span', {
            className: 'truncate text-xs text-(--ui-text-tertiary)',
            children: t(`widgets.${widget.id}.description`)
          })
        ]
      }),
      jsx(Switch, {
        checked: enabled,
        id: inputId,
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
                children: t('picker.count', layout.filter(id => WIDGETS.some(w => w.id === id)).length, WIDGETS.length)
              })
            ]
          }),
          jsx('div', {
            className: 'flex flex-col',
            children: WIDGETS.map(widget => jsx(WidgetPickerRow, { enabled: active.has(widget.id), widget }, widget.id))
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
      children: jsx(EmptyState, { description: t('empty.description'), title: t('empty.title') })
    })
  }

  return jsx('div', {
    className: 'grid gap-3 p-3',
    style: { ...COLLECTION_STYLE, gridTemplateColumns: 'repeat(auto-fill, minmax(14rem, 1fr))' },
    children: widgets.map(widget => jsx(widget.Component, {}, widget.id))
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
  title: 'Dashboard',
  subtitle: 'An overview of your Hermes Agent.',
  customize: 'Customize dashboard',
  picker: { title: 'Widgets', count: (n, total) => `${n} of ${total}` },
  empty: { title: 'No widgets yet', description: 'Use the gear button to add widgets.' },
  widgets: {
    news: { name: 'News Feed', description: 'Articles your agents find in their sources' }
  },
  news: {
    agents: n => (n === 1 ? '1 agent' : `${n} agents`),
    addAgent: 'Add an agent',
    allAgents: 'All agents',
    refresh: 'Refresh',
    hide: 'Remove from feed',
    retry: 'Try again',
    errorTitle: 'Feed unavailable',
    errorDescription: 'The dashboard backend did not answer. Check that the plugin is enabled.',
    noAgentsTitle: 'No agent delivers articles yet',
    noAgentsDescription: 'Add an agent and give it sources: websites, RSS feeds or topics.',
    noArticlesTitle: 'No articles yet',
    noArticlesDescription: 'Your agents add articles here each time their routine runs.'
  },
  manage: {
    title: 'News Feed agents',
    description: 'Each agent checks its sources on a schedule and adds article links to the feed.',
    empty: 'No agents yet. Pick one below.',
    pickAgent: 'Choose an agent…',
    loadingAgents: 'Loading agents…',
    noMoreAgents: 'All agents are already added',
    add: 'Add',
    remove: 'Remove agent',
    sourcesPlaceholder: 'One source per line, e.g.\nhttps://news.ycombinator.com\nhttps://www.theverge.com/rss/index.xml\nAI agents',
    sourcesHint: 'Websites, RSS feeds or topics — one per line.',
    noModel: 'This agent has no model yet. Pick one in its settings so the routine can run.',
    cancel: 'Cancel',
    save: 'Save',
    saving: 'Saving…',
    saved: 'News Feed agents saved',
    saveFailed: msg => `Could not save: ${msg}`
  },
  schedules: { '1h': 'Every hour', '3h': 'Every 3 hours', '6h': 'Every 6 hours', '12h': 'Every 12 hours', '24h': 'Once a day' }
}

const DE = {
  title: 'Dashboard',
  subtitle: 'Ein Überblick über deinen Hermes Agent.',
  customize: 'Dashboard anpassen',
  picker: { title: 'Widgets', count: (n, total) => `${n} von ${total}` },
  empty: { title: 'Noch keine Widgets', description: 'Füge über das Zahnrad Widgets hinzu.' },
  widgets: {
    news: { name: 'News Feed', description: 'Artikel, die deine Agenten in ihren Quellen finden' }
  },
  news: {
    agents: n => (n === 1 ? '1 Agent' : `${n} Agenten`),
    addAgent: 'Agent hinzufügen',
    allAgents: 'Alle Agenten',
    refresh: 'Aktualisieren',
    hide: 'Aus dem Feed entfernen',
    retry: 'Erneut versuchen',
    errorTitle: 'Feed nicht erreichbar',
    errorDescription: 'Das Dashboard-Backend antwortet nicht. Prüfe, ob das Plugin aktiviert ist.',
    noAgentsTitle: 'Noch kein Agent liefert Artikel',
    noAgentsDescription: 'Füge einen Agenten hinzu und gib ihm Quellen: Websites, RSS-Feeds oder Themen.',
    noArticlesTitle: 'Noch keine Artikel',
    noArticlesDescription: 'Deine Agenten fügen hier Artikel hinzu, sobald ihre Routine läuft.'
  },
  manage: {
    title: 'News-Feed-Agenten',
    description: 'Jeder Agent prüft regelmäßig seine Quellen und fügt Artikel-Links zum Feed hinzu.',
    empty: 'Noch keine Agenten. Wähle unten einen aus.',
    pickAgent: 'Agent auswählen…',
    loadingAgents: 'Agenten werden geladen…',
    noMoreAgents: 'Alle Agenten sind schon dabei',
    add: 'Hinzufügen',
    remove: 'Agent entfernen',
    sourcesPlaceholder: 'Eine Quelle pro Zeile, z. B.\nhttps://news.ycombinator.com\nhttps://www.heise.de/rss/heise.rdf\nKI-Agenten',
    sourcesHint: 'Websites, RSS-Feeds oder Themen – eine pro Zeile.',
    noModel: 'Dieser Agent hat noch kein Modell. Wähle eins in seinen Einstellungen, damit die Routine laufen kann.',
    cancel: 'Abbrechen',
    save: 'Speichern',
    saving: 'Wird gespeichert…',
    saved: 'News-Feed-Agenten gespeichert',
    saveFailed: msg => `Speichern fehlgeschlagen: ${msg}`
  },
  schedules: { '1h': 'Stündlich', '3h': 'Alle 3 Stunden', '6h': 'Alle 6 Stunden', '12h': 'Alle 12 Stunden', '24h': 'Einmal täglich' }
}

// ---------------------------------------------------------------------------
// Registration
// ---------------------------------------------------------------------------

export default {
  id: ID, // must match the installed folder name
  name: 'Dashboard',
  register(ctx) {
    pluginCtx = ctx
    try {
      const saved = ctx.storage?.get(LAYOUT_KEY, null)
      if (Array.isArray(saved)) $layout.set(saved.filter(id => WIDGETS.some(w => w.id === id)))
    } catch {
      // Keep the default layout.
    }

    ctx.i18n.register({ en: EN, de: DE })

    ctx.register({
      id: 'page',
      area: ROUTES_AREA,
      title: 'Dashboard',
      data: { path: PATH },
      render: () => jsx(DashboardPage, {})
    })

    ctx.register({
      id: 'nav',
      area: SIDEBAR_NAV_AREA,
      data: { path: PATH, label: 'Dashboard', codicon: 'dashboard' }
    })

    ctx.register({
      id: 'open',
      area: PALETTE_AREA,
      data: { label: 'Open Dashboard', run: () => host.navigate(PATH) }
    })
  }
}

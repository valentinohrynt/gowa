import { useState } from 'react'
import {
  Braces,
  CalendarClock,
  Smartphone,
  PanelLeftClose,
  PanelLeftOpen,
  Loader2,
  Menu,
  MessagesSquare,
  Send,
  Settings,
  UserRound,
  Users,
  Wrench,
} from 'lucide-react'
import { Navigate, NavLink, Outlet, useLocation } from 'react-router-dom'
import { DeviceSwitcher } from '@/components/layout/device-switcher'
import { Logo } from '@/components/layout/logo'
import { ThemeToggle } from '@/components/layout/theme-toggle'
import { WsBadge } from '@/components/layout/ws-badge'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { PasskeyDialog } from '@/features/session/passkey-dialog'
import { useAppInfo } from '@/hooks/use-app-info'
import { useConnection } from '@/stores/connection'
import { cn } from '@/lib/utils'

const navGroups = [
  {
    label: 'Messaging',
    items: [
      { to: '/chats', label: 'Chats', icon: MessagesSquare },
      { to: '/messaging', label: 'Advanced send', icon: Send },
      { to: '/scheduled', label: 'Scheduled', icon: CalendarClock },
    ],
  },
  {
    label: 'Directory',
    items: [
      { to: '/groups', label: 'Groups', icon: Users },
      { to: '/account', label: 'Account', icon: UserRound },
    ],
  },
  {
    label: 'System',
    items: [
      { to: '/devices', label: 'Devices', icon: Smartphone },
      { to: '/misc', label: 'Channels & Calls', icon: Wrench },
      { to: '/settings', label: 'Settings', icon: Settings },
      { to: '/api-explorer', label: 'API Explorer', icon: Braces },
    ],
  },
]

function NavContent({ onNavigate }: { onNavigate?: () => void }) {
  const { data: info } = useAppInfo()
  return (
    <nav className="gowa-nav" aria-label="Main navigation">
      {navGroups.map((group) => (
        <div key={group.label} className="flex flex-col gap-0.5">
          <p className="gowa-nav-heading" data-section={group.label}>
            {group.label}
          </p>
          {group.items
            .filter(({ to }) => to !== '/scheduled' || info?.scheduled_sends)
            .map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                end={to === '/'}
                onClick={onNavigate}
                className="gowa-nav-link"
                title={label}
                aria-label={label}
              >
                <Icon className="size-4 shrink-0" aria-hidden="true" />
                <span className="gowa-nav-label">{label}</span>
              </NavLink>
            ))}
        </div>
      ))}
    </nav>
  )
}

export function AppShell() {
  const status = useConnection((state) => state.status)
  const baseUrl = useConnection((state) => state.baseUrl)
  const location = useLocation()
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const activePage = navGroups.flatMap(group => group.items).find(item => item.to === location.pathname)

  if (status === 'booting') {
    return (
      <div className="flex min-h-svh items-center justify-center">
        <Loader2 className="text-muted-foreground size-6 animate-spin" aria-label="Opening GOWA" />
      </div>
    )
  }
  if (status !== 'connected') return <Navigate to="/connect" replace />

  const chats = location.pathname === '/chats'
  return (
    <div className="gowa-desktop">
      <div className="gowa-window gowa-unified-shell" data-chat-mode={chats} data-expanded={expanded}>
        <aside className="gowa-sidebar">
          <div className="gowa-sidebar-header">
            <div className="gowa-window-dots" aria-hidden="true">
              <span />
              <span />
              <span />
            </div>
            <Logo className="[&_img]:size-7" />
            <Button type="button" variant="ghost" size="icon-sm" className="gowa-rail-toggle" aria-label={expanded ? "Collapse navigation" : "Expand navigation"} onClick={() => setExpanded(value => !value)}>{expanded ? <PanelLeftClose /> : <PanelLeftOpen />}</Button>
          </div>
          <ScrollArea className="min-h-0 flex-1 px-2.5 pb-3">
            <NavContent />
          </ScrollArea>
          {baseUrl && (
            <div className="gowa-sidebar-footer">
              <span className="truncate" title={baseUrl}>
                {baseUrl.replace(/^https?:\/\//, '')}
              </span>
            </div>
          )}
        </aside>

        <Sheet open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
          <SheetContent side="left" className="bg-sidebar w-64 p-0">
            <SheetHeader className="border-b">
              <SheetTitle asChild>
                <div>
                  <Logo />
                </div>
              </SheetTitle>
            </SheetHeader>
            <ScrollArea className="min-h-0 flex-1 px-2.5 pb-4">
              <NavContent onNavigate={() => setMobileNavOpen(false)} />
            </ScrollArea>
          </SheetContent>
        </Sheet>

        <div className="gowa-workspace">
          <header className="gowa-toolbar">
            <div className="gowa-toolbar-mobile">
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Open navigation"
                onClick={() => setMobileNavOpen(true)}
              >
                <Menu className="size-4" />
              </Button>
              <Logo className="hidden sm:flex [&_img]:size-6 [&>span]:text-sm" />
            </div>
            <div className="gowa-toolbar-title">{activePage?.label ?? "Workspace"}</div>
            <div className="ml-auto min-w-0">
              <DeviceSwitcher />
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <WsBadge />
              <ThemeToggle />
            </div>
          </header>
          <main className={cn('gowa-pane', chats && 'gowa-pane--chats')} key={location.pathname}>
            {chats ? (
              <Outlet />
            ) : (
              <div className="gowa-page" data-page={location.pathname.slice(1) || "devices"}>
                <Outlet />
              </div>
            )}
          </main>
        </div>
      </div>
      <PasskeyDialog />
    </div>
  )
}

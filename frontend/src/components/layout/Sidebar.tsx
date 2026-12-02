import { useEffect } from "react"
import { NavLink, useLocation } from "react-router-dom"
import {
  Activity,
  LayoutDashboard,
  Map,
  Network,
  PanelLeftClose,
  PanelLeftOpen,
  Server,
  Settings,
  Wrench,
  X,
} from "lucide-react"
import { cn } from "@/lib/utils"

const nav = [
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { to: "/topology", label: "Topologia", icon: Map },
  { to: "/devices", label: "Dispositivos", icon: Server },
  { to: "/discovery", label: "Descobertas", icon: Activity },
  { to: "/tools", label: "Ferramentas", icon: Wrench },
  { to: "/settings", label: "Configurações", icon: Settings },
]

interface SidebarProps {
  mobileOpen: boolean
  onMobileClose: () => void
  collapsed: boolean
  onToggleCollapsed: () => void
}

export function Sidebar({ mobileOpen, onMobileClose, collapsed, onToggleCollapsed }: SidebarProps) {
  const location = useLocation()

  useEffect(() => {
    onMobileClose()
  }, [location.pathname, onMobileClose])

  return (
    <>
      {/* Mobile Backdrop */}
      <div
        className={cn(
          "fixed inset-0 z-40 bg-slate-950/70 backdrop-blur-xs transition-opacity duration-200 lg:hidden",
          mobileOpen ? "opacity-100" : "pointer-events-none opacity-0"
        )}
        onClick={onMobileClose}
        aria-hidden="true"
      />

      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-50 flex flex-col border-r transition-all duration-200 ease-in-out",
          "border-[#162238] bg-[#08101e] text-slate-200",
          "w-72 max-w-[85vw] lg:static lg:z-auto lg:max-w-none lg:shrink-0",
          mobileOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0",
          collapsed ? "lg:w-[4.5rem]" : "lg:w-64"
        )}
      >
        {/* Brand Header */}
        <div
          className={cn(
            "shrink-0 border-b border-[#162238]",
            collapsed
              ? "flex flex-col items-center gap-2 px-2 py-3.5"
              : "flex items-center justify-between px-4 py-4"
          )}
        >
          <div className={cn("flex min-w-0 items-center gap-3", collapsed && "lg:justify-center")}>
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-cyan-500/40 bg-[#0d1c33] text-cyan-400">
              <Network className="h-5 w-5" />
            </div>
            {!collapsed && (
              <div className="min-w-0">
                <h1 className="truncate text-sm font-bold tracking-tight text-white">
                  Network Mapper
                </h1>
                <p className="truncate text-[11px] font-medium text-cyan-400">
                  Alfa 2.0.1
                </p>
              </div>
            )}
          </div>

          {/* Toggle Collapsed Desktop */}
          <button
            type="button"
            onClick={onToggleCollapsed}
            className={cn(
              "rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-[#112038] hover:text-cyan-300",
              collapsed ? "hidden w-full justify-center lg:flex" : "hidden lg:flex"
            )}
            aria-label={collapsed ? "Expandir menu" : "Recolher menu"}
            title={collapsed ? "Expandir menu" : "Recolher menu"}
          >
            {collapsed ? (
              <PanelLeftOpen className="h-4 w-4" />
            ) : (
              <PanelLeftClose className="h-4 w-4" />
            )}
          </button>

          {/* Close Mobile */}
          <button
            type="button"
            onClick={onMobileClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-[#112038] hover:text-white lg:hidden"
            aria-label="Fechar menu"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Navigation */}
        <nav className="flex-1 space-y-1 overflow-y-auto overflow-x-hidden p-2.5 lg:p-3">
          {nav.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              title={collapsed ? label : undefined}
              className={({ isActive }) =>
                cn(
                  "group relative flex items-center rounded-lg text-sm font-medium transition-colors duration-150",
                  collapsed
                    ? "justify-center px-2 py-3 lg:py-2.5"
                    : "gap-3 px-3 py-2.5",
                  isActive
                    ? "bg-[#122645] text-cyan-300 border-l-2 border-cyan-400 font-semibold"
                    : "text-slate-400 hover:bg-[#0e1b30] hover:text-slate-100"
                )
              }
            >
              <Icon className="h-4 w-4 shrink-0" />
              {!collapsed ? (
                <span>{label}</span>
              ) : (
                <span className="pointer-events-none fixed left-[4.75rem] z-50 hidden whitespace-nowrap rounded-md border border-[#1e3354] bg-[#0b1526] px-2.5 py-1 text-xs font-medium text-slate-100 opacity-0 shadow-md transition-opacity group-hover:opacity-100 lg:block">
                  {label}
                </span>
              )}
            </NavLink>
          ))}
        </nav>

        {/* Bottom Version Footer */}
        {!collapsed && (
          <div className="border-t border-[#162238] px-4 py-3 text-[11px] text-slate-400">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-300">Infraestrutura L2/L3</span>
              <span className="rounded bg-[#112038] px-1.5 py-0.5 font-mono text-[10px] text-cyan-400 border border-[#1d3557]">
                v2.0.1
              </span>
            </div>
          </div>
        )}
      </aside>
    </>
  )
}

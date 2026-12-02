import { Menu, Network } from "lucide-react"
import { ThemeToggle } from "@/components/ThemeToggle"

interface AppHeaderProps {
  onMenuOpen: () => void
  title?: string
}

export function AppHeader({ onMenuOpen, title = "Dashboard" }: AppHeaderProps) {
  return (
    <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-slate-200 bg-white/95 px-3 sm:px-6 backdrop-blur-sm transition-colors duration-200 dark:border-[#162238] dark:bg-[#09111f]/95">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onMenuOpen}
          className="rounded-lg border border-slate-200 p-2 text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 lg:hidden dark:border-[#1c2c47] dark:text-slate-300 dark:hover:bg-[#112038] dark:hover:text-white"
          aria-label="Abrir menu de navegação"
        >
          <Menu className="h-5 w-5" />
        </button>

        {/* Mobile Logo & Title */}
        <div className="flex items-center gap-2.5 lg:hidden">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-cyan-500/40 bg-[#0d1c33] text-cyan-400">
            <Network className="h-4 w-4" />
          </div>
          <div className="flex flex-col">
            <span className="text-xs font-bold leading-tight tracking-tight text-slate-900 dark:text-white">
              Network Mapper
            </span>
            <span className="text-[10px] text-slate-500 dark:text-cyan-400 font-medium">
              {title} · Alfa 2.0.1
            </span>
          </div>
        </div>

        {/* Desktop Title & Breadcrumb */}
        <div className="hidden lg:flex items-center gap-2.5">
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
            Network Mapper
          </span>
          <span className="text-xs text-slate-300 dark:text-slate-700">/</span>
          <h1 className="text-sm font-bold text-slate-900 dark:text-slate-100">{title}</h1>
        </div>
      </div>

      <div className="flex items-center gap-2 sm:gap-3">
        <span className="hidden sm:inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-600 dark:border-[#1c2c47] dark:bg-[#0d1a2f] dark:text-cyan-400">
          <span className="h-1.5 w-1.5 rounded-full bg-cyan-500" />
          Alfa 2.0.1
        </span>

        <ThemeToggle />
      </div>
    </header>
  )
}

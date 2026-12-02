import { useEffect, useState } from "react"
import axios from "axios"
import {
  Activity,
  AlertCircle,
  ArrowLeftRight,
  Cable,
  Calculator,
  CheckCircle2,
  Cpu,
  Eraser,
  Globe,
  Loader2,
  Network,
  Play,
  RefreshCw,
  Route,
  ScanLine,
  SearchCheck,
  XCircle,
} from "lucide-react"
import { toast } from "sonner"
import { PageHeader, ResponsiveTable } from "@/components/layout/PageHeader"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  fetchArpTableTool,
  fetchInterfacesTool,
  lookupMacTool,
  runDnsLookupTool,
  runNslookupTool,
  runPingTool,
  runPortScanTool,
  runTcpTestTool,
  runTracerouteTool,
  type ArpEntry,
  type DnsResult,
  type MacLookupResult,
  type NetworkAdapter,
  type NslookupResult,
  type PingResult,
  type PortScanResult,
  type TcpTestResult,
  type TracerouteResult,
} from "@/lib/api"
import { cn } from "@/lib/utils"

type ToolId =
  | "ping"
  | "traceroute"
  | "dns"
  | "port-scan"
  | "arp"
  | "ip-calc"
  | "mac"
  | "interfaces"
  | "tcp-test"
  | "nslookup"

interface ToolMeta {
  id: ToolId
  label: string
  shortDesc: string
  icon: React.ComponentType<{ className?: string }>
}

const TOOLS: ToolMeta[] = [
  { id: "ping", label: "Ping", shortDesc: "Latência e perda de pacotes", icon: Activity },
  { id: "traceroute", label: "Traceroute", shortDesc: "Rota e saltos intermediários", icon: Route },
  { id: "dns", label: "DNS Lookup", shortDesc: "Registros A, AAAA, MX, TXT, NS", icon: Globe },
  { id: "port-scan", label: "Port Scanner", shortDesc: "Verificação de portas TCP", icon: ScanLine },
  { id: "arp", label: "Tabela ARP", shortDesc: "Mapeamento IP/MAC local", icon: Network },
  { id: "ip-calc", label: "Calculadora IP", shortDesc: "Sub-rede IPv4 e CIDR", icon: Calculator },
  { id: "mac", label: "Consulta MAC", shortDesc: "Fabricante via base OUI", icon: Cpu },
  { id: "interfaces", label: "Interfaces", shortDesc: "Adaptadores de rede locais", icon: Cable },
  { id: "tcp-test", label: "Teste TCP", shortDesc: "Conectividade direta em porta", icon: ArrowLeftRight },
  { id: "nslookup", label: "NSLookup", shortDesc: "Resolução com servidor DNS", icon: SearchCheck },
]

const INPUT_CLASS =
  "h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-cyan-500 focus:outline-none focus:ring-1 focus:ring-cyan-500 dark:border-[#1e3152] dark:bg-[#070d19] dark:text-slate-100 dark:placeholder:text-slate-500"

const SELECT_CLASS =
  "h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-cyan-500 focus:outline-none focus:ring-1 focus:ring-cyan-500 dark:border-[#1e3152] dark:bg-[#070d19] dark:text-slate-100"

function extractErrorMessage(err: unknown, fallback = "Falha ao executar ferramenta."): string {
  if (axios.isAxiosError(err)) {
    const detail = err.response?.data?.detail
    if (typeof detail === "string" && detail.trim()) return detail
    if (err.message) return err.message
  }
  if (err instanceof Error && err.message) return err.message
  return fallback
}

// --- Pure Frontend IPv4 / CIDR Math ---
interface IpCalcResult {
  ip: string
  cidr: number
  network: string
  mask: string
  wildcard: string
  broadcast: string
  firstHost: string
  lastHost: string
  totalAddresses: number
  usableHosts: number
  ipClass: string
  scope: string
  binaryIp: string
  binaryMask: string
  binaryNetwork: string
}

function intToIp(num: number): string {
  return [(num >>> 24) & 255, (num >>> 16) & 255, (num >>> 8) & 255, num & 255].join(".")
}

function intToBinary(num: number): string {
  return [
    ((num >>> 24) & 255).toString(2).padStart(8, "0"),
    ((num >>> 16) & 255).toString(2).padStart(8, "0"),
    ((num >>> 8) & 255).toString(2).padStart(8, "0"),
    (num & 255).toString(2).padStart(8, "0"),
  ].join(".")
}

function parseIpv4(ipStr: string): number | null {
  const parts = ipStr.trim().split(".")
  if (parts.length !== 4) return null
  let num = 0
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null
    const octet = Number(part)
    if (octet < 0 || octet > 255) return null
    num = ((num << 8) | octet) >>> 0
  }
  return num
}

function classifyIp(ipNum: number): { ipClass: string; scope: string } {
  const first = (ipNum >>> 24) & 255
  const second = (ipNum >>> 16) & 255

  let ipClass = "Classe E (Experimental)"
  if (first < 128) ipClass = "Classe A"
  else if (first < 192) ipClass = "Classe B"
  else if (first < 224) ipClass = "Classe C"
  else if (first < 240) ipClass = "Classe D (Multicast)"

  let scope = "Público"
  if (first === 10) scope = "Privado (RFC 1918)"
  else if (first === 172 && second >= 16 && second <= 31) scope = "Privado (RFC 1918)"
  else if (first === 192 && second === 168) scope = "Privado (RFC 1918)"
  else if (first === 100 && second >= 64 && second <= 127) scope = "CGNAT (RFC 6598)"
  else if (first === 127) scope = "Loopback (RFC 1122)"
  else if (first === 169 && second === 254) scope = "Link-Local (APIPA)"
  else if (first >= 224 && first <= 239) scope = "Multicast"
  else if (first >= 240) scope = "Reservado"
  else if (first === 0) scope = "Rede Local / Não Roteável"

  return { ipClass, scope }
}

function calculateIpv4Subnet(ipInput: string, cidrInput: number): IpCalcResult | { error: string } {
  const trimmed = ipInput.trim()
  let ipPart = trimmed
  let prefix = cidrInput

  if (trimmed.includes("/")) {
    const [rawIp, rawPrefix] = trimmed.split("/", 2)
    ipPart = rawIp
    if (!/^\d{1,2}$/.test(rawPrefix.trim())) {
      return { error: "Prefixo CIDR inválido. Use valores entre /0 e /32." }
    }
    prefix = Number(rawPrefix.trim())
  }

  if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) {
    return { error: "Prefixo CIDR deve estar entre 0 e 32." }
  }

  const ipNum = parseIpv4(ipPart)
  if (ipNum === null) {
    return { error: "Endereço IPv4 inválido. Exemplo: 192.168.10.25/24" }
  }

  const maskNum = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0
  const wildcardNum = (~maskNum) >>> 0
  const networkNum = (ipNum & maskNum) >>> 0
  const broadcastNum = (networkNum | wildcardNum) >>> 0
  const totalAddresses = 2 ** (32 - prefix)

  let usableHosts = 0
  let firstHostNum = networkNum
  let lastHostNum = broadcastNum

  if (prefix === 32) {
    usableHosts = 1
    firstHostNum = networkNum
    lastHostNum = networkNum
  } else if (prefix === 31) {
    // RFC 3021 ponto a ponto
    usableHosts = 2
    firstHostNum = networkNum
    lastHostNum = broadcastNum
  } else {
    usableHosts = Math.max(0, totalAddresses - 2)
    firstHostNum = (networkNum + 1) >>> 0
    lastHostNum = (broadcastNum - 1) >>> 0
  }

  const { ipClass, scope } = classifyIp(ipNum)

  return {
    ip: intToIp(ipNum),
    cidr: prefix,
    network: intToIp(networkNum),
    mask: intToIp(maskNum),
    wildcard: intToIp(wildcardNum),
    broadcast: intToIp(broadcastNum),
    firstHost: intToIp(firstHostNum),
    lastHost: intToIp(lastHostNum),
    totalAddresses,
    usableHosts,
    ipClass,
    scope,
    binaryIp: intToBinary(ipNum),
    binaryMask: intToBinary(maskNum),
    binaryNetwork: intToBinary(networkNum),
  }
}

function ErrorAlert({ message }: { message: string }) {
  return (
    <div className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50/90 p-3.5 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
      <span>{message}</span>
    </div>
  )
}

function EmptyResult({ text }: { text: string }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-4 py-10 text-center text-sm text-slate-500 dark:border-[#1c2c47] dark:bg-[#070d19]/50 dark:text-slate-400">
      <span>{text}</span>
    </div>
  )
}

function StatBox({
  label,
  value,
  highlight = "default",
}: {
  label: string
  value: string
  highlight?: "default" | "cyan" | "emerald" | "red"
}) {
  const tone = {
    default: "text-slate-900 dark:text-slate-100",
    cyan: "text-cyan-600 dark:text-cyan-400",
    emerald: "text-emerald-600 dark:text-emerald-400",
    red: "text-red-600 dark:text-red-400",
  }[highlight]

  return (
    <div className="rounded-xl border border-slate-200/80 bg-slate-50/80 p-3 dark:border-[#1a2942] dark:bg-[#070d19]/80">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
        {label}
      </p>
      <p className={cn("mt-1 font-mono text-sm font-bold break-all", tone)}>{value}</p>
    </div>
  )
}

function RawOutputBox({ output, title = "Saída do comando" }: { output: string; title?: string }) {
  if (!output) return null
  return (
    <div className="space-y-1.5">
      <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
        {title}
      </p>
      <pre className="max-h-72 overflow-auto rounded-xl border border-[#1a2b46] bg-[#060c17] p-3.5 font-mono text-xs leading-relaxed text-cyan-100">
        {output}
      </pre>
    </div>
  )
}

export function ToolsPage() {
  const [activeTool, setActiveTool] = useState<ToolId>("ping")

  // 1. Ping state
  const [pingTarget, setPingTarget] = useState("8.8.8.8")
  const [pingCount, setPingCount] = useState(4)
  const [pingLoading, setPingLoading] = useState(false)
  const [pingError, setPingError] = useState<string | null>(null)
  const [pingResult, setPingResult] = useState<PingResult | null>(null)

  // 2. Traceroute state
  const [traceTarget, setTraceTarget] = useState("8.8.8.8")
  const [traceMaxHops, setTraceMaxHops] = useState(20)
  const [traceLoading, setTraceLoading] = useState(false)
  const [traceError, setTraceError] = useState<string | null>(null)
  const [traceResult, setTraceResult] = useState<TracerouteResult | null>(null)

  // 3. DNS Lookup state
  const [dnsTarget, setDnsTarget] = useState("google.com")
  const [dnsType, setDnsType] = useState("A")
  const [dnsLoading, setDnsLoading] = useState(false)
  const [dnsError, setDnsError] = useState<string | null>(null)
  const [dnsResult, setDnsResult] = useState<DnsResult | null>(null)

  // 4. Port Scanner state
  const [scanTarget, setScanTarget] = useState("127.0.0.1")
  const [scanPorts, setScanPorts] = useState("22,80,443,445,3389,8080")
  const [scanLoading, setScanLoading] = useState(false)
  const [scanError, setScanError] = useState<string | null>(null)
  const [scanResult, setScanResult] = useState<PortScanResult | null>(null)

  // 5. ARP Table state
  const [arpLoading, setArpLoading] = useState(false)
  const [arpError, setArpError] = useState<string | null>(null)
  const [arpEntries, setArpEntries] = useState<ArpEntry[] | null>(null)
  const [arpFilter, setArpFilter] = useState("")

  // 6. IP Calculator state
  const [ipCalcInput, setIpCalcInput] = useState("192.168.1.10/24")
  const [ipCalcPrefix, setIpCalcPrefix] = useState(24)

  // 7. MAC Lookup state
  const [macInput, setMacInput] = useState("00:1A:2B:3C:4D:5E")
  const [macLoading, setMacLoading] = useState(false)
  const [macError, setMacError] = useState<string | null>(null)
  const [macResult, setMacResult] = useState<MacLookupResult | null>(null)

  // 8. Interfaces state
  const [ifaceLoading, setIfaceLoading] = useState(false)
  const [ifaceError, setIfaceError] = useState<string | null>(null)
  const [interfaces, setInterfaces] = useState<NetworkAdapter[] | null>(null)

  // 9. TCP Test state
  const [tcpTarget, setTcpTarget] = useState("127.0.0.1")
  const [tcpPort, setTcpPort] = useState(80)
  const [tcpLoading, setTcpLoading] = useState(false)
  const [tcpError, setTcpError] = useState<string | null>(null)
  const [tcpResult, setTcpResult] = useState<TcpTestResult | null>(null)

  // 10. NSLookup state
  const [nsTarget, setNsTarget] = useState("google.com")
  const [nsServer, setNsServer] = useState("")
  const [nsLoading, setNsLoading] = useState(false)
  const [nsError, setNsError] = useState<string | null>(null)
  const [nsResult, setNsResult] = useState<NslookupResult | null>(null)

  const handleLoadArp = async () => {
    setArpLoading(true)
    setArpError(null)
    try {
      const data = await fetchArpTableTool()
      setArpEntries(data.entries)
    } catch (err) {
      const msg = extractErrorMessage(err, "Erro ao consultar tabela ARP.")
      setArpError(msg)
      toast.error(msg)
    } finally {
      setArpLoading(false)
    }
  }

  const handleLoadInterfaces = async () => {
    setIfaceLoading(true)
    setIfaceError(null)
    try {
      const data = await fetchInterfacesTool()
      setInterfaces(data.interfaces)
    } catch (err) {
      const msg = extractErrorMessage(err, "Erro ao listar interfaces de rede.")
      setIfaceError(msg)
      toast.error(msg)
    } finally {
      setIfaceLoading(false)
    }
  }

  useEffect(() => {
    if (activeTool === "arp" && arpEntries === null && !arpLoading) {
      void handleLoadArp()
    }
    if (activeTool === "interfaces" && interfaces === null && !ifaceLoading) {
      void handleLoadInterfaces()
    }
  }, [activeTool, arpEntries, arpLoading, interfaces, ifaceLoading])

  const handleRunPing = async (e: React.FormEvent) => {
    e.preventDefault()
    setPingLoading(true)
    setPingError(null)
    try {
      const res = await runPingTool(pingTarget, pingCount)
      setPingResult(res)
    } catch (err) {
      const msg = extractErrorMessage(err, "Erro ao executar ping.")
      setPingError(msg)
      toast.error(msg)
    } finally {
      setPingLoading(false)
    }
  }

  const handleRunTraceroute = async (e: React.FormEvent) => {
    e.preventDefault()
    setTraceLoading(true)
    setTraceError(null)
    try {
      const res = await runTracerouteTool(traceTarget, traceMaxHops)
      setTraceResult(res)
    } catch (err) {
      const msg = extractErrorMessage(err, "Erro ao executar traceroute.")
      setTraceError(msg)
      toast.error(msg)
    } finally {
      setTraceLoading(false)
    }
  }

  const handleRunDns = async (e: React.FormEvent) => {
    e.preventDefault()
    setDnsLoading(true)
    setDnsError(null)
    try {
      const res = await runDnsLookupTool(dnsTarget, dnsType)
      setDnsResult(res)
    } catch (err) {
      const msg = extractErrorMessage(err, "Erro ao executar consulta DNS.")
      setDnsError(msg)
      toast.error(msg)
    } finally {
      setDnsLoading(false)
    }
  }

  const handleRunPortScan = async (e: React.FormEvent) => {
    e.preventDefault()
    setScanLoading(true)
    setScanError(null)
    try {
      const res = await runPortScanTool(scanTarget, scanPorts)
      setScanResult(res)
    } catch (err) {
      const msg = extractErrorMessage(err, "Erro ao executar Port Scanner.")
      setScanError(msg)
      toast.error(msg)
    } finally {
      setScanLoading(false)
    }
  }

  const handleMacLookup = async (e: React.FormEvent) => {
    e.preventDefault()
    setMacLoading(true)
    setMacError(null)
    try {
      const res = await lookupMacTool(macInput)
      setMacResult(res)
    } catch (err) {
      const msg = extractErrorMessage(err, "Erro ao consultar endereço MAC.")
      setMacError(msg)
      toast.error(msg)
    } finally {
      setMacLoading(false)
    }
  }

  const handleTcpTest = async (e: React.FormEvent) => {
    e.preventDefault()
    setTcpLoading(true)
    setTcpError(null)
    try {
      const res = await runTcpTestTool(tcpTarget, tcpPort)
      setTcpResult(res)
    } catch (err) {
      const msg = extractErrorMessage(err, "Erro ao testar porta TCP.")
      setTcpError(msg)
      toast.error(msg)
    } finally {
      setTcpLoading(false)
    }
  }

  const handleNslookup = async (e: React.FormEvent) => {
    e.preventDefault()
    setNsLoading(true)
    setNsError(null)
    try {
      const res = await runNslookupTool(nsTarget, nsServer)
      setNsResult(res)
    } catch (err) {
      const msg = extractErrorMessage(err, "Erro ao executar nslookup.")
      setNsError(msg)
      toast.error(msg)
    } finally {
      setNsLoading(false)
    }
  }

  const ipCalcResult = calculateIpv4Subnet(ipCalcInput, ipCalcPrefix)
  const currentMeta = TOOLS.find((t) => t.id === activeTool) ?? TOOLS[0]
  const CurrentIcon = currentMeta.icon

  const filteredArpEntries = (arpEntries ?? []).filter((entry) => {
    if (!arpFilter.trim()) return true
    const q = arpFilter.toLowerCase()
    return (
      entry.ip.toLowerCase().includes(q) ||
      entry.mac.toLowerCase().includes(q) ||
      entry.vendor.toLowerCase().includes(q) ||
      entry.interface.toLowerCase().includes(q)
    )
  })

  return (
    <div className="space-y-4 sm:space-y-6">
      <PageHeader
        title="Ferramentas de Diagnóstico"
        description="Conjunto integrado de utilitários para testes de conectividade, DNS, portas e análise IPv4"
      />

      {/* Tool Selector Grid */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-5">
        {TOOLS.map((tool) => {
          const Icon = tool.icon
          const isActive = activeTool === tool.id
          return (
            <button
              key={tool.id}
              type="button"
              onClick={() => setActiveTool(tool.id)}
              className={cn(
                "flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-all duration-150 cursor-pointer",
                isActive
                  ? "border-cyan-500/70 bg-[#0d1f3a] text-white shadow-xs dark:border-cyan-400/70 dark:bg-[#0f2544]"
                  : "border-slate-200 bg-white text-slate-700 hover:border-blue-300 hover:bg-slate-50 dark:border-[#1a2942] dark:bg-[#0b1322] dark:text-slate-300 dark:hover:border-[#274066] dark:hover:bg-[#101c33]"
              )}
            >
              <div
                className={cn(
                  "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border",
                  isActive
                    ? "border-cyan-400/50 bg-cyan-500/15 text-cyan-300"
                    : "border-slate-200 bg-slate-100 text-slate-600 dark:border-[#1e3152] dark:bg-[#08101e] dark:text-cyan-400"
                )}
              >
                <Icon className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <p className="truncate text-xs font-bold">{tool.label}</p>
                <p
                  className={cn(
                    "truncate text-[10px]",
                    isActive ? "text-cyan-200/80" : "text-slate-500 dark:text-slate-400"
                  )}
                >
                  {tool.shortDesc}
                </p>
              </div>
            </button>
          )
        })}
      </div>

      {/* Active Tool Workspace */}
      <Card className="border-slate-200 dark:border-[#1a2942] dark:bg-[#0b1322]">
        <CardHeader className="border-b border-slate-100 pb-4 dark:border-[#162238]">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-cyan-500/30 bg-cyan-50 text-cyan-700 dark:bg-[#0e2038] dark:text-cyan-400">
              <CurrentIcon className="h-5 w-5" />
            </div>
            <div>
              <CardTitle className="text-base sm:text-lg">{currentMeta.label}</CardTitle>
              <p className="text-xs text-slate-500 dark:text-slate-400">{currentMeta.shortDesc}</p>
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-5 pt-5">
          {/* 1. PING */}
          {activeTool === "ping" && (
            <>
              <form onSubmit={handleRunPing} className="flex flex-col gap-3 sm:flex-row sm:items-end">
                <div className="flex-1 space-y-1.5">
                  <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Endereço IP ou Hostname
                  </label>
                  <input
                    className={INPUT_CLASS}
                    placeholder="Ex: 8.8.8.8 ou google.com"
                    value={pingTarget}
                    onChange={(e) => setPingTarget(e.target.value)}
                    required
                  />
                </div>
                <div className="w-full sm:w-36 space-y-1.5">
                  <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Pacotes
                  </label>
                  <select
                    className={cn(SELECT_CLASS, "w-full")}
                    value={pingCount}
                    onChange={(e) => setPingCount(Number(e.target.value))}
                  >
                    {[1, 2, 3, 4, 5, 6, 8, 10].map((n) => (
                      <option key={n} value={n}>
                        {n} pacotes
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex gap-2">
                  <Button type="submit" disabled={pingLoading} className="bg-blue-700 text-white hover:bg-blue-800 dark:bg-cyan-600 dark:text-slate-950 dark:hover:bg-cyan-500">
                    {pingLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
                    Executar
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setPingResult(null)
                      setPingError(null)
                    }}
                  >
                    <Eraser className="h-4 w-4" /> Limpar
                  </Button>
                </div>
              </form>

              {pingError && <ErrorAlert message={pingError} />}

              {pingResult ? (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                    <StatBox
                      label="Status"
                      value={pingResult.reachable ? "Alcançável" : "Inalcançável"}
                      highlight={pingResult.reachable ? "emerald" : "red"}
                    />
                    <StatBox
                      label="Perda de Pacotes"
                      value={pingResult.packet_loss_pct !== null ? `${pingResult.packet_loss_pct}%` : "—"}
                      highlight={pingResult.packet_loss_pct === 0 ? "emerald" : "red"}
                    />
                    <StatBox
                      label="Latência Mín."
                      value={pingResult.min_ms !== null ? `${pingResult.min_ms} ms` : "—"}
                      highlight="cyan"
                    />
                    <StatBox
                      label="Latência Média"
                      value={pingResult.avg_ms !== null ? `${pingResult.avg_ms} ms` : "—"}
                      highlight="cyan"
                    />
                    <StatBox
                      label="Latência Máx."
                      value={pingResult.max_ms !== null ? `${pingResult.max_ms} ms` : "—"}
                      highlight="cyan"
                    />
                  </div>
                  <RawOutputBox output={pingResult.output} />
                </div>
              ) : (
                !pingLoading && <EmptyResult text="Informe um IP ou hostname e clique em Executar para testar o Ping." />
              )}
            </>
          )}

          {/* 2. TRACEROUTE */}
          {activeTool === "traceroute" && (
            <>
              <form onSubmit={handleRunTraceroute} className="flex flex-col gap-3 sm:flex-row sm:items-end">
                <div className="flex-1 space-y-1.5">
                  <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Destino (IP ou Hostname)
                  </label>
                  <input
                    className={INPUT_CLASS}
                    placeholder="Ex: 8.8.8.8 ou cloudflare.com"
                    value={traceTarget}
                    onChange={(e) => setTraceTarget(e.target.value)}
                    required
                  />
                </div>
                <div className="w-full sm:w-40 space-y-1.5">
                  <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Máximo de Saltos
                  </label>
                  <select
                    className={cn(SELECT_CLASS, "w-full")}
                    value={traceMaxHops}
                    onChange={(e) => setTraceMaxHops(Number(e.target.value))}
                  >
                    {[10, 15, 20, 25, 30].map((n) => (
                      <option key={n} value={n}>
                        {n} saltos
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex gap-2">
                  <Button type="submit" disabled={traceLoading} className="bg-blue-700 text-white hover:bg-blue-800 dark:bg-cyan-600 dark:text-slate-950 dark:hover:bg-cyan-500">
                    {traceLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
                    Rastrear Rota
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setTraceResult(null)
                      setTraceError(null)
                    }}
                  >
                    <Eraser className="h-4 w-4" /> Limpar
                  </Button>
                </div>
              </form>

              {traceError && <ErrorAlert message={traceError} />}

              {traceResult ? (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <Badge variant="outline">Destino: {traceResult.target}</Badge>
                    <Badge variant="outline">Saltos registrados: {traceResult.hops.length}</Badge>
                  </div>

                  {traceResult.hops.length > 0 && (
                    <ResponsiveTable>
                      <table className="w-full text-left text-sm">
                        <thead>
                          <tr className="border-b border-slate-200 text-xs uppercase text-slate-500 dark:border-[#1a2942] dark:text-slate-400">
                            <th className="py-2.5 pr-4">Salto</th>
                            <th className="py-2.5 pr-4">Endereço IP</th>
                            <th className="py-2.5 pr-4">Tempo (RTT)</th>
                            <th className="py-2.5">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-[#152238]">
                          {traceResult.hops.map((hop) => (
                            <tr key={hop.hop}>
                              <td className="py-2 pr-4 font-mono font-semibold text-cyan-600 dark:text-cyan-400">
                                #{hop.hop}
                              </td>
                              <td className="py-2 pr-4 font-mono">{hop.ip}</td>
                              <td className="py-2 pr-4 font-mono">
                                {hop.rtt_ms ? `${hop.rtt_ms} ms` : "—"}
                              </td>
                              <td className="py-2">
                                {hop.status === "ok" ? (
                                  <Badge className="bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/50">
                                    Respondido
                                  </Badge>
                                ) : (
                                  <Badge variant="secondary">Sem resposta (*)</Badge>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </ResponsiveTable>
                  )}

                  <RawOutputBox output={traceResult.output} />
                </div>
              ) : (
                !traceLoading && <EmptyResult text="Execute um traceroute para inspecionar os saltos até o destino." />
              )}
            </>
          )}

          {/* 3. DNS LOOKUP */}
          {activeTool === "dns" && (
            <>
              <form onSubmit={handleRunDns} className="flex flex-col gap-3 sm:flex-row sm:items-end">
                <div className="flex-1 space-y-1.5">
                  <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Domínio ou Hostname
                  </label>
                  <input
                    className={INPUT_CLASS}
                    placeholder="Ex: google.com"
                    value={dnsTarget}
                    onChange={(e) => setDnsTarget(e.target.value)}
                    required
                  />
                </div>
                <div className="w-full sm:w-40 space-y-1.5">
                  <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Tipo de Registro
                  </label>
                  <select
                    className={cn(SELECT_CLASS, "w-full")}
                    value={dnsType}
                    onChange={(e) => setDnsType(e.target.value)}
                  >
                    {["A", "AAAA", "MX", "TXT", "NS", "CNAME"].map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex gap-2">
                  <Button type="submit" disabled={dnsLoading} className="bg-blue-700 text-white hover:bg-blue-800 dark:bg-cyan-600 dark:text-slate-950 dark:hover:bg-cyan-500">
                    {dnsLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
                    Consultar
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setDnsResult(null)
                      setDnsError(null)
                    }}
                  >
                    <Eraser className="h-4 w-4" /> Limpar
                  </Button>
                </div>
              </form>

              {dnsError && <ErrorAlert message={dnsError} />}

              {dnsResult ? (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="outline">Domínio: {dnsResult.target}</Badge>
                    <Badge className="bg-blue-50 text-blue-700 border-blue-200 dark:bg-cyan-950/60 dark:text-cyan-300 dark:border-cyan-800/50">
                      Tipo: {dnsResult.record_type}
                    </Badge>
                    <Badge variant="secondary">{dnsResult.records.length} registro(s)</Badge>
                  </div>

                  {dnsResult.records.length > 0 ? (
                    <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-[#152238] dark:border-[#1a2942]">
                      {dnsResult.records.map((rec, idx) => (
                        <div key={idx} className="px-3.5 py-2.5 font-mono text-xs sm:text-sm break-all">
                          {rec}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <EmptyResult text={`Nenhum registro ${dnsResult.record_type} retornado para ${dnsResult.target}.`} />
                  )}

                  <RawOutputBox output={dnsResult.output} />
                </div>
              ) : (
                !dnsLoading && <EmptyResult text="Selecione o tipo de registro (A, AAAA, MX, TXT, NS, CNAME) e consulte um domínio." />
              )}
            </>
          )}

          {/* 4. PORT SCANNER */}
          {activeTool === "port-scan" && (
            <>
              <form onSubmit={handleRunPortScan} className="space-y-3">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                  <div className="flex-1 space-y-1.5">
                    <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                      Destino (IP ou Hostname)
                    </label>
                    <input
                      className={INPUT_CLASS}
                      placeholder="Ex: 192.168.1.1"
                      value={scanTarget}
                      onChange={(e) => setScanTarget(e.target.value)}
                      required
                    />
                  </div>
                  <div className="flex-1 space-y-1.5">
                    <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                      Portas ou Intervalo (máx. 100 portas)
                    </label>
                    <input
                      className={INPUT_CLASS}
                      placeholder="Ex: 22,80,443,3389 ou 1-50"
                      value={scanPorts}
                      onChange={(e) => setScanPorts(e.target.value)}
                      required
                    />
                  </div>
                  <div className="flex gap-2">
                    <Button type="submit" disabled={scanLoading} className="bg-blue-700 text-white hover:bg-blue-800 dark:bg-cyan-600 dark:text-slate-950 dark:hover:bg-cyan-500">
                      {scanLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
                      Verificar
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        setScanResult(null)
                        setScanError(null)
                      }}
                    >
                      <Eraser className="h-4 w-4" /> Limpar
                    </Button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="text-slate-500 dark:text-slate-400">Perfis rápidos:</span>
                  {[
                    { label: "Essenciais", value: "21,22,23,53,80,443,445,3389,8080" },
                    { label: "Web", value: "80,443,3000,5000,8000,8080,8443" },
                    { label: "Infra / SNMP", value: "22,23,53,123,161,389,636,9100" },
                    { label: "Banco de Dados", value: "1433,3306,5432,6379,27017" },
                  ].map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => setScanPorts(preset.value)}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:border-cyan-400 hover:text-cyan-700 dark:border-[#1c2c47] dark:bg-[#08101e] dark:text-slate-300 dark:hover:text-cyan-300 cursor-pointer"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </form>

              {scanError && <ErrorAlert message={scanError} />}

              {scanResult ? (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <StatBox label="Destino" value={scanResult.target} />
                    <StatBox label="IP Resolvido" value={scanResult.resolved_ip} highlight="cyan" />
                    <StatBox label="Portas Verificadas" value={String(scanResult.total_scanned)} />
                    <StatBox
                      label="Portas Abertas"
                      value={String(scanResult.open_count)}
                      highlight={scanResult.open_count > 0 ? "emerald" : "default"}
                    />
                  </div>

                  <ResponsiveTable>
                    <table className="w-full text-left text-sm">
                      <thead>
                        <tr className="border-b border-slate-200 text-xs uppercase text-slate-500 dark:border-[#1a2942] dark:text-slate-400">
                          <th className="py-2.5 pr-4">Porta TCP</th>
                          <th className="py-2.5 pr-4">Serviço Comum</th>
                          <th className="py-2.5 pr-4">Estado</th>
                          <th className="py-2.5">Latência</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-[#152238]">
                        {scanResult.results.map((item) => (
                          <tr key={item.port}>
                            <td className="py-2 pr-4 font-mono font-bold">{item.port}</td>
                            <td className="py-2 pr-4 text-slate-600 dark:text-slate-300">{item.service}</td>
                            <td className="py-2 pr-4">
                              {item.status === "open" && (
                                <Badge className="bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/50">
                                  Aberta
                                </Badge>
                              )}
                              {item.status === "closed" && (
                                <Badge variant="secondary">Fechada</Badge>
                              )}
                              {item.status === "filtered" && (
                                <Badge className="bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800/50">
                                  Filtrada / Sem resposta
                                </Badge>
                              )}
                            </td>
                            <td className="py-2 font-mono text-xs">{item.latency_ms} ms</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </ResponsiveTable>
                </div>
              ) : (
                !scanLoading && <EmptyResult text="Informe um destino autorizado e as portas TCP para iniciar a verificação." />
              )}
            </>
          )}

          {/* 5. TABELA ARP */}
          {activeTool === "arp" && (
            <>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <input
                  className={cn(INPUT_CLASS, "sm:max-w-sm")}
                  placeholder="Filtrar por IP, MAC, interface ou fabricante..."
                  value={arpFilter}
                  onChange={(e) => setArpFilter(e.target.value)}
                />
                <div className="flex gap-2">
                  <Button
                    type="button"
                    onClick={handleLoadArp}
                    disabled={arpLoading}
                    className="bg-blue-700 text-white hover:bg-blue-800 dark:bg-cyan-600 dark:text-slate-950 dark:hover:bg-cyan-500"
                  >
                    {arpLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                    Atualizar Tabela ARP
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setArpEntries([])
                      setArpFilter("")
                      setArpError(null)
                    }}
                  >
                    <Eraser className="h-4 w-4" /> Limpar
                  </Button>
                </div>
              </div>

              {arpError && <ErrorAlert message={arpError} />}

              {arpLoading && arpEntries === null ? (
                <div className="flex h-36 items-center justify-center text-sm text-slate-500 dark:text-slate-400">
                  <Loader2 className="mr-2 h-5 w-5 animate-spin text-cyan-500" />
                  Consultando cache ARP/Neighbor local...
                </div>
              ) : filteredArpEntries.length > 0 ? (
                <ResponsiveTable>
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 text-xs uppercase text-slate-500 dark:border-[#1a2942] dark:text-slate-400">
                        <th className="py-2.5 pr-4">Endereço IP</th>
                        <th className="py-2.5 pr-4">Endereço MAC</th>
                        <th className="py-2.5 pr-4">Fabricante</th>
                        <th className="py-2.5 pr-4">Interface</th>
                        <th className="py-2.5">Estado</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-[#152238]">
                      {filteredArpEntries.map((entry, idx) => (
                        <tr key={`${entry.ip}-${entry.mac}-${idx}`}>
                          <td className="py-2.5 pr-4 font-mono font-semibold text-cyan-700 dark:text-cyan-400">
                            {entry.ip}
                          </td>
                          <td className="py-2.5 pr-4 font-mono">{entry.mac}</td>
                          <td className="py-2.5 pr-4">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span>{entry.vendor}</span>
                              {entry.is_randomized_mac && (
                                <Badge variant="outline" className="text-[10px]">
                                  MAC Privado
                                </Badge>
                              )}
                            </div>
                          </td>
                          <td className="py-2.5 pr-4 font-mono text-xs">{entry.interface}</td>
                          <td className="py-2.5">
                            <Badge variant="secondary">{entry.state}</Badge>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </ResponsiveTable>
              ) : (
                <EmptyResult text="Nenhuma entrada ARP encontrada para o filtro informado." />
              )}
            </>
          )}

          {/* 6. CALCULADORA IP */}
          {activeTool === "ip-calc" && (
            <>
              <div className="space-y-3">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                  <div className="flex-1 space-y-1.5">
                    <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                      Endereço IPv4 (com ou sem /CIDR)
                    </label>
                    <input
                      className={INPUT_CLASS}
                      placeholder="Ex: 192.168.1.10/24"
                      value={ipCalcInput}
                      onChange={(e) => {
                        const val = e.target.value
                        setIpCalcInput(val)
                        const m = val.match(/\/(\d{1,2})$/)
                        if (m) {
                          const p = Number(m[1])
                          if (p >= 0 && p <= 32) setIpCalcPrefix(p)
                        }
                      }}
                    />
                  </div>
                  <div className="w-full sm:w-44 space-y-1.5">
                    <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                      Máscara CIDR
                    </label>
                    <select
                      className={cn(SELECT_CLASS, "w-full")}
                      value={ipCalcPrefix}
                      onChange={(e) => {
                        const nextPrefix = Number(e.target.value)
                        setIpCalcPrefix(nextPrefix)
                        const baseIp = ipCalcInput.split("/")[0].trim()
                        if (baseIp) setIpCalcInput(`${baseIp}/${nextPrefix}`)
                      }}
                    >
                      {Array.from({ length: 33 }, (_, i) => 32 - i).map((p) => (
                        <option key={p} value={p}>
                          /{p} ({intToIp(p === 0 ? 0 : (0xffffffff << (32 - p)) >>> 0)})
                        </option>
                      ))}
                    </select>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setIpCalcInput("192.168.1.0/24")
                      setIpCalcPrefix(24)
                    }}
                  >
                    <Eraser className="h-4 w-4" /> Padrão
                  </Button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="text-slate-500 dark:text-slate-400">Exemplos:</span>
                  {["192.168.1.0/24", "10.0.0.0/8", "172.16.10.50/22", "10.10.0.1/30"].map((ex) => (
                    <button
                      key={ex}
                      type="button"
                      onClick={() => {
                        setIpCalcInput(ex)
                        setIpCalcPrefix(Number(ex.split("/")[1]))
                      }}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-[11px] font-medium text-slate-700 hover:border-cyan-400 hover:text-cyan-700 dark:border-[#1c2c47] dark:bg-[#08101e] dark:text-slate-300 dark:hover:text-cyan-300 cursor-pointer"
                    >
                      {ex}
                    </button>
                  ))}
                </div>
              </div>

              {"error" in ipCalcResult ? (
                <ErrorAlert message={ipCalcResult.error} />
              ) : (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                    <StatBox label="Endereço IP" value={`${ipCalcResult.ip}/${ipCalcResult.cidr}`} highlight="cyan" />
                    <StatBox label="Endereço de Rede" value={ipCalcResult.network} />
                    <StatBox label="Máscara de Sub-rede" value={ipCalcResult.mask} />
                    <StatBox label="Wildcard Mask" value={ipCalcResult.wildcard} />
                    <StatBox label="Broadcast" value={ipCalcResult.broadcast} />
                    <StatBox label="Primeiro Host Válido" value={ipCalcResult.firstHost} highlight="emerald" />
                    <StatBox label="Último Host Válido" value={ipCalcResult.lastHost} highlight="emerald" />
                    <StatBox
                      label="Hosts Utilizáveis"
                      value={`${ipCalcResult.usableHosts.toLocaleString("pt-BR")} (de ${ipCalcResult.totalAddresses.toLocaleString("pt-BR")})`}
                      highlight="cyan"
                    />
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <StatBox label="Classe IPv4" value={ipCalcResult.ipClass} />
                    <StatBox label="Escopo / Tipo" value={ipCalcResult.scope} />
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 font-mono text-xs space-y-1.5 dark:border-[#1a2942] dark:bg-[#070d19]">
                    <div className="flex flex-col sm:flex-row sm:justify-between gap-1">
                      <span className="text-slate-500 dark:text-slate-400">IP (Binário):</span>
                      <span className="text-slate-800 dark:text-cyan-300">{ipCalcResult.binaryIp}</span>
                    </div>
                    <div className="flex flex-col sm:flex-row sm:justify-between gap-1">
                      <span className="text-slate-500 dark:text-slate-400">Máscara (Binário):</span>
                      <span className="text-slate-800 dark:text-slate-200">{ipCalcResult.binaryMask}</span>
                    </div>
                    <div className="flex flex-col sm:flex-row sm:justify-between gap-1">
                      <span className="text-slate-500 dark:text-slate-400">Rede (Binário):</span>
                      <span className="text-slate-800 dark:text-emerald-300">{ipCalcResult.binaryNetwork}</span>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}

          {/* 7. MAC LOOKUP */}
          {activeTool === "mac" && (
            <>
              <form onSubmit={handleMacLookup} className="flex flex-col gap-3 sm:flex-row sm:items-end">
                <div className="flex-1 space-y-1.5">
                  <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Endereço MAC ou Prefixo OUI
                  </label>
                  <input
                    className={INPUT_CLASS}
                    placeholder="Ex: 00:1A:2B:3C:4D:5E, 00-1A-2B ou F8FF.C2"
                    value={macInput}
                    onChange={(e) => setMacInput(e.target.value)}
                    required
                  />
                </div>
                <div className="flex gap-2">
                  <Button type="submit" disabled={macLoading} className="bg-blue-700 text-white hover:bg-blue-800 dark:bg-cyan-600 dark:text-slate-950 dark:hover:bg-cyan-500">
                    {macLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
                    Consultar OUI
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setMacResult(null)
                      setMacError(null)
                    }}
                  >
                    <Eraser className="h-4 w-4" /> Limpar
                  </Button>
                </div>
              </form>

              {macError && <ErrorAlert message={macError} />}

              {macResult ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <StatBox label="MAC / Prefixo Normalizado" value={macResult.normalized} highlight="cyan" />
                    <StatBox label="Prefixo OUI" value={macResult.oui_prefix} />
                    <StatBox
                      label="Fabricante Identificado"
                      value={macResult.vendor}
                      highlight={macResult.found ? "emerald" : "default"}
                    />
                  </div>
                  {macResult.is_randomized_mac && (
                    <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-3 text-xs text-amber-800 dark:border-amber-800/50 dark:bg-amber-950/40 dark:text-amber-200">
                      Este endereço possui o bit LAA (Locally Administered Address) ativo, indicando provável MAC privado/aleatório gerado por smartphone ou sistema operacional moderno.
                    </div>
                  )}
                </div>
              ) : (
                !macLoading && <EmptyResult text="Informe um endereço MAC completo ou os 6 primeiros dígitos hexadecimais para consultar o fabricante." />
              )}
            </>
          )}

          {/* 8. INTERFACES DE REDE */}
          {activeTool === "interfaces" && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Adaptadores de rede detectados no host onde o Network Mapper está em execução.
                </p>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    onClick={handleLoadInterfaces}
                    disabled={ifaceLoading}
                    className="bg-blue-700 text-white hover:bg-blue-800 dark:bg-cyan-600 dark:text-slate-950 dark:hover:bg-cyan-500"
                  >
                    {ifaceLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                    Atualizar Interfaces
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setInterfaces([])
                      setIfaceError(null)
                    }}
                  >
                    <Eraser className="h-4 w-4" /> Limpar
                  </Button>
                </div>
              </div>

              {ifaceError && <ErrorAlert message={ifaceError} />}

              {ifaceLoading && interfaces === null ? (
                <div className="flex h-36 items-center justify-center text-sm text-slate-500 dark:text-slate-400">
                  <Loader2 className="mr-2 h-5 w-5 animate-spin text-cyan-500" />
                  Obtendo adaptadores locais...
                </div>
              ) : interfaces && interfaces.length > 0 ? (
                <div className="grid gap-3 md:grid-cols-2">
                  {interfaces.map((iface) => (
                    <div
                      key={iface.name}
                      className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-3 dark:border-[#1a2942] dark:bg-[#070d19]/80"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-sm font-bold text-slate-900 dark:text-white">
                          {iface.name}
                        </span>
                        <Badge
                          className={
                            iface.state.toUpperCase() === "UP"
                              ? "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/50"
                              : ""
                          }
                          variant={iface.state.toUpperCase() === "UP" ? "default" : "secondary"}
                        >
                          {iface.state}
                        </Badge>
                      </div>

                      <div className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
                        <div>
                          <span className="text-slate-500 dark:text-slate-400">MAC:</span>{" "}
                          <span className="font-mono font-semibold">{iface.mac}</span>
                        </div>
                        <div>
                          <span className="text-slate-500 dark:text-slate-400">Gateway:</span>{" "}
                          <span className="font-mono font-semibold">{iface.gateway}</span>
                        </div>
                      </div>

                      <div className="space-y-1 text-xs">
                        <p className="font-semibold text-slate-500 dark:text-slate-400">IPv4:</p>
                        {iface.ipv4.length > 0 ? (
                          <div className="flex flex-wrap gap-1.5">
                            {iface.ipv4.map((ip) => (
                              <Badge key={ip} variant="outline" className="font-mono">
                                {ip}
                              </Badge>
                            ))}
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </div>

                      {iface.ipv6.length > 0 && (
                        <div className="space-y-1 text-xs">
                          <p className="font-semibold text-slate-500 dark:text-slate-400">IPv6:</p>
                          <div className="flex flex-wrap gap-1.5">
                            {iface.ipv6.map((ip) => (
                              <Badge key={ip} variant="secondary" className="font-mono text-[11px] break-all">
                                {ip}
                              </Badge>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyResult text="Nenhuma interface de rede retornada." />
              )}
            </>
          )}

          {/* 9. TESTE TCP */}
          {activeTool === "tcp-test" && (
            <>
              <form onSubmit={handleTcpTest} className="space-y-3">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                  <div className="flex-1 space-y-1.5">
                    <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                      Destino (IP ou Hostname)
                    </label>
                    <input
                      className={INPUT_CLASS}
                      placeholder="Ex: 192.168.1.1"
                      value={tcpTarget}
                      onChange={(e) => setTcpTarget(e.target.value)}
                      required
                    />
                  </div>
                  <div className="w-full sm:w-36 space-y-1.5">
                    <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                      Porta TCP
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={65535}
                      className={INPUT_CLASS}
                      value={tcpPort}
                      onChange={(e) => setTcpPort(Number(e.target.value))}
                      required
                    />
                  </div>
                  <div className="flex gap-2">
                    <Button type="submit" disabled={tcpLoading} className="bg-blue-700 text-white hover:bg-blue-800 dark:bg-cyan-600 dark:text-slate-950 dark:hover:bg-cyan-500">
                      {tcpLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
                      Testar Conexão
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        setTcpResult(null)
                        setTcpError(null)
                      }}
                    >
                      <Eraser className="h-4 w-4" /> Limpar
                    </Button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="text-slate-500 dark:text-slate-400">Portas comuns:</span>
                  {[22, 53, 80, 443, 445, 3389, 5432, 8080, 9100].map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setTcpPort(p)}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[11px] font-medium text-slate-700 hover:border-cyan-400 hover:text-cyan-700 dark:border-[#1c2c47] dark:bg-[#08101e] dark:text-slate-300 dark:hover:text-cyan-300 cursor-pointer"
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </form>

              {tcpError && <ErrorAlert message={tcpError} />}

              {tcpResult ? (
                <div className="space-y-4">
                  <div
                    className={cn(
                      "flex items-start gap-3 rounded-xl border p-4",
                      tcpResult.connected
                        ? "border-emerald-200 bg-emerald-50/80 text-emerald-900 dark:border-emerald-800/60 dark:bg-emerald-950/30 dark:text-emerald-200"
                        : "border-red-200 bg-red-50/80 text-red-900 dark:border-red-800/60 dark:bg-red-950/30 dark:text-red-200"
                    )}
                  >
                    {tcpResult.connected ? (
                      <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600 dark:text-red-400" />
                    )}
                    <div className="space-y-1">
                      <p className="text-sm font-bold">
                        {tcpResult.connected ? "Conexão estabelecida" : "Conexão recusada ou indisponível"}
                      </p>
                      <p className="text-xs opacity-90">{tcpResult.message}</p>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <StatBox label="Destino" value={tcpResult.target} />
                    <StatBox label="Porta" value={String(tcpResult.port)} highlight="cyan" />
                    <StatBox label="Serviço" value={tcpResult.service} />
                    <StatBox label="Latência" value={`${tcpResult.latency_ms} ms`} highlight="cyan" />
                  </div>
                </div>
              ) : (
                !tcpLoading && <EmptyResult text="Informe o host e a porta TCP para verificar se há resposta de handshake." />
              )}
            </>
          )}

          {/* 10. NSLOOKUP */}
          {activeTool === "nslookup" && (
            <>
              <form onSubmit={handleNslookup} className="flex flex-col gap-3 sm:flex-row sm:items-end">
                <div className="flex-1 space-y-1.5">
                  <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Domínio ou Endereço IP
                  </label>
                  <input
                    className={INPUT_CLASS}
                    placeholder="Ex: google.com ou 8.8.8.8"
                    value={nsTarget}
                    onChange={(e) => setNsTarget(e.target.value)}
                    required
                  />
                </div>
                <div className="flex-1 space-y-1.5">
                  <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Servidor DNS (opcional)
                  </label>
                  <input
                    className={INPUT_CLASS}
                    placeholder="Ex: 1.1.1.1 ou 8.8.8.8"
                    value={nsServer}
                    onChange={(e) => setNsServer(e.target.value)}
                  />
                </div>
                <div className="flex gap-2">
                  <Button type="submit" disabled={nsLoading} className="bg-blue-700 text-white hover:bg-blue-800 dark:bg-cyan-600 dark:text-slate-950 dark:hover:bg-cyan-500">
                    {nsLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
                    Executar
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setNsResult(null)
                      setNsError(null)
                    }}
                  >
                    <Eraser className="h-4 w-4" /> Limpar
                  </Button>
                </div>
              </form>

              {nsError && <ErrorAlert message={nsError} />}

              {nsResult ? (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <StatBox label="Consulta" value={nsResult.target} />
                    <StatBox label="Servidor DNS" value={nsResult.dns_server} highlight="cyan" />
                    <StatBox
                      label="Resultado"
                      value={nsResult.success ? "Sucesso" : "Falha na resolução"}
                      highlight={nsResult.success ? "emerald" : "red"}
                    />
                  </div>
                  <RawOutputBox output={nsResult.output} title="Saída nslookup" />
                </div>
              ) : (
                !nsLoading && <EmptyResult text="Execute uma consulta nslookup opcionalmente escolhendo um servidor DNS específico." />
              )}
            </>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

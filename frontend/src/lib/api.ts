import axios from "axios"

export const api = axios.create({ baseURL: "/api" })

export interface TopologyNode {
  id: string
  label: string
  type: string
  auto_type?: string | null
  is_manual_type?: boolean
  ip: string | null
  mac: string | null
  hostname: string | null
  display_name: string | null
  icon_type: string | null
  vendor: string | null
  sources: string[]
  l2_only: boolean
}

export interface TopologyEdge {
  id: string
  source: string
  target: string
  label: string
}

export interface TopologyResponse {
  nodes: TopologyNode[]
  edges: TopologyEdge[]
}

export interface DeviceDetail {
  id: string
  mac_address: string | null
  ip_address: string | null
  hostname: string | null
  display_name: string | null
  device_type: string
  auto_device_type?: string | null
  manual_device_type?: string | null
  icon_type: string | null
  vendor: string | null
  model: string | null
  chassis_id: string | null
  mgmt_ip: string | null
  is_randomized_mac?: boolean
  identification_method?: string | null
  identification_confidence?: string | null
  device_category_detail?: string | null
  sources: string[]
  first_seen: string
  last_seen: string
  is_active: boolean
  connected_ports: string[]
}

export interface DeviceRead {
  id: string
  mac_address: string | null
  ip_address: string | null
  hostname: string | null
  display_name: string | null
  device_type: string
  auto_device_type?: string | null
  manual_device_type?: string | null
  icon_type: string | null
  vendor: string | null
  model: string | null
  is_randomized_mac?: boolean
  identification_method?: string | null
  identification_confidence?: string | null
  device_category_detail?: string | null
  sources: string[]
  last_seen: string
}

export interface DeviceUpdate {
  display_name?: string | null
  icon_type?: string | null
  device_type?: string | null
  restore_auto_type?: boolean
}

export interface PaginatedDevices {
  items: DeviceRead[]
  total: number
  page: number
  size: number
  pages: number
}

export interface MetricsResponse {
  total_devices: number
  total_links: number
  l2_only_devices: number
  devices_by_type: Record<string, number>
  devices_by_source: Record<string, number>
  last_scan: string | null
}

export interface DiscoveryRunResponse {
  id: string
  status: string
  devices_found: number
  links_found: number
  started_at: string
  completed_at: string | null
  error_message: string | null
}

export interface SystemInfo {
  app_name: string
  version: string
  platform: string
  platform_release: string
  python_version: string
  lldpd_installed: boolean
  lldpd_running: boolean
  ip_command: boolean
  ping_enabled: boolean
  scan_subnet?: string | null
  snmp_community_configured: boolean
}

export interface SnapshotSummary {
  id: string
  name: string
  description: string | null
  created_at: string
  device_count: number
  link_count: number
}

export interface SnapshotDetail extends SnapshotSummary {
  nodes: TopologyNode[]
  edges: TopologyEdge[]
}

export interface SnapshotCreate {
  name: string
  description?: string | null
}

export interface SnapshotUpdate {
  name?: string
  description?: string | null
}

export const fetchTopology = () => api.get<TopologyResponse>("/topology").then((r) => r.data)
export const fetchSnapshots = () => api.get<SnapshotSummary[]>("/snapshots").then((r) => r.data)
export const fetchSnapshot = (id: string) => api.get<SnapshotDetail>(`/snapshots/${id}`).then((r) => r.data)
export const createSnapshot = (payload: SnapshotCreate) => api.post<SnapshotDetail>("/snapshots", payload).then((r) => r.data)
export const updateSnapshot = (id: string, payload: SnapshotUpdate) =>
  api.patch<SnapshotSummary>(`/snapshots/${id}`, payload).then((r) => r.data)
export const deleteSnapshot = (id: string) =>
  api.delete<{ status: string; message: string }>(`/snapshots/${id}`).then((r) => r.data)
export const restoreSnapshot = (id: string) =>
  api.post<SnapshotDetail>(`/snapshots/${id}/restore`).then((r) => r.data)

// --- Ferramentas de Diagnóstico ---
export interface PingResult {
  target: string
  packets_sent: number
  reachable: boolean
  packet_loss_pct: number | null
  min_ms: number | null
  avg_ms: number | null
  max_ms: number | null
  output: string
}

export interface TracerouteHop {
  hop: number
  ip: string
  rtt_ms: string | null
  status: string
}

export interface TracerouteResult {
  target: string
  max_hops: number
  hops: TracerouteHop[]
  output: string
}

export interface DnsResult {
  target: string
  record_type: string
  records: string[]
  output: string
}

export interface PortScanItem {
  port: number
  service: string
  status: "open" | "closed" | "filtered"
  latency_ms: number
}

export interface PortScanResult {
  target: string
  resolved_ip: string
  total_scanned: number
  open_count: number
  results: PortScanItem[]
}

export interface ArpEntry {
  ip: string
  mac: string
  interface: string
  state: string
  vendor: string
  is_randomized_mac: boolean
}

export interface MacLookupResult {
  input: string
  normalized: string
  oui_prefix: string
  vendor: string
  found: boolean
  is_randomized_mac: boolean
}

export interface NetworkAdapter {
  name: string
  state: string
  mac: string
  ipv4: string[]
  ipv6: string[]
  gateway: string
}

export interface TcpTestResult {
  target: string
  port: number
  service: string
  connected: boolean
  latency_ms: number
  message: string
}

export interface NslookupResult {
  target: string
  dns_server: string
  success: boolean
  output: string
}

export const runPingTool = (target: string, count = 4) =>
  api.post<PingResult>("/tools/ping", { target, count }).then((r) => r.data)
export const runTracerouteTool = (target: string, max_hops = 20) =>
  api.post<TracerouteResult>("/tools/traceroute", { target, max_hops }).then((r) => r.data)
export const runDnsLookupTool = (target: string, record_type = "A") =>
  api.post<DnsResult>("/tools/dns", { target, record_type }).then((r) => r.data)
export const runPortScanTool = (target: string, ports: string) =>
  api.post<PortScanResult>("/tools/port-scan", { target, ports }).then((r) => r.data)
export const fetchArpTableTool = () =>
  api.get<{ entries: ArpEntry[] }>("/tools/arp").then((r) => r.data)
export const lookupMacTool = (mac: string) =>
  api.get<MacLookupResult>("/tools/mac-lookup", { params: { mac } }).then((r) => r.data)
export const fetchInterfacesTool = () =>
  api.get<{ interfaces: NetworkAdapter[] }>("/tools/interfaces").then((r) => r.data)
export const runTcpTestTool = (target: string, port: number) =>
  api.post<TcpTestResult>("/tools/tcp-test", { target, port }).then((r) => r.data)
export const runNslookupTool = (target: string, dns_server?: string) =>
  api.post<NslookupResult>("/tools/nslookup", { target, dns_server: dns_server || undefined }).then((r) => r.data)
export const fetchDevice = (id: string) => api.get<DeviceDetail>(`/devices/${id}`).then((r) => r.data)
export const updateDevice = (id: string, payload: DeviceUpdate) =>
  api.patch<DeviceDetail>(`/devices/${id}`, payload).then((r) => r.data)
export const deleteDevice = (id: string) =>
  api.delete<{ status: string; message: string }>(`/devices/${id}`).then((r) => r.data)
export const fetchDevices = (page = 1, size = 20, search = "") =>
  api.get<PaginatedDevices>("/devices", { params: { page, size, search: search || undefined } }).then((r) => r.data)
export const fetchMetrics = () => api.get<MetricsResponse>("/metrics").then((r) => r.data)
export const runDiscovery = () => api.post<DiscoveryRunResponse>("/discovery/run").then((r) => r.data)
export const fetchDiscoveryRuns = () => api.get<DiscoveryRunResponse[]>("/discovery/runs").then((r) => r.data)
export const fetchSystemInfo = () => api.get<SystemInfo>("/system/info").then((r) => r.data)
export const fetchHealth = () => api.get<{ status: string; app: string; version: string }>("/health").then((r) => r.data)
export const exportDevicesCsv = () => api.get("/export/devices.csv", { responseType: "blob" })
export const clearDevices = () => api.delete<{ status: string; message: string }>("/devices/clear").then((r) => r.data)
export const clearDiscoveryRuns = () => api.delete<{ status: string; message: string }>("/discovery/runs/clear").then((r) => r.data)

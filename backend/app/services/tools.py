from concurrent.futures import ThreadPoolExecutor, as_completed
import ipaddress
import json
import os
import platform
import re
import shutil
import socket
import subprocess
import time
from typing import Any

from fastapi import HTTPException

from app.services.discovery.correlator import normalize_mac
from app.services.discovery.oui import is_randomized_mac, lookup_oui_vendor

_HOSTNAME_RE = re.compile(r"^[a-zA-Z0-9]([a-zA-Z0-9\-\.]{0,251}[a-zA-Z0-9])?$")

COMMON_PORT_SERVICES: dict[int, str] = {
    21: "FTP",
    22: "SSH",
    23: "Telnet",
    25: "SMTP",
    53: "DNS",
    80: "HTTP",
    110: "POP3",
    123: "NTP",
    143: "IMAP",
    161: "SNMP",
    389: "LDAP",
    443: "HTTPS",
    445: "SMB",
    554: "RTSP",
    587: "SMTP-TLS",
    636: "LDAPS",
    993: "IMAPS",
    995: "POP3S",
    1433: "MSSQL",
    3306: "MySQL",
    3389: "RDP",
    5432: "PostgreSQL",
    5900: "VNC",
    6379: "Redis",
    8000: "HTTP-Alt",
    8080: "HTTP-Proxy",
    8443: "HTTPS-Alt",
    9100: "Printer-JetDirect",
}


def validate_target(target: str) -> str:
    cleaned = target.strip()
    if not cleaned:
        raise HTTPException(status_code=400, detail="Informe um endereço IP ou hostname válido.")
    try:
        ipaddress.ip_address(cleaned)
        return cleaned
    except ValueError:
        pass
    if _HOSTNAME_RE.match(cleaned):
        return cleaned
    raise HTTPException(
        status_code=400,
        detail="Destino inválido. Informe apenas endereço IP ou hostname válido.",
    )


def parse_port_spec(spec: str, max_ports: int = 100) -> list[int]:
    cleaned = spec.strip()
    if not cleaned:
        raise HTTPException(status_code=400, detail="Informe ao menos uma porta ou intervalo.")

    ports: list[int] = []
    seen: set[int] = set()

    for token in cleaned.split(","):
        part = token.strip()
        if not part:
            continue
        if "-" in part:
            bounds = part.split("-", 1)
            if len(bounds) != 2 or not bounds[0].isdigit() or not bounds[1].isdigit():
                raise HTTPException(status_code=400, detail=f"Intervalo de portas inválido: {part}")
            start, end = int(bounds[0]), int(bounds[1])
            if start < 1 or end > 65535 or start > end:
                raise HTTPException(status_code=400, detail=f"Intervalo fora do limite (1-65535): {part}")
            if end - start + 1 > max_ports:
                raise HTTPException(
                    status_code=400,
                    detail=f"Intervalo muito grande ({part}). Máximo permitido: {max_ports} portas por verificação.",
                )
            for p in range(start, end + 1):
                if p not in seen:
                    seen.add(p)
                    ports.append(p)
        else:
            if not part.isdigit():
                raise HTTPException(status_code=400, detail=f"Porta inválida: {part}")
            p = int(part)
            if p < 1 or p > 65535:
                raise HTTPException(status_code=400, detail=f"Porta fora do limite (1-65535): {p}")
            if p not in seen:
                seen.add(p)
                ports.append(p)

        if len(ports) > max_ports:
            raise HTTPException(
                status_code=400,
                detail=f"Limite excedido: máximo de {max_ports} portas por varredura.",
            )

    if not ports:
        raise HTTPException(status_code=400, detail="Nenhuma porta válida informada.")
    return ports


def run_ping_tool(target: str, count: int = 4) -> dict[str, Any]:
    safe_target = validate_target(target)
    safe_count = max(1, min(10, int(count)))
    is_windows = platform.system().lower().startswith("win")

    ping_bin = shutil.which("ping") or ("ping" if is_windows else "/bin/ping")
    cmd = (
        [ping_bin, "-n", str(safe_count), "-w", "2000", safe_target]
        if is_windows
        else [ping_bin, "-c", str(safe_count), "-W", "2", safe_target]
    )

    try:
        proc = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            timeout=safe_count * 3 + 5,
            check=False,
        )
    except subprocess.TimeoutExpired:
        raise HTTPException(status_code=504, detail="Tempo limite excedido ao executar ping.")

    output = (proc.stdout or "") + ("\n" + proc.stderr if proc.stderr else "")
    output = output.strip()

    loss_pct: float | None = None
    min_ms: float | None = None
    avg_ms: float | None = None
    max_ms: float | None = None

    loss_match = re.search(r"(\d+(?:\.\d+)?)%\s*(?:packet\s*)?loss|(\d+(?:\.\d+)?)%\s*de\s*perda", output, re.I)
    if loss_match:
        loss_pct = float(loss_match.group(1) or loss_match.group(2))

    # Linux: rtt min/avg/max/mdev = 0.345/0.412/0.501/0.042 ms
    linux_rtt = re.search(r"=\s*([\d.]+)/([\d.]+)/([\d.]+)/", output)
    if linux_rtt:
        min_ms = float(linux_rtt.group(1))
        avg_ms = float(linux_rtt.group(2))
        max_ms = float(linux_rtt.group(3))
    else:
        # Windows EN/PT: Minimum = 1ms, Maximum = 4ms, Average = 2ms
        win_rtt = re.search(
            r"(?:Minimum|M[ií]nimo)\s*=\s*(\d+)\s*ms.*?(?:Maximum|M[aá]ximo)\s*=\s*(\d+)\s*ms.*?(?:Average|M[eé]dia)\s*=\s*(\d+)\s*ms",
            output,
            re.I | re.S,
        )
        if win_rtt:
            min_ms = float(win_rtt.group(1))
            max_ms = float(win_rtt.group(2))
            avg_ms = float(win_rtt.group(3))

    return {
        "target": safe_target,
        "packets_sent": safe_count,
        "reachable": proc.returncode == 0,
        "packet_loss_pct": loss_pct,
        "min_ms": min_ms,
        "avg_ms": avg_ms,
        "max_ms": max_ms,
        "output": output,
    }


def run_traceroute_tool(target: str, max_hops: int = 20) -> dict[str, Any]:
    safe_target = validate_target(target)
    safe_hops = max(1, min(30, int(max_hops)))
    is_windows = platform.system().lower().startswith("win")

    if is_windows:
        bin_path = shutil.which("tracert") or "tracert"
        cmd = [bin_path, "-d", "-h", str(safe_hops), "-w", "1500", safe_target]
    else:
        tr_bin = shutil.which("traceroute") or shutil.which("tracepath")
        if not tr_bin:
            raise HTTPException(
                status_code=501,
                detail="Utilitário traceroute/tracepath não encontrado no servidor. Instale com: sudo apt install traceroute",
            )
        if tr_bin.endswith("tracepath"):
            cmd = [tr_bin, "-n", "-m", str(safe_hops), safe_target]
        else:
            cmd = [tr_bin, "-n", "-w", "2", "-q", "1", "-m", str(safe_hops), safe_target]

    try:
        proc = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            timeout=min(45, safe_hops * 2 + 5),
            check=False,
        )
    except subprocess.TimeoutExpired:
        raise HTTPException(status_code=504, detail="Tempo limite excedido ao executar traceroute.")

    output = (proc.stdout or "") + ("\n" + proc.stderr if proc.stderr else "")
    hops: list[dict[str, Any]] = []

    for line in output.splitlines():
        m = re.match(r"^\s*(\d+)\s+(.+)$", line)
        if not m:
            continue
        hop_num = int(m.group(1))
        rest = m.group(2).strip()
        if rest.startswith("*") or "no reply" in rest.lower() or "esgotado" in rest.lower():
            hops.append({"hop": hop_num, "ip": "*", "rtt_ms": None, "status": "timeout"})
            continue
        ip_m = re.search(r"(\d{1,3}(?:\.\d{1,3}){3}|[0-9a-fA-F:]+:[0-9a-fA-F:]+)", rest)
        rtt_m = re.search(r"([\d.<]+)\s*ms", rest)
        hops.append(
            {
                "hop": hop_num,
                "ip": ip_m.group(1) if ip_m else "*",
                "rtt_ms": rtt_m.group(1) if rtt_m else None,
                "status": "ok" if ip_m else "timeout",
            }
        )

    return {
        "target": safe_target,
        "max_hops": safe_hops,
        "hops": hops,
        "output": output.strip(),
    }


def run_dns_lookup(target: str, record_type: str = "A") -> dict[str, Any]:
    safe_target = validate_target(target)
    rtype = record_type.strip().upper()
    if rtype not in {"A", "AAAA", "MX", "TXT", "NS", "CNAME"}:
        raise HTTPException(status_code=400, detail=f"Tipo de registro DNS inválido: {record_type}")

    records: list[str] = []
    raw_output = ""

    dig_bin = shutil.which("dig")
    if dig_bin:
        try:
            proc = subprocess.run(
                [dig_bin, "+short", "+time=3", "+tries=1", rtype, safe_target],
                capture_output=True,
                text=True,
                timeout=8,
                check=False,
            )
            raw_output = (proc.stdout or "").strip()
            records = [line.strip() for line in raw_output.splitlines() if line.strip()]
        except subprocess.TimeoutExpired:
            raise HTTPException(status_code=504, detail="Tempo limite excedido na consulta DNS.")
    else:
        nslookup_bin = shutil.which("nslookup")
        if nslookup_bin:
            try:
                proc = subprocess.run(
                    [nslookup_bin, f"-type={rtype}", safe_target],
                    capture_output=True,
                    text=True,
                    timeout=8,
                    check=False,
                )
                raw_output = ((proc.stdout or "") + "\n" + (proc.stderr or "")).strip()
                for line in raw_output.splitlines():
                    low = line.lower()
                    if any(k in low for k in ("address:", "mail exchanger", "nameserver", "canonical name", "text =")):
                        if "#" not in line:
                            records.append(line.strip())
            except subprocess.TimeoutExpired:
                raise HTTPException(status_code=504, detail="Tempo limite excedido na consulta DNS.")
        elif rtype in {"A", "AAAA"}:
            family = socket.AF_INET if rtype == "A" else socket.AF_INET6
            try:
                infos = socket.getaddrinfo(safe_target, None, family)
                records = sorted({info[4][0] for info in infos})
                raw_output = "\n".join(records)
            except socket.gaierror as exc:
                raw_output = str(exc)

    return {
        "target": safe_target,
        "record_type": rtype,
        "records": records,
        "output": raw_output,
    }


def _scan_single_port(ip: str, port: int, timeout: float = 0.8) -> dict[str, Any]:
    start = time.perf_counter()
    status = "closed"
    try:
        with socket.create_connection((ip, port), timeout=timeout):
            status = "open"
    except TimeoutError:
        status = "filtered"
    except OSError as exc:
        # ECONNREFUSED -> closed, EHOSTUNREACH/ETIMEDOUT -> filtered
        if getattr(exc, "errno", None) in (110, 10060):
            status = "filtered"
        else:
            status = "closed"
    elapsed_ms = round((time.perf_counter() - start) * 1000, 1)
    return {
        "port": port,
        "service": COMMON_PORT_SERVICES.get(port, "—"),
        "status": status,
        "latency_ms": elapsed_ms,
    }


def run_port_scan(target: str, port_spec: str) -> dict[str, Any]:
    safe_target = validate_target(target)
    ports = parse_port_spec(port_spec, max_ports=100)

    try:
        resolved_ip = socket.gethostbyname(safe_target)
    except socket.gaierror as exc:
        raise HTTPException(status_code=400, detail=f"Não foi possível resolver '{safe_target}': {exc}")

    results: list[dict[str, Any]] = []
    workers = min(25, len(ports))
    with ThreadPoolExecutor(max_workers=workers) as pool:
        futures = [pool.submit(_scan_single_port, resolved_ip, p) for p in ports]
        for fut in as_completed(futures):
            results.append(fut.result())

    results.sort(key=lambda r: r["port"])
    open_count = sum(1 for r in results if r["status"] == "open")
    return {
        "target": safe_target,
        "resolved_ip": resolved_ip,
        "total_scanned": len(results),
        "open_count": open_count,
        "results": results,
    }


def get_arp_table() -> list[dict[str, Any]]:
    entries: list[dict[str, Any]] = []
    ip_bin = shutil.which("ip") or ("/usr/sbin/ip" if os.path.exists("/usr/sbin/ip") else None)

    if ip_bin:
        proc = subprocess.run([ip_bin, "neigh", "show"], capture_output=True, text=True, timeout=5, check=False)
        for line in (proc.stdout or "").splitlines():
            parts = line.split()
            if not parts:
                continue
            ip_addr = parts[0]
            iface = parts[parts.index("dev") + 1] if "dev" in parts and parts.index("dev") + 1 < len(parts) else "—"
            mac_raw = parts[parts.index("lladdr") + 1] if "lladdr" in parts and parts.index("lladdr") + 1 < len(parts) else None
            state = parts[-1] if parts else "UNKNOWN"
            mac = normalize_mac(mac_raw) if mac_raw else None
            if not mac:
                continue
            entries.append(
                {
                    "ip": ip_addr,
                    "mac": mac,
                    "interface": iface,
                    "state": state,
                    "vendor": lookup_oui_vendor(mac) or ("MAC Privado / Aleatório" if is_randomized_mac(mac) else "—"),
                    "is_randomized_mac": is_randomized_mac(mac),
                }
            )
    else:
        arp_bin = shutil.which("arp")
        if arp_bin:
            proc = subprocess.run([arp_bin, "-a"], capture_output=True, text=True, timeout=5, check=False)
            for line in (proc.stdout or "").splitlines():
                m = re.search(r"(\d{1,3}(?:\.\d{1,3}){3})\s+([0-9a-fA-F:-]{17})\s+(\w+)?", line)
                if m:
                    mac = normalize_mac(m.group(2))
                    if mac:
                        entries.append(
                            {
                                "ip": m.group(1),
                                "mac": mac,
                                "interface": "—",
                                "state": m.group(3) or "DYNAMIC",
                                "vendor": lookup_oui_vendor(mac) or ("MAC Privado / Aleatório" if is_randomized_mac(mac) else "—"),
                                "is_randomized_mac": is_randomized_mac(mac),
                            }
                        )

    return entries


def lookup_mac_tool(mac: str) -> dict[str, Any]:
    cleaned = mac.strip().upper().replace("-", ":").replace(".", "")
    hex_only = cleaned.replace(":", "")
    if len(hex_only) < 6 or not re.fullmatch(r"[0-9A-F]+", hex_only):
        raise HTTPException(status_code=400, detail="Informe ao menos os 6 primeiros dígitos hexadecimais (OUI) ou o MAC completo.")

    prefix = f"{hex_only[0:2]}:{hex_only[2:4]}:{hex_only[4:6]}"
    full_or_prefix = normalize_mac(mac) if len(hex_only) >= 12 else prefix
    randomized = is_randomized_mac(hex_only)
    vendor = lookup_oui_vendor(hex_only)

    return {
        "input": mac.strip(),
        "normalized": full_or_prefix or prefix,
        "oui_prefix": prefix,
        "vendor": vendor or ("Desconhecido (MAC Privado / Aleatório)" if randomized else "Fabricante não encontrado na base local"),
        "found": vendor is not None,
        "is_randomized_mac": randomized,
    }


def get_network_interfaces() -> list[dict[str, Any]]:
    adapters: list[dict[str, Any]] = []
    ip_bin = shutil.which("ip") or ("/usr/sbin/ip" if os.path.exists("/usr/sbin/ip") else None)

    if ip_bin:
        default_gw_by_dev: dict[str, str] = {}
        gw_proc = subprocess.run([ip_bin, "route", "show", "default"], capture_output=True, text=True, timeout=5, check=False)
        for line in (gw_proc.stdout or "").splitlines():
            gw_m = re.search(r"via\s+(\S+)", line)
            dev_m = re.search(r"dev\s+(\S+)", line)
            if gw_m and dev_m:
                default_gw_by_dev[dev_m.group(1)] = gw_m.group(1)

        proc = subprocess.run([ip_bin, "-j", "addr"], capture_output=True, text=True, timeout=5, check=False)
        if proc.returncode == 0 and proc.stdout:
            data = json.loads(proc.stdout)
            for iface in data:
                name = iface.get("ifname", "unknown")
                state = iface.get("operstate", "UNKNOWN")
                mac = iface.get("address")
                ipv4: list[str] = []
                ipv6: list[str] = []
                for addr in iface.get("addr_info", []):
                    local = addr.get("local")
                    prefix = addr.get("prefixlen")
                    if addr.get("family") == "inet" and local:
                        ipv4.append(f"{local}/{prefix}" if prefix is not None else local)
                    elif addr.get("family") == "inet6" and local:
                        ipv6.append(f"{local}/{prefix}" if prefix is not None else local)
                adapters.append(
                    {
                        "name": name,
                        "state": state,
                        "mac": mac.upper() if mac else "—",
                        "ipv4": ipv4,
                        "ipv6": ipv6,
                        "gateway": default_gw_by_dev.get(name, "—"),
                    }
                )
            return adapters

    # Fallback (Windows or environments without `ip`)
    if platform.system().lower().startswith("win"):
        proc = subprocess.run(["ipconfig", "/all"], capture_output=True, text=True, timeout=5, check=False)
        current: dict[str, Any] | None = None
        for line in (proc.stdout or "").splitlines():
            if line and not line.startswith(" ") and line.strip().endswith(":"):
                if current:
                    adapters.append(current)
                current = {"name": line.strip().rstrip(":"), "state": "UP", "mac": "—", "ipv4": [], "ipv6": [], "gateway": "—"}
            elif current:
                s = line.strip()
                if "Physical Address" in s or "Endereço Físico" in s:
                    current["mac"] = s.split(":")[-1].strip().replace("-", ":")
                elif "IPv4" in s:
                    ip_m = re.search(r"(\d{1,3}(?:\.\d{1,3}){3})", s)
                    if ip_m:
                        current["ipv4"].append(ip_m.group(1))
                elif "IPv6" in s and "%" in s or ("IPv6" in s and ":" in s):
                    val = s.split(":", 1)[-1].strip().split("(")[0].strip()
                    if val:
                        current["ipv6"].append(val)
                elif "Default Gateway" in s or "Gateway Padrão" in s:
                    gw_m = re.search(r"(\d{1,3}(?:\.\d{1,3}){3})", s)
                    if gw_m:
                        current["gateway"] = gw_m.group(1)
        if current:
            adapters.append(current)

    return adapters


def run_tcp_connect_test(target: str, port: int, timeout_sec: float = 3.0) -> dict[str, Any]:
    safe_target = validate_target(target)
    if port < 1 or port > 65535:
        raise HTTPException(status_code=400, detail="Porta deve estar entre 1 e 65535.")

    start = time.perf_counter()
    try:
        with socket.create_connection((safe_target, port), timeout=min(10.0, max(0.5, timeout_sec))):
            elapsed_ms = round((time.perf_counter() - start) * 1000, 1)
            return {
                "target": safe_target,
                "port": port,
                "service": COMMON_PORT_SERVICES.get(port, "—"),
                "connected": True,
                "latency_ms": elapsed_ms,
                "message": f"Conexão TCP estabelecida com sucesso em {elapsed_ms} ms.",
            }
    except Exception as exc:
        elapsed_ms = round((time.perf_counter() - start) * 1000, 1)
        return {
            "target": safe_target,
            "port": port,
            "service": COMMON_PORT_SERVICES.get(port, "—"),
            "connected": False,
            "latency_ms": elapsed_ms,
            "message": f"Falha na conexão TCP ({exc}).",
        }


def run_nslookup_tool(target: str, dns_server: str | None = None) -> dict[str, Any]:
    safe_target = validate_target(target)
    safe_server = validate_target(dns_server) if dns_server and dns_server.strip() else None

    nslookup_bin = shutil.which("nslookup")
    if not nslookup_bin:
        raise HTTPException(status_code=501, detail="Comando nslookup não encontrado no servidor.")

    cmd = [nslookup_bin, safe_target]
    if safe_server:
        cmd.append(safe_server)

    try:
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=8, check=False)
    except subprocess.TimeoutExpired:
        raise HTTPException(status_code=504, detail="Tempo limite excedido ao executar nslookup.")

    output = ((proc.stdout or "") + "\n" + (proc.stderr or "")).strip()
    server_used = safe_server or "Padrão do Sistema"
    srv_match = re.search(r"(?:Server|Servidor):\s*(.+)", output, re.I)
    if srv_match:
        server_used = srv_match.group(1).strip()

    return {
        "target": safe_target,
        "dns_server": server_used,
        "success": proc.returncode == 0,
        "output": output,
    }

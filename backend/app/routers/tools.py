from fastapi import APIRouter, Query
from pydantic import BaseModel, Field

from app.services.tools import (
    get_arp_table,
    get_network_interfaces,
    lookup_mac_tool,
    run_dns_lookup,
    run_nslookup_tool,
    run_ping_tool,
    run_port_scan,
    run_tcp_connect_test,
    run_traceroute_tool,
)

router = APIRouter(prefix="/api/tools", tags=["tools"])


class PingRequest(BaseModel):
    target: str
    count: int = Field(default=4, ge=1, le=10)


class TracerouteRequest(BaseModel):
    target: str
    max_hops: int = Field(default=20, ge=1, le=30)


class DnsRequest(BaseModel):
    target: str
    record_type: str = "A"


class PortScanRequest(BaseModel):
    target: str
    ports: str = "22,80,443,445,3389,8080"


class TcpTestRequest(BaseModel):
    target: str
    port: int = Field(..., ge=1, le=65535)
    timeout_sec: float = Field(default=3.0, ge=0.5, le=10.0)


class NslookupRequest(BaseModel):
    target: str
    dns_server: str | None = None


@router.post("/ping")
def tool_ping(payload: PingRequest):
    return run_ping_tool(payload.target, payload.count)


@router.post("/traceroute")
def tool_traceroute(payload: TracerouteRequest):
    return run_traceroute_tool(payload.target, payload.max_hops)


@router.post("/dns")
def tool_dns(payload: DnsRequest):
    return run_dns_lookup(payload.target, payload.record_type)


@router.post("/port-scan")
def tool_port_scan(payload: PortScanRequest):
    return run_port_scan(payload.target, payload.ports)


@router.get("/arp")
def tool_arp():
    return {"entries": get_arp_table()}


@router.get("/mac-lookup")
def tool_mac_lookup(mac: str = Query(..., min_length=6)):
    return lookup_mac_tool(mac)


@router.get("/interfaces")
def tool_interfaces():
    return {"interfaces": get_network_interfaces()}


@router.post("/tcp-test")
def tool_tcp_test(payload: TcpTestRequest):
    return run_tcp_connect_test(payload.target, payload.port, payload.timeout_sec)


@router.post("/nslookup")
def tool_nslookup(payload: NslookupRequest):
    return run_nslookup_tool(payload.target, payload.dns_server)

import socket
import os
import struct

HOST_IP = os.environ.get("HOST_IP", "192.168.100.13")
UPSTREAM = ("1.1.1.1", 53)

sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
sock.bind(("0.0.0.0", 53))

print(f"DNS server listening on port 53/udp")
print(f"Resolving 'homeserver' -> {HOST_IP}")
print(f"Upstream DNS: {UPSTREAM[0]}:{UPSTREAM[1]}")

def build_response(query, answer_ip):
    tid = query[:2]
    flags = struct.pack(">H", 0x8180)
    qdcount = query[4:6]
    ancount = struct.pack(">H", 1)
    nscount = struct.pack(">H", 0)
    arcount = struct.pack(">H", 0)
    header = tid + flags + qdcount + ancount + nscount + arcount

    qname_end = query.index(0, 12)
    question = query[12:qname_end + 5]

    ip_parts = [int(x) for x in answer_ip.split(".")]
    answer = (
        struct.pack(">H", 0xc00c)
        + struct.pack(">H", 1)
        + struct.pack(">H", 1)
        + struct.pack(">I", 60)
        + struct.pack(">H", 4)
        + bytes(ip_parts)
    )

    return header + question + answer

def forward_query(data, addr):
    try:
        fwd = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        fwd.settimeout(5)
        fwd.sendto(data, UPSTREAM)
        response, _ = fwd.recvfrom(4096)
        fwd.close()
        sock.sendto(response, addr)
    except Exception as e:
        print(f"Forward error: {e}")

while True:
    try:
        data, addr = sock.recvfrom(4096)
        if len(data) < 12:
            continue

        pos = 12
        labels = []
        while data[pos] != 0:
            label_len = data[pos]
            pos += 1
            labels.append(data[pos:pos + label_len].decode("ascii", errors="ignore"))
            pos += label_len
        qname = ".".join(labels).lower()

        if qname == "homeserver":
            response = build_response(data, HOST_IP)
            sock.sendto(response, addr)
            print(f"Resolved homeserver -> {HOST_IP} for {addr[0]}")
        else:
            forward_query(data, addr)
    except Exception as e:
        print(f"Error: {e}")

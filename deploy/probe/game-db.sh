#!/usr/bin/env bash
# 探测依赖 game-db（PostgreSQL）：能否连上、凭据是否被接受、能否执行查询。
# 只用探测环境提供的 bash 与 python3（标准库）；不输出任何机密。
# 读取：AIDH_DEP_GAME_DB_ADDRESS（主机名:端口）、AIDH_DEP_GAME_DB_DATABASE、
#       AIDH_DEP_GAME_DB_USERNAME、AIDH_DEP_GAME_DB_PASSWORD、AIDH_DEP_GAME_DB_SSLMODE（disable|require）
# 写出：$AIDH_PROBE_RESULT（reachable、authenticated、results）
set -uo pipefail
: "${AIDH_PROBE_RESULT:?AIDH_PROBE_RESULT is required}"

timeout 40 python3 -I - <<'PY'
import base64, hashlib, hmac, json, os, socket, ssl, struct, sys

RESULT = os.environ["AIDH_PROBE_RESULT"]

def write(reachable, authenticated, evidence):
    # 本依赖没有声明具名约束，results 为空；evidence 只写在 stderr 方便排查，不含机密
    with open(RESULT, "w") as f:
        json.dump({"reachable": reachable, "authenticated": authenticated, "results": []}, f)
    print("game-db probe:", evidence, file=sys.stderr)

def scram_client_final(password, client_nonce, client_first_bare, server_first):
    attrs = dict(kv.split("=", 1) for kv in server_first.split(","))
    nonce, salt, iters = attrs["r"], base64.b64decode(attrs["s"]), int(attrs["i"])
    if not nonce.startswith(client_nonce):
        raise ValueError("server nonce mismatch")
    salted = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, iters)
    client_key = hmac.new(salted, b"Client Key", hashlib.sha256).digest()
    stored_key = hashlib.sha256(client_key).digest()
    without_proof = "c=biws,r=" + nonce
    auth_msg = ",".join([client_first_bare, server_first, without_proof])
    client_sig = hmac.new(stored_key, auth_msg.encode(), hashlib.sha256).digest()
    proof = bytes(a ^ b for a, b in zip(client_key, client_sig))
    server_key = hmac.new(salted, b"Server Key", hashlib.sha256).digest()
    server_sig = base64.b64encode(hmac.new(server_key, auth_msg.encode(), hashlib.sha256).digest()).decode()
    return without_proof + ",p=" + base64.b64encode(proof).decode(), server_sig

class PgError(Exception):
    def __init__(self, fields):
        self.code = fields.get("C", "")
        super().__init__(self.code)

def recv_exact(s, n):
    buf = b""
    while len(buf) < n:
        chunk = s.recv(n - len(buf))
        if not chunk:
            raise ConnectionError("connection closed")
        buf += chunk
    return buf

def read_msg(s):
    head = recv_exact(s, 5)
    typ, length = head[:1], struct.unpack("!I", head[1:])[0]
    return typ, recv_exact(s, length - 4)

def send(s, typ, payload):
    s.sendall(typ + struct.pack("!I", len(payload) + 4) + payload)

def parse_error(body):
    fields = {}
    for part in body.split(b"\0"):
        if part:
            fields[chr(part[0])] = part[1:].decode(errors="replace")
    return fields

def main():
    addr = os.environ.get("AIDH_DEP_GAME_DB_ADDRESS", "")
    host, _, port = addr.rpartition(":")
    db = os.environ.get("AIDH_DEP_GAME_DB_DATABASE", "")
    user = os.environ.get("AIDH_DEP_GAME_DB_USERNAME", "")
    password = os.environ.get("AIDH_DEP_GAME_DB_PASSWORD", "")
    sslmode = os.environ.get("AIDH_DEP_GAME_DB_SSLMODE", "disable")
    try:
        s = socket.create_connection((host, int(port)), timeout=10)
    except Exception as e:
        return write(False, False, "connect failed: " + type(e).__name__)
    try:
        if sslmode == "require":
            s.sendall(struct.pack("!II", 8, 80877103))
            if recv_exact(s, 1) != b"S":
                return write(True, False, "server refused TLS")
            s = ssl.create_default_context().wrap_socket(s, server_hostname=host)
        params = b"user\0" + user.encode() + b"\0database\0" + db.encode() + b"\0\0"
        body = struct.pack("!I", 196608) + params
        s.sendall(struct.pack("!I", len(body) + 4) + body)
        client_nonce = base64.b64encode(os.urandom(18)).decode()
        client_first_bare = "n=,r=" + client_nonce
        expected_sig = None
        while True:
            typ, payload = read_msg(s)
            if typ == b"E":
                raise PgError(parse_error(payload))
            if typ != b"R":
                if typ == b"Z":
                    break
                continue
            code = struct.unpack("!I", payload[:4])[0]
            if code == 0:
                continue
            if code == 3:
                send(s, b"p", password.encode() + b"\0")
            elif code == 5:
                salt = payload[4:8]
                inner = hashlib.md5((password + user).encode()).hexdigest()
                send(s, b"p", ("md5" + hashlib.md5(inner.encode() + salt).hexdigest()).encode() + b"\0")
            elif code == 10:
                if b"SCRAM-SHA-256\0" not in payload[4:]:
                    return write(True, False, "no supported SASL mechanism")
                first = ("n,," + client_first_bare).encode()
                send(s, b"p", b"SCRAM-SHA-256\0" + struct.pack("!I", len(first)) + first)
            elif code == 11:
                final, expected_sig = scram_client_final(password, client_nonce, client_first_bare, payload[4:].decode())
                send(s, b"p", final.encode())
            elif code == 12:
                if payload[4:].decode() != "v=" + expected_sig:
                    return write(True, False, "server signature mismatch")
            else:
                return write(True, False, "unsupported auth method %d" % code)
        send(s, b"Q", b"SELECT 1\0")
        while True:
            typ, payload = read_msg(s)
            if typ == b"E":
                raise PgError(parse_error(payload))
            if typ == b"Z":
                break
        send(s, b"X", b"")
        write(True, True, "connected, authenticated, SELECT 1 ok")
    except PgError as e:
        auth_failed = e.code in ("28P01", "28000")
        write(True, not auth_failed, "server error code " + e.code)
    except Exception as e:
        write(True, False, "protocol failure: " + type(e).__name__)
    finally:
        try:
            s.close()
        except Exception:
            pass

main()
PY
status=$?
if [ $status -ne 0 ] && [ ! -s "$AIDH_PROBE_RESULT" ]; then
  printf '{"reachable":false,"authenticated":false,"results":[]}\n' > "$AIDH_PROBE_RESULT"
fi
exit 0

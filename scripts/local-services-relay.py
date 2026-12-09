"""Trusted Development-only Clerk bridge; no credential retrieval or signing."""
import argparse,hashlib,json,re,threading,time,urllib.request,urllib.error
from pathlib import Path
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer

class Store:
    def __init__(self,fingerprint,upstream):
        self.clerk_jwks=fingerprint
        self.clerk_upstream=upstream
        self.verified_keys={}
        self.lock=threading.RLock()
    def clerk(self, path, key):
        """Exact paths only: never expose OAuth tokens or arbitrary user metadata."""

        class NoRedirect(urllib.request.HTTPRedirectHandler):
            def redirect_request(self, *_args):
                raise ValueError("Redirect rejected")

        def get(target):
            request = urllib.request.Request(
                self.clerk_upstream + target,
                headers={
                    "Authorization": "Bearer " + key,
                    "Clerk-API-Version": "2026-08-20",
                    "User-Agent": "waxon-local-vault/1.0",
                },
            )
            with urllib.request.build_opener(
                urllib.request.ProxyHandler({}), NoRedirect()
            ).open(request, timeout=15) as response:
                body = response.read(1024 * 1024 + 1)
                if len(body) > 1024 * 1024:
                    raise ValueError("Oversized Clerk response")
                return json.loads(body)

        digest = hashlib.sha256(key.encode()).hexdigest()
        data = None
        if path == "/v1/jwks" or self.verified_keys.get(digest, 0) <= time.monotonic():
            data = get("/v1/jwks")
            if not any(
                k.get("kty") == "RSA"
                and hashlib.sha256((k["n"] + ":" + k["e"]).encode()).hexdigest()
                == self.clerk_jwks
                for k in data["keys"]
            ):
                raise PermissionError()
            self.verified_keys = {
                k: v for k, v in self.verified_keys.items() if v > time.monotonic()
            }
            if len(self.verified_keys) >= 128:
                raise ValueError("Too many credential verifications")
            self.verified_keys[digest] = time.monotonic() + 60
        if path == "/v1/jwks":
            return {
                "keys": [
                    {
                        k: v
                        for k, v in item.items()
                        if k in {"kid", "kty", "alg", "use", "n", "e"}
                    }
                    for item in data["keys"]
                ]
            }
        data = get(path)
        if path.startswith("/v1/users/"):
            fields = {
                "id",
                "object",
                "first_name",
                "last_name",
                "username",
                "primary_email_address_id",
            }
            safe = {k: v for k, v in data.items() if k in fields}
            safe["email_addresses"] = [
                {
                    k: v
                    for k, v in address.items()
                    if k in {"id", "object", "email_address"}
                }
                | {"linked_to": []}
                for address in data.get("email_addresses", [])
            ]
            return safe
        return {"directives": data["directives"]}

class Server(ThreadingHTTPServer):
    daemon_threads=True
    def __init__(self,p,fingerprint,upstream='https://api.clerk.com'):
        store=Store(fingerprint,upstream)
        class Handler(BaseHTTPRequestHandler):
            def log_message(self,*_args):pass
            def reply(self,status,value):
                data=json.dumps(value).encode();self.send_response(status)
                self.send_header('Content-Type','application/json');self.send_header('Content-Length',str(len(data)));self.send_header('Cache-Control','no-store');self.end_headers();self.wfile.write(data)
            def do_GET(self):
                try:
                    valid=self.path=='/v1/jwks' or re.fullmatch(r'/v1/users/user_[A-Za-z0-9]+',self.path) or re.fullmatch(r'/v1/clients/handshake_payload[?]nonce=[A-Za-z0-9_.-]{1,2048}',self.path)
                    keys=self.headers.get_all('Waxon-Clerk-Key',[])
                    if self.headers.get('Host')!=f"localhost:{self.server.server_port}" or not valid or self.headers.get('Origin') or self.headers.get('Cookie') or len(keys)!=1 or not re.fullmatch(r'sk_test_[A-Za-z0-9_-]{20,256}',keys[0]):raise PermissionError()
                    with store.lock:value=store.clerk(self.path,keys[0])
                    self.reply(200,value)
                except urllib.error.HTTPError as error:self.reply(502,{'errors':[{'code':'relay_upstream','message':'Clerk upstream failed; details withheld','meta':{'status':error.code}}]})
                except PermissionError:self.reply(403,{'errors':[{'code':'relay_denied','message':'Clerk request denied'}]})
                except Exception:self.reply(502,{'errors':[{'code':'relay_internal','message':'Clerk bridge failed; details withheld'}]})
            def do_POST(self):self.reply(403,{'errors':[{'code':'relay_denied','message':'Clerk request denied'}]})
        super().__init__(('127.0.0.1',p['listen_port']),Handler)
    def get_request(self):
        request,address=super().get_request();request.settimeout(20);return request,address
    def handle_error(self,*_args):pass

def main():
    parser=argparse.ArgumentParser(allow_abbrev=False);parser.add_argument('--profile',type=Path,required=True);parser.add_argument('--clerk-jwks-sha256',required=True);args=parser.parse_args()
    s=args.profile.lstat()
    if not args.profile.is_file() or args.profile.is_symlink() or s.st_mode&0o077:raise ValueError()
    p=json.loads(args.profile.read_text())
    if set(p)!={'version','listen_port'} or type(p['version'])is not int or p['version']!=1 or type(p['listen_port'])is not int or not 1024<=p['listen_port']<=65535 or not re.fullmatch('[a-f0-9]{64}',args.clerk_jwks_sha256):raise ValueError()
    server=Server(p,args.clerk_jwks_sha256);print(json.dumps({'ready':True,'host':'127.0.0.1','port':p['listen_port']}),flush=True);server.serve_forever()
if __name__=='__main__':
    try:main()
    except Exception:print('{"ok":false,"reason":"Clerk bridge failed; details withheld"}');raise SystemExit(1) from None

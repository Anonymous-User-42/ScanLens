"""Serve built PWA only. OCR executes in the client browser, not in Python."""
import argparse
import ssl
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

class Handler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cross-Origin-Opener-Policy', 'same-origin')
        self.send_header('Cross-Origin-Embedder-Policy', 'require-corp')
        self.send_header('Cache-Control', 'no-cache')
        super().end_headers()

if __name__ == '__main__':
    p = argparse.ArgumentParser()
    p.add_argument('--host', default='127.0.0.1')
    p.add_argument('--port', type=int, default=8000)
    p.add_argument('--cert'); 
    p.add_argument('--key')
    a = p.parse_args()
    root = Path(__file__).resolve().parent / 'dist'
    if not (root / 'index.html').exists() : p.error('Run npm install and npm run build first.')
    if bool(a.cert) != bool(a.key) : p.error('Use both --cert and --key.')
    server = ThreadingHTTPServer((a.host, a.port), partial(Handler, directory=str(root)))

    if a.cert:
        ctx=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER); 
        ctx.load_cert_chain(a.cert,a.key)
        server.socket=ctx.wrap_socket(server.socket, server_side=True)

    print(f"ScanLens: {'https' if a.cert else 'http'}://{a.host}:{a.port}",flush=True)
    try: server.serve_forever()
    except KeyboardInterrupt: pass
    finally: server.server_close()

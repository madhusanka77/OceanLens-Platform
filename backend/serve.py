"""Start OceanLens on a free loopback port without stopping existing services."""
import os
import socket
import webbrowser

import uvicorn

from .main import app, marine_data

HOST = "127.0.0.1"


def reserve():
    for port in (*range(8003, 8013), 0):
        sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        try:
            if os.name == "nt":
                sock.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
            else:
                sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            sock.bind((HOST, port))
            return sock
        except OSError:
            sock.close()
            if not port:
                raise
            print(f"Port {port} unavailable. Trying another local port.", flush=True)


class DashboardServer(uvicorn.Server):
    def __init__(self, port, sample):
        super().__init__(uvicorn.Config(app, host=HOST, port=port, workers=1))
        self.url = f"http://{HOST}:{port}/" + ("#sample" if sample else "")

    async def startup(self, sockets=None):
        await super().startup(sockets=sockets)
        if not self.started:
            return
        print(f"OceanLens {app.version} ready. Open {self.url}", flush=True)
        print("Use this address in your browser. Ctrl+C stops this server.", flush=True)
        if os.name == "nt" and os.getenv("OCEANLENS_NO_BROWSER") != "1":
            try:
                webbrowser.open_new_tab(self.url)
            except (OSError, webbrowser.Error):
                print("Open the address above manually.")


def serve(sample=False):
    if not any(getattr(r,"path",None) == "/api/marine" for r in app.routes):
        raise RuntimeError("Phase 10 backend is missing. Reapply the fix in your OceanLens folder.")
    marine_data()
    with reserve() as sock:
        DashboardServer(sock.getsockname()[1], sample).run(sockets=[sock])


if __name__ == "__main__":
    serve(sample=True)

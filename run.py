"""Start the Trendyol Scraper API.

    python run.py            # http://localhost:8000
    PORT=9000 python run.py  # another port

For non-loopback deployments, configure API_KEY before starting the server.
"""
import ipaddress
import os

import bottle
from cheroot import wsgi

import config
import routes  # noqa: F401  (mounts the routes on bottle's default app)


def _is_loopback_host(host: str) -> bool:
    if host.lower() == "localhost":
        return True
    try:
        return ipaddress.ip_address(host).is_loopback
    except ValueError:
        return False


def main():
    app = bottle.default_app()
    host = os.environ.get("HOST", "127.0.0.1")
    if not _is_loopback_host(host) and not config.API_KEY:
        raise SystemExit(
            "Refusing to expose the scraper API without authentication. "
            "Set API_KEY or bind HOST to 127.0.0.1/localhost."
        )
    print(f"Trendyol Scraper listening on http://{host}:{config.PORT}/")
    print(f"Rate limit: {config.RATE_LIMIT_REQUESTS} requests per "
          f"{config.RATE_LIMIT_WINDOW_SECONDS}s per client IP")
    server = wsgi.Server((host, config.PORT), app, server_name="trendyol-scraper", numthreads=16)
    try:
        server.start()
    except KeyboardInterrupt:
        server.stop()


if __name__ == "__main__":
    main()

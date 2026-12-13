"""Start the Trendyol Scraper API.

    python run.py            # http://localhost:8000
    PORT=9000 python run.py  # another port

Then:  curl "http://localhost:8000/products/details?product=905790695"
"""
import os

import bottle
from cheroot import wsgi

import config
import routes  # noqa: F401  (mounts the routes on bottle's default app)


def main():
    app = bottle.default_app()
    # Bind to localhost unless HOST says otherwise (the Docker image sets HOST=0.0.0.0
    # and publishes the port on 127.0.0.1 only). The API has no auth and no rate limit.
    host = os.environ.get("HOST", "127.0.0.1")
    print(f"Trendyol Scraper listening on http://{host}:{config.PORT}/")
    print(f"Try:  curl \"http://localhost:{config.PORT}/products/details?product=905790695\"")
    server = wsgi.Server((host, config.PORT), app, server_name="trendyol-scraper", numthreads=16)
    try:
        server.start()
    except KeyboardInterrupt:
        server.stop()


if __name__ == "__main__":
    main()

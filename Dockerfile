FROM python:3.12-slim

ENV PYTHONUNBUFFERED=1

COPY requirements.txt .

RUN python -m pip install --no-cache-dir -r requirements.txt \
    && useradd --create-home --uid 10001 app

WORKDIR /app
COPY . /app

# The container listens on all interfaces; docker-compose publishes the port on
# 127.0.0.1 only. The API has no authentication, so do not publish it publicly.
ENV HOST=0.0.0.0
EXPOSE 8000

USER app
# No browser needed — the scraper talks to Trendyol's pages and JSON APIs over plain HTTP.
CMD ["python", "run.py"]

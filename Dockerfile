FROM python:3.11-slim

ENV PYTHONUNBUFFERED=1

COPY requirements.txt .
RUN python -m pip install --no-cache-dir -r requirements.txt \
    && useradd --create-home --uid 10001 app

WORKDIR /app
COPY . /app

# The container listens on all interfaces. API_KEY must be supplied at runtime;
# publish the port on loopback unless remote access is explicitly required.
ENV HOST=0.0.0.0
EXPOSE 8000

USER app
CMD ["python", "run.py"]

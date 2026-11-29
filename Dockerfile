FROM python:3.13-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt cryptg==0.6.1
COPY main.py .
USER 10001
ENTRYPOINT ["python", "-u", "main.py"]

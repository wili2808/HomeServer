FROM python:3.12-alpine
WORKDIR /app
COPY dns-server.py .
EXPOSE 53/udp
CMD ["python", "-u", "dns-server.py"]

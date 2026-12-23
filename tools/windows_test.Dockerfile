# Wine with a screen, and Python for Windows, to run windows_test.py on Linux.
FROM ubuntu:26.04
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends wine wine64 xvfb openbox ca-certificates curl python3 \
  && curl -fsSL https://www.python.org/ftp/python/3.13.1/python-3.13.1-embed-amd64.zip -o /tmp/p.zip \
  && echo "7b7923ff0183a8b8fca90f6047184b419b108cb437f75fc1c002f9d2f8bcec16  /tmp/p.zip" | sha256sum -c && mkdir /opt/py && python3 -m zipfile -e /tmp/p.zip /opt/py && rm /tmp/p.zip && rm -rf /var/lib/apt/lists/*
ENV WINEDEBUG=-all WINEPREFIX=/tmp/wine HOME=/tmp

# The score player with its PDF converter. Audiveris is published for x86-64 only.
FROM --platform=linux/amd64 ubuntu:24.04
ARG AUDIVERIS=5.11.0
ARG AUDIVERIS_SHA=f20113aaa33b3149ec8d6a09b2a7963360e65fafd92d69389987a85bbc3ec7a3
ARG TESSDATA_SHA=daa0c97d651c19fba3b25e81317cd697e9908c8208090c94c3905381c23fc047
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl python3 fontconfig fonts-dejavu-core \
      libasound2t64 libbsd0 libmd0 libx11-6 libxau6 libxcb1 libxdmcp6 libxext6 libxi6 libxrender1 libxtst6 zlib1g libgtk-3-0t64 \
 && curl -fsSL -o /tmp/a.deb "https://github.com/Audiveris/audiveris/releases/download/${AUDIVERIS}/Audiveris-${AUDIVERIS}-ubuntu24.04-x86_64.deb" \
 && echo "${AUDIVERIS_SHA}  /tmp/a.deb" | sha256sum -c \
 && dpkg-deb -x /tmp/a.deb / \
 && mkdir -p /opt/tessdata \
 && curl -fsSL -o /opt/tessdata/eng.traineddata https://raw.githubusercontent.com/tesseract-ocr/tessdata/4.1.0/eng.traineddata \
 && echo "${TESSDATA_SHA}  /opt/tessdata/eng.traineddata" | sha256sum -c \
 && rm -rf /tmp/a.deb /var/lib/apt/lists/* && useradd -m player
ENV HOST=0.0.0.0 PORT=8000 TESSDATA_PREFIX=/opt/tessdata PYTHONUNBUFFERED=1
WORKDIR /app
COPY index.html style.css ./
COPY js js
COPY lib lib
COPY sounds sounds
COPY server server
COPY omr/jars/pages.jar omr/jars/pages.jar
USER player
EXPOSE 8000
CMD ["python3", "server/server.py"]

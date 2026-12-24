# The hub alone: one static program and one page, nothing else in it. Built from the root of the project:
#   docker build -f hub-cloud/own/Dockerfile -t heme-hub .
FROM scratch
COPY out/heme-hub /heme-hub
COPY out/heme.html /heme.html
USER 65534:65534
EXPOSE 7777
ENTRYPOINT ["/heme-hub", "--lan", "--behind-proxy", "--page", "/heme.html"]

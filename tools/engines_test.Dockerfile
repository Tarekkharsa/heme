# Firefox and WebKit, Safari's engine, without a window, for tools/engines_test.mjs: Playwright's own builds of
# the three engines and its driver, kept apart from the computer and from the repository.
FROM mcr.microsoft.com/playwright:v1.65.2-noble
RUN mkdir /opt/engines && cd /opt/engines && npm init -y >/dev/null && npm install --no-audit --no-fund playwright-core@1.65.2 >/dev/null

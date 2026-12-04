# Local stdio MCP server for Animate4Me. Pass your key at run time:
#   docker build -t animate4me-mcp .
#   docker run -i --rm -e A4M_API_KEY=a4m_your_key_here animate4me-mcp
FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY bin ./bin
COPY LICENSE README.md ./
USER node
ENTRYPOINT ["node", "/app/bin/animate4me-mcp.js"]

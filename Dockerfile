# syntax=docker/dockerfile:1
FROM node:24-alpine AS frontend
WORKDIR /build/web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

FROM golang:1.27-alpine AS backend
WORKDIR /build/backend
COPY backend/go.mod backend/go.sum ./
RUN go mod download
COPY backend/ ./
RUN CGO_ENABLED=0 go build -buildvcs=false -trimpath -ldflags="-s -w" -o /out/state-machine ./cmd/server

FROM scratch AS runtime
WORKDIR /app
ENV PORT=8080 FRONTEND_DIR=/app/public
COPY --from=backend /out/state-machine /app/state-machine
COPY --from=frontend /build/web/dist /app/public
USER 65532:65532
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 CMD ["/app/state-machine", "healthcheck"]
ENTRYPOINT ["/app/state-machine"]

FROM node:24-alpine AS frontend
WORKDIR /web
COPY web/package.json web/package-lock.json ./
RUN npm ci --no-audit --no-fund --replace-registry-host=always
COPY web/ ./
RUN npm run build

FROM node:24-alpine AS frontend2
WORKDIR /web2
COPY web2/package.json web2/package-lock.json ./
RUN npm ci --no-audit --no-fund --replace-registry-host=always
COPY web2/ ./
RUN npm run build

FROM golang:1.27-alpine AS backend
WORKDIR /backend
COPY backend/ ./
RUN CGO_ENABLED=0 go build -trimpath -o /server .

FROM alpine:3
WORKDIR /app/backend
COPY --from=backend /server ./server
COPY --from=frontend /web/dist /app/web/dist
COPY --from=frontend2 /web2/dist /app/web2/dist
USER nobody
EXPOSE 8080
ENTRYPOINT ["./server"]

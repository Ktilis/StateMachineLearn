.PHONY: install dev build docker-build

install:
	cd backend && go mod download
	cd web && npm ci

dev:
	./scripts/dev.sh

build:
	cd web && npm run build
	cd backend && CGO_ENABLED=0 go build -buildvcs=false -trimpath -o ../bin/state-machine ./cmd/server

docker-build:
	docker build -t state-machine:local .

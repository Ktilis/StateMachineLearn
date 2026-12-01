.PHONY: install dev test build docker-build

install:
	cd backend && go mod download
	cd web && npm ci

dev:
	./scripts/dev.sh

test:
	cd backend && go test -race ./...
	cd backend && go vet ./...
	cd web && npm run test
	cd web && npm run build
	node scripts/check-fsd.mjs

build:
	cd web && npm run build
	cd backend && CGO_ENABLED=0 go build -buildvcs=false -trimpath -o ../bin/state-machine ./cmd/server

docker-build:
	docker build -t state-machine:local .

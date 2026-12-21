BIN := remind
PLATFORMS := darwin/amd64 darwin/arm64 linux/amd64 linux/arm64 windows/amd64

.PHONY: build dist test clean

build:
	go build -o bin/$(BIN)-$$(go env GOOS)-$$(go env GOARCH) ./cmd/remind

# Release builds for all platforms, plus checksums.txt
dist:
	@rm -rf dist && mkdir -p dist
	@for p in $(PLATFORMS); do \
		os=$${p%/*}; arch=$${p#*/}; ext=""; [ $$os = windows ] && ext=".exe"; \
		echo "building $$os/$$arch"; \
		CGO_ENABLED=0 GOOS=$$os GOARCH=$$arch go build -trimpath -ldflags="-s -w" \
			-o dist/$(BIN)-$$os-$$arch$$ext ./cmd/remind || exit 1; \
	done
	cd dist && sha256sum $(BIN)-* > checksums.txt

test:
	go test ./...

clean:
	rm -rf bin/$(BIN)-* dist .cache

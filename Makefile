BIN := remind
PLATFORMS := darwin/amd64 darwin/arm64 linux/amd64 linux/arm64 windows/amd64

.PHONY: build dist test clean

build:
	go build -o bin/$(BIN)-$$(go env GOOS)-$$(go env GOARCH) ./cmd/remind

dist:
	@for p in $(PLATFORMS); do \
		os=$${p%/*}; arch=$${p#*/}; ext=""; [ $$os = windows ] && ext=".exe"; \
		echo "building $$os/$$arch"; \
		CGO_ENABLED=0 GOOS=$$os GOARCH=$$arch go build -trimpath -ldflags="-s -w" \
			-o bin/$(BIN)-$$os-$$arch$$ext ./cmd/remind || exit 1; \
	done

test:
	go test ./...

clean:
	rm -f bin/$(BIN)-*

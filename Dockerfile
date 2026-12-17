FROM golang:1.26-alpine3.23 AS build
RUN apk add --no-cache gcc musl-dev
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY cmd ./cmd
COPY internal ./internal
COPY web ./web
COPY migrations ./migrations
ARG VERSION=dev
RUN CGO_ENABLED=1 go build -trimpath -ldflags="-s -w -X github.com/ranitzky/subora/internal/app.Version=${VERSION}" -o /subora ./cmd/subora

FROM alpine:3.23
RUN apk add --no-cache ca-certificates su-exec && mkdir /data
COPY --from=build /subora /app/subora
COPY --chmod=0755 docker/entrypoint.sh /app/entrypoint.sh
ENV SUBORA_ADDR=:7676 SUBORA_DATA=/data
EXPOSE 7676
VOLUME ["/data"]
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 CMD wget -q -O /dev/null http://127.0.0.1:7676/healthz || exit 1
ENTRYPOINT ["/app/entrypoint.sh"]

FROM golang:1.24.8-alpine AS build
ENV CGO_ENABLED=0
WORKDIR /src
COPY docker/minio/go.mod docker/minio/go.sum ./
RUN go mod download
RUN go build -mod=readonly -trimpath -o /go/bin/minio github.com/minio/minio

FROM alpine:3.22
RUN apk add --no-cache ca-certificates \
    && addgroup -S minio \
    && adduser -S -G minio -h /home/minio minio \
    && mkdir -p /data \
    && chown minio:minio /data /home/minio
COPY --from=build /go/bin/minio /usr/local/bin/minio
USER minio
EXPOSE 9000 9001
ENTRYPOINT ["minio"]

# The local OpenBao (docker-compose.yml): one node, its data in the
# openbao-data volume. Not for production (no TLS, unsealed by start.sh).
storage "file" {
  path = "/openbao/file/data"
}

listener "tcp" {
  address     = "0.0.0.0:8200"
  tls_disable = true
}

api_addr = "http://127.0.0.1:8200"
ui       = true

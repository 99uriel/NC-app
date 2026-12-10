#!/usr/bin/env bash
# Autoridad de certificación local de NC y certificado HTTPS de la PC (ROCKET).
# Solo usa openssl (viene con Git para Windows: ejecutar en Git Bash). Gratis, sin servicios.
#
#   nc-certificados.sh autoridad <carpeta>              crea la autoridad (una sola vez)
#   nc-certificados.sh servidor  <carpeta> <ip-o-nombre> firma el certificado de ROCKET (y renueva)
#
# <carpeta> debe estar FUERA de cualquier repositorio Git: ahí quedan las claves privadas.
# Archivos en <carpeta>:
#   nc-ca-clave.pem        clave privada de la autoridad. SECRETA. Guárdala en USB/respaldo.
#   nc-ca.pem              certificado público de la autoridad. Es el único que va en la APK.
#   servidor-clave.pem     clave privada de ROCKET. SECRETA. Se queda en la PC.
#   servidor.pem           certificado de ROCKET para --nc-cert.
set -euo pipefail

# Git Bash convierte los argumentos que empiezan con "/" en rutas de Windows y rompía el
# nombre del certificado ("/O=Nancy Couture/..."). Esto lo evita solo para ese dato; las
# rutas de archivos se siguen convirtiendo. En Linux y Mac no tiene efecto.
export MSYS2_ARG_CONV_EXCL="/O="

CA_DAYS=3650      # autoridad: 10 años
SERVER_DAYS=365   # servidor: 1 año; renovar antes de que venza

fail() { echo "Error: $*" >&2; exit 1; }

outside_git() {
  local probe=$1
  # La carpeta puede no existir todavía: se revisa la primera que sí exista hacia arriba.
  while [ ! -d "$probe" ]; do probe=$(dirname "$probe"); done
  if git -C "$probe" rev-parse --is-inside-work-tree >/dev/null 2>&1; then
    fail "La carpeta $1 está dentro de un repositorio Git. Usa una carpeta fuera del repo (las claves no deben llegar a GitHub)."
  fi
}

authority() {
  local dir=$1
  outside_git "$dir"
  mkdir -p "$dir"
  [ -e "$dir/nc-ca-clave.pem" ] && fail "Ya existe una autoridad en $dir. No la reemplaces: la APK confía en ella."
  openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -out "$dir/nc-ca-clave.pem"
  chmod 600 "$dir/nc-ca-clave.pem"
  openssl req -x509 -new -key "$dir/nc-ca-clave.pem" -sha256 -days "$CA_DAYS" \
    -subj "/O=Nancy Couture/CN=NC Office 8-Bit autoridad local" \
    -addext "basicConstraints=critical,CA:TRUE,pathlen:0" \
    -addext "keyUsage=critical,keyCertSign,cRLSign" \
    -addext "subjectKeyIdentifier=hash" \
    -out "$dir/nc-ca.pem"
  echo "Autoridad creada. Público (va en la APK): $dir/nc-ca.pem"
  echo "SECRETO (respáldalo fuera de la PC): $dir/nc-ca-clave.pem"
}

server() {
  local dir=$1 host=$2 san
  outside_git "$dir"
  [ -e "$dir/nc-ca-clave.pem" ] || fail "No hay autoridad en $dir. Primero: $0 autoridad $dir"
  if [[ $host =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]]; then san="IP:$host"; else san="DNS:$host"; fi
  local tmp
  tmp=$(mktemp -d)
  trap 'rm -rf "$tmp"' RETURN
  openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -out "$tmp/clave.pem"
  openssl req -new -key "$tmp/clave.pem" -subj "/O=Nancy Couture/CN=$host" -out "$tmp/solicitud.csr"
  cat > "$tmp/ext.cnf" <<EOF
basicConstraints=critical,CA:FALSE
keyUsage=critical,digitalSignature
extendedKeyUsage=serverAuth
subjectAltName=$san
authorityKeyIdentifier=keyid
EOF
  openssl x509 -req -in "$tmp/solicitud.csr" -CA "$dir/nc-ca.pem" -CAkey "$dir/nc-ca-clave.pem" \
    -CAcreateserial -CAserial "$dir/nc-ca.srl" -sha256 -days "$SERVER_DAYS" -extfile "$tmp/ext.cnf" \
    -out "$tmp/servidor.pem"
  # Se revisa antes de reemplazar el certificado vigente.
  openssl verify -CAfile "$dir/nc-ca.pem" -purpose sslserver "$tmp/servidor.pem" >/dev/null
  install -m 600 "$tmp/clave.pem" "$dir/servidor-clave.pem"
  install -m 644 "$tmp/servidor.pem" "$dir/servidor.pem"
  echo "Certificado de ROCKET para $host listo, vence en $SERVER_DAYS días:"
  echo "  --nc-cert $dir/servidor.pem --nc-clave $dir/servidor-clave.pem"
}

case "${1:-}" in
  autoridad) [ $# -eq 2 ] || fail "Uso: $0 autoridad <carpeta>"; authority "$2" ;;
  servidor) [ $# -eq 3 ] || fail "Uso: $0 servidor <carpeta> <ip-o-nombre>"; server "$2" "$3" ;;
  *) fail "Uso: $0 autoridad <carpeta> | servidor <carpeta> <ip-o-nombre>" ;;
esac

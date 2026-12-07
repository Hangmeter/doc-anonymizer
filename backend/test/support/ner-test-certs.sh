#!/usr/bin/env sh
# Одноразовые ключи только для локальных тестов и CI.
set -eu
umask 077
cd "${1:?expected existing scratch directory}"
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=TestServerCA \
  -keyout server-ca.key -out server-ca.pem
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=TestUsersCA \
  -keyout users-ca.key -out users-ca.pem
openssl req -newkey rsa:2048 -nodes -subj /CN=localhost -keyout server.key -out server.csr
printf '%s\n' 'subjectAltName=DNS:localhost,IP:127.0.0.1' 'extendedKeyUsage=serverAuth' > server.ext
openssl x509 -req -in server.csr -CA server-ca.pem -CAkey server-ca.key -CAcreateserial \
  -days 1 -extfile server.ext -out server.pem
openssl req -newkey rsa:2048 -nodes -subj /CN=SyntheticReviewer -keyout client.key -out client.csr
printf '%s\n' 'extendedKeyUsage=clientAuth' > client.ext
openssl x509 -req -in client.csr -CA users-ca.pem -CAkey users-ca.key -CAcreateserial \
  -days 1 -extfile client.ext -out client.pem

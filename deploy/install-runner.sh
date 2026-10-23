#!/usr/bin/env bash
set -euo pipefail

REPO_URL="https://github.com/cark666/anotaBot-ai"
RUNNER_DIR="${RUNNER_DIR:-/opt/actions-runner}"
RUNNER_USER="${RUNNER_USER:-${SUDO_USER:-$(id -un)}}"
TOKEN="${RUNNER_TOKEN:-${1:-}}"

if [ -z "$TOKEN" ]; then
  echo "Uso: sudo RUNNER_TOKEN=<token> bash deploy/install-runner.sh" >&2
  exit 1
fi

if [ "$(id -u)" -ne 0 ]; then
  echo "Ejecuta el script con sudo." >&2
  exit 1
fi

apt-get update
apt-get install -y curl tar
usermod -aG docker "$RUNNER_USER" || true

mkdir -p "$RUNNER_DIR"
chown "$RUNNER_USER":"$RUNNER_USER" "$RUNNER_DIR"

cd "$RUNNER_DIR"

case "$(uname -m)" in
  x86_64) RUNNER_ARCH="x64" ;;
  aarch64|arm64) RUNNER_ARCH="arm64" ;;
  *)
    echo "Arquitectura no soportada: $(uname -m)" >&2
    exit 1
    ;;
esac

if [ -f .runner ]; then
  echo "El runner ya está configurado en $RUNNER_DIR; se reinicia el servicio."
  ./svc.sh start || true
  ./svc.sh status || true
  exit 0
fi

VERSION="$(curl -fsSL https://api.github.com/repos/actions/runner/releases/latest \
  | sed -n 's/.*"tag_name": "v\([^"]*\)".*/\1/p')"

if [ -z "$VERSION" ]; then
  echo "No se pudo obtener la última versión del runner." >&2
  exit 1
fi

echo "Instalando GitHub Actions runner v${VERSION} (${RUNNER_ARCH})..."
curl -fsSL -o runner.tar.gz \
  "https://github.com/actions/runner/releases/download/v${VERSION}/actions-runner-linux-${RUNNER_ARCH}-${VERSION}.tar.gz"
tar xzf runner.tar.gz
rm -f runner.tar.gz

./bin/installdependencies.sh

chown -R "$RUNNER_USER":"$RUNNER_USER" "$RUNNER_DIR"

sudo -u "$RUNNER_USER" ./config.sh \
  --url "$REPO_URL" \
  --token "$TOKEN" \
  --name "anotabot-$(hostname)" \
  --labels "self-hosted,linux,${RUNNER_ARCH},anotabot" \
  --unattended \
  --replace

./svc.sh install "$RUNNER_USER"
./svc.sh start
./svc.sh status

#!/usr/bin/env bash
set -euo pipefail

# ---------------------------------------------------------------------------
# build-deb.sh — Build a Debian 12 (Bookworm) amd64 .deb for miniflux-mod
# Requires: go, dpkg-deb  (macOS: brew install dpkg)
# ---------------------------------------------------------------------------

APP=miniflux-mod
ARCH=amd64

# Derive version from the nearest git tag; fall back to 0.0.0
VERSION=$(git describe --tags --abbrev=0 2>/dev/null | sed 's/^v//' || true)
VERSION=${VERSION:-0.0.0}

PKGNAME="${APP}_${VERSION}_${ARCH}"
DIST="$(pwd)/dist"
STAGING="${DIST}/${PKGNAME}"

echo "Building ${PKGNAME}.deb ..."

# ---------------------------------------------------------------------------
# 1. Cross-compile for linux/amd64
# ---------------------------------------------------------------------------
echo "  Compiling linux/amd64 binary ..."
mkdir -p "${DIST}"
GOOS=linux GOARCH=amd64 CGO_ENABLED=0 \
  go build -trimpath -ldflags="-s -w" \
  -o "${DIST}/${APP}" .

# ---------------------------------------------------------------------------
# 2. Staging tree
# ---------------------------------------------------------------------------
rm -rf "${STAGING}"
mkdir -p \
  "${STAGING}/DEBIAN" \
  "${STAGING}/usr/bin" \
  "${STAGING}/lib/systemd/system" \
  "${STAGING}/etc/${APP}"

install -m 0755 "${DIST}/${APP}" "${STAGING}/usr/bin/${APP}"
install -m 0640 config.example.yaml "${STAGING}/etc/${APP}/config.example.yaml"

# ---------------------------------------------------------------------------
# 3. DEBIAN/control
# ---------------------------------------------------------------------------
cat > "${STAGING}/DEBIAN/control" <<EOF
Package: ${APP}
Version: ${VERSION}
Section: net
Priority: optional
Architecture: ${ARCH}
Maintainer: wugq <wugq@users.noreply.github.com>
Description: Miniflux AI filter reverse proxy
 A reverse proxy for Miniflux that filters RSS entries using the OpenAI API
 based on configured interest topics.
EOF

# ---------------------------------------------------------------------------
# 4. Systemd unit file
# ---------------------------------------------------------------------------
cat > "${STAGING}/lib/systemd/system/${APP}.service" <<EOF
[Unit]
Description=Miniflux AI filter reverse proxy
After=network.target

[Service]
Type=simple
User=${APP}
Group=${APP}
WorkingDirectory=/etc/${APP}
ExecStart=/usr/bin/${APP}
Restart=on-failure
RestartSec=5s
NoNewPrivileges=yes
PrivateTmp=yes
ProtectSystem=strict
ProtectHome=yes
ReadWritePaths=/etc/${APP}

[Install]
WantedBy=multi-user.target
EOF

# ---------------------------------------------------------------------------
# 5. DEBIAN/postinst
# ---------------------------------------------------------------------------
cat > "${STAGING}/DEBIAN/postinst" <<'EOF'
#!/bin/sh
set -e

APP=miniflux-mod

# Create system user if absent
if ! id -u "${APP}" >/dev/null 2>&1; then
    adduser --system --group --no-create-home \
            --home /etc/${APP} \
            --shell /usr/sbin/nologin \
            --gecos "miniflux-mod service account" \
            "${APP}"
fi

# Ensure config directory exists with correct ownership
install -d -o "${APP}" -g "${APP}" -m 0750 /etc/${APP}

# Fix ownership of example config
chown "${APP}:${APP}" /etc/${APP}/config.example.yaml
chmod 0640 /etc/${APP}/config.example.yaml

# Fix ownership of config.yaml if it already exists (e.g. on upgrade)
if [ -f /etc/${APP}/config.yaml ]; then
    chown "${APP}:${APP}" /etc/${APP}/config.yaml
    chmod 0640 /etc/${APP}/config.yaml
fi

# Reload systemd so it picks up the new unit
if command -v systemctl >/dev/null 2>&1; then
    systemctl daemon-reload
fi

echo ""
echo "------------------------------------------------------------"
echo " miniflux-mod installed."
echo ""
echo " Before starting the service, create your config:"
echo "   sudo cp /etc/miniflux-mod/config.example.yaml /etc/miniflux-mod/config.yaml"
echo "   sudo nano /etc/miniflux-mod/config.yaml"
echo ""
echo " Then enable and start:"
echo "   sudo systemctl enable --now miniflux-mod"
echo "------------------------------------------------------------"
echo ""

exit 0
EOF
chmod 0755 "${STAGING}/DEBIAN/postinst"

# ---------------------------------------------------------------------------
# 6. DEBIAN/prerm
# ---------------------------------------------------------------------------
cat > "${STAGING}/DEBIAN/prerm" <<'EOF'
#!/bin/sh
set -e

APP=miniflux-mod

if command -v systemctl >/dev/null 2>&1; then
    systemctl is-active --quiet "${APP}" && systemctl stop "${APP}" || true
    systemctl is-enabled --quiet "${APP}" 2>/dev/null && systemctl disable "${APP}" || true
fi

exit 0
EOF
chmod 0755 "${STAGING}/DEBIAN/prerm"

# ---------------------------------------------------------------------------
# 7. Build the .deb
# ---------------------------------------------------------------------------
echo "  Assembling .deb ..."
dpkg-deb --build --root-owner-group "${STAGING}" "${DIST}/${PKGNAME}.deb"

# Clean up staging tree and bare binary; keep only the .deb
rm -rf "${STAGING}" "${DIST}/${APP}"

echo ""
echo "Done: ${DIST}/${PKGNAME}.deb"

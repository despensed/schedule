#!/bin/sh
# Сборка: склеивает стили и минифицирует CSS и JS. Запускать после любой правки в styles/ или js/.
set -e
cd "$(dirname "$0")"
sh build-css.sh
ESBUILD="${ESBUILD:-npx --yes esbuild@0.28.2}"
$ESBUILD styles/bundle.css --minify --outfile=styles/bundle.min.css
$ESBUILD js/main.js --bundle --minify --format=esm --charset=utf8 --outfile=js/app.min.js

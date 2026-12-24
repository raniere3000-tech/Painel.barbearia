#!/bin/sh
# Monta a pasta docs/ (publicada pelo GitHub Pages: branch main, pasta /docs).
# Raiz = site da TH Artes com agendamento. /demo = demonstração sem banco (PGlite).
set -e
cd "$(dirname "$0")"
(cd th-artes && node build.mjs)
find docs -mindepth 1 -maxdepth 1 ! -name demo -exec rm -rf {} +
cp -r th-artes/. docs/
rm -f docs/template.html docs/build.mjs docs/README.md docs/_headers
touch docs/.nojekyll
echo "docs/ pronta."

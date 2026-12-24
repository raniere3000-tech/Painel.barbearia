#!/bin/sh
# Monta a versão de demonstração a partir do app. Uso: sh montar.sh PASTA_DESTINO CAMINHO_PGLITE_DIST
set -e
F=$(dirname "$0"); APP="$F/../app"; D="$1"; PG="$2"
rm -rf "$D"; mkdir -p "$D/demo" "$D/vendor/pglite/contrib"
cp -r "$APP/css" "$APP/fonts" "$APP/img" "$APP/js" "$APP/index.html" "$APP/painel.html" "$D/"
cat "$F/demo.css" >> "$D/css/base.css"
cp "$F/demo-banco.js" "$D/js/"
cp "$F/base.sql" "$F/semente.sql" "$D/demo/"
cp "$APP"/supabase/migrations/*_agenda_inicial.sql "$D/demo/migracao.sql"
cp "$PG"/index.js "$PG"/chunk-*.js "$PG"/pglite.wasm "$PG"/initdb.wasm "$PG"/pglite.data "$PG"/btree_gist.tar.gz "$PG"/pgcrypto.tar.gz "$D/vendor/pglite/"
cp "$PG"/../LICENSE "$D/vendor/pglite/LICENSE"
cp "$PG"/contrib/btree_gist.js "$PG"/contrib/pgcrypto.js "$D/vendor/pglite/contrib/"
for h in index.html painel.html; do
  sed -i 's#<script src="vendor/supabase-2.45.4.js"></script>#<script src="js/demo-banco.js"></script>#; s#script-src '"'"'self'"'"'#script-src '"'"'self'"'"' '"'"'wasm-unsafe-eval'"'"'#; s#connect-src https://\*.supabase.co#connect-src '"'"'self'"'"'#; s#<title>#<title>Demonstração · #' "$D/$h"
  sed -i 's#<meta name="robots"[^>]*>##; s#</head>#<meta name="robots" content="noindex">\n</head>#' "$D/$h"
done
cat > "$D/LEIA-ME.md" <<'TXT'
# Demonstração da agenda de barbearia

Versão só para testar. O banco de dados roda dentro do navegador (PGlite, licença Apache-2.0 em vendor/pglite/LICENSE),
com a mesma estrutura do sistema real e dados fictícios. Nada é enviado para servidor nenhum.
Para entrar, use os botões "Entrar sem senha". Para voltar ao começo, use "Recomeçar do zero".
TXT

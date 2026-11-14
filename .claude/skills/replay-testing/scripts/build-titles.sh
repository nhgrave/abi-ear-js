#!/usr/bin/env bash
# Reconstrói os modelos do nome da categoria no alto do tooltip (`titles` dentro de public/data/labels/digits.json).
# Uso: bash build-titles.sh <gravação>:<idioma> [<gravação>:<idioma> ...] [--out <arquivo>] [--max-ms <ms>]
#   A categoria de cada tooltip é o rótulo da caixa sob o cursor parado (modelos de rótulo de $MODELS); leva ~4 min por
#   gravação de 5 min (varredura completa a cada 100 ms): rode em segundo plano. --max-ms: só o começo de cada uma.
# Os dígitos do arquivo ficam; os títulos são trocados. Mostra as amostras por categoria e as descartadas.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
source "$here/env.sh"
out=public/data/labels/digits.json max="" entries=()
while [ $# -gt 0 ]; do
  case $1 in
    --out) out=$2; shift 2 ;;
    --max-ms) max=$2; shift 2 ;;
    *:*) [ -d "$REC_ROOT/${1%%:*}" ] || { echo "gravação não achada: ${1%%:*}" >&2; exit 2; }; entries+=("$REC_ROOT/$1"); shift ;;
    *) echo "uso: <gravação>:<idioma> ... (opção desconhecida: $1)" >&2; exit 2 ;;
  esac
done
[ ${#entries[@]} -gt 0 ] || { echo "nenhuma gravação (<gravação>:<idioma>)" >&2; exit 2; }
build=$(IFS=,; echo "${entries[*]}")
mkdir -p "$OUT_BASE"
cd "$REPO"
env ABI_TITLE_BUILD="$build" ABI_TITLE_OUT="$out" ABI_LABEL_MODELS="$MODELS" ${max:+ABI_TITLE_MAX_MS=$max} \
  npx vitest run src/engine/title-models.build.test.ts --testTimeout=14400000 > "$OUT_BASE/build-titles.log" 2>&1 || { tail -30 "$OUT_BASE/build-titles.log"; exit 1; }
mv "$out.titles.txt" "$OUT_BASE/build-titles.txt"
cat "$OUT_BASE/build-titles.txt"

#!/usr/bin/env bash
# Reconstrói os modelos de dígito do preço do tooltip a partir das gravações com gabarito (prices-truth.json).
# Uso: bash build-digits.sh [--except <gravação>] [--min <nota>] [--margin <folga>] [--out <arquivo>]
#   --except  deixa uma gravação fora da montagem, para conferir as leituras nela (probe.sh <gravação> prices)
# Grava public/data/labels/digits.json (ou --out) e mostra as amostras por dígito.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
source "$here/env.sh"
except="" min=0.7 margin=0.1 out=public/data/labels/digits.json
while [ $# -gt 0 ]; do
  case $1 in
    --except) except=$2; shift 2 ;;
    --min) min=$2; shift 2 ;;
    --margin) margin=$2; shift 2 ;;
    --out) out=$2; shift 2 ;;
    *) echo "opção desconhecida: $1" >&2; exit 2 ;;
  esac
done
recs=()
for d in "$REC_ROOT"/*/; do
  r=$(basename "$d")
  [ -f "$d/prices-truth.json" ] && [ "$r" != "$except" ] && recs+=("$r")
done
[ ${#recs[@]} -gt 0 ] || { echo "nenhuma gravação com prices-truth.json" >&2; exit 1; }
dirs=$(printf "$REC_ROOT/%s," "${recs[@]}"); dirs=${dirs%,}
mkdir -p "$OUT_BASE"
cd "$REPO"
echo "dígitos de: ${recs[*]}"
ABI_PRICE_BUILD="$dirs" ABI_PRICE_OUT="$out" ABI_PRICE_MIN_SCORE=$min ABI_PRICE_MARGIN=$margin \
  npx vitest run src/engine/price-models.build.test.ts > "$OUT_BASE/build-digits.log" 2>&1 || { tail -30 "$OUT_BASE/build-digits.log"; exit 1; }
mv "$out.txt" "$OUT_BASE/build-digits.txt"
cat "$OUT_BASE/build-digits.txt"

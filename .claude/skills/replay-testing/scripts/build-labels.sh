#!/usr/bin/env bash
# Reconstrói os modelos de rótulo de um idioma a partir das gravações com gabarito (labels-truth.json).
# Uso: bash build-labels.sh pt|en
#   pt: as gravações com labels-truth.json em português; nota mínima 0,9 (os nomes começam iguais:
#       "Colecionáveis" e "Colecionáveis Incomuns") e folga 0,08 ("Carga Misteriosa" contra "Carga Misteriosa Rara"
#       fica em ~0,87 numa leitura perfeita: a folga de 0,15 não deixaria ler nenhuma das duas)
#   en: as 5 gravações de 02–03/11 (categoria pelo gabarito antigo, APP_LOG) e as com gabarito em inglês; nota mínima 0,5, folga 0,15
# Grava public/data/labels/<idioma>.json e mostra as amostras por categoria. Depois: bash probe.sh <gravação> truth
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
source "$here/env.sh"
lang=${1:?idioma: pt ou en}
case $lang in
  pt) mapfile -t recs < <(recordings_with_truth pt); min=0.9; margin=0.08; log_env=() ;;
  en) mapfile -t recs < <({ printf '%s\n' "${EN_RECS[@]}"; recordings_with_truth en; } | awk '!seen[$0]++'); min=0.5; margin=0.15; log_env=(ABI_APP_LOG="$APP_LOG") ;;
  *) echo "idioma desconhecido: $lang" >&2; exit 2 ;;
esac
[ ${#recs[@]} -gt 0 ] || { echo "nenhuma gravação com gabarito em $lang" >&2; exit 1; }
dirs=$(printf "$REC_ROOT/%s," "${recs[@]}"); dirs=${dirs%,}
mkdir -p "$OUT_BASE"
cd "$REPO"
echo "modelos $lang de: ${recs[*]}"
env "${log_env[@]}" ABI_LABEL_BUILD="$dirs" ABI_LABEL_OUT="public/data/labels/$lang.json" ABI_LABEL_MIN_SCORE=$min ABI_LABEL_MARGIN=$margin \
  npx vitest run src/engine/label-models.build.test.ts > "$OUT_BASE/build-$lang.log" 2>&1 || { tail -30 "$OUT_BASE/build-$lang.log"; exit 1; }
mv "public/data/labels/$lang.json.txt" "$OUT_BASE/build-$lang.txt"
cat "$OUT_BASE/build-$lang.txt"

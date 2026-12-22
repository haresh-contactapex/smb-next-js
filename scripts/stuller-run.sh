#!/bin/bash
# Nightly job (cron): refresh the Stuller data of each category into raw/<category>/, then rebuild
# data/<category>/products.csv in the shop's import format. It only READS the shop database.
cd "$(dirname "$0")" || exit 1
LOG=shop-csv.log
if [ -f "$LOG" ] && [ "$(stat -c %s "$LOG")" -gt 1000000 ]; then tail -n 2000 "$LOG" > "$LOG.tmp" && mv "$LOG.tmp" "$LOG"; fi
exec 9>run.lock
flock -n 9 || { echo "$(date '+%F %T') previous run still active, skipping" >> "$LOG"; exit 0; }

PHP=/opt/cpanel/ea-php83/root/usr/bin/php
NODE=/opt/cpanel/ea-nodejs22/bin/node
status=0
started=$(date +%s)
echo "$(date '+%F %T') run started" >> "$LOG"
for c in contemporary-metal-bands womens-anniversary-band womens-classic-band lab-grown-diamond-wedding-bands; do
  if ! $PHP stuller_variants.php "config-$c.php" >> "$LOG" 2>&1; then
    echo "Stuller download failed for $c, using the previous Stuller data" | tee -a "$LOG"
    status=1
  elif [ "$c" = "womens-classic-band" ] || [ "$c" = "contemporary-metal-bands" ]; then
    # Classic and contemporary bands: Stuller sells each size as its own SKU, so fill the real price of every size (needs
    # ~/stuller-sync/.env.stuller with STULLER_USER and STULLER_PASS). If that fails the raw file is removed, so the
    # shop CSV step keeps the previous classic products.csv instead of building it with one price for every size.
    raw="raw/$c/products.csv"
    deals=""
    # Contemporary bands take Stuller's deal price (what the Stuller web site shows) for a size on a deal.
    [ "$c" = "contemporary-metal-bands" ] && deals="--deals"
    if APP_DIR="$HOME/public_html" $NODE --no-warnings --env-file=.env.stuller stuller-size-prices.mjs "$raw" "$raw.sized" $deals >> "$LOG" 2>&1; then
      mv "$raw.sized" "$raw"
    else
      echo "Size prices failed for $c, keeping the previous shop CSV" | tee -a "$LOG"
      rm -f "$raw" "$raw.sized"
      status=1
    fi
  fi
done
if ! $NODE --no-warnings stuller-sync-shop-csv.mjs >> "$LOG" 2>&1; then
  echo "Building the shop CSV files failed, see $(pwd)/$LOG" | tee -a "$LOG"
  status=1
fi
# Last step: import the shop CSV files this run rebuilt. A dry run until a file named auto-import.on exists here.
if [ -f stuller-auto-import.mjs ] && ! $NODE --no-warnings stuller-auto-import.mjs --since="$started" >> "$LOG" 2>&1; then
  echo "Auto import reported a problem, see $(pwd)/$LOG" | tee -a "$LOG"
  status=1
fi
echo "$(date '+%F %T') run finished (status $status)" >> "$LOG"
exit $status

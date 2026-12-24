#!/bin/bash
(while sleep 0.2; do [ -e /tmp/walk-noise ] && seq -f 'line %08g of some output' 1 2000; done) &
exec node "$(dirname "$0")/away/claude.mjs" "$@"

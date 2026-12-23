#!/bin/bash
# Mac：雙擊打開 Daybook（要有 Python 3.9 以上；不裝任何套件，離線也能用）
cd "$(dirname "$0")"
PY=$(command -v python3 || command -v python)
if [ -z "$PY" ]; then echo "[ERROR] Python not found. Install Python 3.9 or newer first."; read -r -p "Press Enter"; exit 1; fi
exec "$PY" Daybook.pyw "$@"

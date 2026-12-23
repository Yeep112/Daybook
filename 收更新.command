#!/bin/bash
# Owner only (Mac): receive the update Claude prepared for Daybook. Same steps as 收更新.bat.
cd "$(dirname "$0")"
export PYTHONUTF8=1 PYTHONIOENCODING=utf-8
PY=$(command -v python3 || command -v python)
if [ -z "$PY" ]; then echo "[ERROR] Python not found."; read -r -p "Press Enter"; exit 1; fi
"$PY" tools/receive.py
read -r -p "Press Enter to close"

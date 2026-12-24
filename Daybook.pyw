"""雙擊打開 Daybook（Windows 用 pythonw，不會跳黑色視窗）。設定過防火牆的話，改用鎖住的那一份 Python 跑（daybook/lock.py）。"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from daybook import app, lock  # noqa: E402

if __name__ == "__main__":
    sys.exit(0 if lock.handover(__file__, sys.argv[1:]) else app.main(sys.argv[1:]))

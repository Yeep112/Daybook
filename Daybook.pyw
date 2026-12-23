"""雙擊打開 Daybook（Windows 用 pythonw，不會跳黑色視窗）。"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from daybook import app  # noqa: E402

if __name__ == "__main__":
    sys.exit(app.main(sys.argv[1:]))

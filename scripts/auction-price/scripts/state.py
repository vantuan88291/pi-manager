#!/usr/bin/env python3
"""Quản lý state các id đã gửi qua cron (chống gửi trùng).

File: state/sent_ids.json — dạng {"<id>": <aucRegTimeEnd ms | null>, ...}
- Nội dung tích luỹ dần (dồn id mới, tự dọn id đã quá hạn đăng ký).
- Ghi atomic (ghi file tạm rồi os.replace) để không hỏng file nếu bị kill giữa chừng.
"""
import json
import os
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STATE_DIR = os.path.join(ROOT, "state")
STATE_FILE = os.path.join(STATE_DIR, "sent_ids.json")


def load():
    """Đọc state. Trả dict {id_str: regEnd}. Rỗng nếu chưa có / lỗi."""
    try:
        with open(STATE_FILE, encoding="utf-8") as f:
            data = json.load(f)
        if isinstance(data, dict):
            return {str(k): v for k, v in data.items()}
    except (FileNotFoundError, ValueError, OSError):
        pass
    return {}


def save(state):
    """Ghi đè toàn bộ state (atomic)."""
    os.makedirs(STATE_DIR, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=STATE_DIR, suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(state, f, ensure_ascii=False, indent=2)
        os.replace(tmp, STATE_FILE)
    except Exception:
        try:
            os.remove(tmp)
        except OSError:
            pass
        raise


def prune(state, now_ms):
    """Bỏ các id đã quá hạn đăng ký (regEnd < hiện tại). regEnd null -> giữ lại."""
    return {
        k: v for k, v in state.items()
        if not (isinstance(v, (int, float)) and v < now_ms)
    }

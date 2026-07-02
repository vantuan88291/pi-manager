#!/usr/bin/env python3
"""Lọc danh sách đấu giá bằng Claude CLI (`claude -p ... --model sonnet`).

Đầu vào: list các dict {id, propertyName, aucRegTimeStart, aucRegTimeEnd}.
Đầu ra:  list các dict {id, shortName} — chỉ giữ tài sản nhà/đất thuộc phường quan tâm,
         propertyName đã rút gọn.
"""
import json
import os
import subprocess
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import config  # noqa: E402

PROMPT_TEMPLATE = """Bạn là bộ lọc dữ liệu đấu giá tài sản. Dưới đây là danh sách thông báo đấu giá (JSON).

Hãy lọc và CHỈ giữ lại những mục thoả mãn ĐỒNG THỜI:
1. Tài sản nằm tại một trong các phường sau (thuộc Thái Nguyên): {wards}
2. Loại tài sản là NHÀ và/hoặc ĐẤT (quyền sử dụng đất, đất ở, nhà ở, thửa đất, nhà đất).
   Loại bỏ: ô tô, xe máy, máy móc thiết bị, nhà xưởng công nghiệp thuần tuý không phải đất ở.

Với mỗi mục được giữ, rút gọn "propertyName" thành một câu ngắn theo mẫu:
"Đấu giá <mảnh đất|nhà đất|nhà> tại phường <tên phường>, Thái Nguyên".

CHỈ trả về JSON array, không giải thích, không markdown. Định dạng:
[{{"id": <id>, "shortName": "<câu rút gọn>"}}]

Nếu không có mục nào khớp, trả về [].

Danh sách:
{items_json}
"""


def _strip_fence(text):
    """Bỏ ```json ... ``` nếu Claude trả kèm markdown fence."""
    text = text.strip()
    if text.startswith("```"):
        # bỏ dòng đầu (``` hoặc ```json) và dòng ``` cuối
        lines = text.splitlines()
        if lines and lines[0].startswith("```"):
            lines = lines[1:]
        if lines and lines[-1].strip().startswith("```"):
            lines = lines[:-1]
        text = "\n".join(lines).strip()
    return text


def _extract_json_array(text):
    """Cố lấy JSON array từ output, kể cả khi có text thừa xung quanh."""
    text = _strip_fence(text)
    try:
        return json.loads(text)
    except Exception:
        pass
    # fallback: lấy đoạn từ '[' đầu tiên đến ']' cuối cùng
    start = text.find("[")
    end = text.rfind("]")
    if start != -1 and end != -1 and end > start:
        try:
            return json.loads(text[start:end + 1])
        except Exception:
            pass
    return None


def filter_items(items):
    """Gọi Claude để lọc + rút gọn. Trả list {id, shortName}; [] nếu lỗi/không khớp."""
    if not items:
        return []

    wards = ", ".join(config.WARDS)
    items_json = json.dumps(items, ensure_ascii=False)
    prompt = PROMPT_TEMPLATE.format(wards=wards, items_json=items_json)

    try:
        proc = subprocess.run(
            ["claude", "-p", prompt, "--model", config.CLAUDE_MODEL],
            capture_output=True,
            text=True,
            timeout=config.CLAUDE_TIMEOUT,
        )
    except FileNotFoundError:
        print("Lỗi: không tìm thấy CLI `claude`. Cài Claude Code trước.", file=sys.stderr)
        return []
    except subprocess.TimeoutExpired:
        print("Lỗi: Claude timeout.", file=sys.stderr)
        return []

    if proc.returncode != 0:
        print(f"Lỗi Claude (exit {proc.returncode}): {proc.stderr.strip()}", file=sys.stderr)
        return []

    parsed = _extract_json_array(proc.stdout)
    if parsed is None:
        print("Lỗi: không parse được JSON từ Claude. Output:", file=sys.stderr)
        print(proc.stdout[:500], file=sys.stderr)
        return []

    # chuẩn hoá: chỉ giữ item có id + shortName hợp lệ
    result = []
    for it in parsed:
        if isinstance(it, dict) and "id" in it and it.get("shortName"):
            try:
                result.append({"id": int(it["id"]), "shortName": str(it["shortName"]).strip()})
            except (ValueError, TypeError):
                continue
    return result


if __name__ == "__main__":
    # Test tay với dữ liệu mẫu từ response-list.json (đã map gọn)
    sample = [
        {"id": 592241, "propertyName": "Quyền sử dụng đất tại phường Linh Sơn, Thái Nguyên", "aucRegTimeStart": 0, "aucRegTimeEnd": 0},
        {"id": 593667, "propertyName": "01 Xe ô tô chuyên dùng nhãn hiệu Mitsubishi...", "aucRegTimeStart": 0, "aucRegTimeEnd": 0},
    ]
    print(json.dumps(filter_items(sample), ensure_ascii=False, indent=2))

#!/usr/bin/env python3
"""Pipeline lõi: list -> map+dedup -> lọc Claude -> detail -> lọc giá.

Dùng chung cho cron_job.py và bot.py.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import config  # noqa: E402
import api  # noqa: E402
import claude_filter  # noqa: E402


def _fmt_vnd(val):
    try:
        return f"{int(val):,} VNĐ"
    except (ValueError, TypeError):
        return "—"


def map_and_dedup(raw_items):
    """Map gọn + dedup theo propertyName (giữ id nhỏ nhất)."""
    by_name = {}
    for it in raw_items:
        name = it.get("propertyName")
        if not name:
            continue
        mapped = {
            "id": it["id"],
            "propertyName": name,
            "aucRegTimeStart": it.get("aucRegTimeStart"),
            "aucRegTimeEnd": it.get("aucRegTimeEnd"),
            "org_name": it.get("org_name"),
        }
        existing = by_name.get(name)
        if existing is None or mapped["id"] < existing["id"]:
            by_name[name] = mapped
    return list(by_name.values())


def build_auction_list():
    """Trả về danh sách tài sản đã lọc & làm gọn, sẵn sàng gửi Telegram."""
    # Bước 1: lấy list thô
    raw = []
    for p in range(1, config.PAGES + 1):
        try:
            raw.extend(api.fetch_list(page=p))
        except Exception as e:
            print(f"Lỗi lấy list trang {p}: {e}", file=sys.stderr)

    # Bước 2: map gọn + dedup
    mapped = map_and_dedup(raw)
    if not mapped:
        return []
    by_id = {m["id"]: m for m in mapped}

    # Bước 3: lọc bằng Claude
    filtered = claude_filter.filter_items(mapped)
    if not filtered:
        return []

    # Bước 4: lấy giá qua detail + lọc theo giá trần
    results = []
    for f in filtered:
        m = by_id.get(f["id"])
        if not m:
            continue
        try:
            detail = api.fetch_detail(f["id"])
        except Exception as e:
            print(f"Lỗi lấy detail id={f['id']}: {e}", file=sys.stderr)
            continue
        if not detail:
            continue

        start = detail.get("propertyStartPrice") or 0
        try:
            start = int(start)
        except (ValueError, TypeError):
            start = 0

        manual = False
        if start == 0:
            if not config.INCLUDE_ZERO_PRICE:
                continue
            manual = True
        else:
            if start > config.PRICE_CEILING:
                continue

        deposit = detail.get("deposit") or 0
        results.append({
            "id": f["id"],
            "propertyName": m["propertyName"],
            "shortName": f["shortName"],
            "place": detail.get("propertyPlace") or "—",
            "startPrice": start,
            "startPriceStr": detail.get("strPropertyStartPrice") or _fmt_vnd(start),
            "deposit": deposit,
            "depositStr": detail.get("strDeposit") or _fmt_vnd(deposit),
            "manualReview": manual,
            "detailUrl": api.build_detail_url(m),
            "regStart": m.get("aucRegTimeStart"),
            "regEnd": m.get("aucRegTimeEnd"),
            "orgName": m.get("org_name") or "—",
        })

    return results


if __name__ == "__main__":
    import json
    res = build_auction_list()
    print(f"=== {len(res)} tài sản khớp tiêu chí ===")
    print(json.dumps(res, ensure_ascii=False, indent=2))

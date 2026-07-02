#!/usr/bin/env python3
"""Client gọi API Cổng đấu giá tài sản quốc gia (dgts.moj.gov.vn).

Cung cấp:
- fetch_list(page)      -> list[dict]  : danh sách thông báo đấu giá (15 tin/trang)
- fetch_detail(auc_id)  -> dict | None : chi tiết 1 thông báo (để lấy giá, vị trí)
- slugify_vn(text)      -> str         : bỏ dấu tiếng Việt -> slug
- build_detail_url(item)-> str         : URL trang chi tiết công khai
"""
import json
import re
import sys
import time
import unicodedata
import urllib.parse
import urllib.request
from http.cookiejar import CookieJar

# Cho phép `import config` từ thư mục auction-price/
sys.path.insert(0, __import__("os").path.dirname(__import__("os").path.dirname(__import__("os").path.abspath(__file__))))
import config  # noqa: E402

UA = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/147.0.0.0 Safari/537.36"
)

BASE = "https://dgts.moj.gov.vn"
LIST_URL = BASE + "/portal/search/auction-notice"
DETAIL_URL = BASE + "/portal/propertyInfo"

# Một opener dùng chung, giữ cookie giữa các request.
_opener = None


def _get_opener():
    global _opener
    if _opener is None:
        jar = CookieJar()
        _opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))
        # GET "mồi" trang chủ để lấy cookie phiên (nếu server yêu cầu).
        try:
            _opener.open(urllib.request.Request(
                BASE + "/",
                headers={"User-Agent": UA, "Accept": "text/html,application/xhtml+xml"},
            ), timeout=15).read()
        except Exception:
            pass  # không có cookie cũng thử gọi API tiếp
    return _opener


def _get_json(url, retries=2):
    """GET JSON với retry. Trả dict; raise nếu hết lượt thử."""
    opener = _get_opener()
    last_err = None
    for attempt in range(retries + 1):
        try:
            req = urllib.request.Request(
                url,
                headers={
                    "User-Agent": UA,
                    "Accept": "application/json, text/plain, */*",
                    "X-Requested-With": "XMLHttpRequest",
                    "Referer": BASE + "/",
                },
            )
            with opener.open(req, timeout=30) as r:
                return json.loads(r.read())
        except Exception as e:
            last_err = e
            if attempt < retries:
                time.sleep(2 * (attempt + 1))
    raise last_err


def fetch_list(page=1):
    """Lấy danh sách thông báo đấu giá của 1 trang. Trả list các item (có thể rỗng)."""
    params = {
        "assetName": config.ASSET_NAME,
        "endDate": "",
        "endPublishDate": "",
        "fromFirstPrice": "",
        "fullName": "",
        "numberPerPage": "15",
        "p": str(page),
        "provinceId": config.PROVINCE_ID,
        "searchSimple": "",
        "selectedOrganizationId": "",
        "startDate": "",
        "startPublishDate": "",
        "toFirstPrice": "",
        "typeOrder": "2",
    }
    url = LIST_URL + "?" + urllib.parse.urlencode(params)
    data = _get_json(url)
    return data.get("items", []) or []


def fetch_detail(auc_id):
    """Lấy chi tiết 1 thông báo theo auctionInfoId. Trả item đầu tiên hoặc None."""
    url = f"{DETAIL_URL}?auctionInfoId={auc_id}"
    data = _get_json(url)
    items = data.get("items", []) or []
    return items[0] if items else None


def slugify_vn(text):
    """Bỏ dấu tiếng Việt và chuyển thành slug URL (a-z0-9 và dấu '-')."""
    text = text.replace("đ", "d").replace("Đ", "D")
    text = unicodedata.normalize("NFD", text)
    text = "".join(c for c in text if unicodedata.category(c) != "Mn")  # bỏ dấu
    text = text.lower()
    text = re.sub(r"[^a-z0-9]+", "-", text)
    return text.strip("-")


def build_detail_url(item):
    """Dựng URL trang chi tiết công khai từ propertyName + id."""
    slug = slugify_vn(item["propertyName"])
    return f"{config.DETAIL_BASE_URL}/{slug}-{item['id']}.html"


if __name__ == "__main__":
    # Chạy tay để test nhanh: python3 scripts/api.py [auctionInfoId]
    if len(sys.argv) > 1:
        print(json.dumps(fetch_detail(int(sys.argv[1])), ensure_ascii=False, indent=2))
    else:
        items = fetch_list(1)
        print(f"Lấy được {len(items)} tin")
        for it in items[:5]:
            print(f"  {it['id']}: {it['propertyName'][:70]}...")
            print(f"     {build_detail_url(it)}")

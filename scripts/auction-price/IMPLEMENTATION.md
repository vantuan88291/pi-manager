# Auction Price — Tài liệu Implement chi tiết

> Tài liệu này viết lại `DOCS.md` thành spec chi tiết để AI/dev implement trực tiếp.
> Ngôn ngữ code: **Python 3** (chỉ dùng thư viện chuẩn, tham khảo `scripts/mbbank-rate`).
> Vị trí code: `scripts/auction-price/`.

---

## 1. Mục tiêu

Xây dựng công cụ theo dõi **thông báo đấu giá tài sản** (nhà & đất tại Thái Nguyên) từ Cổng đấu giá
tài sản quốc gia (`dgts.moj.gov.vn`), lọc theo tiêu chí người dùng, rồi gửi kết quả về Telegram.

Có **2 cách chạy**:

1. **Cron job trên thiết bị Raspberry Pi** — chạy **2 lần/ngày**, tự động lấy danh sách mới, lọc,
   và **push** danh sách khớp về Telegram.
2. **Telegram bot** — người dùng chat `/info` → bot trả về bảng danh sách tài sản đấu giá đang khớp
   tiêu chí (gồm: vị trí đấu giá, số tiền đấu giá, link chi tiết bấm vào mở được).

Cả hai dùng chung một **pipeline lõi** (mục 5).

---

## 2. Quyết định thiết kế (mặc định — có thể chỉnh)

Người dùng mô tả ban đầu còn mở, nên các quyết định sau được chốt làm mặc định. Đều đưa vào `config`
để đổi dễ dàng:

| Vấn đề | Quyết định mặc định | Ghi chú |
|---|---|---|
| Số page quét mỗi lần | **1 page = 15 tin mới nhất** (`PAGES = 1`) ✅ chốt | Tăng `PAGES` nếu muốn quét sâu hơn |
| Cách gửi Telegram (cron) | **Luôn gửi TOÀN BỘ list khớp** mỗi lần chạy ✅ chốt | Không cần state chống trùng; mỗi lần cron là 1 snapshot đầy đủ |
| Tài sản giá = 0 (nhiều mảnh) | **Vẫn gửi**, đánh dấu `⚠️ Nhiều tài sản — cần xem chi tiết thủ công`, bỏ qua so sánh giá trần ✅ chốt | Đặt `INCLUDE_ZERO_PRICE = False` để loại hẳn |
| Item trùng `propertyName` khác `id` | **Dedup theo `propertyName`**, giữ `id` nhỏ nhất (hoặc mới nhất) | Response mẫu có nhiều cặp trùng (vd 594653/594652) |
| Bảng trên Telegram | Dùng **danh sách item định dạng HTML** (mỗi tài sản 1 block), KHÔNG dùng bảng ASCII | Telegram không render bảng đẹp; dùng `<a href>` cho link |

---

## 3. Nguồn dữ liệu (API `dgts.moj.gov.vn`)

### 3.1. API lấy danh sách (list)

```
GET https://dgts.moj.gov.vn/portal/search/auction-notice
```

Query params quan trọng:

| Param | Giá trị | Ý nghĩa |
|---|---|---|
| `assetName` | `thái nguyên` (URL-encoded) | Từ khoá tìm — lấy từ config |
| `provinceId` | `102377` | ID tỉnh Thái Nguyên — lấy từ config |
| `numberPerPage` | `15` | Số item/trang |
| `p` | `1` | Số trang |
| `typeOrder` | `2` | Sắp xếp (mới nhất trước) |

Các param còn lại (`endDate`, `fromFirstPrice`, `fullName`, ...) để **rỗng**.

**Response** (xem mẫu đầy đủ tại `response-list.json`):

```jsonc
{
  "items": [
    {
      "id": 594653,
      "propertyName": "Quyền sử dụng đất tại Khu dân cư...",
      "aucRegTimeStart": 1782693000000,   // epoch ms — bắt đầu đăng ký
      "aucRegTimeEnd": 1784109600000,      // epoch ms — hết hạn đăng ký
      "aucTime": 1784332800000,            // epoch ms — thời điểm đấu giá
      "fullname": "Ban Quản lý dự án ...",
      "org_name": "Trung tâm dịch vụ đấu giá tài sản",
      "propertyTypeName": "Tài sản là quyền sử dụng đất..." // có thể null
      // ... các field khác
    }
  ],
  "rowCount": 1715,
  "pageCount": 115
}
```

### 3.2. API lấy chi tiết (detail) — để lấy GIÁ

```
GET https://dgts.moj.gov.vn/portal/propertyInfo?auctionInfoId=<id>
```

`<id>` = `id` từ list.

**Response** (xem mẫu tại `response-detail.json`):

```jsonc
{
  "items": [
    {
      "auctionInfoId": 593642,
      "propertyStartPrice": 3444375600,          // GIÁ KHỞI ĐIỂM (VND). = 0 => nhiều mảnh tài sản
      "strPropertyStartPrice": "3,444,375,600 VNĐ",
      "deposit": 688875120,                       // tiền đặt trước (VND)
      "strDeposit": "688,875,120 VNĐ",
      "propertyPlace": "TDP 1, phường Phổ Yên, tỉnh Thái Nguyên",  // VỊ TRÍ đấu giá
      "propertyName": "Quyền sử dụng đất theo Giấy chứng nhận..."
    }
  ]
}
```

Lưu ý:
- `items` là **mảng**. Bình thường 1 phần tử. Nếu `propertyStartPrice == 0` → hồ sơ gồm **nhiều mảnh tài sản**,
  không có 1 giá thống nhất → đánh dấu "xem thủ công".
- Trường lấy giá: **`propertyStartPrice`** (số nguyên VND). Trường hiển thị đẹp: `strPropertyStartPrice`.
- Vị trí đấu giá: **`propertyPlace`**.
- Tiền đặt trước: **`deposit`** / `strDeposit`.

### 3.3. Link chi tiết cho người dùng (mở bằng trình duyệt) — ĐÃ XÁC MINH

URL trang chi tiết công khai được **tạo bằng slug hoá `propertyName` + `-{id}.html`**:

```
https://dgts.moj.gov.vn/thong-bao-cong-khai-viec-dau-gia/{slug}-{id}.html
```

Ví dụ đã kiểm chứng — `id = 594653`, `propertyName = "Quyền sử dụng đất tại Khu dân cư đường Bắc Sơn
kéo dài (đoạn từ đường cao tốc Hà Nội – Thái Nguyên đến xóm Cây Xanh, xã Quyết Thắng, thành phố Thái
Nguyên) bên phải tuyến – Giai đoạn 03"`:

```
https://dgts.moj.gov.vn/thong-bao-cong-khai-viec-dau-gia/quyen-su-dung-dat-tai-khu-dan-cu-duong-bac-son-keo-dai-doan-tu-duong-cao-toc-ha-noi-thai-nguyen-den-xom-cay-xanh-xa-quyet-thang-thanh-pho-thai-nguyen-ben-phai-tuyen-giai-doan-03-594653.html
```

**Quy tắc slug (bắt buộc dùng đúng để link không lỗi):**
1. Bỏ dấu tiếng Việt (`đ`/`Đ` → `d`; `à`,`ế`,`ộ`... → không dấu).
2. Chuyển về chữ **thường**.
3. Thay mọi chuỗi ký tự **không phải `a-z0-9`** (dấu cách, `(`, `)`, `,`, `.`, `–`, `-`, ...) bằng **một** dấu `-`.
4. Cắt bỏ dấu `-` ở đầu/cuối.
5. Ghép: `{slug}-{id}.html` vào base URL.

Hàm gợi ý (chỉ dùng thư viện chuẩn):

```python
import re, unicodedata

def slugify_vn(text: str) -> str:
    text = text.replace("đ", "d").replace("Đ", "D")
    text = unicodedata.normalize("NFD", text)
    text = "".join(c for c in text if unicodedata.category(c) != "Mn")  # bỏ dấu
    text = text.lower()
    text = re.sub(r"[^a-z0-9]+", "-", text)   # mọi thứ khác -> 1 dấu '-'
    return text.strip("-")

def build_detail_url(item: dict) -> str:
    base = "https://dgts.moj.gov.vn/thong-bao-cong-khai-viec-dau-gia"
    return f"{base}/{slugify_vn(item['propertyName'])}-{item['id']}.html"
```

> ⚠️ Vì slug cần **`propertyName` đầy đủ**, pipeline phải **giữ `propertyName`** xuyên suốt (đừng chỉ
> giữ `shortName` từ Claude) để dựng link ở bước 4. Join lại theo `id` với list gốc nếu cần.

### 3.4. Ghi chú kỹ thuật gọi API

- Tham khảo cơ chế trong `scripts/mbbank-rate/scripts/get_rate.py`: dùng `urllib.request` + `CookieJar`,
  set `User-Agent` giống trình duyệt.
- **Cần thử nghiệm** xem API `dgts.moj.gov.vn` có yêu cầu cookie/token/`Referer` không. Nếu bị chặn:
  1. Thêm header `User-Agent`, `Accept: application/json`, `Referer: https://dgts.moj.gov.vn/...`.
  2. Nếu vẫn chặn, thực hiện 1 GET "mồi" vào trang chủ để lấy cookie (giống bước 1 của mbbank-rate).
- Encode `assetName` bằng `urllib.parse.quote`.
- Thời gian là **epoch milliseconds** → chia 1000 trước khi `datetime.fromtimestamp`.

---

## 4. Cấu trúc thư mục & file

```
scripts/auction-price/
├── IMPLEMENTATION.md        # tài liệu này
├── DOCS.md                  # yêu cầu gốc (giữ nguyên)
├── response-list.json       # mẫu response list
├── response-detail.json     # mẫu response detail
├── config.example.py        # template config (commit lên git)
├── config.py                # config thật — CHỨA TOKEN, .gitignore
├── scripts/
│   ├── __init__.py
│   ├── api.py               # client gọi dgts.moj.gov.vn (list + detail)
│   ├── claude_filter.py     # wrapper gọi `claude -p ... --model sonnet`
│   ├── pipeline.py          # pipeline lõi: list -> lọc claude -> detail -> lọc giá
│   ├── notify.py            # format message + gửi Telegram
│   ├── cron_job.py          # entrypoint cho cron (chạy 1 lần rồi thoát)
│   └── bot.py               # Telegram bot long-poll, xử lý /info
```

---

## 5. Pipeline lõi (dùng chung cho cron & bot)

Đây là phần quan trọng nhất. Đặt trong `scripts/pipeline.py`, hàm chính:

```python
def build_auction_list() -> list[dict]:
    """Trả về danh sách tài sản đấu giá đã lọc & làm gọn, sẵn sàng để gửi Telegram."""
```

### Các bước:

#### Bước 1 — Lấy list thô
- Gọi API list (mục 3.1) cho `p = 1..PAGES`.
- Gom tất cả `items`.

#### Bước 2 — Map gọn + dedup
Với mỗi item chỉ giữ:
```python
{
  "id": item["id"],
  "propertyName": item["propertyName"],
  "aucRegTimeStart": item["aucRegTimeStart"],   # epoch ms
  "aucRegTimeEnd": item["aucRegTimeEnd"],        # epoch ms
}
```
- **Dedup** theo `propertyName` (giữ 1 id đại diện — id nhỏ nhất).

#### Bước 3 — Lọc bằng Claude (`claude -p ... --model sonnet`)
Gửi list gọn (JSON) cho Claude để lọc + rút gọn tên. Xem prompt chi tiết ở **mục 6**.

Claude phải trả về **JSON hợp lệ** dạng:
```json
[
  { "id": 592241, "shortName": "Đấu giá nhà đất tại phường Linh Sơn, Thái Nguyên" }
]
```
Tiêu chí Claude áp dụng:
1. **Địa điểm** thuộc danh sách phường trong config (`WARDS`, mảng), tại Thái Nguyên.
2. **Loại tài sản là nhà và/hoặc đất** (quyền sử dụng đất, nhà ở, thửa đất...). Loại bỏ ô tô, máy móc,
   nhà xưởng công nghiệp thuần... trừ khi cũng gắn với đất ở.
3. Rút gọn `propertyName` thành câu ngắn dạng:
   `Đấu giá [mảnh đất/nhà đất] tại phường [tên phường], Thái Nguyên`.

> Parse output của Claude phòng thủ: strip markdown code fence (```json ... ```), `json.loads`.
> Nếu parse fail → log lỗi, coi như list rỗng (không crash).

#### Bước 4 — Lấy giá qua API detail + lọc theo giá trần
Với mỗi item Claude giữ lại:
- Gọi API detail (mục 3.2) theo `id`.
- Đọc `propertyStartPrice`, `propertyPlace`, `deposit`, `strPropertyStartPrice`, `strDeposit`.
- Xử lý:
  - Nếu `propertyStartPrice == 0`:
    - Nếu `INCLUDE_ZERO_PRICE` → giữ, đánh dấu `manual_review = True`.
    - Ngược lại → bỏ.
  - Nếu `propertyStartPrice > 0`:
    - **Giữ khi `propertyStartPrice <= PRICE_CEILING`** (vd 1_000_000_000).
    - Ngược lại → bỏ.

Kết quả mỗi item:
```python
{
  "id": 592241,
  "propertyName": "Quyền sử dụng đất...",           # GIỮ để dựng detailUrl (slug)
  "shortName": "Đấu giá nhà đất tại phường Linh Sơn, Thái Nguyên",
  "place": "phường Linh Sơn, tỉnh Thái Nguyên",   # propertyPlace
  "startPrice": 950000000,                          # propertyStartPrice (0 nếu nhiều mảnh)
  "startPriceStr": "950,000,000 VNĐ",
  "deposit": 190000000,
  "depositStr": "190,000,000 VNĐ",
  "manualReview": False,
  "detailUrl": "https://dgts.moj.gov.vn/thong-bao-cong-khai-viec-dau-gia/...-592241.html",  # build_detail_url()
  "regEnd": 1783675800000,                          # aucRegTimeEnd
}
```

#### Bước 5 — Trả về list cuối cùng
`build_auction_list()` trả list trên. Việc gửi/hiển thị do `notify.py` & entrypoint đảm nhận.

---

## 6. Prompt cho Claude (bước 3)

Gọi qua subprocess: `claude -p "<PROMPT>" --model sonnet`.

Prompt mẫu (điền `{wards}` và `{items_json}` từ config/dữ liệu):

```
Bạn là bộ lọc dữ liệu đấu giá tài sản. Dưới đây là danh sách thông báo đấu giá (JSON).

Hãy lọc và CHỈ giữ lại những mục thoả mãn ĐỒNG THỜI:
1. Tài sản nằm tại một trong các phường sau (thuộc Thái Nguyên): {wards}
2. Loại tài sản là NHÀ và/hoặc ĐẤT (quyền sử dụng đất, đất ở, nhà ở, thửa đất, nhà đất).
   Loại bỏ: ô tô, xe máy, máy móc thiết bị, nhà xưởng công nghiệp thuần tuý không phải đất ở.

Với mỗi mục được giữ, rút gọn "propertyName" thành một câu ngắn theo mẫu:
"Đấu giá <mảnh đất|nhà đất|nhà> tại phường <tên phường>, Thái Nguyên".

CHỈ trả về JSON array, không giải thích, không markdown. Định dạng:
[{"id": <id>, "shortName": "<câu rút gọn>"}]

Nếu không có mục nào khớp, trả về [].

Danh sách:
{items_json}
```

Lưu ý implement:
- Truyền `items_json` qua argument hoặc stdin. Nếu list dài, cân nhắc dùng `--` / stdin để tránh giới hạn độ dài arg.
- Đặt timeout cho subprocess (vd 120s). Nếu timeout/lỗi → trả list rỗng, log cảnh báo.
- Kiểm tra `claude` CLI có sẵn trên Pi (`which claude`); ghi rõ yêu cầu này trong README.

---

## 7. Định dạng tin nhắn Telegram

`parse_mode = "HTML"`. Mỗi tài sản 1 block, phân tách bằng dòng trống.

**Header:**
```
🏠 <b>Đấu giá tài sản — Thái Nguyên</b>
📅 <i>Cập nhật: 02/07/2026 08:00</i>
Tìm thấy <b>N</b> tài sản khớp tiêu chí (giá ≤ 1 tỷ)

```

**Mỗi item (giá cụ thể):**
```
🔹 <b>{shortName}</b>
📍 Vị trí: {place}
💰 Giá khởi điểm: <b>{startPriceStr}</b>
🔖 Đặt trước: {depositStr}
⏰ Hết hạn ĐK: {regEnd dd/mm/yyyy}
🔗 <a href="{detailUrl}">Xem chi tiết</a>
```

**Mỗi item (nhiều mảnh, giá = 0):**
```
🔹 <b>{shortName}</b>
📍 Vị trí: {place}
⚠️ <b>Nhiều tài sản — cần xem chi tiết thủ công</b>
⏰ Hết hạn ĐK: {regEnd dd/mm/yyyy}
🔗 <a href="{detailUrl}">Xem chi tiết</a>
```

**Khi không có kết quả:**
- Cron mode: theo `NOTIFY_WHEN_EMPTY` (mặc định `False` → im lặng, không gửi gì).
- Bot `/info`: luôn trả lời, gửi `Hiện chưa có tài sản nào khớp tiêu chí.`

> Nếu list quá dài vượt giới hạn 4096 ký tự của Telegram → chia nhiều message (`sendMessage` nhiều lần).

---

## 8. Cron entrypoint (`cron_job.py`)

Chạy 1 lần rồi thoát (giống `scripts/mbbank-rate/scripts/sgd_alert.py`).

Luồng (đơn giản — luôn gửi toàn bộ list khớp, không dùng state):
1. Đọc config.
2. `results = build_auction_list()`.
3. Gửi **toàn bộ** `results` về Telegram (`CHAT_ID`):
   - Nếu `results` rỗng → gửi `Hiện chưa có tài sản nào khớp tiêu chí.` (hoặc im lặng — tuỳ `NOTIFY_WHEN_EMPTY`).
4. Log số lượng đã gửi. Exit code 0 nếu ok, 1 nếu lỗi (để cron log bắt được).

> Vì chốt "luôn gửi toàn bộ", **không cần** `state/sent_ids.json`. Chấp nhận việc cron 2 lần/ngày
> có thể gửi lại tin đã thấy — đây là snapshot đầy đủ mỗi lần chạy.

**Setup cron trên Pi (2 lần/ngày, ví dụ 8h & 18h):**
```cron
0 8,18 * * * cd /path/to/pi-manager/scripts/auction-price && /usr/bin/python3 scripts/cron_job.py >> /var/log/auction-price.log 2>&1
```

---

## 9. Telegram bot (`bot.py`)

Tham khảo `scripts/mbbank-rate/scripts/bot.py` (long-polling, `getUpdates`).

- Lệnh **`/info`** → gọi `build_auction_list()` → format → gửi bảng danh sách như mục 7.
- (Tùy chọn) `/start`, `/help` → hướng dẫn ngắn.
- Xử lý lỗi: nếu pipeline lỗi → trả `❌ Lỗi khi lấy dữ liệu đấu giá: ...`.
- Bot chạy nền (systemd service hoặc `nohup`) trên Pi. Cân nhắc cache kết quả vài phút để tránh gọi API
  nhiều lần khi nhiều người bấm `/info`.

---

## 10. File config (`config.example.py`)

```python
# ── Telegram ─────────────────────────────────────────────
BOT_TOKEN = "123456:ABC..."      # token bot
CHAT_ID   = "-1001234567890"     # chat/nhóm nhận thông báo (dùng cho cron)

# ── Tiêu chí lọc ─────────────────────────────────────────
PRICE_CEILING = 1_000_000_000    # giá trần (VND), vd 1 tỷ
WARDS = [                        # danh sách phường quan tâm (Thái Nguyên)
    "Phan Đình Phùng",
    "Linh Sơn",
    "Phổ Yên",
    # ...
]

# ── Nguồn dữ liệu ────────────────────────────────────────
ASSET_NAME  = "thái nguyên"      # từ khoá tìm
PROVINCE_ID = "102377"           # ID tỉnh Thái Nguyên
PAGES = 1                        # số trang quét mỗi lần (15 tin/trang)
# Link chi tiết = slug hoá propertyName + "-{id}.html" (xem mục 3.3, hàm build_detail_url)
DETAIL_BASE_URL = "https://dgts.moj.gov.vn/thong-bao-cong-khai-viec-dau-gia"

# ── Hành vi ──────────────────────────────────────────────
INCLUDE_ZERO_PRICE = True        # tài sản nhiều mảnh (giá=0) vẫn gửi kèm cảnh báo
NOTIFY_WHEN_EMPTY  = False       # cron: có gửi tin khi không có kết quả không (mặc định im lặng)

# ── Claude ───────────────────────────────────────────────
CLAUDE_MODEL = "sonnet"
CLAUDE_TIMEOUT = 120             # giây
```

> `config.py` (bản thật, chứa token) phải được thêm vào `.gitignore`. Chỉ commit `config.example.py`.

---

## 11. Xử lý lỗi & edge cases (bắt buộc)

1. **API list/detail trả rỗng hoặc lỗi HTTP** → retry 1–2 lần, sau đó log & thoát an toàn (không crash cron).
2. **`items` rỗng ở detail** → coi như không lấy được giá, bỏ item (log id).
3. **Claude trả về không phải JSON** → strip fence, thử parse; fail → coi list rỗng.
4. **`propertyStartPrice == 0`** → theo `INCLUDE_ZERO_PRICE`.
5. **Trùng lặp** → dedup theo `propertyName` (bước 2). Không có state chống trùng giữa các lần cron (theo chốt "luôn gửi toàn bộ").
6. **Message Telegram > 4096 ký tự** → chia nhỏ.
7. **Epoch ms** → luôn `/1000` trước khi format ngày (`aucRegTimeEnd`, `aucTime`).
8. **`claude` CLI không tồn tại** → log rõ ràng, hướng dẫn cài.

---

## 12. Thứ tự implement gợi ý

1. `config.example.py` + `config.py` + `.gitignore`.
2. `api.py`: `fetch_list(pages)` và `fetch_detail(id)` — test in JSON ra console trước.
3. `pipeline.py` bước 1–2 (list + map + dedup) — verify với dữ liệu thật.
4. `claude_filter.py` + prompt (bước 3) — verify Claude trả JSON đúng.
5. `pipeline.py` bước 4–5 (detail + lọc giá).
6. `notify.py`: format + `send_telegram`.
7. `cron_job.py` + state → test push thật.
8. `bot.py` (`/info`) → test tương tác.
9. Viết `README` ngắn + hướng dẫn cron/systemd trên Pi.

---

## 13. Tiêu chí hoàn thành (Definition of Done)

- [ ] Chạy `python3 scripts/cron_job.py` → lấy đúng list, lọc đúng phường + nhà đất + giá trần, push Telegram.
- [ ] Tin nhắn Telegram hiển thị đúng: vị trí, giá, link chi tiết bấm mở được.
- [ ] Bot trả lời `/info` đúng danh sách.
- [ ] Tài sản giá=0 hiển thị cảnh báo "cần xem thủ công".
- [ ] Token & config nhạy cảm không bị commit lên git.
- [ ] `build_detail_url()` tạo đúng link (test với id 594653 → so khớp URL mẫu ở mục 3.3).

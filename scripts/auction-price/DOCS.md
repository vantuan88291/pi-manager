Bối cảnh:
1. Mong muốn ở telegram bot, khi chat /info sẽ hiện list danh sách tài sản đấu giá dạng bảng, thông tin gồm: vị trí đấu giá, số tiền đấu giá và link chi tiết, click vào là mở ra
2. Mong muốn ở script: có 1 hàm dùng để get list thông tin trên theo 1 điều kiện xác định, sau đó gửi thông tin về telegram bot với nội dung như trên. sẽ setup cronjob trên thiết bị PI chạy 2 lần 1 ngày




Về logic sẽ như sau:

code nằm trong scripts/auction-price, dùng python, có thể tham khảo mbbank-rate, mình muốn có 1 file riêng để config: mức giá trần, list các phường, thành phố và thông tin của bot như token


api get list: https://dgts.moj.gov.vn/portal/search/auction-notice?assetName=th%C3%A1i+nguy%C3%AAn&endDate=&endPublishDate=&fromFirstPrice=&fullName=&numberPerPage=15&p=1&provinceId=102377&searchSimple=&selectedOrganizationId=&startDate=&startPublishDate=&toFirstPrice=&typeOrder=2

api này sẽ lấy list thông báo đấu giá của 1 page gồm 15 items mới nhất. response như sau: scripts/auction-price/response-list.json

api get detail: https://dgts.moj.gov.vn/portal/propertyInfo?auctionInfoId=594652

api này dùng get detail để lấy được giá, ở field propertyStartPrice, nếu = 0 thì coi như là đấu giá nhiều mảnh tải sản, cần xem chi tiết thủ công, deposit l tiền đặt trước

response api detail: scripts/auction-price/response-detail.json



Giờ mình muốn khi thực hiện get list, sẽ map lại theo id, propertyName, aucRegTimeStart, aucRegTimeEnd cho gọn, sau đó dùng claude command để lọc list theo tiêu chí sau:
- tiêu chí là sẽ thuộc list các phường trong file config riêng(có thể là mảng) ở thái nguyên
- tài sản đấu giá là nhà và đất
- sau đó thực hiện map lại list, rút gọn lại propertyName kiểu: Đấu giá mảnh đất tại phường phan đình phùng, thái nguyên
command dùng `claude -p "content" --model sonnet`

Sau khi có list rút gọn từ claude, hãy dùng nó để call api detail theo id để lấy giá sau đó filter theo tiêu trí: propertyStartPrice phải <= price trong file config, ví dụ 1 tỷ

Sau khi có list cuối cùng hãy gửi đến telegram bot theo bối cảnh 1 và 2

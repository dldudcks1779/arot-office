# Kỹ năng

Kỹ năng là một bộ hướng dẫn làm việc dành cho AI. Hãy viết ra một lần những việc bạn làm đi làm lại — các bước sắp xếp ghi chú cuộc họp, giọng văn của một bản báo cáo, những điểm cần kiểm tra mỗi lần — rồi bạn có thể gọi nó trong bảng AI, hoặc AI sẽ tự dùng khi phù hợp. Một kỹ năng là một thư mục chứa tệp `SKILL.md` theo định dạng mở, nên kỹ năng tạo trong GenOffice cũng dùng được nguyên vẹn trong Claude Code hoặc Codex.

## Bật và tắt kỹ năng

**Cài đặt ▸ Kỹ năng** liệt kê các kỹ năng có trên máy tính này, được nhóm theo nguồn gốc. Mỗi kỹ năng hiển thị bằng tên, giống cách các tác tử lập trình hiển thị. Dùng ô tìm kiếm ở trên cùng để tìm theo tên hoặc mô tả. Kỹ năng của bạn nếu có tiêu đề sẽ hiện tiêu đề đó trong danh sách này, trong danh sách `/` và trên thẻ, kèm tên bằng chữ nhỏ bên cạnh. Bạn cũng có thể tìm theo tiêu đề. Tên do ứng dụng tự đặt (`skill-…`) không hiện bên cạnh tiêu đề.

| Nguồn                      | Nội dung                                                 | Ban đầu |
| -------------------------- | -------------------------------------------------------- | ------- |
| **Có sẵn**                 | Các kỹ năng đi kèm GenOffice                             | Bật     |
| **Kỹ năng của tôi**        | Kỹ năng bạn đã thêm hoặc tự tạo (`~/.ieumoffice/skills`) | Bật     |
| **Thư mục kỹ năng Claude** | Các kỹ năng trong `~/.claude/skills`                     | Tắt     |
| **Phần bổ trợ Claude**     | Kỹ năng của các phần bổ trợ Claude đã cài                | Tắt     |
| **Thư mục kỹ năng Codex**  | Các kỹ năng trong `~/.agents/skills`                     | Tắt     |

- Công tắc dùng để bật hoặc tắt một kỹ năng. Cùng một cài đặt áp dụng cho bảng AI của mọi trình soạn thảo, Hỏi AI ở Trang chủ và cửa sổ tác tử.
- Với kỹ năng đang bật, hãy chọn **AI tự quyết định** hoặc **Chỉ khi được gọi**. Ban đầu là AI tự quyết định. Với Chỉ khi được gọi, kỹ năng chỉ được dùng khi chính bạn gọi nó. Ở kỹ năng đang tắt, lựa chọn này vẫn hiện mờ, nên bạn có thể đặt trước khi bật lại kỹ năng.
- Các kỹ năng từ những nguồn khác nhau có thể trùng tên. Nhãn nguồn trên mỗi hàng giúp phân biệt chúng. Khi hai kỹ năng cùng tên đều đang bật, chỉ một kỹ năng xuất hiện trong danh sách `/` và được dùng: kỹ năng đứng trước theo thứ tự Kỹ năng của tôi, Có sẵn, Thư mục kỹ năng Claude, Thư mục kỹ năng Codex, Phần bổ trợ Claude. Dòng của kỹ năng còn lại cho biết kỹ năng nào được dùng thay.
- Menu thêm có **Xem nội dung**, **Chỉnh sửa** (chỉ kỹ năng của tôi), **Xuất (zip)** (chỉ kỹ năng của tôi) và **Mở thư mục**. Kỹ năng có sẵn không có **Mở thư mục**. **Nơi dùng** mở ngay chỗ chọn các trình soạn thảo dùng kỹ năng đó.
- Kỹ năng của tôi nằm trong thư mục `~/.ieumoffice/skills`. Trên Windows đó là `C:\Users\<tên người dùng>\.ieumoffice\skills`. **Mở thư mục** trong menu thêm sẽ mở thư mục của kỹ năng.
- **Chuyển vào thùng rác** chuyển một kỹ năng của tôi vào thùng rác hệ thống, nơi bạn có thể khôi phục lại. Nếu một kỹ năng cùng tên từ nguồn khác đang tắt, hộp xác nhận hiện một ô đã đánh dấu để bật lại kỹ năng đó. Bỏ dấu để giữ nó ở trạng thái tắt.
- Kỹ năng có sẵn không bị xóa mà được ẩn đi: hãy chọn **Ẩn**. **Hiện lại** ở cuối danh sách sẽ đưa nó trở lại như ban đầu.
- Để thay đổi một kỹ năng có sẵn hoặc kỹ năng từ chương trình khác, hãy chọn **Sao chép vào kỹ năng của tôi**. Bản sao xuất hiện trong kỹ năng của tôi và bản gốc bị tắt.
- Khi xuất một kỹ năng có mẫu, tài liệu mẫu cũng được đưa vào tệp zip. Hãy kiểm tra để chắc rằng tài liệu đó không chứa thông tin cá nhân trước khi xuất.
- **Xuất nhiều kỹ năng** ở đầu trang đưa các kỹ năng bạn đánh dấu vào một tệp zip, mỗi kỹ năng một thư mục. Người nhận thêm tệp zip đó giống như mọi tệp zip kỹ năng khác và có thể chọn cài những kỹ năng nào trong đó.

## Thêm kỹ năng

1. Trong **Cài đặt ▸ Kỹ năng**, nhấn **Thêm**.
2. Chọn **Từ thư mục**, **Từ tệp zip**, **Từ văn bản dán vào** hoặc **Từ liên kết GitHub**. Với văn bản dán vào, hãy dán toàn bộ `SKILL.md` từ dòng `---` đầu tiên rồi nhấn **Xem trước**. Với GitHub, hãy nhập địa chỉ của một kho lưu trữ công khai, `owner/repo` hoặc trang của một kỹ năng trên skills.sh rồi nhấn **Tìm**.
3. Kiểm tra các kỹ năng tìm thấy trong bản xem trước. Bản xem trước cho biết số lượng và kích thước tệp, có tập lệnh hay không, các địa chỉ web trong nội dung, tệp giấy phép và các dòng nên đọc trước khi cài. **Xem nội dung** bên dưới một kỹ năng mở phần văn bản của `SKILL.md` và các tệp văn bản của nó để đọc trước khi cài đặt.
4. Chỉ đánh dấu những kỹ năng muốn cài rồi nhấn **Cài đặt**. Kỹ năng đã cài ở trạng thái bật ngay từ đầu.

Bên dưới bản xem trước luôn có dòng: "Chỉ cài kỹ năng từ nguồn bạn tin cậy. Kỹ năng đưa chỉ dẫn cho AI và có thể chạy tập lệnh trong cửa sổ tác tử." Hãy đọc kỹ một kỹ năng từ nguồn lạ trước khi cài.

- Nếu kỹ năng của tôi đã có một kỹ năng trùng tên, hãy chọn **Thay thế** hoặc **Bỏ qua** trên hàng đó. **Thay thế** giữ nguyên các cài đặt của kỹ năng: bật/tắt, AI tự quyết định / Chỉ khi được gọi và nơi dùng.
- Bạn cũng có thể thả tệp zip của một kỹ năng hoặc tệp `SKILL.md` vào bất kỳ cửa sổ GenOffice nào. **Cài đặt ▸ Kỹ năng** sẽ mở ra với cùng bản xem trước. Một tệp zip được coi là kỹ năng khi `SKILL.md` nằm ở cấp trên cùng của nó hoặc mỗi thư mục cấp trên cùng đều có một tệp như vậy; với mọi tệp zip khác được thả một mình, **Cài đặt ▸ Kỹ năng** hiện "Không tìm thấy kỹ năng nào". Tệp `SKILL.md` chỉ được đưa vào một mình: hãy đóng gói kỹ năng có thêm tệp khác thành zip.
- **Các dòng nên đọc trước khi cài** là những dòng yêu cầu AI bỏ qua các chỉ dẫn trước đó, giấu bạn điều gì đó hoặc nhận chỉ dẫn từ một địa chỉ bên ngoài, và các đường dẫn `../` trỏ ra ngoài thư mục kỹ năng. Mỗi dòng đều cho biết tệp và số dòng. Chúng không ngăn việc cài đặt, và kỹ năng không có những dòng như vậy cũng không vì thế mà an toàn.
- Khi tải xuống từ GitHub, GenOffice chỉ kết nối tới `github.com`, `api.github.com` và `codeload.github.com`, và không gửi bất kỳ dữ liệu đăng nhập nào. Nếu tệp nén quá lớn hoặc không qua được các bước kiểm tra an toàn, sẽ không có gì được cài.
- Trang của một kỹ năng trên skills.sh (`https://skills.sh/owner/repo/skill`) được đọc là kỹ năng đó trong kho GitHub `owner/repo`. GenOffice không kết nối tới skills.sh.
- **Kỹ năng mới** mở một trình soạn thảo trống để bạn tự viết tên, mô tả và hướng dẫn. Ô **Tiêu đề** ở trên cùng nhận tiêu đề bằng ngôn ngữ nào cũng được; tên được điền từ tiêu đề và bạn có thể sửa. Nếu một kỹ năng đang bật từ nguồn khác có cùng tên, bạn sẽ được hỏi trước khi lưu, và khi lưu thì kỹ năng đó bị tắt. Khi tiêu đề không có chữ cái Latinh hay chữ số, tên được điền thành `skill-` kèm vài ký tự. Tên là thứ mà các chương trình khác và lệnh gọi `/` sử dụng nên có thể giữ nguyên.

## Kiểm tra cập nhật

- Với kỹ năng được cài từ GitHub, **Kiểm tra cập nhật** trong menu thêm sẽ tìm nội dung mới. GitHub chỉ được liên hệ khi bạn nhấn vào đó.
- Nếu không có gì thay đổi, sẽ hiện "Đã là bản mới nhất". Nếu có, hãy xem lại các tệp đã thay đổi và bản xem trước, rồi nhấn **Cập nhật**.
- Nếu bạn đã tự sửa kỹ năng sau khi cài, dòng "Những chỉnh sửa của bạn sẽ bị mất" cũng hiện ra.
- Việc cập nhật giữ nguyên trạng thái bật/tắt của kỹ năng, lựa chọn AI tự quyết định / Chỉ khi được gọi và nơi dùng.

## Quay lại phiên bản trước

Khi bạn sửa một kỹ năng của mình, cài một kỹ năng khác cùng tên vào chỗ của nó, hoặc cập nhật nó, phiên bản trước đó được giữ lại. Nó không vào thùng rác.

- **Phiên bản trước** ở cuối **Xem nội dung** hoặc **Chỉnh sửa** liệt kê các phiên bản đã giữ, mới nhất trước, kèm thời điểm, lý do giữ và kích thước của từng phiên bản.
- **Xem khác biệt** cho thấy những dòng nào của `SKILL.md` sẽ trở lại, dòng nào sẽ mất và những tệp khác nào sẽ thay đổi.
- **Quay lại phiên bản này** đặt lại các tệp của phiên bản đó đúng như cũ. Phiên bản hiện tại cũng được giữ lại, nên bạn có thể quay lại. Việc kỹ năng đang bật hay tắt và khi nào được dùng vẫn như bạn đã đặt.
- Các phiên bản đã giữ còn đó cho đến khi bạn xóa. **Xóa** xóa hẳn một phiên bản.
- Các phiên bản nằm trong thư mục `~/.ieumoffice/skill-history`. **Chuyển vào thùng rác** trên một kỹ năng cũng chuyển các phiên bản đã giữ của nó vào thùng rác.

## Gọi kỹ năng trong bảng AI

1. Gõ `/` hoặc `$` ở đầu ô nhập AI hoặc ngay sau một dấu cách. Danh sách các kỹ năng đang bật sẽ hiện ra.
2. Gõ tiếp để thu hẹp danh sách. Ví dụ, `/meet` sẽ tìm ra `meeting-minutes`. Từ trong phần mô tả cũng dùng được, nên `/biên` cũng tìm ra kỹ năng này.
3. Chọn một kỹ năng bằng các phím mũi tên rồi nhấn Enter hoặc Tab. Kỹ năng đó trở thành một thẻ nhỏ phía trên ô nhập.
4. Viết điều bạn muốn rồi gửi. GenOffice sẽ thêm nội dung của kỹ năng vào yêu cầu.

- Trong bảng AI của Excel, `$` chỉ mở danh sách khi nằm ở ngay đầu ô nhập, để không cản trở các địa chỉ ô như `$A$1`.
- Bạn có thể thêm nhiều thẻ nhỏ và bỏ một thẻ bằng ×. Esc chỉ đóng danh sách; nó không dừng một lượt AI đang chạy.
- **Quản lý kỹ năng…** ở cuối danh sách sẽ mở **Cài đặt ▸ Kỹ năng**.
- Các thẻ nhỏ vẫn gắn với tin nhắn bạn đã gửi và trong cuộc trò chuyện đã lưu. Khi bạn mở lại cuộc trò chuyện và gửi tiếp, nội dung hiện tại của kỹ năng sẽ được đọc lại. Kỹ năng đã bị xóa hoặc tắt trong thời gian đó sẽ hiện "Không còn" trên thẻ của nó.
- Nếu phần nội dung kỹ năng gửi kèm quá dài, dòng "Các kỹ năng quá lớn để gửi kèm" sẽ hiện ra và không có gì được gửi.

## Kỹ năng AI tự dùng

- Với các kỹ năng đang bật và đặt là AI tự quyết định, tên và mô tả của chúng được đưa cho AI dưới dạng một danh sách. Khi có kỹ năng phù hợp với yêu cầu, AI lấy nội dung của kỹ năng đó và sử dụng.
- Khi AI dùng một kỹ năng, cuộc trò chuyện sẽ hiện "Đã dùng kỹ năng 〈tên〉".
- AI dựa vào mô tả để quyết định có dùng một kỹ năng hay không. Một mô tả nói rõ khi nào nên dùng kỹ năng sẽ giúp AI chọn đúng.

## Tạo kỹ năng bằng cách nhờ AI

1. Trong bảng AI, hãy nói chẳng hạn như "Lưu việc chúng ta vừa làm thành một kỹ năng" hoặc "Tạo một kỹ năng viết báo cáo theo phong cách của đơn vị mình".
2. AI chọn ra các bước và quy tắc đáng lặp lại rồi hiện một thẻ **Kỹ năng mới**. Những giá trị chỉ dùng cho lần này, như tên và ngày tháng, không được đưa vào hướng dẫn.
3. Kiểm tra và sửa tên, mô tả và hướng dẫn trên thẻ. Tên là thứ danh sách kỹ năng hiển thị và là thứ bạn gõ sau `/`: chữ cái tiếng Anh viết thường, chữ số và dấu gạch nối. Ô **Tiêu đề** phía trên tên dùng để ghi tiêu đề hiện trong danh sách, bằng ngôn ngữ nào cũng được.
4. Nhấn **Lưu**. Kỹ năng mới được thêm vào kỹ năng của tôi ở trạng thái bật và xuất hiện ngay trong danh sách `/`.

- Không có tệp nào được ghi cho đến khi bạn nhấn **Lưu**. Nếu bạn nhấn **Hủy**, cuộc trò chuyện chỉ giữ lại nó dưới dạng "Đề xuất kỹ năng chưa lưu".
- Bạn cũng có thể nhờ sửa một kỹ năng sẵn có, chẳng hạn "Sửa kỹ năng biên bản cuộc họp theo cách chúng ta vẫn làm". Khi đó thẻ có tiêu đề **Sửa kỹ năng**. Một kỹ năng của tôi sẽ bị ghi đè bằng **Thay thế**; kỹ năng có sẵn hoặc kỹ năng từ chương trình khác được lưu thành một bản sao trong kỹ năng của tôi và bản gốc bị tắt.

## Chọn nơi dùng kỹ năng

Kỹ năng chỉ hợp với một loại tài liệu, như trang trí trang chiếu hay sắp xếp bảng tính, có thể chỉ hiện trong bảng AI của trình soạn thảo đó. Danh sách `/` và danh sách kỹ năng AI tự dùng ở các trình soạn thảo khác ngắn lại, nên AI chọn đúng kỹ năng hơn.

- Với kỹ năng của tôi, mở **Chỉnh sửa** và chọn **Mọi trình soạn thảo** hoặc **Chỉ các trình soạn thảo đã chọn** ở **Nơi dùng**. Các trình soạn thảo đã chọn được ghi vào tệp của kỹ năng, nên vẫn đi theo khi bạn xuất kỹ năng hay chuyển sang chương trình khác. **Chỉ các trình soạn thảo đã chọn** bắt đầu khi chưa chọn trình soạn thảo nào; **Chọn tất cả** và **Bỏ chọn tất cả** đổi tất cả cùng lúc.
- Với kỹ năng có sẵn và kỹ năng của chương trình khác, đổi ở **Nơi dùng** trong **Xem nội dung**. Lựa chọn này chỉ lưu trong cài đặt của máy này; tệp của kỹ năng giữ nguyên.
- Kỹ năng không dùng ở mọi trình soạn thảo sẽ ghi rõ trên dòng của nó, ví dụ "Dùng trong: Bản trình bày".
- Khi AI tạo một kỹ năng chỉ hợp với một định dạng, AI đề xuất luôn nơi dùng; nếu không, kỹ năng dùng ở mọi trình soạn thảo. Bạn có thể đổi ở **Nơi dùng** trên thẻ trước khi lưu.
- Hỏi AI ở Trang chủ và cửa sổ tác tử dùng mọi kỹ năng đang bật, bất kể nơi dùng.

## Thêm tài liệu làm mẫu

Khi bạn tạo kỹ năng trong bảng AI của một trình soạn thảo, tài liệu hiện tại có thể được lưu kèm làm mẫu. Đánh dấu **Lưu kèm tài liệu này làm mẫu** trên thẻ, và nút sẽ tách thành hai.

- **Tạo mẫu trống**: một bản sao của tài liệu mở trong thẻ mới, "Xem trước mẫu - 〈tiêu đề〉", và AI trong thẻ đó xóa trống các giá trị đã điền như tên, ngày tháng và thông tin cá nhân. Hãy xem lại thẻ, tự sửa thêm nếu cần, rồi nhấn **Lưu thẻ này làm mẫu**; nội dung của thẻ ở thời điểm đó sẽ trở thành mẫu.
- **Lưu tài liệu như hiện tại**: lưu tài liệu hiện tại làm mẫu mà không thay đổi gì. Nếu tài liệu có phần bạn đã ẩn khỏi AI, nút này bị chặn, để nội dung bị ẩn không lọt nguyên vào mẫu.
- Mẫu được lưu dưới dạng một bản sao của tài liệu bên trong thư mục kỹ năng. Tài liệu gốc không thay đổi.

## Dùng kỹ năng có mẫu

- Kỹ năng có mẫu sẽ hiện **Có mẫu** trong danh sách.
- Gọi nó thành thẻ nhỏ rồi gửi, một bản sao của mẫu sẽ mở ra như một tài liệu mới chưa có tên; AI trong thẻ đó tiếp tục thực hiện yêu cầu của bạn. Bảng ban đầu giữ dòng "Đang làm việc với mẫu trong một thẻ mới" và nút **Đến thẻ**.
- Khi AI tự chọn một kỹ năng có mẫu, sẽ không có thẻ nào mở ra ngay. Thay vào đó, cuộc trò chuyện hiện nút **Mở tài liệu mới từ mẫu này**.
- Khi gọi trong tài liệu đã có nội dung, kỹ năng sẽ hỏi làm ở đâu thay vì mở thẻ ngay. **Làm trong tài liệu này** sửa tài liệu hiện tại theo kỹ năng mà không mở thẻ mới (không mở tệp mẫu). **Tài liệu mới từ mẫu (đính kèm tài liệu này)** mở bản sao của mẫu trong thẻ mới và gửi tài liệu hiện tại cho bảng AI của thẻ đó dưới dạng tệp đính kèm. Để đính kèm, tài liệu hiện tại phải được lưu. Nếu chưa từng lưu hoặc có thay đổi chưa lưu, bảng sẽ báo, và **Mở mà không đính kèm** mở bản sao mà không có nó. Nút hiện ra khi AI tự dùng kỹ năng có mẫu cũng đính kèm tài liệu có nội dung. Trình soạn thảo Markdown và PDF không nhận tệp đính kèm, nên mẫu mở ở đó không được đính kèm gì.
- Thường thì bạn chọn nơi lưu tài liệu mới vào lần lưu đầu tiên. Riêng trình soạn thảo Markdown và HTML vẫn lưu vào thư mục mặc định như trước nay. Bản thân tệp mẫu vẫn giữ nguyên.

## Kỹ năng có tập lệnh

- Trong bảng AI thông thường và trong Hỏi AI ở Trang chủ, tập lệnh của kỹ năng không bao giờ chạy. Chỉ phần văn bản của kỹ năng được gửi tới AI.
- Kỹ năng có tập lệnh sẽ hiện **Có tập lệnh · hoạt động đầy đủ trong cửa sổ tác tử**, và khi thêm nó thành thẻ nhỏ sẽ hiện "Tập lệnh của kỹ năng này không chạy trong cửa sổ AI thông thường". Việc gửi không bị chặn.
- `hangeul-gosu` không hiện nhãn này, và thông báo cũng không hiện trong bảng AI của trình soạn thảo Hangul. Ở đó ứng dụng tự tạo tài liệu bằng Python đi kèm.
- Để dùng cả tập lệnh, hãy gọi kỹ năng trong cửa sổ tác tử. Xem [Chế độ tác tử](help://agent-mode).

## Kỹ năng có sẵn

| Kỹ năng                       | Chức năng                                                                                                                                                                                                                                                                                                                     |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `meeting-minutes`             | Biến ghi chú cuộc họp thành biên bản nêu rõ các quyết định và việc cần làm                                                                                                                                                                                                                                                    |
| `internal-comms`              | Viết thông báo, bản tin, báo cáo tiến độ, câu hỏi thường gặp và các văn bản nội bộ khác                                                                                                                                                                                                                                       |
| `humanizer`                   | Tìm những cách diễn đạt nghe như AI viết và sửa cho tự nhiên                                                                                                                                                                                                                                                                  |
| `copy-editing`                | Rà lại văn bản tiếng Anh bạn đã viết để nó rõ ràng và gọn hơn                                                                                                                                                                                                                                                                 |
| `find-skills`                 | Tìm các kỹ năng bạn cần trong cửa sổ tác tử và đề xuất cài đặt                                                                                                                                                                                                                                                                |
| `administration-report`       | Đưa báo cáo về đúng hướng dẫn của Bộ Nội vụ và An toàn Hàn Quốc: câu diễn đạt, đánh số chuẩn, phông chữ mở được mọi nơi, bảng đơn giản                                                                                                                                                                                        |
| `administration-report-draft` | Viết báo cáo hành chính từ đầu theo định dạng của bộ: các phần, đánh số Ⅰ·1·가, câu diễn đạt, tiêu đề bảng và phông chữ phổ dụng                                                                                                                                                                                              |
| `docx`                        | Chỉ dùng được trong cửa sổ tác tử. Chạy tập lệnh để tạo, sửa và đọc tệp .docx trong thư mục dự án. Python và các gói nó dùng đã có sẵn trong ứng dụng. Một số bước cần PC này cài sẵn chương trình như LibreOffice hoặc pandoc                                                                                                |
| `pptx`                        | Chỉ dùng được trong cửa sổ tác tử. Chạy tập lệnh để tạo, sửa và đọc tệp .pptx trong thư mục dự án. Python và các gói nó dùng đã có sẵn trong ứng dụng. Một số bước cần PC này cài sẵn chương trình như LibreOffice hoặc Poppler                                                                                               |
| `xlsx`                        | Chỉ dùng được trong cửa sổ tác tử. Chạy tập lệnh để tạo và sửa tệp .xlsx trong thư mục dự án và tính lại công thức. Python và các gói nó dùng đã có sẵn trong ứng dụng. Một số bước cần PC này cài sẵn chương trình như LibreOffice                                                                                           |
| `pdf`                         | Chỉ dùng được trong cửa sổ tác tử. Chạy tập lệnh để đọc, gộp và tách tệp .pdf trong thư mục dự án và điền biểu mẫu. Python và các gói nó dùng đã có sẵn trong ứng dụng. Một số bước cần PC này cài sẵn chương trình như Poppler hoặc qpdf                                                                                     |
| `hangeul-gosu`                | Tạo tài liệu Hangul (.hwpx) với bố cục chỉn chu: báo cáo, kế hoạch, công văn, thông báo, bản tin và phiếu học tập. Điền vào biểu mẫu bạn nhận được và kiểm tra câu chữ, số liệu, bản in. Mọi thứ cần thiết đã có sẵn trong ứng dụng nên không phải cài thêm gì                                                                |
| `hwp-document`                | Viết mới tài liệu .hwp hoặc .hwpx từ đầu: chọn bố cục cho báo cáo, kế hoạch, thông báo, công văn hoặc biên bản họp, viết theo văn phong tài liệu rồi kiểm tra kết quả                                                                                                                                                         |
| `hwp-worksheet`               | Tạo phiếu đánh giá thường xuyên, phiếu học tập hoặc bài kiểm tra ngắn trong tài liệu Hangul: câu hỏi gắn với mục tiêu học tập, phương án sai cho thấy những hiểu lầm thường gặp, bố cục A4 có dòng ghi tên và dòng trả lời, cùng trang đáp án giải thích vì sao từng phương án sai                                            |
| `school-documents`            | Soạn văn bản hành chính của trường học trong tài liệu Hangul (tờ trình và công văn, kế hoạch, thư gửi phụ huynh, báo cáo kết quả, biên bản họp): hỏi các dữ kiện cần thiết, để trống giá trị chưa biết bằng ○○, ghi ngày, giờ, số tiền và tài liệu đính kèm theo quy định chính thức và kiểm tra phép tính trong bảng dự toán |
| `mindmap`                     | Dựng sơ đồ tư duy từ một chủ đề hoặc tài liệu: ba đến bảy nhánh chính cân đối, tiêu đề ngắn với chi tiết đặt trong ghi chú, và kiểm tra cấu trúc ở cuối                                                                                                                                                                       |
| `diagram`                     | Vẽ sơ đồ rõ ràng: chọn loại phù hợp, giữ một hướng đi, nhãn ngắn và ít màu, rồi kiểm tra chồng lấn và hình rời rạc                                                                                                                                                                                                            |
| `html-document`               | Tạo tài liệu HTML dễ đọc trên màn hình và gọn gàng khi in: xác định người đọc, độ dài và khổ giấy trước, rồi kiểm tra các trang và nội dung                                                                                                                                                                                   |

`copy-editing` được làm cho văn bản tiếp thị tiếng Anh. `find-skills` chỉ hoạt động trong cửa sổ tác tử. Trong **Xem nội dung** của kỹ năng có sẵn, phần mô tả hiển thị bằng ngôn ngữ giao diện, còn phần hướng dẫn là văn bản đưa cho AI nên hiển thị nguyên văn (tiếng Anh). `docx`, `pptx`, `xlsx` và `pdf` chỉ dùng được trong cửa sổ tác tử; chúng chạy tập lệnh bằng Python và các gói có sẵn trong ứng dụng, và một số bước cần PC này cài sẵn chương trình như LibreOffice, pandoc hoặc Poppler. `hwp-document`, `mindmap`, `diagram` và `html-document` mỗi kỹ năng chỉ dùng trong trình soạn thảo mà nó được viết cho. `hangeul-gosu` tạo tài liệu Hangul trong bảng AI của trình soạn Hangul và trong cửa sổ tác tử. Mọi thứ cần thiết đã có sẵn trong ứng dụng nên không phải cài thêm gì. Các kỹ năng Hangul cũ `hwp-document`, `hwp-worksheet`, `school-documents` và `hwp-official-prose` đã được gộp vào kỹ năng này và không còn hiện trong danh sách; chúng chỉ hiện lại khi ứng dụng không dùng được Python đi kèm. Trong trình soạn Hangul, `administration-report` và `administration-report-draft` cũng nhường chỗ cho kỹ năng này. Đề kiểm tra vẫn làm bằng `hwp-exam-paper`. Nếu bạn tắt hoặc ẩn `hangeul-gosu`, các kỹ năng Hangul cũ và hai kỹ năng hành chính cũng xuất hiện lại trong trình soạn Hangul.

## Trong cửa sổ tác tử

- Cửa sổ tác tử tuân theo cùng cài đặt bật/tắt trong **Cài đặt ▸ Kỹ năng**, và bạn gọi kỹ năng trong ô nhập của nó bằng `/` hoặc `$` theo cùng một cách.
- Các kỹ năng trong `.claude/skills` và `.agents/skills` của thư mục dự án được dùng trong phiên đó mà không cần bật.
- Danh sách kỹ năng được cố định khi phiên bắt đầu. Nếu bạn bật hoặc tắt kỹ năng trong lúc phiên đang chạy, dòng "Kỹ năng đã thay đổi được áp dụng từ phiên tiếp theo" sẽ hiện ra.
- Khi tác tử tạo một kỹ năng, cùng loại thẻ đó sẽ hiện trong cửa sổ. Để chọn mẫu, hãy chọn trong số các tài liệu đang mở ở các thẻ và các tệp trong thư mục dự án.
- Khi tác tử tìm thấy một kỹ năng đáng cài, một đề xuất cài đặt sẽ hiện ra. Hãy mở nó bằng **Mở bản xem trước** và tự nhấn **Cài đặt**; nếu không, sẽ không có gì được cài. Kỹ năng đã cài dùng được từ phiên tiếp theo.

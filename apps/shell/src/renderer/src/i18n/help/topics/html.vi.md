# Trình soạn thảo HTML

Trình soạn thảo HTML mở .html / .htm ở hai chế độ: **Xem trước** (trang đã kết xuất) và **Mã nguồn**.

- **Xem trước**: kết xuất thật; các bảng định kiểu và hình ảnh tương đối được nạp cạnh tệp.
- **Trình kiểm tra xem trước**: nhấp để chọn một phần tử, nhấp đúp để sửa văn bản tại chỗ, xóa bằng thanh công cụ, và hỏi AI về phần đã chọn.
- **Trang chiếu**: trang gồm nhiều trang chiếu có danh sách trang chiếu ở bên trái bản xem trước, do chính trang vẽ; bấm vào một trang chiếu để hiển thị nó. Thao tác sửa làm tải lại bản xem trước sẽ quay về trang chiếu bạn đang xem, và các phím bạn gõ vào chữ của trang chiếu không bao giờ lật trang.
- **Chế độ mã nguồn**: sửa HTML; ctrl+F để tìm, Thay thế tất cả lưu lại đánh dấu đã viết lại.
- **Lưu**: trung thành từng byte (giữ BOM/CRLF/dấu xuống dòng cuối); lưu mà không sửa gì sẽ không ghi lại.
- **Thu phóng**: ctrl+lăn chuột / véo tay để phóng bản xem trước; ctrl+Z bên trong bản xem trước hoàn tác chỉnh sửa gần nhất.
- **Ẩn khỏi AI**: ở chế độ mã nguồn, chuột phải vào vùng chọn — nội dung phần tử, giá trị thuộc tính, chuỗi script — và mô hình thấy chỗ giữ chỗ; trang đã render không bao giờ đổi (chi tiết ở chương bảng AI).

## Sửa trang chiếu

Danh sách trang chiếu bên trái chính là mục lục của bản trình chiếu: mỗi hình thu nhỏ do chính trang vẽ, và trang chiếu đang hiển thị được làm nổi bật trong danh sách.

- **Chuyển giữa các trang chiếu**: nhấp vào một hình thu nhỏ, rồi dùng các phím mũi tên (hoặc Page Up/Page Down, Home/End) để hiện trang chiếu trước, sau, đầu hoặc cuối. Tiêu điểm đi theo danh sách, và danh sách cuộn để hình thu nhỏ hiện tại luôn trong tầm nhìn.
- **Thêm, sao chép và xóa**: nhấp chuột phải vào hình thu nhỏ (hoặc nhấn Shift+F10 hay phím menu) để chọn Trang chiếu mới, Nhân bản, Di chuyển lên, Di chuyển xuống và Xóa. Các thao tác này cũng có phím tắt: Ctrl/Cmd+M hoặc Enter thêm trang chiếu sau trang hiện tại, Ctrl/Cmd+D nhân bản, Delete hoặc Backspace xóa, và Ctrl/Cmd+Shift+mũi tên lên/xuống di chuyển. Bạn cũng có thể kéo hình thu nhỏ đến vị trí mới; một đường kẻ cho biết nó sẽ thả ở đâu, và Escape hủy thao tác kéo. Không thể xóa trang chiếu cuối cùng.
- **Di chuyển trang chiếu đã phóng to**: trang chiếu được vẽ theo kích thước riêng rồi thu lại cho vừa cửa sổ. Sau khi phóng to, hãy cuộn, hoặc giữ Space (hay nút giữa chuột) rồi kéo để di chuyển khung nhìn. Giữ Space hiện con trỏ bàn tay; nhấn nhẹ Space trên trang thường vẫn cuộn xuống như cũ.
- **Sửa chữ và phần tử**: nhấp đúp vào chữ của trang chiếu để sửa tại chỗ; Enter (hoặc Shift+Enter) chèn ngắt dòng (`<br>`). Có thể sao chép, cắt, dán và nhân bản phần tử bằng Ctrl/Cmd+C/X/V/D; khi không chọn gì, nội dung dán sẽ nằm bên trong trang chiếu đang hiển thị. Bảng kiểu mở thành cột bên cạnh trang chiếu nên không bao giờ che nó.
- **Tìm và hoàn tác**: Ctrl/Cmd+F tìm trong mã nguồn và chuyển đến trang chiếu chứa kết quả; đóng tìm kiếm đưa khung nhìn về như cũ. Hoàn tác và làm lại cũng chuyển đến trang chiếu mà chúng đã thay đổi.
- **Ghi chú diễn giả**: dải dưới trang chiếu chứa ghi chú của trang chiếu đang hiển thị. Ghi chú được lưu ở nơi ghi chú riêng của trang (`data-notes` hoặc phần tử `aside.notes`, như bản trình chiếu vốn đã dùng) và được ghi lại khi bạn nhấp ra chỗ khác hoặc nhấn Ctrl/Cmd+Enter. Có thể thu gọn dải và đổi chiều cao từ mép trên.
- **Trình chiếu**: F5 bắt đầu trình chiếu toàn màn hình từ trang chiếu đang hiển thị, Ctrl+F5 hoặc Shift+F5 trình chiếu trong thẻ, còn Escape hoặc F5 kết thúc. Các phím hoạt động ngay mà không cần nhấp vào trang chiếu trước.

## Thanh công cụ

Nhấp vào bất kỳ phần tử nào trong bản xem trước, một thanh công cụ sẽ nổi lên phía trên:

![Thanh công cụ nổi trên một phần tử đang chọn](img/html-toolbar.png)

- **Tệp và lịch sử**: Lưu, Lưu dưới dạng, Hoàn tác, Làm lại, Tìm kiếm; công tắc **Tự động lưu** ghi thay đổi theo định kỳ.
- Chuyển đổi **Xem trước / Mã nguồn**; **Toàn màn hình** hiển thị trang ở chế độ toàn màn hình.
- **Định dạng**: in đậm, in nghiêng, tăng/giảm cỡ chữ; **bảng kiểu** cho phần tử đang chọn (màu sắc và hơn thế).
- **Chèn**: tiêu đề, đoạn văn, bảng, hình ảnh (theo liên kết), và hơn thế.
- **Thao tác hình ảnh** (khi đang chọn một hình ảnh): cắt, **Xóa nền**, thay thế, khóa tỷ lệ khung hình.
- **Thao tác phần tử** (khi chọn một phần tử trong trình kiểm tra xem trước): xóa, nhân bản, di chuyển lên/dưới.
- **Nút AI**: mở bảng AI; có thể hỏi trực tiếp về phần tử đang chọn.

## Xuất

Trình đơn Tệp, tất cả đều cục bộ và đều hỏi lưu kết quả ở đâu:

- **Xuất dưới dạng Word…** và **Xuất dưới dạng PDF…** ghi ra tệp .docx hoặc .pdf thật.
- **Xuất dưới dạng ODT…** ghi một tệp .odt (văn bản OpenDocument) qua cùng phép chuyển đổi với xuất Word; nếu có gì thay đổi hoặc bị bỏ trong quá trình đó, bạn sẽ thấy danh sách và xác nhận trước.
- **Xuất dưới dạng HTML một tệp…** ghi ra một tệp .html duy nhất có nhúng hình ảnh bên trong. Nó không ghi đè tệp bạn đang mở và cho biết có bao nhiêu hình ảnh không nhúng được.

## Chèn khung xương

Với một trang trắng, **Chèn ▸ Chèn khung xương** sẽ ghi ra một tài liệu tối giản ở chế độ tiêu chuẩn:

```html
<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title></title>
  </head>
  <body></body>
</html>
```

Mỗi phần đều có lý do, và vì vậy đây là một lệnh chứ không phải thứ gõ tay:

- **doctype**, nếu không có nó thì bản xem trước chạy ở chế độ quirks, nơi kích thước khung và bố cục bảng tuân theo những quy tắc khác với điều bạn mong đợi;
- **`lang`**, nếu không có nó thì trình đọc màn hình chẳng có ngôn ngữ nào để đọc trang, và trình duyệt sẽ chọn phông chữ cùng công cụ kiểm tra chính tả cho một ngôn ngữ sai;
- **charset**, nếu không có nó thì một trang có văn bản phi chữ Latin có thể hiện ra thành ký tự hỏng.

Thẻ viewport cố ý vắng mặt: nội dung này kết xuất trong một khung làm việc nền, không có khung xem di động nào để nó tác động.

`lang` bám theo ngôn ngữ giao diện của ứng dụng, nên khung xương bạn chèn vào chính là khung mà công cụ của bạn đã được thiết lập cho. Sau đó cứ tùy ý mà sửa.

Mục này chỉ hiện ở chế độ chỉnh sửa, và chỉ khi tài liệu còn trống — đã có nội dung thì không còn gì để chèn khung xương _vào_ nữa.

## Sửa công thức

Nhập trực quan hoặc sửa LaTeX. HTML giữ mã nguồn để chỉnh sửa sau.

Chọn Chèn công thức trên thanh công cụ, dùng ô trực quan, mẫu hoặc LaTeX rồi áp dụng. Nhấp công thức đã lưu trong bản xem trước để sửa. Để chèn cùng dòng, chọn đoạn văn và tắt dòng riêng; công thức sẽ được thêm vào cuối đoạn.

Biểu thức mà trình dàn chữ không xử lý được sẽ không bị mất: công thức vẫn giữ mã LaTeX và hiển thị văn bản thô trên trang, nên có thể mở lại để sửa.

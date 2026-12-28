export default async function ScannerPage({
  params,
}: {
  params: Promise<{ eventId: string }>;
}) {
  const { eventId } = await params;

  return (
    <div>
      <h1 className="h4 fw-bold mb-1">Cổng soát vé QR</h1>
      <p className="small mb-4" style={{ color: "#aaaaaa" }}>
        Sự kiện: <code className="text-white">{eventId}</code> · Cửa sổ soát vé mở trước giờ diễn 60
        phút
      </p>
      <div className="row g-4">
        <div className="col-md-6">
          <div className="p-4" style={{ background: "#191919", border: "1px solid #333333" }}>
            <div
              className="d-flex align-items-center justify-content-center mb-3"
              style={{ minHeight: 240, background: "#080808", border: "1px solid #333333" }}
            >
              <span style={{ color: "#aaaaaa" }}>Khung Camera QR (html5-qrcode)</span>
            </div>
            <p className="small mb-0" style={{ color: "#aaaaaa" }}>
              Hỗ trợ 3 chế độ: Camera trực tiếp, Tải ảnh QR, Nhập mã vé thủ công.
            </p>
          </div>
        </div>
        <div className="col-md-6">
          <div
            className="p-4 bg-white text-dark"
            style={{ minHeight: 240, borderTop: "4px solid #111111" }}
          >
            <h2 className="h6 text-uppercase fw-bold">Sẵn sàng soát vé</h2>
            <p className="small text-secondary mb-0">
              Quét mã QR hoặc nhập mã vé để kiểm tra chữ ký HMAC-SHA256 và cập nhật trạng thái vào
              cửa một lần duy nhất.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

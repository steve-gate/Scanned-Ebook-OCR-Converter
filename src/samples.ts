/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Preset Vietnamese classic literature options for simulated pages
export interface PresetSample {
  id: string;
  title: string;
  author: string;
  content: string[];
}

export const PRESET_SAMPLES: PresetSample[] = [
  {
    id: "demen",
    title: "Dế Mèn Phiêu Lưu Ký",
    author: "Tô Hoài",
    content: [
      "CHƯƠNG I",
      "Tôi sống độc lập từ thuở bé. Ấy là tục lệ lâu đời trong họ dế chúng tôi. Vả lại, mẹ thường bảo chúng tôi rằng: \"Phải biết tự lập mới gầy dựng được cuộc đời oanh liệt sau này.\"",
      "Mới vừa lớn, mẹ đã dắt chúng tôi ra ruộng, chia cho mỗi đứa một hang cỏ xanh tốt để tập sống riêng tư. Tôi bước vào căn nhà mới hân hoan, có giường rơm sực nức mùi cỏ non phơi nắng và một cửa hang nhỏ nhìn thẳng ra khoảng trời lộng gió.",
      "Tôi tự ngắm nghía hai chiếc càng mẫm bóng, những móng chân nhọn hoắt bóng bẩy. Tôi co cẳng lên, đạp phanh phách vào các ngọn cỏ để kiểm tra sức mạnh của đôi giò lực sĩ. Đôi cánh xưa kia ngắn ngủn nay đã dài chiếm hết cả thân mình tôi.",
      "Mỗi khi tôi chuyển động, hai chiếc râu dài ung dung rung rinh, trông tôi thật oai vệ và đĩnh đạc đầy tự tin."
    ]
  },
  {
    id: "truyen_kieu",
    title: "Truyện Kiều (Trích Đoạn)",
    author: "Nguyễn Du",
    content: [
      "KIM VÂN KIỀU TRUYỆN",
      "Trăm năm trong cõi người ta,",
      "Chữ tài chữ mệnh khéo là ghét nhau.",
      "Trải qua một cuộc bể dâu,",
      "Những điều trông thấy mà đau đớn lòng.",
      "Lạ gì bỉ sắc tư phong,",
      "Trời xanh quen thói má hồng đánh ghen.",
      "Cổ nhân có hội hội sen,",
      "Tài hoa chi tử gặp phăng thuở hèn.",
      "Gia tư nghĩ cũng thường thường,",
      "Trung lưu quyết nối nghiệp đường nho gia.",
      "Một trai con thứ rốt lòng,",
      "Vương Quan nối chí học hành rạng danh.",
      "Hai ả tố nga đầu lòng tâm đức,",
      "Thúy Kiều là chị, em là Thúy Vân."
    ]
  },
  {
    id: "thachlam",
    title: "Hai Đứa Trẻ",
    author: "Thạch Lam",
    content: [
      "HAI ĐỨA TRẺ",
      "Tiếng trống thu không trên cái chòi của huyện nhỏ, từng tiếng một vang ra để gọi buổi chiều. Phương tây đỏ rực như lửa cháy và những đám mây hồng như hòn than sắp tàn.",
      "Dãy tre làng trước mặt đen lại và cắt hình rõ rệt trên nền trời chiều u tối.",
      "Liên ngồi yên lặng bên mấy quả thuốc sơn đen; đôi mắt chị bóng tối ngập đầy dần, cái buồn của buổi chiều quê thấm thía vào tâm hồn ngây thơ của chị; Liên không hiểu sao, nhưng chị thấy lòng buồn man mác trước cái giờ khắc của ngày tàn.",
      "\"Về đi thôi, Liên ơi, muộn rồi!\" Tiếng An gọi nhỏ nhẹ kéo chị về thực tại. Dưới chợ, người ta dọn hàng đã vãn. Những rác rưởi vỏ bưởi, vỏ thị rơi vãi ngổn ngang xen lẫn mùi cát mát lạnh."
    ]
  }
];

/**
 * Creates an elegant simulated "scanned page" by rendering text onto an HTML Canvas 
 * with a textured paper look, slight rotation, noisy background, and margins.
 */
export function generateSimulatedScannedPage(sample: PresetSample, pageNum: number): string {
  const canvas = document.createElement("canvas");
  canvas.width = 800;
  canvas.height = 1100;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";

  // 1. Render realistic aged paper texture
  const gradient = ctx.createLinearGradient(0, 0, 800, 1100);
  gradient.addColorStop(0, "#f9f6f0"); // Soft antique white
  gradient.addColorStop(0.5, "#f3eedf"); // Slightly warmer cream
  gradient.addColorStop(1, "#ebdcb9"); // Slightly darker edges (vignette look)
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 800, 1100);

  // Add paper stains/dust
  ctx.fillStyle = "rgba(139, 115, 85, 0.05)";
  for (let i = 0; i < 40; i++) {
    const x = Math.random() * 800;
    const y = Math.random() * 1100;
    const r = Math.random() * 25 + 5;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Add scanner vertical shadow lines/wrinkles
  ctx.fillStyle = "rgba(0, 0, 0, 0.02)";
  for (let i = 0; i < 3; i++) {
    const x = Math.random() * 200 + 300;
    ctx.fillRect(x, 0, Math.random() * 8 + 2, 1100);
  }

  // Add subtle scanner noise grid (faint dither)
  ctx.fillStyle = "rgba(0, 0, 0, 0.01)";
  for (let y = 0; y < 1100; y += 4) {
    if (Math.random() > 0.4) {
      ctx.fillRect(0, y, 800, 1);
    }
  }

  // Save state for rotations to simulate scanning skew
  ctx.save();
  // Rotate slightly to simulate page skew in scanner (e.g., -0.6 to +0.6 degrees)
  const skewAngle = (pageNum % 2 === 0 ? 1 : -1) * 0.0075; // ~0.4 degrees
  ctx.translate(400, 550);
  ctx.rotate(skewAngle);
  ctx.translate(-400, -550);

  // 2. Render Page Header
  ctx.fillStyle = "#3c3836"; // Deep graphite instead of pure black for vintage ink look
  ctx.font = "italic 15px 'Georgia', serif";
  ctx.textAlign = "center";
  ctx.fillText(sample.author + " — " + sample.title, 400, 70);

  // Running line under header
  ctx.strokeStyle = "rgba(60, 56, 54, 0.2)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(120, 85);
  ctx.lineTo(680, 85);
  ctx.stroke();

  // 3. Render Book Page Body Content
  let currentY = 150;
  ctx.textAlign = "left";

  sample.content.forEach((paragraph) => {
    // Determine font type based on whether it is a chapter heading
    const isHeading = paragraph.startsWith("CHƯƠNG") || paragraph === paragraph.toUpperCase();
    
    if (isHeading) {
      ctx.font = "bold 24px 'Georgia', serif";
      ctx.fillStyle = "#1d2021";
      const metrics = ctx.measureText(paragraph);
      // Center heading
      ctx.fillText(paragraph, (800 - metrics.width) / 2, currentY);
      currentY += 45;
    } else {
      ctx.font = "20px 'Georgia', serif";
      ctx.fillStyle = "#282828";
      
      // Word wrap paragraph to margins (left: 120px, right: 680px, width: 560px)
      const words = paragraph.split(" ");
      let line = "";
      const maxWidth = 560;
      const lineHeight = 32;

      // Indent paragraphs for literary book effect
      let isFirstWordOfPara = true;
      let startX = 160; 

      for (let n = 0; n < words.length; n++) {
        const testLine = line + (line ? " " : "") + words[n];
        const metrics = ctx.measureText(testLine);
        const testWidth = metrics.width + (isFirstWordOfPara ? (startX - 120) : 0);
        
        if (testWidth > maxWidth && n > 0) {
          ctx.fillText(line, isFirstWordOfPara ? startX : 120, currentY);
          line = words[n];
          currentY += lineHeight;
          isFirstWordOfPara = false;
        } else {
          line = testLine;
        }
      }
      if (line) {
        ctx.fillText(line, isFirstWordOfPara ? startX : 120, currentY);
        currentY += lineHeight;
      }
      currentY += 25; // Paragraph spacing
    }
  });

  // 4. Page Number
  ctx.font = "16px 'Georgia', serif";
  ctx.fillStyle = "#3c3836";
  ctx.textAlign = "center";
  ctx.fillText(`Trang ${pageNum}`, 400, 1030);

  // Restore rotation
  ctx.restore();

  // Return base64 JPEG with scanner noise qualities
  return canvas.toDataURL("image/jpeg", 0.85);
}

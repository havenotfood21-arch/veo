
import { GoogleGenAI, Type } from "@google/genai";
import { VideoPromptResult, EditStyle } from "../types";

const PROMPT_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    segmentIndex: { type: Type.INTEGER },
    timestamp: { type: Type.STRING },
    visualPrompt: { type: Type.STRING, description: "Mô tả cảnh quay cực kỳ chi tiết, tập trung vào chủ thể, hành động và bối cảnh." },
    style: { type: Type.STRING, description: "Phong cách nghệ thuật đã được yêu cầu." },
    lighting: { type: Type.STRING, description: "Chi tiết ánh sáng phù hợp với phong cách." },
    cameraMovement: { type: Type.STRING, description: "Chi tiết kỹ thuật camera phù hợp với phong cách." },
    mood: { type: Type.STRING, description: "Không khí và cảm xúc chủ đạo của cảnh." },
    subjectAction: { type: Type.STRING, description: "Hành động cụ thể của đối tượng chính." },
    environment: { type: Type.STRING, description: "Mô tả chi tiết môi trường xung quanh." },
    negativePrompt: { type: Type.STRING, description: "Các yếu tố cần tránh." },
    technicalDetails: { type: Type.STRING, description: "Thông số kỹ thuật bổ sung như tốc độ khung hình, hiệu ứng hình ảnh." },
  },
  required: [
    "segmentIndex", 
    "timestamp", 
    "visualPrompt", 
    "style", 
    "lighting", 
    "cameraMovement", 
    "mood", 
    "subjectAction", 
    "environment", 
    "negativePrompt", 
    "technicalDetails"
  ],
};

export const analyzeSegment = async (
  apiKey: string,
  base64Audio: string,
  index: number,
  timestamp: string,
  selectedStyle: EditStyle
): Promise<VideoPromptResult> => {
  const ai = new GoogleGenAI({ apiKey });
  
  const styleFocus = selectedStyle.detailedInstruction 
    ? `YÊU CẦU KỸ THUẬT CHI TIẾT: ${selectedStyle.detailedInstruction}` 
    : `YÊU CẦU PHONG CÁCH: ${selectedStyle.name}`;

  const response = await ai.models.generateContent({
    model: 'gemini-3-flash-preview',
    contents: {
      parts: [
        {
          inlineData: {
            mimeType: 'audio/wav',
            data: base64Audio,
          },
        },
        {
          text: `Bạn là một chuyên gia kịch bản và Prompt Engineer. Phân tích đoạn âm thanh 8 giây (Đoạn ${index}, ${timestamp}). 
          
          ${styleFocus}
          
          Nhiệm vụ:
          1. Lắng nghe cảm xúc và nội dung.
          2. Tạo cấu trúc JSON mô tả hình ảnh hoàn hảo.
          3. Đảm bảo mọi mô tả về ánh sáng, góc máy (như Ken Burns, parallax), và đồ họa chuyển động phải khớp với chỉ dẫn kỹ thuật ở trên.
          4. Nếu là phong cách Tài liệu Nghệ thuật, hãy bao gồm cả các yếu tố Typography (chữ động) và chất liệu giấy trong mô tả.
          5. Mọi nội dung mô tả bằng tiếng Việt.`
        },
      ],
    },
    config: {
      responseMimeType: "application/json",
      responseSchema: PROMPT_SCHEMA,
    },
  });

  const text = response.text;
  if (!text) throw new Error("Không nhận được phản hồi từ AI");
  
  return JSON.parse(text) as VideoPromptResult;
};

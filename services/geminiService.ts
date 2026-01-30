
import { GoogleGenAI, Type } from "@google/genai";
import { VideoPromptResult, EditStyle } from "../types";

const PROMPT_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    segmentIndex: { type: Type.INTEGER },
    timestamp: { type: Type.STRING },
    visualPrompt: { type: Type.STRING, description: "Mô tả cảnh quay cực kỳ chi tiết bằng tiếng Anh (để tương thích các AI tạo video), tập trung vào chủ thể, hành động và bối cảnh." },
    style: { type: Type.STRING, description: "Phong cách nghệ thuật." },
    lighting: { type: Type.STRING, description: "Chi tiết ánh sáng." },
    cameraMovement: { type: Type.STRING, description: "Chi tiết kỹ thuật camera." },
    mood: { type: Type.STRING, description: "Không khí chủ đạo." },
    subjectAction: { type: Type.STRING, description: "Hành động của đối tượng." },
    environment: { type: Type.STRING, description: "Môi trường xung quanh." },
    negativePrompt: { type: Type.STRING, description: "Các yếu tố cần tránh." },
    technicalDetails: { type: Type.STRING, description: "Thông số kỹ thuật bổ sung." },
    vietnameseSummary: { type: Type.STRING, description: "Tóm tắt nội dung cảnh quay bằng tiếng Việt cho người dùng." }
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
    "technicalDetails",
    "vietnameseSummary"
  ],
};

export const analyzeSegment = async (
  apiKey: string,
  base64Audio: string,
  index: number,
  timestamp: string,
  selectedStyle: EditStyle
): Promise<VideoPromptResult & { vietnameseSummary: string }> => {
  const ai = new GoogleGenAI({ apiKey });
  
  const styleFocus = selectedStyle.detailedInstruction 
    ? `TECHNICAL STYLE REQUIREMENTS: ${selectedStyle.detailedInstruction}` 
    : `STYLE: ${selectedStyle.name}`;

  const response = await ai.models.generateContent({
    model: 'gemini-3-pro-preview',
    contents: {
      parts: [
        {
          inlineData: {
            mimeType: 'audio/wav',
            data: base64Audio,
          },
        },
        {
          text: `You are an expert Film Director and Prompt Engineer for AI Video models like Sora, Kling, and Runway. 
          Analyze this 8-second audio segment (Segment #${index}, ${timestamp}). 
          
          ${styleFocus}
          
          TASK:
          1. Listen to the voice, emotion, and narrative.
          2. Create a highly detailed visual prompt in ENGLISH (optimized for AI video generation).
          3. Ensure the visual matches the mood and rhythm of the speech.
          4. Include lighting, camera angles, and textures consistent with the style.
          5. Provide a brief Vietnamese summary of what the scene looks like for the user.
          6. Output in JSON format.`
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
  
  return JSON.parse(text);
};

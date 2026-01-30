
import { GoogleGenAI, Type } from "@google/genai";
import { VideoPromptResult, EditStyle } from "../types";

const PROMPT_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    segmentIndex: { type: Type.INTEGER },
    timestamp: { type: Type.STRING },
    visualPrompt: { type: Type.STRING, description: "Highly detailed visual prompt in English for AI video generation (Runway, Sora, Kling)." },
    style: { type: Type.STRING },
    lighting: { type: Type.STRING },
    cameraMovement: { type: Type.STRING },
    mood: { type: Type.STRING },
    subjectAction: { type: Type.STRING },
    environment: { type: Type.STRING },
    negativePrompt: { type: Type.STRING },
    technicalDetails: { type: Type.STRING },
    vietnameseSummary: { type: Type.STRING, description: "Tóm tắt cảnh quay bằng tiếng Việt cho người dùng." }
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
  base64Audio: string,
  index: number,
  timestamp: string,
  selectedStyle: EditStyle
): Promise<VideoPromptResult & { vietnameseSummary: string }> => {
  // Always create a new instance to ensure freshest environment state
  const ai = new GoogleGenAI({ apiKey: process.env.API_KEY as string });
  
  const styleFocus = selectedStyle.detailedInstruction 
    ? `TECHNICAL STYLE: ${selectedStyle.detailedInstruction}` 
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
          text: `You are a World-Class Film Director. Analyze this 8-second audio (Segment #${index}, ${timestamp}).
          
          ${styleFocus}
          
          TASK:
          1. Extract the core emotion and narrative from the voice.
          2. Create a dense, descriptive visual prompt in ENGLISH.
          3. Provide a clear VIETNAMESE summary for the user.
          4. Output strictly in JSON format.`
        },
      ],
    },
    config: {
      responseMimeType: "application/json",
      responseSchema: PROMPT_SCHEMA,
    },
  });

  const text = response.text;
  if (!text) throw new Error("No response from AI");
  
  return JSON.parse(text);
};

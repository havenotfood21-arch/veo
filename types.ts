
export interface AudioSegment {
  id: string;
  startTime: number;
  endTime: number;
  audioBlob: Blob;
  base64Data: string;
  status: 'pending' | 'processing' | 'completed' | 'error';
  promptData?: VideoPromptResult;
  error?: string;
  usedKey?: string;
}

export interface ApiKeyInfo {
  id: string;
  key: string;
  status: 'active' | 'exhausted' | 'cooldown' | 'invalid';
  useCount: number;
  cooldownUntil?: number; // Timestamp khi key hết thời gian nghỉ
}

export interface VideoPromptResult {
  segmentIndex: number;
  timestamp: string;
  visualPrompt: string;
  style: string;
  lighting: string;
  cameraMovement: string;
  mood: string;
  subjectAction: string;
  environment: string;
  negativePrompt: string;
  technicalDetails: string;
}

export interface ProcessingState {
  isSplitting: boolean;
  isAnalyzing: boolean;
  progress: number;
  totalSegments: number;
  completedSegments: number;
}

export interface EditStyle {
  id: string;
  name: string;
  description: string;
  icon: string;
  detailedInstruction?: string;
}

export const VIDEO_STYLES: EditStyle[] = [
  { 
    id: 'modern_doc', 
    name: 'Tài liệu Nghệ thuật', 
    description: 'Phong cách tài liệu hiện đại, chữ động, tông màu trắng đen & sepia, đồ họa tối giản.', 
    icon: '📖',
    detailedInstruction: `Documentary-style video, cinematic, minimalist motion graphics, dynamic typography, black and white and muted sepia tones, subtle paper texture overlay, sophisticated sound design, smooth camera movements, clean and sharp focus. Elements: Isolated subject in focus, parallax, animated text reveals, geometric shapes and lines, archival photographs with grain, Ken Burns effect, fast-paced controlled editing.`
  },
  { id: 'cinematic', name: 'Điện Ảnh', description: 'Màu sắc sâu, ánh sáng kịch tính, góc quay chuyên nghiệp.', icon: '🎬' },
  { id: 'anime', name: 'Anime / Manga', description: 'Phong cách hoạt hình Nhật Bản, màu sắc rực rỡ.', icon: '⛩️' },
  { id: 'cyberpunk', name: 'Cyberpunk', description: 'Tương lai viễn tưởng, đèn neon, không khí u tối.', icon: '🌃' },
  { id: 'vintage', name: 'Hoài Cổ', description: 'Phim 8mm/16mm, nhiễu hạt, màu sắc thập niên cũ.', icon: '📽️' },
  { id: '3d_animation', name: 'Hoạt Hình 3D', description: 'Phong cách Pixar/Disney, chi tiết mịn màng.', icon: '🧸' },
  { id: 'horror', name: 'Kinh Dị', description: 'U ám, mờ ảo, tạo cảm giác hồi hộp.', icon: '👻' },
  { id: 'epic_fantasy', name: 'Sử Thi', description: 'Cảnh quan hùng vĩ, kỳ ảo, thần thoại.', icon: '🐉' }
];


import React, { useState, useRef } from 'react';
import { splitAudio } from './services/audioService';
import { analyzeSegment } from './services/geminiService';
import { AudioSegment, ProcessingState, VIDEO_STYLES, EditStyle } from './types';
import { 
  CloudArrowUpIcon, 
  SparklesIcon, 
  ArrowDownTrayIcon,
  ExclamationCircleIcon,
  ClockIcon,
  DocumentDuplicateIcon,
  SwatchIcon,
  StopIcon,
  BoltIcon,
  SpeakerWaveIcon,
  PlayIcon,
  ArrowPathIcon,
  CheckBadgeIcon
} from '@heroicons/react/24/outline';

export default function App() {
  const [file, setFile] = useState<File | null>(null);
  const [selectedStyle, setSelectedStyle] = useState<EditStyle>(VIDEO_STYLES[0]);
  const [segments, setSegments] = useState<AudioSegment[]>([]);
  const [processing, setProcessing] = useState<ProcessingState>({
    isSplitting: false,
    isAnalyzing: false,
    progress: 0,
    totalSegments: 0,
    completedSegments: 0,
  });
  const [error, setError] = useState<string | null>(null);
  
  const fileInputRef = useRef<HTMLInputElement>(null);
  const stopRef = useRef<boolean>(false);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFile = e.target.files?.[0];
    if (selectedFile) {
      setFile(selectedFile);
      setSegments([]);
      setError(null);
      stopRef.current = false;
    }
  };

  const handleStop = () => {
    stopRef.current = true;
    setProcessing(prev => ({ ...prev, isAnalyzing: false, isSplitting: false }));
  };

  const processAudio = async () => {
    if (!file) return;

    try {
      stopRef.current = false;
      setError(null);
      setProcessing(prev => ({ ...prev, isSplitting: true, progress: 0 }));
      
      const splitSegments = await splitAudio(file, 8);
      
      if (stopRef.current) {
        setProcessing(prev => ({ ...prev, isSplitting: false }));
        return;
      }

      setSegments(splitSegments);
      setProcessing(prev => ({ 
        ...prev, 
        isSplitting: false, 
        isAnalyzing: true, 
        totalSegments: splitSegments.length,
        completedSegments: 0 
      }));

      const queue = [...splitSegments.map((s, i) => ({ s, i }))];
      let completedCount = 0;
      const CONCURRENCY = 2; // Process 2 segments at a time for stability

      const runWorker = async () => {
        while (queue.length > 0 && !stopRef.current) {
          const item = queue.shift();
          if (!item) break;
          const { s, i } = item;
          let retryCount = 0;
          let success = false;

          while (!success && retryCount < 3 && !stopRef.current) {
            try {
              setSegments(prev => {
                const updated = [...prev];
                updated[i] = { ...updated[i], status: 'processing' };
                return updated;
              });

              const timestampLabel = `${Math.floor(s.startTime)}s - ${Math.floor(s.endTime)}s`;
              const promptData = await analyzeSegment(s.base64Data, i + 1, timestampLabel, selectedStyle);

              if (stopRef.current) break;

              setSegments(prev => {
                const newSegments = [...prev];
                newSegments[i] = { ...newSegments[i], status: 'completed', promptData };
                return newSegments;
              });
              success = true;
              completedCount++;
              setProcessing(prev => ({ 
                ...prev, 
                completedSegments: completedCount,
                progress: (completedCount / splitSegments.length) * 100 
              }));
            } catch (err: any) {
              retryCount++;
              if (err.message?.includes('429')) {
                // Rate limited, wait longer
                await new Promise(resolve => setTimeout(resolve, 5000 * retryCount));
              } else {
                await new Promise(resolve => setTimeout(resolve, 2000));
              }
              if (retryCount >= 3) {
                setSegments(prev => {
                  const updated = [...prev];
                  updated[i] = { ...updated[i], status: 'error', error: "Lỗi kết nối API" };
                  return updated;
                });
              }
            }
          }
        }
      };

      const workers = Array.from({ length: Math.min(CONCURRENCY, splitSegments.length) }, () => runWorker());
      await Promise.all(workers);
      setProcessing(prev => ({ ...prev, isAnalyzing: false }));
    } catch (err: any) {
      setError(err.message || 'Lỗi hệ thống trong quá trình xử lý');
      setProcessing(prev => ({ ...prev, isSplitting: false, isAnalyzing: false }));
    }
  };

  const playSegment = (blob: Blob) => {
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    audio.play();
    audio.onended = () => URL.revokeObjectURL(url);
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
  };

  const downloadJson = () => {
    const output = segments.filter(s => s.status === 'completed' && s.promptData).map(s => s.promptData);
    const blob = new Blob([JSON.stringify(output, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `vprompt-${file?.name.split('.')[0] || 'export'}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#0b0f1a] text-slate-200">
      <header className="border-b border-slate-800/60 bg-slate-900/40 backdrop-blur-xl sticky top-0 z-20 px-6 py-4">
        <div className="max-w-7xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-4">
            <div className="p-2.5 bg-gradient-to-br from-indigo-600 to-purple-600 rounded-xl shadow-lg shadow-indigo-500/20">
              <SparklesIcon className="w-6 h-6 text-white" />
            </div>
            <div>
              <h1 className="text-xl font-black text-white tracking-tighter uppercase italic">V-Prompt Studio</h1>
              <p className="text-[10px] font-bold text-slate-500 mt-1 uppercase tracking-widest flex items-center gap-1">
                <SpeakerWaveIcon className="w-3 h-3" /> Audio to Cinematic Prompts
              </p>
            </div>
          </div>
          
          <div className="flex items-center gap-3">
            {segments.some(s => s.status === 'completed') && (
              <button 
                onClick={downloadJson} 
                className="bg-white hover:bg-slate-100 text-slate-900 px-5 py-2 rounded-xl font-bold shadow-lg transition-all active:scale-95 flex items-center gap-2"
              >
                <ArrowDownTrayIcon className="w-5 h-5" /> 
                <span className="hidden sm:inline text-xs">Export All</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl mx-auto w-full p-6 space-y-8">
        {error && (
          <div className="bg-red-900/20 border border-red-500/30 p-4 rounded-2xl flex items-center gap-3 text-red-400 text-sm animate-shake">
            <ExclamationCircleIcon className="w-6 h-6" />
            <p className="font-bold">{error}</p>
          </div>
        )}

        {(processing.isAnalyzing || processing.isSplitting) && (
          <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-5 sticky top-24 z-10 backdrop-blur-md shadow-2xl">
            <div className="flex justify-between items-center mb-3">
              <span className="text-xs font-black uppercase tracking-widest text-indigo-400 flex items-center gap-2">
                <ArrowPathIcon className="w-4 h-4 animate-spin" /> 
                {processing.isSplitting ? 'Đang tách audio...' : `Đang phân tích: ${processing.completedSegments}/${processing.totalSegments}`}
              </span>
              <span className="text-xs font-mono text-slate-500">{Math.round(processing.progress)}%</span>
            </div>
            <div className="w-full bg-slate-800 h-2 rounded-full overflow-hidden">
              <div 
                className="h-full bg-gradient-to-r from-indigo-500 to-purple-500 transition-all duration-700 shadow-[0_0_15px_rgba(99,102,241,0.5)]"
                style={{ width: `${processing.progress}%` }}
              ></div>
            </div>
          </div>
        )}

        <div className="bg-gradient-to-br from-slate-900 to-[#121624] border border-slate-800/80 rounded-[2.5rem] p-8 shadow-2xl space-y-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <div className="lg:col-span-7 space-y-5">
              <label className="text-[10px] font-black text-slate-500 uppercase tracking-[0.2em] flex items-center gap-2"><SwatchIcon className="w-4 h-4" /> 1. Chọn phong cách</label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {VIDEO_STYLES.map((style) => (
                  <button 
                    key={style.id} 
                    disabled={processing.isAnalyzing} 
                    onClick={() => setSelectedStyle(style)} 
                    className={`group relative p-4 rounded-2xl border flex flex-col items-center gap-2 transition-all duration-300 ${
                      selectedStyle.id === style.id 
                        ? 'bg-indigo-600 border-indigo-400 text-white shadow-lg shadow-indigo-600/30' 
                        : 'bg-slate-800/40 border-slate-700 text-slate-400 hover:border-slate-500'
                    }`}
                  >
                    <span className="text-2xl">{style.icon}</span>
                    <span className="text-[10px] font-black uppercase text-center leading-tight">{style.name}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="lg:col-span-5 space-y-5">
              <label className="text-[10px] font-black text-slate-500 uppercase tracking-[0.2em] flex items-center gap-2"><CloudArrowUpIcon className="w-4 h-4" /> 2. Tải âm thanh</label>
              <div className="flex flex-col gap-4">
                <div 
                  onClick={() => !processing.isAnalyzing && fileInputRef.current?.click()} 
                  className={`relative group flex flex-col items-center justify-center border-2 border-dashed rounded-[2rem] p-6 cursor-pointer transition-all duration-300 ${
                    file ? 'border-indigo-500 bg-indigo-500/5' : 'border-slate-700 hover:border-indigo-500/50 bg-slate-800/20'
                  } ${processing.isAnalyzing ? 'opacity-50 cursor-not-allowed' : ''}`}
                >
                  <CloudArrowUpIcon className="w-8 h-8 text-indigo-400 mb-2" />
                  <div className="text-center">
                    <p className="font-bold text-sm text-white max-w-xs truncate">{file ? file.name : 'Chọn audio file'}</p>
                    <p className="text-[9px] text-slate-500 mt-1 uppercase font-black">MP3 / WAV / M4A</p>
                  </div>
                  <input type="file" ref={fileInputRef} onChange={handleFileChange} accept="audio/*" className="hidden" />
                </div>
                
                <div className="flex gap-3">
                  <button 
                    disabled={!file || processing.isAnalyzing} 
                    onClick={processAudio} 
                    className={`flex-1 py-4 rounded-2xl font-black text-xs tracking-widest transition-all flex items-center justify-center gap-3 ${
                      !file || processing.isAnalyzing ? 'bg-slate-800 text-slate-600' : 'bg-gradient-to-r from-indigo-600 to-purple-600 text-white shadow-xl active:scale-95'
                    }`}
                  >
                    <BoltIcon className="w-5 h-5" /> BẮT ĐẦU
                  </button>
                  {processing.isAnalyzing && (
                    <button onClick={handleStop} className="px-5 py-4 rounded-2xl bg-red-600 hover:bg-red-500 text-white shadow-xl transition-all active:scale-95">
                      <StopIcon className="w-6 h-6" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pb-20">
          {segments.map((s, idx) => (
            <div 
              key={s.id} 
              className={`group bg-[#161b2a] border rounded-3xl p-6 transition-all duration-500 ${
                s.status === 'completed' 
                  ? 'border-emerald-500/20' 
                  : s.status === 'processing' 
                  ? 'border-indigo-500/50 ring-1 ring-indigo-500/20' 
                  : 'border-slate-800'
              }`}
            >
              <div className="flex justify-between items-center mb-4">
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-lg bg-slate-800 flex items-center justify-center text-[10px] font-black text-indigo-400 border border-slate-700">
                    {idx + 1}
                  </div>
                  <p className="text-xs font-mono text-slate-400">{Math.floor(s.startTime)}s - {Math.floor(s.endTime)}s</p>
                </div>
                <div className="flex items-center gap-2">
                  <button 
                    onClick={() => playSegment(s.audioBlob)} 
                    className="p-2 rounded-lg bg-slate-800 text-slate-400 hover:text-white transition-all"
                  >
                    <PlayIcon className="w-4 h-4" />
                  </button>
                  {s.status === 'completed' && (
                    <button 
                      onClick={() => copyToClipboard(s.promptData?.visualPrompt || '')} 
                      className="p-2 rounded-lg bg-slate-800 text-slate-400 hover:text-white transition-all"
                    >
                      <DocumentDuplicateIcon className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              {s.promptData ? (
                <div className="space-y-4 animate-fade-in">
                  <div className="bg-slate-900/60 p-4 rounded-2xl border border-slate-800 text-xs text-slate-200 leading-relaxed italic">
                    {s.promptData.visualPrompt}
                  </div>
                  <div className="flex items-start gap-2 bg-emerald-500/5 p-3 rounded-xl border border-emerald-500/10">
                    <CheckBadgeIcon className="w-4 h-4 text-emerald-400 shrink-0" />
                    <p className="text-[11px] text-slate-300">
                      {(s.promptData as any).vietnameseSummary}
                    </p>
                  </div>
                </div>
              ) : s.status === 'processing' ? (
                <div className="py-12 flex flex-col items-center justify-center gap-3">
                  <ArrowPathIcon className="w-8 h-8 text-indigo-500 animate-spin" />
                  <p className="text-[10px] font-black text-indigo-400 uppercase tracking-widest">Đang phân tích...</p>
                </div>
              ) : s.status === 'error' ? (
                <div className="py-12 text-center">
                  <ExclamationCircleIcon className="w-8 h-8 text-red-500 mx-auto mb-2" />
                  <p className="text-[10px] text-red-400 font-bold uppercase">{s.error}</p>
                </div>
              ) : (
                <div className="py-12 flex flex-col items-center justify-center opacity-10">
                  <ClockIcon className="w-8 h-8" />
                </div>
              )}
            </div>
          ))}
          
          {segments.length === 0 && !processing.isSplitting && (
            <div className="col-span-full border-2 border-dashed border-slate-800 rounded-[3rem] py-32 flex flex-col items-center justify-center text-slate-700 bg-slate-900/5">
              <SpeakerWaveIcon className="w-16 h-16 mb-4 opacity-20" />
              <p className="text-xs font-black uppercase tracking-widest opacity-30">Hãy tải file lên để bắt đầu</p>
            </div>
          )}
        </div>
      </main>

      <footer className="fixed bottom-0 w-full bg-slate-900/80 backdrop-blur-md border-t border-slate-800 py-2 text-center z-30">
        <p className="text-[8px] text-slate-600 font-bold uppercase tracking-[0.3em]">
          Powered by Gemini 3 Pro • Built for AI Cinematography
        </p>
      </footer>
    </div>
  );
}

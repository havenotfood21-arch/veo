
import React, { useState, useRef, useEffect } from 'react';
import { splitAudio } from './services/audioService';
import { analyzeSegment } from './services/geminiService';
import { AudioSegment, ProcessingState, VIDEO_STYLES, EditStyle, ApiKeyInfo } from './types';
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
  KeyIcon,
  PlusIcon,
  TrashIcon,
  ShieldCheckIcon,
  NoSymbolIcon,
  ArrowPathIcon,
  PlayIcon,
  SpeakerWaveIcon
} from '@heroicons/react/24/outline';

const LOCAL_STORAGE_KEYS = 'vprompt_api_keys_v2';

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
  const [apiKeys, setApiKeys] = useState<ApiKeyInfo[]>([]);
  const [newKeyInput, setNewKeyInput] = useState('');
  const [showKeyManager, setShowKeyManager] = useState(false);
  const [isWaitingForKeys, setIsWaitingForKeys] = useState(false);
  
  const fileInputRef = useRef<HTMLInputElement>(null);
  const stopRef = useRef<boolean>(false);
  const apiKeysRef = useRef<ApiKeyInfo[]>([]);

  useEffect(() => {
    apiKeysRef.current = apiKeys;
    localStorage.setItem(LOCAL_STORAGE_KEYS, JSON.stringify(apiKeys));
  }, [apiKeys]);

  useEffect(() => {
    const saved = localStorage.getItem(LOCAL_STORAGE_KEYS);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        const cleaned = parsed.map((k: ApiKeyInfo) => ({ ...k, status: k.status === 'cooldown' ? 'active' : k.status }));
        setApiKeys(cleaned);
        apiKeysRef.current = cleaned;
      } catch (e) {
        console.error("Failed to load keys", e);
      }
    }
  }, []);

  useEffect(() => {
    const interval = setInterval(() => {
      const now = Date.now();
      let hasChange = false;
      const updatedKeys = apiKeysRef.current.map(k => {
        if (k.status === 'cooldown' && k.cooldownUntil && now >= k.cooldownUntil) {
          hasChange = true;
          return { ...k, status: 'active' as const, cooldownUntil: undefined };
        }
        return k;
      });

      if (hasChange) {
        setApiKeys(updatedKeys);
      }
    }, 2000);
    return () => clearInterval(interval);
  }, []);

  const addApiKey = () => {
    if (!newKeyInput.trim()) return;
    const newKey: ApiKeyInfo = {
      id: Math.random().toString(36).substr(2, 9),
      key: newKeyInput.trim(),
      status: 'active',
      useCount: 0
    };
    setApiKeys(prev => [...prev, newKey]);
    setNewKeyInput('');
    setIsWaitingForKeys(false);
  };

  const removeApiKey = (id: string) => {
    setApiKeys(prev => prev.filter(k => k.id !== id));
  };

  const markKeyCooldown = (id: string) => {
    setApiKeys(prev => prev.map(k => 
      k.id === id ? { 
        ...k, 
        status: 'cooldown' as const, 
        cooldownUntil: Date.now() + 60000 
      } : k
    ));
  };

  const markKeyExhausted = (id: string) => {
    setApiKeys(prev => prev.map(k => k.id === id ? { ...k, status: 'exhausted' as const } : k));
  };

  const incrementKeyCount = (id: string) => {
    setApiKeys(prev => prev.map(k => k.id === id ? { ...k, useCount: k.useCount + 1 } : k));
  };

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
    setIsWaitingForKeys(false);
  };

  const getNextAvailableKey = () => {
    const activeKeys = apiKeysRef.current.filter(k => k.status === 'active');
    if (activeKeys.length === 0) return null;
    return activeKeys[Math.floor(Math.random() * activeKeys.length)];
  };

  const processAudio = async () => {
    if (!file) return;
    if (apiKeysRef.current.filter(k => k.status === 'active').length === 0) {
      setError("Cần ít nhất 1 Key 'Sẵn sàng'.");
      setShowKeyManager(true);
      return;
    }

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
      const CONCURRENCY = 2; // Giảm để ổn định hơn với Gemini 3 Pro

      const runWorker = async () => {
        while (queue.length > 0 && !stopRef.current) {
          const item = queue.shift();
          if (!item) break;
          const { s, i } = item;
          let success = false;

          while (!success && !stopRef.current) {
            const currentApiKey = getNextAvailableKey();
            if (!currentApiKey) {
              setIsWaitingForKeys(true);
              await new Promise(resolve => setTimeout(resolve, 3000));
              continue; 
            }
            setIsWaitingForKeys(false);

            try {
              setSegments(prev => {
                const updated = [...prev];
                updated[i] = { ...updated[i], status: 'processing', usedKey: `***${currentApiKey.key.slice(-4)}` };
                return updated;
              });

              const timestampLabel = `${Math.floor(s.startTime)}s - ${Math.floor(s.endTime)}s`;
              const promptData = await analyzeSegment(currentApiKey.key, s.base64Data, i + 1, timestampLabel, selectedStyle);

              if (stopRef.current) break;

              incrementKeyCount(currentApiKey.id);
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
              const msg = err.message || '';
              if (msg.includes('429')) {
                markKeyCooldown(currentApiKey.id);
                await new Promise(resolve => setTimeout(resolve, 1000));
              } else if (msg.includes('quota')) {
                markKeyExhausted(currentApiKey.id);
              } else {
                console.error("Lỗi API:", err);
                await new Promise(resolve => setTimeout(resolve, 5000));
              }
            }
          }
        }
      };

      const workers = Array.from({ length: Math.min(CONCURRENCY, splitSegments.length) }, () => runWorker());
      await Promise.all(workers);
      setProcessing(prev => ({ ...prev, isAnalyzing: false }));
      setIsWaitingForKeys(false);
    } catch (err: any) {
      setError(err.message || 'Lỗi hệ thống');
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
    a.download = `prompts-${file?.name.split('.')[0] || 'studio'}.json`;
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
                <SpeakerWaveIcon className="w-3 h-3" /> Voice to Cinematic Prompt
              </p>
            </div>
          </div>
          
          <div className="flex items-center gap-3">
            <button
              onClick={() => setShowKeyManager(!showKeyManager)}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-bold transition-all border ${
                showKeyManager ? 'bg-indigo-600 border-indigo-400 text-white' : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
              }`}
            >
              <KeyIcon className="w-5 h-5" />
              <span className="hidden sm:inline">Keys ({apiKeys.filter(k => k.status === 'active').length})</span>
            </button>
            {segments.some(s => s.status === 'completed') && (
              <button onClick={downloadJson} className="bg-white hover:bg-slate-100 text-slate-900 px-5 py-2 rounded-xl font-bold shadow-lg transition-all active:scale-95 flex items-center gap-2">
                <ArrowDownTrayIcon className="w-5 h-5" /> <span className="hidden sm:inline">Export JSON</span>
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
                {isWaitingForKeys ? (
                  <><ClockIcon className="w-4 h-4 animate-pulse text-amber-500" /> <span className="text-amber-500">Đang chờ Key nghỉ (60s)...</span></>
                ) : (
                  <><ArrowPathIcon className="w-4 h-4 animate-spin" /> {processing.isSplitting ? 'Đang tách audio...' : `Đang phân tích: ${processing.completedSegments}/${processing.totalSegments} đoạn`}</>
                )}
              </span>
              <span className="text-xs font-mono text-slate-500">{Math.round(processing.progress)}%</span>
            </div>
            <div className="w-full bg-slate-800 h-2.5 rounded-full overflow-hidden">
              <div 
                className={`h-full transition-all duration-700 ${isWaitingForKeys ? 'bg-amber-500 animate-pulse' : 'bg-gradient-to-r from-indigo-500 to-purple-500 shadow-[0_0_15px_rgba(99,102,241,0.5)]'}`}
                style={{ width: `${processing.progress}%` }}
              ></div>
            </div>
          </div>
        )}

        {showKeyManager && (
          <div className="bg-slate-900/95 border border-indigo-500/30 rounded-3xl p-6 shadow-2xl space-y-6 animate-fade-in">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold flex items-center gap-2 text-white">
                <ShieldCheckIcon className="w-6 h-6 text-indigo-400" /> Quản lý API Keys
              </h3>
              <p className="text-[10px] text-slate-500 uppercase tracking-tighter">Sử dụng Google AI Studio (Gemini 3 Pro) để có chất lượng tốt nhất.</p>
            </div>
            
            <div className="flex gap-3">
              <input type="password" value={newKeyInput} onChange={(e) => setNewKeyInput(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addApiKey()} placeholder="Nhập API Key mới..." className="flex-1 bg-slate-800 border border-slate-700 rounded-xl px-4 py-3 text-sm text-white focus:ring-2 focus:ring-indigo-500/50 outline-none transition-all" />
              <button onClick={addApiKey} className="bg-indigo-600 hover:bg-indigo-500 text-white px-6 py-3 rounded-xl font-bold flex items-center gap-2"><PlusIcon className="w-5 h-5" /> Thêm</button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 max-h-64 overflow-y-auto pr-2">
              {apiKeys.map(k => (
                <div key={k.id} className={`p-4 rounded-2xl border flex items-center justify-between transition-all ${
                  k.status === 'active' ? 'bg-slate-800/40 border-slate-700' : k.status === 'cooldown' ? 'bg-amber-900/10 border-amber-500/30' : 'bg-red-900/10 border-red-900/30'
                }`}>
                  <div className="flex items-center gap-3">
                    <div className={`p-2 rounded-lg ${k.status === 'active' ? 'bg-emerald-500/10 text-emerald-400' : k.status === 'cooldown' ? 'bg-amber-500/10 text-amber-500' : 'bg-red-500/10 text-red-400'}`}>
                      {k.status === 'active' ? <ShieldCheckIcon className="w-5 h-5" /> : k.status === 'cooldown' ? <ClockIcon className="w-5 h-5 animate-pulse" /> : <NoSymbolIcon className="w-5 h-5" />}
                    </div>
                    <div>
                      <p className="text-xs font-mono text-slate-300">****{k.key.slice(-6)}</p>
                      <p className="text-[9px] text-slate-500 uppercase font-black">
                        {k.status === 'active' ? 'Sẵn sàng' : k.status === 'cooldown' ? 'Nghỉ ngơi' : 'Hết hạn'} • {k.useCount} lượt
                      </p>
                    </div>
                  </div>
                  <button onClick={() => removeApiKey(k.id)} className="p-2 text-slate-500 hover:text-red-400"><TrashIcon className="w-5 h-5" /></button>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="bg-gradient-to-br from-slate-900 to-[#121624] border border-slate-800/80 rounded-[2.5rem] p-8 shadow-2xl space-y-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <div className="lg:col-span-7 space-y-5">
              <label className="text-[10px] font-black text-slate-500 uppercase tracking-[0.2em] flex items-center gap-2"><SwatchIcon className="w-4 h-4" /> 1. Chọn phong cách hình ảnh</label>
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
                    <span className="text-3xl transform group-hover:scale-110 transition-transform">{style.icon}</span>
                    <span className="text-[10px] font-black uppercase text-center leading-tight">{style.name}</span>
                    {selectedStyle.id === style.id && <div className="absolute -top-1 -right-1 w-3 h-3 bg-white rounded-full border-2 border-indigo-600 animate-pulse"></div>}
                  </button>
                ))}
              </div>
            </div>

            <div className="lg:col-span-5 space-y-5">
              <label className="text-[10px] font-black text-slate-500 uppercase tracking-[0.2em] flex items-center gap-2"><CloudArrowUpIcon className="w-4 h-4" /> 2. Tải âm thanh và thực hiện</label>
              <div className="flex flex-col gap-4">
                <div 
                  onClick={() => !processing.isAnalyzing && fileInputRef.current?.click()} 
                  className={`relative group flex flex-col items-center justify-center border-2 border-dashed rounded-[2rem] p-8 cursor-pointer transition-all duration-300 ${
                    file ? 'border-indigo-500 bg-indigo-500/5' : 'border-slate-700 hover:border-indigo-500/50 bg-slate-800/20'
                  } ${processing.isAnalyzing ? 'opacity-50 cursor-not-allowed' : ''}`}
                >
                  <div className="p-4 bg-slate-800 rounded-2xl text-indigo-400 group-hover:scale-110 transition-transform"><CloudArrowUpIcon className="w-8 h-8" /></div>
                  <div className="mt-4 text-center">
                    <p className="font-bold text-sm text-white max-w-xs truncate">{file ? file.name : 'Nhấn để tải lên file audio'}</p>
                    <p className="text-[10px] text-slate-500 mt-1 uppercase font-black">MP3, WAV, AAC... (Phù hợp kịch bản dài)</p>
                  </div>
                  <input type="file" ref={fileInputRef} onChange={handleFileChange} accept="audio/*" className="hidden" />
                </div>
                
                <div className="flex gap-3">
                  <button 
                    disabled={!file || processing.isAnalyzing} 
                    onClick={processAudio} 
                    className={`flex-1 py-5 rounded-2xl font-black text-xs tracking-widest transition-all flex items-center justify-center gap-3 ${
                      !file || processing.isAnalyzing ? 'bg-slate-800 text-slate-600' : 'bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white shadow-xl shadow-indigo-600/20 active:scale-95'
                    }`}
                  >
                    <BoltIcon className="w-5 h-5" /> BẮT ĐẦU PHÂN TÍCH
                  </button>
                  {processing.isAnalyzing && (
                    <button onClick={handleStop} className="px-6 py-5 rounded-2xl bg-red-600 hover:bg-red-500 text-white shadow-xl shadow-red-600/20 transition-all active:scale-95">
                      <StopIcon className="w-6 h-6" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-8 pb-20">
          {segments.map((s, idx) => (
            <div 
              key={s.id} 
              className={`group bg-[#161b2a] border rounded-[2rem] p-8 transition-all duration-500 ${
                s.status === 'completed' 
                  ? 'border-emerald-500/20 hover:border-emerald-500/40' 
                  : s.status === 'processing' 
                  ? 'border-indigo-500/50 ring-2 ring-indigo-500/10' 
                  : 'border-slate-800'
              }`}
            >
              <div className="flex justify-between items-center mb-6">
                <div className="flex items-center gap-4">
                  <div className="w-10 h-10 rounded-xl bg-slate-800 flex items-center justify-center text-xs font-black text-indigo-400 border border-slate-700 shadow-inner">
                    {idx + 1}
                  </div>
                  <div>
                    <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest">Thời điểm</p>
                    <p className="text-sm font-mono text-indigo-300">{Math.floor(s.startTime)}s - {Math.floor(s.endTime)}s</p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button 
                    onClick={() => playSegment(s.audioBlob)} 
                    className="p-2.5 rounded-xl bg-slate-800 text-slate-400 hover:text-white hover:bg-slate-700 transition-all"
                    title="Nghe đoạn này"
                  >
                    <PlayIcon className="w-5 h-5" />
                  </button>
                  {s.status === 'completed' && (
                    <button 
                      onClick={() => copyToClipboard(s.promptData?.visualPrompt || '')} 
                      className="p-2.5 rounded-xl bg-slate-800 text-slate-400 hover:text-white hover:bg-slate-700 transition-all"
                      title="Copy Prompt"
                    >
                      <DocumentDuplicateIcon className="w-5 h-5" />
                    </button>
                  )}
                </div>
              </div>

              {s.promptData ? (
                <div className="space-y-6 animate-fade-in">
                  <div className="relative">
                    <p className="text-[10px] font-black text-emerald-500 uppercase tracking-widest mb-2 flex items-center gap-1">
                      <SparklesIcon className="w-3 h-3" /> Visual Prompt (English)
                    </p>
                    <div className="bg-slate-900/80 p-5 rounded-2xl border border-slate-800 text-sm text-slate-100 leading-relaxed font-medium">
                      {s.promptData.visualPrompt}
                    </div>
                  </div>

                  <div>
                    <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-2">Ý tưởng cảnh quay</p>
                    <p className="text-xs text-slate-400 italic bg-indigo-500/5 p-4 rounded-xl border border-indigo-500/10">
                      {(s.promptData as any).vietnameseSummary || "Không có tóm tắt."}
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div className="bg-slate-800/40 p-3 rounded-2xl border border-slate-700/50">
                      <span className="text-[9px] font-black text-slate-600 block mb-1 uppercase tracking-tighter">Camera</span>
                      <p className="text-[10px] text-slate-300 font-medium truncate">{s.promptData.cameraMovement}</p>
                    </div>
                    <div className="bg-slate-800/40 p-3 rounded-2xl border border-slate-700/50">
                      <span className="text-[9px] font-black text-slate-600 block mb-1 uppercase tracking-tighter">Lighting</span>
                      <p className="text-[10px] text-slate-300 font-medium truncate">{s.promptData.lighting}</p>
                    </div>
                  </div>
                </div>
              ) : s.status === 'processing' ? (
                <div className="py-16 flex flex-col items-center justify-center gap-4">
                  <div className="relative">
                    <div className="w-16 h-16 rounded-full border-2 border-indigo-500/20 border-t-indigo-500 animate-spin"></div>
                    <SparklesIcon className="w-6 h-6 text-indigo-400 absolute top-1/2 left-1/2 transform -translate-x-1/2 -translate-y-1/2 animate-pulse" />
                  </div>
                  <div className="text-center">
                    <p className="text-[10px] font-black text-indigo-400 uppercase tracking-widest">Đang nghe và sáng tạo...</p>
                    <p className="text-[9px] text-slate-500 mt-1 uppercase">Key: {s.usedKey}</p>
                  </div>
                </div>
              ) : s.status === 'error' ? (
                <div className="py-16 flex flex-col items-center justify-center gap-3 text-center">
                  <div className="p-3 bg-red-500/10 rounded-2xl">
                    <ExclamationCircleIcon className="w-10 h-10 text-red-500" />
                  </div>
                  <p className="text-xs text-red-400 font-bold uppercase">{s.error || 'Cần nạp thêm Key API'}</p>
                </div>
              ) : (
                <div className="py-16 flex flex-col items-center justify-center opacity-10">
                  <ClockIcon className="w-12 h-12 mb-2" />
                  <p className="text-[10px] font-black uppercase tracking-widest">Đang chờ</p>
                </div>
              )}
            </div>
          ))}
          
          {segments.length === 0 && !processing.isSplitting && (
            <div className="col-span-full border-4 border-dashed border-slate-800/50 rounded-[4rem] py-40 flex flex-col items-center justify-center text-slate-600 bg-slate-900/10 transition-all hover:bg-slate-900/20">
              <div className="p-6 bg-slate-800/50 rounded-full mb-6 opacity-20">
                <SpeakerWaveIcon className="w-20 h-20" />
              </div>
              <p className="text-sm font-black uppercase tracking-[0.4em] opacity-30">Chưa có dữ liệu xử lý</p>
              <p className="text-xs mt-2 text-slate-700">Tải file âm thanh để bắt đầu quy trình làm phim AI</p>
            </div>
          )}
        </div>
      </main>

      <footer className="fixed bottom-0 w-full bg-slate-900/80 backdrop-blur-md border-t border-slate-800 py-3 px-6 text-center z-30">
        <p className="text-[9px] text-slate-500 font-bold uppercase tracking-[0.3em]">
          Xưởng Phim AI &copy; 2025 • Được cung cấp bởi Gemini 3 Pro • Hệ thống Tự động Cooldown
        </p>
      </footer>

      <style>{`
        @keyframes fade-in {
          from { opacity: 0; transform: translateY(10px); }
          to { opacity: 1; transform: translateY(0); }
        }
        @keyframes shake {
          0%, 100% { transform: translateX(0); }
          25% { transform: translateX(-5px); }
          75% { transform: translateX(5px); }
        }
        .animate-fade-in {
          animation: fade-in 0.4s ease-out forwards;
        }
        .animate-shake {
          animation: shake 0.3s ease-in-out;
        }
      `}</style>
    </div>
  );
}
